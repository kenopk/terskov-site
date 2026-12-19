"""Вырезка портрета для PDF-резюме (без нейросетей, только PIL + numpy).

Запуск:  python3 -I assets/resume/tools/cutout.py <исходник.png> assets/resume/portrait-cutout.png

Исходник (снимок телефоном распечатки с 4 фото на документы) в репозиторий НЕ кладётся.
Шаги: выбор кадра (нижний правый — самый резкий по дисперсии лапласиана),
выпрямление по нижнему краю отпечатка (−2,6°), обрезка внутри кадра,
модель фона (плоскость 2-го порядка по краевым пикселям), альфа по расстоянию
в Lab до модели фона, связность от центра (заливка), мягкий край 1–2 px,
очистка цвета кромки от фона (unmix), мягкая цветокоррекция: только баланс белого
и уровни — черты лица не меняются, ничего не дорисовывается.
"""
import sys
import numpy as np
from PIL import Image, ImageFilter, ImageDraw

SRC, OUT = sys.argv[1], sys.argv[2]
SCALE = 2  # Lanczos ×2 только ради гладкого края альфы; деталей не добавляет

# Нижний правый кадр в координатах исходника 866×1920
CENTER = (552, 1025)
ANGLE = -2.6  # нижний край отпечатка: x 430→670, y 1185→1174
CROP = (418, 872, 690, 1168)  # внутри кадра, без меток реза и края бумаги


def srgb_to_lab(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    m = np.array([[0.4124, 0.3576, 0.1805], [0.2126, 0.7152, 0.0722], [0.0193, 0.1192, 0.9505]])
    xyz = c @ m.T / np.array([0.95047, 1.0, 1.08883])
    f = np.where(xyz > 0.008856, np.cbrt(xyz), 7.787 * xyz + 16 / 116)
    L = 116 * f[..., 1] - 16
    a = 500 * (f[..., 0] - f[..., 1])
    b = 200 * (f[..., 1] - f[..., 2])
    return np.stack([L, a, b], -1)


src = Image.open(SRC).convert("RGB")
rot = src.rotate(ANGLE, resample=Image.BICUBIC, center=CENTER)
crop = rot.crop(CROP)
crop = crop.resize((crop.width * SCALE, crop.height * SCALE), Image.LANCZOS)
img = np.asarray(crop).astype(np.float64)
H, W, _ = img.shape

# --- модель фона: полином 3-й степени, уточняется по пикселям, признанным фоном
yy, xx = np.mgrid[0:H, 0:W]
xn, yn = xx / W, yy / H


def design(xv, yv):
    cols = [np.ones_like(xv)]
    for i in range(1, 4):
        for j in range(i + 1):
            cols.append(xv ** (i - j) * yv ** j)
    return np.stack(cols, -1)


# стартовая выборка: пиксели верхней половины, близкие по цвету к медиане боковых краёв
edge = np.concatenate([img[: H // 2, : 6 * SCALE].reshape(-1, 3), img[: H // 2, -6 * SCALE :].reshape(-1, 3)])
med = np.median(edge, 0)
samp = np.zeros((H, W), bool)
samp[: int(H * 0.6)] = np.abs(img[: int(H * 0.6)] - med).max(-1) < 9
A = design(xn, yn).reshape(H * W, -1)
lab = srgb_to_lab(img)



def fit(mask):
    out = np.zeros_like(img)
    for ch in range(3):
        coef, *_ = np.linalg.lstsq(A[mask.ravel()], img[..., ch][mask], rcond=None)
        out[..., ch] = (A @ coef).reshape(H, W)
    return out


T_BG = 7.0
for it in range(4):
    bg = fit(samp)
    d = lab - srgb_to_lab(np.clip(bg, 0, 255))
    dist = np.sqrt(d[..., 0] ** 2 * 0.6 + d[..., 1] ** 2 * 1.4 + d[..., 2] ** 2 * 1.4)
    dist_s = np.asarray(Image.fromarray(np.clip(dist * 6, 0, 255).astype(np.uint8)).filter(ImageFilter.MedianFilter(5))).astype(float) / 6
    # фон = «близко к модели» и связано с верхним/боковыми краями
    low = Image.fromarray(((dist_s < T_BG) * 255).astype(np.uint8)).copy()  # copy: fromarray может быть только для чтения
    for x in range(0, W, 6):
        if low.getpixel((x, 0)) == 255:
            ImageDraw.floodfill(low, (x, 0), 128)
    for y in range(0, int(H * 0.6), 6):
        for x in (0, W - 1):
            if low.getpixel((x, y)) == 255:
                ImageDraw.floodfill(low, (x, y), 128)
    bgreg = np.asarray(low) == 128
    samp = bgreg & (dist_s < T_BG * 0.6)
resid = np.abs(img[samp] - bg[samp]).mean()

# силуэт = всё, что не фон; морфология закрывает щели и убирает соринки
fgm = Image.fromarray(((~bgreg) * 255).astype(np.uint8))
fgm = fgm.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))
fgm = fgm.filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3))
solid = np.asarray(fgm) > 0
solid_img = Image.fromarray((solid * 255).astype(np.uint8))
inner = np.asarray(solid_img.filter(ImageFilter.MinFilter(2 * SCALE + 1))) > 0
outer = np.asarray(solid_img.filter(ImageFilter.MaxFilter(2 * SCALE + 1))) > 0

