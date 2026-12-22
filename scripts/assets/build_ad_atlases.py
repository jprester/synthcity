#!/usr/bin/env python3
"""Pack the ad and neon-sign artwork into the game's two ad atlases.

Source art lives outside this repo (the user's generated images):
  <src>/signs/catalog.json   entries with rect = [u, v, w, h] in UV space
                             (origin bottom-left) in one of the sign atlases
  <src>/signs/*.webp         those atlases
  <src>/ads-v2/*.png         designed ads, one per file
  <src>/signs-src/ads/*vertical_digital_billboard*.png
                             tall picture ads for skyscraper screens (generated
                             with the "vertical digital billboard" prompt; names
                             in signs-src/exclude.txt are skipped)
  <src>/signs-src/videos/*.mp4
                             short video ads (needs ffmpeg), tiled into one video

Output:
  public/assets/textures/ads_neon.webp     kind 'neon' catalog entries
  public/assets/textures/ads_posters.webp  kind 'ad' catalog entries + ads-v2
  public/assets/textures/ads_screens.webp  the tall picture ads, at high resolution
  public/assets/textures/ads_videos.webm   the video ads tiled in a grid, each made
  public/assets/textures/ads_videos.mp4    into a seamless loop (VP9; H.264 fallback)
  src/assets/adAtlases.json                 per atlas: entries with id, kind,
                                            aspect (w/h), uv [u0, v0, u1, v1],
                                            gain (brightness evening-out factor),
                                            edge (border brightness) and light
                                            (mean linear colour: the light it spills)

Every entry keeps its aspect ratio; the long side is the largest that lets all
entries of an atlas fit (shelf packing with black gutters; black is invisible
under the additive ad material).

  python3 scripts/assets/build_ad_atlases.py <src>
  python3 scripts/assets/build_ad_atlases.py --neon assets-src/signs
      rebuild only the neon atlas, from the images in a folder (each trimmed
      to its lit part plus a margin); the other atlases stay as they are
  python3 scripts/assets/build_ad_atlases.py --campaigns <original-screens.webp>
      repack screens with the three product ads (assets-src/campaigns/README.md)
  python3 scripts/assets/build_ad_atlases.py --billboards assets-src/billboards
      rebuild only the billboards atlas (made by generate_billboards.mjs)
  python3 scripts/assets/build_ad_atlases.py --logos
      redraw only the companies' logos (company_logos.py; needs macOS's fonts)
  python3 scripts/assets/build_ad_atlases.py --lightshow
      draw the towers' light shows (words and patterns in rows of LEDs)
  python3 scripts/assets/build_ad_atlases.py --lights
      measure light from the atlases already built (no sources needed) and
      write it into adAtlases.json
"""

import json
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

SIZE = 4096
GUTTER = 8
REPO = Path(__file__).resolve().parents[2]


def load_entries(src: Path):
    catalog = json.loads((src / 'signs' / 'catalog.json').read_text())
    sheets = {}
    groups = {'neon': [], 'posters': [], 'screens': []}
    for e in catalog['entries']:
        sheet = sheets.get(e['atlas'])
        if sheet is None:
            sheet = sheets[e['atlas']] = Image.open(src / 'signs' / f"{e['atlas']}.webp").convert('RGB')
        u, v, w, h = e['rect']
        W, H = sheet.size
        box = (round(u * W), round((1 - v - h) * H), round((u + w) * W), round((1 - v) * H))
        groups['neon' if e['kind'] == 'neon' else 'posters'].append((e['id'], e['kind'], sheet.crop(box)))
    for f in sorted((src / 'ads-v2').glob('*.png')):
        groups['posters'].append((f.stem, 'design', Image.open(f).convert('RGB')))
    exclude_file = src / 'signs-src' / 'exclude.txt'
    excluded = set()
    if exclude_file.exists():
        for line in exclude_file.read_text().splitlines():
            name = line.split('#')[0].strip()
            if name:
                excluded.add(name)
    for f in sorted((src / 'signs-src' / 'ads').glob('*vertical_digital_billboard*.png')):
        if f.name not in excluded:
            groups['screens'].append((f.stem, 'picture', Image.open(f).convert('RGB')))
    groups['screens'].extend(campaigns())
    return groups


def campaigns():
    # GPT Image triptych, equal columns in reading order.
    sheet = Image.open(REPO / 'assets-src/campaigns/products.png').convert('RGB')
    w = sheet.width // 3
    return [(f'product_{name}', 'picture', sheet.crop((i*w, 0, (i+1)*w, sheet.height)))
            for i, name in enumerate(('ocula', 'kori', 'volt'))]


