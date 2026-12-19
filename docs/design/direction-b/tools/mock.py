"""PNG-превью направления Б без браузера: численная копия шейдера фона из board.js
(numpy), упрощённый силуэт VTOL (плоские многоугольники той же геометрии и позы),
стеклянные плашки (размытие фона + слой #0A1426 с альфой) и текст шрифтом Geologica.
Это приближение для обзора и проверки контраста, не скриншот браузера.
Запуск: python3 -I mock.py <путь к Geologica-var.ttf> <папка для PNG>
"""
import math
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

FONT = sys.argv[1]
OUT = sys.argv[2]

INK = np.array([10, 20, 38]) / 255
DUSK = np.array([27, 44, 74]) / 255
EARTH = np.array([7, 15, 30]) / 255
EARTH_RIM = np.array([16, 31, 56]) / 255
GLOW = np.array([159, 216, 255]) / 255
FLOW = np.array([143, 211, 255]) / 255
DAWN = np.array([255, 201, 163]) / 255
DAWN_LOW = np.array([0.32, 0.20, 0.22])
FROST = (234, 242, 250)
MIST = (195, 208, 224)


def hash12(x, y):
    p3 = np.stack([x, y, x], -1) * 0.1031
    p3 = p3 - np.floor(p3)
    d = (p3 * (p3[..., [1, 2, 0]] + 33.33)).sum(-1, keepdims=True)
    p3 = p3 + d
    v = (p3[..., 0] + p3[..., 1]) * p3[..., 2]
    return v - np.floor(v)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def rect_mask(px, py, r, soft):
    if r[2] <= r[0]:
        return np.zeros_like(px)
    ax = smoothstep(r[0] - soft, r[0], px) * (1 - smoothstep(r[2], r[2] + soft, px))
    ay = smoothstep(r[1] - soft, r[1], py) * (1 - smoothstep(r[3], r[3] + soft, py))
    return ax * ay


