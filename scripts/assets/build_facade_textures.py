#!/usr/bin/env python3
"""Build a measured facade's colour, emissive and linear normal/specular maps."""

import argparse
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

from facade_relief import PROFILES, relief_maps

ROOT = Path(__file__).resolve().parents[2]
SOURCES = ROOT / 'assets-src/facades'
TEXTURES = ROOT / 'public/assets/textures'
SIZE = 1024


def build(key, profile, wall):
    source = SOURCES / f'win_{profile}.jpg'
    panels = None
    if wall:
        panels = Image.open(SOURCES / f'wall_{wall}.jpg').convert('RGB')
        panels = np.asarray(panels.resize((SIZE, SIZE), Image.LANCZOS), dtype=float)
    colour, glow, spec, normal = relief_maps(profile, source, panels)
    if panels is not None:
        glow = np.concatenate([glow, np.zeros_like(glow)], axis=1)
    for suffix, rgb in [('', colour), ('_em', glow)]:
        image = Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8))
        image.save(TEXTURES / f'{key}{suffix}.jpg', quality=90)

    surface = Image.fromarray(np.rint(normal).astype(np.uint8))
    alpha = Image.fromarray(np.clip(spec, 0, 255).astype(np.uint8))
    if profile in ('smoked', 'lab'):
        # Match the first two approved JPEG masks including their filtered edges.
        mask = BytesIO()
        alpha.save(mask, 'JPEG', quality=90)
        alpha = Image.open(mask)
    surface.putalpha(alpha)
    surface.save(TEXTURES / f'{key}_surface.webp', lossless=True, exact=True, method=6)
    print(f'{key}: {profile}, mean emission {np.clip(glow, 0, 255).mean():.2f}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('key')
    parser.add_argument('profile', choices=PROFILES)
    parser.add_argument('wall', nargs='?')
    args = parser.parse_args()
    build(args.key, args.profile, args.wall)
