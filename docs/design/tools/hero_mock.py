"""Макет героя после КТ2 на реальном фото + контраст имени по пикселям под глифами.
  python3 -I hero_mock.py <assets/images> <Commissioner VF .ttf> <out-dir> [a_plate a_header]

Раскладка — спецификация docs/design/concept.md «Правки после КТ2»: имя над холмом (z name > hill),
плашка героя начинается под выносными имени, зона дрона — над именем справа, характеристики —
полупрозрачные чипы рядом с дроном, без линий. Дрон в макете — пунктирная рамка (модели ещё нет).
"""
import sys, json
import numpy as np
from PIL import Image, ImageDraw, ImageFont

IMG, VF, OUT = sys.argv[1:4]
A_PLATE = float(sys.argv[4]) if len(sys.argv) > 4 else 0.72
A_HEAD = float(sys.argv[5]) if len(sys.argv) > 5 else 0.9
INK = (0x15, 0x20, 0x3A); PAPER = (0xEE, 0xF1, 0xF3); ACC = (0xCC, 0x1F, 0x5A)
HZ = json.load(open(f'{IMG}/horizon.json'))
ASPECT = {'landscape': 0.56253, 'portrait': 1.33346}
BASE = {'landscape': 0.5278, 'portrait': 0.5194}

def lin(c): c = c / 255.0; return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
def lum(a): l = lin(np.asarray(a, float)); return 0.2126 * l[..., 0] + 0.7152 * l[..., 1] + 0.0722 * l[..., 2]
def cr(a, b): hi = np.maximum(a, b); lo = np.minimum(a, b); return (hi + 0.05) / (lo + 0.05)

def font(size, wght, slnt=0):
    f = ImageFont.truetype(VF, round(size))
    ax = f.get_variation_axes(); val = {'Weight': wght, 'Slant': slnt, 'Flare': 0, 'Volume': 0}
    f.set_variation_by_axes([val.get(a['name'].decode(), a['default']) for a in ax]); return f

def clamp(a, v, b): return max(a, min(v, b))