def background(W, H, P, drone, time=3.0, vel=0.0):
    py, px = np.mgrid[0:H, 0:W].astype(np.float64) + 0.5
    Rb = W * 2.4
    h = np.hypot(px - W * 0.5, py - (P['horizonY'] + Rb)) - Rb
    t = np.clip(h / (H * 0.62), 0, 1)[..., None]
    sky = DUSK * (1 - t ** 0.5) + INK * t ** 0.5
    sunFall = np.exp(-((px - P['sunX']) / (W * 0.45)) ** 2)[..., None]
    sky = sky + DAWN_LOW * P['dawn'] * np.exp(-np.maximum(h, 0) / (H * 0.18))[..., None] * (0.2 + 0.8 * sunFall)
    e = np.clip(-h / 260, 0, 1)[..., None]
    earth = EARTH_RIM * (1 - e) + EARTH * e
    col = np.where((h > 0)[..., None], sky, earth)
    core = np.exp(-np.abs(h) / 1.8)
    halo = np.where(h > 0, np.exp(-np.abs(h) / 46) * 0.32, np.exp(-np.abs(h) / 12) * 0.22)
    glowCol = GLOW * (1 - P['dawn'] * (0.35 + 0.65 * sunFall)) + DAWN * P['dawn'] * (0.35 + 0.65 * sunFall)
    col = col + glowCol * (core * 0.85 + halo)[..., None]
    sdx = px - P['sunX']
    sdy = (py - (P['horizonY'] - 4)) * 2.6
    col = col + DAWN * (np.exp(-np.hypot(sdx, sdy) / 60) * P['dawn'] * 0.65 * (h >= -2))[..., None]
    # звёзды
    cx, cy = np.floor(px / 26), np.floor(py / 26)
    rnd = hash12(cx, cy)
    spx = (cx + hash12(cx + 3.1, cy + 3.1)) * 26
    spy = (cy + hash12(cx + 7.7, cy + 7.7)) * 26
    b = smoothstep(1.5, 0.0, np.hypot(px - spx, py - spy)) * hash12(cx + 1.9, cy + 1.9) ** 3
    b = b * (0.65 + 0.35 * np.sin(time * 1.7 + rnd * 40)) * (rnd > 0.86)
    col = col + np.array([0.85, 0.9, 1.0]) * (b * P['stars'] * (1 - P['dawn'] * 0.85) * smoothstep(20, 160, h))[..., None]
    # линии потока
    dcx, dcy, a = drone
    rx, ry = px - dcx, py - dcy
    rsx, rsy = rx * 0.5, ry
    r2 = np.maximum(rsx ** 2 + rsy ** 2, 1)
    warp = 7 * np.sin(px * 0.0035 + time * 0.15) + 4 * np.sin(px * 0.011 - time * 0.27 + py * 0.002)
    k = 1 - a * a / r2
    psi = (rsy + warp) * k
    phi = rsx * (1 + a * a / r2)
    f = psi / 22.0
    idx = np.floor(f + 0.5)
    gy, gx = np.gradient(f)
    fw = np.abs(gx) + np.abs(gy)
    dist = np.abs(f + 0.5 - np.floor(f + 0.5) - 0.5)
    line = 1 - smoothstep(0, 1, dist / np.maximum(fw * 1.3, 1e-6))
    speed = (0.05 + 1.1 * abs(vel)) * (0.7 + 0.6 * hash12(idx, np.full_like(idx, 5.0)))
    ln = 0.10 + 0.55 * abs(vel)
    m = phi / 260 + time * speed + hash12(idx, np.ones_like(idx))
    m = m - np.floor(m)
    comet = np.where(m < ln, (1 - m / ln) ** 2, 0)
    has = hash12(idx, np.full_like(idx, 11.0)) >= 0.45
    inten = line * (0.07 + 0.55 * comet * has)
    near = np.exp(-(rx ** 2 + ry ** 2) / (a * 3.4) ** 2)
    mask = (0.35 + 0.65 * near) * smoothstep(40, 200, py) * smoothstep(-10, 80, h) \
        * smoothstep(a * 0.9, a * 1.2, np.sqrt(r2)) \
        * (1 - 0.85 * rect_mask(px, py, P['text'], 48)) * (1 - 0.3 * rect_mask(px, py, P['plate'], 2))
    flowc = FLOW * (1 - P['dawn'] * 0.5) + np.array([0.86, 0.9, 1.0]) * P['dawn'] * 0.5
    col = col + flowc * (inten * mask)[..., None]
    return Image.fromarray((np.clip(col, 0, 1) * 255).astype(np.uint8), 'RGB')


# ---------- силуэт дрона: та же геометрия и поза, что в board.js ----------
def rot(rx, ry, rz):
    cx, sx, cy, sy, cz, sz = math.cos(rx), math.sin(rx), math.cos(ry), math.sin(ry), math.cos(rz), math.sin(rz)
    Rx = np.array([[1, 0, 0], [0, cx, -sx], [0, sx, cx]])
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rz = np.array([[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]])
    return Rx @ Ry @ Rz


def box(cx, cy, cz, sx, sy, sz):
    x0, x1, y0, y1, z0, z1 = cx - sx / 2, cx + sx / 2, cy - sy / 2, cy + sy / 2, cz - sz / 2, cz + sz / 2
    v = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
    faces = [(0, 1, 2, 3), (4, 5, 6, 7), (0, 1, 5, 4), (2, 3, 7, 6), (1, 2, 6, 5), (0, 3, 7, 4)]
    return [[v[i] for i in f] for f in faces]


