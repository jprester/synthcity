"""Material profiles measured on the GPT Image sources, in source pixels."""

import numpy as np
from PIL import Image

# Full stories only. Exclude the compressed bottom rows of the office image.
# Each profile gives crop height, mullion count and the open glass intervals.
PROFILES = {
    'smoked': (1074, 16, [(27, 135), (182, 284), (329, 433), (476, 572),
                          (611, 696), (735, 825), (862, 947), (982, 1056)]),
    'lab': (1254, 20, [(44, 142), (201, 299), (358, 455), (514, 612),
                       (671, 768), (827, 925), (984, 1082), (1140, 1237)]),
}


def normals(height):
    # Wrapped central differences, OpenGL +Y points up the image.
    x = np.roll(height, 1, 1) - np.roll(height, -1, 1)
    y = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    n = np.stack((x, y, np.full_like(x, 2)), axis=-1)
    return 127.5 + n * (127.5 / np.linalg.norm(n, axis=-1, keepdims=True))


def relief_maps(profile, source, wall):
    height, columns, openings = PROFILES[profile]
    size = len(wall)
    image = Image.open(source).convert('RGB')
    if image.size != (1254, 1254):
        raise ValueError(f'Update glass bounds for {source} before rebuilding')
    # Rectify the generated perspective by resampling each floor separately.
    # Place the wrap in the opaque band between floors.
    cuts = [0] + [(a[1] + b[0]) // 2 for a, b in zip(openings, openings[1:])] + [height]
    rows = []
    for top, bottom in zip(cuts, cuts[1:]):
        row = image.crop((0, top, image.width, bottom))
        rows.append(np.asarray(row.resize((size, size // len(openings)), Image.LANCZOS), dtype=float))
    windows = np.concatenate(rows)
    y = np.interp(np.arange(size) + .5, np.linspace(0, size, len(cuts)), cuts)[:, None]
    x = (np.arange(size) + .5) * columns / size
    mullion = abs(x - np.round(x)) * size / columns
    edge = np.maximum.reduce([np.minimum(y - top, bottom - y) for top, bottom in openings])
    pane = np.clip(np.minimum(edge, mullion - 1.8) / 2.5, 0, 1)

    # Recess glass independently of the furniture, lights and blinds behind it.
    frame = 2.1 * (1 - pane) + .7 * np.clip(1 - mullion / 3, 0, 1)
    # Smooth the opaque surface before extracting joints and fluting.
    relief = wall.mean(axis=2)
    for axis in (0, 1):
        relief = (np.roll(relief, 1, axis) + 2 * relief + np.roll(relief, -1, axis)) / 4
    relief = np.clip((relief - relief.mean()) / 26, -1.6, .9)
    normal = np.concatenate([normals(frame), normals(relief)], axis=1)

    # Reject blue sky reflections and metal highlights outside the apertures.
    occupied = np.clip((windows[:, :, 0] - 33) / 45, 0, 1) * pane
    emission = windows * occupied[..., None] * 1.55
    # Keep baked lights from showing through in unoccupied patches.
    base = windows * (1 - .84 * occupied[..., None])
    base *= 29 / base.mean()
    colour = np.concatenate([base, wall * (31 / wall.mean())], axis=1)
    spec = np.concatenate([32 + 140 * pane, 28 + 9 * relief], axis=1)
    return colour, emission, spec, normal
