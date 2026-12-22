"""The city's companies: a symbol and a name each, drawn as light on black for
the signs on their towers' crowns. Used by build_ad_atlases.py --logos; needs
the fonts of macOS. All companies and marks are invented."""
from math import cos, pi, sin

from PIL import Image, ImageChops, ImageDraw, ImageFont

FONTS = '/System/Library/Fonts/'
MORE = FONTS + 'Supplemental/'
U = 1200  # symbols are drawn on U x U, then scaled down
WHITE = (245, 248, 255)


class Mark:
    """A symbol: shapes in unit coordinates (0..1, y down), lit or cut out."""

    def __init__(self):
        self.image = Image.new('RGB', (U, U))
        self.draw = ImageDraw.Draw(self.image)

    def p(self, points):
        return [(x * U, y * U) for x, y in points]

    def poly(self, points, c):
        self.draw.polygon(self.p(points), fill=c)

    def line(self, points, c, w):
        self.draw.line(self.p(points), fill=c, width=round(w * U), joint='curve')
        for x, y in (points[0], points[-1]):
            self.disc(x, y, w / 2, c)

    def disc(self, x, y, r, c):
        self.draw.ellipse(((x - r) * U, (y - r) * U, (x + r) * U, (y + r) * U), fill=c)

    def ring(self, x, y, r, w, c, ry=None, a0=0, a1=360):
        ry = ry or r
        self.line([(x + r * cos(a * pi / 180), y + ry * sin(a * pi / 180)) for a in range(a0, a1 + 1, 2)], c, w)


def lumen(m, c):  # a ridge line under a small sun
    m.line([(0.06, 0.78), (0.34, 0.36), (0.5, 0.58), (0.64, 0.42), (0.94, 0.78)], c, 0.075)
    m.disc(0.67, 0.2, 0.09, c)


def kaze(m, c):  # three gusts
    for k, (x0, x1) in enumerate(((0.3, 0.96), (0.14, 0.86), (0.02, 0.7))):
        y = 0.2 + 0.24 * k
        m.poly([(x0 + 0.1, y), (x1, y), (x1 - 0.16, y + 0.15), (x0, y + 0.15)], c)


def tokaido(m, c):  # two rails running to the horizon in a rounded gate
    m.ring(0.5, 0.5, 0.42, 0.07, c)
    m.poly([(0.45, 0.24), (0.49, 0.24), (0.42, 0.8), (0.28, 0.72)], c)
    m.poly([(0.55, 0.24), (0.51, 0.24), (0.58, 0.8), (0.72, 0.72)], c)


def nexa(m, c):  # a visor's glass with a light running over it
    for x in (0.27, 0.73):
        m.disc(x, 0.5, 0.25, c)
    m.poly([(0.27, 0.25), (0.73, 0.25), (0.73, 0.75), (0.27, 0.75)], c)
    for x in (0.27, 0.73):
        m.disc(x, 0.5, 0.17, (0, 0, 0))
    m.poly([(0.27, 0.33), (0.73, 0.33), (0.73, 0.67), (0.27, 0.67)], (0, 0, 0))
    m.line([(0.3, 0.5), (0.52, 0.5)], c, 0.13)
    m.disc(0.71, 0.5, 0.065, c)


def orbital(m, c):  # a planet in its ring
    m.disc(0.5, 0.5, 0.25, c)
    ring = Mark()
    ring.ring(0.5, 0.5, 0.46, 0.055, c, 0.15)
    tilted = ring.image.rotate(24, Image.BICUBIC)
    gap = Mark()
    gap.ring(0.5, 0.5, 0.46, 0.12, (255, 255, 255), 0.15, 8, 172)
    cut = ImageChops.invert(gap.image.rotate(24, Image.BICUBIC))
    m.image.paste(ImageChops.lighter(ImageChops.multiply(m.image, cut), tilted))


