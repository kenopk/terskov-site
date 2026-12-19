# Архитектура сайта (каркас, вариант Б)

Статический сайт: всё содержимое собирается в HTML на этапе сборки, JavaScript только улучшает страницу (сцена, переключатель языка, анимации). Сервера нет, хостинг — GitHub Pages.

## Схема

```
content/*.json, content/projects/<slug>/project.json
        │  import.meta.glob (Vite)
        ▼
src/content/load.ts ── схема Zod (src/content/schema.ts) ── ошибка → сборка падает
        │
        ▼
src/prerender/render.ts ── pages/{home,projects,credits,root,not-found}.ts, seo.ts
        │  renderSite() → [{path, body}]
        ▼
scripts/build.mjs ── 1) vite build (src/main.ts + CSS → dist/_app/, манифест)
                     2) ssrLoadModule(render.ts) → dist/ru/…, dist/en/…, index.html, 404.html,
                        sitemap.xml, robots.txt
                     3) assets/… из контента → dist/media/<имя>-<хэш>.<ext>

Браузер: dist/<lang>/index.html (весь текст уже в HTML)
        └─ /_app/main-*.js → переключатель языка; если можно — import() сцены src/scene/index.ts
```

Выход `dist/`:

| Путь | Что |
|---|---|
| `index.html` | выбор языка: редирект по сохранённому выбору / языку браузера; без JS — две ссылки |
| `ru/`, `en/` | главная |
| `ru/projects/`, `en/projects/` | все проекты |
| `ru/credits/`, `en/credits/` | авторы и лицензии |
| `404.html` | двуязычная, абсолютные ссылки (GitHub Pages отдаёт её на любой несуществующий адрес) |
| `sitemap.xml`, `robots.txt` | с альтернативами hreflang |
| `_app/` | JS и CSS с хэшами |
| `media/` | фон, favicon, OG-картинка с хэшами |

## Команды

| Команда | Что делает |
|---|---|
| `npm run dev` | dev-сервер Vite; страницы рендерятся тем же кодом, что и в сборке (плагин `scripts/vite-dev-prerender.mjs`), правка `content/` перезагружает страницу. Адрес: `http://localhost:5173/<base>/` |
| `npm run build` | клиентская сборка + пререндер + медиа; печатает размеры файлов |
| `npm run build:preview` | то же с относительными путями (Vite `base: './'`, ссылки `../en/index.html`); корень `dist/` — русская главная. Папку можно открыть с любого http-адреса (КТ2). По `file://` браузеры не запускают модули — страница остаётся статичной, но целой |
| `npm run preview` | раздаёт `dist/` по тому же base |
| `npm run validate` | только проверка контента (быстро) |
| `npm run typecheck` / `lint` / `format` | tsc / ESLint / Prettier |
| `npm run new-project <slug>` | новая папка проекта из `_template` |
| `npm run build:lab` | дописывает в готовый `dist/` «лабораторию» `dist/lab/` (см. ниже) |
| `npm run test:static` | статическая проверка `dist/` (QA: ссылки, SEO, заголовки, вес) и исходников (storage/history в `try`, режим движения) |
| `npm run test:scene` | тесты сцены в node (`src/scene/test/run.mjs`, `env.mjs`) |
| `npm run demo:env` | сборка демо фона сцены в `docs/scene/env-demo/build/` |
| `npm run check` | validate + typecheck + lint + build + test:static (то же в GitHub Actions перед выкладкой) |

Переменные окружения: `CUSTOM_DOMAIN` (свой домен, выигрывает у `SITE_URL`; `none`/`off` отключает домен из site.json), `SITE_URL` (базовый адрес), `STRICT_CONTENT=1` (маркеры незавершённого текста — ошибка).

## Решения (коротко, ADR)