def build_campaigns(original):
    # Repack without external sources. Always read the original (before campaigns)
    # so successive builds don't accumulate WebP compression artefacts.
    path = REPO / 'src/assets/adAtlases.json'
    data = json.loads(path.read_text())
    atlas = Image.open(original).convert('RGB')
    base = [e for e in data['screens']['entries'] if not e['id'].startswith('product_')]
    images = []
    for e in base:
        u, v, r, t = e['uv']
        box = (round(u*SIZE-.5), round((1-t)*SIZE-.5), round(r*SIZE+.5), round((1-v)*SIZE+.5))
        images.append((e['id'], e['kind'], atlas.crop(box)))
    combined = images + campaigns()
    placements = pack(combined, data['screens']['longSide'])
    if atlas.size != (SIZE, SIZE) or not placements or any(
        placements[i] != (round(e['uv'][0]*SIZE-.5), round((1-e['uv'][3])*SIZE-.5), *images[i][2].size)
        for i, e in enumerate(base)
    ):
        raise ValueError('Expected the original screen atlas and matching layout')
    out = {}
    build('screens', combined, out)
    entries = out['screens']['entries']
    assert all(a['uv'] == b['uv'] for a, b in zip(entries, base))
    target = np.median([e['brightness']*e['gain'] for e in base if GAIN_RANGE[0] < e['gain'] < GAIN_RANGE[1]])
    for e in entries[len(base):]:
        e['gain'] = round(float(np.clip(target / e['brightness'], *GAIN_RANGE)), 4)
    data['screens']['entries'] = base + entries[len(base):]
    path.write_text(json.dumps(data, indent=1) + '\n')


SCALE = {'stack': 0.5}  # art that is drawn smaller than the rest of its atlas


def pack(images, long_side, size=SIZE):
    """Shelf-pack images scaled to long_side; placements by index, or None if they don't fit."""
    sized = []
    for i, (_, kind, im) in enumerate(images):
        a = im.width / im.height
        side = long_side * SCALE.get(kind, 1)
        w, h = (round(side * a), round(side)) if a < 1 else (round(side), round(side / a))
        sized.append((i, max(w, 1), max(h, 1)))
    sized.sort(key=lambda s: -s[2])
    x = y = GUTTER
    shelf_h = 0
    places = {}
    for i, w, h in sized:
        if x + w + GUTTER > size:
            y += shelf_h + GUTTER
            x, shelf_h = GUTTER, 0
        if y + h + GUTTER > size:
            return None
        places[i] = (x, y, w, h)
        x += w + GUTTER
        shelf_h = max(shelf_h, h)
    return places


def brightness(image):
    """How bright a piece of art reads under the bloom: the geometric mean of its
    mean and 95th-percentile linear luminance. A neon sign on black (low mean,
    bright strokes) and a full-colour poster (high mean) land on one scale."""
    srgb = np.asarray(image, dtype=np.float32) / 255
    linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
    lum = linear @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    return float(np.sqrt(max(lum.mean(), 1e-6) * max(np.percentile(lum, 95), 1e-6)))


GAIN_RANGE = (0.35, 2.0)  # how far a piece may be dimmed or boosted


