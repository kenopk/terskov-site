"""Доски макета v3 «чертёж»: страница целиком 1440 и 390, светлая и тёмная тема,
плюс окно просмотра документа. Рисуется программно (Pillow), тексты — реальные
(content/site.json, content/projects, src/content/certificates.json), картинки —
реальные ассеты репозитория (рендер дрона, постер модели, миниатюры документов).
Ничего не генерируется нейросетью.

    python3 -I docs/design/v3/tools/board-fonts.py /tmp/v3-board-fonts
    python3 -I docs/design/v3/tools/boards.py /tmp/v3-board-fonts

Значения цвета и размеров берутся из design-tokens.json (группы theme, typeV3, drawing).
"""
import json
import math
import pathlib
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[4]
OUT = ROOT / 'docs' / 'design' / 'v3' / 'board'
FONT_DIR = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else '/tmp/v3-board-fonts')
TOK = json.loads((ROOT / 'design-tokens.json').read_text())
SITE = json.loads((ROOT / 'content' / 'site.json').read_text())
CERTS = json.loads((ROOT / 'src' / 'content' / 'certificates.json').read_text())

PROJECTS = []
for p in sorted((ROOT / 'content' / 'projects').glob('*/project.json')):
    if p.parent.name.startswith('_'):
        continue
    PROJECTS.append((p.parent.name, json.loads(p.read_text())))
PROJECTS.sort(key=lambda x: (not x[1].get('featured'), x[1].get('order', 999)))


def hexrgb(h):
    h = h.strip()
    if h.startswith('rgb'):
        parts = h[h.index('(') + 1:h.index(')')].replace('/', ' ').split()
        r, g, b = (int(x) for x in parts[:3])
        a = float(parts[3]) if len(parts) > 3 else 1
        return (r, g, b, int(a * 255))
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) + (255,)


def palette(theme):
    t = TOK['theme'][theme]
    return {k: hexrgb(v['value']) for k, v in t.items() if isinstance(v, dict) and 'value' in v}


# ---------------------------------------------------------------- шрифты
_fc = {}


def F(name, size):
    key = (name, size)
    if key not in _fc:
        file = {'r': 'PlexCond-Regular', 'sb': 'PlexCond-SemiBold', 'i': 'PlexCond-Italic',
                'sbi': 'PlexCond-SemiBoldItalic', 'd': 'Jura-Regular'}[name]
        _fc[key] = ImageFont.truetype(str(FONT_DIR / f'{file}.ttf'), size)
    return _fc[key]


SHEAR = math.tan(math.radians(15))


