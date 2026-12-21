{ pkgs, kernel, reference, frontend }:
let
  shared = import ./ghostty.nix { inherit pkgs; };
  ghostty = pkgs.fetchurl {
    url = "https://registry.npmjs.org/ghostty-web/-/ghostty-web-0.4.0.tgz";
    hash = "sha256-kL9HO2x/Q6teUu6Y2CleBPscawe5KOl5VInfHoy4gC4=";
  };
in pkgs.runCommand "llvm-pi-pages" {
  nativeBuildInputs = [ pkgs.nodejs pkgs.pandoc pkgs.librsvg ];
  FONTCONFIG_FILE = pkgs.makeFontsConf { fontDirectories = [ pkgs.dejavu_fonts ]; };
} ''
  export HOME="$TMPDIR"
  tar xzf ${ghostty}
  ln -s ${shared.renderer} ghostty.mjs
  ln -s ${frontend}/LineEditor-LICENSE LineEditor-LICENSE
  ln -s ${../README.md} README.md
  ln -s ${reference} pi_reference.txt
  ln -s ${./.} web
  mkdir "$out"
  node web/generate.mjs ${kernel} package "$out" ${frontend}
''
