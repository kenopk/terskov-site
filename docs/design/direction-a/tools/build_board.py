"""Собирает board/index.html направления А из content/*.json (факты не набираются руками)
и заглушек дрона board/drone/*.svg (встраиваются в страницу, чтобы винты и маяк анимировались).
Запуск: python3 -I build_board.py
"""
import json, os, html, re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, '../../../..')
BOARD = os.path.join(HERE, '../board')
SITE = json.load(open(os.path.join(ROOT, 'content/site.json')))
UI = json.load(open(os.path.join(ROOT, 'content/ui.json')))
CFG = json.load(open(os.path.join(ROOT, 'content/drone.config.json')))
PROJECTS = ['flight-controller-pixhawk', 'fingerprint-login', 'card-access', 'ter-1', 'bsync-k1921vg015', 'esp32-examples', 'ecsimulator']
P = {s: json.load(open(os.path.join(ROOT, f'content/projects/{s}/project.json'))) for s in PROJECTS}

e = html.escape

def t2(obj):
    """Двуязычная строка: RU в тексте, EN в data-en (переключатель языка на доске)."""
    return f'data-ru="{e(obj["ru"])}" data-en="{e(obj["en"])}"', e(obj['ru'])

def tx(tag, obj, cls='', extra=''):
    a, ru = t2(obj)
    c = f' class="{cls}"' if cls else ''
    return f'<{tag}{c} {a}{extra}>{ru}</{tag}>'

def svg(name, key):
    s = open(os.path.join(BOARD, f'drone/{name}.svg')).read()
    s = s.replace('id="gBody"', f'id="gBody-{key}"').replace('id="gWing"', f'id="gWing-{key}"')
    s = s.replace('url(#gBody)', f'url(#gBody-{key})').replace('url(#gWing)', f'url(#gWing-{key})')
    s = s.replace('<svg ', '<svg class="drone__svg" aria-hidden="true" focusable="false" ', 1).replace(' role="img" aria-label="Силуэт дрона"', '')
    return s

ARROW = '<svg class="ico-out" viewBox="0 0 16 16" aria-hidden="true"><path d="M3 13 13 3M5.5 3H13v7.5"/></svg>'

def nav(active=None, compact=False):
    items = [('projects', UI['nav']['projects']), ('skills', UI['nav']['skills']), ('experience', UI['nav']['experience']), ('contacts', UI['nav']['contacts'])]
    name = tx('a', SITE['name']['short'], 'hdr__name', ' href="#"')
    if compact:
        return f'''<header class="hdr hdr--compact glass glass--strong">{name}
  <div class="hdr__right"><span class="lang"><a href="#" class="is-current" data-lang="ru">RU</a><a href="#" data-lang="en">EN</a></span>
  {tx('button', UI['nav']['menuOpen'], 'hdr__menu', ' type="button"')}</div></header>'''
    links = ''.join(tx('a', lab, 'hdr__link' + (' is-current' if k == active else ''), ' href="#"') for k, lab in items)
    return f'''<header class="hdr glass glass--strong">{name}
  <nav class="hdr__nav" aria-label="{e(UI['nav']['label']['ru'])}">{links}</nav>
  <span class="lang"><a href="#" class="is-current" data-lang="ru">RU</a><a href="#" data-lang="en">EN</a></span>
  <button type="button" class="hdr__motion" aria-pressed="true"><i class="beacon" aria-hidden="true"></i>Анимации</button>
</header>'''

def rail(active):
    labs = [UI['nav']['about'], UI['nav']['projects'], UI['nav']['skills'], UI['nav']['experience'], UI['nav']['contacts']]
    li = ''.join(f'<li class="rail__tick{" is-current" if i == active else ""}"><a href="#" {t2(l)[0]}><span>{e(l["ru"])}</span></a></li>' for i, l in enumerate(labs))
    return f'<ol class="rail" aria-label="Разделы страницы">{li}</ol>'

def chips(n, cls='chips'):
    key = 'desktop' if n > 2 else 'phone'
    items = [i for i in CFG['callouts']['items'] if key in i['showOn']][:n]
    out = []
    for it in items:
        out.append(f'<li class="chip glass">{tx("span", it["label"], "chip__label")}{tx("span", it["value"], "chip__value")}</li>')
    return f'<ul class="{cls}" aria-label="{e(UI["scene"]["calloutsHeading"]["ru"])}">' + ''.join(out) + '</ul>'

