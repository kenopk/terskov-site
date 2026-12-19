"""WCAG-контраст (формула относительной яркости WCAG 2.x), по реальным пикселям.
  пары:     python3 -I contrast.py pairs '<json палитры>'
  фото:     python3 -I contrast.py <img> '<json палитры>' '<json зон {имя:[x0,y0,x1,y1]}>'
  экраны:   python3 -I contrast.py screens <assets/images> <horizon.json> <fonts/onest/ttf> [portrait|landscape-phone]

Режим screens повторяет раскладку src/styles/main.css (сцена 114vh с −4vh, object-fit: cover,
имя на доле кадра, плашка ru70/контактов под шапкой + 3vh) и считает контраст ink к каждому
пикселю той версии слоя неба (sky-*.avif/webp и запасной field-*.jpg), которую возьмёт браузер
при DPR 1/2 (телефон 3), плюс худший случай по всем ширинам. Пиксели имени ниже гребня не
считаются: их закрывает слой холма (z-index name < hill). Для заголовков ru70/контактов
(z-index content > hill) часть ниже гребня считается по слою холма отдельно.
По умолчанию портрет (ширина < высоты) берёт кадр 3:4 (*-portrait-*), как предложено в concept.md §11;
с аргументом landscape-phone — прежний вариант: 16:9 с object-position 30% 50%.
"""
import sys, json, os, glob, re
from PIL import Image, ImageFont
import numpy as np

def lin(c):
    c = c / 255.0; return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def lum(rgb): r, g, b = [lin(np.asarray(rgb, float)[..., i]) for i in range(3)]; return 0.2126 * r + 0.7152 * g + 0.0722 * b
def hx(h): h = h.lstrip('#'); return [int(h[i:i + 2], 16) for i in (0, 2, 4)]
def cr(l1, l2): hi = np.maximum(l1, l2); lo = np.minimum(l1, l2); return (hi + 0.05) / (lo + 0.05)

if sys.argv[1] == 'pairs':
    pal = json.loads(sys.argv[2])
    for a in pal:
        for b in pal:
            if a < b: print(f'{a} vs {b}: {cr(lum(hx(pal[a])), lum(hx(pal[b]))):.2f}')
    sys.exit()

if sys.argv[1] != 'screens':
    pal = json.loads(sys.argv[2])
    img = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(float)
    zones = json.loads(sys.argv[3]); L = lum(img)
    for zn, (x0, y0, x1, y1) in zones.items():
        z = L[y0:y1, x0:x1]; zr = img[y0:y1, x0:x1].reshape(-1, 3)
        i_max = np.argmax(z); i_min = np.argmin(z)
        print(f'zone {zn} [{x0},{y0},{x1},{y1}]: L mean {z.mean():.3f}, lightest {z.max():.3f} rgb{zr[i_max].astype(int).tolist()}, darkest {z.min():.3f} rgb{zr[i_min].astype(int).tolist()}, p99 {np.percentile(z, 99):.3f}')
        for n, h in pal.items():
            lt = lum(hx(h)); c = cr(lt, z)
            print(f'    text {n} {h}: worst {c.min():.2f}  mean-bg {cr(lt, z.mean()):.2f}  p1 {np.percentile(c, 1):.2f}')
    sys.exit()

# ------------------------------------------------------------------ screens
imgdir, hzfile, fontdir = sys.argv[2:5]
phone_mode = sys.argv[5] if len(sys.argv) > 5 else 'portrait'
INK = lum(hx('#15203A'))
hz = json.load(open(hzfile))
FR = hz['frames']
F_NAME = {k: v['nameBaseline'] for k, v in FR.items()}
font_name = ImageFont.truetype(f'{fontdir}/Onest-ExtraLight.ttf', 1000)   # wght 160–200: берём 200, он шире
font_h2 = ImageFont.truetype(f'{fontdir}/Onest-Light.ttf', 1000)          # wght 240: берём 300, он шире
TEXT = {
    'name': {'ru': 'Александр Терсков', 'en': 'Aleksandr Terskov'},
    'ru70': {'ru': 'Около 70% компонентов на моих платах российского производства.',
             'en': 'About 70% of the components on my boards are made in Russia.'},
    'contacts': {'ru': 'Контакты', 'en': 'Contacts'},
}
def clamp(a, v, b): return max(a, min(v, b))
def tw(font, s, size, track):  # ширина строки в px
    return font.getlength(s) / 1000 * size + track * size * (len(s) - 1)
