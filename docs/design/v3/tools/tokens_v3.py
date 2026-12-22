"""Слой токенов v0.6 «чертёж» (ТЗ v3, UI/UX — Виктор, 2026-12-22).

Вызывается из docs/design/hybrid/tools/build-tokens.py перед записью design-tokens.json:
группы v0.5 (color, glass, scene, madeInRussia …) остаются как есть — по ним живёт
текущий сайт, пока вёрстка не перейдёт на v3. Новые группы: theme, scale, fontV3,
typeV3, spaceV3, drawing, motionV3. Спецификация: docs/design/v3/spec.md.

Контраст считается здесь же (WCAG 2.x, относительная яркость sRGB).
"""


def _lum(hex_):
    h = hex_.lstrip('#')
    rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]


def contrast(a, b):
    la, lb = sorted([_lum(a), _lum(b)], reverse=True)
    return round((la + 0.05) / (lb + 0.05), 2)


LIGHT = {
    'paper': ('#EDF0EE', 'ватман: шапка, таблицы, штамп, окно документа. Холодный серо-зелёный, не кремовый'),
    'paper-2': ('#E1E6E3', 'шапка таблицы (строка граф), активная строка, нажатая кнопка'),
    'ink': ('#1E252B', 'тушь-графит: основной текст, основная линия s (рамка, контур таблиц, стрелки)'),
    'ink-muted': ('#4A555E', 'пояснения курсивом, подписи граф штампа, даты'),
    'line-thin': ('#7A858D', 'тонкая линия s/2: внутренние линии таблиц, выносные и размерные линии. Только линии, не текст'),
    'grid': ('#D3D9D6', 'координатная сетка над небом (поверх фона, под дроном), альфа drawing.grid.alpha'),
    'signal': ('#B0281F', 'красный карандаш нормоконтроля: [УТОЧНИТЬ], активная засечка высотомера, кольцо фокуса, наведение на ссылку. Единственный цвет-акцент'),
    'on-signal': ('#FFFFFF', 'текст на заливке signal (нажатая засечка)'),
    'scrim': ('rgb(30 37 43 / 0.72)', 'подложка окна документа (<dialog>::backdrop). Без размытия'),
}
DARK = {
    'paper': ('#0E2338', 'синька: та же роль, что ватман днём — копия чертежа на синей бумаге'),
    'paper-2': ('#16314C', 'шапка таблицы, активная строка'),
    'ink': ('#DCE6EE', 'белая линия синьки: основной текст и основная линия s'),
    'ink-muted': ('#9DB2C2', 'пояснения курсивом, подписи граф'),
    'line-thin': ('#6F8BA3', 'тонкая линия s/2'),
    'grid': ('#1C3A55', 'сетка над ночным небом'),
    'signal': ('#FF9775', 'красный карандаш на синьке (тёплый, чтобы читался на синем)'),
    'on-signal': ('#0E2338', 'текст на заливке signal'),
    'scrim': ('rgb(5 14 24 / 0.78)', 'подложка окна документа'),
}
# Самое светлое / тёмное небо сцены под текстом, по которому меряем контраст имени в блоке 1.
SKY = {'light': '#D3DCE2', 'dark': '#0B1A2C'}
# Дневной CSS-кадр неба подмешивается к холодному ватману (QA-10, арт-директор п. 5).
SKY_TINT = {'tint': '#DCE5E9', 'tintMix': 0.55}


def _theme(pal, sky):
    out = {k: {'value': v, 'role': r} for k, (v, r) in pal.items()}
    paper = pal['paper'][0]
    out['contrast'] = {
        'ink/paper': contrast(pal['ink'][0], paper),
        'ink/paper-2': contrast(pal['ink'][0], pal['paper-2'][0]),
        'ink-muted/paper': contrast(pal['ink-muted'][0], paper),
        'ink-muted/paper-2': contrast(pal['ink-muted'][0], pal['paper-2'][0]),
        'signal/paper': contrast(pal['signal'][0], paper),
        'line-thin/paper': contrast(pal['line-thin'][0], paper),
        'ink/sky (имя над небом)': contrast(pal['ink'][0], sky),
        'note': 'текст ≥ 4,5:1, линии и элементы управления ≥ 3:1. line-thin — только линии (≥ 3:1 к paper). signal текстом — только на paper',
    }
    return out