class Board:
    def __init__(self, w, h, theme):
        self.w, self.h, self.theme = w, h, theme
        self.c = palette(theme)
        self.im = Image.new('RGBA', (w, h), self.c['paper'])
        self.d = ImageDraw.Draw(self.im)
        self.phone = w < 600

    # --- текст
    def text(self, x, y, s, font, fill='ink', anchor='la'):
        col = self.c[fill] if isinstance(fill, str) else fill
        self.d.text((x, y), s, font=font, fill=col, anchor=anchor)
        return self.d.textbbox((x, y), s, font=font, anchor=anchor)

    def link(self, x, y, s, font, fill='ink'):
        """Ссылка: текст + подчёркивание 1px на 2px ниже базовой линии (не по выносным)."""
        bb = self.text(x, y, s, font, fill)
        base = y + font.getmetrics()[0] + 2
        self.line([(bb[0], base), (bb[2], base)], 1, fill)
        return bb

    def tw(self, s, font):
        return self.d.textlength(s, font=font)

    def draft(self, x, y, s, size, fill='ink-muted', oblique=True, anchor='la'):
        """Чертёжный шрифт; наклон 15° (= ГОСТ 75°) сдвигом, как font-style: oblique 15deg."""
        font = F('d', size)
        col = self.c[fill] if isinstance(fill, str) else fill
        if not oblique:
            return self.text(x, y, s, font, col, anchor)
        bw = int(self.tw(s, font)) + size + 4
        bh = int(size * 1.5)
        layer = Image.new('RGBA', (bw, bh), (0, 0, 0, 0))
        ImageDraw.Draw(layer).text((size * 0.5, size * 1.15), s, font=font, fill=col, anchor='ls')
        layer = layer.transform(layer.size, Image.AFFINE, (1, SHEAR, -SHEAR * size * 1.15, 0, 1, 0), Image.BICUBIC)
        w = self.tw(s, font)
        if anchor[0] == 'm':
            x -= w / 2
        elif anchor[0] == 'r':
            x -= w
        # baseline: 'ls' → y — базовая линия; 'la' → y — верх
        base = y if anchor[1] == 's' else (y + size * 0.82 if anchor[1] == 'a' else y + size * 0.36)
        self.im.alpha_composite(layer, (int(x - size * 0.5), int(base - size * 1.15)))
        return (x, base - size * 0.8, x + w, base + size * 0.2)

    def wrap(self, s, font, width):
        out, line = [], ''
        for word in s.split(' '):
            t = (line + ' ' + word).strip()
            if self.tw(t, font) <= width or not line:
                line = t
            else:
                out.append(line)
                line = word
        if line:
            out.append(line)
        return out

    def para(self, x, y, s, font, width, lh, fill='ink'):
        for i, ln in enumerate(self.wrap(s, font, width)):
            self.text(x, y + i * lh, ln, font, fill)
        return y + len(self.wrap(s, font, width)) * lh

    # --- линии
    def line(self, pts, w=1, fill='ink'):
        col = self.c[fill] if isinstance(fill, str) else fill
        self.d.line(pts, fill=col, width=w)

    def dashed(self, a, b, pattern=(8, 4), w=1, fill='ink'):
        (x0, y0), (x1, y1) = a, b
        L = math.hypot(x1 - x0, y1 - y0)
        ux, uy = (x1 - x0) / L, (y1 - y0) / L
        t, i = 0, 0
        while t < L:
            seg = pattern[i % len(pattern)]
            if i % 2 == 0:
                e = min(t + seg, L)
                self.line([(x0 + ux * t, y0 + uy * t), (x0 + ux * e, y0 + uy * e)], w, fill)
            t += seg
            i += 1

    def rect(self, x0, y0, x1, y1, w=2, fill='ink', bg=None):
        if bg:
            self.d.rectangle([x0, y0, x1, y1], fill=self.c[bg] if isinstance(bg, str) else bg)
        if w:
            col = self.c[fill] if isinstance(fill, str) else fill
            self.d.rectangle([x0, y0, x1, y1], outline=col, width=w)

    def arrow(self, tip, frm, fill='ink'):
        """Стрелка размерной линии: длина 10, ширина 3,4 (drawing.dimension.arrow)."""
        (x, y), (fx, fy) = tip, frm
        L = math.hypot(x - fx, y - fy) or 1
        ux, uy = (x - fx) / L, (y - fy) / L
        bx, by = x - ux * 10, y - uy * 10
        px, py = -uy * 1.7, ux * 1.7
        self.d.polygon([(x, y), (bx + px, by + py), (bx - px, by - py)], fill=self.c[fill])

    def dim(self, a, b, label, off=0, fill='ink', label_fill='ink', ext=True, dashed_end=False, size=16):
        """Размерная линия a–b со стрелками и надписью над ней по центру."""
        (x0, y0), (x1, y1) = a, b
        L = math.hypot(x1 - x0, y1 - y0)
        nx, ny = -(y1 - y0) / L, (x1 - x0) / L
        A = (x0 + nx * off, y0 + ny * off)
        B = (x1 + nx * off, y1 + ny * off)
        if ext and off:
            for (px, py), (qx, qy) in ((a, A), (b, B)):
                self.line([(px, py), (qx + nx * 6 * (1 if off > 0 else -1), qy + ny * 6 * (1 if off > 0 else -1))], 1, 'line-thin')
        if dashed_end:
            self.line([A, ((A[0] + B[0]) / 2, (A[1] + B[1]) / 2)], 1, fill)
            self.dashed(((A[0] + B[0]) / 2, (A[1] + B[1]) / 2), B, (8, 4), 1, fill)
        else:
            self.line([A, B], 1, fill)
        self.arrow(A, B, fill)
        if not dashed_end:
            self.arrow(B, A, fill)
        mx, my = (A[0] + B[0]) / 2, (A[1] + B[1]) / 2
        ang = math.degrees(math.atan2(y1 - y0, x1 - x0))
        if abs(ang) < 1:
            self.draft(mx, my - 6, label, size, label_fill, True, 'ms')
        else:
            font = F('d', size)
            w = int(self.tw(label, font)) + 40
            layer = Image.new('RGBA', (w, size * 3), (0, 0, 0, 0))
            ImageDraw.Draw(layer).text((w / 2, size * 1.5 - 4), label, font=font, fill=self.c[label_fill], anchor='ms')
            layer = layer.rotate(-ang, resample=Image.BICUBIC, expand=True)
            side = -1 if off >= 0 else 1
            cx_, cy_ = mx + nx * 12 * side * -1 * -1, my + ny * 12 * side
            cx_ = mx + nx * 12 * side
            self.im.alpha_composite(layer, (int(cx_ - layer.width / 2), int(cy_ - layer.height / 2)))

    def leader(self, pt, shelf_x, shelf_y, num, side='right', fill='ink'):
        """Выноска: точка ⌀5 на детали → наклонная линия → полка с номером позиции."""
        x, y = pt
        self.d.ellipse([x - 2.5, y - 2.5, x + 2.5, y + 2.5], fill=self.c[fill])
        self.line([(x, y), (shelf_x, shelf_y)], 1, fill)
        font = F('d', 20)
        w = self.tw(num, font) + 8
        x2 = shelf_x + w if side == 'right' else shelf_x - w
        self.line([(shelf_x, shelf_y), (x2, shelf_y)], 1, fill)
        self.draft(min(shelf_x, x2) + 4, shelf_y - 4, num, 20, fill, False, 'ls')

    # --- таблица
    def table(self, x, y, cols, rows, head=None, rowh=36, fonts=None, pad=12, fills=None, outer=2):
        """cols — ширины; rows — списки ячеек (str или (str, стиль)). Стиль: r, sb, i, d, dv, sig."""
        W = sum(cols)
        cy = y
        heights = []
        allrows = ([head] if head else []) + rows
        for ri, row in enumerate(allrows):
            hmax = rowh
            for ci, cell in enumerate(row):
                s, st = (cell if isinstance(cell, tuple) else (cell, 'r'))
                f = self._cellfont(st)
                lines = self.wrap(s, f, cols[ci] - 2 * pad - (6 if st in ('d', 'dv') else 0)) if st != 'dn' else [s]
                hmax = max(hmax, len(lines) * self._lh(st) + 2 * 9)
            heights.append(hmax)
        total = sum(heights)
        self.rect(x, y, x + W, y + total, 0, bg='paper')
        for ri, row in enumerate(allrows):
            h = heights[ri]
            ishead = head is not None and ri == 0
            if ishead:
                self.rect(x, cy, x + W, cy + h, 0, bg='paper-2')
            if fills and ri in fills:
                self.rect(x, cy, x + W, cy + h, 0, bg=fills[ri])
            cx = x
            for ci, cell in enumerate(row):
                s, st = (cell if isinstance(cell, tuple) else (cell, 'r'))
                if ishead:
                    st = 'd'
                f = self._cellfont(st)
                if st in ('d', 'dv', 'dn'):
                    size = {'d': 14, 'dv': 16, 'dn': 20}[st]
                    dl = [s] if st == 'dn' else self.wrap(s, f, cols[ci] - 2 * pad - 6)
                    for li, ln in enumerate(dl):
                        self.draft(cx + pad, cy + 10 + li * self._lh(st), ln, size, 'ink-muted' if st == 'd' else 'ink', st != 'dn')
                else:
                    col = 'signal' if st == 'sig' else ('ink-muted' if st == 'i' else 'ink')
                    for li, ln in enumerate(self.wrap(s, f, cols[ci] - 2 * pad)):
                        self.text(cx + pad, cy + 9 + li * self._lh(st), ln, f, col)
                cx += cols[ci]
                if ci < len(row) - 1:
                    self.line([(cx, cy), (cx, cy + h)], 1, 'line-thin')
            cy += h
            if ri < len(allrows) - 1:
                self.line([(x, cy), (x + W, cy)], 2 if ishead else 1, 'ink' if ishead else 'line-thin')
        self.rect(x, y, x + W, y + total, outer)
        return y + total, heights

    def _cellfont(self, st):
        return {'r': F('r', 14), 'b': F('r', 15), 'sb': F('sb', 15), 'h3': F('sb', 18), 'i': F('i', 14),
                'sig': F('d', 15), 'd': F('d', 14), 'dv': F('d', 16), 'dn': F('d', 20)}[st]

    def _lh(self, st):
        return {'r': 19, 'b': 21, 'sb': 20, 'h3': 23, 'i': 19, 'sig': 20, 'd': 18, 'dv': 20, 'dn': 24}[st]


