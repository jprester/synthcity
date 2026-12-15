#!/usr/bin/env python3
"""Build the architecture lab textures from committed sources.

    python3 scripts/assets/build_architecture.py

Sources: assets-src/architecture/raw/ (local Z-Image Turbo renders, see
assets-src/architecture/MANIFEST.md for prompts and seeds).
Outputs: public/assets/architecture/
  interiors.webp  8 room rear walls stacked vertically (1024 x 512 per cell,
                  16 px edge-extended gutters so mip levels do not bleed);
                  the cell order is INTERIOR_CELLS in src/rendering/facade.ts
  metal.webp, concrete.webp, roof.webp  seamless 512 px albedo tiles
"""

from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / 'assets-src/architecture/raw'
OUT = ROOT / 'public/assets/architecture'

CELL_W, CELL_H, GUTTER = 1024, 512, 16

# name, crop box (fractions of the source), horizontal copies (mirrored)
INTERIORS = [
    ('office_warm', (0.055, 0.07, 0.945, 0.93), 1),
    ('office_cool', (0.02, 0.0, 0.98, 1.0), 1),
    ('corridor', (0.2, 0.0, 0.8, 1.0), 2),
    ('executive', (0.06, 0.0, 0.94, 0.96), 1),
    ('server', (0.0, 0.0, 1.0, 1.0), 1),
    ('apartment_warm', (0.0, 0.0, 1.0, 1.0), 1),
    ('apartment_kitchen', (0.0, 0.0, 0.8, 1.0), 1),
    ('workshop', (0.0, 0.0, 1.0, 1.0), 1),
]

# output name, source candidates (first existing wins)
TILES = [
    ('metal', ['metal_b.png']),
    ('concrete', ['concrete_b.png']),
    ('roof', ['roof_b.png']),
]


def cell(name, box, copies):
    src = Image.open(RAW / f'{name}.png').convert('RGB')
    w, h = src.size
    crop = src.crop((round(box[0] * w), round(box[1] * h), round(box[2] * w), round(box[3] * h)))
    if copies > 1:
        strip = Image.new('RGB', (crop.width * copies, crop.height))
        for i in range(copies):
            part = crop if i % 2 == 0 else crop.transpose(Image.FLIP_LEFT_RIGHT)
            strip.paste(part, (i * crop.width, 0))
        crop = strip
    content = crop.resize((CELL_W, CELL_H - 2 * GUTTER), Image.LANCZOS)
    out = Image.new('RGB', (CELL_W, CELL_H))
    out.paste(content, (0, GUTTER))
    top = content.crop((0, 0, CELL_W, 1)).resize((CELL_W, GUTTER))
    bottom = content.crop((0, content.height - 1, CELL_W, content.height)).resize((CELL_W, GUTTER))
    out.paste(top, (0, 0))
    out.paste(bottom, (0, CELL_H - GUTTER))
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    atlas = Image.new('RGB', (CELL_W, CELL_H * len(INTERIORS)))
    for i, (name, box, copies) in enumerate(INTERIORS):
        atlas.paste(cell(name, box, copies), (0, i * CELL_H))
    atlas.save(OUT / 'interiors.webp', quality=82, method=6)
    for name, sources in TILES:
        source = next(s for s in sources if (RAW / s).exists())
        Image.open(RAW / source).convert('RGB').resize((512, 512), Image.LANCZOS).save(
            OUT / f'{name}.webp', quality=85, method=6
        )
    for f in sorted(OUT.iterdir()):
        print(f'{f.relative_to(ROOT)}  {f.stat().st_size // 1024} KiB')


if __name__ == '__main__':
    main()