def name_spans(obj, br=False):
    """Имя по буквам — для сигнатурного «влёта» букв; слова сохраняются для чтения."""
    words = obj['ru'].split(' ')
    parts = []
    for w in words:
        parts.append('<span class="w">' + ''.join(f'<span class="ch">{e(c)}</span>' for c in w) + '</span>')
    sep = '<br>' if br else ' '
    return f'<span class="name__ru" aria-hidden="true">{sep.join(parts)}</span>', obj

def hero(phone=False):
    nm_html, nm = name_spans(SITE['name']['short'], br=phone)
    a, _ = t2(SITE['name']['short'])
    lead = {'ru': SITE['direction']['ru'] + ' ' + SITE['zeroToHundred']['ru'], 'en': SITE['direction']['en'] + ' ' + SITE['zeroToHundred']['en']}
    drone = f'''<div class="drone drone--hero" data-drone>
    <div class="drone__pose drone__pose--near">{svg('drone-hero', 'h' + ('p' if phone else 'd'))}</div>
    <div class="drone__pose drone__pose--cruise">{svg('drone-cruise', 'c' + ('p' if phone else 'd'))}</div>
    <i class="beacon beacon--drone" aria-hidden="true"></i>
  </div>'''
    temp = '' if phone else tx('span', UI['scene']['modelTemporary'], 'temp-note', ' style="right:750px;top:392px"')
    rest = f'''{chips(2 if phone else 4, 'chips chips--hero')}{temp}
  <h1 class="name" {a} aria-label="{e(nm['ru'])}">{nm_html}</h1>
  <div class="hero-plate glass">
    {tx('p', SITE['role'], 'hero-plate__role')}
    {tx('p', lead, 'hero-plate__lead')}
    <div class="hero-plate__actions">{tx('a', UI['nav']['projects'], 'btn btn--primary', ' href="#"')}{tx('a', UI['buttons']['downloadCv'], 'btn', ' href="#"')}</div>
  </div>'''
    return drone, rest

def projects_rows():
    rows = []
    for s in PROJECTS:
        p = P[s]
        active = s == 'card-access'
        link = ''
        if p['links']:
            link = f'<a class="prow__link" href="{e(p["links"][0]["url"])}" target="_blank" rel="noopener">{tx("span", UI["buttons"]["openRepo"])}{ARROW}<span class="vh">, {e(UI["buttons"]["opensInNewTab"]["ru"])}</span></a>'
        else:
            link = tx('span', UI['projectList']['repoSoon'], 'prow__soon')
        rows.append(f'''<li class="prow{' is-open' if active else ''}">
      <button class="prow__head" type="button" aria-expanded="{'true' if active else 'false'}">{tx('span', p['title'], 'prow__title')}<span class="prow__status"><i class="beacon" aria-hidden="true"></i>{tx('span', UI['status']['in-progress'])}</span></button>
      <div class="prow__body"><div>{tx('p', p['summary'], 'prow__summary')}{link}</div></div>
    </li>''')
    return '\n'.join(rows)

def contacts_rows():
    out = []
    for it in SITE['sections']['contacts']['items']:
        ext = ' target="_blank" rel="noopener"' if it['url'].startswith('http') else ''
        out.append(f'<li><a class="crow" href="{e(it["url"])}"{ext}>{tx("span", it["label"], "crow__label")}<span class="crow__value">{e(it["value"])}</span>{ARROW}</a></li>')
    return '\n'.join(out)

def geo(view):
    return json.load(open(os.path.join(HERE, f'geo/{view}.json')))

def place(view, cx, cy, width):
    """Положение встроенного SVG: ширина тела = width (как в previews.py), поле 6 % с каждой стороны."""
    g = geo(view); x0, y0, x1, y1 = g['box']
    w = width * 1.12; h = w * (y1 - y0) / (x1 - x0)
    return f'left:{cx - w / 2:.1f}px;top:{cy - h / 2:.1f}px;width:{w:.1f}px;height:{h:.1f}px'

