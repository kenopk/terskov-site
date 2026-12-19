# Контракт сцены (v3, после КТ2)

Типы: `src/scene-api.ts`. Сцену пишет разработчик сцены в `src/scene/` (каркас этот каталог не трогает).

## Что экспортирует `src/scene/index.ts`

```ts
import type { InitScene } from '../scene-api';

export const initScene: InitScene = async (container, config, sections, context) => {
  // container  — <div id="scene-root"> (position: fixed; inset: 0; z-index: -1)
  // config     — содержимое content/drone.config.json (или null, если файла нет)
  // sections   — [{ id, element, textSide: 'left' | 'right' | 'center' }] в порядке страницы
  // context    — { lang, basePath, signal: AbortSignal }
  return {
    setSection(id) {},      // активная секция сменилась
    setProgress(p) {},      // прогресс прокрутки страницы 0…1 (не чаще раза за кадр)
    setLanguage(lang) {},   // смена языка без перезагрузки (вызывается переключателем RU/EN)
    setVisible(visible) {}, // необязательно: вкладка скрыта/показана
    // v2, всё необязательно (предложено разработчиком сцены, src/scene/types.ts):
    setMotionPaused(p) {},  // режим движения страницы: true = soft, false = full (уже учитывает системный reduce)
    playIntro() {},         // влёт; каркас ставит container.dataset.intro = 'manual' и зовёт после прелоадера
    onCallouts(cb) {},      // кадры выносок → DOM-подписи (src/ui/callouts.ts); вернуть отписку
    // v3, тоже необязательно:
    setAvoidRects(rects) {},// зоны «не заходить» для дрона в герое (px окна при верхе героя у верха окна); null — перемерить
    setHeroZone(rect) {},   // окно дрона в герое; null — перемерить (data-scene-zone главнее)
    modelKind: 'stub',      // 'glb' | 'stub'
    // v4, необязательно (фон WebGL):
    environment: 'stratosphere', // текущий пресет фона или null
    setEnvironment(id) {},  // сменить пресет на лету
    destroy() {},           // снять слушатели, rAF, освободить WebGL
  };
};
```

События на `container` (bubbles): `scene:callouts` (detail — `CalloutsFrame`, если нет `onCallouts`), `scene:lost` (потерян контекст → страница возвращает статичный кадр), `scene:intro-done`. v4 — от слоя фона `[data-scene-env-root]` (страница даёт `.stage__env`): `scene:env-ready` (detail `{ preset }`), `scene:env-lost` (остаётся CSS-кадр `--env-bg`).

Режим движения: каркас зовёт `setMotionPaused(motion.reduced)` сразу после старта и при каждой смене (кнопка «Анимации», `?motion=`, системная настройка без выбора посетителя). Сцене не нужно слушать `prefers-reduced-motion` самой — иначе «полные» при системном reduce не включатся (заявка сцене на доске).

## Характеристики дрона (v3)

Текст — DOM: `<dl>` в герое, пререндер берёт `drone.config.json → callouts.items[]` (`id`, `label`, `value`) и `callouts.style.opacity` (альфа подложки чипа → `--chip-alpha`). Без JS и без WebGL — плашка glass со списком в окне дрона (телефон — в потоке под плашкой героя). Пока сцена запущена (`data-scene="webgl"`) и чипов ещё нет, плашка прозрачна (остаётся в DOM для чтения с экрана).

Сцена присылает `CalloutsFrame` (`src/scene-api.ts`): `active`, `opacity`, `points`, а в v3 — `mode`, `proximity`, `threshold`, `rect` (экранный прямоугольник дрона), `hover`. Страница (`src/ui/callouts.ts`) в режиме `proximity` рисует **чипы без линий и точек** (замечание владельца КТ2 №3, концепт К3):

- десктоп и планшет — 4 чипа столбиком слева от `rect` (правый край = `rect.x − 24px`, по центру по вертикали); телефон — 2 чипа рядом под дроном; выбор — по порядку `points` и `showOn`;
- чипы держатся ниже шапки и выше имени (− 16px); не хватает места слева — столбик справа от дрона;
- «модель временная» — строкой под чипами;
- позиция — `transform`, появление — прозрачность и сдвиг 6px за 240 мс, по очереди через 60 мс, при отлёте — в обратном порядке (`motion-tokens.json → callouts.chips`); reduced-motion и «Пауза» — без сдвига;
- общая прозрачность — `frame.opacity` (близость уже учтена сценой); подложка чипа — `rgb(paper / --chip-alpha)`, без blur. Альфу подложки не умножаем ещё раз на текст: при `0,72 × 0,72` для всего чипа ink-muted над небом опустился бы ниже 4,5:1.

Сцена v2 без `rect` — габарит берётся по точкам `points`.

## Зоны героя

Страница размечает герой атрибутами, сцена меряет их сама (resize, изменение `body`, `document.fonts.ready`):

- `data-scene-zone` — `.hero__drone-zone`, окно дрона: десктоп x 0,42–0,955, y 0,09–min(0,43; верх имени − 24px) окна; планшет y до 0,37; телефон x 0,05–0,95, y 0,09–min(0,37; верх имени − 16px);
- `data-scene-avoid` — `.hero__name-box` (коробка имени, сама не двигается: уход имени при прокрутке — у `h1` внутри) и `.hero__plate`.

