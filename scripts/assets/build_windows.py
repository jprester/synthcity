"""Builds public/assets/architecture/windows.webp: lit windows seen from outside.

The facade shader shows these in lit rooms from mid distance on. 1024 x 2048,
cells 64 wide and 128 high (powers of two, so a mip level averages whole
cells). Rows 0-13: office panes cut from windows_a/b.jpg, each row neighbouring
panes of one floor including their mullions. Rows 14-15: sixteen apartment
windows, 128 wide, from facades/win_housing.jpg.

Prints the mean linear luminance of both parts; the shader divides by them
(WINDOW_MEANS in src/rendering/facade.ts).
"""

from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / "assets-src"
OUT = ROOT / "public/assets/architecture/windows.webp"
W, H = 64, 128

# source pixels: mullion centres x = 3 + 58.72 k, and the top of each floor's glass
LEFT, PITCH, GLASS = 3.0, 58.72, 98
FLOORS = [17, 170, 322, 475, 628, 780]
# lit apartments (centres in a 600 px wide copy of the source)
HOMES = [
    (211, 46), (451, 46), (92, 129), (390, 129), (151, 208), (508, 208), (270, 285), (510, 285),
    (33, 357), (390, 357), (211, 427), (508, 427), (92, 495), (331, 495), (270, 561), (449, 561),
]  # fmt: skip


def linear_mean(img):
    c = np.asarray(img, dtype=float) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return float((c @ [0.2126, 0.7152, 0.0722]).mean())


def main():
    sheets = [Image.open(SRC / f"architecture/windows_{n}.jpg").convert("RGB") for n in "ab"]
    # twelve floors from their first pane, and two more from their sixth
    runs = [(s, y, 0) for s in sheets for y in FLOORS] + [(sheets[0], FLOORS[0], 6), (sheets[1], FLOORS[1], 6)]
    atlas = Image.new("RGB", (16 * W, 16 * H))
    for row, (sheet, y, first) in enumerate(runs):
        x = LEFT + PITCH * first
        box = (x, y, x + 16 * PITCH, y + GLASS)
        atlas.paste(sheet.resize((16 * W, H), Image.Resampling.LANCZOS, box), (0, row * H))
    housing = Image.open(SRC / "facades/win_housing.jpg").convert("RGB")
    k = housing.width / 600
    for i, (x, y) in enumerate(HOMES):
        box = ((x - 20) * k, (y - 20.5) * k, (x + 20) * k, (y + 20.5) * k)
        cell = housing.resize((2 * W, H), Image.Resampling.LANCZOS, box)
        atlas.paste(cell, (i % 8 * 2 * W, (14 + i // 8) * H))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    atlas.save(OUT, quality=88, method=6)
    print("offices", round(linear_mean(atlas.crop((0, 0, 1024, 14 * H))), 4))
    print("homes", round(linear_mean(atlas.crop((0, 14 * H, 1024, 16 * H))), 4))


if __name__ == "__main__":
    main()
