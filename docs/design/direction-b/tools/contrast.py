"""Контраст направления Б: WCAG 2.x, композит полупрозрачной плашки поверх фона.
Запуск: python3 -I contrast.py  (без зависимостей)."""
def hx(h):
    h = h.lstrip('#'); return tuple(int(h[i:i+2], 16) for i in (0, 2, 4))
def lin(c):
    c /= 255; return c/12.92 if c <= 0.04045 else ((c+0.055)/1.055)**2.4
def L(rgb):
    r, g, b = (lin(x) for x in rgb); return 0.2126*r + 0.7152*g + 0.0722*b
def over(fg, a, bg):
    return tuple(round(a*f + (1-a)*b) for f, b in zip(fg, bg))
def cr(a, b):
    la, lb = L(a), L(b); hi, lo = max(la, lb), min(la, lb); return (hi+0.05)/(lo+0.05)

INK, DUSK = hx('#0A1426'), hx('#1B2C4A')
LINE = hx('#8FD3FF')
# Пик линии потока: линия 1,5 px, альфа 0.45 над «сумерками»; под blur 20 px она размазывается,
# но берём худший случай БЕЗ размытия (пиксель прямо на линии).
LINE_PEAK = over(LINE, 0.45, DUSK)
AIRGLOW = hx('#9FD8FF')            # ядро свечения горизонта (уже 2–3 px)
DAWN = hx('#FFC9A3')               # рассвет у горизонта в контактах (ядро)
WHITE = hx('#FFFFFF')              # дрон (худший случай, по контракту под плашки не заходит)
BACKS = {'небо #0A1426': INK, 'сумерки #1B2C4A': DUSK, 'пик линии потока': LINE_PEAK,
         'свечение горизонта #9FD8FF': AIRGLOW, 'рассвет #FFC9A3': DAWN, 'белый дрон #FFFFFF': WHITE}
TEXT = {'основной #EAF2FA': hx('#EAF2FA'), 'вторичный #C3D0E0': hx('#C3D0E0'), 'акцент #8FD3FF': LINE}
PLATE = hx('#0A1426')
rows = []
for pname, alpha in (('плашка 0.64', 0.64), ('чип 0.56', 0.56), ('без плашки', 0.0)):
    for bname, bg in BACKS.items():
        comp = over(PLATE, alpha, bg) if alpha else bg
        for tname, t in TEXT.items():
            rows.append((pname, bname, tname, cr(t, comp), comp))
for p, b, t, c, comp in rows:
    flag = 'ok ' if c >= 4.5 else ('крупн' if c >= 3 else 'НЕТ')
    print(f'{p:12} | {b:28} | {t:18} | {c:5.2f} | {flag} | фон #{comp[0]:02X}{comp[1]:02X}{comp[2]:02X}')