def cap_top(font, s):  # верх глифов над базовой линией, em
    return -font.getbbox(s, anchor='ls')[1] / 1000

def crest(frame, xs_norm):
    p = np.array(hz['points_norm'][frame]); return np.interp(xs_norm, p[:, 0], p[:, 1])

def images(frame, layer):
    pre = '' if frame == 'landscape' else 'portrait-'
    out = {}
    for f in glob.glob(f'{imgdir}/{layer}-{pre}[0-9]*.*'):
        m = re.search(rf'{layer}-{pre}(\d+)\.(\w+)$', f)
        if m: out[(int(m[1]), m[2])] = f
    return out
CACHE = {}
def lumimg(f):
    if f not in CACHE: CACHE[f] = lum(np.asarray(Image.open(f).convert('RGB')).astype(float))
    return CACHE[f]

def geometry(vw, vh):
    mobile = vw < 768
    portrait = vw < vh and phone_mode == 'portrait'
    frame = 'portrait' if portrait else 'landscape'
    r = FR[frame]['aspectHW']
    st, sh = (0.0, vh) if mobile else (-0.04 * vh, 1.14 * vh)
    fh = max(sh, r * vw); fw = fh / r
    px = 0.30 if (mobile and not portrait) else 0.5
    left = (vw - fw) * px; top = st + (sh - fh) * 0.5
    return dict(mobile=mobile, frame=frame, fh=fh, fw=fw, left=left, top=top, st=st, sh=sh, px=px)

def sample(g, layer, rect, sky_dy, hill_dy, part, widths_fmt):
    """rect в px окна; part: 'sky' — пиксели выше гребня, 'hill' — ниже. Возвращает худший контраст и средний фон."""
    x0, y0, x1, y1 = rect
    res = []
    for (w, fmt), f in widths_fmt.items():
        L = lumimg(f); ih, iw = L.shape
        xs = np.arange(int(x0), int(x1)); ys = np.arange(int(y0), int(y1))
        ix = ((xs - g['left']) / g['fw'] * iw).astype(int).clip(0, iw - 1)
        top_layer = g['top'] + (sky_dy if layer == 'sky' else hill_dy)
        iy = ((ys - top_layer) / g['fh'] * ih).astype(int).clip(0, ih - 1)
        # гребень в координатах окна (слой холма со своим сдвигом)
        cy = g['top'] + hill_dy + crest(g['frame'], (xs - g['left']) / g['fw']) * g['fh']
        Z = L[np.ix_(iy, ix)]
        below = ys[:, None] >= cy[None, :]
        sel = Z[~below] if part == 'sky' else Z[below]
        if sel.size == 0: continue
        c = cr(INK, sel)
        res.append((round(float(c.min()), 2), round(float(cr(INK, sel.mean())), 2), w, fmt, round(float(np.percentile(c, 1)), 2)))
    return res

