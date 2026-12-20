{ pkgs }:
let llvm = pkgs.llvmPackages;
in pkgs.runCommand "pi-wasm" {
  nativeBuildInputs = [ llvm.lld ];
} ''
  # One worker per computation. Pointers are 32-bit here, limbs stay 64-bit.
  sed -e '/^target /d' -e 's/thread_local //g' \
    -e '/load ptr,/s/align 8/align 4/g' ${../chudnovsky.ll} > split.ll
  ${llvm.clang-unwrapped}/bin/clang --target=wasm32 -O3 -Wno-override-module -c split.ll
  ${llvm.clang-unwrapped}/bin/clang --target=wasm32 -O3 -ffreestanding -c ${./adapter.c} -o adapter.o
  printf '%s\n' __gmpz_mul __gmpz_addmul > imports
  wasm-ld --no-entry --export=split --export=sum --allow-undefined-file=imports \
    --initial-memory=131072 --max-memory=131072 --strip-all split.o adapter.o -o "$out"
''
