"""Собирает design-tokens.json v0.5 «гибрид» (дизайнер Б, 2026-12-19).
   python3 -I docs/design/hybrid/tools/build-tokens.py
Значения contrast.* дописывает tools/contrast.py → contrast.json (см. spec.md §1.3)."""
import json, pathlib
ROOT = pathlib.Path(__file__).resolve().parents[4]
HERE = pathlib.Path(__file__).resolve().parent
atm = json.loads((HERE / 'atmosphere.json').read_text())
contrast_path = HERE.parent / 'contrast.json'
contrast = json.loads(contrast_path.read_text()) if contrast_path.exists() else {}

T = {
 "$schema-note": "Дизайн-токены сайта, v0.5 «гибрид» (Б + А), роль 3Б, 2026-12-19. Основа — арт-дирекция Б: тёмная стратосфера, тёмное стекло, Geologica; из А — лидар-скан по моделям и рейка-высотомер. Решение руководителя: docs/plan.md «Решение руководителя после живого разбора». Спецификация: docs/design/hybrid/spec.md. Контраст посчитан по пикселям CPU-кадров сцены (docs/design/hybrid/contrast.json). Имена существующих CSS-переменных сохранены (роль поменялась: paper — теперь тёмная основа, ink — светлый текст), таблица соответствия — spec.md §1.4. Группы glass, scene, rail, lidar, studio, hotspot, hud генератор scripts/tokens.mjs пока не выводит — заявка full-stack (spec.md §1.4).",
 "version": "0.5.0",
 "color": {
  "paper": {"value": "#0A1426", "role": "тёмная основа: фон страницы без WebGL, основа стекла (glass.rgb), текст на светлой кнопке. Имя переменной прежнее — роль «бумага» = поверхность"},
  "ink": {"value": "#EAF2FA", "role": "«иней»: весь основной текст (имя, заголовки, текст на стекле), главная кнопка (фон). Имя переменной прежнее — роль «чернила» = текст"},
  "accent": {"value": "#8FD3FF", "role": "«поток»: интерактив (подчёркивание ссылки при наведении, активная засечка рейки, кольцо скана лидара, точка hotspot). Текстом — только ≥ 24 px или на paper (11,9:1)"},
  "night": {"value": "#0A1426", "role": "небо ночью у зенита; совпадает с paper"},
  "dusk": {"value": "#1B2C4A", "role": "ночное небо у горизонта, вторая ступень фона без WebGL"},
  "earth": {"value": "#070F1E", "role": "ночная сторона Земли"},
  "glow": {"value": "#9FD8FF", "role": "свечение кромки атмосферы, контровой свет дрона и моделей"},
  "dawn": {"value": "#FFC9A3", "role": "рассвет: только глава «Контакты» и точка статуса «в разработке»"},
  "day-zenith": {"value": "#14305E", "role": "ориентир: небо героя у зенита (кадр CPU, 1440×900, верх слева)"},
  "nav-red": {"value": "#FF4D5E", "role": "бортовой огонь, левая консоль дрона. Не для интерфейса"},
  "nav-green": {"value": "#3DDC97", "role": "бортовой огонь, правая консоль дрона. Не для интерфейса"},
  "derived": {
   "ink-muted": {"value": "#C3D0E0", "role": "«дымка»: вторичный текст (строка проекта, подписи, даты). На стекле ≥ 4,5:1 при альфах glass.alpha"},
   "paper-muted": {"value": "#33415C", "role": "вторичный текст на светлой кнопке и на ink"},
   "rule": {"value": "rgb(234 242 250 / 0.16)", "role": "волосяные разделители на стекле и небе"},
   "focus-on-paper": {"value": "#EAF2FA", "note": "кольцо фокуса на небе и стекле: 2px ink + отступ 3px (≥ 3:1 к любому фону фаз, см. contrast)"},
   "focus-on-ink": {"value": "#0A1426", "note": "кольцо фокуса на светлой кнопке"},
   "focus-on-glass": {"value": "#EAF2FA"},
   "selection-bg": {"value": "#8FD3FF"},
   "selection-fg": {"value": "#0A1426"},
   "glass": {"value": "rgb(10 20 38 / 0.72)", "role": "запасная заливка стекла (как --glass-alpha-solid ночью/днём)"},
   "glass-header": {"value": "rgb(10 20 38 / 0.78)"},
   "status": {"value": "#FFC9A3", "role": "точка 8px рядом со словом «в разработке» (не текст)"}
  },
  "contrast": {}
 },
 "glass": {
  "note": "Тёмное стекло Б. CSS: background rgb(var(--glass-rgb) / var(--glass-alpha)); backdrop-filter var(--glass-filter). Альфа зависит от фазы неба: html[data-sky='day'|'night'|'dawn'] (ставит сцена/каркас по секции, см. spec §1.3). Без поддержки backdrop-filter — *-solid. Не больше 3 элементов с backdrop-filter одновременно над холстом (шапка, одна плашка, меню/модал); чипы, рейка, HUD — без blur.",
  "rgb": {"value": "10 20 38", "css": "--glass-rgb"},
  "alpha": {
   "plate-day": {"value": 0.72, "css": "--glass-alpha", "where": "html[data-sky=day]: плашки на небе героя и 70 %"},
   "plate-night": {"value": 0.5, "css": "--glass-alpha", "where": "html[data-sky=night]: витрины, навыки, опыт"},
   "plate-dawn": {"value": 0.7, "css": "--glass-alpha", "where": "html[data-sky=dawn]: контакты, подвал"},
   "plate-solid": {"value": 0.84, "css": "--glass-alpha-solid", "where": "нет backdrop-filter — во всех фазах"},
   "header": {"value": 0.78, "css": "--glass-alpha-header", "where": "капсула шапки (под ней солнце героя)"},
   "header-solid": {"value": 0.9, "css": "--glass-alpha-header-solid"},
   "chip": {"value": 0.8, "css": "--chip-alpha", "where": "подписи узлов и характеристик над моделью и дроном: БЕЗ blur (бюджет), безопасно над белым"},
   "rail": {"value": 0.64, "css": "--rail-alpha", "where": "капсула рейки-высотомера, без blur"},
   "menu": {"value": 0.9, "css": "--menu-alpha", "where": "мобильное меню на весь экран"}
  },
  "blur": {"value": "24px", "css": "--glass-blur", "phone": "16px"},
  "saturate": {"value": 1.4, "css": "--glass-saturate"},
  "brightness": {"value": 0.92, "css": "--glass-brightness", "note": "< 1 только притемняет фон — контраст не хуже расчёта"},
  "filter": {"value": "blur(var(--glass-blur)) saturate(var(--glass-saturate)) brightness(var(--glass-brightness))", "css": "--glass-filter"},
  "edge": {"value": "rgb(190 215 255 / 0.16)", "css": "--glass-edge"},
  "edge-width": {"value": "1px", "css": "--glass-edge-width"},
  "highlight": {"value": "inset 0 1px 0 rgb(220 235 255 / 0.12)", "css": "--glass-highlight", "note": "верхняя кромка-блик"},
  "sheen": {"value": "linear-gradient(160deg, rgb(225 238 255 / 0.08), transparent 42%)", "css": "--glass-sheen", "note": "блик ::before; «конденсат» (из А) — одна световая полоса при появлении, motion"},
  "shadow": {"value": "0 24px 60px -24px rgb(0 0 0 / 0.55)", "css": "--glass-shadow"},
  "radius": {"value": "var(--radius-plate)", "css": "--glass-radius"}
 },
 "font": {
  "family": {
   "sans": {"value": "'OpenGost Type B', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif",
            "file": "assets/fonts/opengost/OpenGostTypeB-Regular.woff2",
            "styles": {"wght": [400, 400], "synthesis": "weight style"},
            "fontFace": "@font-face { font-family: 'OpenGost Type B'; src: url(OpenGostTypeB-Regular.woff2) format('woff2'); font-weight: 400; font-style: normal; font-display: swap; size-adjust: 119%; }",
            "note": "OpenGost Type B 0.3 (© 2011–2012 Nikita Volchenkov, © 2012 Valek Filippov), SIL OFL 1.1, Reserved Font Name «OpenGost Type B». ТЗ v3: основной шрифт сайта — GOST Type B. Одно начертание (Regular, прямое): данные шрифта не менять и не сабсетить (RFN) — TTF автора упакован в WOFF2 как есть (fonttools, без преобразования glyf), 25 КБ, лицензия рядом (LICENSE.txt). Полужирный (заголовки) и курсив (акценты) — синтез браузера (font-synthesis: weight style): вес ≥ 600 → полужирный, < 600 → Regular. Высота прописных 0,588 em (у Geologica 0,7) → в @font-face size-adjust: 119 % (прописные и строчные — как у прежнего шрифта, кегли и межстрочные токенов не меняются; ширина строки ≈ 0,87 прежней). Трекинг 0: у ГОСТ-шрифта свои поля, отрицательная разрядка слепляет буквы. Чего нет в шрифте (стрелки ←→↑↓↗, ₽) — из следующего шрифта стека"},
   "mono": {"value": "'Geist Mono', ui-monospace, 'Cascadia Mono', monospace",
            "file": "assets/fonts/geist-mono/GeistMono-VF.woff2",
            "axes": {"wght": [300, 600]},
            "fontFace": "@font-face { font-family: 'Geist Mono'; src: url(GeistMono-VF.woff2) format('woff2'); font-weight: 300 600; font-display: swap; }",
            "note": "Geist Mono (Vercel; google/fonts ofl/geistmono, OFL 1.1, subsets cyrillic, latin). Только ЧИСЛА (OpenGost — всё остальное): счётчик глав, высота на рейке, одометр — не подписи и не капс. Подмножество ASCII + кириллица + стрелки, ось wght 300–600, 22 КБ. Грузить лениво (не preload)"}
  },
  "pdf-ttf": {
   "sans": ["assets/fonts/geologica/ttf/Geologica-ExtraLight.ttf", "assets/fonts/geologica/ttf/Geologica-ExtraLight-Slant8.ttf", "assets/fonts/geologica/ttf/Geologica-Light.ttf", "assets/fonts/geologica/ttf/Geologica-Regular.ttf", "assets/fonts/geologica/ttf/Geologica-Medium.ttf", "assets/fonts/geologica/ttf/Geologica-SemiBold.ttf"],
   "mono": ["assets/fonts/geist-mono/ttf/GeistMono-Regular.ttf"],
   "note": "статичные инстансы (reportlab не читает вариативные); полный набор знаков; регистрация проверена reportlab 5.0.1"
  },
  "display": "swap",
  "preload": ["assets/fonts/opengost/OpenGostTypeB-Regular.woff2"],
  "axes-live": {"note": "не используются: у OpenGost Type B нет осей (было для Geologica: slnt/SHRP/wght в движении)"}
  }
 },
 "type": {
  "note": "Молодёжная крупная шкала: модуль ≈ 1,333 от 18 px, крупные кегли — clamp() по ширине и svh (имя всегда в первом экране). Иерархия кеглем и весом, не серостью. Капса и разрядки нет; моно — только цифры. Шрифт — OpenGost Type B (ТЗ v3): полужирный синтезом для заголовков (вес 600), остальное Regular (400); трекинг 0.",
  "name": {"size": "min(clamp(3.75rem, 1rem + 8.4vw, 11rem), 17svh)", "size-phone": "clamp(3.25rem, 15.4vw, 4.25rem)", "weight": 600, "weight-phone": 600, "style": "normal", "lineHeight": 0.9, "lineHeight-phone": 0.96, "tracking": "0", "family": "sans", "use": "имя, всегда две строки («Александр / Терсков»). 1440 → ≈137 px, 1920 → ≈177 px, 390 → 60 px"},
  "display-number": {"size": "clamp(9rem, 4rem + 16vw, 20rem)", "weight": 400, "lineHeight": 0.86, "tracking": "0", "family": "sans", "numeric": "tabular-nums lining-nums", "use": "«70 %» — одометр (текст, не график)"},
  "h2": {"size": "clamp(2.75rem, 1.6rem + 4.4vw, 6rem)", "weight": 600, "style": "normal", "lineHeight": 0.98, "tracking": "0", "family": "sans", "use": "заголовок главы (Навыки, Опыт, Контакты); наклон — только живой ось slnt в движении"},
  "project-title": {"size": "clamp(2rem, 1rem + 2.2vw, 3.5rem)", "weight": 600, "lineHeight": 1.0, "tracking": "0", "family": "sans", "use": "название проекта в главе-витрине (h3 по документу)"},
  "h3": {"size": "clamp(1.5rem, 1.25rem + 1vw, 2.25rem)", "weight": 600, "style": "normal", "lineHeight": 1.12, "tracking": "0", "family": "sans", "use": "подзаголовок, название в индексе"},
  "role": {"size": "clamp(1.25rem, 1.1rem + 0.6vw, 1.625rem)", "weight": 400, "lineHeight": 1.3, "tracking": "0", "family": "sans", "use": "роль под именем"},
  "lead": {"size": "clamp(1.125rem, 1.02rem + 0.45vw, 1.375rem)", "weight": 400, "lineHeight": 1.45, "tracking": "0", "family": "sans", "measure": "44ch", "use": "строка проекта (tagline ≤ 80 знаков), направление в герое"},
  "contact": {"size": "clamp(1.75rem, 1rem + 2.5vw, 3.5rem)", "weight": 400, "lineHeight": 1.1, "tracking": "0", "family": "sans", "use": "e-mail и Telegram на рассвете"},
  "body": {"size": "clamp(1.0625rem, 1rem + 0.2vw, 1.1875rem)", "weight": 400, "lineHeight": 1.55, "tracking": "0", "family": "sans", "measure": "62ch"},
  "small": {"size": "0.9375rem", "weight": 400, "lineHeight": 1.45, "tracking": "0", "family": "sans", "measure": "56ch"},
  "ui": {"size": "0.9375rem", "weight": 400, "lineHeight": 1.2, "tracking": "0", "family": "sans", "use": "навигация, кнопки"},
  "hotspot": {"size": "0.875rem", "weight": 400, "lineHeight": 1.2, "tracking": "0", "family": "sans", "use": "подпись узла 2–4 слова, строчными (без капса и моно)"},
  "data": {"size": "0.9375rem", "weight": 400, "lineHeight": 1.4, "tracking": "0", "family": "sans", "numeric": "tabular-nums", "use": "даты, статус словом"},
  "data-strong": {"size": "1rem", "weight": 600, "lineHeight": 1.3, "tracking": "0", "family": "sans"},
  "counter": {"size": "0.8125rem", "weight": 400, "lineHeight": 1, "tracking": "0", "family": "mono", "use": "«02 / 07» у главы-витрины, «24,0 км» на рейке; моно только тут"}
 },
 "optical": {
  "note": "оптические поправки (были посчитаны для Geologica; у OpenGost Type B поле знака ≈ 0,06 em — значения подходят, проверить в браузере)",
  "name-start-А": "-0.035em", "h2-start-П-Н-Р": "-0.06em", "h2-start-round-О-С": "-0.03em", "hang-quote-«": "-0.42em", "arrow-↗-optical-raise": "-0.06em"
 },
 "space": {"note": "База 4 px.", "0": "0", "1": "4px", "2": "8px", "3": "12px", "4": "16px", "5": "24px", "6": "32px", "7": "48px", "8": "64px", "9": "96px", "10": "128px", "11": "192px", "12": "256px",
  "fluid": {"row-y": "clamp(18px, 1.1rem + 0.8vw, 32px)", "block-gap": "clamp(28px, 1.4rem + 2.2vw, 64px)", "section-y": "clamp(72px, 2rem + 8vw, 192px)", "plate-pad": "clamp(20px, 0.9rem + 1.6vw, 40px)", "chapter-h": "250svh", "chapter-h-phone": "100svh"}},
 "grid": {"columns": {"base": 4, "md": 8, "lg": 12}, "margin": "clamp(20px, 5vw, 96px)", "gutter": "clamp(16px, 1.8vw, 32px)", "maxWidth": "1760px", "axis": "Текст — всегда в левой части (колонки 1–5 lg), сцена (дрон, модель) — справа и в центре. Чередования сторон больше нет: оно и давало «пустые колонки»."},
 "radius": {"none": "0", "plate": "28px", "plate-phone": "22px", "chip": "12px", "control": "999px", "focus": "12px", "mark": "999px", "note": "иерархия: плашка 28 → чип 12 → кнопка/капсула 999. Плашка, прижатая к краю окна, — радиус 0 у края"},
 "line": {"hairline": "1px solid rgb(234 242 250 / 0.16)", "rule": "1px solid rgb(234 242 250 / 0.32)", "hover-underline": "1.5px solid #8FD3FF", "focus": "2px solid #EAF2FA, offset 3px", "note": "линий-выносок нет; к узлу модели — уголки-рамка лидара (lidar.bracket)"},
 "z": {"sky": 0, "scene": 1, "hill": 0, "hotspots": 2, "chips": 2, "callouts": 2, "content": 3, "hud": 4, "rail": 5, "name": 6, "header": 10, "menu": 20, "cursor": 30, "preloader": 40, "skip-link": 50, "note": "имя (6) выше сцены, чипов и плашек: перекрыть его может только шапка (не пересекается по раскладке), меню и прелоадер"},
 "breakpoint": {"sm": "480px", "md": "768px", "lg": "1024px", "xl": "1440px", "xxl": "1920px", "phone-max": "599px", "short-h": "700px", "note": "сетка — медиазапросы ширины; внутри плашек и глав — container queries (container-type: inline-size), раскладка героя дополнительно по высоте (short-h, svh)"},
 "size": {"header-plate-h": "48px", "touch-target-min": "44px", "index-row-min-h": "clamp(64px, 3rem + 2vw, 88px)", "status-mark": "8px", "chip-pad": "8px 12px", "chip-gap": "8px", "chip-to-drone": "24px", "chip-to-name": "32px", "hero-plate-gap": "24px", "hero-plate-gap-compact": "16px", "callout-dot": "6px", "hotspot-ring": "14px", "hotspot-dot": "6px", "button-h": "52px", "menu-button": "48px"},
 "hero": {
  "note": "доли окна [x0, y0, x1, y1]; прямоугольники в px — docs/design/hybrid/layout.json. Имя и дрон не пересекаются; плашек в герое нет — текст прямо на небе (сцена гасит звёзды и лучи под data-env-text).",
  "name": {"1440x900": [0.05, 0.133, 0.569, 0.427], "1920x1080": [0.05, 0.137, 0.563, 0.443], "390x844": [0.051, 0.1, 0.949, 0.242]},
  "droneZone": {"1440x900": [0.4, 0.444, 0.95, 0.867], "1920x1080": [0.417, 0.456, 0.967, 0.874], "390x844": [0.041, 0.351, 0.959, 0.564],
                 "rule": "дрон (включая законцовки крыльев и диски винтов) целиком внутри зоны; размах ≥ 55 % ширины окна на десктопе и ≥ 90 % на телефоне; зона не заходит в name + chip-to-name и под шапку"},
  "horizonY": {"landscape": 0.9, "portrait": 0.94}
 },
 "layout": {
  "note": "Секции = главы одной сцены. Текст всегда слева (или снизу на телефоне), сцена справа/в центре — колонок «только небо» нет.",
  "sectionGap": "0", "seam": "главы стыкуются встык; переходы делает сцена (варп/протяжка), а не пустое небо",
  "project": {"stage": "центр-право, модель ≤ 60 % высоты окна", "plate": "низ-лево, ≤ 41 % ширины", "chips": "≤ 4, вокруг модели, не в плашке + 24 px"},
  "phone": "глава-витрина 100svh: модель в верхних 55 %, плашка снизу во всю ширину; главы проектов — горизонтальная лента со scroll-snap"
 },
 "scene": {"atmosphere": atm,
           "note": "пресет stratosphere, одна атмосфера на страницу: день (hero, ru70) → ночь (projects, skills, experience) → рассвет (contacts). Значения подобраны по CPU-модели сцены (docs/design/hybrid/tools/hybrid-sky.mjs). portrait — поправки для высоких окон. Сцена переносит в drone.config.json → environment.sections (заявка 3D/сцене).",
           "skyPhase": {"hero": "day", "ru70": "day", "projects": "night", "index": "night", "skills": "night", "experience": "night", "contacts": "dawn"},
           "textMask": {"stars": 0, "rays": 0.25, "sun": "диск солнца не ближе 48 px к прямоугольникам data-env-text", "note": "под прямоугольниками data-env-text звёзды гасятся полностью, лучи ×0,25 (контраст имени посчитан без звёзд, см. contrast.json textOnSky p99.8)"},
           "perf": {"bgResolution": [0.6, 0.45, 0.35], "bgFpsMax": 30, "freezeBgUnderShowcase": True, "dprMax": 1.5, "maxBackdropFilters": 3}},
 "rail": {
  "note": "рейка-высотомер (из А) = навигация глав. Справа, вертикально по центру; на телефоне скрыта (есть меню и счётчик).",
  "width": "24px", "height": "min(46svh, 420px)", "right": "max(24px, calc(var(--grid-margin) * 0.4))",
  "tick": {"major": "16px", "minor": "8px", "thickness": "1.5px", "gap": "auto (justify-content: space-between)"},
  "ticks": "13 засечек: hero, 70 %, 7 проектов (minor), индекс, навыки, опыт, контакты",
  "color": {"inactive": "rgb(234 242 250 / 0.45)", "active": "#8FD3FF", "fill": "#EAF2FA"},
  "label": {"type": "ui", "showOn": "активная — всегда, остальные — :hover/:focus-visible", "side": "слева от рейки, на чипе glass.alpha.chip"},
  "altitude": {"type": "counter", "source": "scene.atmosphere altitudeKm текущей точки", "format": "24,0 км / 24.0 km", "position": "под рейкой"},
  "motion": "активная засечка растёт 8 → 16 px и окрашивается accent за dur-tap; указатель-«поплавок» скользит по прокрутке (scrub)"
 },
 "lidar": {
  "note": "волна лидара (из А) как «зрение дрона»: при входе главы-витрины по модели снизу вверх проходит плоскость скана; затем уголки-рамки вокруг узлов hotspot.",
  "color": "#8FD3FF", "colorCore": "#EAF2FA",
  "plane": {"axis": "мировая Y модели", "width": 0.018, "widthUnit": "доля высоты bbox модели", "falloff": 0.12, "intensity": 1.6, "emissiveAdd": True},
  "points": {"grid": 0.012, "gridUnit": "доля диагонали bbox", "size": "1.5px", "life": 0.9, "lifeUnit": "с после прохода плоскости"},
  "sweep": {"duration": 1.4, "ease": "cubic-bezier(.3,0,.1,1)", "trigger": "глава-витрина входит в фазу 0,15 (поворот)", "repeat": "нет; в фазе взрыва 0,40 — второй проход 0,9 с по разлетевшимся деталям"},
  "bracket": {"size": "14px", "stroke": "1.5px", "color": "rgb(234 242 250 / 0.85)", "pad": "10px", "note": "уголки вокруг проекции узла на экран, без линий-выносок"},
  "reduced": "без прохода: модель сразу в финальном свете, уголки статичны",
  "perf": "один uniform uScan (0…1) в onBeforeCompile материалов модели; без постобработки"
 },
 "studio": {
  "note": "студийная подача моделей проектов на ночной сцене (spec §10). Свет в GLB нет — его ставит сцена. Направления — в системе камеры витрины (x вправо, y вверх, z к зрителю).",
  "toneMapping": "Neutral", "exposure": 1.0,
  "key": {"color": "#F4F7FF", "intensity": 2.6, "dir": [-0.55, 0.75, 0.55], "type": "DirectionalLight", "shadow": False},
  "rim": {"color": "#9FD8FF", "intensity": 3.2, "dir": [0.6, 0.35, -0.75], "type": "DirectionalLight"},
  "rim2": {"color": "#8FD3FF", "intensity": 1.6, "dir": [-0.7, 0.2, -0.65], "type": "DirectionalLight", "note": "второй контровой слева-сзади — обводит обе кромки платы"},
  "fill": {"color": "#6F8FC0", "intensity": 0.35, "type": "HemisphereLight", "ground": "#05070D"},
  "env": {"type": "PMREM из RoomEnvironment-подобной «тёмной студии»: два софтбокса-полосы", "intensity": 0.55, "softbox": [{"color": "#FFFFFF", "intensity": 6, "pos": [-2, 2.5, 1.5], "size": [3, 0.6]}, {"color": "#9FD8FF", "intensity": 3, "pos": [2.5, 1.2, -2], "size": [0.4, 3]}], "background": "не показывать (фон — небо)"},
  "floor": {"contactShadow": {"opacity": 0.55, "blur": 2.4, "far": 0.6, "resolution": 512, "color": "#000000", "note": "тень-«пол» под моделью; рендерится один раз на позу (не каждый кадр)"},
            "reflection": {"opacity": 0.12, "fade": 0.35, "note": "слабое отражение ниже пола (зеркальная копия, градиент прозрачности), только тир A"},
            "plinth": {"type": "кольцо-подсветка", "radius": 0.62, "radiusUnit": "доля диагонали bbox", "color": "#8FD3FF", "opacity": 0.22, "width": "1.5px"}},
  "bloom": {"use": "только emissive (светодиоды, led_*, nav_*) и кольцо скана", "threshold": 0.9, "strength": 0.6, "radius": 0.4, "tier": "A"},
  "materials": {"pcb_mask_*": "roughness 0.45, clearcoat 0.6", "pad_enig": "metalness 1, roughness 0.28, color #D8B46A", "solder_tin": "metalness 1, roughness 0.22", "silk_white": "roughness 0.7", "ic_epoxy": "roughness 0.5, color #15181F", "led_*": "emissiveIntensity 3"},
  "camera": {"fov": 30, "pose": "pose_passport из GLB или manifest.camera", "fit": "bbox модели вписан в layout.project.stage с запасом 8 %"},
  "drone": {"key": {"color": "#F2F6FF", "intensity": 2.4}, "rim": {"color": "#9FD8FF", "intensity": 2.6}, "note": "в flow/ночью дрон был тёмным силуэтом: rim ≥ 2,2 и key ≥ 2,0 всегда, ночью key = лунный #C9D8FF 1,6"}
 },
 "hotspot": {
  "dot": {"size": "6px", "color": "#EAF2FA"},
  "ring": {"size": "14px", "stroke": "1.5px", "color": "#8FD3FF", "pulse": "scale 1 → 1.8, opacity .8 → 0, 1.8 s, 2 раза при появлении (не бесконечно)"},
  "label": {"type": "hotspot", "bg": "glass.alpha.chip без blur", "radius": "radius.chip", "pad": "size.chip-pad", "offset": "18px от точки, сторона — наружу от центра модели"},
  "max": 4,
  "hit": "44px (невидимая зона нажатия)"
 },
 "hud": {
  "note": "HUD — только правдивые числа: номер главы и высота сцены. Без часов, координат и «телеметрии».",
  "counter": {"format": "02 / 07", "type": "counter", "color": "ink-muted"},
  "altitude": {"type": "counter", "color": "ink-muted"},
  "position": {"desktop": "низ окна, слева — счётчик главы, справа — высота; отступ grid-margin", "phone": "счётчик над плашкой главы"}
 }
}
T["color"]["contrast"] = contrast.get("summary", {"note": "заполняет tools/contrast.py"})
(ROOT / 'design-tokens.json').write_text(json.dumps(T, ensure_ascii=False, indent=2) + "\n")
print('written v', T['version'])