def drone_parts(t):
    parts = []  # (polygon3d, kind)
    # крыло (верх и низ — трапеции)
    span = 1.2
    for yoff in (0.017, -0.017):
        poly = []
        for x, z in ((-span, 0.15 * 0.62 - 0.05), (span, 0.15 * 0.62 - 0.05), (span, -0.15 * 0.62 - 0.05), (-span, -0.15 * 0.62 - 0.05)):
            pass
        poly = [(-span, 0.08 + yoff + 0.04, 0.05 + 0.15 * 0.62 - 0.05), (0, 0.08 + yoff, 0.05 + 0.15),
                (span, 0.08 + yoff + 0.04, 0.05 + 0.15 * 0.62 - 0.05), (span, 0.08 + yoff + 0.04, 0.05 - 0.15 * 0.62 - 0.05),
                (0, 0.08 + yoff, 0.05 - 0.15), (-span, 0.08 + yoff + 0.04, 0.05 - 0.15 * 0.62 - 0.05)]
        parts.append((poly, 'white'))
    # фюзеляж: набор колец как многогранник
    n = 14
    prof = [(0.56, 0.0), (0.52, 0.06), (0.45, 0.1), (0.3, 0.11), (-0.3, 0.11), (-0.45, 0.09), (-0.56, 0.0)]
    for i in range(len(prof) - 1):
        (z0, r0), (z1, r1) = prof[i], prof[i + 1]
        for j in range(n):
            a0, a1 = 2 * math.pi * j / n, 2 * math.pi * (j + 1) / n
            parts.append(([(r0 * math.cos(a0), r0 * math.sin(a0) * 0.85, z0), (r0 * math.cos(a1), r0 * math.sin(a1) * 0.85, z0),
                           (r1 * math.cos(a1), r1 * math.sin(a1) * 0.85, z1), (r1 * math.cos(a0), r1 * math.sin(a0) * 0.85, z1)], 'white'))
    for s in (-1, 1):
        for f in box(s * 0.42, 0.04, -0.14, 0.044, 0.044, 1.62):
            parts.append((f, 'carbon'))
        for f in box(s * 0.42, 0.13, -0.9, 0.018, 0.2, 0.16):
            parts.append((f, 'white'))
        for f in box(s * 1.2, 0.18, -0.02, 0.02, 0.14, 0.15):
            parts.append((f, 'white'))
        for z in (0.62, -0.72):
            disc = [(s * 0.42 + 0.28 * math.cos(2 * math.pi * k / 28), 0.115, z + 0.28 * math.sin(2 * math.pi * k / 28)) for k in range(28)]
            parts.append((disc, 'disc' if t > 0.4 else 'blade'))
    for f in box(0, 0.23, -0.9, 0.88, 0.02, 0.12):
        parts.append((f, 'white'))
    pdisc = [(0.19 * math.cos(2 * math.pi * k / 24), 0.19 * math.sin(2 * math.pi * k / 24), -0.6) for k in range(24)]
    parts.append((pdisc, 'disc'))
    return parts


def draw_drone(img, W, H, cx, cy, R, t, dawn=0.0):
    rx, ry, rz = 0.12 + (0.34 - 0.12) * t, -1.45 + (-0.62 + 1.45) * t, -0.22 + (0.06 + 0.22) * t
    M = rot(rx, ry, rz)
    fov = math.radians(30)
    tanH = math.tan(fov / 2)
    d = 1 / (tanH * (R / (H / 2)))
    nx, ny = cx / W * 2 - 1, 1 - cy / H * 2
    pos = np.array([nx * d * tanH * W / H, ny * d * tanH, -d])
    scale = 1 / 1.32  # радиус описанной сферы модели ≈ 1,32 до нормализации
    center = np.array([0, 0.06, -0.17])
    key = np.array([-4, 5, 6.0]); key /= np.linalg.norm(key)
    rim = np.array([3, -2, -5.0]); rim /= np.linalg.norm(rim)
    layer = Image.new('RGBA', (W * 2, H * 2), (0, 0, 0, 0))
    dr = ImageDraw.Draw(layer)
    polys = []
    for poly, kind in drone_parts(t):
        P3 = (np.array(poly) - center) * scale @ M.T + pos
        if (P3[:, 2] > -0.05).any():
            continue
        x = (P3[:, 0] / (-P3[:, 2]) / (tanH * W / H) + 1) / 2 * W
        y = (1 - P3[:, 1] / (-P3[:, 2]) / tanH) / 2 * H
        nrm = np.cross(P3[1] - P3[0], P3[2] - P3[0])
        ln = np.linalg.norm(nrm)
        nrm = nrm / ln if ln > 0 else np.array([0, 0, 1.0])
        if nrm[2] < 0:
            nrm = -nrm
        polys.append((P3[:, 2].mean(), list(zip(x * 2, y * 2)), kind, nrm))
    polys.sort(key=lambda p: p[0])
    warm = np.array([1, 0.82, 0.69]) * dawn * 0.5 + np.array([0.95, 0.97, 1.0]) * (1 - dawn * 0.5)
    for _, pts, kind, n in polys:
        lk = max(0, float(n @ key))
        lr = max(0, float(n @ rim))
        if kind == 'white':
            c = np.array([0.30, 0.36, 0.46]) + warm * 0.72 * lk + np.array([0.62, 0.85, 1.0]) * 0.35 * lr
            fill = tuple(int(min(1, v) * 255) for v in c) + (255,)
        elif kind == 'carbon':
            fill = (34 + int(40 * lk), 40 + int(44 * lk), 54 + int(50 * lk), 255)
        elif kind == 'blade':
            fill = (42, 49, 64, 255)
        else:
            fill = (207, 224, 245, 46)
        dr.polygon(pts, fill=fill)
    layer = layer.resize((W, H), Image.LANCZOS)
    img.paste(layer, (0, 0), layer)
    # бортовые огни
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    for p, colr in (((1.21, 0.1, -0.02), (255, 77, 94)), ((-1.21, 0.1, -0.02), (61, 220, 151))):
        P3 = (np.array(p) - center) * scale @ M.T + pos
        x = (P3[0] / (-P3[2]) / (tanH * W / H) + 1) / 2 * W
        y = (1 - P3[1] / (-P3[2]) / tanH) / 2 * H
        rr = max(2, R * 0.035)
        gd.ellipse((x - rr, y - rr, x + rr, y + rr), fill=colr + (255,))
    glow = glow.filter(ImageFilter.GaussianBlur(max(1, R * 0.02)))
    img.paste(glow, (0, 0), glow)


