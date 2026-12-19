"""Процедурный фон направления А «Эшелон»: небо + облачное море + перистые.
Тот же алгоритм, что в board/sky.js (GLSL); здесь — numpy для статичных кадров,
превью и фолбэка без WebGL. Ни фото, ни нейросети: только формулы.
alt ∈ [0;1] — «высота» = доля прокрутки страницы.
Запуск: python3 -I sky.py W H alt out.webp [aspect_tag]
"""
import sys, math
import numpy as np
from PIL import Image

def hexc(h):
    h = h.lstrip('#'); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], np.float64) / 255

# Палитра (sRGB). Линейная интерполяция в sRGB достаточно точна для неба.
PAL = {
    'zenith0': hexc('#2C5DB8'), 'zenith1': hexc('#183C8C'),
    'mid0': hexc('#7AA4DE'), 'mid1': hexc('#4F7FCB'),
    'haze0': hexc('#EAF1F8'), 'haze1': hexc('#D3E1F2'),
    'cloud': hexc('#FBFCFE'), 'shade': hexc('#A9BBD3'), 'gap': hexc('#7C98C2'),
    'sun': hexc('#FFF1D6'), 'grid': hexc('#2C5DB8'),
}

def lerp(a, b, t):
    return a + (b - a) * t

def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def hash2(ix, iy):
    return np.modf(np.abs(np.sin(ix * 127.1 + iy * 311.7) * 43758.5453))[0]

def vnoise(x, y):
    ix, iy = np.floor(x), np.floor(y); fx, fy = x - ix, y - iy
    ux, uy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = hash2(ix, iy); b = hash2(ix + 1, iy); c = hash2(ix, iy + 1); d = hash2(ix + 1, iy + 1)
    return lerp(lerp(a, b, ux), lerp(c, d, ux), uy)

def fbm(x, y, octaves=5):
    v = np.zeros_like(x); amp = 0.5
    for _ in range(octaves):
        v += amp * vnoise(x, y)
        x, y = 1.6 * x + 1.2 * y + 17.0, -1.2 * x + 1.6 * y + 9.0
        amp *= 0.5
    return v

