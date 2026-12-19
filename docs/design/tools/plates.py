"""Полупрозрачные плашки (правки КТ2): контраст по реальным пикселям фото.
  python3 -I plates.py <assets/images> [alpha_ink alpha_header]

Цвет плашки C = a·paper + (1−a)·пиксель (смешение в sRGB, как браузер без blur).
Для каждой зоны (где лежит плашка на экране при любой прокрутке) берём все ширины и форматы
кадра field-* (jpg/webp/avif) и ищем худший пиксель — тот, где контраст текста к C минимален.
Зоны консервативные: все строки сцены (114vh, −4vh), потому что листы прокручиваются по всей
высоте окна, а небо/холм сдвигаются на 0…−3vh / 0…−9vh. По x — колонки, где лежит плашка.
Плюс границы «чёрный» (тёмный дрон под плашкой: сцена z 3 < контент z 5) и «белый».
Выдаёт минимальную непрозрачность для: ink ≥ 4,5; ink-muted ≥ 4,5; accent-метка ≥ 3,0 (не текст).
"""
import sys, glob, re
import numpy as np
from PIL import Image

IMG = sys.argv[1]
A_INK = float(sys.argv[2]) if len(sys.argv) > 2 else 0.72
A_HEAD = float(sys.argv[3]) if len(sys.argv) > 3 else 0.9

def hx(h): h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], float)
def lin(c):
    c = c / 255.0; return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def lum(rgb):
    l = lin(np.asarray(rgb, float)); return 0.2126 * l[..., 0] + 0.7152 * l[..., 1] + 0.0722 * l[..., 2]
def cr(a, b): hi = np.maximum(a, b); lo = np.minimum(a, b); return (hi + 0.05) / (lo + 0.05)

PAPER, INK, MUTED, ACC = hx('#EEF1F3'), hx('#15203A'), hx('#565F72'), hx('#CC1F5A')
TEXTS = {'ink': (INK, 4.5), 'ink-muted': (MUTED, 4.5), 'accent-mark': (ACC, 3.0)}
ALPHAS = np.round(np.arange(0.30, 1.0001, 0.01), 2)

def worst(px, a, text):
    comp = a * PAPER + (1 - a) * px
    return cr(lum(text), lum(comp))

def min_alpha(px, text, need):
    for a in ALPHAS:
        if worst(px, a, text).min() >= need: return a
    return None

def frames(kind):
    pre = 'field-portrait-' if kind == 'portrait' else 'field-'
    out = []
    for f in sorted(glob.glob(f'{IMG}/{pre}[0-9]*.*')):
        if re.search(rf'{pre}\d+\.(jpg|webp|avif)$', f): out.append(f)
    return out

ASPECT = {'landscape': 0.56253, 'portrait': 1.33346}

def geometry(vw, vh, kind, mobile):
    r = ASPECT[kind]
    st, sh = (0.0, vh) if mobile else (-0.04 * vh, 1.14 * vh)
    fh = max(sh, r * vw); fw = fh / r
    px = 0.30 if (mobile and kind == 'landscape') else 0.5
    return dict(left=(vw - fw) * px, top=st + (sh - fh) * 0.5, fw=fw, fh=fh, st=st, sh=sh)

def grid(vw):
    M = min(max(20, 0.045 * vw), 88); G = min(max(16, 0.018 * vw), 32)
    page = min(vw, 1760 + 2 * M); off = (vw - page) / 2; col = (page - 2 * M - 11 * G) / 12
    return M, G, off, col

def pixels(files, g, rect):
    """rect в px окна (x0,y0,x1,y1) -> пиксели всех версий кадра под ним (подвыборка шагом 1 px окна)."""
    x0, y0, x1, y1 = rect
    xs = np.arange(int(max(0, x0)), int(x1)); ys = np.arange(int(y0), int(y1))
    out = []
    for f in files:
        im = np.asarray(Image.open(f).convert('RGB')).astype(float); ih, iw = im.shape[:2]
        # на экране 1 px окна = iw/fw px файла; берём все пиксели файла в прямоугольнике
        fx0 = int(((xs[0] - g['left']) / g['fw']) * iw); fx1 = int(((xs[-1] + 1 - g['left']) / g['fw']) * iw)
        fy0 = int(((ys[0] - g['top']) / g['fh']) * ih); fy1 = int(((ys[-1] + 1 - g['top']) / g['fh']) * ih)
        sub = im[max(0, fy0):min(ih, fy1), max(0, fx0):min(iw, fx1)].reshape(-1, 3)
        out.append(sub)
    px = np.concatenate(out)
    # кандидаты в худшие: 3 % самых тёмных по яркости (смесь монотонна по каналам)
    L = lum(px); k = max(2000, int(0.03 * len(px)))
    idx = np.argpartition(L, k)[:k]
    return px[idx], len(px)

