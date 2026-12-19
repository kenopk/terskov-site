"""PNG-превью экранов гибрида (не скриншоты браузера): небо — CPU-кадры сцены
(hybrid-sky.mjs), дрон и модель — кадры 3D-группы (assets/models/**/preview, фон вырезан,
свет НЕ студийный), стекло — blur+saturate+brightness+тёмная заливка как в CSS, текст — Geologica.
   python3 -I docs/design/hybrid/tools/previews.py → docs/design/hybrid/board/*.png"""
import json, pathlib
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageEnhance, ImageFont

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUTDIR = pathlib.Path('/tmp/hybrid-sky-out')
OUT = HERE.parent / 'board'; OUT.mkdir(exist_ok=True)
tok = json.loads((ROOT / 'design-tokens.json').read_text())
lay = json.loads((HERE.parent / 'layout.json').read_text())
stats = json.loads((OUTDIR / 'stats.json').read_text())
site = json.loads((ROOT / 'content/site.json').read_text())
copy = json.loads((ROOT / 'docs/copy/showcase.json').read_text())
pj = json.loads((ROOT / 'content/projects/flight-controller-pixhawk/project.json').read_text())
F = ROOT / 'assets/fonts/geologica/ttf'
def font(w, px): return ImageFont.truetype(str(F / f'Geologica-{w}.ttf'), int(px))
def mono(px): return ImageFont.truetype(str(ROOT / 'assets/fonts/geist-mono/ttf/GeistMono-Regular.ttf'), int(px))
def hx(s, a=255): s = s.lstrip('#'); return tuple(int(s[i:i+2], 16) for i in (0, 2, 4)) + (a,)
INK, MUTED, ACC, PAPER, DAWN = hx('#EAF2FA'), hx('#C3D0E0'), hx('#8FD3FF'), hx('#0A1426'), hx('#FFC9A3')
G = tuple(int(v) for v in tok['glass']['rgb']['value'].split())
A = {k: v['value'] for k, v in tok['glass']['alpha'].items() if isinstance(v, dict)}

def sky(view, sec):
    W, H = map(int, view.split('x')); k = f'{sec}-{view}'
    im = Image.frombytes('RGB', (stats[k]['W'], stats[k]['H']), (OUTDIR / f'{k}.rgb').read_bytes())
    return im.resize((W, H), Image.BICUBIC).convert('RGBA')

def key_out(path, thr=16):
    im = Image.open(path).convert('RGB'); a = np.asarray(im).astype(int); H, W, _ = a.shape
    left = np.median(a[:, :6], axis=1); right = np.median(a[:, -6:], axis=1)
    t = np.linspace(0, 1, W)[None, :, None]
    bg = left[:, None, :] * (1 - t) + right[:, None, :] * t
    diff = np.abs(a - bg).max(axis=2) > thr
    m = Image.fromarray(np.where(diff, 255, 0).astype(np.uint8))
    m = m.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.MinFilter(5))  # закрытие: дыры в бликах, но не просветы между балками
    mask = m.filter(ImageFilter.GaussianBlur(0.8))
    rgba = im.convert('RGBA'); rgba.putalpha(mask)
    return rgba.crop(mask.getbbox())

def night_grade(img, rim=True):
    """Грубая имитация студии: притемнить заливку, холодный контровой ореол по краю альфы (НЕ рендер)."""
    rgb = ImageEnhance.Brightness(img.convert('RGB')).enhance(0.78)
    rgb = Image.blend(rgb, Image.new('RGB', img.size, (40, 60, 100)), 0.12)
    out = rgb.convert('RGBA'); out.putalpha(img.getchannel('A'))
    if rim:
        a = img.getchannel('A'); edge = Image.fromarray(np.clip(np.asarray(a.filter(ImageFilter.MaxFilter(5))).astype(int) - np.asarray(a.filter(ImageFilter.MinFilter(5))).astype(int), 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.5))
        glow = Image.new('RGBA', img.size, hx('#9FD8FF')); glow.putalpha(edge.point(lambda v: int(v * 0.55)))
        out = Image.alpha_composite(out, glow)
    return out

