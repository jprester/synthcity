#!/usr/bin/env python3
"""Takes the building texture variants out of the user's earlier Blender
exports and levels them to match the original building textures.

    python3 scripts/assets/convert_blender_textures.py <dir with 2026-commercial-building-*.glb>

The exports embed building_05 variants with lit panel strips (building_05_new,
_new2, _new3, each with an _em emissive map). They are written to
public/assets/textures/ as building_11..13 (+ _em); they share building_05's
specular map. Their models are not used: generate_towers.mjs builds towers
after them.

Levelling: the colour maps get the original textures' average brightness;
the emissive maps get black between the lit windows (their background glow and
the soft halos baked around the windows are removed), the original average
glow, and lit panel strips dimmer than the windows.

Needs numpy and Pillow.
"""

import json
import struct
import sys
from io import BytesIO
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
TEXTURES = ROOT / 'public/assets/textures'

# embedded texture name (without _em) -> building texture id
TEXTURE_IDS = {'building_05_new': '11', 'building_05_new2': '12', 'building_05_new3': '13'}
# levels of the original building textures (building_01..10): average
# brightness (0..255) of the colour maps and of the emissive maps
COLOUR_MEAN = 41
EMISSIVE_MEAN = 5
HALO_CUT = 0.35  # glow below this share of the brightest windows is baked-in halo
PANEL_GLOW = 0.5  # lit panel strips (right half) relative to the windows (left half)


def embedded_images(path):
    """(name, bytes) of every image in a glTF binary."""
    data = path.read_bytes()
    json_len = struct.unpack('<I', data[12:16])[0]
    gltf = json.loads(data[20 : 20 + json_len])
    binary = data[20 + json_len + 8 :]
    for image in gltf.get('images', []):
        view = gltf['bufferViews'][image['bufferView']]
        offset = view.get('byteOffset', 0)
        yield image['name'], binary[offset : offset + view['byteLength']]


def level_texture(image, emissive):
    rgb = np.asarray(image.convert('RGB')).astype(np.float64)
    if not emissive:
        return to_image(rgb * COLOUR_MEAN / rgb.mean())
    # black between the lit windows: remove the background glow
    rgb = np.maximum(rgb - np.median(rgb.reshape(-1, 3), axis=0), 0)
    # and the soft glow baked around each window (the game's bloom adds its
    # own): keep pixels above HALO_CUT of the brightest windows, with a short
    # ramp so the window edges don't alias
    lum = rgb.max(axis=2)
    cut = HALO_CUT * np.percentile(lum, 99.9)
    rgb *= np.clip((lum - cut) / (0.4 * cut), 0, 1)[..., None]
    half = rgb.shape[1] // 2
    rgb[:, half:] *= PANEL_GLOW
    return to_image(rgb * EMISSIVE_MEAN / rgb.mean())


def to_image(rgb):
    return Image.fromarray(np.clip(np.round(rgb), 0, 255).astype(np.uint8))


def convert(src):
    written = set()
    for path in sorted(src.glob('2026-commercial-building-*.glb')):
        for name, data in embedded_images(path):
            emissive = '_em' in name
            base = name.replace('_em', '')
            if base not in TEXTURE_IDS:
                continue
            out = TEXTURES / f'building_{TEXTURE_IDS[base]}{"_em" if emissive else ""}.jpg'
            if out in written:
                continue
            written.add(out)
            level_texture(Image.open(BytesIO(data)), emissive).save(out, quality=92)
            print(f'wrote {out.relative_to(ROOT)}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    convert(Path(sys.argv[1]))
