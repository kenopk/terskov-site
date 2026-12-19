"""PIL-отрисовка заглушки дрона из JSON, который пишет drone.py (для PNG-превью)."""
import json
from PIL import Image, ImageDraw, ImageFilter
import numpy as np

COL = {'body': ((255, 255, 255), (185, 197, 214)), 'wing': ((255, 255, 255), (201, 211, 225)),
       'dark': ((58, 66, 82), (58, 66, 82)), 'rotor': ((58, 66, 82), (58, 66, 82))}
ALPHA = {'body': 255, 'wing': 255, 'dark': 255, 'rotor': 46}

def draw_drone(base, geo_path, cx, cy, width, opacity=1.0, ss=3):
    g = json.load(open(geo_path))
    x0, y0, x1, y1 = g['box']
    s = width / (x1 - x0)
    W = int(width * ss) + 8; H = int((y1 - y0) * s * ss) + 8
    layer = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    for p in g['polys']:
        pts = [((x - x0) * s * ss + 4, (y - y0) * s * ss + 4) for x, y in p['pts']]
        if len(pts) < 3:
            continue
        mask = Image.new('L', (W, H), 0)
        ImageDraw.Draw(mask).polygon(pts, fill=ALPHA[p['kind']])
        top, bot = COL[p['kind']]
        ys = [q[1] for q in pts]; a, b = min(ys), max(ys) + 1e-3
        grad = np.zeros((H, W, 3), np.float32)
        t = np.clip((np.arange(H)[:, None] - a) / (b - a), 0, 1)
        for i in range(3):
            grad[..., i] = top[i] + (bot[i] - top[i]) * (t ** 1.4)
        col = Image.fromarray(grad.astype(np.uint8), 'RGB').convert('RGBA')
        col.putalpha(mask)
        layer = Image.alpha_composite(layer, col)
        if p['kind'] in ('body', 'wing'):
            edge = Image.new('RGBA', (W, H), (0, 0, 0, 0))
            ImageDraw.Draw(edge).line(pts + [pts[0]], fill=(11, 27, 54, 40), width=max(1, ss))
            layer = Image.alpha_composite(layer, edge)
    layer = layer.resize((W // ss, H // ss), Image.LANCZOS)
    if opacity < 1:
        a = layer.getchannel('A').point(lambda v: int(v * opacity)); layer.putalpha(a)
    # мягкая тень-ореол снизу, чтобы белое читалось на светлом
    base.alpha_composite(layer, (int(cx - layer.width / 2), int(cy - layer.height / 2)))
    ox, oy = cx - layer.width / 2, cy - layer.height / 2
    tf = lambda p: ((p[0] - x0) * s + 4 / ss + ox, (p[1] - y0) * s + 4 / ss + oy)
    draw_drone.axis = {k: tf(v) for k, v in g.get('axis', {}).items()}
    return (int(ox), int(oy), layer.width, layer.height)

if __name__ == '__main__':
    import sys
    im = Image.new('RGBA', (1200, 600), (60, 100, 190, 255))
    draw_drone(im, sys.argv[1], 600, 300, 1000)
    im.save(sys.argv[2])
