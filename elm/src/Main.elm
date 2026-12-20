port module Main exposing (main)

import Browser
import Calculator exposing (CopyState(..), Effect(..), Model, Msg(..), Phase(..), State(..))
import Html exposing (Html, b, button, code, div, form, h2, input, label, node, p, pre, section, small, span, strong, text)
import Html.Attributes exposing (attribute, class, disabled, for, hidden, id, property, required, tabindex, type_, value)
import Html.Events exposing (onClick, onInput, onSubmit)
import Html.Lazy exposing (lazy)
import Json.Decode as D
import Json.Encode as E
import LineEditor


port request : E.Value -> Cmd msg


port response : (D.Value -> msg) -> Sub msg


main : Program D.Value Model Msg
main =
    Browser.element
        { init = \flags -> ( Calculator.init flags, Cmd.none )
        , update = update
        , view = view
        , subscriptions = \_ -> response Receive
        }


update : Msg -> Model -> ( Model, Cmd Msg )
update msg current =
    let
        ( model, effect ) =
            Calculator.update msg current

        send : String -> List ( String, E.Value ) -> Cmd Msg
        send action fields =
            request (E.object (( "action", E.string action ) :: fields))
    in
    ( model
    , case effect of
        None ->
            Cmd.none

        Compute serial n ->
            send "compute" [ ( "id", E.int serial ), ( "n", E.int n ) ]

        Terminate ->
            send "cancel" []

        WriteClipboard serial digits ->
            send "copy" [ ( "id", E.int serial ), ( "digits", E.string digits ) ]
    )


