"""Заглушка дрона для доски направления А: VTOL-квадроплан из простых тел.
Строит 3D-точки деталей, проецирует с заданного ракурса и пишет SVG (выпуклые
оболочки деталей, порядок по глубине). Тот же список полигонов отдаёт PIL-превью.
Это схема-силуэт для композиции, а не модель: настоящую модель даёт 3D-дизайнер.
Запуск: python3 -I drone.py <папка_вывода>
"""
import math, sys, json
import numpy as np

def ellipsoid(c, r, n=18):
    pts = []
    for i in range(n + 1):
        th = math.pi * i / n
        for j in range(n):
            ph = 2 * math.pi * j / n
            pts.append((c[0] + r[0] * math.sin(th) * math.cos(ph),
                        c[1] + r[1] * math.sin(th) * math.sin(ph),
                        c[2] + r[2] * math.cos(th)))
    return pts

def box(lo, hi):
    return [(x, y, z) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]

def quad(pts, thick=0.012):
    out = []
    for p in pts:
        out += [(p[0], p[1] - thick, p[2]), (p[0], p[1] + thick, p[2])]
    return out

def cyl_z(cx, cy, z0, z1, r, n=12):
    pts = []
    for z in (z0, z1):
        for j in range(n):
            a = 2 * math.pi * j / n
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a), z))
    return pts

def disc_y(c, r, n=40):
    return [(c[0] + r * math.cos(2 * math.pi * j / n), c[1], c[2] + r * math.sin(2 * math.pi * j / n)) for j in range(n)]

def disc_z(c, r, n=40):
    return [(c[0] + r * math.cos(2 * math.pi * j / n), c[1] + r * math.sin(2 * math.pi * j / n), c[2]) for j in range(n)]

# Оси: +X — правое крыло, +Y — вверх, +Z — нос. Размах 3,0 условных единицы.
PARTS = []
def part(name, pts, kind):
    PARTS.append((name, pts, kind))

part('fuselage', ellipsoid((0, 0.0, -0.05), (0.15, 0.14, 0.9)), 'body')
part('canopy', ellipsoid((0, 0.08, 0.35), (0.1, 0.07, 0.3)), 'body')
for s in (-1, 1):
    # крыло: корень хорда 0.42, конец 0.2, лёгкое V
    root = [(0.12 * s, 0.05, 0.28), (0.12 * s, 0.05, -0.14)]
    tip = [(1.5 * s, 0.13, 0.12), (1.5 * s, 0.13, -0.08)]
    part('wing', quad([root[0], root[1], tip[1], tip[0]]), 'wing')
    part('winglet', quad([(1.5 * s, 0.13, 0.12), (1.5 * s, 0.13, -0.10), (1.53 * s, 0.38, -0.12), (1.53 * s, 0.38, 0.0)], 0.01), 'wing')
    # балка
    part('boom', cyl_z(0.52 * s, 0.0, -1.25, 0.95, 0.028), 'dark')
    # киль на конце балки
    part('fin', quad([(0.52 * s, 0.02, -1.02), (0.52 * s, 0.02, -1.26), (0.52 * s, 0.34, -1.30), (0.52 * s, 0.34, -1.18)], 0.008), 'wing')
    # моторы и подъёмные винты (диск — след вращения)
    for z in (0.95, -1.25 + 0.0):
        zz = z if z > 0 else -0.72
        part('motor', cyl_z(0.52 * s, 0.06, zz - 0.04, zz + 0.04, 0.04), 'dark')
        part('rotor', disc_y((0.52 * s, 0.1, zz), 0.36), 'rotor')
part('stab', quad([(-0.52, 0.30, -1.20), (0.52, 0.30, -1.20), (0.52, 0.30, -1.30), (-0.52, 0.30, -1.30)], 0.01), 'wing')
part('pusher', disc_z((0, 0.0, -0.98), 0.2), 'rotor')

def rot(yaw, pitch, roll=0.0):
    cy, sy = math.cos(math.radians(yaw)), math.sin(math.radians(yaw))
    cp, sp = math.cos(math.radians(pitch)), math.sin(math.radians(pitch))
    cr, sr = math.cos(math.radians(roll)), math.sin(math.radians(roll))
    Ry = np.array([[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]])
    Rx = np.array([[1, 0, 0], [0, cp, -sp], [0, sp, cp]])
    Rz = np.array([[cr, -sr, 0], [sr, cr, 0], [0, 0, 1]])
    return Rx @ Rz @ Ry