def tsuki(m, c):  # a crescent
    m.disc(0.47, 0.5, 0.42, c)
    m.disc(0.63, 0.42, 0.34, (0, 0, 0))
    m.disc(0.72, 0.4, 0.06, c)


def kurogane(m, c):  # a hexagonal nut, half open
    hexagon = lambda r: [(0.5 + r * cos(pi / 3 * k + pi / 6), 0.5 + r * sin(pi / 3 * k + pi / 6)) for k in range(6)]
    m.poly(hexagon(0.46), c)
    m.poly(hexagon(0.3), (0, 0, 0))
    m.poly([(0.44, 0.0), (0.56, 0.0), (0.56, 0.5), (0.44, 0.5)], (0, 0, 0))
    m.poly(hexagon(0.15), c)


def volt(m, c):
    m.poly([(0.62, 0.02), (0.18, 0.56), (0.45, 0.56), (0.36, 0.98), (0.84, 0.4), (0.55, 0.4)], c)


def helix(m, c):  # two strands
    for s in (1, -1):
        m.line([(0.5 + s * 0.27 * sin(k / 60 * 2 * pi), 0.06 + 0.88 * k / 60) for k in range(61)], c, 0.08)
    for y in (0.17, 0.39, 0.61, 0.83):
        w = 0.27 * abs(sin((y - 0.06) / 0.88 * 2 * pi))
        m.line([(0.5 - w, y), (0.5 + w, y)], c, 0.045)


def vanta(m, c):  # a sound in a circle
    for k, h in enumerate((0.16, 0.42, 0.8, 0.54, 0.92, 0.36, 0.2)):
        x = 0.08 + 0.14 * k
        m.line([(x, 0.5 - h / 2 + 0.04), (x, 0.5 + h / 2 - 0.04)], c, 0.08)


def ocula(m, c):  # an eye
    top = [(0.03 + 0.94 * k / 40, 0.5 - 0.3 * sin(k / 40 * pi)) for k in range(41)]
    m.line(top, c, 0.07)
    m.line([(x, 1 - y) for x, y in top], c, 0.07)
    m.disc(0.5, 0.5, 0.16, c)
    m.disc(0.55, 0.45, 0.05, (0, 0, 0))


def synapse(m, c):  # a cell and its neighbours
    for k in range(5):
        a = 2 * pi * k / 5 - pi / 2
        x, y = 0.5 + 0.36 * cos(a), 0.5 + 0.36 * sin(a)
        m.line([(0.5, 0.5), (x, y)], c, 0.045)
        m.disc(x, y, 0.09, c)
    m.disc(0.5, 0.5, 0.15, c)


def hydra(m, c):  # a drop with a wave in it
    m.disc(0.5, 0.62, 0.32, c)
    m.poly([(0.5, 0.02), (0.785, 0.48), (0.215, 0.48)], c)
    m.line([(0.2 + 0.6 * k / 30, 0.64 + 0.05 * sin(k / 30 * 3 * pi)) for k in range(31)], (0, 0, 0), 0.06)


def astra(m, c):  # a four-pointed star
    points = []
    for k in range(80):
        a = 2 * pi * k / 80
        r = 0.48 / (abs(cos(a)) ** 0.55 + abs(sin(a)) ** 0.55) ** (1 / 0.55)
        points.append((0.5 + r * cos(a), 0.5 + r * sin(a)))
    m.poly(points, c)
    m.ring(0.5, 0.5, 0.33, 0.03, c)


def pulse(m, c):
    m.disc(0.5, 0.5, 0.1, c)
    for r in (0.24, 0.42):
        m.ring(0.5, 0.5, r, 0.07, c, None, -50, 50)
        m.ring(0.5, 0.5, r, 0.07, c, None, 130, 230)