def trail(view, cx, cy, width, length, bend, mirror=False):
    """Путь инверсионного следа от хвоста назад (та же формула, что contrail() в previews.py)."""
    g = geo(view); x0, y0, x1, y1 = g['box']; s = width / (x1 - x0)
    ax = {k: (cx + (v[0] - (x0 + x1) / 2) * s, cy + (v[1] - (y0 + y1) / 2) * s) for k, v in g['axis'].items()}
    (tx_, ty_), (nx_, ny_) = ax['tail'], ax['nose']
    dx, dy = tx_ - nx_, ty_ - ny_; n = (dx * dx + dy * dy) ** 0.5; dx, dy = dx / n, dy / n
    px, py = -dy, dx
    ex, ey = tx_ + dx * length + px * bend, ty_ + dy * length + py * bend
    qx, qy = tx_ + dx * length * 0.5, ty_ + dy * length * 0.5
    if mirror:  # поза отражена по горизонтали (scaleX(-1)): дрон летит вправо
        tx_, qx, ex = 2 * cx - tx_, 2 * cx - qx, 2 * cx - ex
    return f'M{tx_:.1f} {ty_:.1f} Q{qx:.1f} {qy:.1f} {ex:.1f} {ey:.1f}'

C = SITE['sections']['contacts']
COPY = {'ru': UI['footer']['copyright']['ru'].replace('{year}', '2026'), 'en': UI['footer']['copyright']['en'].replace('{year}', '2026')}

page = open(os.path.join(HERE, 'board.template.html')).read()
repl = {
    '{{NAV_HERO}}': nav(),
    '{{NAV_PROJECTS}}': nav('projects'),
    '{{NAV_CONTACTS}}': nav('contacts'),
    '{{NAV_PHONE}}': nav(compact=True),
    '{{RAIL_0}}': rail(0), '{{RAIL_1}}': rail(1), '{{RAIL_4}}': rail(4),
    '{{HERO_DRONE}}': hero()[0], '{{HERO_REST}}': hero()[1],
    '{{PHONE_DRONE}}': hero(phone=True)[0], '{{PHONE_REST}}': hero(phone=True)[1],
    '{{RU70}}': tx('p', SITE['russianComponents'], 'ru70__text'),
    '{{RU70_FULL}}': tx('p', SITE['russianComponents'], 'statement'),
    '{{PROJECTS_H}}': tx('h2', UI['projectList']['heading'], 'h2'),
    '{{PROJECT_ROWS}}': projects_rows(),
    '{{ALL_PROJECTS}}': tx('a', UI['buttons']['allProjects'], 'btn', ' href="#"'),
    '{{DRONE_CRUISE}}': svg('drone-cruise', 'pc'),
    '{{DRONE_FAR}}': svg('drone-far', 'cf'),
    '{{CONTACTS_H}}': tx('h2', C['heading'], 'h2 h2--xl'),
    '{{CONTACTS_LEAD}}': tx('p', C['lead'], 'lead'),
    '{{CONTACT_ROWS}}': contacts_rows(),
    '{{COPYRIGHT}}': tx('span', COPY),
    '{{CREDITS}}': tx('a', UI['footer']['credits'], '', ' href="#"'),
    '{{TOP}}': tx('button', UI['buttons']['backToTop'], 'btn btn--small', ' type="button" data-to-top'),
    '{{TEMP_MODEL}}': tx('span', UI['scene']['modelTemporary'], 'temp-note'),
    '{{POS_HERO}}': place('drone-hero', 1010, 262, 720),
    '{{POS_HERO_PHONE}}': place('drone-hero', 200, 196, 350),
    '{{POS_CRUISE}}': place('drone-cruise', 300, 470, 170),
    '{{POS_FAR}}': place('drone-far', 1060, 560, 70),
    '{{TRAIL_CRUISE}}': trail('drone-cruise', 300, 470, 170, 420, -60),
    '{{TRAIL_FAR}}': trail('drone-far', 1060, 560, 70, 520, 140),
    '{{TRAIL_HERO}}': trail('drone-cruise', 1180, 160, 115, 760, 90, mirror=True),
    '{{POS_HERO_CRUISE}}': place('drone-cruise', 1010, 262, 720),
    '{{NAME_RU}}': e(SITE['name']['short']['ru']), '{{NAME_EN}}': e(SITE['name']['short']['en']),
}
for k, v in repl.items():
    page = page.replace(k, v)
left = re.findall(r'\{\{[A-Z0-9_]+\}\}', page)
assert not left, left
open(os.path.join(BOARD, 'index.html'), 'w').write(page)
print('index.html', len(page), 'bytes')
