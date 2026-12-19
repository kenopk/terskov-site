"""Линия горизонта Bliss по пикселям оригинала (без нейросетей), v2 для 4510×3627.
python3 -I horizon.py <field-source.jpg> <out horizon.json> [overlay.png]

Ручная маска по цвету, столбец за столбцом:
1) от строки 0.44·H вниз ищем первый ряд, где 12 пикселей подряд «зелёные» (G−B>25 и G>R+10);
2) поднимаемся вверх, пока пиксель не станет «небом» (B−G>12 и B>110, либо светлое
   облако: среднее>165 и B>=G−4), но не выше 0.46·H;
3) медианный фильтр 21 px (≈9 px при 1920), контрольные точки через 50 px.
Деревья на гребне относятся к холму, дальние горы справа — к небу (они серо-синие).
Координаты пишутся в пикселях оригинала и в долях двух кадров (frames):
  landscape — кроп 16:9 x 0–4510, y 545–3082 (тот же кадр, что был в field-source-1920.jpg);
  portrait  — кроп 3:4 x 227–2947, y 0–3627 (вся высота оригинала; телефоны и планшеты в портрете).
Базовая линия имени — 29 px оригинала над высшей точкой гребня (y 1884), верх полосы sky-safe — y 1602.
"""
import sys, json
from PIL import Image, ImageDraw
import numpy as np

CROPS = {'landscape': (0, 545, 4510, 3082), 'portrait': (227, 0, 2947, 3627)}
NAME_BASELINE_SRC, BAND_TOP_SRC = 1884, 1602

src, out = sys.argv[1], sys.argv[2]
img = Image.open(src).convert('RGB'); im = np.asarray(img).astype(np.int16)
H, W, _ = im.shape
R, G, B = im[..., 0], im[..., 1], im[..., 2]
green = (G - B > 25) & (G > R + 10)
sky = ((B - G > 12) & (B > 110)) | (((R + G + B) / 3 > 165) & (B >= G - 4))
y_start, y_stop, run = int(0.44 * H), int(0.46 * H), 12
ref = np.zeros(W, int)
for x in range(W):
    col = green[:, x]
    c = np.convolve(col[y_start:].astype(int), np.ones(run, int), 'valid')
    y = y_start + int(np.argmax(c == run))
    while y > y_stop and not sky[y - 1, x]:
        y -= 1
    ref[x] = y
k = 21
pad = np.pad(ref, k // 2, mode='edge')
med = np.array([np.median(pad[i:i + k]) for i in range(W)])
xs = list(range(0, W, 50)) + [W - 1]
pts = [[x, int(round(med[x]))] for x in xs]

def norm(crop):
    x0, y0, x1, y1 = crop
    return [[round((x - x0) / (x1 - x0), 4), round((y - y0) / (y1 - y0), 4)] for x, y in pts]

res = {
    'image': src.split('/')[-1], 'width': W, 'height': H,
    'frames': {k: {'box_px': list(v), 'size': [v[2] - v[0], v[3] - v[1]],
                   'aspectHW': round((v[3] - v[1]) / (v[2] - v[0]), 5),
                   'crestTop': round((int(med.min()) - v[1]) / (v[3] - v[1]), 4),
                   'skySafeBand': [round((BAND_TOP_SRC - v[1]) / (v[3] - v[1]), 4), round((NAME_BASELINE_SRC - v[1]) / (v[3] - v[1]), 4)],
                   'nameBaseline': round((NAME_BASELINE_SRC - v[1]) / (v[3] - v[1]), 4)} for k, v in CROPS.items()},
    'points_px': pts,
    'points_norm': {k: norm(v) for k, v in CROPS.items()},
    'note': 'Линия горизонта по пикселям оригинала (ручная цветовая маска, без нейросетей): docs/design/tools/horizon.py. '
            'Деревья на гребне — холм, дальние горы справа и слева — небо. points_norm и frames — в долях кадра (x от левого, y от верхнего края кадра).',
}
json.dump(res, open(out, 'w'), separators=(',', ':'))
print('crest min y', int(med.min()), 'at x', int(med.argmin()), '; y at x=0', int(med[0]), '; at x=W-1', int(med[-1]))
if len(sys.argv) > 3:
    ov = img.copy(); d = ImageDraw.Draw(ov)
    d.line([tuple(p) for p in pts], fill=(255, 0, 0), width=5)
    ov.save(sys.argv[3], quality=90)
