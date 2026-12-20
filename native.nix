{ pkgs, opt ? "-O2", pgo ? false, timing ? false }:
let
  llvm = pkgs.llvmPackages;
  link = pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux "-fuse-ld=lld -Wl,-rpath,${pkgs.gmp}/lib";
in llvm.stdenv.mkDerivation {
  name = "llvm-pi";
  dontUnpack = true;
  strictDeps = true;
  nativeBuildInputs = pkgs.lib.optional pgo llvm.llvm ++ pkgs.lib.optional pkgs.stdenv.hostPlatform.isLinux llvm.lld;
  buildInputs = [ pkgs.gmp ];
  buildPhase = ''
    clang -Wno-unused-command-line-argument -Wno-override-module ${opt} -flto -c ${./chudnovsky.ll} -o split.o
    compile() {
      flags=(-flto ${pkgs.lib.optionalString timing "-DPHASE_TIMING"} "$@")
      clang ${opt} "''${flags[@]}" -c ${./main.c} -o main.o
      clang -O3 "''${flags[@]}" -c ${./sieve.c} -o sieve.o
      clang ${opt} ${link} "''${flags[@]}" main.o split.o sieve.o -lgmp -lm -pthread -o pi
    }
    ${if pgo then ''
      compile -fprofile-generate
      LLVM_PROFILE_FILE=train.profraw ./pi 1000000 >/dev/null
      llvm-profdata merge -o train.profdata train.profraw
      compile -fprofile-use=train.profdata
    '' else "compile"}
  '';
  installPhase = ''
    install -Dm755 pi "$out/bin/pi"
  '';
}
