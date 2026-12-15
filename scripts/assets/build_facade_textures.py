#!/usr/bin/env python3
"""Build a measured facade's colour, emissive and linear normal/specular maps."""

import argparse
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
    colour = Image.fromarray(np.clip(colour, 0, 255).astype(np.uint8))
    colour.save(TEXTURES / f'{key}.jpg', quality=90)
    if key == 'building_01':
        # A separate tile keeps even the coarsest roof mips free of windows.
        roof = colour.crop((SIZE, 0, SIZE * 2, SIZE))
        roof.resize((512, 512), Image.LANCZOS).save(TEXTURES / 'roof_panels.jpg', quality=90)
    emission = Image.fromarray(np.clip(glow, 0, 255).astype(np.uint8))
    emission.save(TEXTURES / f'{key}_em.webp', lossless=True, method=6)

    surface = Image.fromarray(np.rint(normal).astype(np.uint8))
    alpha = Image.fromarray(np.clip(spec, 0, 255).astype(np.uint8))
    surface.putalpha(alpha)
    surface.save(TEXTURES / f'{key}_surface.webp', lossless=True, exact=True, method=6)
    # Validate decoded files, including the codec and the opaque atlas half.
    emitted = np.asarray(Image.open(TEXTURES / f'{key}_em.webp')).any(axis=2)
    glass = np.asarray(Image.open(TEXTURES / f'{key}_surface.webp'))[:, :, 3] == 172
    if not emitted.any() or (emitted & ~glass).any():
        raise ValueError(f'{key}: missing or misaligned window emission')
    print(f'{key}: {profile}, mean emission {np.clip(glow, 0, 255).mean():.2f}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('key')
    parser.add_argument('profile', choices=PROFILES)
    parser.add_argument('wall', nargs='?')
    args = parser.parse_args()
    build(args.key, args.profile, args.wall)
