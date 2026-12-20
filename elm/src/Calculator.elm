module Calculator exposing (CopyState(..), Effect(..), Model, Msg(..), Phase(..), State(..), init, update)

import Json.Decode as D exposing (Decoder)
import LineEditor


type Phase
    = Starting
    | Series Int Int
    | Root Int Int
    | Dividing
    | Formatting


type CopyState
    = CanCopy
    | Copying
    | Copied
    | Selected
    | CopyError


type State
    = Loading
    | Unavailable
    | Running Int Phase
    | Verified Int String Int CopyState
    | Canceled
    | Failed String


type alias Model =
    { draft : String
    , reference : String
    , example : String
    , serial : Int
    , state : State
    , editor : LineEditor.Editor
    , columns : Int
    , terminal : Bool
    }


type Msg
    = Edit String
    | Run String
    | Cancel
    | Copy
    | Receive D.Value


type Effect
    = None
    | Compute Int Int
    | Terminate
    | WriteClipboard Int String


type Response
    = Progress Phase
    | Result String Int Int
    | WorkerFailed
    | Clipboard CopyState


type Event
    = Ready
    | Unsupported
    | NoTerminal
    | Keys String
    | Paste String
    | Columns Int
    | Reply Int D.Value


init : D.Value -> Model
init flags =
    let
        initial : Model
        initial =
            { draft = "50", reference = "", example = "", serial = 0, state = Loading, editor = blank, columns = 30, terminal = True }
    in
    case D.decodeValue (D.map2 Tuple.pair (D.field "reference" D.string) (D.field "example" D.string)) flags of
        Ok ( reference, example ) ->
            if String.length reference == 1000002 && String.startsWith "3." reference then
                { initial | reference = reference, example = example }

            else
                { initial | state = Unavailable, example = example }

        Err _ ->
            { initial | state = Unavailable }


eventDecoder : Decoder Event
eventDecoder =
    D.field "kind" D.string
        |> D.andThen
            (\kind ->
                case kind of
                    "ready" ->
                        D.succeed Ready

                    "unsupported" ->
                        D.succeed Unsupported

                    "terminalError" ->
                        D.succeed NoTerminal

                    "paste" ->
                        D.map Paste (D.field "text" D.string)

                    "columns" ->
                        D.map Columns (D.field "columns" D.int)

                    "keys" ->
                        D.map Keys (D.field "text" D.string)

                    "reply" ->
                        D.map2 Reply (D.field "id" D.int) D.value

                    _ ->
                        D.fail "Unknown browser event"
            )


phaseDecoder : Decoder Phase
phaseDecoder =
    let
        measured : (Int -> Int -> Phase) -> Decoder Phase
        measured phase =
            D.map2 Tuple.pair (D.field "current" D.int) (D.field "total" D.int)
                |> D.andThen
                    (\( current, total ) ->
                        if current > 0 && current <= total then
                            D.succeed (phase current total)

                        else
                            D.fail "Invalid progress"
                    )
    in
    D.field "stage" D.string
        |> D.andThen
            (\stage ->
                case stage of
                    "split" ->
                        measured Series

                    "root" ->
                        measured Root

                    "divide" ->
                        D.succeed Dividing

                    "format" ->
                        D.succeed Formatting

                    _ ->
                        D.fail "Unknown phase"
            )


responseDecoder : Decoder Response
responseDecoder =
    D.field "type" D.string
        |> D.andThen
            (\kind ->
                case kind of
                    "progress" ->
                        D.map Progress (D.field "progress" phaseDecoder)

                    "result" ->
                        D.map3 Result (D.field "digits" D.string) (D.field "terms" D.int) (D.field "merges" D.int)

                    "error" ->
                        D.succeed WorkerFailed

                    "copied" ->
                        D.succeed (Clipboard Copied)

                    "selected" ->
                        D.succeed (Clipboard Selected)

                    "copyError" ->
                        D.succeed (Clipboard CopyError)

                    _ ->
                        D.fail "Unknown reply"
            )


