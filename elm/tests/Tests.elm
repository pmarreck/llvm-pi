module Tests exposing (tests)

import Calculator exposing (Effect(..), Model, Msg(..), State(..))
import Expect
import Json.Encode as E
import LineEditor
import Test exposing (Test, describe, test)


sample : Model
sample =
    Calculator.init (E.object [ ( "reference", E.string ("3." ++ String.repeat 100000 "1415926535") ), ( "example", E.string "3.14" ) ])


reply : Int -> String -> List ( String, E.Value ) -> Msg
reply serial kind fields =
    Receive (E.object ([ ( "kind", E.string "reply" ), ( "id", E.int serial ), ( "type", E.string kind ) ] ++ fields))


step : Msg -> Model -> Model
step msg model =
    Tuple.first (Calculator.update msg model)


running : Model
running =
    step (Run "37") sample


tests : Test
tests =
    describe "Calculator"
        [ test "ignore earlier replies after replacement or cancellation" <|
            \_ ->
                let
                    changed : Model
                    changed =
                        step (Run "83") running
                in
                Expect.equal ( changed, Canceled )
                    ( step (reply 1 "error" []) changed, (step (reply 1 "result" []) (step Cancel running)).state )
        , test "reject a malformed progress counter" <|
            \_ ->
                let
                    message : Msg
                    message =
                        reply 1 "progress" [ ( "progress", E.object [ ( "stage", E.string "root" ), ( "current", E.int 42 ), ( "total", E.int 0 ) ] ) ]
                in
                Expect.equal (Failed "Invalid worker reply.") (step message running).state
        , test "a last-place error fails verification" <|
            \_ ->
                let
                    message : Msg
                    message =
                        reply 1 "result" [ ( "terms", E.int 3 ), ( "merges", E.int 2 ), ( "digits", E.string (String.left 38 sample.reference ++ "x") ) ]
                in
                Expect.equal (Failed "Reference mismatch. The calculation failed verification.") (step message running).state
        , test "invalid input can be corrected" <|
            \_ ->
                Expect.equal (Compute 1 37) (Tuple.second (Calculator.update (Run "37") (step (Run "1000001") sample)))
        , test "malformed flags keep the example available" <|
            \_ ->
                Expect.equal Unavailable (Calculator.init E.null).state
        , test "the cursor survives split escape sequences and submits both sides" <|
            \_ ->
                let
                    ( editor, _ ) =
                        LineEditor.feed "82 2\u{001B}[" sample.editor
                in
                Expect.equal [ "82 82" ] (Tuple.second (LineEditor.feed "D8\u{000D}" editor))
        , test "home, end, delete and backspace stop at the boundaries" <|
            \_ ->
                Expect.equal [ "18" ] (Tuple.second (LineEditor.feed "4182\u{001B}[H\u{0008}\u{001B}[3~\u{001B}[F\u{001B}[3~\u{007F}\u{000D}" sample.editor))
        , test "the million count wraps exactly after the prompt and moves back on resize" <|
            \_ ->
                let
                    editor : LineEditor.Editor
                    editor =
                        LineEditor.paste "1000000" sample.editor

                    position : Int -> { row : Int, column : Int }
                    position columns =
                        LineEditor.position { columns = columns, prefix = String.length Calculator.prompt } editor
                in
                Expect.equal ( { row = 1, column = 0 }, { row = 0, column = 16 } )
                    ( position 16, position 17 )
        , test "down restores the draft after history" <|
            \_ ->
                let
                    ( editor, _ ) =
                        LineEditor.feed "50\u{000D}" sample.editor
                in
                Expect.equal "71" (LineEditor.snapshot (Tuple.first (LineEditor.feed "71\u{001B}[A\u{001B}[B" editor))).text
        ]