VIEWS = [
    # (vw, vh, кадр, телефон?)
    (1440, 900, 'landscape', False), (1920, 1080, 'landscape', False),
    (768, 1024, 'portrait', False), (768, 1024, 'landscape', False),
    (390, 844, 'portrait', True), (390, 844, 'landscape', True),
]

def zones(vw, vh, mobile, g):
    M, G, off, col = grid(vw)
    axis_l = off + M + 4 * col + 3.5 * G; axis_r = off + M + 8 * col + 7.5 * G
    stage = (g['st'], g['st'] + g['sh'])
    z = {}
    z['header (верх окна, 0–80px, небо 0…−3vh)'] = (0, 0, vw, 80 + 0.03 * vh)
    if mobile:
        # фото только в герое: плашка героя под именем, до низа первого экрана; выноски в зоне дрона
        z['hero-plate (под именем, весь холм)'] = (0, 0.53 * vh, vw, vh)
        z['drone-zone чипы (0,09–0,42 высоты)'] = (0, 0.09 * vh, vw, 0.42 * vh)
        return z
    if vw < 1024:
        z['sheet во всю ширину (вся сцена)'] = (0, stage[0], vw, stage[1])
    else:
        z['sheet справа: ось 4|5 → край (вся сцена)'] = (axis_l, stage[0], vw, stage[1])
        z['sheet слева: край → ось 8|9 (вся сцена)'] = (0, stage[0], axis_r, stage[1])
    z['hero-plate (кол. 1–7, под именем)'] = (0, 0.56 * vh, off + M + 7 * col + 6 * G + M, vh)
    z['drone-zone чипы'] = (0.40 * vw, 0.08 * vh, vw, 0.46 * vh)
    return z

print(f'# Плашки paper поверх фото. Проверочные значения: a_ink={A_INK}, a_header={A_HEAD}')
print('# Границы (не зависят от фото):')
for name, px in (('чёрный (дрон)', np.zeros((1, 3))), ('белый (облако)', np.full((1, 3), 255.0))):
    s = ', '.join(f'{t}: a≥{min_alpha(px, c, n)}' for t, (c, n) in TEXTS.items())
    print(f'  {name}: {s}; ink при a={A_INK}: {worst(px, A_INK, INK).min():.2f}')
# ink-текст под шапкой: плашка шапки поверх строки текста ink на листе
px = INK[None, :]
print(f'  шапка поверх строки ink-текста: ink a≥{min_alpha(px, INK, 4.5)}; при a={A_HEAD}: {worst(px, A_HEAD, INK).min():.2f}')

overall = {t: 0 for t in TEXTS}
for vw, vh, kind, mobile in VIEWS:
    g = geometry(vw, vh, kind, mobile); files = frames(kind)
    print(f'\n## {vw}×{vh}, кадр {kind}{" (запасной 16:9, 30% 50%)" if mobile and kind == "landscape" else ""}, файлов {len(files)}')
    for zn, rect in zones(vw, vh, mobile, g).items():
        px, n = pixels(files, g, rect)
        L = lum(px); i = np.argmin(L)
        need = {t: min_alpha(px, c, nn) for t, (c, nn) in TEXTS.items()}
        for t, a in need.items():
            overall[t] = max(overall[t], a or 1.01)
        print(f'  {zn}: пикселей {n}, самый тёмный rgb{px[i].astype(int).tolist()} (L {L[i]:.3f})')
        print('     мин. непрозрачность: ' + ', '.join(f'{t} {a}' for t, a in need.items()) +
              f'; ink при a={A_INK}: худший {worst(px, A_INK, INK).min():.2f}')
print('\n# Итог по всем зонам и экранам (худший пиксель фото): ' + ', '.join(f'{t} a≥{a}' for t, a in overall.items()))