def sakura(m, c):  # five petals
    for k in range(5):
        petal = Mark()
        petal.draw.ellipse((0.375 * U, 0.05 * U, 0.625 * U, 0.46 * U), fill=c)
        petal.poly([(0.46, 0.02), (0.54, 0.02), (0.5, 0.13)], (0, 0, 0))
        m.image.paste(ImageChops.lighter(m.image, petal.image.rotate(72 * k, Image.BICUBIC)))
    m.draw = ImageDraw.Draw(m.image)
    m.disc(0.5, 0.5, 0.07, (0, 0, 0))


def kitsu(m, c):  # a fox
    m.poly([(0.08, 0.08), (0.38, 0.3), (0.62, 0.3), (0.92, 0.08), (0.9, 0.56), (0.5, 0.95), (0.1, 0.56)], c)
    m.poly([(0.24, 0.5), (0.42, 0.6), (0.3, 0.62)], (0, 0, 0))
    m.poly([(0.76, 0.5), (0.58, 0.6), (0.7, 0.62)], (0, 0, 0))


def mirai(m, c):  # an endless loop
    points = []
    for k in range(121):
        a = 2 * pi * k / 120
        d = 1 + sin(a) ** 2
        points.append((0.5 + 0.44 * cos(a) / d, 0.5 + 0.62 * sin(a) * cos(a) / d))
    m.line(points, c, 0.1)


def monolith(m, c):  # three slabs
    m.poly([(0.1, 0.42), (0.3, 0.3), (0.3, 0.94), (0.1, 0.94)], c)
    m.poly([(0.38, 0.18), (0.62, 0.04), (0.62, 0.94), (0.38, 0.94)], c)
    m.poly([(0.7, 0.3), (0.9, 0.42), (0.9, 0.94), (0.7, 0.94)], c)


# id: symbol, name, small second line, colour of the symbol and of the name,
# font (file, face), letter spacing
AVENIR, FUTURA, HELVETICA = FONTS + 'Avenir Next.ttc', MORE + 'Futura.ttc', FONTS + 'HelveticaNeue.ttc'
DIN, BLACK, OPTIMA = MORE + 'DIN Alternate Bold.ttf', MORE + 'Arial Black.ttf', FONTS + 'Optima.ttc'
COMPANIES = {
    'lumen': (lumen, 'LUMEN', 'BANK', (255, 196, 92), (255, 226, 170), OPTIMA, 1, 0.12),
    'monolith': (monolith, 'MONOLITH', 'CAPITAL', WHITE, WHITE, HELVETICA, 1, 0.06),
    'orbital': (orbital, 'ORBITAL', '', (120, 190, 255), WHITE, FUTURA, 0, 0.12),
    'tsuki': (tsuki, 'TSUKI', '月', (214, 226, 255), (214, 226, 255), MORE + 'Didot.ttc', 2, 0.1),
    'nexa': (nexa, 'NEXA', '', (60, 225, 255), WHITE, AVENIR, 0, 0.1),
    'kaze': (kaze, 'KAZE', '風', (255, 58, 48), WHITE, BLACK, 0, 0.0),
    'tokaido': (tokaido, 'TOKAIDO', '東海道', (80, 150, 255), WHITE, DIN, 0, 0.04),
    'kurogane': (kurogane, 'KUROGANE', '黒鉄重工', (255, 134, 40), (255, 190, 130), DIN, 0, 0.02),
    'volt': (volt, 'VOLT', '', (255, 222, 40), (255, 222, 40), BLACK, 0, 0.0),
    'helix': (helix, 'HELIX', 'DYNAMICS', (92, 255, 150), WHITE, AVENIR, 0, 0.06),
    'vanta': (vanta, 'VANTA', '', (176, 110, 255), (226, 208, 255), FUTURA, 0, 0.1),
    'ocula': (ocula, 'OCULA', '', (255, 160, 50), WHITE, AVENIR, 0, 0.14),
    'synapse': (synapse, 'SYNAPSE', '', (255, 80, 190), (255, 200, 236), HELVETICA, 1, 0.02),
    'hydra': (hydra, 'HYDRA', '', (50, 235, 225), WHITE, FUTURA, 0, 0.1),
    'astra': (astra, 'ASTRA', 'COLONIES', (168, 140, 255), WHITE, AVENIR, 0, 0.16),
    'pulse': (pulse, 'PULSE', '', (255, 60, 150), (255, 60, 150), BLACK, 0, 0.0),
    'sakura': (sakura, 'SAKURA', '桜', (255, 138, 186), (255, 214, 230), OPTIMA, 1, 0.08),
    'kitsu': (kitsu, 'KITSU', '', (255, 140, 40), WHITE, FONTS + 'SFNSRounded.ttf', 0, 0.02),
    'mirai': (mirai, 'MIRAI', '未来生活', (70, 235, 190), WHITE, AVENIR, 0, 0.08),
}


