"""Стык листов после КТ2 (без «проплешин»): 1440×900, момент прокрутки на границе
«Проекты» (лист справа) → «Навыки» (лист слева). Листы полупрозрачные, стыкуются без зазора.
  python3 -I sections_mock.py <assets/images> <Commissioner VF .ttf> <out.png> [a_plate]"""
import sys
from PIL import Image, ImageDraw, ImageFont
IMG, VF, OUT = sys.argv[1:4]; A = float(sys.argv[4]) if len(sys.argv) > 4 else 0.72
INK = (0x15, 0x20, 0x3A); PAPER = (0xEE, 0xF1, 0xF3); ACC = (0xCC, 0x1F, 0x5A); RULE = (0x15, 0x20, 0x3A, 40)
def font(size, w, sl=0):
    f = ImageFont.truetype(VF, size); ax = f.get_variation_axes(); v = {'Weight': w, 'Slant': sl}
    f.set_variation_by_axes([v.get(a['name'].decode(), a['default']) for a in ax]); return f
vw, vh = 1440, 900
fh = 1.14 * vh; fw = fh / 0.56253; left = (vw - fw) / 2; top = -0.04 * vh - 0.09 * vh  # холм поднят на 9vh
ph = Image.open(f'{IMG}/field-1920.jpg').convert('RGB').resize((round(fw), round(fh)))
can = Image.new('RGB', (vw, vh), PAPER); can.paste(ph, (round(left), round(top)))
M = 64.8; G = 25.9; col = (vw - 2 * M - 11 * G) / 12
axl = M + 4 * col + 3.5 * G; axr = M + 8 * col + 7.5 * G
seam = 470
ov = Image.new('RGBA', (vw, vh), (0, 0, 0, 0)); od = ImageDraw.Draw(ov)
od.rectangle((axl, 0, vw, seam), fill=PAPER + (round(A * 255),))       # лист «Проекты» справа
od.rectangle((0, seam, axr, vh), fill=PAPER + (round(A * 255),))       # лист «Навыки» слева
for (x0, y0, x1, y1) in ((M, 110, axl - 40, seam - 40), (axr + 40, seam + 40, vw - M, vh - 60)):
    for x in range(int(x0), int(x1), 12):
        od.line((x, y0, x + 6, y0), fill=(255, 255, 255, 210)); od.line((x, y1, x + 6, y1), fill=(255, 255, 255, 210))
    for y in range(int(y0), int(y1), 12):
        od.line((x0, y, x0, y + 6), fill=(255, 255, 255, 210)); od.line((x1, y, x1, y + 6), fill=(255, 255, 255, 210))
img = Image.alpha_composite(can.convert('RGBA'), ov); d = ImageDraw.Draw(img)
h3 = font(30, 360); sm = font(15, 460); h2 = font(80, 220, -12); body = font(20, 400)
px = axl + 36
rows = ['Прошивка модуля BSync на К1921ВГ015', 'Драйверы и примеры для ESP32', 'Электронный симулятор схем на Qt']
for i, s in enumerate(rows):
    y = 60 + i * 96
    d.line((px, y, vw - M, y), fill=(0x15, 0x20, 0x3A), width=1)
    d.text((px, y + 56), s, font=h3, fill=INK, anchor='ls')
    d.rectangle((vw - M - 150, y + 45, vw - M - 143, y + 52), fill=ACC)
    d.text((vw - M - 134, y + 54), 'в разработке', font=sm, fill=INK, anchor='ls')
d.text((px, 60 + 3 * 96 + 50), 'Все проекты  11', font=sm, fill=INK, anchor='ls')
d.text((M, seam + 130), 'Навыки', font=h2, fill=INK, anchor='ls')
for i, (k, v) in enumerate([('Языки', 'C, C++, ассемблер'), ('Платформы', 'ESP32, STM32, ATmega')]):
    y = seam + 200 + i * 64
    d.line((M, y, axr - 36, y), fill=(0x15, 0x20, 0x3A), width=1)
    d.text((M, y + 40), k, font=sm, fill=INK, anchor='ls'); d.text((M + 3 * col + 3 * G, y + 40), v, font=body, fill=INK, anchor='ls')
d.text(((M + axl - 40) / 2, (110 + seam - 40) / 2), 'окно: дрон (проекты)', font=sm, fill=(255, 255, 255), anchor='mm')
d.text(((axr + 40 + vw - M) / 2, (seam + 40 + vh - 60) / 2), 'окно: дрон (навыки)', font=sm, fill=(255, 255, 255), anchor='mm')
d.line((0, seam, vw, seam), fill=ACC, width=1)
d.text((vw - M, seam - 8), 'стык: низ листа «Проекты» = верх листа «Навыки», зазор 0', font=sm, fill=ACC, anchor='rs')
img.convert('RGB').save(OUT); print(OUT)
