/**
 * Контракт между каркасом сайта (src/main.ts) и сценой (src/scene/index.ts).
 * Сцену пишет разработчик сцены; каркас знает о ней только этот интерфейс.
 * Подробно: docs/architecture/scene-api.md.
 *
 * v2 (этап 3): приняты расширения разработчика сцены (src/scene/types.ts):
 * выноски (onCallouts / событие scene:callouts), пауза движения, ручной
 * запуск влёта после прелоадера, событие потери контекста. Все новые члены
 * необязательны — каркас работает и со сценой v1.
 *
 * v3 (после КТ2): подписи без линий — режим 'proximity' (близость дрона и его
 * экранный прямоугольник в CalloutsFrame), зоны для вписывания дрона в герое:
 * setAvoidRects / setHeroZone и атрибуты страницы data-scene-avoid (имя,
 * плашка героя) и data-scene-zone (окно дрона). Новые члены тоже
 * необязательны: каркас работает со сценой v1 и v2.
 *
 * v4 (новое направление, фон WebGL): необязательные environment /
 * setEnvironment, события scene:env-ready / scene:env-lost (всплывают от
 * слоя фона [data-scene-env-root]); CSS-кадр пресета — html[data-scene-env]
 * и переменные --env-* (ставит пререндер, src/prerender/env.ts).
 *
 * v5 (витрина проектов, docs/ux/showcase.md §1.6): необязательные
 * context.showcase (список глав с моделями), showProject(id, progress),
 * setExploded, onHotspots / событие scene:hotspots (экранные координаты
 * якорей hotspot_<id> каждый кадр, только видимых), scene:project-ready и
 * renderPoster (кадр модели для мягкого режима). Каркас работает и без них:
 * без сцены и в мягком режиме главы показывают постеры (assets/…/preview/*.webp).
 *
 * v6 (сцена, docs/scene/README.md «v6»): в кадре якорей — все якоря в кадре с
 * hidden/reason (скрытые: opacity 0, метку не показывать) и inFrame (модель
 * долетела и не улетает); событие scene:model-ready { id, ready, inFrame } при
 * изменении — по нему страница гасит постер. Все поля необязательны: каркас
 * работает и со сценой v5 (тогда постер гаснет по центру rect).
 *
 * v7 (ТЗ v3, docs/architecture/v3-plan.md): событие scene:chapter-visual
 * { id, state } (сцена v11) принято в контракт — SCENE_EVENTS.chapterVisual,
 * ChapterVisualDetail. При работающем WebGL глава постер не показывает вообще:
 * постер — только при state 'error' этой главы, без WebGL и после scene:lost.
 * Кнопки «Собрать/разобрать» больше нет (setExploded страница не зовёт; разбор
 * по прокрутке — в сцене). В кадре выносок — introDone: чипы характеристик
 * показываются только после прилёта дрона (introDone и hover ≥ 0,95).
 *
 * v8 (вёрстка v3, тема по местному времени): необязательный setTheme('light' |
 * 'dark'). Тему выбирает страница (скрипт в <head> ставит html[data-theme] до
 * первой отрисовки, кнопка «Тема» в шапке, проверка раз в минуту); сцена при
 * старте читает html[data-theme] сама, дальше каркас зовёт setTheme при смене.
 * Небо: время суток одно на всю страницу (день / ночь), высота камеры по прокрутке
 * растёт в обеих темах. Секции главной v3: hero → education → experience →
 * projects → contacts.
 */
import type { Lang, SectionId } from './content/schema';

export type TextSide = 'left' | 'right' | 'center';

/** v8: тема страницы, html[data-theme]: светлая 07:00–18:59 по часам устройства, тёмная иначе. */
export type PageTheme = 'light' | 'dark';

export interface SceneSection {
  /** id секции (= атрибут id и data-section в HTML). */
  id: SectionId;
  /** DOM-элемент секции — для ScrollTrigger или своих замеров. */
  element: HTMLElement;
  /** С какой стороны текст; дрон уходит в противоположную. */
  textSide: TextSide;
}

/** Содержимое content/drone.config.json; схему задаёт 3D-дизайнер/разработчик сцены. */
export type DroneConfig = unknown;

/** v5: одна глава-витрина (проект на главной) — то, что сцене нужно знать о модели. */
export interface ShowcaseProject {
  /** slug проекта = id главы (атрибут data-chapter, якорь #project-<id>). */
  id: string;
  /** Адрес GLB, готовый для fetch (с base сайта). */
  model: string;
  /** Ключ в assets/models/projects/manifest.json (explode, camera, clips…). */
  manifestKey: string;
  /** id якорей без префикса: 'mcu' ↔ узел hotspot_mcu; ≤ 4, в порядке показа. */
  hotspots: string[];
  /** Постеры (webp) — что показывать, пока модель не загрузилась. */
  poster: { assembled: string; exploded: string | null };
  /** Модель временная (метка «условная модель» на странице). */
  temporary: boolean;
}