def place(base, obj, box, contain=True):
    x0, y0, x1, y1 = box; bw, bh = x1 - x0, y1 - y0
    s = min(bw / obj.width, bh / obj.height); o = obj.resize((int(obj.width * s), int(obj.height * s)), Image.LANCZOS)
    base.alpha_composite(o, (x0 + (bw - o.width) // 2, y0 + (bh - o.height) // 2)); return o

def glass(base, box, alpha, blur=24, radius=28, edge=True, solid=False):
    x0, y0, x1, y1 = map(int, box)
    reg = base.crop((x0, y0, x1, y1)).convert('RGB')
    if not solid:
        reg = reg.filter(ImageFilter.GaussianBlur(blur / 2)); reg = ImageEnhance.Color(reg).enhance(1.4); reg = ImageEnhance.Brightness(reg).enhance(0.92)
    reg = Image.blend(reg, Image.new('RGB', reg.size, G), alpha).convert('RGBA')
    m = Image.new('L', reg.size, 0); ImageDraw.Draw(m).rounded_rectangle((0, 0, reg.width - 1, reg.height - 1), radius, fill=255)
    base.paste(reg, (x0, y0), m)
    d = ImageDraw.Draw(base, 'RGBA')
    if edge:
        d.rounded_rectangle((x0, y0, x1 - 1, y1 - 1), radius, outline=(190, 215, 255, 41), width=1)
        d.line((x0 + radius, y0 + 1, x1 - radius, y0 + 1), fill=(220, 235, 255, 31))

def text(d, xy, s, f, fill=INK, tracking=0.0, anchor='la'):
    if not tracking: d.text(xy, s, font=f, fill=fill, anchor=anchor); return
    x, y = xy
    for ch in s:
        d.text((x, y), ch, font=f, fill=fill, anchor=anchor); x += f.getlength(ch) + tracking * f.size

def pill(d, box, label, f, fill_bg=None, fg=INK, outline=None):
    d.rounded_rectangle(box, (box[3] - box[1]) // 2, fill=fill_bg, outline=outline, width=1)
    cx, cy = (box[0] + box[2]) / 2, (box[1] + box[3]) / 2; d.text((cx, cy), label, font=f, fill=fg, anchor='mm')

def chip(base, box, label, f):
    w = int(f.getlength(label)) + 24
    box = [box[0], box[1], box[0] + w, box[3]] if box[0] < 700 or base.width < 600 else [box[2] - w, box[1], box[2], box[3]]
    glass(base, box, A['chip'], radius=12, solid=True)
    ImageDraw.Draw(base, 'RGBA').text((box[0] + 12, (box[1] + box[3]) / 2), label, font=f, fill=INK, anchor='lm')

def bracket(d, box, size=14, w=2, col=(234, 242, 250, 217)):
    x0, y0, x1, y1 = box
    for (x, y, sx, sy) in [(x0, y0, 1, 1), (x1, y0, -1, 1), (x0, y1, 1, -1), (x1, y1, -1, -1)]:
        d.line((x, y, x + sx * size, y), fill=col, width=w); d.line((x, y, x, y + sy * size), fill=col, width=w)

def rail(base, box, active, n=13, alt='24,0 км'):
    x0, y0, x1, y1 = box; glass(base, (x0 - 6, y0 - 12, x1 + 6, y1 + 12), A['rail'], radius=18, solid=True)
    d = ImageDraw.Draw(base, 'RGBA'); cx = (x0 + x1) // 2
    for i in range(n):
        y = y0 + (y1 - y0) * i / (n - 1); minor = 2 <= i <= 8; L = 8 if minor else 12
        col = ACC if i == active else (234, 242, 250, 115)
        d.line((cx - (L if i == active else L // 2), y, cx + (L if i == active else L // 2), y), fill=col, width=2)
    d.text((cx, y1 + 30), alt, font=mono(12), fill=MUTED, anchor='mm')

def header(base, box, phone=False):
    glass(base, box, A['header'], radius=(box[3] - box[1]) // 2)
    d = ImageDraw.Draw(base, 'RGBA'); cy = (box[1] + box[3]) / 2
    d.text((box[0] + 22, cy), 'АТ', font=font('Medium', 17), fill=INK, anchor='lm')
    if phone:
        pill(d, (box[2] - 96, box[1] + 6, box[2] - 6, box[3] - 6), 'Меню', font('Medium', 15), outline=(234, 242, 250, 70)); return
    x = box[0] + 92
    for s in ['Проекты', 'Навыки', 'Опыт', 'Контакты']:
        d.text((x, cy), s, font=font('Medium', 15), fill=INK, anchor='lm'); x += font('Medium', 15).getlength(s) + 28
    x2 = box[2] - 20
    for s in ['Анимации', 'EN', 'RU'][::1]:
        w = font('Medium', 15).getlength(s); d.text((x2 - w, cy), s, font=font('Medium', 15), fill=INK if s != 'EN' else MUTED, anchor='lm'); x2 -= w + 22

def note(base, s):
    if base.width < 600: s = 'превью, не браузер: см. README'
    d = ImageDraw.Draw(base, 'RGBA'); d.text((base.width - 12, base.height - 8), s, font=font('Regular', 11), fill=(234, 242, 250, 150), anchor='rd')

DRONE = key_out(ROOT / 'assets/models/preview/hero.webp')
PIX = key_out(ROOT / 'assets/models/projects/preview/flight-controller-pixhawk-exploded.webp', thr=10)
NAME = site['name']['short']['ru'].split()
note_txt = 'превью: небо — CPU-модель сцены; дрон/модель — кадр 3D-группы, фон вырезан, свет не студийный'

def hero(view):
    z = lay[view]['hero']; W, H = map(int, view.split('x')); im = sky(view, 'hero'); phone = W < 600
    dz = z['drone']; o = place(im, night_grade(DRONE, rim=True) if False else DRONE, dz)
    d = ImageDraw.Draw(im, 'RGBA')
    nx0, ny0, nx1, ny1 = z['name']; size = 60 if phone else (176 if W >= 1920 else 140)
    f = font('ExtraLight', size); lh = size * (0.96 if phone else 0.9)
    for i, w in enumerate(NAME): text(d, (nx0 - size * 0.035, ny0 + i * lh), w, f, tracking=-0.045)
    rx0, ry0, rx1, ry1 = z['role']; fr = font('Regular', 17 if phone else (24 if W >= 1920 else 21))
    d.text((rx0, ry0), 'Embedded-разработчик и проектировщик' if not phone else 'Embedded-разработчик', font=fr, fill=INK)
    d.text((rx0, ry0 + fr.size * 1.3), 'печатных плат' if not phone else 'и проектировщик печатных плат', font=fr, fill=INK)
    if not phone:
        fl = font('Light', 19 if W >= 1920 else 17)
        dl = ['Дроны и микроконтроллеры: от схемы', 'и трассировки печатной платы до прошивки.']
        for i, s in enumerate(dl): d.text((rx0, ry0 + fr.size * 2.9 + i * fl.size * 1.45), s, font=fl, fill=MUTED)
        bx0, by0, bx1, by1 = z['buttons']; fb = font('Medium', 16)
        pill(d, (bx0, by0, bx0 + 150, by1), 'Проекты', fb, fill_bg=INK, fg=PAPER)
        glass(im, (bx0 + 164, by0, bx0 + 344, by1), A['plate-day'], radius=(by1 - by0) // 2)
        d = ImageDraw.Draw(im, 'RGBA'); pill(d, (bx0 + 164, by0, bx0 + 344, by1), 'Резюме PDF', fb, outline=(234, 242, 250, 60))
    else:
        px = z['plate']; glass(im, px, A['plate-day'], radius=22); d = ImageDraw.Draw(im, 'RGBA'); fl = font('Light', 16)
        for i, s in enumerate(['Дроны и микроконтроллеры: от схемы', 'и трассировки печатной платы', 'до прошивки.']): d.text((px[0] + 18, px[1] + 18 + i * 23), s, font=fl, fill=MUTED)
        fb = font('Medium', 15); by = px[1] + 110
        pill(d, (px[0] + 18, by, px[0] + 172, by + 52), 'Проекты', fb, fill_bg=INK, fg=PAPER)
        pill(d, (px[0] + 184, by, px[2] - 18, by + 52), 'Резюме PDF', fb, outline=(234, 242, 250, 80))
    labels = ['Маршевый винт', 'Подъёмные винты', 'Крыло']
    for i, c in enumerate(z['chips']):
        chip(im, c, labels[i % 3], font('Medium', 13 if phone else 14))
    d = ImageDraw.Draw(im, 'RGBA')
    for i, c in enumerate(z.get('hudChips', [])):
        glass(im, c, A['chip'], radius=12, solid=True); d = ImageDraw.Draw(im, 'RGBA')
        d.text((c[0] + 12, (c[1] + c[3]) / 2), '01 / 13  Герой' if i == 0 else 'высота 24,0 км', font=mono(12), fill=MUTED, anchor='lm')
    header(im, z['header'], phone)
    if 'rail' in z: rail(im, z['rail'], 0)
    note(im, note_txt); return im

def project(view):
    z = lay[view]['project']; W, H = map(int, view.split('x')); im = sky(view, 'projects'); phone = W < 600
    st = z['stage']; d = ImageDraw.Draw(im, 'RGBA')
    cx = (st[0] + st[2]) // 2; fy = st[3] - (st[3] - st[1]) * 0.06
    sh = Image.new('RGBA', im.size, (0, 0, 0, 0)); ImageDraw.Draw(sh).ellipse((cx - (st[2] - st[0]) * 0.36, fy - 26, cx + (st[2] - st[0]) * 0.36, fy + 26), fill=(0, 0, 0, 150))
    im.alpha_composite(sh.filter(ImageFilter.GaussianBlur(18)))
    ImageDraw.Draw(im, 'RGBA').ellipse((cx - (st[2] - st[0]) * 0.3, fy - 22, cx + (st[2] - st[0]) * 0.3, fy + 22), outline=(143, 211, 255, 56), width=2)
    o = place(im, night_grade(PIX), st)
    ox = st[0] + ((st[2] - st[0]) - o.width) // 2; oy = st[1] + ((st[3] - st[1]) - o.height) // 2
    ly = oy + int(o.height * 0.42)  # лидар: плоскость скана
    scan = Image.new('RGBA', im.size, (0, 0, 0, 0)); sd = ImageDraw.Draw(scan)
    a = o.getchannel('A').crop((0, max(0, ly - oy - 3), o.width, ly - oy + 3))
    band = Image.new('RGBA', a.size, hx('#8FD3FF', 230)); band.putalpha(a.point(lambda v: int(v * 0.9)))
    scan.alpha_composite(band, (ox, ly - 3)); im.alpha_composite(scan.filter(ImageFilter.GaussianBlur(1.2))); im.alpha_composite(scan)
    d = ImageDraw.Draw(im, 'RGBA')
    labels = [h['label']['ru'] for h in copy['projects']['flight-controller-pixhawk']['hotspots']]
    for i, c in enumerate(z['chips']):
        chip(im, c, labels[i], font('Medium', 13 if phone else 14)); d = ImageDraw.Draw(im, 'RGBA')
        px_ = c[0] - 26 if c[0] > cx else c[2] + 26; py_ = (c[1] + c[3]) // 2
        bracket(d, (px_ - 12, py_ - 12, px_ + 12, py_ + 12), size=6); d.ellipse((px_ - 3, py_ - 3, px_ + 3, py_ + 3), fill=INK)
    c = z['counter']; d.text((c[0], c[1]), '01 / 07', font=mono(13), fill=MUTED)
    p = z['plate']; glass(im, p, A['plate-night'], radius=22 if phone else 28); d = ImageDraw.Draw(im, 'RGBA')
    ft = font('Light', 30 if phone else (52 if W >= 1920 else 46)); pad = 20 if phone else 32
    title = pj['title']['ru']; words = title.split(); lines = []; cur = ''
    for w in words:
        t = (cur + ' ' + w).strip()
        if ft.getlength(t) > (p[2] - p[0] - 2 * pad): lines.append(cur); cur = w
        else: cur = t
    lines.append(cur)
    y = p[1] + pad
    for s in lines: text(d, (p[0] + pad, y), s, ft, tracking=-0.03); y += ft.size * 1.02
    fl = font('Light', 16 if phone else 17); tg = copy['projects']['flight-controller-pixhawk']['tagline']['ru']
    y += 12; cur = ''
    for w in tg.split():
        t2 = (cur + ' ' + w).strip()
        if fl.getlength(t2) > p[2] - p[0] - 2 * pad: d.text((p[0] + pad, y), cur, font=fl, fill=MUTED); y += fl.size * 1.45; cur = w
        else: cur = t2
    d.text((p[0] + pad, y), cur, font=fl, fill=MUTED); y += fl.size * 2.2; fb = font('Medium', 14)
    d.ellipse((p[0] + pad, y + 14, p[0] + pad + 8, y + 22), fill=DAWN); d.text((p[0] + pad + 16, y + 18), 'В разработке', font=fb, fill=INK, anchor='lm')
    pill(d, (p[0] + pad + 140, y, p[0] + pad + 330, y + 36), 'Репозиторий скоро', fb, outline=(234, 242, 250, 70), fg=MUTED)
    if 'tag' in z:
        t = z['tag']; ftag = font('Regular', 13); lab = copy['ui']['showcase']['modelLabel']['ru']
        d.text((t[2], (t[1] + t[3]) / 2), lab, font=ftag, fill=MUTED, anchor='rm')
        bx1 = t[2] - ftag.getlength(lab) - 20; pill(d, (bx1 - 120, t[1] - 4, bx1, t[3] + 4), 'Разобрать', font('Medium', 14), outline=(234, 242, 250, 70))
    header(im, (72, 24, 1368, 72) if view == '1440x900' else ((96, 32, 1824, 84) if not phone else (12, 12, 378, 60)), phone)
    if 'rail' in z: rail(im, z['rail'], 2, alt='32,0 км')
    note(im, note_txt) if not phone else None; return im

def contacts(view):
    z = lay[view]['contacts']; W, H = map(int, view.split('x')); im = sky(view, 'contacts'); phone = W < 600
    d = ImageDraw.Draw(im, 'RGBA'); t = z['title']; fh = font('ExtraLight', 56 if phone else 88)
    text(d, (t[0], t[1]), 'Контакты', fh, tracking=-0.035)
    l = z['links']; fc = font('Light', 30 if phone else 52)
    em = site.get('contacts', {}).get('email') if isinstance(site.get('contacts'), dict) else None
    d.text((l[0], l[1] + 10), 'terskovsasha06@gmail.com' if not phone else 'terskovsasha06', font=fc, fill=INK)
    if phone: d.text((l[0], l[1] + 46), '@gmail.com', font=fc, fill=INK)
    d.text((l[0], l[1] + (110 if phone else 84)), 'Telegram @kenopk', font=fc, fill=INK)
    fs = font('Regular', 19)
    yy = l[1] + (176 if phone else 170)
    for s in ['GitHub ↗', 'GitFlic ↗', 'Резюме PDF ↓']:
        d.text((l[0], yy), s, font=fs, fill=INK); yy += 34
    if 'drone' in z: place(im, DRONE.resize((DRONE.width // 3, DRONE.height // 3)), z['drone'])
    f = z['footer']; glass(im, f, A['plate-dawn'], radius=0); d = ImageDraw.Draw(im, 'RGBA')
    if phone:
        d.text((20, f[1] + 18), '© Александр Терсков', font=font('Regular', 14), fill=MUTED)
        d.text((20, f[1] + 44), 'Авторы и лицензии   Наверх ↑', font=font('Regular', 14), fill=MUTED)
    else:
        d.text((f[0] + 72, (f[1] + f[3]) / 2), '© Александр Терсков', font=font('Regular', 14), fill=MUTED, anchor='lm')
        d.text((f[2] - 72, (f[1] + f[3]) / 2), 'Авторы и лицензии   Наверх ↑', font=font('Regular', 14), fill=MUTED, anchor='rm')
    header(im, (72, 24, 1368, 72) if not phone else (12, 12, 378, 60), phone)
    if 'rail' in z: rail(im, z['rail'], 12, alt='24,0 км')
    note(im, note_txt); return im

shots = {
 'hero-1440x900': hero('1440x900'), 'hero-1920x1080': hero('1920x1080'), 'hero-390x844': hero('390x844'),
 'project-1440x900': project('1440x900'), 'project-390x844': project('390x844'),
 'contacts-1440x900': contacts('1440x900'), 'contacts-390x844': contacts('390x844'),
}
for k, v in shots.items(): v.convert('RGB').save(OUT / f'{k}.png', optimize=True)
# лист фона: день → ночь → рассвет
secs = ['hero', 'ru70', 'projects', 'skills', 'experience', 'contacts']
th = [sky('1440x900', s).resize((480, 300)) for s in secs]
sheet = Image.new('RGBA', (1440, 640), PAPER); ds = ImageDraw.Draw(sheet)
for i, t in enumerate(th):
    x, y = (i % 3) * 480, (i // 3) * 320; sheet.paste(t, (x, y)); ds.text((x + 12, y + 302), f'{secs[i]} · {tok["scene"]["skyPhase"][secs[i]]}', font=font('Regular', 13), fill=MUTED)
sheet.convert('RGB').save(OUT / 'sky-sections.png', optimize=True)
# обзор
ov = Image.new('RGB', (1440 + 390 + 48, 900 * 3 + 64), PAPER[:3])
for i, k in enumerate(['hero', 'project', 'contacts']):
    ov.paste(shots[f'{k}-1440x900'].convert('RGB'), (16, 16 + i * 916)); ov.paste(shots[f'{k}-390x844'].convert('RGB') if f'{k}-390x844' in shots else Image.new('RGB', (390, 844)), (1472, 16 + i * 916))
ov.resize((ov.width // 2, ov.height // 2), Image.LANCZOS).save(OUT / 'overview.png', optimize=True)
print('ok', list(shots))