1. **Пререндер своим скриптом, без SSG-пакетов.** Ставить можно только vite, three, gsap, lenis, zod, typescript, prettier, eslint. Поэтому HTML генерируют функции на TypeScript (`src/prerender/`), а `scripts/build.mjs` загружает их через `vite.createServer().ssrLoadModule()` — так в Node работает `import.meta.glob` и TypeScript без отдельной компиляции. Минус: при сборке поднимается dev-сервер Vite в режиме middleware (≈1 с).
2. **Шаблоны — tagged template с автоэкранированием** (`src/prerender/html.ts`). Любой текст из контента экранируется; сырой HTML возможен только через `raw()`. В коде нет текстов страниц: всё из `content/site.json`, `content/ui.json`, `content/tags.json`, `content/credits.json`, проектов и (выноски, атрибуция модели) `content/drone.config.json`.
3. **Схема — одна, Zod 4, строгая** (`z.strictObject`): опечатка в имени поля — ошибка, а не тихо пропавшее значение. Сообщения на русском: «файл → поле: что не так; сейчас: …». Обязательны оба языка в каждой паре `{ru, en}`.
4. **Год проекта на сайте не выводится** (решение владельца на КТ1, 2026-12-19: «год не показывать, только статус»). Поле `year` в схеме необязательное и допускает `null`; в `project.json` его нет. В индексе колонки года нет: строка — «название | теги | статус | стрелка», ширина колонки года отдана названию; на телефоне сверху статус, ниже название. Статус у всех проектов сейчас `in-progress`.
4а. **Формат текстов — как у копирайтера:** каждый текстовый узел — пара `{ru, en}`; ключи `_…` (заметки) схема пропускает. Теги проектов — ключи словаря `content/tags.json` (неизвестный ключ — предупреждение, выводится как есть). Подстановки `{n}`, `{year}` — `fmt()` в `src/prerender/context.ts`.
5. **Маркеры `[УТОЧНИТЬ]`, `[ЗАПОЛНИТЬ…]`, `[ЧЕРНОВИК]` — предупреждения, `STRICT_CONTENT=1` — ошибки.** Черновик можно выкладывать, релиз — нет. В workflow сейчас `STRICT_CONTENT: '0'`; перед сдачей владельцу поставить `'1'`.
6. **«Все проекты» — отдельная страница** `/<lang>/projects/`; на главной — `featured: true`, не больше `site.layout.featuredLimit`, по `order`.
7. **Строка проекта по ТЗ §9:** одна ссылка `repo` → вся строка — `<a target="_blank" rel="noopener">`; несколько → `<details>` раскрывает список (работает без JS); ни одной → строка не кликабельна, «репозиторий скоро». Ссылки `demo`/`docs` выводятся отдельным списком под строкой.
8. **Порядок секций и сторона текста — в `site.json → layout`** (`order`, `textSide`), а не в коде. Секции: `hero, ru70, projects, skills, experience, contacts` (id совпадают с `drone.config.json`). Сторона текста попадает в `data-text-side`, её читает сцена.
9. **«Авторы и лицензии» генерируются из `content/credits.json`** (только реально используемые ресурсы) **+ фото фона из `site.json → background`**. `docs/licenses.md` остаётся реестром исследователя (там и кандидаты, и отклонённые) — парсить Markdown хрупко. При утверждении модели/шрифтов запись добавляется в `credits.json`.
10. **Медиа из `assets/` копируются в `dist/media/` с хэшем.** Ссылка в контенте — путь от корня репозитория (`assets/images/…`); несуществующий файл — ошибка. Фон — три слоя (`site.json → background.layers`: `field`, `sky`, `hill`) по шаблону `…-{w}.{ext}`, ширины `background.widths` (не больше `intrinsic.width`). Замена фото = новые файлы слоёв с теми же именами (скрипты концептолога `docs/design/tools/`).
10а. **Токены → CSS-переменные на сборке:** `scripts/tokens.mjs` (Vite-плагин, модуль `virtual:tokens.css`) превращает `design-tokens.json` и `motion-tokens.json` в `:root { --color-paper … --ease-lift … }`. JS берёт таблицу движения прямо из `motion-tokens.json` (импорт по ключам).
10б. **Предпросмотр (`build:preview`)**: пререндер получает `relative: true` — все ссылки строятся `siteHref()` от глубины страницы (`../`), страницы — `…/index.html`. 404.html остаётся с путями от base.
11. **Сцена подключается через `import.meta.glob('../scene/index.ts')`** (`src/lib/scene-bridge.ts`), а не `import()`: пока файла нет, сборка не падает. Контракт — `src/scene-api.ts`, описание — [scene-api.md](scene-api.md).
12. **Языки:** отдельные статические страницы + подмена без перезагрузки сцены по встроенному словарю соседнего языка, см. [i18n.md](i18n.md).
13. **Конфиги Node-стороны — `.mjs`/`.js` с `// @ts-check`**, а не `.ts`: типы Vite для Node требуют `@types/node`, которого нет в списке разрешённых пакетов. `tsc` проверяет `src/`.

## Как добавить проект

