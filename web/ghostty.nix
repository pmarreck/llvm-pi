{ pkgs }:
let
  rev = "9bc6368c499c60d5c1f307ad6afacb800ba555a2";
  base = "https://raw.githubusercontent.com/pmarreck/xattr_stream/${rev}/web/shared/ghostty/v1";
  source = pkgs.fetchurl {
    url = "${base}/LineEditor.elm";
    hash = "sha256-+H6eCpHD1NW6vtiRHkPFMDZdXzPGyyDT5eCYjaQPxmc=";
  };
in {
  renderer = pkgs.fetchurl {
    url = "${base}/ghostty.mjs";
    hash = "sha256-4sC0jIh7OLUTU6kNE2cW43DKs7nJf4/pnHjfZ3X5mZI=";
  };
  frames = pkgs.fetchurl {
    url = "${base}/frames.mjs";
    hash = "sha256-aIaC/F1UfAqbbsEfs9tyN+wVppqRdd6cUPbwopE0Ick=";
  };
  rendererCheck = pkgs.fetchurl {
    url = "${base}/renderer-check.mjs";
    hash = "sha256-VTvg0TzjEjCL4CJZ9m3s5yh2IRkfZhgj972G3AmzjqM=";
  };
  # Compile and review the same unmodified module. Fail on a second local copy.
  postPatch = ''
    test ! -e src/LineEditor.elm
    cp ${source} src/LineEditor.elm
  '';
  license = pkgs.fetchurl {
    url = "${base}/LICENSE";
    hash = "sha256-Iz258IS7MCPDDBtGWsLOo6GMHKr2vEVcyrMWx/IxYnY=";
  };
}