V3 = {
    'theme': {
        'note': 'Две темы листа. Одно правило с небом сцены: html[data-theme] выставляет HEAD-скрипт до первой отрисовки, его же читает SceneHandle.setTheme() (дневные / ночные пресеты неба). Высота камеры («взлёт») работает в обеих темах.',
        'rule': {
            'light': '07:00–18:59 по часам устройства посетителя',
            'dark': '19:00–06:59',
            'override': '?theme=light|dark (не запоминается) и кнопка «День / Ночь» в шапке (localStorage site.theme)',
            'noJs': '@media (prefers-color-scheme: dark) → dark, иначе light',
            'recheck': 'раз в минуту и на visibilitychange; смена — 600 мс только у шапки, подвала и сетки, остальное мгновенно',
            'sky': {'light': 'дневные пресеты, зенит не темнее sky.light', 'dark': 'ночные пресеты, под именем не светлее sky.dark'},
        },
        'sky': {'light': SKY['light'], 'dark': SKY['dark'], **SKY_TINT, 'note': 'light/dark — предельная яркость неба под именем блока 1 (имя без подложки). tint — дневной CSS-кадр неба подмешивается к холодному ватману на долю tintMix до предела (меньше сиреневого, QA-10 АД п. 5)'},
        'light': _theme(LIGHT, SKY['light']),
        'dark': _theme(DARK, SKY['dark']),
        'css': 'scripts/tokens.mjs (заявка инженерам): html[data-theme=light|dark] { --paper, --paper-2, --ink, --ink-muted, --line-thin, --grid, --signal, --on-signal, --scrim }',
    },
    'scale': {
        'ui': 0.7,
        'note': 'Масштаб интерфейса ~70 % уже применён к typeV3, spaceV3 и drawing (значения ниже — итоговые). Не zoom и не transform. html { font-size: 100% } остаётся — настройка шрифта браузера уважается',
        'floors': {
            'text': '14px — ни один текст мельче (включая графы штампа и подписи миниатюр)',
            'touch': '44px — цель нажатия на касании (pointer: coarse)',
            'pointer': '24px — цель нажатия мышью (pointer: fine)',
        },
        'reference': 'было (v0.5) → стало: имя 137 → 72 px (1440), h2 96 → 32, текст 18 → 15, шапка 64 → 44',
    },
    'fontV3': {
        'draft': {
            'family': "'Jura', 'OpenGost Type B', 'Arial Narrow', sans-serif",
            'role': 'чертёжный слой: графы штампа, номера листов и позиций, размерные числа, высотомер, «Вид А»',
            'files': ['assets/fonts/jura/jura-cyrillic-400-normal.woff2', 'assets/fonts/jura/jura-latin-400-normal.woff2'],
            'weight': 400,
            'slant': 'наклонный ГОСТ = font-style: oblique 15deg (синтез наклона на моноштриховом шрифте допустим: это и есть сдвиг 75°). Полужирного синтеза нет: font-synthesis: style',
            'why': 'OpenGost Type B (OFL 1.1) нельзя получить из официального репозитория проекта: codeberg.org закрыт сетью среды. Замена — Jura (OFL 1.1, без Reserved Font Name), моноштриховой технический гротеск с кириллицей, 21 КБ. Если владелец откроет доступ к codeberg.org/nadevko/opengostfonts и LICENSE подтвердит OFL — подменить одной строкой family',
            'license': 'SIL OFL 1.1, assets/fonts/jura/OFL.txt',
        },
        'text': {
            'family': "'IBM Plex Sans Condensed', 'Arial Narrow', sans-serif",
            'role': 'текст: имя, заголовки (600), абзацы и таблицы (400), пояснения (400 italic)',
            'files': [
                'assets/fonts/ibm-plex-sans-condensed/ibm-plex-sans-cyrillic-wdth-normal.woff2',
                'assets/fonts/ibm-plex-sans-condensed/ibm-plex-sans-latin-wdth-normal.woff2',
                'assets/fonts/ibm-plex-sans-condensed/ibm-plex-sans-cyrillic-wdth-italic.woff2',
                'assets/fonts/ibm-plex-sans-condensed/ibm-plex-sans-latin-wdth-italic.woff2',
            ],
            'axes': {'wght': '100–700 (берём 400 и 600)', 'wdth': '75–100 (берём 75 = Condensed)'},
            'fontFace': "font-family: 'IBM Plex Sans Condensed'; font-weight: 100 700; font-stretch: 75% 100%; unicode-range — как у @fontsource-variable/ibm-plex-sans",
            'use': 'font-stretch: 75% у body (или font-variation-settings: \"wdth\" 75)',
            'why': 'в @fontsource/ibm-plex-sans-condensed 5.3.1 нет основной кириллицы (подмножество cyrillic-ext — 5 знаков, А–я нет). Тот же дизайн IBM Plex Sans Condensed с кириллицей есть в переменном IBM Plex Sans (@fontsource-variable/ibm-plex-sans 5.3.1, ось wdth 75–100): файлы взяты без изменений',
            'license': 'SIL OFL 1.1, assets/fonts/ibm-plex-sans-condensed/OFL.txt (© IBM Corp., Reserved Font Name не объявлен)',
            'weight': {'kb': 'cyrillic 46 + latin 65 (прямой), cyrillic 53 + latin 76 (курсив); preload — только прямые'},
        },
        'display': 'swap',
    },
    'typeV3': {
        'note': 'px — итог при 1440 / 390. Заголовки полужирные, пояснения курсивом; капса нет нигде; трекинг 0 кроме имени',
        'name': {'size': 'clamp(2.75rem, 1.9rem + 3.4vw, 4.5rem)', 'px': [72, 44], 'family': 'text', 'weight': 600, 'lineHeight': 0.95, 'tracking': '-0.01em', 'use': 'ФИО в блоке 1, три строки: Терсков / Александр / Ильич'},
        'h2': {'size': 'clamp(1.625rem, 1.4rem + 0.9vw, 2rem)', 'px': [32, 26], 'family': 'text', 'weight': 600, 'lineHeight': 1.1, 'use': 'название листа: Образование, Опыт, Пет-проекты, Контакты'},
        'h3': {'size': 'clamp(1.125rem, 1.05rem + 0.3vw, 1.25rem)', 'px': [20, 18], 'family': 'text', 'weight': 600, 'lineHeight': 1.2, 'use': 'должность, название проекта, учреждение'},
        'body': {'size': '0.9375rem', 'px': [15, 15], 'family': 'text', 'weight': 400, 'lineHeight': 1.45, 'maxWidth': '68ch'},
        'note-text': {'size': '0.875rem', 'px': [14, 14], 'family': 'text', 'weight': 400, 'style': 'italic', 'lineHeight': 1.4, 'color': 'ink-muted', 'use': 'пояснения: «сканы без номеров бланков», роль под именем, подписи к размерным линиям'},
        'cell': {'size': '0.875rem', 'px': [14, 14], 'family': 'text', 'weight': 400, 'lineHeight': 1.35, 'use': 'ячейки таблиц-спецификаций'},
        'draft-label': {'size': '0.875rem', 'px': [14, 14], 'family': 'draft', 'style': 'oblique 15deg', 'color': 'ink-muted', 'use': 'подписи граф: «Разраб.», «Лист», «Поз.», «Наименование» (ГОСТ h = 3,5)'},
        'draft-value': {'size': '1rem', 'px': [16, 16], 'family': 'draft', 'style': 'oblique 15deg', 'use': 'значения в графах штампа, размерные числа'},
        'draft-num': {'size': '1.25rem', 'px': [20, 20], 'family': 'draft', 'style': 'normal', 'numeric': 'tabular-nums', 'use': 'номера позиций на полках выносок, номер листа (ГОСТ h = 5)'},
        'draft-view': {'size': '1.75rem', 'px': [28, 22], 'family': 'draft', 'style': 'oblique 15deg', 'use': 'обозначение вида «Вид А» в главе проекта (ГОСТ h = 7)'},
    },
    'spaceV3': {
        'note': 'шаг 4 px; уже с масштабом 0,7',
        'scale': {'1': '4px', '2': '8px', '3': '12px', '4': '16px', '5': '24px', '6': '32px', '7': '48px', '8': '64px'},
        'cellPad': {'x': '12px', 'y': '8px', 'yTouch': 'min-height 44px'},
        'blockGap': {'1440': '64px', '390': '48px'},
        'grid': {
            '1440': {'columns': 12, 'gutter': '16px', 'content': 'от внутренней рамки: слева 24px, справа 24px'},
            '390': {'columns': 4, 'gutter': '12px', 'content': 'от рамки 12px'},
        },
    },
    'drawing': {
        'note': 'чертёжная графика (образ ЕСКД: ГОСТ 2.301/2.303/2.104/2.316/2.307 — по духу, не реквизиты). Никаких теней, скруглений, стекла, свечений и градиентов',
        'line': {
            's': '2px — основная: рамка листа, контур таблиц и штампа, стрелки, линия-рамка окна документа',
            's2': '1px — тонкая: внутренние линии таблиц, выносные, размерные, полки выносок, сетка',
            'dash': '8px 4px — штриховая: незавершённое («по настоящее время» на размерной цепи опыта)',
            'axis': '16px 4px 2px 4px — штрихпунктирная: ось вращения модели в главе проекта',
            'radius': '0 везде; единственный круг — точка на конце выноски (⌀ 5px, заливка ink)',
        },
        'frame': {
            '1440': {'left': '56px (поле подшивки: высотомер)', 'top': '14px', 'right': '14px', 'bottom': '14px', 'line': 's'},
            '390': {'all': '8px', 'line': 's', 'binding': 'нет: высотомер становится строкой «Высота 9 км» в шапке'},
            'position': 'fixed, pointer-events: none (кроме высотомера); поверх сцены, под контентом',
        },
        'grid': {'step': {'1440': '56px', '390': '40px'}, 'alpha': {'light': 0.55, 'dark': 0.6}, 'line': 's2', 'z': 'между холстом фона и холстом дрона: дрон перекрывает сетку', 'area': 'только внутри рамки'},
        'header': {'height': {'1440': '44px', '390': '48px'}, 'fill': 'paper', 'cells': 'разделители s, низ s', 'sticky': 'всегда на виду (не прячется при прокрутке)'},
        'stamp': {
            'proportion': '185 × 55 (основная надпись по форме 1 — образ)',
            '1440': {'width': '760px', 'rowHeight': '32px', 'left': '7 граф-строк × 2 колонки (подпись 96px + значение 224px)', 'right': '440px: обозначение, наименование, Лист/Листов'},
            '390': {'width': '100%', 'rowHeight': '48px', 'layout': 'графы столбиком'},
            'forbidden': 'нет граф «Пров.», «Т. контр.», «Н. контр.», «Утв.», нет децимального номера и названия организации-разработчика — чтобы лист не выглядел документом с юридической силой',
        },
        'leader': {'dot': '5px', 'shelf': '1px, длина по тексту + 8px', 'angle': 'выноска не горизонтальна и не вертикальна: 30–60°', 'number': 'draft-num над полкой'},
        'dimension': {'arrow': {'length': '10px', 'width': '3.4px', 'fill': 'ink'}, 'extension': 'выносные линии на 6px за размерную', 'text': 'draft-value над линией, по центру'},
        'zIndex': {'sceneBg': 0, 'grid': 1, 'sceneDrone': 2, 'frame': 3, 'content': 4, 'header': 5, 'dialog': 10},
    },
    'motionV3': {
        'principle': 'одно движение на весь сайт — «черчение»: линия прорисовывается, затем появляется текст. Без пружин, без fade-up сдвигом, без зацикленных анимаций',
        'easing': 'cubic-bezier(0.2, 0, 0, 1)',
        'frameDraw': '600ms один раз при первой загрузке (рамка + разделители шапки)',
        'tableDraw': 'контур и линии таблицы 400ms при первом входе листа в окно, текст opacity 0→1 200ms после',
        'dimensionDraw': '500ms: размерная линия растёт от центра к стрелкам',
        'leaderDraw': '300ms от точки к полке, затем номер и подпись; только после события сцены ready / intro-done',
        'altimeter': 'маркер высотомера следует прокрутке без сглаживания > 100ms',
        'dialog': 'лист 0,98→1 + opacity 160ms; смена документа — перекрёстно 120ms',
        'hover': 'строка таблицы — заливка paper-2 мгновенно; ссылка — подчёркивание signal',
        'reducedMotion': 'prefers-reduced-motion или кнопка «Движение: выкл» — всё сразу в конечном виде, маркер высотомера прыгает',
        'owner': 'кривые и тайминги дорабатывает отдел анимации (Кристина), ограничения выше — от макета',
    },
}


def apply_v3(T):
    old = T.get('$schema-note', '')
    T['$schema-note'] = (
        'Дизайн-токены сайта, v0.6 «чертёж» (ТЗ v3 владельца 2026-12-21, UI/UX — Виктор, 2026-12-22). '
        'Новые группы: theme (светлая «ватман» 07:00–18:59 / тёмная «синька»), scale (0,7 + нижние границы), '
        'fontV3 (Jura — чертёжный слой вместо OpenGost Type B, IBM Plex Sans Condensed — текст), typeV3, spaceV3, '
        'drawing (рамка, штамп, линии, выноски, размеры), motionV3. Макет: docs/design/v3/spec.md, доски: '
        'docs/design/v3/board/. Группы v0.5 ниже не тронуты — по ним живёт текущий сайт до перехода вёрстки. '
        'История v0.5: ' + old
    )
    T['version'] = '0.6.0'
    for k, v in V3.items():
        T[k] = v
    return T
