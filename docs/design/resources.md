# Ресурсы дизайна варианта Б — источники и лицензии

Роль 3 (концептолог), 2026-12-18; фото обновлено 2026-12-19. Скачано только то, что ниже, и только из официальных источников. Сырые загрузки лежат в `/home/user/dl-fonts-b/` (вне репозитория).

## Шрифты

### Commissioner (основной с правок КТ2, 2026-12-19)
- Автор: Kostas Bartsokas; © 2019 The Commissioner Project Authors (https://github.com/kosbarts/Commissioner — строка копирайта в файле).
- Лицензия: SIL Open Font License 1.1 — `assets/fonts/commissioner/OFL.txt` (из google/fonts: https://raw.githubusercontent.com/google/fonts/main/ofl/commissioner/OFL.txt).
- Кириллица: `subsets: cyrillic, cyrillic-ext, greek, latin, latin-ext, vietnamese` — https://github.com/google/fonts/blob/main/ofl/commissioner/METADATA.pb ; оси FLAR 0–100, VOLM 0–100, slnt −12…0, wght 100–900; `repository_url: https://github.com/googlefonts/Commissioner`. Проверка cmap: весь русский и украинский алфавит, « » — – № ₽ ↗ есть.
- Скачано: https://raw.githubusercontent.com/google/fonts/main/ofl/commissioner/Commissioner%5BFLAR,VOLM,slnt,wght%5D.ttf (728 952 байт) в отдельную папку `/home/user/dl-fonts-c/` (не в репозитории).
- В проекте (fontTools 4.69: `varLib.instancer` + `pyftsubset`, ничего не перерисовано):
  - `assets/fonts/commissioner/Commissioner-VF.woff2` — FLAR = 0 и VOLM = 0 зафиксированы, оси wght 100–900 и slnt −12…0 оставлены; подмножество U+0000–017F, кириллица U+0400–052F, U+1C80–1C88, U+2DE0–2DFF, U+A640–A69F, пунктуация U+2000–206F, стрелки U+2190–2199, ₽ № € ™ × ≈ −; фичи kern, liga, calt, ccmp, locl, case, tnum, pnum, frac; 123 488 байт;
  - `assets/fonts/commissioner/ttf/Commissioner-{Thin-Oblique,ExtraLight-Oblique,Light,Regular,Medium}.ttf` — статические экземпляры для PDF.
- Почему он, а не другие кандидаты: docs/design/concept.md «Правки после КТ2», образцы `docs/design/kt2/font-candidates.webp`, `font-finalists.webp`. Кандидаты (все OFL, кириллица по METADATA.pb): Geologica (ofl/geologica), Advent Pro (ofl/adventpro), Exo 2 (ofl/exo2). Hanken Grotesk отброшен: в METADATA.pb только cyrillic-ext.

Ниже — шрифты до КТ2. Не используются с версии токенов 0.3.0; файлы удалить после правки CSS.

### Onest
- Авторы: Dmitri Voloshin, Andrey Kudryavtsev (по `METADATA.pb`); © 2021 The Onest Project Authors. Издатель — Simpals.
- Лицензия: SIL Open Font License 1.1 — `assets/fonts/onest/OFL.txt` (текст из релиза совпадает с google/fonts).
- Кириллица: `subsets: cyrillic, cyrillic-ext, latin, latin-ext, …` — https://github.com/google/fonts/blob/main/ofl/onest/METADATA.pb ; `fc-scan` файла: ru, uk, en.
- Официальный репозиторий автора: https://github.com/simpals/onest (ссылка из `METADATA.pb`, поле `repository_url`).
- Скачано: релиз 2.001 — https://github.com/simpals/onest/releases/download/2.001/onest-2.001.zip (адрес указан в `METADATA.pb`, поле `archive_url`). Для сверки — https://raw.githubusercontent.com/google/fonts/main/ofl/onest/Onest%5Bwght%5D.ttf : SHA-256 переменного TTF из релиза и из google/fonts совпадают (`966c5c29…a9f31`).
- В проекте:
  - `assets/fonts/onest/Onest-VF.woff2` — переименованный `fonts/webfonts/Onest[wght].woff2` из релиза (скобки убраны из имени для URL), 83 980 байт, ось wght 100–900;
  - `assets/fonts/onest/ttf/Onest-{ExtraLight,Light,Regular,Medium}.ttf` — статические TTF из релиза, для PDF (reportlab).

### Martian Mono
- Автор: Roman Shamin, Evil Martians; © 2021 The Martian Mono Project Authors.
- Лицензия: SIL Open Font License 1.1 — `assets/fonts/martian-mono/OFL.txt`. В архивах релиза файла OFL нет, поэтому взят из google/fonts: https://raw.githubusercontent.com/google/fonts/main/ofl/martianmono/OFL.txt (строка копирайта указывает на https://github.com/evilmartians/mono).
- Кириллица: `subsets: cyrillic, cyrillic-ext, latin, latin-ext` — https://github.com/google/fonts/blob/main/ofl/martianmono/METADATA.pb ; `fc-scan`: ru, uk, en; README релиза перечисляет кириллический набор.
- Официальный репозиторий: https://github.com/evilmartians/mono
- Скачано: релиз v1.1.0 (2025-02-10 по Changelog) — https://github.com/evilmartians/mono/releases/download/v1.1.0/martian-mono-1.1.0-woff2.zip и https://github.com/evilmartians/mono/releases/download/v1.1.0/martian-mono-1.1.0-ttf.zip . В google/fonts лежит версия 1.000; используем 1.1.0 автора.
- В проекте: `assets/fonts/martian-mono/MartianMono-NrRg.woff2` и `MartianMono-NrMd.woff2` (Narrow 400 и 500, по ~42 КБ), `ttf/MartianMono-NrRg.ttf`, `ttf/MartianMono-NrMd.ttf` (для PDF).
- Конвертация и сабсеттинг не делались (fontTools/brotli в среде нет): файлы как у автора.

## Фото

### Bliss (`assets/images/field-source.jpg`, оригинал от владельца)
- Автор: Charles O'Rear. Правообладатель: Microsoft Corporation (права выкуплены в 2000 г. через Corbis).
- Лицензия: **не лицензировано**. Используется по решению владельца без лицензии правообладателя; риск принят владельцем. Подробно: `docs/research/photo.md`; https://en.wikipedia.org/wiki/Bliss_(image)
- Файл: оригинал 4510×3627 px, JPEG, 3,96 МБ — прислан владельцем 2026-12-19 (ответы на КТ1). Не изменяется. Прежний `field-source-1920.jpg` (1920×1080) — центральный кроп 16:9 того же кадра, больше не основной.
- Производные, сделанные мной из оригинала (без увеличения, без нейросетей; скрипты `docs/design/tools/horizon.py`, `layers.py`):
  - кадр 16:9 (кроп x 0–4510, y 545–3082): `field-{3840,2560,1920,1280,960}.{avif,webp,jpg}`, `sky-{…}.{avif,webp}`, `hill-{…}.{webp,avif}`;
  - кадр 3:4 для портрета (кроп x 227–2947, вся высота): `field-portrait-{2560,1920,1280,960}.{avif,webp,jpg}`, `sky-portrait-{…}.{avif,webp}`, `hill-portrait-{…}.{webp,avif}`;
  - `hill-*` — холм с прозрачностью выше линии горизонта; `sky-*` — небо, область ниже линии залита цветом неба (подложка под холм);
  - `horizon.json` — точки линии горизонта и параметры кадров.
- На те же условия распространяется всё, что сделано из этого кадра (в том числе копии в `concept-board/assets/images/` — снимок КТ1 из прежнего файла 1920).

**Заметка для страницы «Авторы и лицензии» (копирайтеру / full-stack, `content/credits.json`):**
- RU: «Фотография на фоне — „Bliss“, автор Charles O'Rear. Права принадлежат Microsoft. Используется по решению владельца сайта без лицензии. Оригинал 4510×3627 предоставлен владельцем сайта.»
- EN: “Background photo: “Bliss” by Charles O'Rear. Rights belong to Microsoft. Used at the site owner's decision without a license. The 4510×3627 original was provided by the site owner.”

## Собственные работы (роль 3)

- `assets/images/favicon.svg` — знак «горизонт и метка»: плашка ink, силуэт холма paper, квадратная метка accent. Создан вручную в SVG, чужих элементов нет.
- Концепт-доска `docs/design/concept-board/` — собственная разметка; внутри копии шрифтов (с OFL) и картинок из списка выше.
- Скрипты `docs/design/tools/*.py` — собственные, только Pillow и NumPy из среды.

## Проверено и не взято
- Пара A (Sofia Sans Extra Condensed + Cormorant Garamond) — по брифу у другой команды.
- Golos Text (OFL, кириллица) — минимальный вес 400, тонкого имени не получится.
- Unbounded (OFL, кириллица) — слишком широкий и узнаваемый, спорит с минимализмом.
- Geologica, Wix Madefor, Commissioner, Manrope, Raleway — кириллица и OFL есть (`METADATA.pb` в https://github.com/google/fonts/tree/main/ofl), но характер ближе к «шаблонным» интерфейсным гротескам.
