"""Builds public/assets/architecture/walls.webp from the seamless wall sources in
assets-src/facades: one column of 512 px tiles, each with 32 px of its own wrap
above and below so mip levels do not mix neighbours (it repeats in u by itself).

Every tile is scaled to a mean linear luminance of MEAN, so the facade shader can
divide by it and use the tile as detail over the palette's wall colours.
"""

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets-src/facades"
OUT = ROOT / "public/assets/architecture/walls.webp"
# the order is WALL_* in src/rendering/facade.ts
TILES = ["concrete", "grime", "stone", "fluted", "cassette", "steel"]
SIZE, GUTTER, MEAN = 512, 32, 0.2


def main():
    step = SIZE + 2 * GUTTER
    atlas = np.zeros((step * len(TILES), SIZE, 3))
    for i, name in enumerate(TILES):
        img = Image.open(SRC / f"wall_{name}.jpg").convert("RGB").resize((SIZE, SIZE), Image.Resampling.LANCZOS)
        c = np.asarray(img, dtype=float) / 255
        c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
        c *= MEAN / (c @ [0.2126, 0.7152, 0.0722]).mean()
        print(name, "clipped", round(float((c > 1).mean()), 4))
        atlas[i * step : (i + 1) * step] = np.concatenate([c[-GUTTER:], c, c[:GUTTER]])
    atlas = np.clip(atlas, 0, 1)
    srgb = np.where(atlas <= 0.0031308, atlas * 12.92, 1.055 * atlas ** (1 / 2.4) - 0.055)
    Image.fromarray((srgb * 255 + 0.5).astype(np.uint8)).save(OUT, quality=86, method=6)


if __name__ == "__main__":
    main()
