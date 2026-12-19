"""PNG-превью доски направления А и замер контраста по пикселям.
Рисует те же 4 экрана, что board/index.html, с теми же числами раскладки
(фон — numpy-рендер sky.py, плашки — размытие + цвет «иней» с альфой, текст — Jost).
Пишет previews/*.png и previews/contrast.json.
Запуск: python3 -I previews.py   (из папки tools)
"""
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageEnhance
from raster import draw_drone

HERE = os.path.dirname(os.path.abspath(__file__))
BOARD = os.path.join(HERE, '..', 'board')
OUT = os.path.join(HERE, '..', 'previews')
GEO = os.path.join(HERE, 'geo')
FONT = '/home/user/dl-fonts-a/jost/Jost[wght].ttf'
FONT_I = '/home/user/dl-fonts-a/jost/Jost-Italic[wght].ttf'
SITE = json.load(open(os.path.join(HERE, '../../../../content/site.json')))
UI = json.load(open(os.path.join(HERE, '../../../../content/ui.json')))
CFG = json.load(open(os.path.join(HERE, '../../../../content/drone.config.json')))

INK = (11, 27, 54)
PAPER = (246, 249, 253)
BEACON = (232, 52, 63)
GLASS_A = 0.60
GLASS_HEADER_A = 0.74
BLUR = 28

REPORT = {}

def lum(c):
    c = np.asarray(c, np.float64) / 255
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]

def ratio(a, b):
    la, lb = lum(a), lum(b)
    hi, lo = np.maximum(la, lb), np.minimum(la, lb)
    return (hi + 0.05) / (lo + 0.05)

def font(size, weight=400, italic=False):
    f = ImageFont.truetype(FONT_I if italic else FONT, size)
    f.set_variation_by_axes([weight])
    return f

def text(img, xy, s, size, weight=400, italic=False, fill=INK, width=None, lh=1.45, track=0.0):
    d = ImageDraw.Draw(img)
    f = font(size, weight, italic)
    lines = []
    for para in s.split('\n'):
        if width is None:
            lines.append(para); continue
        cur = ''
        for w in para.split(' '):
            t = (cur + ' ' + w).strip()
            if d.textlength(t, font=f) <= width: cur = t
            else: lines.append(cur); cur = w
        lines.append(cur)
    x, y = xy
    for ln in lines:
        if track:
            cx = x
            for ch in ln:
                d.text((cx, y), ch, font=f, fill=fill)
                cx += d.textlength(ch, font=f) + track * size
        else:
            d.text((x, y), ln, font=f, fill=fill)
        y += size * lh
    return y

def text_w(s, size, weight=400, italic=False):
    return ImageDraw.Draw(Image.new('L', (1, 1))).textlength(s, font=font(size, weight, italic))

def rrect_mask(size, r):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], r, fill=255)
    return m