# ---------------------------------------------------------------- картинки
def key_out(path, thr=22, open_px=0, crop=None):
    """Отделяет модель от однотонного фона рендера: фон оценивается по строкам
    (медиана краёв кадра), маска — отличие от фона. Это не обработка нейросетью."""
    im = Image.open(path).convert('RGB')
    if crop:
        im = im.crop(crop)
    w, h = im.size
    edge = Image.new('RGB', (w, h))
    px = im.load()
    ep = edge.load()
    for y in range(h):
        samp = [px[x, y] for x in list(range(0, 24)) + list(range(w - 24, w))]
        r = sorted(s[0] for s in samp)[len(samp) // 2]
        g = sorted(s[1] for s in samp)[len(samp) // 2]
        b = sorted(s[2] for s in samp)[len(samp) // 2]
        for x in range(w):
            ep[x, y] = (r, g, b)
    diff = ImageChops.difference(im, edge).convert('L')
    mask = diff.point(lambda v: 255 if v > thr else 0)
    if open_px:
        mask = mask.filter(ImageFilter.MinFilter(open_px)).filter(ImageFilter.MaxFilter(open_px))
    mask = mask.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.8))
    out = im.convert('RGBA')
    out.putalpha(mask)
    return out


def key_studio(path, box):
    """Постер модели на тёмно-синей студии: фон, эллипс подставки и линия горизонта —
    синие, модель — нет. Маска «не синее» в пределах box, затем обрезка по маске."""
    im = Image.open(path).convert('RGB')
    r, g, b = im.split()
    bluish = ImageChops.subtract(b, r).point(lambda v: 255 if v > 30 else 0)
    mask = ImageChops.invert(bluish)
    clip = Image.new('L', im.size, 0)
    ImageDraw.Draw(clip).rectangle(box, fill=255)
    mask = ImageChops.multiply(mask, clip)
    mask = mask.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
    out = im.convert('RGBA')
    out.putalpha(mask)
    bb = mask.getbbox()
    return out.crop(bb), bb[:2]


_cache = {}


def asset(key, fn):
    if key not in _cache:
        _cache[key] = fn()
    return _cache[key]


DRONE = lambda: asset('drone', lambda: key_out(ROOT / 'assets/models/preview/hero.webp', 14))
TER1 = lambda: asset('ter1', lambda: key_studio(ROOT / 'assets/models/projects/poster/ter-1.webp', (90, 90, 1110, 720)))


# ---------------------------------------------------------------- небо сцены
SKY = {
    'light': [(0.0, '#D6DDE4'), (0.18, '#C9D3DD'), (0.45, '#A9BACB'), (0.75, '#8099B4'), (1.0, '#5F7896')],
    'dark': [(0.0, '#11243A'), (0.18, '#0B1A2C'), (0.5, '#08131F'), (1.0, '#03070D')],
}


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def sky_color(theme, t):
    stops = [(p, hexrgb(c)) for p, c in SKY[theme]]
    for (p0, c0), (p1, c1) in zip(stops, stops[1:]):
        if p0 <= t <= p1:
            return lerp(c0, c1, (t - p0) / (p1 - p0)) + (255,)
    return stops[-1][1]


def paint_sky(b, top, bottom, page_h):
    """Небо = 3D-сцена (фон, position: fixed). На доске — высота камеры растёт вниз по странице."""
    for y in range(top, bottom):
        b.d.line([(0, y), (b.w, y)], fill=sky_color(b.theme, y / page_h))
    if b.theme == 'dark':
        import random
        rnd = random.Random(7)
        for _ in range(int(b.w * (bottom - top) / 9000)):
            x, y = rnd.randrange(b.w), rnd.randrange(top, bottom)
            v = rnd.randrange(90, 200)
            b.d.point((x, y), fill=(v, v, min(255, v + 25), 255))


def paint_grid(b, x0, y0, x1, y1, step):
    """Координатная сетка над небом (между холстом фона и холстом дрона)."""
    g = b.c['grid']
    a = int(255 * TOK['drawing']['grid']['alpha'][b.theme])
    layer = Image.new('RGBA', b.im.size, (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    x = x0 + step
    while x < x1:
        ld.line([(x, y0), (x, y1)], fill=g[:3] + (a,), width=1)
        x += step
    y = y0 + step
    while y < y1:
        ld.line([(x0, y), (x1, y)], fill=g[:3] + (a,), width=1)
        y += step
    b.im.alpha_composite(layer)


# ---------------------------------------------------------------- данные
CERT_SHORT = {
    'diplom-spo-2026': ('Диплом СПО с отличием', '2026', None),
    'tehnika-prezentacii-2026': ('Техника презентации', '2026', '110 ч'),
    'ekspert-professionaly-2026': ('Эксперт «Профессионалы»', '2026', None),
    'karernaya-traektoriya-2025': ('Карьерная траектория', '2025', '110 ч'),
    'svidetelstvo-naladchik-2025': ('Наладчик технологического оборудования', '2025', None),
    'svidetelstvo-montazhnik-rea-2025': ('Монтажник РЭА, 3 разряд', '2025', '144 ч'),
    'pk-fusion-360-2025': ('Autodesk Fusion 360', '2025', '110 ч'),
    'pk-roboplatformy-2024': ('Программирование робоплатформ', '2024', '110 ч'),
    'pk-arduino-2024': ('Микроконтроллеры Arduino', '2024', '110 ч'),
    'pk-javascript-2023': ('Основы JavaScript', '2023', '110 ч'),
    'ekspert-chvt-bortovoy-rek': ('Эксперт ЧВТ, бортовой РЭК', '[УТОЧНИТЬ]', None),
    'etudrive-leti': ('Фестиваль ETUDRIVE, ЛЭТИ', '[УТОЧНИТЬ]', None),
}
EXP = SITE['sections']['experience']['items']
SKILLS = SITE['sections']['skills']['items']
VIEWS = 'АБВГДЕЖ'
SHEETS = ['О себе', 'Образование', 'Опыт', 'Пет-проекты', 'Контакты']
ROLE = SITE['role']['ru']
CALLOUTS = [('Размах крыла', 'см. размер'), ('Подъёмные винты', None), ('Маршевый винт', None),
            ('Полётный контроллер', None), ('Время полёта', None), ('Крейсерская скорость', None)]


# ---------------------------------------------------------------- шапка и рамка
def header(b, sheet, x0, x1, y0):
    h = 48 if b.phone else 44
    b.rect(x0, y0, x1, y0 + h, 0, bg='paper')
    if b.phone:
        cells = [(96, None, 'Терсков', 'sb'), (70, None, 'Почта', 'link'), (92, None, 'Telegram', 'link'),
                 (None, 'Лист', f'{sheet} из 5', 'd'), (46, None, 'Ещё', 'r')]
    else:
        cells = [(232, None, 'Терсков А. И.', 'sbbig'), (250, 'Почта', 'terskovsasha06@gmail.com', 'link'),
                 (128, 'Telegram', '@kenopk', 'link'), (120, 'Резюме', 'PDF, RU / EN', 'link'),
                 (None, 'Раздел', SHEETS[sheet - 1], 'r'), (92, 'Тема', 'День' if b.theme == 'light' else 'Ночь', 'r'),
                 (104, 'Движение', 'включено', 'r'), (72, 'Язык', 'RU / EN', 'r'),
                 (56, 'Лист', str(sheet), 'dn'), (64, 'Листов', '5', 'dn')]
    fixed = sum(c[0] for c in cells if c[0])
    flex = (x1 - x0) - fixed
    x = x0
    for i, (w, label, value, st) in enumerate(cells):
        w = w or flex
        if label:
            b.draft(x + 8, y0 + 3, label, 14, 'ink-muted', True, 'la')
            vy = y0 + 22
        else:
            vy = y0 + (h - 18) / 2 - 1
        if st == 'sbbig':
            b.text(x + 12, y0 + 11, value, F('sb', 18))
        elif st == 'sb':
            b.text(x + 10, y0 + 13, value, F('sb', 17))
        elif st == 'link':
            b.link(x + (8 if label else 10), vy - 2 if label else y0 + 13, value, F('r', 15))
        elif st == 'dn':
            b.draft(x + w / 2, y0 + 40, value, 20, 'ink', False, 'ms')
        elif st == 'd':
            b.draft(x + 8, y0 + 3, 'Лист', 14, 'ink-muted', True)
            b.draft(x + 8, y0 + 42, value, 16, 'ink', False, 'ls')
        elif st == 'r':
            b.text(x + (8 if label else 10), vy if label else y0 + 14, value, F('r', 15))
        x += w
        if i < len(cells) - 1:
            b.line([(x, y0), (x, y0 + h)], 2)
    b.rect(x0, y0, x1, y0 + h, 2)
    return y0 + h


def frame(b, page_h, marks):
    """Рамка листа (fixed) и поле подшивки с высотомером. marks — [(y, 'О себе', '24 км')]."""
    if b.phone:
        b.rect(8, 8, b.w - 8, page_h - 8, 2)
        return 8, b.w - 8
    L, T, R = 56, 14, b.w - 14
    b.rect(0, 0, L, page_h, 0, bg='paper')
    b.rect(0, 0, b.w, T, 0, bg='paper')
    b.rect(R, 0, b.w, page_h, 0, bg='paper')
    b.rect(0, page_h - 14, b.w, page_h, 0, bg='paper')
    b.rect(L, T, R, page_h - 14, 2)
    # высотомер: вертикальная размерная шкала в поле подшивки
    x = 34
    b.line([(x, T + 60), (x, page_h - 30)], 1, 'line-thin')
    for i, (y, name, alt) in enumerate(marks):
        b.line([(x - 8, y), (x + 8, y)], 2 if i == 0 else 1, 'signal' if i == 0 else 'ink')
        label = f'{alt}   {name}'
        lw = int(b.tw(label, F('d', 14))) + 24
        layer = Image.new('RGBA', (lw, 30), (0, 0, 0, 0))
        tmp = Board.__new__(Board)
        tmp.im, tmp.d, tmp.c, tmp.theme, tmp.w = layer, ImageDraw.Draw(layer), b.c, b.theme, lw
        tmp.draft(6, 21, label, 14, 'signal' if i == 0 else 'ink-muted', True, 'ls')
        layer = layer.rotate(90, expand=True)
        b.im.alpha_composite(layer, (x - 28, int(y + 14)))
    # маркер текущей высоты (у блока 1)
    y = marks[0][0]
    b.d.polygon([(x + 10, y), (x + 20, y - 4), (x + 20, y + 4)], fill=b.c['signal'])
    return L, R


def sheet_title(b, x0, x1, y, title, note, right=None):
    h = 56
    b.rect(x0, y, x1, y + h, 0, bg='paper')
    b.text(x0 + 24 if not b.phone else x0 + 12, y + 13, title, F('sb', 26 if b.phone else 32))
    if note:
        if b.phone:
            pass
        else:
            b.text(x0 + 24 + b.tw(title, F('sb', 32)) + 24, y + 24, note, F('i', 14), 'ink-muted')
    if right:
        right(b, y, h)
    b.rect(x0, y, x1, y + h, 2)
    y2 = y + h
    if note and b.phone:
        b.rect(x0, y2, x1, y2 + 36, 0, bg='paper')
        b.text(x0 + 12, y2 + 9, note, F('i', 14), 'ink-muted')
        b.rect(x0, y2 - 2, x1, y2 + 36, 1, 'line-thin')
        b.line([(x0, y2 + 36), (x1, y2 + 36)], 2)
        b.line([(x0, y2), (x0, y2 + 36)], 2)
        b.line([(x1, y2), (x1, y2 + 36)], 2)
        y2 += 36
    return y2


# ---------------------------------------------------------------- блоки
def block_about(b, x0, x1, y0, y1):
    ph = b.phone
    nx = x0 + (16 if ph else 40)
    ny = y0 + (28 if ph else 150)
    size = 44 if ph else 72
    for i, s in enumerate(['Терсков', 'Александр', 'Ильич']):
        b.text(nx, ny + i * size * 0.95, s, F('sb', size))
    y = ny + 3 * size * 0.95 + (10 if ph else 16)
    y = b.para(nx, y, ROLE, F('i', 15 if not ph else 14), 300 if ph else 420, 20, 'ink-muted') + 16
    cols = [148, 202] if ph else [150, 230]
    y, _ = b.table(nx, y, cols, [[('Дата рождения', 'd'), ('04.09.2006', 'dv')],
                                 [('Образование', 'd'), ('среднее профессиональное', 'b')]], rowh=44 if ph else 38)
    # дрон (3D-сцена, холст дрона над сеткой)
    dr = DRONE()
    if ph:
        zw = x1 - x0 - 8
        zx, zy = x0 + 4, y + 36
    else:
        zw = 600
        zx, zy = x0 + 430, y0 + 160
    scale = zw / dr.width
    d2 = dr.resize((int(dr.width * scale), int(dr.height * scale)), Image.LANCZOS)
    b.im.alpha_composite(d2, (int(zx), int(zy)))

    def P(px, py):
        return (zx + px * scale, zy + py * scale)
    # размер «размах крыла» по законцовкам, параллельно крылу (появляется после прилёта)
    b.dim(P(84, 350), P(1046, 474), '[УТОЧНИТЬ]', off=250 * scale,
          label_fill='signal', size=16 if not ph else 14)
    # технические характеристики — одна сторона (справа), только после прилёта
    if ph:
        rows = CALLOUTS[:4]
        cols = [44, 190, x1 - x0 - 24 - 234]
        tx, ty = x0 + 12, zy + d2.height + 24
    else:
        rows = CALLOUTS
        cols = [44, 160, 116]
        tx, ty = x1 - 24 - sum(cols), y0 + 190
    body = []
    for i, (name, note) in enumerate(rows):
        body.append([(str(i + 1), 'dn'), name, (note or '[УТОЧНИТЬ]', 'i' if note else 'sig')])
    bottom, _ = b.table(tx, ty, cols, body, head=['Поз.', 'Характеристика', 'Значение'], rowh=44 if ph else 34)
    # выноски к деталям: короткие, у самой детали; номер = позиция в таблице
    lead = {2: ((268, 440), (-70, -84), 'left'), 3: ((762, 330), (60, -96), 'right'), 4: ((640, 404), (80, -150), 'right')}
    for pos, ((ax, ay), (dx, dy), side) in lead.items():
        if ph and pos == 4:
            continue
        p = P(ax, ay)
        k = 0.62 if ph else 1
        b.leader(p, p[0] + dx * k, p[1] + dy * k, str(pos), side)
    # подсказка прокрутки
    if not ph:
        hx, hy = nx, y1 - 70
        b.line([(hx + 4, hy - 4), (hx + 4, hy + 30)], 1)
        b.arrow((hx + 4, hy + 34), (hx + 4, hy))
        b.text(hx + 18, hy + 6, 'Прокрутите вниз: камера с дроном набирает высоту', F('i', 14), 'ink-muted')
    return bottom


def block_education(b, x0, x1, y):
    ph = b.phone
    y = sheet_title(b, x0, x1, y, 'Образование', '12 документов, номера бланков на сканах закрыты') + (16 if ph else 24)
    ix = x0 + (0 if ph else 24)
    W = (x1 - x0) - (0 if ph else 48)
    dip = CERTS[0]
    rows = [
        [('1', 'dn'), ('Сосновский центр обучения', 'sb'), ('[УТОЧНИТЬ] документ и программа', 'sig'), ('[УТОЧНИТЬ]', 'sig')],
        [('2', 'dn'), ('СПб ГБПОУ «Петровский колледж»', 'sb'),
         'Диплом СПО с отличием: 09.02.01 «Компьютерные системы и комплексы», квалификация «техник по компьютерным системам»', ('2026', 'dv')],
        [('3', 'dn'), ('Повышение квалификации и профобучение', 'sb'),
         '4 удостоверения о ПК, 2 свидетельства о профессии рабочего, 2 программы, 3 сертификата эксперта и участника', ('2023–2026', 'dv')],
    ]
    if ph:
        cols = [40, W - 40]
        body = []
        for r in rows:
            body.append([r[0], r[1]])
            body.append(['', r[2] if isinstance(r[2], tuple) else (r[2], 'r')])
        y, _ = b.table(ix, y, cols, [[a, c] for a, c in body], head=['Поз.', 'Учреждение, что получено'], rowh=44)
    else:
        cols = [56, 330, W - 56 - 330 - 140, 140]
        y, _ = b.table(ix, y, cols, rows, head=['Поз.', 'Учреждение', 'Что получено', 'Годы'], rowh=44)
    y += 24 if ph else 32
    # альбом документов: таблица с общими линиями, не карточки
    ncol = 2 if ph else 4
    cw = W / ncol
    th = int(cw * 0.66)
    caph = 84 if ph else 60
    rows_n = math.ceil(len(CERTS) / ncol)
    b.rect(ix, y, ix + W, y + rows_n * (th + caph), 0, bg='paper')
    for i, c in enumerate(CERTS):
        r, k = divmod(i, ncol)
        cx, cy = ix + k * cw, y + r * (th + caph)
        hover = (i == 1 and not ph)
        thumb = Image.open(ROOT / c['thumb']['src'] if isinstance(c['thumb'], dict) and 'src' in c['thumb'] else ROOT / 'assets/certs' / c['slug'] / 'thumb.webp').convert('RGBA')
        pad = 14 if not ph else 10
        aw, ah = cw - 2 * pad, th - 2 * pad - 6
        sc = min(aw / thumb.width, ah / thumb.height)
        t2 = thumb.resize((int(thumb.width * sc), int(thumb.height * sc)), Image.LANCZOS)
        tx = int(cx + (cw - t2.width) / 2)
        ty = int(cy + pad + 6 + (ah - t2.height) / 2)
        b.im.alpha_composite(t2, (tx, ty))
        b.rect(tx, ty, tx + t2.width, ty + t2.height, 1, 'line-thin')
        # номер позиции в углу ячейки
        b.rect(cx, cy, cx + 34, cy + 26, 1, 'line-thin', bg='paper')
        b.draft(cx + 17, cy + 21, str(i + 1), 16, 'ink', False, 'ms')
        title, year, hours = CERT_SHORT[c['slug']]
        capy = cy + th
        if hover:
            b.rect(cx, capy, cx + cw, capy + caph, 0, bg='paper-2')
        b.line([(cx, capy), (cx + cw, capy)], 1, 'line-thin')
        f = F('sb', 15)
        lines = b.wrap(title, f, cw - 24)
        b.text(cx + 12, capy + 8, lines[0], f)
        if ph and len(lines) > 1:
            l2 = ' '.join(lines[1:])
            while b.tw(l2, f) > cw - 24:
                l2 = l2[:-2].rstrip() + '…' if not l2.endswith('…') else l2[:-3].rstrip() + '…'
            b.text(cx + 12, capy + 28, l2, f)
        if len(lines) > 1 and not ph:
            meta_y = capy + 8 + 20
            b.text(cx + 12 + b.tw(lines[0], f) + 0, capy + 8, '', f)
            b.text(cx + 12, meta_y, ' '.join(lines[1:]), f)
            meta = None
        meta = year + (f', {hours}' if hours else '')
        mf = F('i', 14)
        mx = cx + cw - 12 - b.tw(meta, mf)
        b.text(cx + 12 if ph else mx, capy + caph - 24, meta, mf, 'signal' if '[' in meta else 'ink-muted')
        if k < ncol - 1:
            b.line([(cx + cw, cy), (cx + cw, cy + th + caph)], 1, 'line-thin')
        if r < rows_n - 1:
            b.line([(cx, cy + th + caph), (cx + cw, cy + th + caph)], 1, 'line-thin')
        if hover:
            b.rect(cx + 2, cy + 2, cx + cw - 2, cy + th + caph - 2, 2, 'signal')
            b.text(cx + 12, capy + caph - 24, 'Открыть', F('r', 14), 'signal')
    b.rect(ix, y, ix + W, y + rows_n * (th + caph), 2)
    y += rows_n * (th + caph)
    return y


def block_experience(b, x0, x1, y):
    ph = b.phone
    y = sheet_title(b, x0, x1, y, 'Опыт', 'СПб ГБПОУ «Петровский колледж», Санкт-Петербург') + (16 if ph else 24)
    ix = x0 + (0 if ph else 24)
    W = (x1 - x0) - (0 if ph else 48)
    head, tech = EXP[0], EXP[1]
    # размерная цепь по оси времени: январь 2024 → декабрь 2026
    months = 36

    if not ph:
        b.rect(ix, y, ix + W, y + 176, 0, bg='paper')
        ax0, ax1 = ix + 40, ix + W - 40
        ay = y + 128
        mx = lambda m: ax0 + (ax1 - ax0) * m / months
        b.line([(ax0, ay), (ax1, ay)], 2)
        for m, lab, an in ((0, 'январь 2024', 'ls'), (12, '2025', 'ms'), (24, '2026', 'rs'), (26, 'март 2026', 'ls'), (35.7, 'декабрь 2026', 'rs')):
            b.line([(mx(m), ay - 6), (mx(m), ay + 6)], 1)
            b.draft(mx(m), ay + 26, lab, 14, 'ink-muted', True, an)
        b.dim((mx(0), ay), (mx(26), ay), '2 года 2 мес.', off=-58)
        b.dim((mx(26), ay), (mx(35.7), ay), '9 мес.', off=-58, dashed_end=True)
        b.text((mx(0) + mx(26)) / 2, ay - 100, 'Техник', F('sb', 18), 'ink', 'ma')
        b.text((mx(26) + mx(35.7)) / 2, ay - 100, 'Заведующий', F('sb', 18), 'ink', 'ma')
        b.rect(ix, y, ix + W, y + 176, 2)
        y += 176
        cols = [W * 0.42, W * 0.58]
        cells = []
        for item in (tech, head):
            pts = '\n'.join('– ' + p['ru'] for p in item['points'])
            cells.append(pts)
        # две колонки обязанностей одной таблицей (шапка — должность и период)
        cy = y
        hh = 48
        b.rect(ix, cy, ix + W, cy + hh, 0, bg='paper-2')
        cx = ix
        for i, item in enumerate((tech, head)):
            b.text(cx + 12, cy + 7, item['position']['ru'], F('sb', 15))
            b.text(cx + 12, cy + 26, item['period']['ru'], F('i', 14), 'ink-muted')
            cx += cols[i]
        cy += hh
        b.line([(ix, cy), (ix + W, cy)], 2)
        maxh = 0
        for i, item in enumerate((tech, head)):
            hh2 = 12
            for p in item['points']:
                hh2 += len(b.wrap(p['ru'], F('r', 14), cols[i] - 40)) * 19 + 6
            maxh = max(maxh, hh2 + 6)
        b.rect(ix, cy + 1, ix + W, cy + maxh, 0, bg='paper')
        cx = ix
        for i, item in enumerate((tech, head)):
            yy = cy + 12
            for p in item['points']:
                lines = b.wrap(p['ru'], F('r', 14), cols[i] - 40)
                b.text(cx + 12, yy, '–', F('r', 14))
                for ln in lines:
                    b.text(cx + 28, yy, ln, F('r', 14))
                    yy += 19
                yy += 6
            maxh = max(maxh, yy - cy + 6)
            cx += cols[i]
        b.rect(ix, cy, ix + W, cy + maxh, 0, bg=None)
        # фон под колонками
        layer_y = cy
        b.line([(ix + cols[0], y), (ix + cols[0], cy + maxh)], 1, 'line-thin')
        b.rect(ix, y, ix + W, cy + maxh, 2)
        # заливка под текст (рисовали поверх неба — подложим бумагу ниже текста)
        y = cy + maxh
    else:
        # вертикальная ось времени слева, должности справа
        top = y
        blocks = []
        for item in (head, tech):
            hdr = [(item['position']['ru'], 'sb')]
            blocks.append(item)
        b.rect(ix, y, ix + W, y + 10, 0, bg='paper')
        yy = y + 14
        axis_x = ix + 30
        entries = []
        content_w = W - 64
        # предварительный расчёт высот
        for item, dur, dashed in ((head, '9 мес.', True), (tech, '2 года 2 мес.', False)):
            h = 26 + 20 + 8
            for p in item['points']:
                h += len(b.wrap(p['ru'], F('r', 14), content_w - 16)) * 19 + 6
            entries.append((item, dur, dashed, h + 12))
        total = sum(e[3] for e in entries) + 20
        b.rect(ix, y, ix + W, y + total, 0, bg='paper')
        cy = y + 12
        for item, dur, dashed, h in entries:
            b.dim((axis_x, cy + h - 6), (axis_x, cy + 6), '', off=0, dashed_end=dashed, ext=False)
            layer = Image.new('RGBA', (160, 30), (0, 0, 0, 0))
            ImageDraw.Draw(layer).text((80, 20), dur, font=F('d', 14), fill=b.c['ink'], anchor='ms')
            layer = layer.rotate(90, expand=True)
            b.im.alpha_composite(layer, (int(axis_x - 26), int(cy + h / 2 - 80)))
            b.line([(axis_x - 8, cy + 6), (axis_x + 8, cy + 6)], 1)
            tx = ix + 56
            b.text(tx, cy + 4, item['position']['ru'] if len(item['position']['ru']) < 30 else 'Заведующий учебной мастерской,', F('sb', 16))
            off = 0
            if len(item['position']['ru']) >= 30:
                b.text(tx, cy + 24, 'преподаватель', F('sb', 16))
                off = 20
            b.text(tx, cy + 26 + off, item['period']['ru'], F('i', 14), 'ink-muted')
            yy = cy + 52 + off
            for p in item['points']:
                b.text(tx, yy, '–', F('r', 14))
                for ln in b.wrap(p['ru'], F('r', 14), content_w - 16):
                    b.text(tx + 14, yy, ln, F('r', 14))
                    yy += 19
                yy += 6
            cy += h + off
        b.line([(axis_x - 8, cy - 6), (axis_x + 8, cy - 6)], 1)
        b.rect(ix, y, ix + W, cy + 8, 2)
        y = cy + 8
    # навыки
    y += 24 if ph else 32
    rows = [[(s['label']['ru'], 'd'), s['text']['ru']] for s in SKILLS]
    cols = [130, W - 130] if ph else [260, W - 260]
    y, _ = b.table(ix, y, cols, rows, head=['Навык', 'Чем владею'], rowh=44 if ph else 36)
    return y


def ratio_bar(b, y, h):
    """«Около 70 % компонентов российские» — 10 клеток, 7 закрашены (данные site.json)."""
    x = b.w - 14 - 24 - 10 * 18
    for i in range(10):
        b.rect(x + i * 18, y + 30, x + i * 18 + 14, y + 44, 1, 'ink', bg='ink' if i < 7 else None)
    b.text(x - 8 - b.tw('Около 70 % компонентов на моих платах российские', F('i', 14)), y + 28,
           'Около 70 % компонентов на моих платах российские', F('i', 14), 'ink-muted')
    b.draft(x, y + 22, '7 из 10', 14, 'ink-muted', True, 'ls')


def block_projects(b, x0, x1, y, page_h):
    ph = b.phone
    y = sheet_title(b, x0, x1, y, 'Пет-проекты', '7 моделей в 3D, все в разработке', None if ph else ratio_bar) + (0 if ph else 0)
    ix = x0 + (0 if ph else 24)
    W = (x1 - x0) - (0 if ph else 48)
    if ph:
        # строка «~70 %» под заголовком
        b.rect(x0, y, x1, y + 44, 0, bg='paper')
        for i in range(10):
            b.rect(x0 + 12 + i * 15, y + 16, x0 + 12 + i * 15 + 11, y + 27, 1, 'ink', bg='ink' if i < 7 else None)
        b.text(x0 + 172, y + 12, 'Около 70 % компонентов', F('i', 14), 'ink-muted')
        b.text(x0 + 172, y + 12, '', F('i', 14))
        b.rect(x0, y - 2, x1, y + 44, 2)
        y += 44
    # глава проекта (пример: 4-я, ter-1)
    slug, pj = [p for p in PROJECTS if p[0] == 'ter-1'][0]
    idx = [p[0] for p in PROJECTS if p[1].get('featured')].index(slug)
    sc = pj['showcase']
    model, (ox, oy) = TER1()
    chap_h = 520
    top = y + (24 if not ph else 16)
    if ph:
        vx0, vy0, vx1, vy1 = x0 + 4, top, x1 - 4, top + 300
    else:
        vx0, vy0, vx1, vy1 = ix, top, ix + W - 470, top + chap_h - 40
    # рамка вида (тонкая) и обозначение вида
    b.rect(vx0, vy0, vx1, vy1, 1, 'line-thin')
    b.rect(vx0, vy0, vx0 + (150 if not ph else 120), vy0 + (44 if not ph else 36), 0, bg='paper')
    b.draft(vx0 + 12, vy0 + (32 if not ph else 27), f'Вид {VIEWS[idx]}', 28 if not ph else 22, 'ink', True, 'ls')
    b.rect(vx0, vy0, vx0 + (150 if not ph else 120), vy0 + (44 if not ph else 36), 1, 'line-thin')
    mw = (vx1 - vx0) * (0.78 if not ph else 0.86)
    s = mw / model.width
    m2 = model.resize((int(model.width * s), int(model.height * s)), Image.LANCZOS)
    mx = int((vx0 + vx1) / 2 - m2.width / 2)
    my = int((vy0 + vy1) / 2 - m2.height / 2 + (10 if not ph else 14))
    # ось вращения — штрихпунктир
    cxm = (vx0 + vx1) / 2
    b.dashed((cxm, vy0 + 50), (cxm, vy1 - 10), (16, 4, 2, 4), 1, 'line-thin')
    b.im.alpha_composite(m2, (mx, my))
    M = lambda px, py: (mx + (px - ox) * s, my + (py - oy) * s)
    pts = {'1': (560, 370), '2': (505, 238), '3': (790, 262)}
    names = [h['label']['ru'] for h in sc['hotspots']]
    # спецификация главы
    if ph:
        tx, ty, cols = x0 + 4, vy1 + 12, [44, W - 52]
    else:
        tx, ty, cols = vx1 + 24, vy0, [150, 446 - 150]
    head = [('Обозначение', 'd'), (sc['shortTitle']['ru'], 'h3')]
    rows = [[('Наименование', 'd'), sc['tagline']['ru']], [('Статус', 'd'), 'в разработке']]
    if ph:
        rows = [[('Поз.', 'd'), (sc['shortTitle']['ru'], 'h3')], ['', sc['tagline']['ru']], ['', ('в разработке', 'i')]]
        body = rows + [[(str(i + 1), 'dn'), n] for i, n in enumerate(names)] + [['', '']]
        endy, hs = b.table(tx, ty, [44, x1 - x0 - 8 - 44], body, rowh=44)
        last_y = endy - hs[-1]
        b.link(tx + 56, last_y + 12, 'Описание проекта', F('r', 14))
    else:
        body = rows + [[('Узел ' + str(i + 1), 'd'), n] for i, n in enumerate(names)] + [[('Страница', 'd'), 'Описание проекта']]
        endy, hs = b.table(tx, ty, cols, body, head=head, rowh=40)
        last_y = endy - hs[-1]
        b.rect(tx + 151, last_y + 1, tx + sum(cols) - 1, endy - 1, 0, bg='paper')
        b.link(tx + 162, last_y + 9, 'Описание проекта', F('r', 14))
        b.draft(tx + 12, endy + 30, f'Проект {idx + 1} из 7. Вращение — жестом или мышью', 14, 'ink-muted', True, 'ls')
    # выноски к узлам (после state: ready)
    for k, (px, py) in pts.items():
        p = M(px, py)
        if ph:
            b.leader(p, p[0] + 30, p[1] - 46, k, 'right')
        else:
            dx, dy, sd = {'1': (-150, 150, 'left'), '2': (-90, -70, 'left'), '3': (120, -70, 'right')}[k]
            b.leader(p, p[0] + dx, p[1] + dy, k, sd)
    y = max(vy1, endy) + (40 if not ph else 24)
    # индекс всех проектов
    rows = []
    vi = 0
    for i, (sl, p) in enumerate(PROJECTS):
        feat = p.get('featured')
        title = p['title']['ru']
        rows.append([(str(i + 1), 'dn'), title,
                     (f'вид {VIEWS[vi]}' if feat else '—', 'dv' if feat else 'r'),
                     ('в разработке', 'i')] if not ph else [(str(i + 1), 'dn'), title, ((f'вид {VIEWS[vi]}' if feat else '—'), 'dv' if feat else 'r')])
        if feat:
            vi += 1
    if ph:
        cols = [40, W - 40 - 80, 80]
        head = ['Поз.', 'Наименование', '3D']
    else:
        cols = [56, W - 56 - 140 - 170, 140, 170]
        head = ['Поз.', 'Наименование', 'Модель 3D', 'Статус']
    y, _ = b.table(ix, y, cols, rows, head=head, rowh=44 if ph else 34, fills={4: 'paper-2'} if not ph else None)
    return y


def stamp(b, x0, y0, x1):
    """Основная надпись (образ формы 1): контакты вместо граф «Пров.», «Утв.»."""
    left_rows = [('Разраб.', 'Терсков А. И.', False), ('Почта', 'terskovsasha06@gmail.com', True),
                 ('Telegram', '@kenopk', True), ('GitHub', 'github.com/kenopk', True),
                 ('GitFlic', 'gitflic.ru/user/kenopk', True), ('Резюме', 'PDF, RU / EN', True), ('Дата', '12.2026', False)]
    if b.phone:
        rows = [[(l, 'd'), (v, 'b')] for l, v, _ in left_rows]
        y, hs = b.table(x0, y0, [104, x1 - x0 - 104], [[('Обозначение', 'd'), ('kenopk', 'dv')],
                                                     [('Наименование', 'd'), ('Терсков Александр Ильич. Сайт-резюме', 'sb')]] + rows +
                        [[('Лист', 'd'), ('5 из 5', 'dv')]], rowh=48)
        yy = y0 + sum(hs[:2])
        for i, (l, v, link) in enumerate(left_rows):
            if link:
                f = F('r', 15)
                base = yy + 9 + f.getmetrics()[0] + 2
                b.line([(x0 + 116, base), (x0 + 116 + b.tw(v, f), base)], 1)
            yy += hs[2 + i]
        return y
    W = x1 - x0
    rh = 32
    lw = [96, 224]
    H = rh * len(left_rows)
    b.rect(x0, y0, x1, y0 + H, 0, bg='paper')
    for i, (l, v, link) in enumerate(left_rows):
        yy = y0 + i * rh
        b.draft(x0 + 8, yy + 8, l, 14, 'ink-muted', True)
        if link:
            b.link(x0 + lw[0] + 10, yy + 6, v, F('r', 15))
        else:
            b.text(x0 + lw[0] + 10, yy + 6, v, F('r', 15))
        if i:
            b.line([(x0, yy), (x0 + sum(lw), yy)], 1, 'line-thin')
    b.line([(x0 + lw[0], y0), (x0 + lw[0], y0 + H)], 1, 'line-thin')
    rx = x0 + sum(lw)
    b.line([(rx, y0), (rx, y0 + H)], 2)
    # правая часть: обозначение / наименование + лист / город
    b.draft((rx + x1) / 2, y0 + 44, 'kenopk', 28, 'ink', True, 'ms')
    b.line([(rx, y0 + 64), (x1, y0 + 64)], 2)
    nx1 = x1 - 150
    b.text(rx + 14, y0 + 78, 'Терсков Александр Ильич', F('sb', 18))
    b.text(rx + 14, y0 + 102, 'Сайт-резюме', F('i', 15), 'ink-muted')
    b.line([(nx1, y0 + 64), (nx1, y0 + 160)], 2)
    b.line([(nx1, y0 + 96), (x1, y0 + 96)], 1, 'line-thin')
    b.line([(nx1 + 75, y0 + 64), (nx1 + 75, y0 + 160)], 1, 'line-thin')
    b.draft(nx1 + 8, y0 + 72, 'Лист', 14, 'ink-muted', True)
    b.draft(nx1 + 83, y0 + 72, 'Листов', 14, 'ink-muted', True)
    b.draft(nx1 + 37, y0 + 140, '5', 20, 'ink', False, 'ms')
    b.draft(nx1 + 112, y0 + 140, '5', 20, 'ink', False, 'ms')
    b.line([(rx, y0 + 160), (x1, y0 + 160)], 2)
    b.text(rx + 14, y0 + 176, 'Санкт-Петербург, 2026', F('r', 15))
    b.rect(x0, y0, x1, y0 + H, 2)
    return y0 + H


def block_contacts(b, x0, x1, y):
    ph = b.phone
    y = sheet_title(b, x0, x1, y, 'Контакты', 'Почта, Telegram, GitHub и GitFlic') + (16 if ph else 32)
    if ph:
        y = stamp(b, x0 + 0, y, x1)
        return y + 24
    ix = x0 + 24
    b.rect(ix, y, ix + 420, y + 120, 0, bg='paper')
    b.text(ix + 16, y + 16, 'Пишите на почту или в Telegram.', F('sb', 18))
    b.text(ix + 16, y + 46, 'Резюме в PDF на русском и английском', F('r', 15))
    b.text(ix + 16, y + 66, 'есть в шапке и в штампе справа.', F('r', 15))
    b.text(ix + 16, y + 94, 'Телефон на сайте не публикуется.', F('i', 14), 'ink-muted')
    b.rect(ix, y, ix + 420, y + 120, 2)
    y = stamp(b, x1 - 760, y, x1)
    return y + 14


# ---------------------------------------------------------------- страница
def page(w, theme):
    ph = w < 600
    H = 6200 if not ph else 7400
    b = Board(w, H, theme)
    # посчитать раскладку прогоном на черновике было бы честнее; здесь — фиксированные отметки
    paint_sky(b, 0, H, H)
    L, R = (8, w - 8) if ph else (56, w - 14)
    paint_grid(b, L, 0, R, H, 40 if ph else 56)
    y_head0 = 8 if ph else 14
    # блок 1 (первый экран)
    first_h = 844 if ph else 900
    about_bottom = block_about(b, L, R, y_head0 + (48 if ph else 44), first_h)
    y = max(first_h, about_bottom) + (24 if ph else 40)
    marks = [(y_head0 + 90, SHEETS[0], '24 км')]
    y2 = block_education(b, L, R, y)
    marks.append((y, SHEETS[1], '27 км'))
    y = y2 + (48 if ph else 64)
    marks.append((y, SHEETS[2], '31 км'))
    y = block_experience(b, L, R, y) + (48 if ph else 64)
    marks.append((y, SHEETS[3], '34–37 км'))
    y = block_projects(b, L, R, y, H) + (48 if ph else 64)
    marks.append((y, SHEETS[4], '40 км'))
    y = block_contacts(b, L, R, y)
    H2 = y + (8 if ph else 14)
    b.im = b.im.crop((0, 0, w, H2))
    b.d = ImageDraw.Draw(b.im)
    frame(b, H2, marks)
    header(b, 1, L, R, y_head0)
    return b.im.convert('RGB')


def viewer(w, theme):
    """Окно просмотра документа (<dialog>): лист со штампом-строкой и страницей скана."""
    ph = w < 600
    h = 844 if ph else 900
    base = page(w, theme).crop((0, 900 if not ph else 844, w, (900 if not ph else 844) + h))
    b = Board(w, h, theme)
    b.im = base.convert('RGBA')
    b.d = ImageDraw.Draw(b.im)
    scrim = Image.new('RGBA', b.im.size, b.c['scrim'])
    b.im.alpha_composite(scrim)
    b.d = ImageDraw.Draw(b.im)
    m = 8 if ph else 40
    x0, y0, x1, y1 = m, m, w - m, h - m
    b.rect(x0, y0, x1, y1, 0, bg='paper')
    c = CERTS[5]  # свидетельство монтажника: 2 страницы
    # строка-штамп
    rh = 48 if ph else 52
    if ph:
        cells = [(None, 'Поз. 6 из 12', 'Монтажник РЭА, 3 разряд'), (88, None, 'Закрыть')]
    else:
        cells = [(130, 'Поз.', '6 из 12'), (None, 'Документ', 'Свидетельство о профессии рабочего: «Монтажник радиоэлектронной аппаратуры и приборов», 3 разряд'),
                 (250, 'Организация', 'ЦОПП Санкт-Петербурга'), (190, 'Период', '23.09–11.11.2025'), (80, 'Часов', '144'),
                 (110, None, 'Закрыть')]
    fixed = sum(cw for cw, _, _ in cells if cw)
    flex = (x1 - x0) - fixed
    cx = x0
    for i, (cw, lab, val) in enumerate(cells):
        cw = cw or flex
        if lab:
            b.draft(cx + 10, y0 + 4, lab, 14, 'ink-muted', True)
            f = F('sb', 15) if i == (0 if ph else 1) else F('r', 15)
            s = val
            while b.tw(s, f) > cw - 24 and len(s) > 4:
                s = s[:-2]
            if s != val:
                s = s.rstrip(' ,:«') + '…'
            b.text(cx + 10, y0 + 24, s, f)
        else:
            b.text(cx + cw / 2, y0 + rh / 2, val, F('sb', 15), 'ink', 'mm')
        cx += cw
        if i < len(cells) - 1:
            b.line([(cx, y0), (cx, y0 + rh)], 2)
    b.line([(x0, y0 + rh), (x1, y0 + rh)], 2)
    # страница скана
    areaw = (x1 - x0) - (24 if ph else 200)
    areah = (y1 - y0 - rh - (64 if not ph else 120))
    py = int(y0 + rh + 16)
    for n in ((1, 2) if ph else (1,)):
        pg = Image.open(ROOT / 'assets/certs' / c['slug'] / f'page-{n}.webp').convert('RGBA')
        s = min(areaw / pg.width, areah / pg.height)
        p2 = pg.resize((int(pg.width * s), int(pg.height * s)), Image.LANCZOS)
        px = int((x0 + x1) / 2 - p2.width / 2)
        cut = ph and py + p2.height > y1 - 110
        if cut:
            p2 = p2.crop((0, 0, p2.width, max(0, y1 - 110 - py)))
        b.im.alpha_composite(p2, (px, py))
        b.rect(px, py, px + p2.width, py + p2.height, 1, 'line-thin')
        if ph and not cut:
            b.draft(px, py + p2.height + 20, f'Стр. {n}', 14, 'ink-muted', True, 'ls')
        py += p2.height + 32
    # нижняя строка: навигация
    by = y1 - (52 if not ph else 96)
    b.line([(x0, by), (x1, by)], 2)
    if ph:
        half = (x1 - x0) / 2
        b.text(x0 + half / 2, by + 24, 'Предыдущий', F('r', 15), 'ink', 'mm')
        b.text(x0 + half * 1.5, by + 24, 'Следующий', F('r', 15), 'ink', 'mm')
        b.line([(x0 + half, by), (x0 + half, by + 48)], 2)
        b.line([(x0, by + 48), (x1, by + 48)], 1, 'line-thin')
        b.draft(x0 + 12, by + 80, 'Стр. 1 из 2', 16, 'ink', True, 'ls')
        b.text(x1 - 12, by + 72, 'Увеличение жестом', F('i', 14), 'ink-muted', 'rm')
    else:
        b.text(x0 + 16, by + 16, 'Предыдущий документ', F('r', 15))
        b.line([(x0 + 200, by), (x0 + 200, y1)], 2)
        b.draft(x0 + 216, by + 34, 'Стр. 1 из 2', 16, 'ink', True, 'ls')
        b.line([(x0 + 330, by), (x0 + 330, y1)], 1, 'line-thin')
        b.draft(x0 + 346, by + 34, 'Масштаб: по окну', 16, 'ink', True, 'ls')
        b.text(x0 + 520, by + 17, 'Нажмите на скан для масштаба 1:1. Esc закрывает окно, стрелки листают документы', F('i', 14), 'ink-muted')
        b.line([(x1 - 200, by), (x1 - 200, y1)], 2)
        b.text(x1 - 184, by + 16, 'Следующий документ', F('r', 15))
        # кольцо фокуса на «Закрыть»
        fx0 = x1 - 110
        b.rect(fx0 + 5, y0 + 5, x1 - 5, y0 + rh - 5, 2, 'signal')
    b.rect(x0, y0, x1, y1, 2)
    return b.im.convert('RGB')


def palette_sheet():
    """Сводка: две темы, шрифты, линии — для отдела цвета и вёрстки."""
    W, H = 1440, 760
    out = Image.new('RGB', (W, H))
    for ti, theme in enumerate(('light', 'dark')):
        b = Board(W // 2, H, theme)
        c = TOK['theme'][theme]
        b.text(32, 28, 'Ватман, 07:00–18:59' if theme == 'light' else 'Синька, 19:00–06:59', F('sb', 26))
        y = 84
        for k in ('paper', 'paper-2', 'ink', 'ink-muted', 'line-thin', 'grid', 'signal'):
            b.rect(32, y, 96, y + 40, 1, 'ink', bg=k)
            b.draft(112, y + 4, k, 16, 'ink', False)
            b.text(112, y + 22, c[k]['value'], F('r', 14), 'ink-muted')
            b.para(300, y + 4, c[k]['role'], F('r', 14), 380, 18, 'ink')
            y += 62
        cc = c['contrast']
        b.text(32, y + 4, f"Контраст: тушь/бумага {cc['ink/paper']}, пояснения {cc['ink-muted/paper']}, сигнал {cc['signal/paper']}, тонкая линия {cc['line-thin/paper']}", F('i', 14), 'ink-muted')
        y += 40
        b.text(32, y, 'Терсков Александр Ильич', F('sb', 32))
        b.text(32, y + 44, 'Заголовок полужирный, IBM Plex Sans Condensed 600', F('sb', 18))
        b.text(32, y + 70, 'Пояснение курсивом, Plex Condensed 400 italic, 14 px', F('i', 14), 'ink-muted')
        b.draft(32, y + 112, 'Разраб.  Лист 2  Листов 5  Поз. 3  Вид А — Jura, наклон 15°', 16, 'ink', True, 'ls')
        b.line([(32, y + 132), (300, y + 132)], 2)
        b.text(312, y + 124, 's = 2 px', F('r', 14), 'ink-muted')
        b.line([(400, y + 132), (560, y + 132)], 1)
        b.text(572, y + 124, 's/2 = 1 px', F('r', 14), 'ink-muted')
        b.dim((40, y + 170), (300, y + 170), '[УТОЧНИТЬ]', label_fill='signal')
        b.dashed((340, y + 170), (560, y + 170), (16, 4, 2, 4), 1)
        out.paste(b.im.convert('RGB'), (ti * W // 2, 0))
    return out


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    made = []
    for w in (1440, 390):
        for theme in ('light', 'dark'):
            im = page(w, theme)
            p = OUT / f'page-{w}-{theme}.png'
            im.save(p, optimize=True)
            made.append((p.name, im.size))
    for w, theme in ((1440, 'light'), (390, 'dark')):
        im = viewer(w, theme)
        p = OUT / f'viewer-{w}-{theme}.png'
        im.save(p, optimize=True)
        made.append((p.name, im.size))
    im = palette_sheet()
    im.save(OUT / 'palette-type.png', optimize=True)
    made.append(('palette-type.png', im.size))
    for n, s in made:
        print(n, s)


if __name__ == '__main__':
    main()