def render(W, H, alt=0.0, t=0.0, fov=38.0, sun_az=-32.0, sun_el=24.0):
    # Камера: высота над облачным морем растёт, тангаж поднимается — горизонт уходит вниз.
    cam_h = lerp(1.0, 3.2, alt)
    pitch = math.radians(lerp(3.2, 11.0, alt))
    aspect = W / H
    ys, xs = np.mgrid[0:H, 0:W].astype(np.float64)
    u = (xs + 0.5) / W * 2 - 1; v = 1 - (ys + 0.5) / H * 2
    tv = math.tan(math.radians(fov) / 2)
    # минимальный размер по вертикали; на портрете поле зрения по горизонтали уже
    dx = u * tv * aspect; dy = v * tv; dz = -np.ones_like(u)
    cp, sp = math.cos(pitch), math.sin(pitch)
    dy2 = dy * cp + dz * (-sp) * -1  # поворот вокруг X на +pitch (камера смотрит вверх)
    dy2 = dy * cp - dz * sp
    dz2 = dy * sp + dz * cp
    n = np.sqrt(dx * dx + dy2 * dy2 + dz2 * dz2)
    dx, dy, dz = dx / n, dy2 / n, dz2 / n
    sa, se = math.radians(sun_az), math.radians(sun_el)
    sun = np.array([math.sin(sa) * math.cos(se), math.sin(se), -math.cos(sa) * math.cos(se)])
    mu = np.clip(dx * sun[0] + dy * sun[1] + dz * sun[2], -1, 1)

    zen = lerp(PAL['zenith0'], PAL['zenith1'], alt); mid = lerp(PAL['mid0'], PAL['mid1'], alt)
    haze = lerp(PAL['haze0'], PAL['haze1'], alt)
    e = np.clip(dy, 0, 1)[..., None]
    k1 = 1 - np.exp(-e * 14.0); k2 = 1 - np.exp(-e * 4.2)
    sky = lerp(lerp(haze, mid, k1), zen, k2)
    halo = (0.30 * np.clip(mu, 0, 1) ** 8 + 0.9 * np.clip(mu, 0, 1) ** 260)[..., None]
    sky = sky + PAL['sun'] * halo * (1 - 0.5 * alt)

    # Перистые: плоскость над камерой, вытянутый шум
    hit_c = np.where(dy > 0.02, 6.0 / np.maximum(dy, 1e-3), 0.0)
    cx, cz = dx * hit_c, dz * hit_c
    cir = fbm(cx * 0.05 + 0.6 * np.sin(cz * 0.04) + t * 0.002, cz * 0.22, 4)
    cir_a = smooth(0.6, 0.9, cir) * np.exp(-hit_c * 0.012) * (dy > 0.02) * lerp(0.35, 0.2, alt)
    sky = lerp(sky, np.ones(3), cir_a[..., None] * 0.9)

    # Облачное море: плоскость y = 0, камера на cam_h
    down = dy < -0.002
    dist = np.where(down, cam_h / np.maximum(-dy, 1e-4), 1e4)
    px, pz = dx * dist, dz * dist - t * 0.03
    sc = 0.38
    def dens(x, z):
        # крупные массы + мелкая «вата» по краям
        return fbm(x * sc, z * sc, 6) + 0.12 * fbm(x * sc * 4.0 + 3.0, z * sc * 4.0, 3)
    f0 = dens(px, pz)
    eps = 0.05
    fx = dens(px + eps, pz); fz = dens(px, pz + eps)
    cov = lerp(0.36, 0.40, alt)
    h = smooth(cov, cov + 0.32, f0)
    gx = (smooth(cov, cov + 0.32, fx) - h) / eps; gz = (smooth(cov, cov + 0.32, fz) - h) / eps
    nx, ny, nz = -gx * 0.7, np.ones_like(gx), -gz * 0.7
    nn = np.sqrt(nx * nx + ny * ny + nz * nz)
    lam = np.clip((nx * sun[0] + ny * sun[1] + nz * sun[2]) / nn, 0, 1)
    ao = 0.55 + 0.45 * h
    lit = lerp(PAL['shade'], PAL['cloud'], (np.clip(0.2 + 0.8 * lam, 0, 1) * ao)[..., None])
    rim = (np.clip(mu, 0, 1) ** 12 * 0.35)[..., None]
    cloud = lerp(PAL['gap'], lit, (h ** 0.6)[..., None]) + PAL['sun'] * rim * h[..., None]
    fog = (1 - np.exp(-dist * lerp(0.07, 0.04, alt)))[..., None]
    sea = lerp(cloud, haze, fog)
    # Сетка «лидара» на облачном море: видна только рядом с дроном (герой), гаснет с высотой
    S = 0.42
    fp = dist * 2 * tv / H * 1.5
    lx = np.abs(np.modf(px / S + 1000.5)[0] - 0.5) * S
    lz = np.abs(np.modf((pz + t * 0.03) / S + 1000.5)[0] - 0.5) * S
    r = np.sqrt(lx * lx + lz * lz)
    rd = np.maximum(0.016, fp * 0.6)
    line = 1 - smooth(rd, rd + fp * 1.2, r)  # точки облака лидара в узлах сетки
    scan = np.exp(-((dist - 5.5) ** 2) / 1.2)  # волна скана; в GLSL центр бежит от камеры к горизонту
    g_a = line * np.exp(-dist * 0.09) * (0.10 + 0.60 * scan) * (1 - smooth(0.0, 0.3, alt))
    sea = lerp(sea, PAL['grid'], g_a[..., None])
    # мягкий стык у горизонта (дымка)
    blend = smooth(-0.02, 0.012, dy)[..., None]
    col = np.where(down[..., None], sea, sky)
    band = np.exp(-np.abs(dy) * 60.0)[..., None]
    col = lerp(col, haze * 1.01, band * 0.85)
    # зерно против бандинга (в GLSL — то же, 1/255)
    col = col + (hash2(xs, ys)[..., None] - 0.5) / 255
    return np.clip(col, 0, 1)

def horizon_y(H, alt, fov=38.0):
    pitch = math.radians(lerp(3.2, 11.0, alt)); tv = math.tan(math.radians(fov) / 2)
    return (0.5 + 0.5 * math.tan(pitch) / tv) * H

if __name__ == '__main__':
    W, H, alt, out = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
    img = render(W, H, alt)
    Image.fromarray((img * 255 + 0.5).astype(np.uint8), 'RGB').save(out, quality=88)
    print(out, 'horizon y =', round(horizon_y(H, alt), 1))