# ---------- текст и стекло ----------
def font(size, wght, slnt=0, shrp=0):
    f = ImageFont.truetype(FONT, size)
    f.set_variation_by_axes([wght, 0, shrp, slnt])
    return f


def text(dr, xy, s, size, wght, fill=FROST, track=0.0, slnt=0):
    f = font(size, wght, slnt)
    x, y = xy
    if not track:
        dr.text((x, y), s, font=f, fill=fill)
        return f.getlength(s)
    for ch in s:
        dr.text((x, y), ch, font=f, fill=fill)
        x += f.getlength(ch) + track * size
    return x - xy[0]


def wrap(s, f, width):
    out, cur = [], ''
    for w in s.split(' '):
        nxt = (cur + ' ' + w).strip()
        if f.getlength(nxt) <= width:
            cur = nxt
        else:
            out.append(cur)
            cur = w
    out.append(cur)
    return out


def para(dr, xy, s, size, wght, width, lh, fill=FROST):
    f = font(size, wght)
    x, y = xy
    for ln in wrap(s, f, width):
        dr.text((x, y), ln, font=f, fill=fill)
        y += size * lh
    return y


def glass(img, rect, alpha, blur, radius, edge=True):
    x0, y0, x1, y1 = [int(v) for v in rect]
    region = img.crop((x0, y0, x1, y1)).filter(ImageFilter.GaussianBlur(blur * 0.5))
    ov = Image.new('RGB', region.size, (10, 20, 38))
    region = Image.blend(region, ov, alpha)
    # блик стекла: светлый градиент от верхнего левого угла (как в CSS: 160°, до 42 %)
    gw, gh = region.size
    yy, xx = np.mgrid[0:gh, 0:gw].astype(np.float64)
    ang = math.radians(160 - 90)
    proj = (xx * math.cos(ang) + yy * math.sin(ang))
    proj = (proj - proj.min()) / max(1e-6, proj.max() - proj.min())
    sheen = np.clip(1 - proj / 0.42, 0, 1)[..., None] * alpha * 0.11
    arr = np.asarray(region).astype(np.float64) / 255
    arr = arr * (1 - sheen) + np.array([225, 238, 255]) / 255 * sheen
    region = Image.fromarray((arr * 255).astype(np.uint8), 'RGB')
    m = Image.new('L', region.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, region.size[0] - 1, region.size[1] - 1), radius=radius, fill=255)
    img.paste(region, (x0, y0), m)
    if edge:
        d = ImageDraw.Draw(img, 'RGBA')
        d.rounded_rectangle((x0, y0, x1 - 1, y1 - 1), radius=radius, outline=(190, 215, 255, 30), width=1)