def mock(vw, vh, kind, lang='ru'):
    mobile = vw < 768
    r = ASPECT[kind]
    st, sh = (0.0, vh) if mobile else (-0.04 * vh, 1.14 * vh)
    fh = max(sh, r * vw); fw = fh / r; top = st + (sh - fh) / 2
    left = (vw - fw) * (0.30 if (mobile and kind == 'landscape') else 0.5)
    pre = 'field-portrait-' if kind == 'portrait' else 'field-'
    src = Image.open(f'{IMG}/{pre}1920.jpg').convert('RGB').resize((round(fw), round(fh)), Image.LANCZOS)
    canvas = Image.new('RGB', (vw, vh), PAPER); canvas.paste(src, (round(left), round(top)))
    photo = np.asarray(canvas).astype(float)
    M = clamp(20, 0.045 * vw, 88); G = clamp(16, 0.018 * vw, 32)
    page = min(vw, 1760 + 2 * M); off = (vw - page) / 2; col = (page - 2 * M - 11 * G) / 12
    base = top + BASE[kind] * fh
    compact = (not mobile) and vh <= 820  # низкие ноутбуки: плашка компактнее
    rep = {'viewport': [vw, vh], 'frame': kind}

    # --- имя
    name = {'ru': 'Александр Терсков', 'en': 'Aleksandr Terskov'}[lang]
    if mobile:
        size, wght, lines, lh, track = clamp(48, 0.14 * vw, 64), 220, name.split(' '), 1.0, -0.01
    elif vw < 1024:
        size, wght, lines, lh, track = min(clamp(48, 19.2 + 0.08 * vw, 168), 0.155 * vh), 140, name.split(' '), 0.96, -0.015
    else:
        size, wght, lines, lh, track = min(clamp(48, 19.2 + 0.08 * vw, 168), 0.155 * vh), 140, [name], 0.92, -0.015
    if kind == 'portrait' or vw < 1024:
        base -= 0.24 * size  # портрет и телефон: выносные «р», «д» над гребнем, а не на тёмном склоне
    fn = font(size, wght, -12)
    mask = Image.new('L', (vw, vh), 0); md = ImageDraw.Draw(mask)
    x0 = off + M
    bboxes = []
    for i, s in enumerate(reversed(lines)):
        b = base - i * lh * size
        x = x0
        for ch in s:  # трекинг вручную
            md.text((x, b), ch, font=fn, fill=255, anchor='ls'); x += fn.getlength(ch) + track * size
        bb = mask.getbbox(); bboxes.append(bb)
    nb = mask.getbbox()  # габарит имени целиком (с выносными и наклоном)
    rep['name'] = {'size_px': round(size, 1), 'wght': wght, 'slnt': -12, 'bbox': list(nb),
                   'fits': nb[2] <= vw - M, 'cap_top_frac': round(nb[1] / vh, 3), 'desc_bottom_frac': round(nb[3] / vh, 3)}
    m = np.asarray(mask) > 160
    c = cr(lum(np.array(INK, float)), lum(photo[m]))
    yy, xx = np.nonzero(m); cc = cr(lum(np.array(INK, float)), lum(photo[yy, xx])); k = np.argsort(cc)[:3]
    rep['name']['worst_at'] = [[int(xx[i]), int(yy[i]), round(float(cc[i]), 2), photo[yy[i], xx[i]].astype(int).tolist()] for i in k]
    rep['name']['contrast_ink_glyph_pixels'] = {'worst': round(float(c.min()), 2), 'p1': round(float(np.percentile(c, 1)), 2),
                                                'mean_bg': round(float(cr(lum(np.array(INK, float)), lum(photo[m]).mean())), 2)}

    ov = Image.new('RGBA', (vw, vh), (0, 0, 0, 0)); od = ImageDraw.Draw(ov)
    txt = []  # (xy, text, font, fill, anchor)

    # --- шапка (две плашки, a_header)
    ht, hh = 16, 44
    ui = font(15, 500)
    brand = {'ru': 'Александр Терсков', 'en': 'Aleksandr Terskov'}[lang]
    bw = ui.getlength(brand) + 32
    od.rectangle((M, ht, M + bw, ht + hh), fill=PAPER + (round(A_HEAD * 255),))
    txt.append(((M + 16, ht + 28), brand, ui, INK, 'ls'))
    nav = 'RU  EN   Меню' if mobile else 'Проекты    Навыки    Опыт    Контакты      RU  EN'
    nw = ui.getlength(nav) + 32
    od.rectangle((vw - M - nw, ht, vw - M, ht + hh), fill=PAPER + (round(A_HEAD * 255),))
    txt.append(((vw - M - nw + 16, ht + 28), nav, ui, INK, 'ls'))
    header_bottom = ht + hh

    # --- плашка героя: от выносных имени вниз
    pad = 20 if mobile else (22 if compact else 28)
    p_top = nb[3] + (16 if (mobile or compact) else 24)
    p_left = M if mobile else x0
    p_w = vw - 2 * M if mobile else (col * 7 + 6 * G if vw >= 1024 else vw - 2 * M)
    leadf = font(19 if (mobile or compact) else clamp(19, 17.1 + 0.008 * vw, 24), 400)
    rolef = font(19 if (mobile or compact) else clamp(19, 17.1 + 0.008 * vw, 24), 520)
    lh_lead = leadf.size * 1.36
    def wrap(s, f, w):
        out, cur = [], ''
        for wd in s.split(' '):
            t = (cur + ' ' + wd).strip()
            if f.getlength(t) <= w: cur = t
            else: out.append(cur); cur = wd
        return out + [cur]
    inner = p_w - 2 * pad
    measure = min(inner, leadf.getlength('x') * 0 + leadf.size * 30)  # ≈ 60ch
    role = wrap({'ru': 'Embedded-разработчик и проектировщик печатных плат', 'en': 'Embedded developer and PCB designer'}[lang], rolef, measure)
    lead = wrap({'ru': 'Дроны и микроконтроллеры: от схемы и трассировки печатной платы до прошивки. Делаю устройства своими руками, «от 0 до 100».',
                 'en': 'Drones and microcontrollers, from the schematic and PCB layout to the firmware. I build devices with my own hands, start to finish.'}[lang], leadf, measure)
    y = p_top + pad
    for s in role: y += lh_lead; txt.append(((p_left + pad, y - lh_lead * 0.28), s, rolef, INK, 'ls'))
    y += 8
    for s in lead: y += lh_lead; txt.append(((p_left + pad, y - lh_lead * 0.28), s, leadf, INK, 'ls'))
    y += 14 if compact else 20
    btn = font(15, 500); bh = 44 if compact else 46
    bx = p_left + pad; btns = []
    for label in ({'ru': ('Открыть проекты', 'Скачать резюме, PDF'), 'en': ('Open projects', 'Download résumé, PDF')}[lang]):
        w = btn.getlength(label) + 44
        if bx + w > p_left + p_w - pad and bx > p_left + pad:
            bx = p_left + pad; y += bh + 12
        btns.append((bx, y, bx + w, y + bh))
        txt.append(((bx + 22, y + 29), label, btn, INK, 'ls')); bx += w + 12
    p_bottom = y + bh + pad
    od.rectangle((p_left, p_top, p_left + p_w, p_bottom), fill=PAPER + (round(A_PLATE * 255),))
    for bb in btns: od.rectangle(bb, outline=INK + (255,), width=1)
    rep['hero_plate'] = {'top': round(p_top), 'bottom': round(p_bottom), 'fits_first_screen': p_bottom <= vh - (16 if mobile else 32),
                         'gap_name_to_plate_px': round(p_top - nb[3])}

    # --- зона дрона и чипы характеристик
    z_top = header_bottom + (16 if mobile else 24)
    z_bot = nb[1] - (16 if mobile else 24)
    if mobile:
        zx0, zx1 = M, vw - M
        d = (vw * 0.10, z_top, vw * 0.90, z_top + (z_bot - z_top) * 0.62)
    else:
        zx0, zx1 = 0.42 * vw, vw - M
        dw = 0.30 * vw; dh = min(0.26 * vh, z_bot - z_top)
        cx = 0.74 * vw; d = (cx - dw / 2, z_top + (z_bot - z_top - dh) / 2, cx + dw / 2, z_top + (z_bot - z_top + dh) / 2)
    rep['drone_zone_frac'] = {'x': [round(zx0 / vw, 3), round(zx1 / vw, 3)], 'y': [round(z_top / vh, 3), round(z_bot / vh, 3)]}
    rep['drone_bbox_frac'] = [round(d[0] / vw, 3), round(d[1] / vh, 3), round(d[2] / vw, 3), round(d[3] / vh, 3)]
    # пунктир зоны и рамка дрона
    for (a, b, cc, w) in (((zx0, z_top), (zx1, z_bot), (255, 255, 255, 200), 1), ((d[0], d[1]), (d[2], d[3]), INK + (220,), 2)):
        xa, ya = a; xb, yb = b
        for xx in np.arange(xa, xb, 12):
            od.line((xx, ya, min(xx + 6, xb), ya), fill=cc, width=w); od.line((xx, yb, min(xx + 6, xb), yb), fill=cc, width=w)
        for yy in np.arange(ya, yb, 12):
            od.line((xa, yy, xa, min(yy + 6, yb)), fill=cc, width=w); od.line((xb, yy, xb, min(yy + 6, yb)), fill=cc, width=w)
    sm = font(13, 440); val = font(15, 520)
    txt.append((((d[0] + d[2]) / 2, (d[1] + d[3]) / 2), 'дрон самолётного типа, ≈3× (модели пока нет)', sm, INK, 'mm'))
    chips = [('Размах крыла', '[УТОЧНИТЬ]'), ('Схема', '[УТОЧНИТЬ]'), ('Время полёта', '[УТОЧНИТЬ]'), ('Взлётная масса', '[УТОЧНИТЬ]')]
    if mobile: chips = chips[:2]
    cw = max(val.getlength(v) for _, v in chips) + 28; ch = 52; gap = 8
    if mobile:
        cy = d[3] + 12
        cx0 = (vw - (2 * cw + gap)) / 2
        pos = [(cx0 + i * (cw + gap), cy) for i in range(len(chips))]
    else:
        total = len(chips) * ch + (len(chips) - 1) * gap
        cy0 = (d[1] + d[3]) / 2 - total / 2
        pos = [(d[0] - 24 - cw, cy0 + i * (ch + gap)) for i in range(len(chips))]
    for (lab, v), (x, y0) in zip(chips, pos):
        od.rectangle((x, y0, x + cw, y0 + ch), fill=PAPER + (round(A_PLATE * 255),))
        txt.append(((x + 14, y0 + 21), lab, sm, INK, 'ls')); txt.append(((x + 14, y0 + 41), v, val, INK, 'ls'))
    rep['chips'] = [[round(x), round(y0), round(x + cw), round(y0 + ch)] for x, y0 in pos]
    rep['chips_clear_of_name'] = all(y0 + ch <= nb[1] - 8 or x >= nb[2] for x, y0 in pos)

    img = Image.alpha_composite(canvas.convert('RGBA'), ov)
    dr = ImageDraw.Draw(img)
    # имя: рисуем маской цветом ink
    img.paste(Image.new('RGBA', (vw, vh), INK + (255,)), (0, 0), mask)
    for xy, s, f, fill, anc in txt: dr.text(xy, s, font=f, fill=fill, anchor=anc)
    out = f'{OUT}/hero-{vw}x{vh}-{kind}-{lang}.png'
    img.convert('RGB').save(out)
    rep['file'] = out
    return rep

reps = []
for vw, vh, kind in ((1440, 900, 'landscape'), (390, 844, 'portrait'), (1920, 1080, 'landscape'), (768, 1024, 'portrait'),
                     (390, 844, 'landscape'), (1366, 768, 'landscape'), (1280, 800, 'landscape'),
                     (768, 1024, 'landscape'), (2560, 1440, 'landscape'), (2560, 1080, 'landscape')):
    for lang in ('ru', 'en'):
        reps.append(mock(vw, vh, kind, lang))
print(json.dumps(reps, ensure_ascii=False, indent=1))
