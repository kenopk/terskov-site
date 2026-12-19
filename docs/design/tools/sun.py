"""Оценка направления света по яркости холма и облаков, v2 (оригинал 4510×3627).
python3 -I sun.py <field-source.jpg> <horizon.json>
Координаты — пиксели оригинала. Облака A–C те же, что в v1 (пересчитаны из кадра 1920×1080:
x·2.349, y·2.349+545), D и E — новые, в полосе неба, которой не было в прежнем кадре."""
import json, sys
from PIL import Image
import numpy as np
a = np.asarray(Image.open(sys.argv[1]).convert('RGB')).astype(np.float32)
L = 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]
H, W = L.shape
hz = json.load(open(sys.argv[2])); xs = [p[0] for p in hz['points_px']]; ys = [p[1] for p in hz['points_px']]
h = np.interp(np.arange(W), xs, ys)
k = W / 1920  # 1 px прежнего кадра
print('hill luminance (rows h+94..h+470) by x strip (376 px):')
for x0 in range(0, W - 1, 376):
    v = [L[int(h[x]) + int(40 * k):int(h[x]) + int(200 * k), x].mean() for x in range(x0, min(x0 + 376, W))]
    print(f'  x {x0:4d}-{min(x0 + 375, W - 1):4d}: {np.mean(v):6.1f}')
print('hill luminance by depth (x 470-1640):')
for y0 in range(2000, 3627, 160): print(f'  y {y0}-{y0 + 159}: {L[y0:y0 + 160, 470:1640].mean():6.1f}')
def cloud(name, x0, y0, x1, y1):
    c = L[y0:y1, x0:x1]; mx = c > 200
    mh = (x1 - x0) // 2; mv = (y1 - y0) // 2
    f = lambda s, m: float(s[m].mean()) if m.any() else float('nan')
    print(f'{name}: left {f(L[y0:y1, x0:x0 + mh], mx[:, :mh]):.1f} right {f(L[y0:y1, x0 + mh:x1], mx[:, mh:]):.1f} '
          f'top {f(L[y0:y0 + mv, x0:x1], mx[:mv]):.1f} bottom {f(L[y0 + mv:y1, x0:x1], mx[mv:]):.1f}')
cloud('cloud A (v1 850-1050,310-430)', 1997, 1273, 2466, 1555)
cloud('cloud B (v1 1390-1660,345-490)', 3265, 1355, 3899, 1696)
cloud('cloud C (v1 1240-1360,360-465)', 2913, 1391, 3195, 1637)
cloud('cloud D (new, top-left)', 0, 0, 1000, 420)
cloud('cloud E (new, top-right)', 3150, 0, 4510, 660)