PRE = {
    'hero': dict(horizonY=792, sunX=1180, dawn=0, stars=1, text=(56, 100, 840, 660), plate=(0, 0, 0, 0)),
    'projects': dict(horizonY=770, sunX=900, dawn=0.22, stars=0.8, text=(0, 0, 0, 0), plate=(440, 0, 1440, 900)),
    'contacts': dict(horizonY=700, sunX=1110, dawn=0.9, stars=0.5, text=(0, 0, 0, 0), plate=(0, 0, 740, 900)),
    'phone': dict(horizonY=668, sunX=300, dawn=0, stars=1, text=(8, 80, 384, 350), plate=(0, 0, 0, 0)),
}


def nav(img, W):
    dr = ImageDraw.Draw(img)
    items = ['Проекты', 'Навыки', 'Опыт', 'Контакты']
    f = font(15, 420)
    widths = [f.getlength(s) + 28 for s in items]
    extra = 12 + f.getlength('RU') + f.getlength('EN') + 24 + 12 + f.getlength('Пауза движения') + 50
    total = sum(widths) + extra + 12
    x0 = W - 40 - total
    glass(img, (x0, 28, W - 40, 28 + 48), 0.56, 16, 24)
    dr = ImageDraw.Draw(img)
    x = x0 + 6
    for s, w in zip(items, widths):
        dr.text((x + 14, 41), s, font=f, fill=FROST)
        x += w
    x += 12
    dr.text((x + 4, 41), 'RU', font=f, fill=FROST)
    dr.line((x + 4, 64, x + 4 + f.getlength('RU'), 64), fill=(143, 211, 255), width=2)
    x += f.getlength('RU') + 16
    dr.text((x, 41), 'EN', font=f, fill=MIST)
    x += f.getlength('EN') + 26
    dr.rectangle((x, 47, x + 2, 57), fill=MIST)
    dr.rectangle((x + 6, 47, x + 8, 57), fill=MIST)
    dr.text((x + 16, 41), 'Пауза движения', font=f, fill=MIST)


def chip(img, x, y, k, v, w=None):
    fk, fv = font(13, 340), font(15, 460)
    w = w or max(150, int(max(fk.getlength(k), fv.getlength(v or '')) + 28))
    hgt = 52 if v else 30
    glass(img, (x, y, x + w, y + hgt), 0.56, 14, 12)
    dr = ImageDraw.Draw(img)
    dr.text((x + 14, y + 8), k, font=fk, fill=MIST)
    if v:
        dr.text((x + 14, y + 26), v, font=fv, fill=FROST)
    return w


def hero():
    W, H = 1440, 900
    cx, cy, R = 1040, 470, 380
    img = background(W, H, PRE['hero'], (cx, cy, R * 0.62))
    draw_drone(img, W, H, cx, cy, R, 1.0)
    dr = ImageDraw.Draw(img)
    f = font(140, 150)
    for i, s in enumerate(('Александр', 'Терсков')):
        text(dr, (76, 118 + i * 129 - 22), s, 140, 150, track=-0.045)
    nav(img, W)
    dr = ImageDraw.Draw(img)
    y = para(dr, (80, 430), 'Embedded-разработчик и проектировщик печатных плат', 22, 420, 540, 1.3)
    y = para(dr, (80, y + 14), 'Дроны и микроконтроллеры: от схемы и трассировки печатной платы до прошивки.', 18, 340, 44 * 9.5, 1.55, MIST)
    y += 28
    fb = font(15, 460)
    bw = fb.getlength('Проекты') + 48
    dr.rounded_rectangle((80, y, 80 + bw, y + 46), radius=23, fill=FROST)
    dr.text((104, y + 13), 'Проекты', font=fb, fill=(10, 20, 38))
    glass(img, (92 + bw, y, 92 + bw + fb.getlength('Контакты') + 48, y + 46), 0.4, 12, 23)
    ImageDraw.Draw(img).text((116 + bw, y + 13), 'Контакты', font=fb, fill=FROST)
    chips = [(-0.30, -0.80, 'Размах крыла'), (0.14, -0.80, 'Подъёмные винты'), (0.58, -0.80, 'Полётный контроллер'),
             (-0.42, 0.56, 'Маршевый винт'), (0.02, 0.56, 'Время полёта'), (0.46, 0.56, 'Крейсерская скорость')]
    fk = font(13, 340)
    for ax, ay, k in chips:
        w = max(150, int(fk.getlength(k) + 28))
        chip(img, int(cx + ax * R - w / 2), int(cy + ay * R - 26), k, '[УТОЧНИТЬ]')
    fk2 = font(13, 340)
    w = int(fk2.getlength('модель временная') + 24)
    chip(img, int(cx + 0.62 * R - w / 2), int(cy + 0.8 * R - 15), 'модель временная', None, w)
    return img


