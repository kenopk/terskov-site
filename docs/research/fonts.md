# Шрифты — три пары (проверено 2026-12-18)

Метод: для каждого шрифта прочитан `METADATA.pb` из официального репозитория Google Fonts (`https://raw.githubusercontent.com/google/fonts/main/ofl/<имя>/METADATA.pb`, curl). Из него взяты подмножества (`subsets`), лицензия (`license`), дизайнеры, стили и оси. Сайт fonts.google.com из окружения недоступен (прокси 403), поэтому источник — репозиторий.

Требования: кириллица, OFL, без Inter / Roboto / Roboto Condensed.

## Проверка «сомнительных» из ТЗ

| Шрифт | Подмножества | Кириллица | Источник |
|---|---|---|---|
| Fraunces | latin, latin-ext, vietnamese | **НЕТ** | https://github.com/google/fonts/tree/main/ofl/fraunces |
| Bebas Neue | latin, latin-ext | **НЕТ** | https://github.com/google/fonts/tree/main/ofl/bebasneue |

Оба исключены: русские заголовки уйдут в системный фолбэк.

## Проверенные шрифты

| Шрифт | Роль | Кириллица | Лицензия | Стили / оси | Дизайнер | Источник |
|---|---|---|---|---|---|---|
| Sofia Sans Extra Condensed | узкий гротеск | cyrillic, cyrillic-ext | OFL | normal + italic, ось wght 1–1000 | Lettersoup, Botio Nikoltchev, Ani Petrova | https://github.com/google/fonts/tree/main/ofl/sofiasansextracondensed |
| Oswald | узкий гротеск | cyrillic, cyrillic-ext | OFL | normal, ось wght 200–700 (курсива нет) | Vernon Adams, Kalapi Gajjar, Cyreal | https://github.com/google/fonts/tree/main/ofl/oswald |
| Fira Sans Extra Condensed | узкий гротеск | cyrillic, cyrillic-ext | OFL | normal + italic, 100–900 статикой | Carrois Apostrophe | https://github.com/google/fonts/tree/main/ofl/firasansextracondensed |
| Cormorant Garamond | антиква | cyrillic, cyrillic-ext | OFL | normal + italic, wght 300–700 | Christian Thalmann | https://github.com/google/fonts/tree/main/ofl/cormorantgaramond |
| Literata | антиква | cyrillic, cyrillic-ext | OFL | normal + italic, opsz 7–72, wght 200–900 | TypeTogether | https://github.com/google/fonts/tree/main/ofl/literata |
| Spectral | антиква | cyrillic, cyrillic-ext | OFL | normal + italic, 200–800 статикой | Production Type | https://github.com/google/fonts/tree/main/ofl/spectral |
| Playfair Display | антиква (запасная) | cyrillic (без -ext) | OFL | normal + italic, wght 400–900 | Claus Eggers Sørensen | https://github.com/google/fonts/tree/main/ofl/playfairdisplay |
| JetBrains Mono | моно | cyrillic, cyrillic-ext | OFL | normal + italic, wght 100–800 | JetBrains, Philipp Nurullin, Konstantin Bulenkov | https://github.com/google/fonts/tree/main/ofl/jetbrainsmono |
| IBM Plex Mono | моно | cyrillic, cyrillic-ext | OFL | normal + italic, 100–700 | Mike Abbink, Bold Monday | https://github.com/google/fonts/tree/main/ofl/ibmplexmono |
| PT Mono | моно | cyrillic, cyrillic-ext | OFL | normal 400 | ParaType | https://github.com/google/fonts/tree/main/ofl/ptmono |

## Пары

### Пара A (рекомендую) — Sofia Sans Extra Condensed + Cormorant Garamond Italic + JetBrains Mono

- **Заголовки:** Sofia Sans Extra Condensed, капс, 700–900. Из трёх гротесков у него самый широкий диапазон веса (ось 1–1000) и есть курсив. Качество узких «Ж», «Ш», «Щ» нужно оценить на макете: образцы я не смотрел.
- **Акцентная фраза:** Cormorant Garamond Italic, крупно, 40 px и больше. Даёт контраст «инженер + почерк», как у Build in Amsterdam.
- **Метки, ТТХ, код:** JetBrains Mono 400–500.
- **Плюсы:** переменная ось 1–1000 позволяет анимировать вес при скролле (GSAP + `font-variation-settings`).
- **Минусы:** Cormorant тонкий. В размере меньше 20 px и на светлом фоне (небо Bliss) контраст и читаемость падают. Использовать только как дисплейный, на подложке.

### Пара B — Oswald + Literata Italic + IBM Plex Mono

- **Заголовки:** Oswald 500–700, самый узнаваемый и «плакатный» из трёх.
- **Акцент и при желании основной текст:** Literata Italic. Ось opsz 7–72 позволяет использовать её и в абзацах (opsz малый), и в крупной цитате (opsz 72).
- **Метки:** IBM Plex Mono.
- **Минусы:** у Oswald нет курсива. Oswald очень распространён и может снова дать ощущение «шаблонности».

### Пара C — Fira Sans Extra Condensed + Spectral Italic + PT Mono

- **Заголовки:** Fira Sans Extra Condensed 800–900. Строгий технический характер, есть курсив.
- **Акцент:** Spectral Italic (экранная антиква, хорошо держит мелкий кегль).
- **Метки:** PT Mono (ParaType, кириллица — родная).
- **Минусы:** Fira статична, 9 начертаний, вес не анимируется плавно. PT Mono — одно начертание.

## Подключение

- Самохостинг woff2 из официальных репозиториев (`google/fonts`, `JetBrains/JetBrainsMono`, `IBM/plex`), без Google Fonts CDN: и приватность, и работа на GitHub Pages.
- Подмножества: `cyrillic` + `latin`, `font-display: swap`. Предзагружать только шрифт заголовков.
- Положить `OFL.txt` каждого семейства рядом с файлами шрифтов.