`src/lib/scene-bridge.ts` после смены языка, `document.fonts.ready` и конца входа героя (событие `hero:intro-done` на `document`) зовёт `setAvoidRects(null)` и `setHeroZone(null)`, чтобы сцена перемерила зоны.

## Параллакс фото

Слои `sky` и `hill` — DOM-`<picture>` под холстом: портретный набор 3:4 (`<source media="(max-aspect-ratio: 1/1)">`) раньше основного 16:9, `sizes` — из `content/site.json → background`. Параллакс (`src/motion/parallax.ts`): небо −3vh за страницу, холм −9vh за время героя, холм не опускается относительно неба. Имя лежит над холмом: при прокрутке героя оно уходит вверх вместе с небом и гаснет к 40 % (`motion-tokens.json → text.heroNameExit`); прежний ход «холм закрывает имя» отменён. Чистая функция `src/scene/parallax.ts` разработчика сцены сейчас не используется — значения те же (motion-tokens).

## Когда каркас запускает сцену (`src/main.ts`, `src/lib/capabilities.ts`)

Модуль: `src/lib/scene-bridge.ts`. Только на главной и только если:

1. файл `src/scene/index.ts` существует;
2. есть WebGL2 (`failIfMajorPerformanceCaveat: true`);
3. устройство не «слабое»: не `saveData`, `deviceMemory ≥ 4` (если известно), `hardwareConcurrency ≥ 4`, не телефон (`pointer: coarse` и меньшая сторона экрана < 768 px).

`prefers-reduced-motion` сцену не выключает (решение руководителя после КТ2): сцена слушает настройку сама и переставляет дрон сменой прозрачности ≤ 200 мс, без влёта, висения и винтов.

Переопределение для проверки: `?scene=on` / `?scene=off`.

Состояние пишется в `<html>`:

| Атрибут | Значения |
|---|---|
| `data-scene` | `webgl` — сцена запускается; `static` — статичный кадр |
| `data-scene-reason` | `ok`, `forced`, `forced-off`, `paused`, `no-webgl`, `weak-device`, `no-scene`, `error` |
| `data-scene-ready` | `true` — `initScene` завершился. Фото-слои остаются: холст прозрачный, лежит над холмом (z 3) и под текстом (z 5) |

Если `initScene` бросает ошибку, остаётся статичный фон (`data-scene-reason="error"`), страница работает.

## Что сцена может делать сама

- Использовать GSAP ScrollTrigger по `sections[i].element` вместо `setSection`/`setProgress` — каркас вызывает их в любом случае, их можно игнорировать.
- Загружать модель: сцена берёт `assets/models/*.glb` через `import.meta.glob(…, {query: '?url'})` — файл попадает в сборку с хэшем и работает и с base `/repo/`, и с относительным `./` в предпросмотре. `context.basePath` в предпросмотре относительный (`../`) — для своих адресов использовать `new URL(path, document.baseURI)`.
- Статичный кадр с дроном для слабых устройств — отдельная картинка: заявка концептологу/3D-дизайнеру, каркас выведет её поверх фото-слоёв (поле `drone.config.json → fallback.still`, пока файла нет).

## Чего сцена не делает

- Не меняет DOM вне `container` и не пишет текст: весь текст — в HTML из `content/`.
- Не трогает прокрутку страницы (Lenis подключает каркас).

## Витрина проектов (v5)

Все члены необязательны; без них главы показывают постеры.

- `context.showcase: ShowcaseProject[]` — главы по порядку: `id` (slug = `data-chapter`), `model` (URL GLB с base), `manifestKey`, `hotspots` (id без `hotspot_`), `poster {assembled, exploded}`, `temporary`; `context.showcaseManifest` — `assets/models/projects/manifest.json` как есть.
- `showProject(id | null, progress)` — каркас (`src/ui/showcase.ts`) зовёт из прокрутки не чаще кадра и только при изменении; `null` — вне глав и в мягком режиме.
- `setExploded(id, true | false | null)` — кнопка «Разобрать / Собрать».
- `onHotspots(cb)` или событие `scene:hotspots` на `#scene-root`: `HotspotsFrame {project, ready, explode, points[{id, x, y, opacity}], rect?}` в координатах окна. `ready = true` и центр `rect` внутри кадра главы (модель прилетела) → каркас прячет её постеры (`.chapter.is-live`) и ставит подписи у точек без наложений (`src/ui/place.ts`: справа/слева от кольца, строкой выше/ниже; не на плашке, шапке, рейке; видимых ≥ 2, остальные — в списке `.chapter__parts` под заголовком). Постер возвращается, только если модель ушла назад (прогресс < 0,5 и `rect = null`). Без `rect` постер не гаснет. Длина главы 250 svh, точка покоя 0,55 (`src/ui/chapter-rest.ts` = `PHASES.rest`): snap после остановки прокрутки (|p − 0,55| < 0,17), PageDown/PageUp/Пробел — от точки покоя к точке покоя, якорь `#project-…` ведёт к точке покоя.
- `scene:project-ready {id}`; `renderPoster(id, state) → Promise<url | null>` — кадр модели для мягкого режима (каркас подменяет им превью).
- DOM для сцены: зона модели — `[data-chapter="<id>"] [data-scene-showcase]`, кадр главы — `[data-chapter-frame]` (sticky 100svh).

