#!/usr/bin/env python3
"""Builds building texture atlases from seamless facade images.

    python3 scripts/assets/build_facade_textures.py <id> <windows.png> <wall.png> [--lit 0.6]

Every building texture is a 2:1 atlas: the window facade in the left half,
solid wall in the right half (the models' UVs pick a half per face, and both
halves repeat). This writes, into public/assets/textures/:

  building_<id>.jpg       colour: windows | wall, levelled to the city's average
  building_<id>_em.jpg    emissive: the lit windows of the window image, black elsewhere
  building_<id>_spec.jpg  specular for legacy facades
  building_<id>_surface.webp  linear normal RGB + specular A for measured profiles

The source images come from the local image model (img "..." --tile, see
docs/TEXTURES.md); any seamless image works. Needs numpy and Pillow.
"""

import argparse
from io import BytesIO
from pathlib import Path

from facade_relief import PROFILES, relief_maps

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
TEXTURES = ROOT / 'public/assets/textures'
SIZE = 1024  # each half is SIZE x SIZE; the atlas is 2*SIZE x SIZE
COLOUR_MEAN = 41  # average brightness of the original colour maps (0..255)
EMISSIVE_MEAN = 10  # window-half emissive average: twice the originals, as facade patches (windowLighting.ts) leave about 40% lit


def load(path, repeat=1):
    """A SIZE x SIZE half; repeat > 1 tiles the (seamless) image repeat x repeat
    times, for facades whose floors would otherwise come out too tall."""
    tile = -(-SIZE // repeat)  # round up, then crop
    image = np.asarray(Image.open(path).convert('RGB').resize((tile, tile), Image.LANCZOS))
    return np.tile(image, (repeat, repeat, 1))[:SIZE, :SIZE].astype(np.float64)


def luminance(rgb):
    return rgb @ np.array([0.2126, 0.7152, 0.0722])


def lit_windows(rgb, share):
    """Emissive from the brightest pixels: lit windows, black between them."""
    lum = luminance(rgb)
    cut = np.quantile(lum, 1 - share / 100)
    mask = np.clip((lum - cut) / max(lum.max() - cut, 1), 0, 1) ** 0.7
    em = rgb * mask[..., None]
    if em.mean() > 0:
        em *= EMISSIVE_MEAN / em.mean()
    return em


def save(rgb, name):
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(TEXTURES / name, quality=90)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('id')
    parser.add_argument('windows')
    parser.add_argument('wall')
    parser.add_argument('--lit', type=float, default=6, help='percent of window pixels that glow')
    parser.add_argument('--repeat', type=int, default=2, help='window image repeats per half')
    parser.add_argument('--wall-gain', type=float, default=1.0, help='wall brightness relative to the windows')
    parser.add_argument('--profile', choices=PROFILES)
    args = parser.parse_args()
    if args.profile:
        colour, glow, spec, normal = relief_maps(args.profile, args.windows, load(args.wall))
        prefix = f'building_{args.id}'
        save(colour, prefix + '.jpg')
        save(np.concatenate([glow, np.zeros_like(glow)], axis=1), prefix + '_em.jpg')
        # Match the approved JPEG mask exactly, including its filtered edges.
        # A grayscale JPEG uses the same luminance quantization as the old RGB mask.
        mask = BytesIO()
        Image.fromarray(np.clip(spec, 0, 255).astype(np.uint8)).save(mask, 'JPEG', quality=90)
        surface = Image.fromarray(np.rint(normal).astype(np.uint8))
        surface.putalpha(Image.open(mask))
        surface.save(TEXTURES / (prefix + '_surface.webp'), lossless=True, exact=True, method=6)
        return

    windows, wall = load(args.windows, args.repeat), load(args.wall)
    em_windows = lit_windows(windows, args.lit)
    colour = np.concatenate([windows, wall * args.wall_gain * windows.mean() / max(wall.mean(), 1)], axis=1)
    colour *= COLOUR_MEAN / colour.mean()
    emissive = np.concatenate([em_windows, np.zeros_like(wall)], axis=1)
    lum = luminance(colour)
    spec = np.concatenate([np.clip(lum[:, :SIZE] * 2.2, 0, 255), np.zeros_like(lum[:, SIZE:])], axis=1)

    save(colour, f'building_{args.id}.jpg')
    save(emissive, f'building_{args.id}_em.jpg')
    save(np.repeat(spec[..., None], 3, axis=2), f'building_{args.id}_spec.jpg')
    print(f'building_{args.id}: colour mean {colour.mean():.1f}, emissive mean {emissive.mean():.2f}')


if __name__ == '__main__':
    main()
