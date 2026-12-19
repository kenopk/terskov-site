"""Гибрид: контраст текста по пикселям CPU-кадров stratosphere (день/ночь/рассвет).
   python3 -I docs/design/hybrid/tools/contrast.py   (после hybrid-sky.mjs)
Смешение стекла — как в браузере: в sRGB, C = a*G + (1-a)*B. Размытие не учитываем
(оно только снижает пик яркости фона), поэтому оценка консервативная.
Выход: docs/design/hybrid/contrast.json"""
import json, sys, pathlib
import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[3]
OUTDIR = pathlib.Path('/tmp/hybrid-sky-out')
tok = json.loads((ROOT / 'design-tokens.json').read_text())
lay = json.loads((HERE.parent / 'layout.json').read_text())
stats = json.loads((OUTDIR / 'stats.json').read_text())
SCALE = 0.5

def hx(s):
    s = s.lstrip('#'); return np.array([int(s[i:i+2], 16) for i in (0, 2, 4)], float)

def lum(rgb):
    c = np.asarray(rgb, float) / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    return c[..., 0] * 0.2126 + c[..., 1] * 0.7152 + c[..., 2] * 0.0722

def cr(la, lb):
    hi, lo = max(la, lb), min(la, lb); return (hi + 0.05) / (lo + 0.05)

C = tok['color']
FROST, HAZE, FLOW = hx(C['ink']['value']), hx(C['derived']['ink-muted']['value']), hx(C['accent']['value'])
G = np.array([int(v) for v in tok['glass']['rgb']['value'].split()], float)
L_FROST, L_HAZE, L_FLOW = float(lum(FROST)), float(lum(HAZE)), float(lum(FLOW))

def frame(view, sky):
    k = f'{sky}-{view}'; W, H = stats[k]['W'], stats[k]['H']
    return np.frombuffer((OUTDIR / f'{k}.rgb').read_bytes(), np.uint8).reshape(H, W, 3).astype(float)

def crop(img, r):
    x0, y0, x1, y1 = [int(round(v * SCALE)) for v in r]
    return img[max(0, y0):y1, max(0, x0):x1].reshape(-1, 3)

def worst(px, pct=None):
    L = lum(px)
    if pct is None:
        i = int(np.argmax(L)); return float(L[i]), px[i]
    v = float(np.percentile(L, pct)); i = int(np.argmin(np.abs(L - v))); return v, px[i]

def min_alpha(bg, text_l, target=4.5):
    for a in np.arange(0, 1.0001, 0.01):
        c = a * G + (1 - a) * bg
        if cr(text_l, float(lum(c))) >= target: return round(float(a), 2)
    return None

def scrim_needed(L_bg, text_l, target=4.5):
    """Во сколько раз сцена должна приглушить (умножить) линейную яркость неба под текстом."""
    need = (text_l + 0.05) / target - 0.05
    return 1.0 if L_bg <= need else round(need / L_bg, 3)

ON_SKY = {'name', 'role', 'buttons', 'hud', 'counter', 'number', 'phrase', 'title', 'links', 'lead'}
out = {'colors': {'frost(ink)': C['ink']['value'], 'haze(ink-muted)': C['derived']['ink-muted']['value'],
                  'flow(accent)': C['accent']['value'], 'glass': tok['glass']['rgb']['value']},
       'textOnSky': [], 'glassByPhase': {}, 'glassAbsolute': {}}
for view, screens in lay.items():
    if view == 'note': continue
    for scr, z in screens.items():
        img = frame(view, z['sky'])
        for key, r in z.items():
            if key not in ON_SKY: continue
            rects = r if isinstance(r[0], list) else [r]
            px = np.concatenate([crop(img, q) for q in rects])
            Lmax, pmax = worst(px)
            L998, p998 = worst(px, 99.8)
            out['textOnSky'].append({
                'view': view, 'screen': scr, 'zone': key, 'sky': z['sky'],
                'worstPixel': '#%02X%02X%02X' % tuple(int(v) for v in pmax),
                'p99.8Pixel': '#%02X%02X%02X' % tuple(int(v) for v in p998),
                'frost': round(cr(L_FROST, Lmax), 2), 'frost_p99.8': round(cr(L_FROST, L998), 2),
                'haze': round(cr(L_HAZE, Lmax), 2), 'haze_p99.8': round(cr(L_HAZE, L998), 2),
                'scrimForFrost': scrim_needed(L998, L_FROST), 'scrimForHaze': scrim_needed(L998, L_HAZE)})