def projects():
    W, H = 1440, 900
    img = background(W, H, PRE['projects'], (230, 340, 100 * 0.62))
    draw_drone(img, W, H, 230, 340, 100, 0.12, 0.22)
    glass(img, (440, -40, W + 40, H + 40), 0.64, 20, 28)
    dr = ImageDraw.Draw(img)
    text(dr, (512, 52), 'Проекты', 56, 200, track=-0.035)
    rows = [
        ('Полётный контроллер на основе схемотехники Pixhawk', 'Печатная плата, Дроны', 'Свой полётный контроллер для дрона. За основу беру схемотехнику Pixhawk. Плата в разработке.'),
        ('Вход по отпечатку пальца', 'C, UART, Драйвер', 'Пишу на C обмен по UART с модулем отпечатков пальцев: инициализация, приём и передача данных, смена скорости.'),
        ('Доступ по карте', 'ESP32, ESP-IDF, C++, RFID, Драйвер', 'Пишу на C++ драйвер RFID-считывателя для ESP32 на ESP-IDF: SPI, регистры, антенна, запрос карты и чтение UID.'),
        ('ter-1', 'Печатная плата, Российский МК', 'Отладочная плата на российском микроконтроллере Миландр. В разработке.'),
        ('Прошивка модуля BSync на российском МК К1921ВГ015', 'Российский МК, Прошивка', 'Работаю над прошивкой модуля на российском микроконтроллере.'),
        ('Драйверы и примеры для ESP32', 'ESP32, ESP-IDF, C, C++. Репозитории: 4', 'Учебные примеры для ESP32 на ESP-IDF: кнопка, датчик температуры, дисплей, SD-карта.'),
        ('Электронный симулятор схем на Qt', 'C++, Qt, Симуляция', 'Симулятор электронных схем на C++ и Qt.'),
    ]
    x0, x1 = 512, W - 64
    y = 52 + 56 + 26
    dr.line((x0, y, x1, y), fill=(52, 66, 92))
    ft, fg, fs, fst = font(22, 360), font(13, 340), font(15, 340), font(13, 400)
    for i, (t, tg, s) in enumerate(rows):
        top = y + 13
        tl = wrap(t, ft, 320)
        yy = top
        slnt = -9 if i == 1 else 0
        for ln in tl:
            dr.text((x0 + 4 + (6 if i == 1 else 0), yy), ln, font=font(22, 360, slnt), fill=FROST)
            yy += 26.4
        dr.text((x0 + 4, yy + 4), tg, font=fg, fill=MIST)
        yy += 22
        sl = wrap(s, fs, x1 - x0 - 320 - 128 - 56 - 8)
        sh = len(sl) * 21.75
        bottom = max(yy, top + sh) + 12
        sy = top + (bottom - 12 - top - sh) / 2
        for ln in sl:
            dr.text((x0 + 4 + 320 + 28, sy), ln, font=fs, fill=FROST if i == 1 else MIST)
            sy += 21.75
        stw = fst.getlength('В разработке')
        my = (top + bottom - 12) / 2
        dr.ellipse((x1 - 4 - stw - 15, my - 3.5, x1 - 4 - stw - 8, my + 3.5), fill=(143, 211, 255))
        dr.text((x1 - 4 - stw, my - 9), 'В разработке', font=fst, fill=FROST)
        y = bottom
        dr.line((x0, y, x1, y), fill=(52, 66, 92))
        if i == 1:
            for k in range(x1 - x0):
                a = min(1, k / ((x1 - x0) * 0.6))
                c = tuple(int(52 + (143 - 52) * a) if j < 2 else int(92 + (255 - 92) * a) for j in range(3))
                dr.point((x0 + k, y), fill=c)
    dr.text((x0, y + 22), 'Все проекты', font=font(18, 420), fill=FROST)
    dr.text((x0 + font(18, 420).getlength('Все проекты') + 10, y + 25), '11', font=font(15, 340), fill=MIST)
    return img


