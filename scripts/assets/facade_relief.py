"""Material profiles measured on the source images, in source pixels."""

import numpy as np
from PIL import Image

# Full stories only. Exclude the compressed bottom rows of the office image.
# Each profile gives crop height, mullion count and the open glass intervals.
PROFILES = {
    'smoked': (1074, 16, [(27, 135), (182, 284), (329, 433), (476, 572),
                          (611, 696), (735, 825), (862, 947), (982, 1056)]),
    'lab': (1254, 20, [(44, 142), (201, 299), (358, 455), (514, 612),
                       (671, 768), (827, 925), (984, 1082), (1140, 1237)]),
    'blades': (1254, 14, [(44, 164), (210, 328), (375, 493), (539, 654),
                          (700, 807), (850, 952), (994, 1088), (1132, 1233)]),
    'exchange': (1254, 20, [(39, 157), (203, 320), (365, 482), (528, 645),
                            (688, 797), (841, 944), (988, 1093), (1136, 1241)]),
    'housing': (1254, 10, [(55, 142), (227, 313), (396, 478), (558, 635),
                           (713, 787), (858, 929), (999, 1070), (1138, 1206)]),
    'foundry': (1254, 28, [(88 + 157*i, 123 + 157*i) for i in range(8)]),
    # Local sources have different floor pitches. Trim partial edge rows.
    'ribbon': (1024, 24, [(t, t + 34) for t in
                          (4, 54, 108, 163, 217, 270, 323, 373, 423, 472,
                           522, 573, 623, 673, 724, 775, 827, 877, 927, 976)]),
    'black': (1024, 22, [(2, 49), (137, 186), (221, 266), (306, 354), (395, 440),
                         (483, 530), (572, 622), (660, 710), (751, 804), (840, 893), (929, 985)]),
    'glass': (1024, 26, [(52 + 102*i, 106 + 102*i) for i in range(9)] + [(970, 1014)]),
    'resid': (1024, 16, [(t, t + 32) for t in
                         (3, 56, 110, 161, 214, 267, 320, 371, 425, 477,
                          532, 586, 641, 694, 750, 805, 859, 914, 969)]),
    'brutal': (976, 11, [(19, 51), (112, 169)] + [(209 + 97*i, 276 + 97*i) for i in range(8)]),
    'corporate': (994, 32, [(t, t + 35) for t in
                            (22, 86, 151, 216, 281, 346, 411, 476, 541, 607,
                             675, 742, 809, 875, 942)]),
    'tower': (1024, 18, [(28 + 56*i, 66 + 56*i) for i in range(18)]),
    'grid': (1019, 26, [(t, t + 39) for t in
                        (3, 66, 122, 179, 237, 295, 355, 413, 473,
                         535, 594, 655, 716, 778, 840, 901, 961)]),
}


def normals(height):
    # Wrapped central differences, OpenGL +Y points up the image.
    x = np.roll(height, 1, 1) - np.roll(height, -1, 1)
    y = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    n = np.stack((x, y, np.full_like(x, 2)), axis=-1)
    return 127.5 + n * (127.5 / np.linalg.norm(n, axis=-1, keepdims=True))


def relief_maps(profile, source, wall):
    height, columns, openings = PROFILES[profile]
    size = len(wall) if wall is not None else 1024
    image = Image.open(source).convert('RGB')
    if image.size != ((1254, 1254) if height > 1024 else (1024, 1024)):
        raise ValueError(f'Update glass bounds for {source} before rebuilding')
    # Rectify the generated perspective by resampling each floor separately.
    # Place the wrap in the opaque band between floors.
    cuts = [0] + [(a[1] + b[0]) // 2 for a, b in zip(openings, openings[1:])] + [height]
    rows = []
    boundaries = np.linspace(0, size, len(cuts)).round().astype(int)
    heights = np.diff(boundaries)
    for top, bottom, row_height in zip(cuts, cuts[1:], heights):
        row = image.crop((0, top, image.width, bottom))
        rows.append(np.asarray(row.resize((size, row_height), Image.LANCZOS), dtype=float))
    windows = np.concatenate(rows)
    y = np.interp(np.arange(size) + .5, boundaries, cuts)[:, None]
    x = (np.arange(size) + .5) * columns / size
    mullion = abs(x - np.round(x)) * size / columns
    edge = np.maximum.reduce([np.minimum(y - top, bottom - y) for top, bottom in openings])
    margin = {'housing': 13, 'blades': 15, 'brutal': 9, 'resid': 5}.get(profile, 1.8)
    pane = np.clip(np.minimum(edge, mullion - margin) / 2.5, 0, 1)

    # Recess glass independently of the furniture, lights and blinds behind it.
    frame = 2.1 * (1 - pane) + .7 * np.clip(1 - mullion / 3, 0, 1)
    # Keep bright concrete, vents and reflected sky out of the lit mask.
    threshold = {'brutal': 131, 'housing': 82, 'tower': 62, 'resid': 99,
                 'corporate': 99, 'glass': 64, 'grid': 69, 'ribbon': 69}.get(profile, 33)
    # Only emit on the flat glass, never on a bevel. Suppress bright source
    # pixels on the frame too, so the colour map cannot light up a second grid.
    light = np.clip((windows[:, :, 0] - threshold) / 45, 0, 1)
    occupied = light * (pane == 1)
    emission = windows * occupied[..., None] * 1.55
    # Keep the densest offices from overwhelming the skyline.
    if profile not in ('lab', 'smoked'):
        emission *= min(1., 11 / max(emission.mean(), 1))
    base = windows * (1 - .84 * light[..., None])
    base *= 29 / base.mean()
    spec = 32 + 140 * pane
    if wall is None:
        # The mega meshes use a square texture across the whole projection.
        metal = np.clip((windows.mean(axis=2) - 30) / 60, -.4, .45)
        return base, emission, spec, normals(frame + metal * (1 - pane))

    # Smooth the opaque surface before extracting joints and fluting.
    relief = wall.mean(axis=2)
    for axis in (0, 1):
        relief = (np.roll(relief, 1, axis) + 2 * relief + np.roll(relief, -1, axis)) / 4
    relief = np.clip((relief - relief.mean()) / 26, -1.6, .9)
    if profile not in ('smoked', 'lab'):
        # Suppress sub-pixel grain on the solid half for better compression.
        relief = np.round(relief * 8) / 8
    normal = np.concatenate([normals(frame), normals(relief)], axis=1)
    colour = np.concatenate([base, wall * (31 / wall.mean())], axis=1)
    spec = np.concatenate([spec, 28 + 9 * relief], axis=1)
    return colour, emission, spec, normal