def glass(img, box, r=24, a=GLASS_A, blur=BLUR, name=None, shadow=True):
    W, H = img.size
    fx0, fy0, fx1, fy1 = [int(v) for v in box]
    full_mask = rrect_mask((fx1 - fx0, fy1 - fy0), r)
    x0, y0, x1, y1 = max(0, fx0), max(0, fy0), min(W, fx1), min(H, fy1)
    pad = blur * 2
    cx0, cy0, cx1, cy1 = max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)
    region = img.crop((cx0, cy0, cx1, cy1)).convert('RGB').filter(ImageFilter.GaussianBlur(blur))
    region = ImageEnhance.Color(region).enhance(1.35)
    region = ImageEnhance.Brightness(region).enhance(1.04)
    region = region.crop((x0 - cx0, y0 - cy0, x0 - cx0 + (x1 - x0), y0 - cy0 + (y1 - y0)))
    arr = np.asarray(region, np.float64)
    arr = a * np.array(PAPER) + (1 - a) * arr
    # блик: диагональный, сверху слева, 0 → 14 % белого
    hh, ww = arr.shape[:2]
    yy, xx = np.mgrid[0:hh, 0:ww]
    t = np.clip(1 - (xx / max(ww, 1) * 0.35 + yy / max(hh, 1) * 0.65) / 0.55, 0, 1)
    arr = arr + (255 - arr) * (0.14 * t)[..., None]
    panel = Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), 'RGB').convert('RGBA')
    m = full_mask.crop((x0 - fx0, y0 - fy0, x1 - fx0, y1 - fy0))
    if shadow:
        sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
        ImageDraw.Draw(sh).rounded_rectangle([x0, y0 + 24, x1, y1 + 24], r, fill=(16, 40, 90, 60))
        sh = sh.filter(ImageFilter.GaussianBlur(28))
        img.alpha_composite(sh)
    img.paste(panel, (x0, y0), m)
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([fx0, fy0, fx1 - 1, fy1 - 1], r, outline=(255, 255, 255, 150), width=1)
    if fy0 >= 0:
        d.line([(fx0 + r, fy0 + 1), (fx1 - r, fy0 + 1)], fill=(255, 255, 255, 190), width=1)
    if name:
        bg = np.asarray(panel.convert('RGB'))[np.asarray(m) > 0]
        worst = bg[np.argmin(lum(bg))]
        REPORT.setdefault(name, {})['glass_worst_px'] = [int(v) for v in worst]
        REPORT[name]['ink_on_glass_worst'] = round(float(ratio(INK, worst)), 2)
    return (x0, y0, x1, y1)

def name_contrast(img, xy, s, size, weight, italic, key, lh=1.0):
    """Контраст ink под пикселями глифов имени (фон до отрисовки)."""
    mask = Image.new('L', img.size, 0)
    d = ImageDraw.Draw(mask)
    f = font(size, weight, italic)
    y = xy[1]
    for ln in s.split('\n'):
        d.text((xy[0], y), ln, font=f, fill=255); y += size * lh
    m = np.asarray(mask) > 128
    bg = np.asarray(img.convert('RGB'))[m]
    L = lum(bg); worst = bg[np.argmin(L)]
    REPORT.setdefault(key, {})['name_worst_bg'] = [int(v) for v in worst]
    REPORT[key]['name_contrast_worst'] = round(float(ratio(INK, worst)), 2)
    REPORT[key]['name_contrast_mean'] = round(float(np.mean(ratio(np.array(INK)[None, :], bg))), 2)
    REPORT[key]['name_bbox'] = list(map(int, mask.getbbox()))
    return mask.getbbox()

def arrow(img, x, y, size=14, w=2):
    """Стрелка «наружу» ↗ линиями (в Jost её нет; на сайте — инлайновый SVG)."""
    d = ImageDraw.Draw(img)
    d.line([(x, y + size), (x + size, y)], fill=INK, width=w)
    d.line([(x + size * 0.35, y), (x + size, y), (x + size, y + size * 0.65)], fill=INK, width=w, joint='curve')

