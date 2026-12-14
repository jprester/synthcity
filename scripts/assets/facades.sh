#!/usr/bin/env bash
# Building facade textures (building_01..13): seamless source images from GPT Image
# and the local model, combined by build_facade_textures.py.
#
#   scripts/assets/facades.sh generate   # regenerate the local sources (about 70 s each, needs `img`)
#   scripts/assets/facades.sh build      # rebuild public/assets/textures/building_01..13
#
# Sources live in assets-src/facades/. See docs/TEXTURES.md.
set -euo pipefail
cd "$(dirname "$0")/../.."
SRC=assets-src/facades

generate() {
  local W="orthographic front view, flat facade, night, dark, no sky, no ground"
  gen() { img "$2" --tile -s "$3" -o "/tmp/facade_$1.png" && python3 -c "from PIL import Image; Image.open('/tmp/facade_$1.png').convert('RGB').save('$SRC/$1.jpg', quality=92)"; }
  gen win_glass "orthographic front view of a dark skyscraper facade at night, rows of tinted glass windows with horizontal metal louvers and thin mullions, a few lit windows" 13
  gen win_office "dark office tower curtain wall, tinted glass grid with thin black mullions, scattered warm amber lit windows, $W" 21
  gen win_resid "dense Hong Kong residential tower facade, small windows with air conditioner units and balconies, a few warm lit windows, $W" 22
  gen win_ribbon "dark skyscraper facade with continuous horizontal ribbon windows and dark spandrel bands, a few lit offices in white and amber, $W" 23
  gen win_black "black glass skyscraper grid, square windows, sparse cool white lit windows, $W" 24
  gen win_concrete "old concrete apartment block facade, regular grid of small square windows, some warm lit windows, grime, $W" 25
  gen win_industrial "industrial building facade, dark steel frame with frosted glass windows, a few dim lit panes, $W" 26
  gen win_fins "tall office tower facade with vertical fins and narrow dark windows, scattered warm lights, $W" 27
  gen win_brutal "brutalist megastructure facade with deep recessed windows in a concrete grid, scattered warm and white lit windows, $W" 28
  gen win_corporate "corporate glass skyscraper facade, dark blue-grey glass with thin horizontal spandrel lines, floors of warm white lit offices, $W" 41
  gen win_tower "luxury residential skyscraper facade, dark glass with slim vertical mullions and small balconies, scattered warm amber lit windows, $W" 42
  gen win_grid "dark modern office tower, dense square window grid, scattered warm and white lit offices, $W" 43
  gen wall_steel "dark weathered gunmetal steel cladding, rust streaks and grime, wet sheen, cyberpunk" 11
  gen wall_grime "dark stained concrete wall with grime streaks and faint rust, brutalist" 12
  gen wall_concrete "dark weathered concrete wall panels with grime streaks, brutalist" 31
  gen wall_corrugated "dark ribbed corrugated metal siding with rust and grime" 33
  gen wall_stone "dark stone tile cladding with grime, wet" 34
}

showcase() {
  python3 scripts/assets/build_facade_textures.py building_01 smoked cassette
  python3 scripts/assets/build_facade_textures.py building_09 lab fluted
}

build() {
  showcase
  while read -r id windows wall; do
    python3 scripts/assets/build_facade_textures.py "building_$id" "$windows" "$wall"
  done <<'TABLE'
02 ribbon cassette
03 housing concrete
04 black fluted
05 glass cassette
06 resid corrugated
07 brutal grime
08 blades fluted
10 exchange cassette
11 corporate cassette
12 tower concrete
13 grid fluted
TABLE
  python3 scripts/assets/build_facade_textures.py mega_building_01 foundry
}

"${1:-build}"