def edge(image):
    """How bright the art's border is: the 90th-percentile linear luminance of
    its outer 8%. Art on a dark background (low edge) works as a hologram, where
    black is see-through; a full-bleed picture would float as a lit rectangle."""
    srgb = np.asarray(image, dtype=np.float32) / 255
    linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
    lum = linear @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    h, w = lum.shape
    bh, bw = max(1, h * 8 // 100), max(1, w * 8 // 100)
    ring = np.concatenate([lum[:bh].ravel(), lum[-bh:].ravel(), lum[:, :bw].ravel(), lum[:, -bw:].ravel()])
    return float(np.percentile(ring, 90))


def light(image):
    """The light a piece spills: its mean linear RGB."""
    srgb = np.asarray(image.convert('RGB'), dtype=np.float32) / 255
    linear = np.where(srgb <= 0.04045, srgb / 12.92, ((srgb + 0.055) / 1.055) ** 2.4)
    return [round(float(c), 5) for c in linear.reshape(-1, 3).mean(axis=0)]


def build(name, images, out_json, size=SIZE, quality=88):
    # never upscale past the sources
    lo, hi = 64, min(2048, max(max(im.size) for _, _, im in images))
    while lo < hi:  # the largest long side that fits
        mid = (lo + hi + 1) // 2
        if pack(images, mid, size):
            lo = mid
        else:
            hi = mid - 1
    places = pack(images, lo, size)
    atlas = Image.new('RGB', (size, size), (0, 0, 0))
    entries = []
    for i, (entry_id, kind, im) in enumerate(images):
        x, y, w, h = places[i]
        resized = im.resize((w, h), Image.LANCZOS)
        atlas.paste(resized, (x, y))
        # UVs with a half-texel inset; v runs up (TextureLoader flips Y)
        entries.append({
            'id': entry_id,
            'kind': kind,
            'aspect': round(w / h, 4),
            'brightness': round(brightness(resized), 5),
            'edge': round(edge(resized), 5),
            'light': light(resized),
            'uv': [
                round((x + 0.5) / size, 6),
                round(1 - (y + h - 0.5) / size, 6),
                round((x + w - 0.5) / size, 6),
                round(1 - (y + 0.5) / size, 6),
            ],
        })
    file = f'textures/ads_{name}.webp'
    atlas.save(REPO / 'public' / 'assets' / file, 'WEBP', quality=quality, method=6)
    out_json[name] = {'file': file, 'size': size, 'longSide': lo, 'entries': entries}
    print(f'{name}: {len(entries)} entries, long side {lo}px -> public/assets/{file}')


# Video ads: every clip is scaled to one cell size and made into a seamless
# loop: frames [FADE, LOOP) play, then the clip's last FADE frames crossfade
# into its first ones, which lead back into frame FADE. The loops are tiled in
# a grid (all play in step) and encoded once as VP9 WebM and once as H.264 MP4.
VIDEO_CELL = (464, 832)  # width, height of one clip (Midjourney 9:16 video)
VIDEO_COLUMNS = 3
VIDEO_FPS = 24
VIDEO_LOOP = 96  # frames per loop (4 s)
VIDEO_FADE = 24  # frames crossfaded at the loop point (1 s)


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *map(str, args)], check=True)


def loop_clip(clip: Path, out: Path):
    w, h = VIDEO_CELL
    f, n = VIDEO_FADE, VIDEO_LOOP
    graph = (
        f'[0:v]fps={VIDEO_FPS},scale={w}:{h}:force_original_aspect_ratio=increase:flags=lanczos,'
        f'crop={w}:{h},setsar=1,format=yuv420p,trim=end_frame={n + f},setpts=PTS-STARTPTS,split=3[a][b][c];'
        f'[a]trim=start_frame={f}:end_frame={n},setpts=PTS-STARTPTS[body];'
        f'[b]trim=start_frame={n}:end_frame={n + f},setpts=PTS-STARTPTS[tail];'
        f'[c]trim=end_frame={f},setpts=PTS-STARTPTS[head];'
        f'[tail][head]xfade=transition=fade:duration={f / VIDEO_FPS}:offset=0[blend];'
        f'[body][blend]concat=n=2:v=1:a=0[out]'
    )
    ffmpeg('-i', clip, '-filter_complex', graph, '-map', '[out]', '-an', '-c:v', 'libx264', '-crf', '8', out)


def frames(video: Path, count=4):
    """A few frames spread over a clip, as images."""
    images = []
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(count):
            png = Path(tmp) / f'{i}.png'
            ffmpeg('-ss', i * VIDEO_LOOP / VIDEO_FPS / count, '-i', video, '-frames:v', '1', png)
            images.append(Image.open(png).convert('RGB'))
    return images