def hull(points):
    pts = sorted(set(points))
    if len(pts) < 3:
        return pts
    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
    lo, hi = [], []
    for p in pts:
        while len(lo) >= 2 and cross(lo[-2], lo[-1], p) <= 0: lo.pop()
        lo.append(p)
    for p in reversed(pts):
        while len(hi) >= 2 and cross(hi[-2], hi[-1], p) <= 0: hi.pop()
        hi.append(p)
    return lo[:-1] + hi[:-1]

def project(yaw, pitch, roll=0.0, dist=7.0):
    R = rot(yaw, pitch, roll)
    polys = []
    for name, pts, kind in PARTS:
        P = (R @ np.array(pts).T).T
        depth = P[:, 2].mean()  # +z к зрителю после поворота? камера смотрит вдоль -Z, зритель на +Z
        f = dist / (dist - P[:, 2])
        xy = [(round(float(x * k), 4), round(float(-y * k), 4)) for x, y, k in zip(P[:, 0], P[:, 1], f)]
        # нормаль «верха» детали для затенения: насколько деталь смотрит вверх
        up = (R @ np.array([0, 1, 0]))[1]
        polys.append({'name': name, 'kind': kind, 'depth': float(depth), 'pts': hull(xy), 'up': float(up)})
    polys.sort(key=lambda p: p['depth'])
    # нос и хвост на экране — для инверсионного следа
    pn = R @ np.array([0, 0, 0.9]); pt = R @ np.array([0, 0, -1.0])
    fn, ft = dist / (dist - pn[2]), dist / (dist - pt[2])
    axis = {'nose': [float(pn[0] * fn), float(-pn[1] * fn)], 'tail': [float(pt[0] * ft), float(-pt[1] * ft)]}
    xs = [x for p in polys for x, _ in p['pts']]; ys = [y for p in polys for _, y in p['pts']]
    box = (min(xs), min(ys), max(xs), max(ys))
    return polys, box, axis

STYLE = {
    'body': ('url(#gBody)', 'rgba(11,27,54,.18)'),
    'wing': ('url(#gWing)', 'rgba(11,27,54,.16)'),
    'dark': ('#3A4252', 'none'),
    'rotor': ('rgba(58,66,82,.16)', 'rgba(58,66,82,.28)'),
}

def to_svg(polys, box, pad=0.06, title='Силуэт дрона'):
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    vb = f'{x0 - pad*w:.4f} {y0 - pad*h:.4f} {w*(1+2*pad):.4f} {h*(1+2*pad):.4f}'
    out = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{vb}" role="img" aria-label="{title}">',
           '<defs>',
           '<linearGradient id="gBody" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".55" stop-color="#EEF2F7"/><stop offset="1" stop-color="#B9C5D6"/></linearGradient>',
           '<linearGradient id="gWing" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset=".6" stop-color="#F1F4F8"/><stop offset="1" stop-color="#C9D3E1"/></linearGradient>',
           '</defs>']
    for p in polys:
        fill, stroke = STYLE[p['kind']]
        d = 'M' + ' L'.join(f'{x:.4f} {y:.4f}' for x, y in p['pts']) + 'Z'
        cls = f' class="part-{p["kind"]} part-{p["name"]}"'
        out.append(f'<path{cls} d="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{0.004*w:.4f}" stroke-linejoin="round"/>')
    out.append('</svg>')
    return '\n'.join(out)

if __name__ == '__main__':
    outdir = sys.argv[1]
    views = {'drone-hero': (-38, 22, -4), 'drone-cruise': (-112, 8, 6), 'drone-far': (-150, 4, 0)}
    meta = {}
    for name, (yaw, pitch, roll) in views.items():
        polys, box, axis = project(yaw, pitch, roll)
        open(f'{outdir}/{name}.svg', 'w').write(to_svg(polys, box))
        json.dump({'polys': polys, 'box': box, 'axis': axis}, open(f'{outdir}/{name}.json', 'w'))
        meta[name] = {'aspect': round((box[2]-box[0])/(box[3]-box[1]), 3), 'axis': axis, 'box': box}
    print(meta)
