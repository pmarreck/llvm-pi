{ pkgs, products }:
let
  shared = import ../web/ghostty.nix { inherit pkgs; };
in
pkgs.runCommand "llvm-pi-test-tools" {} ''
  mkdir -p "$out/bin"
  # renderer-check resolves its two sibling modules relative to import.meta.url.
  cp ${shared.renderer} "$out/ghostty.mjs"
  cp ${shared.frames} "$out/frames.mjs"
  cp ${shared.rendererCheck} "$out/renderer-check.mjs"
  ln -s ${products.elmChecks} "$out/elm-checks"
  ln -s ${products.default}/bin/pi "$out/bin/pi"
  ln -s ${products.kernel} "$out/kernel"
  ln -s ${products.reference} "$out/reference"
  ln -s ${products.site} "$out/site"
  ln -s ${pkgs.nodejs}/bin/node "$out/bin/node"
  ${pkgs.lib.optionalString pkgs.stdenv.hostPlatform.isLinux ''
    ln -s ${pkgs.chromium}/bin/chromium "$out/bin/chromium"
  ''}
''