def contacts():
    W, H = 1440, 900
    img = background(W, H, PRE['contacts'], (1060, 520, 44 * 0.62))
    draw_drone(img, W, H, 1060, 520, 44, 0.1, 0.9)
    glass(img, (-40, -40, 740, H + 40), 0.64, 20, 28)
    dr = ImageDraw.Draw(img)
    text(dr, (80, 58), 'Контакты', 72, 200, track=-0.035)
    y = para(dr, (80, 168), 'Пишите на почту или в Telegram. Код лежит на GitHub и GitFlic.', 18, 340, 42 * 9.5, 1.55, MIST)
    y += 40
    for k, v in (('Почта', 'terskovsasha06@gmail.com'), ('Telegram', '@kenopk')):
        dr.text((80, y), k, font=font(13, 340), fill=MIST)
        dr.text((80, y + 16), v, font=font(40, 240), fill=FROST)
        lw = font(40, 240).getlength(v)
        dr.line((80, y + 68, 80 + lw, y + 68), fill=(84, 96, 118))
        y += 96
    x = 80
    for k, v in (('GitHub', 'github.com/kenopk'), ('GitFlic', 'gitflic.ru/user/kenopk')):
        dr.text((x, y), k, font=font(13, 340), fill=MIST)
        dr.text((x, y + 16), v, font=font(22, 340), fill=FROST)
        x += font(22, 340).getlength(v) + 48
    fy = H - 40 - 18
    dr.text((80, fy), '© 2026 Александр Терсков', font=font(13, 340), fill=MIST)
    dr.text((80 + 200, fy), 'Авторы и лицензии', font=font(13, 340), fill=FROST)
    dr.text((80 + 340, fy), 'Наверх', font=font(13, 340), fill=FROST)
    return img


def phone():
    W, H = 390, 844
    cx, cy, R = 195, 520, 178
    img = background(W, H, PRE['phone'], (cx, cy, R * 0.62))
    draw_drone(img, W, H, cx, cy, R, 1.0)
    glass(img, (16, 16, 16 + 82, 16 + 36), 0.56, 14, 18)
    glass(img, (W - 16 - 76, 16, W - 16, 16 + 36), 0.56, 14, 18)
    dr = ImageDraw.Draw(img)
    f15 = font(15, 420)
    dr.text((30, 25), 'RU', font=f15, fill=FROST)
    dr.text((58, 25), 'EN', font=f15, fill=MIST)
    dr.text((W - 16 - 62, 25), 'Меню', font=f15, fill=FROST)
    for i, s in enumerate(('Александр', 'Терсков')):
        text(dr, (20, 92 + i * 59 - 10), s, 62, 150, track=-0.04)
    y = para(dr, (22, 236), 'Embedded-разработчик и проектировщик печатных плат', 18, 420, 346, 1.3)
    para(dr, (22, y + 8), 'Дроны и микроконтроллеры: от схемы и трассировки печатной платы до прошивки.', 15, 340, 346, 1.5, MIST)
    for (x, y, k) in ((22, 704, 'Размах крыла'), (199, 704, 'Подъёмные винты'), (22, 770, 'Маршевый винт'), (199, 770, 'Полётный контроллер')):
        chip(img, x, y, k, '[УТОЧНИТЬ]', 169)
    return img


if __name__ == '__main__':
    import os
    os.makedirs(OUT, exist_ok=True)
    for name, fn in (('hero-1440x900', hero), ('projects-1440x900', projects), ('contacts-1440x900', contacts), ('phone-390x844', phone)):
        im = fn()
        im.save(f'{OUT}/{name}.png', optimize=True)
        print('ok', name)