number : Int -> String
number n =
    if n < 1000 then
        String.fromInt n

    else
        number (n // 1000) ++ "," ++ String.padLeft 3 '0' (String.fromInt (modBy 1000 n))


status : State -> String
status state =
    case state of
        Loading ->
            "Preparing the calculator…"

        Unavailable ->
            "Live calculation unavailable. Showing the native CLI example."

        Running n _ ->
            "Computing " ++ number n ++ " places…"

        Verified n _ _ _ ->
            "✓ " ++ number n ++ " / " ++ number n ++ " decimals verified"

        Canceled ->
            "Calculation canceled."

        Failed reason ->
            reason


transcript : State -> String
transcript state =
    case state of
        Verified n digits _ _ ->
            "$ ./pi "
                ++ String.fromInt n
                ++ "\u{000D}\n\u{001B}[32m"
                ++ String.left 52 digits
                ++ (if n > 50 then
                        "…"

                    else
                        ""
                   )
                ++ "\u{001B}[0m"

        _ ->
            status state


progress : Phase -> Html Msg
progress phase =
    let
        bar : String -> String -> String -> List (Html.Attribute Msg) -> Html Msg
        bar stage title detail attrs =
            div [ id "activity" ]
                [ div [ class "row" ] [ span [ id "stage" ] [ text title ], span [ id "detail" ] [ text detail ] ]
                , node "progress" ([ id "progress", attribute "aria-labelledby" "stage", attribute "data-stage" stage ] ++ attrs) []
                ]

        measured : String -> String -> String -> Int -> Int -> Html Msg
        measured stage title unit current total =
            bar stage
                title
                (number current ++ " / " ++ number total ++ " " ++ unit)
                [ attribute "max" (String.fromInt total), attribute "value" (String.fromInt current) ]
    in
    case phase of
        Starting ->
            bar "split" "1/4 · Series" "" []

        Series current total ->
            measured "split" "1/4 · Series" "merges" current total

        Root current total ->
            measured "root" "2/4 · Square root" "bits" current total

        Dividing ->
            bar "divide" "3/4 · Dividing" "" []

        Formatting ->
            bar "format" "4/4 · Formatting digits" "" []


screen : Model -> E.Value
screen model =
    let
        line : { text : String, cursor : Int }
        line =
            LineEditor.snapshot model.editor

        position : { row : Int, column : Int }
        position =
            LineEditor.position { columns = model.columns, prefix = 9 } model.editor
    in
    E.object [ ( "output", E.string (transcript model.state) ), ( "line", E.string line.text ), ( "row", E.int position.row ), ( "column", E.int position.column ) ]


viewControls : Model -> Html Msg
viewControls model =
    let
        preset : Int -> Html Msg
        preset n =
            button
                [ attribute "data-n" (String.fromInt n)
                , attribute "aria-pressed"
                    (if model.draft == String.fromInt n then
                        "true"

                     else
                        "false"
                    )
                , onClick (Run (String.fromInt n))
                ]
                [ text (number n) ]
    in
    div [ id "controls" ]
        [ form [ onSubmit (Run model.draft), attribute "novalidate" "" ]
            [ label [ for "count" ] [ text "Decimal places" ]
            , div [ class "row" ]
                [ input
                    [ id "count"
                    , type_ "number"
                    , attribute "min" "1"
                    , attribute "max" "1000000"
                    , required True
                    , value model.draft
                    , attribute "inputmode" "numeric"
                    , onInput Edit
                    ]
                    []
                , case model.state of
                    Running _ _ ->
                        button [ id "stop", type_ "button", onClick Cancel ] [ text "Cancel" ]

                    _ ->
                        button [ id "run", type_ "submit" ] [ text "Compute ↵" ]
                ]
            ]
        , div [ class "presets", attribute "aria-label" "Calculate a preset" ]
            (List.map preset [ 50, 1000, 10000, 100000, 1000000 ])
        , case model.state of
            Running n phase ->
                if n >= 100000 then
                    progress phase

                else
                    text ""

            _ ->
                text ""
        , if model.terminal then
            div [ id "console" ]
                [ div [ class "row" ] [ span [ class "tag" ] [ text "Ghostty" ], span [ class "tag" ] [ text "Wasm + BigInt" ] ]
                , node "pi-terminal"
                    [ id "tty"
                    , property "screen" (screen model)
                    ]
                    []
                , p [ class "hint" ] [ text "Type a count or ", code [] [ text "./pi 250" ], text " and press Enter. Use reset to start over." ]
                ]

          else
            p [ class "hint" ] [ text "Terminal unavailable. Enter a count above." ]
        , small [ class "hint" ] [ text "1 to 1,000,000 places in this tab. Use the native CLI for larger counts." ]
        ]


plot : String -> State -> Html Msg
plot reference state =
    let
        ( sample, caption ) =
            case state of
                Verified n digits _ _ ->
                    ( String.right (min n 50) digits, "Places " ++ number (max 1 (n - 49)) ++ " – " ++ number n )

                _ ->
                    ( String.slice 2 52 reference, "First 50 places" )
    in
    section [ class "plot" ]
        [ div [ class "row" ] [ strong [ class "tag" ] [ text "02 / Digit path" ], span [ id "range" ] [ text caption ] ]
        , node "pi-path" [ id "drawing", property "sample" (E.string sample) ] []
        , p []
            [ text "Follow consecutive decimals around the circle, starting at the red dot. "
            , b [ id "route" ] [ text (String.left 4 sample |> String.toList |> List.map String.fromChar |> String.join " → ") ]
            ]
        ]


copyLabel : CopyState -> String
copyLabel copy =
    case copy of
        CanCopy ->
            "Copy digits"

        Copying ->
            "Copying…"

        Copied ->
            "Copied"

        Selected ->
            "Selected"

        CopyError ->
            "Copy failed. Try again"


digitBlocks : String -> Html Msg
digitBlocks digits =
    let
        block : Int -> Html Msg
        block index =
            span []
                [ text
                    (String.slice
                        (if index == 0 then
                            0

                         else
                            index * 5000 + 2
                        )
                        (index * 5000 + 5002)
                        digits
                    )
                ]
    in
    pre [ id "digits", tabindex 0 ]
        (if String.length digits <= 100002 then
            [ text digits ]

         else
            List.range 0 ((String.length digits - 3) // 5000) |> List.map block
        )


result : State -> Html Msg
result state =
    case state of
        Verified n digits terms copy ->
            node "pi-output"
                [ id "result" ]
                [ div [ class "row" ]
                    [ h2 [ id "result-title" ]
                        [ text
                            (number n
                                ++ (if n == 1 then
                                        " decimal place"

                                    else
                                        " decimal places"
                                   )
                            )
                        ]
                    , button [ id "copy", disabled (copy == Copying), onClick Copy ] [ text (copyLabel copy) ]
                    ]
                , lazy digitBlocks digits
                , p [ id "work" ] [ text (number terms ++ " terms after k = 0 · " ++ number (terms - 1) ++ " merges · WebAssembly + BigInt") ]
                ]

        _ ->
            text ""


view : Model -> Html Msg
view model =
    let
        live : Bool
        live =
            model.state /= Loading && model.state /= Unavailable

        error : String
        error =
            case model.state of
                Failed _ ->
                    "true"

                _ ->
                    "false"
    in
    div [ id "workspace" ]
        [ div [ id "demo" ]
            [ section [ class "panel" ]
                [ div [ class "row" ]
                    [ strong [ class "tag" ] [ text "01 / Local calculator" ]
                    , button [ id "reset", hidden (not live), onClick (Run "50") ] [ text "Reset ↺" ]
                    ]
                , if live then
                    viewControls model

                  else
                    pre [ id "example" ] [ text model.example ]
                , div [ id "status", attribute "role" "status", attribute "data-error" error, attribute "data-request" (String.fromInt model.serial) ] [ text (status model.state) ]
                ]
            , Html.Lazy.lazy2 plot model.reference model.state
            ]
        , result model.state
        ]
