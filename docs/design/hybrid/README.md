# Гибрид Б + А — файлы

Дизайнер Б (ведущий), 2026-12-19.

- `spec.md` — спецификация для full-stack и сцены: токены и соответствие CSS-переменных (§1), герой и зоны дрона (§2), главы-витрины (§4), рейка (§8), контакты/подвал/меню (§9), студийный свет и лидар (§10), бюджет backdrop-filter (§10.6).
- `layout.json` — прямоугольники экранов в px для 1440×900, 1920×1080, 390×844.
- `contrast.json` — расчёт контраста по пикселям CPU-кадров неба (день/ночь/рассвет) и проверка альф стекла.
- `board/*.png` — превью: `hero-*`, `project-*`, `contacts-*`, `sky-sections.png` (6 секций неба), `overview.png`. Это НЕ скриншоты браузера: небо — CPU-модель сцены, дрон и плата — кадры 3D-группы с вырезанным фоном, стекло имитировано в PIL.
- `tools/` — `hybrid-sky.mjs` (кадры неба → /tmp/hybrid-sky-out), `contrast.py`, `build-tokens.py` (собирает design-tokens.json v0.5 из этого файла и atmosphere.json), `previews.py`, `atmosphere.json`.

Шрифты: `assets/fonts/geologica/` (VF woff2 + OFL + ttf для PDF), `assets/fonts/geist-mono/` (VF woff2 + OFL + ttf).