export interface SceneContext {
  lang: Lang;
  /** Ссылка на корень сайта ('/repo/' или относительная '../' в предпросмотре). */
  basePath: string;
  /** Сигнал отмены: срабатывает, если сцену нужно остановить до готовности. */
  signal: AbortSignal;
  /** v5: главы-витрины по порядку на странице; нет поля — витрины нет (внутренние страницы). */
  showcase?: ShowcaseProject[];
  /** v5: манифест моделей проектов (assets/models/projects/manifest.json) — как есть. */
  showcaseManifest?: unknown;
}

/** v5: один якорь модели в координатах окна (CSS px). */
export interface HotspotPoint {
  /** id без префикса hotspot_ (= data-hotspot в DOM). */
  id: string;
  x: number;
  y: number;
  /** 0…1: видимость подписи (раскрытие узла по фазе главы, загороженность, край кадра). */
  opacity: number;
  /** v6: метку не показывать (задняя сторона, закрыт деталью, ещё не раскрыт); opacity тогда 0. */
  hidden?: boolean;
  /** v6: почему скрыт; 'front' — виден. */
  reason?: 'front' | 'back' | 'occluded' | 'faded';
}

/** v5: кадр якорей текущей главы; сцена шлёт при изменении, не чаще кадра. */
export interface HotspotsFrame {
  /** id главы, чья модель на экране; null — модели нет (между главами, вне витрины). */
  project: string | null;
  /** Модель загружена и рисуется (иначе страница держит постер). */
  ready: boolean;
  /** 0…1 — фаза взрыва (0 — собрана). */
  explode: number;
  /** v5: только видимые якоря; v6: все якоря в кадре, скрытые — с hidden = true. */
  points: HotspotPoint[];
  /** v5: экранный прямоугольник модели (для безопасной зоны текста); null — нет. */
  rect?: DroneRect | null;
  /** v6: модель долетела до зоны главы (прилёт ≥ 90 %) и ещё не улетает (уход < 50 %). */
  inFrame?: boolean;
}

/** v6: detail события scene:model-ready (шлётся при изменении). */
export interface ModelReadyDetail {
  /** Глава, к которой относится состояние (null — вне глав). */
  id: string | null;
  /** Модель загружена (есть что рисовать). */
  ready: boolean;
  /** Модель в кадре главы — постер можно гасить. */
  inFrame: boolean;
}

/** Одна выноска в координатах окна (CSS px от левого верхнего угла). */
export interface CalloutPoint {
  /** id из drone.config.json → callouts.items[].id (= data-callout в DOM). */
  id: string;
  x: number;
  y: number;
  side: 'left' | 'right';
  /** Место подписи в раскладке «Т» из конфига ('left-top', 'right-bottom', 'bottom'…). */
  slot?: string | null;
  /** На каких экранах показывать: 'phone' | 'tablet' | 'desktop'. Пусто — везде. */
  showOn?: string[];
  label: string;
  value: string;
  source: string | null;
}

/** Прямоугольник в CSS px окна (от левого верхнего угла). */
export interface DroneRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Зона «не заходить» / зона дрона: CSS px окна при верхе героя у верха окна. */
export type AvoidRect = DroneRect;

/** Кадр выносок: сцена шлёт при каждом изменении (не чаще кадра). */
export interface CalloutsFrame {
  /** Показывать подписи (близость выше порога / влёт закончен, холст виден). */
  active: boolean;
  /**
   * 0…1 — общая прозрачность. v3 'proximity': уже учитывает близость, вес
   * секции и прозрачность холста; v2 'leaders': отцепление в начале героя.
   */
  opacity: number;
  points: CalloutPoint[];
  temporaryLabel: string | null;
  lang: Lang;
  /** v3: 'proximity' — чипы без линий рядом с rect; 'leaders' — выноски КТ2. Нет поля — v2. */
  mode?: 'proximity' | 'leaders';
  /** v3: 0…1, 1 — дрон вблизи (размер позы героя), 0 — далеко. */
  proximity?: number;
  /** v3: порог близости из drone.config.json → callouts.proximity.threshold. */
  threshold?: number;
  /** v3: экранный прямоугольник силуэта дрона (с дисками винтов); null — не активен/за кадром. */
  rect?: DroneRect | null;
  /** v3: 1 — висит, 0 — маршевый полёт. */
  hover?: number;
  /** v7: влёт закончен или пропущен (как scene:intro-done). Нет поля — считать true. */
  introDone?: boolean;
}

/**
 * v7: что видно в главе при WebGL (сцена v11): 'scan' — облако точек габарита или
 * идёт проявление, 'ready' — модель целиком, 'error' — GLB не загрузится (только
 * тогда страница показывает постер главы как запасной вариант).
 */
export type ChapterVisualState = 'scan' | 'ready' | 'error';

/** v7: detail события scene:chapter-visual (шлётся при изменении). */
export interface ChapterVisualDetail {
  /** Глава на экране; null — вне глав (state тогда 'ready'). */
  id: string | null;
  state: ChapterVisualState;
}