def beacon(img, cx, cy, r=3):
    lay = Image.new('RGBA', img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(lay)
    d.ellipse([cx - r * 3, cy - r * 3, cx + r * 3, cy + r * 3], fill=(232, 52, 63, 46))
    lay = lay.filter(ImageFilter.GaussianBlur(r))
    ImageDraw.Draw(lay).ellipse([cx - r, cy - r, cx + r, cy + r], fill=BEACON)
    img.alpha_composite(lay)

def pill(img, box, label, size=15, weight=500, filled=False):
    x0, y0, x1, y1 = box
    d = ImageDraw.Draw(img)
    if filled:
        d.rounded_rectangle(box, (y1 - y0) // 2, fill=INK)
        col = PAPER
    else:
        d.rounded_rectangle(box, (y1 - y0) // 2, outline=INK + (255,), width=1)
        col = INK
    tw = text_w(label, size, weight)
    text(img, ((x0 + x1) / 2 - tw / 2, (y0 + y1) / 2 - size * 0.66), label, size, weight, fill=col)

def header(img, W, compact=False, active=None):
    m = 64 if not compact else 12
    h = 56 if not compact else 52
    y0 = 24 if not compact else 12
    glass(img, (m, y0, W - m, y0 + h), r=16, a=GLASS_HEADER_A, name='header' if not compact else 'header-phone', shadow=False)
    cy = y0 + h / 2
    if compact:
        text(img, (m + 16, cy - 11), SITE['name']['short']['ru'], 16, 500)
        x = W - m - 16
        for lab in ['Меню', 'EN', 'RU']:
            w = text_w(lab, 15, 500); x -= w
            text(img, (x, cy - 11), lab, 15, 500)
            if lab == 'RU':
                ImageDraw.Draw(img).line([(x, cy + 11), (x + w, cy + 11)], fill=INK, width=2)
            x -= 16
        return
    text(img, (m + 24, cy - 12), SITE['name']['short']['ru'], 17, 500)
    items = [UI['nav']['projects']['ru'], UI['nav']['skills']['ru'], UI['nav']['experience']['ru'], UI['nav']['contacts']['ru']]
    x = W - m - 24
    # справа налево: Анимации, RU EN, пункты
    lab = 'Анимации'
    w = text_w(lab, 15, 500); x -= w + 18
    beacon(img, x + 5, cy + 1, 3); text(img, (x + 16, cy - 11), lab, 15, 500)
    x -= 36
    for lab in ['EN', 'RU']:
        w = text_w(lab, 15, 500); x -= w
        text(img, (x, cy - 11), lab, 15, 500)
        if lab == 'RU':
            ImageDraw.Draw(img).line([(x, cy + 12), (x + w, cy + 12)], fill=INK, width=2)
        x -= 12
    x -= 28
    for lab in reversed(items):
        w = text_w(lab, 16, 450); x -= w
        text(img, (x, cy - 12), lab, 16, 450)
        if lab == active:
            ImageDraw.Draw(img).line([(x, cy + 13), (x + w, cy + 13)], fill=INK, width=2)
        x -= 30

def rail(img, W, H, active):
    """Капсула-высотомер: стекло, штрихи чернилами, текущий раздел — маяк."""
    n = 5; step = 32; x = W - 36; y0 = H * 0.52
    glass(img, (x - 14, y0 - 14, x + 14, y0 + (n - 1) * step + 14 + 18), r=14, a=GLASS_HEADER_A, shadow=False, name=f'rail{active}')
    d = ImageDraw.Draw(img)
    for i in range(n):
        y = y0 + 9 + i * step
        if i == active:
            beacon(img, x, y, 4)
        else:
            d.line([(x - 6, y), (x + 6, y)], fill=(11, 27, 54, 205), width=2)

def chips(img, items, x_right, y_mid, key):
    """Столбик чипов, правый край на x_right, по центру y_mid."""
    rows = []
    for it in items:
        lab, val = it['label']['ru'], it['value']['ru']
        w = max(text_w(lab, 13, 450), text_w(val, 16, 500)) + 36
        rows.append((lab, val, w))
    wmax = max(r[2] for r in rows)
    rows = [(a, b, wmax) for a, b, _ in rows]
    h = 56; gap = 10
    total = len(rows) * h + (len(rows) - 1) * gap
    y = y_mid - total / 2
    boxes = []
    for i, (lab, val, w) in enumerate(rows):
        b = (x_right - w, y, x_right, y + h)
        glass(img, b, r=14, name=f'{key}-chip{i}', shadow=False)
        text(img, (b[0] + 18, y + 8), lab, 13, 450)
        text(img, (b[0] + 18, y + 26), val, 16, 520)
        boxes.append(b); y += h + gap
    return boxes

def frame_hero():
    W, H = 1440, 900
    img = Image.open(os.path.join(BOARD, 'img/sky-hero.webp')).convert('RGBA')
    # Дрон ≈ половина ширины, над горизонтом, справа
    dbox = draw_drone(img, f'{GEO}/drone-hero.json', 1010, 262, 720)
    REPORT.setdefault('hero', {})['drone_box'] = dbox
    # имя: Jost Italic 280, 148 px, база на горизонте + 34
    nm = SITE['name']['short']['ru']
    ny = 418
    nb = name_contrast(img, (58, ny), nm, 148, 280, True, 'hero')
    text(img, (58, ny), nm, 148, 280, True)
    items = [i for i in CFG['callouts']['items'] if 'desktop' in i['showOn']][:4]
    boxes = chips(img, items, dbox[0] + 40, 250, 'hero')
    tn = UI['scene']['modelTemporary']['ru']; tw = text_w(tn, 13, 450) + 24
    glass(img, (boxes[0][2] - tw, 392, boxes[0][2], 392 + 26), r=13, a=GLASS_HEADER_A, shadow=False, name='hero-temp-note')
    text(img, (boxes[0][2] - tw + 12, 395), tn, 13, 450)
    # плашка героя
    pb = glass(img, (64, 652, 64 + 760, 868), r=24, name='hero-plate')
    y = text(img, (96, 676), SITE['role']['ru'], 24, 520, width=700, lh=1.3)
    y = text(img, (96, y + 6), SITE['direction']['ru'] + ' ' + SITE['zeroToHundred']['ru'], 19, 400, width=690, lh=1.5)
    pill(img, (96, 798, 96 + 150, 798 + 46), UI['nav']['projects']['ru'], 16, 500, filled=True)
    pill(img, (96 + 166, 798, 96 + 166 + 236, 798 + 46), UI['buttons']['downloadCv']['ru'], 16, 500)
    header(img, W)
    rail(img, W, H, 0)
    REPORT['hero']['name_clear_of_drone_px'] = int(nb[1] - (dbox[1] + dbox[3]))
    REPORT['hero']['name_clear_of_plate_px'] = int(652 - nb[3])
    return img

PROJECTS = ['flight-controller-pixhawk', 'fingerprint-login', 'card-access', 'ter-1', 'bsync-k1921vg015', 'esp32-examples', 'ecsimulator']

def load_project(slug):
    return json.load(open(os.path.join(HERE, f'../../../../content/projects/{slug}/project.json')))

def contrail(img, start, direction, length, bend=0.0, width=3, alpha=170):
    """След от хвоста дрона назад: прямая с лёгким изгибом, тает к концу."""
    d = ImageDraw.Draw(img)
    dx, dy = direction; n = (dx * dx + dy * dy) ** 0.5; dx, dy = dx / n, dy / n
    px, py = -dy, dx
    pts = []
    for i in range(60):
        t = i / 59
        pts.append((start[0] + dx * length * t + px * bend * t * t, start[1] + dy * length * t + py * bend * t * t))
    lay = Image.new('RGBA', img.size, (0, 0, 0, 0)); dl = ImageDraw.Draw(lay)
    for i in range(len(pts) - 1):
        a = int(alpha * (1 - i / len(pts)) ** 1.3)
        w = max(1, int(round(width * (1 + 1.5 * i / len(pts)))))
        dl.line([pts[i], pts[i + 1]], fill=(255, 255, 255, a), width=w)
    img.alpha_composite(lay.filter(ImageFilter.GaussianBlur(0.8)))

def frame_projects():
    W, H = 1440, 900
    img = Image.open(os.path.join(BOARD, 'img/sky-projects.webp')).convert('RGBA')
    # хвост листа ru70 слева сверху (стык встык с листом проектов)
    glass(img, (64, -200, 64 + 760, 176), r=24, name='ru70-tail')
    text(img, (104, 100), SITE['russianComponents']['ru'], 22, 400, width=680, lh=1.4)
    # окно слева: дрон далеко, в марше, с инверсионным следом от хвоста
    draw_drone(img, f'{GEO}/drone-cruise.json', 300, 470, 170)
    ax = draw_drone.axis
    contrail(img, ax['tail'], (ax['tail'][0] - ax['nose'][0], ax['tail'][1] - ax['nose'][1]), 420, bend=-60, width=4, alpha=210)
    REPORT['projects-trail'] = {'tail': ax['tail'], 'nose': ax['nose']}
    # лист проектов справа: колонки 5–12
    x0 = 64 + 4 * (87.33 + 24)
    glass(img, (x0, 176, W - 64, H + 200), r=24, name='projects-sheet')
    text(img, (x0 + 48, 206), UI['projectList']['heading']['ru'], 72, 300, True)
    d = ImageDraw.Draw(img)
    y = 318
    tw_max = (W - 64 - 48) - (x0 + 48) - 190
    for i, slug in enumerate(PROJECTS):
        p = load_project(slug)
        active = slug == 'card-access'
        ttl = p['title']['ru']
        lines = 1 if text_w(ttl, 24, 450) <= tw_max else 2
        rh = 26 + 30 * lines + (100 if active else 0)
        if active:
            glass(img, (x0 + 24, y, W - 64 - 24, y + rh), r=16, a=0.55, shadow=False, name='projects-row-active')
        else:
            d.line([(x0 + 48, y), (W - 64 - 48, y)], fill=(11, 27, 54, 36), width=1)
        tx = x0 + 48 + (12 if active else 0)
        text(img, (tx, y + 13), ttl, 24, 450 if not active else 540, width=tw_max, lh=1.25)
        st = UI['status']['in-progress']['ru']
        sw = text_w(st, 15, 500)
        if active:
            beacon(img, W - 64 - 48 - sw - 14, y + 27, 3)
        text(img, (W - 64 - 48 - sw, y + 17), st, 15, 500)
        if active:
            yy = text(img, (tx, y + 52), p['summary']['ru'], 17, 400, width=620, lh=1.45)
            text(img, (tx, yy + 10), UI['buttons']['openRepo']['ru'], 16, 540)
            arrow(img, tx + text_w(UI['buttons']['openRepo']['ru'], 16, 540) + 8, yy + 15, 10, 2)
        y += rh
    d.line([(x0 + 48, y), (W - 64 - 48, y)], fill=(11, 27, 54, 36), width=1)
    pill(img, (x0 + 48, y + 20, x0 + 48 + 160, y + 20 + 44), UI['buttons']['allProjects']['ru'], 16, 500)
    header(img, W, active=UI['nav']['projects']['ru'])
    rail(img, W, H, 1)
    return img

def frame_contacts():
    W, H = 1440, 900
    img = Image.open(os.path.join(BOARD, 'img/sky-contacts.webp')).convert('RGBA')
    d = ImageDraw.Draw(img)
    # след: дуга через всё небо к горизонту справа
    draw_drone(img, f'{GEO}/drone-far.json', 1060, 560, 70)
    ax = draw_drone.axis
    contrail(img, ax['tail'], (ax['tail'][0] - ax['nose'][0], ax['tail'][1] - ax['nose'][1]), 520, bend=140, width=2)
    beacon(img, 1060, 552, 2)
    # хвост листа «Опыт» справа
    xr = 64 + 4 * (87.33 + 24)
    glass(img, (xr, -40, W - 64, 96), r=24, name='experience-tail')
    # лист контактов: колонки 1–8
    x1 = 64 + 8 * 87.33 + 7 * 24
    glass(img, (64, 96, x1, H - 32), r=24, name='contacts-sheet')
    c = SITE['sections']['contacts']
    text(img, (104, 132), c['heading']['ru'], 96, 300, True)
    text(img, (108, 262), c['lead']['ru'], 21, 400, width=620, lh=1.45)
    y = 360
    for it in c['items']:
        d.line([(108, y), (x1 - 40, y)], fill=(11, 27, 54, 36), width=1)
        text(img, (108, y + 18), it['label']['ru'], 15, 500)
        text(img, (108, y + 40), it['value'], 34, 400)
        arrow(img, x1 - 70, y + 50, 20, 2)
        y += 100
    d.line([(108, y), (x1 - 40, y)], fill=(11, 27, 54, 36), width=1)
    yy = H - 32 - 56
    text(img, (108, yy + 8), UI['footer']['copyright']['ru'].replace('{year}', '2026'), 15, 450)
    text(img, (360, yy + 8), UI['footer']['credits']['ru'], 15, 450)
    pill(img, (x1 - 40 - 120, yy, x1 - 40, yy + 40), UI['buttons']['backToTop']['ru'], 15, 500)
    header(img, W, active=UI['nav']['contacts']['ru'])
    rail(img, W, H, 4)
    return img

def frame_phone():
    W, H = 390, 844
    img = Image.open(os.path.join(BOARD, 'img/sky-phone.webp')).convert('RGBA').resize((W, H), Image.LANCZOS)
    dbox = draw_drone(img, f'{GEO}/drone-hero.json', 200, 196, 350)
    REPORT.setdefault('phone', {})['drone_box'] = dbox
    items = [i for i in CFG['callouts']['items'] if 'phone' in i['showOn']][:2]
    x = 16
    for i, it in enumerate(items):
        lab, val = it['label']['ru'], it['value']['ru']
        w = max(text_w(lab, 12, 450), text_w(val, 14, 500)) + 28
        glass(img, (x, 286, x + w, 286 + 48), r=12, shadow=False, name=f'phone-chip{i}')
        text(img, (x + 14, 292), lab, 12, 450)
        text(img, (x + 14, 308), val, 14, 520)
        x += w + 8
    nm = SITE['name']['short']['ru'].replace(' ', '\n')
    nb = name_contrast(img, (14, 350), nm, 66, 300, True, 'phone', lh=0.98)
    text(img, (14, 350), nm, 66, 300, True, lh=0.98)
    glass(img, (12, 520, W - 12, H - 16), r=20, name='phone-plate')
    y = text(img, (30, 540), SITE['role']['ru'], 19, 520, width=320, lh=1.3)
    y = text(img, (30, y + 6), SITE['direction']['ru'] + ' ' + SITE['zeroToHundred']['ru'], 16, 400, width=325, lh=1.5)
    pill(img, (30, H - 16 - 120, W - 30, H - 16 - 74), UI['nav']['projects']['ru'], 16, 500, filled=True)
    pill(img, (30, H - 16 - 64, W - 30, H - 16 - 18), UI['buttons']['downloadCv']['ru'], 16, 500)
    header(img, W, compact=True)
    REPORT['phone']['name_clear_of_drone_px'] = int(nb[1] - (dbox[1] + dbox[3]))
    REPORT['phone']['chips_bottom'] = 334
    REPORT['phone']['name_clear_of_plate_px'] = int(520 - nb[3])
    return img

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name, fn in [('hero-1440x900', frame_hero), ('projects-1440x900', frame_projects),
                     ('contacts-1440x900', frame_contacts), ('phone-390x844', frame_phone)]:
        im = fn().convert('RGB')
        im.save(os.path.join(OUT, name + '.png'), optimize=True)
    # Худший случай для плашки — чёрный под ней (тёмные части дрона, любая будущая сцена)
    blk = GLASS_A * np.array(PAPER)
    REPORT['proof_over_black'] = {
        'glass_alpha': GLASS_A, 'composite_rgb': [round(v, 1) for v in blk],
        'ink_ratio': round(float(ratio(INK, blk)), 2),
        'header_alpha': GLASS_HEADER_A, 'header_ink_ratio': round(float(ratio(INK, GLASS_HEADER_A * np.array(PAPER))), 2),
        'primary_button_paper_on_ink': round(float(ratio(PAPER, INK)), 2),
    }
    json.dump(REPORT, open(os.path.join(OUT, 'contrast.json'), 'w'), ensure_ascii=False, indent=1)
    print(json.dumps(REPORT, ensure_ascii=False, indent=1))
