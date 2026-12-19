"""Слои параллакса и версии фото из оригинала 4510×3627, v2.
python3 -I layers.py <field-source.jpg> <horizon.json> <outdir>

Кадры (без увеличения, без нейросетей):
  landscape — кроп 16:9 x 0–4510, y 545–3082 (тот же кадр, что прежний field-source-1920.jpg)
              → field-, sky-, hill-{3840,2560,1920,1280,960}
  portrait  — кроп 3:4 x 227–2947, y 0–3627 (вся высота оригинала)
              → field-portrait-, sky-portrait-, hill-portrait-{2560,1920,1280,960}
hill-*: фото с альфой ниже линии горизонта (полигон по точкам horizon.json, суперсэмплинг ×2,
        размытие края 1.4 px оригинала ≈ 0.6 px при 1920).
sky-*:  фото, где область от (линия − 7 px) вниз залита цветом неба, взятым 14–33 px над линией
        и сглаженным по горизонтали (285 px) — подложка под холм, ничего не дорисовывается.
"""
import sys, json, os
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

CROPS = {
    'landscape': {'box': (0, 545, 4510, 3082), 'prefix': '', 'widths': (3840, 2560, 1920, 1280, 960)},
    'portrait': {'box': (227, 0, 2947, 3627), 'prefix': 'portrait-', 'widths': (2560, 1920, 1280, 960)},
}
Q = {  # качество кодеров Pillow
    'field': {'jpg': dict(quality=82, progressive=True, optimize=True), 'webp': dict(quality=76, method=6),
              'avif': dict(quality=52, speed=4)},
    'sky': {'webp': dict(quality=76, method=6), 'avif': dict(quality=52, speed=4)},
    'hill': {'webp': dict(quality=78, method=6), 'avif': dict(quality=56, speed=4)},
}

src, hz_json, outdir = sys.argv[1:4]
only = sys.argv[4].split(',') if len(sys.argv) > 4 else list(CROPS)
img = Image.open(src).convert('RGB'); W, H = img.size
pts = json.load(open(hz_json))['points_px']

# ---- маска холма: полигон по точкам горизонта, ×2
S = 2
m = Image.new('L', (W * S, H * S), 0)
ImageDraw.Draw(m).polygon([(x * S, y * S) for x, y in pts] + [(W * S, H * S), (0, H * S)], fill=255)
mask = m.resize((W, H), Image.LANCZOS).filter(ImageFilter.GaussianBlur(1.4)); del m
hill = img.copy(); hill.putalpha(mask)

# ---- подложка неба
a = np.asarray(img).astype(np.float32)
xs = np.array([p[0] for p in pts]); ys = np.array([p[1] for p in pts])
hcol = np.interp(np.arange(W), xs, ys)
cols = np.array([a[int(hcol[x]) - 33:int(hcol[x]) - 14, x].mean(axis=0) for x in range(W)])
k = 285; ker = np.ones(k) / k
cols = np.stack([np.convolve(np.pad(cols[:, i], k // 2, mode='edge'), ker, mode='valid') for i in range(3)], axis=1)
plate = a.copy()
for x in range(W):
    plate[int(hcol[x]) - 7:, x] = cols[x]
pl = Image.fromarray(plate.clip(0, 255).astype('uint8')); del plate, a
band = pl.filter(ImageFilter.GaussianBlur(7))
bm = Image.new('L', (W, H), 0)
ImageDraw.Draw(bm).polygon([(x, y - 7) for x, y in pts] + [(W, H), (0, H)], fill=255)
sky = Image.composite(band, img, bm)

os.makedirs(outdir, exist_ok=True)
for name in only:
    c = CROPS[name]; box = c['box']; cw, ch = box[2] - box[0], box[3] - box[1]
    layers = {'field': img.crop(box), 'sky': sky.crop(box), 'hill': hill.crop(box)}
    for w in c['widths']:
        assert w <= cw, 'без увеличения'
        h = round(ch * w / cw)
        for lname, lim in layers.items():
            r = lim.resize((w, h), Image.LANCZOS)
            for fmt, opt in Q[lname].items():
                p = f"{outdir}/{lname}-{c['prefix']}{w}.{fmt}"
                r.save(p, **opt)
                print(p, r.size, os.path.getsize(p))