1. `npm run new-project my-board` (или скопировать `content/projects/_template` в `content/projects/my-board`).
2. Заполнить `project.json` — поля описаны в `content/projects/_template/README.md`.
3. `npm run validate` → commit → push в `main`. GitHub Actions пересоберёт и выложит сайт.

Код править не нужно: папка находится автоматически (`import.meta.glob('/content/projects/*/project.json')`, папки с `_` исключены).

## Как сменить базовый URL

- GitHub Pages: ничего — workflow берёт `base_url` из `actions/configure-pages` и передаёт в `SITE_URL`.
- Локально: `SITE_URL=https://kenopk.github.io/<repo>/ npm run build`. По умолчанию — `https://kenopk.github.io/terskov-site/` (`scripts/site-url.mjs`, репозиторий kenopk/terskov-site).
- Свой домен: см. раздел ниже. От итогового адреса зависят `base` Vite, все ссылки, canonical, hreflang, sitemap, robots, `og:url`.

Порядок выбора адреса (`scripts/site-url.mjs`, первое заданное выигрывает): `CUSTOM_DOMAIN` → `content/site.json` → `domain` → `SITE_URL` → `https://kenopk.github.io/terskov-site/`.

## Свой домен (terskovalexanderilich.com)

Подготовлено, но **не включено**: домен ещё не куплен, `content/site.json` → `"domain": null`, сайт собирается для GitHub Pages как раньше.

Что делает сборка при заданном домене: `SITE_URL = https://<домен>/`, base `/`, canonical/hreflang/sitemap/robots/`og:url` — на домене, в `dist/CNAME` — имя домена (в `build:preview` не кладётся). Проверка: `CUSTOM_DOMAIN=terskovalexanderilich.com npm run build`.

Шаги владельца после покупки домена (по документации GitHub «Managing a custom domain for your GitHub Pages site», https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/managing-a-custom-domain-for-your-github-pages-site — копия страницы от 12.11.2026, прочитана 2026-12-18):

1. **(Рекомендуется GitHub, до шага 3) подтвердить домен в аккаунте GitHub** — GitHub советует это сделать до привязки к репозиторию, чтобы домен не перехватили. Порядок действий и вид DNS-записи для подтверждения — [УТОЧНИТЬ] по странице GitHub «Verifying your custom domain for GitHub Pages» (не читали).
2. **DNS у регистратора домена:**
   - apex `terskovalexanderilich.com` — четыре записи `A`: `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`; по желанию четыре `AAAA`: `2606:50c0:8000::153`, `2606:50c0:8001::153`, `2606:50c0:8002::153`, `2606:50c0:8003::153` (GitHub советует добавлять A вместе с AAAA);
   - `www` — запись `CNAME` на `kenopk.github.io` (без имени репозитория).
3. **В репозитории сайта:** Settings → Pages → «Custom domain» → ввести `terskovalexanderilich.com` → Save. При выкладке через GitHub Actions (наш случай) файл `CNAME` в сборке GitHub игнорирует — домен задаётся только здесь.
4. **В репозитории:** `content/site.json` → `"domain": "terskovalexanderilich.com"` (или переменная репозитория Settings → Secrets and variables → Actions → Variables → `CUSTOM_DOMAIN`) → commit → push в `main`.
5. **Enforce HTTPS:** Settings → Pages → отметить «Enforce HTTPS», когда DNS заработает; по документации GitHub опция может стать доступна в течение 24 часов.
6. Проверить: `https://terskovalexanderilich.com/` открывается, `https://kenopk.github.io/<repo>/` перенаправляет на домен, в коде страницы canonical — на домене.

## Как работает пререндер

`renderSite(opts)` (`src/prerender/render.ts`) вызывает `loadContent()`, затем для каждого языка строит три страницы, плюс корень, 404, sitemap, robots. `opts` даёт адреса собранных CSS/JS (из `dist/.vite/manifest.json`) и функцию `mediaUrl()`. В dev те же функции вызывает плагин и подставляет `/src/main.ts`. В каждую языковую страницу встраивается `<script type="application/json" id="page-data">` с языком, страницей, base и адресами альтернатив — его читает клиентский код.

## Структура `src/`

