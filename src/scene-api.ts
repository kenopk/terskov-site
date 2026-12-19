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
 */
import type { Lang, SectionId } from './content/schema';

export type TextSide = 'left' | 'right' | 'center';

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

export interface SceneContext {
  lang: Lang;
  /** Ссылка на корень сайта ('/repo/' или относительная '../' в предпросмотре). */
  basePath: string;
  /** Сигнал отмены: срабатывает, если сцену нужно остановить до готовности. */
  signal: AbortSignal;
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
} as const;

export interface SceneHandle {
  /** Активная секция сменилась (по IntersectionObserver каркаса). */
  setSection(id: SectionId): void;
  /** Прогресс прокрутки всей страницы, 0…1. */
  setProgress(progress: number): void;
  /** Язык сменился без перезагрузки страницы. */
  setLanguage(lang: Lang): void;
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
