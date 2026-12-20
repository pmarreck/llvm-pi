{
  description = "llvm-pi: compute pi in hand-written LLVM IR";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/78cc855faf4382e44b781c23bf9f456b924ef0e2";
  };

  outputs = { self, nixpkgs }:
    let
      supportedSystems = [ "aarch64-darwin" "x86_64-darwin" "aarch64-linux" "x86_64-linux" ];
      forAllSystems = nixpkgs.lib.genAttrs supportedSystems;
    in {
      checks = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          products = self.packages.${system};
        in {
          native = products.default;
          inherit (products) site frontend elmChecks;
        } // pkgs.lib.optionalAttrs pkgs.stdenv.hostPlatform.isLinux {
          complete = pkgs.runCommand "llvm-pi-tests" {
            src = pkgs.lib.fileset.toSource {
              root = ./.;
              fileset = pkgs.lib.fileset.unions [
                ./README.md ./pi_reference.txt ./tests ./big_o ./web
                ./docs/README.html ./docs/icon.png ./docs/card.png
              ];
            };
            FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
          } ''
            export HOME="$TMPDIR"
            cd "$src"
            bash tests/complete.sh ${products.testTools}
            touch "$out"
          '';
        });
      packages = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
          native = args: import ./native.nix ({ inherit pkgs; } // args);
          variants = pkgs.lib.cartesianProduct {
            opt = [ "-O0" "-O1" "-O2" "-O3" "-Os" "-Oz" "-Ofast" "-Og" ];
            timing = [ false true ];
            pgo = [ false true ];
          };
        in {
          default = native {};
          frontend = import ./elm { inherit pkgs; };
          elmChecks = import ./elm/checks.nix { inherit pkgs; };
          elmFormat = pkgs.elmPackages.elm-format;
          kernel = import ./web/kernel.nix { inherit pkgs; };
          # Print extra places so MPFR's final rounding stays beyond the prefix.
          reference = pkgs.runCommandCC "pi-million" {
            buildInputs = [ pkgs.mpfr pkgs.gmp ];
          } ''
            "$CC" -O2 ${./bench/mpfr-pi.c} -lmpfr -lgmp -o oracle
            ./oracle 1000032 1 > rounded
            head -c 1000002 rounded > "$out"
            test "$(wc -c < "$out")" -eq 1000002
            head -c 100002 "$out" | cmp - ${./pi_reference.txt}
          '';
          site = import ./web/site.nix { inherit pkgs; inherit (self.packages.${system}) kernel reference frontend; };
          testTools = import ./tests/tools.nix { inherit pkgs; products = self.packages.${system}; };
        } // builtins.listToAttrs (map (args: {
          name = "pi${args.opt}" + pkgs.lib.optionalString args.pgo "-pgo"
            + pkgs.lib.optionalString args.timing "-timing";
          value = native args;
        }) variants));
      devShells = forAllSystems (system:
        let
          pkgs = nixpkgs.legacyPackages.${system};
        in {
          default = pkgs.mkShell {
            buildInputs = [
              pkgs.gmp
              pkgs.gmp.dev
              pkgs.mpfr
              pkgs.mpfr.dev
              pkgs.llvmPackages_19.llvm
              pkgs.clang_19
            ];
            shellHook = ''
              export GMP_INCLUDE="${pkgs.gmp.dev}/include"
              export GMP_LIB="${pkgs.gmp}/lib"
              export MPFR_INCLUDE="${pkgs.mpfr.dev}/include"
              export MPFR_LIB="${pkgs.mpfr}/lib"
            '';
          };
        });
    };
}