| Файл | Зона | Назначение |
|---|---|---|
| `content/schema.ts`, `errors.ts`, `load.ts` | full-stack | схема, сообщения об ошибках, загрузка контента |
| `prerender/*` | full-stack | HTML-шаблоны страниц, sitemap/robots |
| `content/media.ts` | full-stack | какие файлы assets/ нужны (слои фото, favicon, PDF) |
| `main.ts` | full-stack | клиентский вход: порядок запуска модулей |
| `lib/capabilities.ts`, `lib/scene-bridge.ts` | full-stack | «WebGL или статичный кадр», подключение сцены, связь с прокруткой |
| `i18n/switch.ts` | full-stack | RU/EN без перезагрузки |
| `motion/*` | full-stack | GSAP (+ScrollTrigger, SplitText, CustomEase), Lenis, появления, параллакс, магнит, прелоадер |
| `ui/*` | full-stack | индекс проектов, выноски, «Пауза движения» |
| `scene-api.ts` | full-stack | типы контракта со сценой |
| `styles/main.css` | full-stack | вёрстка по концепту на CSS-переменных токенов |
| `scene/` | разработчик сцены | `index.ts` экспортирует `initScene` |

## Режимы движения (system-v2.md §3)

- `html[data-motion="full|soft"]` и `html[data-motion-source="url|user|system|default"]` ставит встроенный скрипт в `<head>` до отрисовки (`src/prerender/layout.ts → HEAD_SCRIPT`), затем `src/motion/env.ts` (тот же порядок): `?motion=full|soft` (не запоминается) → выбор кнопкой «Анимации» (`localStorage['site.motion']`, старое `paused` → `soft`) → `prefers-reduced-motion: reduce` → `soft`, иначе `full`.
- JS читает `motion.mode` / `motion.reduced` (= `soft`), подписка `motion.onChange`. CSS — только атрибут `data-motion`; без JS атрибута нет, действует медиазапрос.
- Кнопка «Анимации» в шапке: `aria-pressed="true"` = полные (`src/ui/motion-toggle.ts`). Разовая подсказка `[data-motion-hint]` — только когда `soft` выбран системой; закрытие → `localStorage['site.motionHint']='seen'`. Все обращения к storage и history — в `try` (песочница iframe).
- Сцене режим передаётся всегда: `handle.setMotionPaused(motion.reduced)` при старте и при смене (`src/lib/scene-bridge.ts`).

## Фон-окружение (сцена, `src/scene/environment/`)

- Пресет — `content/drone.config.json → environment.preset` (нет блока — пресет сцены по умолчанию; `"none"` — фото, как в КТ2).
- Пререндер (`src/prerender/env.ts`) считает CSS-кадр пресета той же моделью, что шейдер (`fallback.ts`, без three), и ставит в `<html>` `data-scene-env` и `--env-bg|top|horizon|bottom|ink|plate`. Слой `.stage__env[data-scene-env-root]` показывает градиент; WebGL-фон сцены рисуется в этом же слое. Фото (`<picture>`, preload) при активном окружении не выводятся вовсе.
- Без WebGL, на телефоне, на внутренних страницах и при `scene:env-lost` остаётся градиент. `?env=<пресет>` без сцены — CSS-кадр этого пресета (отдельный чанк `fallback-*.js`).
- Маски для пресета `flow`: `data-env-text` (имя героя), `data-env-plate` (стеклянные плашки). Текст на фоне — `--env-text-color` (по умолчанию `--env-ink`, выбран по контрасту).
- API: `SceneHandle.environment`, `setEnvironment(id)`, события `scene:env-ready` / `scene:env-lost` (`src/scene-api.ts`, v4).

## Стекло: токены

Все стеклянные поверхности (`.plate`, плашки шапки, листы `.sheet__paper`, чипы, подсказка, любой `[data-glass]`) берут вид из переменных в `src/styles/main.css`:
`--glass-rgb` (цвет заливки без альфы), `--glass-alpha` / `--glass-alpha-solid` (альфа с размытием / без поддержки `backdrop-filter`), `--glass-alpha-header(-solid)`, `--glass-blur`, `--glass-saturate`, `--glass-brightness` (→ `--glass-filter`), `--glass-edge` + `--glass-edge-width` (кромка), `--glass-highlight`, `--glass-shadow`, `--glass-radius`. Размытие включается только в `@supports (backdrop-filter)`. Выбранное направление подставляет значения в `:root` или под фон: `html[data-scene-env='flow'] { --glass-rgb: 12 18 34; --glass-alpha: .1; }`.

## Лаборатория `/lab/` (живые показы)