/** События на container (bubbles). */
export const SCENE_EVENTS = {
  /** detail: CalloutsFrame */
  callouts: 'scene:callouts',
  /** WebGL-контекст потерян / сцена не может рисовать → страница показывает статичный кадр. */
  lost: 'scene:lost',
  /** Влёт закончен или пропущен; detail: { skipped: boolean }. */
  introDone: 'scene:intro-done',
  /** v4: фон WebGL нарисовал первый кадр; detail: { preset: string }. */
  envReady: 'scene:env-ready',
  /** v4: фон WebGL потерян → остаётся CSS-кадр пресета (--env-bg). */
  envLost: 'scene:env-lost',
  /** v5: detail: HotspotsFrame */
  hotspots: 'scene:hotspots',
  /** v5: модель главы загружена и показана; detail: { id: string }. */
  projectReady: 'scene:project-ready',
  /** v6: модель главы в кадре или нет; detail: ModelReadyDetail. */
  modelReady: 'scene:model-ready',
  /** v7: что видно в главе (облако/проявление, модель, ошибка); detail: ChapterVisualDetail. */
  chapterVisual: 'scene:chapter-visual',
} as const;

export interface SceneHandle {
  /** Активная секция сменилась (по IntersectionObserver каркаса). */
  setSection(id: SectionId): void;
  /** Прогресс прокрутки всей страницы, 0…1. */
  setProgress(progress: number): void;
  /** Язык сменился без перезагрузки страницы. */
  setLanguage(lang: Lang): void;
  /** v8: тема страницы сменилась (кнопка «Тема», граница часа) — дневное или ночное небо. */
  setTheme?(theme: PageTheme): void;
  /** Вкладка скрыта/показана — сцена должна остановить/возобновить рендер. Необязательно. */
  setVisible?(visible: boolean): void;
  /**
   * Режим движения страницы: true — мягкий (soft), false — полный (full).
   * Каркас зовёт сразу после старта и при каждой смене режима; в режим уже
   * входит системная prefers-reduced-motion (если посетитель не выбрал сам),
   * поэтому сцене не нужно слушать matchMedia (system-v2.md §3 п. 8).
   */
  setMotionPaused?(paused: boolean): void;
  /** Запустить влёт; каркас ставит container.dataset.intro = 'manual' и зовёт после прелоадера. */
  playIntro?(): void;
  /** Подписка на выноски; сразу вызывается с текущим кадром. Возвращает отписку. */
  onCallouts?(cb: (frame: CalloutsFrame) => void): () => void;
  /**
   * v3: зоны, куда дрон в герое не заходит (CSS px окна при верхе героя у верха
   * окна); null — сбросить и перемерить. Дополняют элементы data-scene-avoid,
   * которые сцена меряет сама (resize, изменение body, загрузка шрифтов).
   */
  setAvoidRects?(rects: AvoidRect[] | null): void;
  /**
   * v3: окно дрона в герое; null — сбросить и перемерить. Элемент
   * data-scene-zone главнее; без него — эта зона, затем camera.zone конфига.
   */
  setHeroZone?(rect: AvoidRect | null): void;
  /** 'glb' — файл модели, 'stub' — процедурная заглушка. */
  readonly modelKind?: 'glb' | 'stub';
  /** v4: текущий пресет фона WebGL или null — фон даёт страница (CSS-кадр или фото). */
  readonly environment?: string | null;
  /** v4: сменить пресет фона на лету ('stratosphere' | 'relief' | 'blueprint' | 'flow' | 'echelon'). */
  setEnvironment?(preset: string): void;
  /**
   * v5: текущая глава-витрина и прогресс прокрутки внутри неё (0…1, фазы —
   * showcase.md §1.2: 0–0,15 прилёт, 0,15–0,4 поворот, 0,4–0,7 взрыв, 0,7–0,85
   * сборка, 0,85–1 отлёт). id = null — вне глав (модель убрать). Каркас зовёт
   * не чаще кадра, только при изменении. Загрузку/выгрузку моделей (≤ 3 в
   * памяти, следующая — с 50 % предыдущей главы) делает сцена.
   */
  showProject?(id: string | null, progress: number): void;
  /**
   * v5: ручной взрыв: true — раскрыть, false — собрать, null — снова по прокрутке.
   * v7: кнопки «Разобрать/Собрать» на странице нет — каркас не зовёт (метод оставлен
   * для лаборатории и совместимости).
   */
  setExploded?(id: string, exploded: boolean | null): void;
  /** v5: подписка на якоря; сразу вызывается с текущим кадром. Возвращает отписку. */
  onHotspots?(cb: (frame: HotspotsFrame) => void): () => void;
  /**
   * v5: кадр модели главы (студийный свет, тот же ракурс) — постер для мягкого
   * режима. Возвращает адрес картинки (blob: или data:) или null, если не смогла.
   */
  renderPoster?(id: string, state: 'assembled' | 'exploded'): Promise<string | null>;
  /** Освободить WebGL-контекст, слушатели, rAF. */
  destroy(): void;
}

export type InitScene = (
  container: HTMLElement,
  config: DroneConfig,
  sections: SceneSection[],
  context: SceneContext,
) => SceneHandle | Promise<SceneHandle>;

/** Что должен экспортировать src/scene/index.ts. */
export interface SceneModule {
  initScene: InitScene;
}