T0, T1 = 4.0, 12.0
soft = np.clip((dist_s - T0) / (T1 - T0), 0, 1)
alpha = np.where(inner, 1.0, np.where(outer, np.maximum(soft, solid * 0.5), 0.0))
alpha_img = Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.6 * SCALE))
alpha = np.asarray(alpha_img.filter(ImageFilter.MinFilter(3))).astype(float) / 255  # сжать кромку на 1 px: убирает светлый ореол печати
alpha[~outer] = 0
alpha[np.asarray(solid_img.filter(ImageFilter.MinFilter(4 * SCALE + 1))) > 0] = 1.0
# верх кадра: волосы почти касаются края отпечатка; светлые пиксели там — бумага, а не волосы
top = 5 * SCALE
alpha[:top] *= (lab[:top, :, 0] < 70)
# оставить только связную с центром область (убирает точки-соринки у края)
keep = Image.fromarray(((alpha > 0.02) * 255).astype(np.uint8)).copy()
ImageDraw.floodfill(keep, (W // 2, H // 2), 128)
alpha[np.asarray(keep) != 128] = 0

# --- очистка цвета кромки: C = a F + (1-a) B  =>  F = (C - (1-a) B) / a
a3 = alpha[..., None]
fg = np.where(a3 > 0.05, (img - (1 - a3) * bg) / np.maximum(a3, 0.05), img)
fg = np.clip(fg, 0, 255)

# --- цветокоррекция: баланс белого по фону (тёплый свет лампы → нейтральный) и уровни
bg_mean = bg[samp].mean(0)
gain = bg_mean.mean() / bg_mean  # нейтрализуем оттенок, яркость не трогаем
gain = 1 + (gain - 1) * 0.5
fg = fg * gain
# уровни: только растяжка чёрной точки (снимок с бумаги «серый»), белую не трогаем
lo = np.percentile(fg[alpha > 0.9], 0.3)
fg = np.clip((fg - lo * 0.6) / (255 - lo * 0.6) * 255, 0, 255)

rgba = np.dstack([fg, alpha * 255]).astype(np.uint8)
out = Image.fromarray(rgba, "RGBA")
bbox = out.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()
out = out.crop(bbox)
# первые 2 строки — светлый «бугорок» у края отпечатка над макушкой; убрать
arr = np.asarray(out).copy()
arr[:2, :, 3] = 0
arr[2:4, :, 3] = (arr[2:4, :, 3] * 0.5).astype(np.uint8)
out = Image.fromarray(arr, "RGBA")
out = out.crop(out.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())
out.save(OUT, optimize=True)
print("bg residual (mean abs, 0-255):", round(resid, 2), "size:", out.size, "gain:", gain.round(3))