`npm run build:lab` (после `build` или `build:preview`) кладёт в `dist/lab/`: `index.html` со ссылками, `direction-a/` и `direction-b/` (копии досок дизайнеров), `env-demo/` (свежая сборка `docs/scene/env-demo`), `motion/` (прототипы `docs/motion/prototypes-2` + список). Пути относительные, в каждом HTML `noindex, nofollow`; в sitemap и robots лаборатории нет, ссылок с сайта нет. Деплой делает это после `test:static`, поэтому проверка сайта лабораторию не видит. Проверено: `python3 -m http.server` на `dist/` + `curl` всех 41 файлов → 200.

## Деплой (GitHub Pages, kenopk/terskov-site)

`.github/workflows/deploy.yml`: push в `main` → `npm ci` (кэш npm) → validate → typecheck → lint → test:scene → build (`SITE_URL` из `configure-pages`, `STRICT_CONTENT='0'`) → test:static → build:lab → upload → deploy. Один раз: Settings → Pages → Source: GitHub Actions.

## Гибрид Б+А и витрина проектов (после живого разбора, 2026-12-19)

**Токены v0.5** (`design-tokens.json`, `docs/design/hybrid/spec.md`): `scripts/tokens.mjs` выводит и новые группы — `glass` (имена из поля `css`, альфа плашки по фазе неба: `html[data-sky='day|night|dawn']`), `rail`, `hotspot`, `line`, `lidar.bracket`, варианты `type.*-phone`. Описания словами (не CSS) пропускаются. Фазу неба ставит `src/ui/rail.ts` по активной цели (`scene.skyPhase`); `--glass-alpha` зарегистрирована через `@property` и меняется за 600 мс. Шрифты — Geologica (preload) и Geist Mono (только числа, без preload). Стили гибрида — `src/styles/hybrid.css` (после `main.css`).

**Герой** — поток (grid), а не слои от кадра фото: имя (две строки, `width: min-content`, z 6) → текст на небе → кнопки; зона дрона `[data-scene-zone]` справа-снизу (доли окна из токенов `hero.droneZone`), ниже 1024 px и при высоте ≤ 600 px — в потоке. Имя ничто не перекрывает по построению. Без сцены (`html[data-scene='static']`) и без JS в зоне — статичный кадр дрона (`drone.config.json → fallback.still`, запасной — `assets/models/preview/hero.webp`), характеристики — компактный ряд чипов под зоной; значения `[УТОЧНИТЬ]`, в EN — `[TBD]` (пререндер, `home.ts → tbd()`).

**Витрина** (`docs/ux/showcase.md`): `project.json → showcase` (схема `showcaseSchema`): `model` — ключ в `assets/models/projects/manifest.json`, `shortTitle` (рейка/меню), `tagline`, `hotspots[{id, label}]` (id = узел `hotspot_<id>`), `poster`, `temporaryModel`; чего нет — берётся из manifest (`load.ts → chapterOf`). Главная: заголовок «Проекты» + «Пропустить проекты» → 7 глав `<article data-chapter>` (250svh, кадр `[data-chapter-frame]` sticky 100svh, `[data-scene-showcase]` — зона модели для сцены) → индекс всех 11 (`#projects-index`, у глав — ссылка «Смотреть») → `/projects/` как был. `src/ui/showcase.ts` считает активную главу и прогресс, зовёт `showProject`, ставит подписи узлов по `scene:hotspots`, «Разобрать» (`aria-pressed`) → `setExploded`. Без сцены и в мягком режиме — постеры «собрано / в разборе» (`preview/*.webp`), в полном режиме без сцены взрыв постеров идёт по прокрутке (`animation-timeline: view()`, где поддерживается). Телефон: главы — горизонтальная лента со `scroll-snap`.

**Рейка-высотомер** (`src/prerender/pages/showcase.ts → rail`, `src/ui/rail.ts`): 13 якорей-засечек, `aria-current`, счётчик «01 / 13», заполнение — `animation-timeline: scroll(root)` или `--rail-p`. От 1024 px. **Меню** < 1024 px — `popover` (работает без JS), `src/ui/menu.ts` закрывает после выбора и даёт запасной путь без Popover API. **404** — тот же CSS-кадр фона и стекло.

**Движение** (system-v2.md): S1 прелоадер «Предполётная проверка» (`src/motion/preloader.ts`: 4 строки по реальным событиям, линейка 96 штрихов, счётчик, выход «линейка → горизонт → стекло вверх»), S2 имя «на скорости» (`reveal.ts → nameSpeedTl`), S6 скан заголовков (`scanHeadingTl`), S5 конденсация стекла главы (CSS), S8 одометр «70» (`src/motion/odometer.ts`). В мягком режиме — только прозрачность.

