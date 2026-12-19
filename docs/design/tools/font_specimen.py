"""Образцы шрифтов-кандидатов «воздушный и быстрый» (правки КТ2).
  python3 -I font_specimen.py <папка со шрифтами> <фото 16:9 1920> <out.png|.webp>
Каждый кандидат: имя на реальном небе (тонкий вес, наклон), абзац героя на полупрозрачной
плашке, строка латиницы. Оси задаются по именам из fvar.
"""
import sys
from PIL import Image, ImageDraw, ImageFont

FD, PHOTO, OUT = sys.argv[1:4]
INK = (0x15, 0x20, 0x3A)
PAPER = (0xEE, 0xF1, 0xF3)
CANDS = [
    ('Geologica — wght 150, slnt −8, CRSV 0', 'geologica/Geologica[CRSV,SHRP,slnt,wght].ttf',
     {'Weight': 150, 'Slant': -8, 'Cursive': 0, 'Sharpness': 0},
     'geologica/Geologica[CRSV,SHRP,slnt,wght].ttf', {'Weight': 360, 'Slant': 0, 'Cursive': 0, 'Sharpness': 0}),
    ('Commissioner — wght 140, slnt −8, FLAR 0', 'commissioner/Commissioner[FLAR,VOLM,slnt,wght].ttf',
     {'Weight': 140, 'Slant': -8, 'Flare': 0, 'Volume': 0},
     'commissioner/Commissioner[FLAR,VOLM,slnt,wght].ttf', {'Weight': 380, 'Slant': 0, 'Flare': 0, 'Volume': 0}),
    ('Advent Pro Italic — wght 200, wdth 100', 'adventpro/AdventPro-Italic[wdth,wght].ttf',
     {'Width': 100, 'Weight': 200},
     'adventpro/AdventPro[wdth,wght].ttf', {'Width': 100, 'Weight': 460}),
    ('Exo 2 Italic — wght 160', 'exo2/Exo2-Italic[wght].ttf', {'Weight': 160},
     'exo2/Exo2[wght].ttf', {'Weight': 380}),
]


def font(path, size, axes):
    f = ImageFont.truetype(f'{FD}/{path}', size)
    names = [a['name'].decode() for a in f.get_variation_axes()]
    f.set_variation_by_axes([axes.get(n, a['default']) for n, a in zip(names, f.get_variation_axes())])
    return f


W, BAND = 1920, 520
photo = Image.open(PHOTO).convert('RGB').resize((1920, 1080))
sky = photo.crop((0, 300, 1920, 300 + BAND))  # небо над гребнем
canvas = Image.new('RGB', (W, BAND * len(CANDS)), PAPER)
for i, (label, fpath, faxes, bpath, baxes) in enumerate(CANDS):
    y0 = i * BAND
    tile = sky.copy()
    ov = Image.new('RGBA', tile.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.rectangle((60, 250, 860, 500), fill=PAPER + (int(0.84 * 255),))
    tile = Image.alpha_composite(tile.convert('RGBA'), ov).convert('RGB')
    d = ImageDraw.Draw(tile)
    fn = font(fpath, 150, faxes)
    d.text((70, 200), 'Александр Терсков', font=fn, fill=INK, anchor='ls')
    fb = font(bpath, 26, baxes)
    lines = ['Embedded-разработчик и проектировщик печатных плат.',
             'Дроны и микроконтроллеры: от схемы и трассировки',
             'печатной платы до прошивки. Около 70% компонентов —',
             'российского производства. Aleksandr Terskov, ESP32-C6, STM32 F446.']
    for k, s in enumerate(lines):
        d.text((92, 300 + k * 38), s, font=fb, fill=INK, anchor='ls')
    fl = font(fpath, 64, faxes)
    d.text((960, 330), 'Aleksandr Terskov', font=fl, fill=INK, anchor='ls')
    fs = font(bpath, 22, baxes)
    d.text((960, 400), 'Размах крыла [УТОЧНИТЬ], время полёта [УТОЧНИТЬ]', font=fs, fill=INK, anchor='ls')
    d.text((960, 470), label, font=font(bpath, 20, baxes), fill=INK, anchor='ls')
    canvas.paste(tile, (0, y0))
canvas.save(OUT)
print(OUT)