def build_videos(src: Path, out_json):
    clips = sorted((src / 'signs-src' / 'videos').glob('*.mp4'))
    if not clips:
        return
    w, h = VIDEO_CELL
    cols = min(VIDEO_COLUMNS, len(clips))
    rows = (len(clips) + cols - 1) // cols
    W, H = cols * w, rows * h
    entries = []
    with tempfile.TemporaryDirectory() as tmp:
        loops = []
        for i, clip in enumerate(clips):
            loop = Path(tmp) / f'{i}.mp4'
            loop_clip(clip, loop)
            loops.append(loop)
            images = frames(loop)
            x, y = (i % cols) * w, (i // cols) * h
            entries.append({
                'id': clip.stem,
                'kind': 'video',
                'aspect': round(w / h, 4),
                'brightness': round(float(np.mean([brightness(im) for im in images])), 5),
                'edge': round(max(edge(im) for im in images), 5),
                'light': [round(float(c), 5) for c in np.mean([light(im) for im in images], axis=0)],
                'uv': [
                    round((x + 0.5) / W, 6),
                    round(1 - (y + h - 0.5) / H, 6),
                    round((x + w - 0.5) / W, 6),
                    round(1 - (y + 0.5) / H, 6),
                ],
            })
        # tile; empty cells stay black
        inputs = []
        for loop in loops:
            inputs += ['-i', loop]
        empty = cols * rows - len(loops)
        for _ in range(empty):
            inputs += ['-f', 'lavfi', '-i', f'color=c=black:s={w}x{h}:r={VIDEO_FPS}:d={VIDEO_LOOP / VIDEO_FPS}']
        layout = '|'.join(f'{(i % cols) * w}_{(i // cols) * h}' for i in range(cols * rows))
        graph = ''.join(f'[{i}:v]' for i in range(cols * rows)) + f'xstack=inputs={cols * rows}:layout={layout}[out]'
        tiled = Path(tmp) / 'tiled.mp4'
        ffmpeg(*inputs, '-filter_complex', graph, '-map', '[out]', '-frames:v', VIDEO_LOOP,
               '-c:v', 'libx264', '-crf', '8', tiled)
        base = REPO / 'public' / 'assets' / 'textures' / 'ads_videos'
        common = ['-an', '-pix_fmt', 'yuv420p', '-g', VIDEO_FPS]
        ffmpeg('-i', tiled, *common, '-c:v', 'libvpx-vp9', '-crf', '33', '-b:v', '0', '-row-mt', '1',
               base.with_suffix('.webm'))
        ffmpeg('-i', tiled, *common, '-c:v', 'libx264', '-crf', '23', '-preset', 'slow',
               '-movflags', '+faststart', base.with_suffix('.mp4'))
    out_json['videos'] = {
        'file': 'textures/ads_videos.webm',
        'fallback': 'textures/ads_videos.mp4',
        'size': W,
        'height': H,
        'entries': entries,
    }
    print(f'videos: {len(entries)} clips, {W}x{H} -> public/assets/textures/ads_videos.webm/.mp4')


def crop(atlas, uv):
    """An entry's rectangle cut out of its atlas image (uv: v runs up)."""
    W, H = atlas.size
    u0, v0, u1, v1 = uv
    return atlas.crop((round(u0 * W), round((1 - v1) * H), round(u1 * W), round((1 - v0) * H)))


def measure_lights():
    """Add light to every entry of the existing adAtlases.json from its atlas."""
    path = REPO / 'src' / 'assets' / 'adAtlases.json'
    data = json.loads(path.read_text())
    textures = REPO / 'public' / 'assets'
    for name, atlas in data.items():
        if name == 'videos':
            with tempfile.TemporaryDirectory() as tmp:
                images = []
                for t in (0.2, 0.9, 1.6, 2.3):
                    frame = Path(tmp) / f'{t}.png'
                    ffmpeg('-ss', t, '-i', textures / atlas['fallback'], '-frames:v', 1, frame)
                    images.append(Image.open(frame).convert('RGB'))
                for e in atlas['entries']:
                    e['light'] = [round(float(c), 5) for c in np.mean([light(crop(im, e['uv'])) for im in images], axis=0)]
        else:
            image = Image.open(textures / atlas['file']).convert('RGB')
            for e in atlas['entries']:
                e['light'] = light(crop(image, e['uv']))
    path.write_text(json.dumps(data, indent=1) + '\n')
    print(f'-> {path.relative_to(REPO)} (run Prettier on it)')


def trim(image, margin=0.04):
    """The lit part of a neon image plus a margin: generated art often leaves
    wide black borders, which would shrink the sign on its wall."""
    lum = np.asarray(image.convert('L'), dtype=np.float32)
    # some generations come framed in a light border: peel it off first
    t, b, l, r = 0, lum.shape[0], 0, lum.shape[1]
    while b - t > 8 and r - l > 8:
        if lum[t, l:r].mean() > 120:
            t += 1
        elif lum[b - 1, l:r].mean() > 120:
            b -= 1
        elif lum[t:b, l].mean() > 120:
            l += 1
        elif lum[t:b, r - 1].mean() > 120:
            r -= 1
        else:
            break
    # and the dark-to-light ramp just inside it
    pad = 6 if (t, b, l, r) != (0, lum.shape[0], 0, lum.shape[1]) else 0
    t, b, l, r = t + pad, b - pad, l + pad, r - pad
    image, lum = image.crop((l, t, r, b)), lum[t:b, l:r]
    ys, xs = np.nonzero(lum > 40)
    if len(xs) == 0:
        return image
    m = round(margin * max(xs.max() - xs.min(), ys.max() - ys.min()))
    box = (max(xs.min() - m, 0), max(ys.min() - m, 0), min(xs.max() + m + 1, image.width), min(ys.max() + m + 1, image.height))
    return image.crop(box)


def glow(image, radius=0.012, strength=0.7):
    """A soft halo round the tubes: thin tubes average away with the black
    round them in the distant mip levels, and the halo keeps a sign lit."""
    from PIL import ImageChops, ImageFilter
    halo = image.filter(ImageFilter.GaussianBlur(radius * max(image.size)))
    halo = halo.point(lambda v: round(v * strength))
    return ImageChops.screen(image, halo)


def build_neon(folder: Path):
    """Rebuild the neon atlas from a folder of images, keeping the others."""
    path = REPO / 'src' / 'assets' / 'adAtlases.json'
    data = json.loads(path.read_text())
    images = [(f.stem, 'neon', glow(trim(Image.open(f).convert('RGB')))) for f in sorted(folder.glob('*.webp'))]
    out = {}
    build('neon', images, out)
    # the same brightness target as a full build: the median of all still art
    still = out['neon']['entries'] + data['posters']['entries'] + data['screens']['entries']
    target = float(np.median([e['brightness'] for e in still]))
    for e in out['neon']['entries']:
        e['gain'] = round(min(max(target / e['brightness'], GAIN_RANGE[0]), GAIN_RANGE[1]), 4)
    data['neon'] = out['neon']
    path.write_text(json.dumps(data, indent=1) + '\n')
    print(f'-> {path.relative_to(REPO)} (run Prettier on it)')


def add_atlas(name, images, size, quality=88, gain=None):
    """Build one atlas of its own next to the others, on their brightness target
    unless given a gain."""
    path = REPO / 'src' / 'assets' / 'adAtlases.json'
    data = json.loads(path.read_text())
    out = {}
    build(name, images, out, size, quality)
    still = [e for n in ('neon', 'posters', 'screens') for e in data[n]['entries']]
    target = float(np.median([e['brightness'] for e in still]))
    for e in out[name]['entries']:
        e['gain'] = gain or round(min(max(target / e['brightness'], GAIN_RANGE[0]), GAIN_RANGE[1]), 4)
    data[name] = out[name]
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + '\n')
    print(f'-> {path.relative_to(REPO)} (run Prettier on it)')