## Сцена v6, подписи узлов и PDF-резюме (2026-12-19, ночь)

**scene-api v6** (`src/scene-api.ts`, все поля необязательны): `HotspotPoint.hidden` / `reason` ('front' | 'back' | 'occluded' | 'faded'), `HotspotsFrame.inFrame`, событие `SCENE_EVENTS.modelReady` = `scene:model-ready` (`ModelReadyDetail { id, ready, inFrame }`). `src/ui/showcase.ts`: метка узла не показывается при `hidden` и в фазе поворота (`chapter-rest.ts → TURN` = 0,15–0,40, = `PHASES.turn` сцены); постер гаснет по `inFrame` (кадр якорей и `scene:model-ready`), у сцены v5 — по центру `rect`.

**Подписи узлов синхронно с 3D**: на сайт идут только подписи, у которых в `manifest.json` есть `label` (3D ставят его только подтверждённым). Иначе `validate` пишет предупреждение «подпись не подтверждена». Ждут ответа владельца (убраны из `project.json`): ecsimulator `scope`, ter-1 `usb`, bsync `adapter`, pixhawk `sensors`, все 4 у pcb-business-card.

**Шов на рассвете**: `.sheet__paper` растушёвана по вертикали `mask-image` (длина `--sheet-fade` = min(`--space-9`, `--space-section-y`), на внутренних страницах `--space-6`).

**PDF-резюме**: `site.json → resume { ru, en }` (пути `assets/…pdf`). Сборка кладёт PDF в `dist/files/<имя>.pdf` без хэша (стабильный адрес; `scripts/media.mjs`, расширения из `STABLE`). Ссылки «Резюме, PDF» (`ui.buttons.resume`): шапка (1024–1279 px — «PDF», < 768 — нет), меню, строка «Резюме — Открыть PDF» в контактах, подвал; кнопка героя — «Скачать резюме (PDF)». Пока `resume: null` — ссылок нет.

## Review-2: шапка, к/с при прокрутке, «Все проекты» (2026-12-20)
- Шапка (`src/ui/header.ts`, математика `headingNudge`/`headerHidden` в `page-math.ts`): уезжает при прокрутке вниз (ниже полэкрана), возвращается при прокрутке вверх ≥ 24 px, у верха страницы, при фокусе, открытом меню и подсказке «Анимации», у курсора в верхних 24 px. В покое (200 мс) при видимой шапке крупный заголовок (`.hero__name`, `.odo`, `.section-title`, кроме глав) под её полосой → докрутка ≤ 30 % окна (Lenis), в мягком режиме или при большем сдвиге — шапка прячется. CSS: `.site-header.is-hidden { translate }` (не transform).
- К/с (заявки сцены 01:00): `--p`/`--explode` на элемент главы больше не пишутся (CSS их не читал); на время прокрутки в главах (+150 мс, только при работающей сцене) класс `is-scrolling` на активной главе и шапке (с 2026-12-20, QA-5: не на `html` — смена класса корня пересчитывала стили всего документа) → стекло плашки главы и плашек шапки без backdrop-filter, плотной заливкой `--_ga-solid`. Регрессия к/с QA-5 и флаги замера `?nosun ?noglass ?noheaderfx ?nobgfx` — docs/scene/README.md «v9».
- `/ru|en/projects/`: сетка карточек `.pgrid/.pcard` (постер «собрано» → «в разборе» при наведении/фокусе, уголки, [ 01 / 11 ], статус, теги-чипы, репозиторий/«Смотреть» на главной/демо); первая карточка ≥ 1200 px — во две колонки. Лист-подложку заменила фиксированная шторка `.page--projects::before` — шва под шапкой нет.
- Индекс на главной: `projectIndex(…, peek = true)` → строкам `data-poster`, один кадр `.pindex__peek` (переносится в body: лист — контейнер запросов), за курсором / у фокуса, только transform и opacity (`src/ui/index-peek.ts`). Касания — без кадра.
- Подвал кратко: © имя, «Резюме, PDF», «Авторы и лицензии», «Наверх», подпись фона. Контакты — только в секции «Контакты».
- В браузере не проверено.

## Что дальше (следующий этап full-stack)

- PDF-резюме: когда дизайнер положит `assets/resume/*.pdf` — заполнить `site.json → resume`;
- `og:image` — скриншот главной (поле `site.meta.ogImage`);
- проверка в браузере (QA) и правки по замечаниям.
