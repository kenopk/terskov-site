"""Второй образец: финалисты в раскладке героя и секции.
  python3 -I font_specimen2.py <папка со шрифтами> <фото 1920> <out.png>"""
import sys
from PIL import Image, ImageDraw, ImageFont
FD, PHOTO, OUT = sys.argv[1:4]
INK = (0x15, 0x20, 0x3A); PAPER = (0xEE, 0xF1, 0xF3)
COM = 'commissioner/Commissioner[FLAR,VOLM,slnt,wght].ttf'
ADV = 'adventpro/AdventPro-Italic[wdth,wght].ttf'
def font(path, size, axes):
    f = ImageFont.truetype(f'{FD}/{path}', size)
    ax = f.get_variation_axes()
    f.set_variation_by_axes([axes.get(a['name'].decode(), a['default']) for a in ax]); return f
SETS = [
  ('A. Commissioner: имя wght 100 slnt −12, h2 wght 220 slnt −12, текст 380 прямой',
   (COM, {'Weight': 100, 'Slant': -12}), (COM, {'Weight': 220, 'Slant': -12})),
  ('B. Advent Pro Italic (имя 160, h2 260) + Commissioner текст 380',
   (ADV, {'Width': 100, 'Weight': 160}), (ADV, {'Width': 100, 'Weight': 260})),
  ('C. Commissioner: имя wght 150 slnt −9, h2 260 slnt −9',
   (COM, {'Weight': 150, 'Slant': -9}), (COM, {'Weight': 260, 'Slant': -9})),
]
photo = Image.open(PHOTO).convert('RGB').resize((1920, 1080))
H = 600; can = Image.new('RGB', (1920, H * len(SETS)), PAPER)
body = font(COM, 24, {'Weight': 380}); small = font(COM, 15, {'Weight': 420})
for i, (lab, (np_, na), (hp, ha)) in enumerate(SETS):
    t = photo.crop((0, 260, 1920, 260 + H)).convert('RGBA')
    ov = Image.new('RGBA', t.size, (0, 0, 0, 0)); d = ImageDraw.Draw(ov)
    d.rectangle((1000, 300, 1860, 590), fill=PAPER + (int(.86 * 255),))
    t = Image.alpha_composite(t, ov).convert('RGB'); d = ImageDraw.Draw(t)
    d.text((80, 250), 'Александр Терсков', font=font(np_, 170, na), fill=INK, anchor='ls')
    d.text((1040, 380), 'Проекты', font=font(hp, 72, ha), fill=INK, anchor='ls')
    for k, s in enumerate(['Вход по отпечатку пальца', 'Полётный контроллер на основе Pixhawk']):
        d.text((1040, 440 + k * 56), s, font=font(COM, 30, {'Weight': 360}), fill=INK, anchor='ls')
        d.text((1700, 440 + k * 56), 'в разработке', font=small, fill=INK, anchor='ls')
    d.text((1040, 570), 'Размах крыла [УТОЧНИТЬ], время полёта [УТОЧНИТЬ]', font=small, fill=INK, anchor='ls')
    d.text((80, 330), 'Embedded-разработчик и проектировщик печатных плат.', font=body, fill=INK, anchor='ls')
    d.text((80, 580), lab, font=small, fill=INK, anchor='ls')
    can.paste(t, (0, i * H))
can.save(OUT); print(OUT)