PH = {'day': ['hero', 'ru70'], 'night': ['projects', 'skills', 'experience'], 'dawn': ['contacts']}
for ph, skies in PH.items():
    best = None
    for view in ('1440x900', '1920x1080', '390x844'):
        for sky in skies:
            px = frame(view, sky).reshape(-1, 3)
            L, p = worst(px, 99.9)  # без единичных звёзд и диска солнца (их сцена гасит под стеклом)
            if best is None or L > best[0]: best = (L, p, f'{sky}-{view}')
    L, p, where = best
    out['glassByPhase'][ph] = {'worstBg_p99.9': '#%02X%02X%02X' % tuple(int(v) for v in p), 'frame': where,
                               'minAlpha_frost': min_alpha(p, L_FROST), 'minAlpha_haze': min_alpha(p, L_HAZE),
                               'minAlpha_flowText': min_alpha(p, L_FLOW)}
for name, bg in {'white #FFFFFF (солнце, блик, белая шелкография модели)': hx('#FFFFFF'),
                 'drone body lit #F2F6FF': hx('#F2F6FF'), 'dawn #FFC9A3': hx('#FFC9A3'),
                 'glow #9FD8FF': hx('#9FD8FF')}.items():
    out['glassAbsolute'][name] = {'minAlpha_frost': min_alpha(bg, L_FROST), 'minAlpha_haze': min_alpha(bg, L_HAZE)}
# Проверка выбранных альф токенов над худшим фоном фазы и над белым
chk = {}
for role, spec in tok['glass']['alpha'].items():
    if not isinstance(spec, dict): continue
    a = spec['value']; row = {}
    for ph, g in out['glassByPhase'].items():
        bg = hx(g['worstBg_p99.9']); c = a * G + (1 - a) * bg; Lc = float(lum(c))
        row[ph] = {'frost': round(cr(L_FROST, Lc), 2), 'haze': round(cr(L_HAZE, Lc), 2)}
    c = a * G + (1 - a) * hx('#FFFFFF'); Lc = float(lum(c))
    row['white'] = {'frost': round(cr(L_FROST, Lc), 2), 'haze': round(cr(L_HAZE, Lc), 2)}
    chk[f'{role} a={a}'] = row
out['tokenAlphaCheck'] = chk
out['pairs'] = {'frost/paper': round(cr(L_FROST, float(lum(hx(C['paper']['value'])))), 2),
                'haze/paper': round(cr(L_HAZE, float(lum(hx(C['paper']['value'])))), 2),
                'flow/paper': round(cr(L_FLOW, float(lum(hx(C['paper']['value'])))), 2),
                'paper on frost (кнопка)': round(cr(float(lum(hx(C['paper']['value']))), L_FROST), 2),
                'dawn/paper': round(cr(float(lum(hx(C['dawn']['value']))), float(lum(hx(C['paper']['value'])))), 2)}
rows = out['textOnSky']
out['summary'] = {
 'method': 'WCAG 2.x по пикселям CPU-кадров stratosphere (день/ночь/рассвет), 1440×900, 1920×1080, 390×844; стекло смешано в sRGB без учёта blur (запас); подробно docs/design/hybrid/contrast.json',
 **{k: v for k, v in out['pairs'].items()},
 'name on sky, worst pixel incl. stars (min of 3 viewports)': min(t['frost'] for t in rows if t['zone'] == 'name'),
 'name on sky, p99.8 (stars masked) min': min(t['frost_p99.8'] for t in rows if t['zone'] == 'name'),
 'text on sky (all zones) frost p99.8 min': min(t['frost_p99.8'] for t in rows),
 'glass min alpha day/night/dawn for ink-muted 4.5': [out['glassByPhase'][p]['minAlpha_haze'] for p in ('day', 'night', 'dawn')],
 'glass min alpha over pure white for ink-muted 4.5': out['glassAbsolute']['white #FFFFFF (солнце, блик, белая шелкография модели)']['minAlpha_haze'],
 'token alphas (frost/haze over worst bg of phase)': {k: {ph: [r['frost'], r['haze']] for ph, r in v.items()} for k, v in out['tokenAlphaCheck'].items()},
}
(HERE.parent / 'contrast.json').write_text(json.dumps(out, ensure_ascii=False, indent=1))
fails = [t for t in out['textOnSky'] if t['frost_p99.8'] < 4.5]
print('text-on-sky rows', len(out['textOnSky']), 'frost fails(p99.8):', [(t['view'], t['screen'], t['zone'], t['frost_p99.8']) for t in fails])
print(json.dumps(out['glassByPhase'], ensure_ascii=False)); print(json.dumps(out['glassAbsolute'], ensure_ascii=False))