def build_billboards(folder: Path):
    images = []
    for f in sorted(folder.glob('*.webp')):
        image = Image.open(f).convert('RGB')
        # light on black for the towers' films: only as much black as it needs
        images.append((f.stem, 'ad', trim(image, 0.05) if f.stem.startswith('film-') else image))
    add_atlas('billboards', images, SIZE)


def build_logos():
    from company_logos import company_logos
    images = [(f'{name}-{layout}', layout, image) for name, layout, image in company_logos()]
    add_atlas('logos', images, 3072, 92, gain=1.5)  # lamps of one kind


# Light shows: words down a tower's height in glowing tubes, one character
# over another on clear ground. Colours: the tubes', from top to bottom. The
# last word of an id names the company it belongs to (signs.ts, advertiser).
SHOWS = [
    ('ネオン', '', (255, 60, 160), (190, 80, 255)),  # neon
    ('千客万来', '', (255, 70, 50), (255, 150, 40)),  # may guests come in thousands
    ('永夜都市', '', (70, 200, 255), (80, 100, 255)),  # city of endless night
    ('未来都市', '', (255, 90, 210), (120, 110, 255)),  # city of the future
    ('電光石火', '', (255, 205, 60), (255, 110, 30)),  # quick as a spark
    ('シナプス', 'synapse', (255, 80, 190), (255, 80, 190)),
    ('KAZE', 'kaze', (255, 58, 48), (255, 58, 48)),
    ('HYDRA', 'hydra', (50, 235, 225), (50, 200, 255)),
    ('ホログラム', '', (80, 235, 255), (80, 235, 255)),  # hologram
    ('アンドロイド', '', (90, 255, 170), (40, 210, 200)),  # android
    ('宇宙開発機構', 'orbital', (120, 190, 255), (120, 150, 255)),  # space development agency
    ('月面旅行会社', 'tsuki', (200, 215, 255), (150, 175, 255)),  # moon travel company
    ('未来生活研究所', 'mirai', (70, 235, 190), (70, 200, 255)),  # future living laboratory
    ('東海道高速鉄道', 'tokaido', (80, 150, 255), (80, 150, 255)),  # Tokaido high-speed railway
    ('二十四時間営業', '', (255, 90, 70), (255, 70, 120)),  # open 24 hours
    ('人工知能研究所', '', (190, 110, 255), (110, 130, 255)),  # artificial intelligence laboratory
    ('アストラ植民地', 'astra', (168, 130, 255), (130, 120, 255)),  # Astra colonies
    ('MONOLITH', 'monolith', (225, 235, 255), (225, 235, 255)),
    ('黒鉄重工業株式会社', 'kurogane', (255, 134, 40), (255, 100, 30)),  # Kurogane Heavy Industries, Ltd.
]