VIEWPORTS = [(1440, 900), (1920, 1080), (2560, 1440), (390, 844), (768, 1024), (1366, 768), (2560, 1080), (1280, 800)]
report = {}
for vw, vh in VIEWPORTS:
    g = geometry(vw, vh)
    M = clamp(20, 0.045 * vw, 88); G = clamp(16, 0.018 * vw, 32)
    page = min(vw, 1760 + 2 * M); off = (vw - page) / 2; col = (page - 2 * M - 11 * G) / 12
    dprs = (3,) if g['mobile'] else (1, 2)
    sky_imgs = images(g['frame'], 'sky'); field_imgs = {k: v for k, v in images(g['frame'], 'field').items() if k[1] == 'jpg'}
    hill_imgs = images(g['frame'], 'hill')
    allsky = {**sky_imgs, **field_imgs}
    def chosen(d):
        need = g['fw'] * d; ws = sorted({w for w, _ in allsky})
        w = next((x for x in ws if x >= need), ws[-1]); return w
    picked = sorted({chosen(d) for d in dprs})
    rep = {'frame': g['frame'], 'frame_px': [round(g['fw']), round(g['fh'])], 'object_position': f"{round(g['px']*100)}% 50%",
           'picked_widths': picked, 'zones': {}}
    for lang in ('ru', 'en'):
        # ---- имя
        if g['mobile']:
            size = 48; lines = TEXT['name'][lang].split(' '); lh = 0.95
        else:
            size = min(clamp(48, 19.2 + 0.08 * vw, 168), 0.155 * vh); lines = [TEXT['name'][lang]]; lh = 0.92
        base = g['top'] + F_NAME[g['frame']] * g['fh']
        rects = []
        for i, s in enumerate(reversed(lines)):
            b = base - i * lh * size
            rects.append((M, b - cap_top(font_name, s) * size, M + tw(font_name, s, size, -0.035), b))
        over = max(r[2] for r in rects) > vw - M
        zone = []
        for rct in rects:
            zone += sample(g, 'sky', rct, 0, 0, 'sky', allsky)
        rep['zones'][f'name-{lang}'] = {'rects': [[round(v) for v in r] for r in rects], 'size': round(size, 1),
                                         'overflow': over, 'res': zone}
        if g['mobile']:
            continue
        # ---- ru70 и контакты (на небе, крупный текст)
        for key in ('ru70', 'contacts'):
            fs = min(clamp(36, 24.8 + 0.031 * vw, 80), 0.072 * vh)
            x = off + M
            width = max(7 * col + 6 * G, min(560, vw - 2 * M)) if vw >= 1024 else vw - x - M
            words = TEXT[key][lang].split(); lns = []; cur = ''
            for wd in words:
                t = (cur + ' ' + wd).strip()
                if tw(font_h2, t, fs, -0.025) <= width or not cur: cur = t
                else: lns.append(cur); cur = wd
            lns.append(cur)
            y = 16 + 44 + 0.03 * vh
            rects = [(x, y + i * fs, x + tw(font_h2, s, fs, -0.025), y + (i + 1) * fs) for i, s in enumerate(lns)]
            hill_dy = 0 if vw < 1024 else -0.09 * vh   # планшет (pointer: coarse) — параллакс выключен
            out = {'lines': len(lns), 'size': round(fs, 1), 'rects': [[round(v) for v in r] for r in rects], 'sky': [], 'hill': []}
            for sdy in (0, -0.015 * vh, -0.03 * vh):
                for rct in rects:
                    out['sky'] += sample(g, 'sky', rct, sdy, hill_dy, 'sky', allsky)
                    out['hill'] += sample(g, 'hill', rct, sdy, hill_dy, 'hill', hill_imgs)
            rep['zones'][f'{key}-{lang}'] = out
    report[f'{vw}x{vh}'] = rep

def summary(lst, picked):
    if not lst: return 'нет пикселей'
    worst = min(lst); pk = [r for r in lst if r[2] in picked]; wp = min(pk) if pk else None
    return f"худший {worst[0]} ({worst[3]} {worst[2]}), в выбранной ширине {wp[0] if wp else '—'}, средний фон {round(np.mean([r[1] for r in lst]),2)}, p1 {min(r[4] for r in lst)}"
for vp, rep in report.items():
    print(f"\n## {vp}: кадр {rep['frame']} {rep['frame_px']} px, object-position {rep['object_position']}, ширины по DPR {rep['picked_widths']}")
    for zn, z in rep['zones'].items():
        if zn.startswith('name'):
            print(f"  {zn}: кегль {z['size']}px, прямоугольники {z['rects']}{' ПЕРЕПОЛНЕНИЕ' if z['overflow'] else ''}\n      ink: {summary(z['res'], rep['picked_widths'])}")
        else:
            print(f"  {zn}: {z['lines']} стр. × {z['size']}px, {z['rects']}\n      на небе: {summary(z['sky'], rep['picked_widths'])}\n      на холме: {summary(z['hill'], rep['picked_widths'])}")
