# llvm-pi

Print millions of digits of π from the command line with LLVM, GMP and the Chudnovsky series. On an Apple M4 running macOS, the single-threaded, profile-guided build averaged [7.96 s of user CPU time for 10 million digits](#native-benchmark). Here are the first 50 decimal places.

```console
$ ./pi 50
3.14159265358979323846264338327950288419716939937510
```

[Compute and verify up to 1,000,000 decimal places in your browser](https://pmarreck.github.io/llvm-pi/README.html)

## Run locally

Install [Nix](https://nixos.org/download/) with flakes enabled, then run these commands from the checkout.

```sh
./build
./pi 50
./pi 1000000 > million.txt
./test
```

The count excludes the leading `3.` and defaults to 100. The CLI truncates the decimal expansion. Use `PGO=1 ./build` to train on one million digits. The default is one thread. For large runs, try `PI_THREADS=4 ./pi 10000000 > ten-million.txt`.

## Native benchmark

The [original measurements](https://github.com/pmarreck/llvm-pi/blob/0863d98dd059a2c0aae97058d2c743e42060c464/README.md#benchmark-results) compare two GMP implementations on the same Apple M4 running macOS. Each computed 10 million decimal places on one thread. Times are user CPU seconds, with five runs per build.

| Build | Run 1 | Run 2 | Run 3 | Run 4 | Run 5 | Mean |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| llvm-pi (PGO) | 7.96 | 7.98 | 7.96 | 7.96 | 7.96 | **7.96** |
| [gmp-chudnovsky](https://github.com/pmarreck/llvm-pi/blob/0863d98dd059a2c0aae97058d2c743e42060c464/bench/gmp-chudnovsky.c) (C, `-O3`) | 8.09 | 8.08 | 8.10 | 8.09 | 8.08 | **8.09** |

These historical results predate the parallel implementation. They apply only to these builds and this workload. Browser performance is separate.

## How it works

Each Chudnovsky term adds about 14 decimal places. [Handwritten LLVM IR](https://github.com/pmarreck/llvm-pi/blob/yolo/chudnovsky.ll) splits the series into smaller ranges and combines their integer products. [C helpers](https://github.com/pmarreck/llvm-pi/blob/yolo/sieve.c) cancel common factors, compute the square root with Newton iteration and format the digits. The native tests compare prefixes through 100,000 places against the [reference digits](https://github.com/pmarreck/llvm-pi/blob/yolo/pi_reference.txt).

## Browser demo

Choose **1,000,000** to follow the series, square root, division and formatting. You can cancel or reset at any time. For a custom count, enter it in the form or type `./pi 179` at the prompt. Use the arrow keys to edit or recall a command, then press Enter.

Elm manages input, progress and verification. A worker runs the LLVM binary split in WebAssembly and uses JavaScript BigInt for large integers. When an integer would exceed the browser's limit, the worker splits it into smaller pieces. Elm checks every digit against a reference generated independently with MPFR.

For offline use, run `nix build .#site` and open `result/README.html`.

## License

MIT. The [reference implementation](bench/gmp-chudnovsky.c) retains its original notice.

[![Mechatron Prime CI](https://img.shields.io/endpoint?url=https%3A%2F%2Fthelio-nixos.tail66c90.ts.net%2Fbadges%2Fllvm-pi.json&style=for-the-badge)](https://thelio-nixos.tail66c90.ts.net/mechatron-prime/)