def build_lightshow():
    import glob
    from PIL import ImageDraw, ImageFilter, ImageFont
    font_file = glob.glob('/System/Library/Fonts/*W4.ttc')
    font_file = next(f for f in font_file if 'ProN' in f)  # Hiragino Maru Gothic, macOS: round ends
    em, pitch, pad = 400, 460, 50  # pixels: a character, one to the next, the ground round them
    font = ImageFont.truetype(font_file, em)
    images = []
    for word, company, top, bottom in SHOWS:
        im = Image.new('L', (em + 2 * pad, pitch * (len(word) - 1) + em + 2 * pad))
        draw = ImageDraw.Draw(im)
        for i, c in enumerate(word):
            at = (im.width / 2, pad + em / 2 + i * pitch)
            draw.text(at, c, 255, font, anchor='mm', stroke_width=5, stroke_fill=255)
        shape = np.asarray(im, dtype=np.float32)[..., None] / 255
        # the tubes' middles are paler than their rims
        inner = im.filter(ImageFilter.GaussianBlur(9))
        core = np.clip(np.asarray(inner, dtype=np.float32)[..., None] / 255 * 2.4 - 1.3, 0, 1)
        k = np.linspace(0, 1, im.height)[:, None, None]
        colour = np.array(top) * (1 - k) + np.array(bottom) * k
        colour = colour + (255 - colour) * 0.4 * core
        art = Image.fromarray((shape * colour).astype(np.uint8), 'RGB')
        images.append((f'{word}-{company}' if company else word, 'show', art))
    add_atlas('lightshow', images, 3072, 92, gain=1.5)  # lamps of one kind


def main():
    if sys.argv[1] == '--logos':
        build_logos()
        return
    if sys.argv[1] == '--billboards':
        build_billboards(Path(sys.argv[2]))
        return
    if sys.argv[1] == '--lightshow':
        build_lightshow()
        return
    if sys.argv[1] == '--campaigns':
        build_campaigns(Path(sys.argv[2]))
        return
    if sys.argv[1] == '--lights':
        measure_lights()
        return
    if sys.argv[1] == '--neon':
        build_neon(Path(sys.argv[2]))
        return
    src = Path(sys.argv[1]).expanduser()
    groups = load_entries(src)
    out = {}
    for name in ('neon', 'posters', 'screens'):
        build(name, groups[name], out)
    # even out brightness: scale every piece towards the median of the still art
    target = float(np.median([e['brightness'] for atlas in out.values() for e in atlas['entries']]))
    for e in [e for atlas in out.values() for e in atlas['entries']]:
        e['gain'] = round(min(max(target / e['brightness'], GAIN_RANGE[0]), GAIN_RANGE[1]), 4)
    # videos replace skyscraper screens: match the screens' glow as shown (many
    # of those are dark and capped at the largest gain)
    build_videos(src, out)
    if 'videos' in out:
        shown = float(np.median([e['brightness'] * e['gain'] for e in out['screens']['entries']]))
        for e in out['videos']['entries']:
            e['gain'] = round(min(max(shown / e['brightness'], GAIN_RANGE[0]), GAIN_RANGE[1]), 4)
    all_entries = [e for atlas in out.values() for e in atlas['entries']]
    gains = sorted(e['gain'] for e in all_entries)
    print(f'gain: min {gains[0]}, median {gains[len(gains) // 2]}, max {gains[-1]} (target brightness {target:.4f})')
    path = REPO / 'src' / 'assets' / 'adAtlases.json'
    path.write_text(json.dumps(out, indent=1) + '\n')
    print(f'-> {path.relative_to(REPO)} (run Prettier on it)')


if __name__ == '__main__':
    main()