def words(text, colour, font, height, spacing):
    """text at a cap height in pixels, trimmed to its ink"""
    x = 40
    im = Image.new('RGB', (round(height * (len(text) + 2) * 1.6), height * 3))
    draw = ImageDraw.Draw(im)
    size = font.size
    for c in text:
        draw.text((x, height * 2), c, colour, font, anchor='ls')
        x += font.getlength(c) + spacing * size
    return im.crop(im.getbbox())


def face(path, index, height, sample='H'):
    font = ImageFont.truetype(path, 400, index=index)
    if path.endswith('SFNSRounded.ttf'):
        font.set_variation_by_name('Bold')
    box = font.getbbox(sample, anchor='ls')
    scaled = font.font_variant(size=round(400 * height / (box[3] - box[1])))
    if path.endswith('SFNSRounded.ttf'):
        scaled.set_variation_by_name('Bold')
    return scaled


def company_logos():
    """(id, layout, image): 'line' is symbol and name in a row, 'stack' the
    symbol over the name. Both keep a dark border, for the glow round them."""
    japanese = next(iter(__import__('glob').glob(FONTS + '*W6.ttc')))
    for name, (symbol, text, small, c1, c2, path, index, spacing) in COMPANIES.items():
        mark = Mark()
        symbol(mark, c1)
        mark = mark.image.crop(mark.image.getbbox())
        title = words(text, c2, face(path, index, 300), 300, spacing)
        sub = None
        if small:
            latin = small.isascii()
            font = face(path, index, 100) if latin else ImageFont.truetype(japanese, 150)
            sub = words(small, c1, font, 150, 0.35 if latin else 0.2)
            if sub.width > title.width:
                sub = sub.resize((title.width, round(sub.height * title.width / sub.width)), Image.LANCZOS)

        block_h = title.height + (sub.height + 80 if sub else 0)
        block = Image.new('RGB', (title.width, block_h))
        block.paste(title, (0, 0))
        if sub:
            block.paste(sub, (0, title.height + 80))
        centred = Image.new('RGB', block.size)
        centred.paste(title, (0, 0))
        if sub:
            centred.paste(sub, ((title.width - sub.width) // 2, title.height + 80))

        def scaled(im, h):
            return im.resize((round(im.width * h / im.height), h), Image.LANCZOS)

        pad = 70
        m = scaled(mark, max(round(block_h * 1.15), 470))
        h = max(m.height, block_h)
        line = Image.new('RGB', (m.width + 150 + block.width + 2 * pad, h + 2 * pad))
        line.paste(m, (pad, pad + (h - m.height) // 2))
        line.paste(block, (pad + m.width + 150, pad + (h - block_h) // 2))
        yield name, 'line', line

        m = scaled(mark, 720)
        w = max(m.width, centred.width)
        stack = Image.new('RGB', (w + 2 * pad, m.height + 110 + block_h + 2 * pad))
        stack.paste(m, ((stack.width - m.width) // 2, pad))
        stack.paste(centred, ((stack.width - centred.width) // 2, pad + m.height + 110))
        yield name, 'stack', stack