fail : Model -> String -> ( Model, Effect )
fail model reason =
    ( { model | state = Failed reason, editor = blank }, Terminate )


start : String -> Model -> ( Model, Effect )
start raw model =
    case String.toInt raw of
        Just n ->
            if n >= 1 && n <= 1000000 && String.length raw <= 7 && String.all Char.isDigit raw then
                ( { model | draft = String.fromInt n, serial = model.serial + 1, state = Running n Starting, editor = blank }
                , Compute (model.serial + 1) n
                )

            else
                fail model "Enter a whole number from 1 to 1,000,000."

        Nothing ->
            fail model "Enter a whole number from 1 to 1,000,000."


blank : LineEditor.Editor
blank =
    LineEditor.init { limit = 32, historyLimit = 20 }


command : String -> String
command line =
    case String.words line of
        [ "./pi" ] ->
            "100"

        [ "./pi", count ] ->
            count

        [ "reset" ] ->
            "50"

        _ ->
            line


handleKeys : String -> Model -> ( Model, Effect )
handleKeys raw model =
    let
        ( editor, submitted ) =
            LineEditor.feed (String.left 128 raw) model.editor
    in
    case submitted of
        [] ->
            ( { model | editor = editor }, None )

        [ line ] ->
            let
                ( changed, effect ) =
                    start (command line) model
            in
            ( { changed | editor = editor }, effect )

        _ ->
            fail model "Submit one count at a time."


receive : Event -> Model -> ( Model, Effect )
receive event model =
    case event of
        Ready ->
            if model.state == Loading then
                start "50" model

            else
                ( model, None )

        Unsupported ->
            ( { model | state = Unavailable }, Terminate )

        NoTerminal ->
            ( { model | terminal = False }, None )

        Paste raw ->
            ( { model | editor = LineEditor.paste (String.left 128 raw) model.editor }, None )

        Columns columns ->
            ( { model | columns = clamp 16 400 columns }, None )

        Keys raw ->
            handleKeys (String.left 80 raw) model

        Reply serial payload ->
            if serial /= model.serial then
                ( model, None )

            else
                case ( model.state, D.decodeValue responseDecoder payload ) of
                    ( Running n _, Ok (Progress phase) ) ->
                        ( { model | state = Running n phase }, None )

                    ( Running n _, Ok (Result digits terms merges) ) ->
                        if digits /= String.left (n + 2) model.reference then
                            fail model "Reference mismatch. The calculation failed verification."

                        else if terms /= floor (toFloat n / 14.181647462725477) + 1 || merges /= terms - 1 then
                            fail model "Invalid series counts."

                        else
                            ( { model | state = Verified n digits terms CanCopy }, None )

                    ( Running _ _, Ok WorkerFailed ) ->
                        fail model "Calculation failed. Try a smaller count."

                    ( Running _ _, _ ) ->
                        fail model "Invalid worker reply."

                    ( Verified n digits terms Copying, Ok (Clipboard state) ) ->
                        ( { model | state = Verified n digits terms state }, None )

                    ( Verified n digits terms Copying, _ ) ->
                        ( { model | state = Verified n digits terms CopyError }, None )

                    _ ->
                        ( model, None )


update : Msg -> Model -> ( Model, Effect )
update msg model =
    case msg of
        Receive value ->
            case D.decodeValue eventDecoder value of
                Ok event ->
                    receive event model

                Err _ ->
                    fail model "Invalid browser event."

        Edit draft ->
            ( { model | draft = draft }, None )

        Run raw ->
            start raw model

        Cancel ->
            case model.state of
                Running _ _ ->
                    ( { model | state = Canceled, editor = blank }, Terminate )

                _ ->
                    ( model, None )

        Copy ->
            case model.state of
                Verified n digits terms state ->
                    if state == Copying then
                        ( model, None )

                    else
                        ( { model | state = Verified n digits terms Copying }, WriteClipboard model.serial digits )

                _ ->
                    ( model, None )
