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
