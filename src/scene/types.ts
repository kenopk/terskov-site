/**
 * Расширения контракта сцены. Full-stack принял их в src/scene-api.ts (v2)
 * как необязательные члены; здесь — те же методы обязательными (сцена их
 * реализует) и поля выносок slot / showOn сверх контракта.
 * Имена событий совпадают с scene-api.ts → SCENE_EVENTS.
 */
import type {
  CalloutPoint as ApiCalloutPoint,
  CalloutsFrame as ApiCalloutsFrame,
  HotspotsFrame,
  SceneHandle,
} from '../scene-api';

/**
 * Выноска: поля контракта (src/scene-api.ts → CalloutPoint) плюс раскладка
 * из drone.config.json. Лишние поля контракту не мешают.
 */
export interface CalloutPoint extends ApiCalloutPoint {
  /** Место подписи в раскладке «Т» (slot из конфига), например 'left-top'. */
  slot: string | null;
  /** На каких экранах показывать: phone, tablet, desktop (showOn из конфига). */
  showOn: string[];
}

/** Прямоугольник в CSS px окна (от левого верхнего угла). */
export interface DroneRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Зона «не заходить» для дрона в герое: CSS px окна при верхе героя у верха окна. */
export type AvoidRect = DroneRect;

/**
 * Кадр подписей (контракт v3). Сверх v2:
 * - mode: 'proximity' — полупрозрачные подписи рядом с дроном, БЕЗ линий
 *   (замечание владельца КТ2); 'leaders' — прежние выноски-линии;
 * - proximity: 0…1, 1 — дрон в герое вблизи (видимый размер героя), 0 — далеко;
 * - threshold: порог близости из конфига (callouts.proximity.threshold);
 * - rect: экранный прямоугольник силуэта дрона (с дисками винтов) или null,
 *   если подписи не активны / дрон за кадром;
 * - hover: 1 — висит, 0 — маршевый полёт.
 * - introDone (v7): влёт закончен или пропущен — страница показывает чипы только
 *   после прилёта (introDone и hover ≥ 0,95, src/ui/place.ts → chipsArrived).
 * В режиме proximity: active = opacity > 0,01; opacity уже плавно растёт от
 * (threshold − fade) до threshold и учитывает прозрачность холста.
 */
export interface CalloutsFrame extends Omit<ApiCalloutsFrame, 'points'> {
  points: CalloutPoint[];
  mode: 'proximity' | 'leaders';
  proximity: number;
  threshold: number;
  rect: DroneRect | null;
  hover: number;
  introDone: boolean;
}

/** Имя DOM-события на container (bubbles), detail: CalloutsFrame. */
export const CALLOUTS_EVENT = 'scene:callouts';
/** Сцена потеряла WebGL-контекст или не смогла рисовать: страница возвращает статичный кадр. */
export const LOST_EVENT = 'scene:lost';
/** Влёт закончен (или пропущен). detail: { skipped: boolean }. */
export const INTRO_DONE_EVENT = 'scene:intro-done';
/** v5: якоря модели главы; detail: HotspotsFrame (scene-api.ts). */
export const HOTSPOTS_EVENT = 'scene:hotspots';
/** v5: модель главы загружена и стоит в кадре; detail: { id }. */
export const PROJECT_READY_EVENT = 'scene:project-ready';
/**
 * Сверх v5: высота «полёта» и фаза неба по прокрутке (для HUD «высота 24,0 км» у рейки);
 * detail: AltitudeDetail. Шлётся при изменении (шаг ≥ 0,05 км или смена фазы).
 */
export const ALTITUDE_EVENT = 'scene:altitude';

export interface AltitudeDetail {
  /** Высота наблюдателя неба, км (stratosphere: 24 → 32 → 24). */
  altitudeKm: number;
  /** Высота солнца, °. */
  sunElevation: number;
  /** Фаза неба по солнцу: day (> −4°), night (≤ −35°), dawn (между, после ночи) / dusk (до ночи). */
  phase: 'day' | 'dusk' | 'night' | 'dawn';
}

export interface SceneHandleExt extends SceneHandle {
  /**
   * «Пауза движения» (кнопка в шапке) или prefers-reduced-motion: без
   * влёта, висения, винтов и реакции на мышь; между секциями — перестановка
   * сменой прозрачности ≤ 200 мс. Системную настройку сцена слушает сама.
   */
  setMotionPaused(paused: boolean): void;
  /** Запустить влёт (если контейнер помечен data-intro="manual"). */
  playIntro(): void;
  /** Подписка на выноски; сразу вызывается с текущим кадром. Возвращает отписку. */
  onCallouts(cb: (frame: CalloutsFrame) => void): () => void;
  /** Текущий кадр выносок (или null, если сцена ещё не рисовала). */
  getCallouts(): CalloutsFrame | null;
  /**
   * Зоны, куда дрон в герое не должен заходить (имя и т. п.), CSS px окна при
   * верхе героя у верха окна; null — сбросить. Дополняют элементы с атрибутом
   * data-scene-avoid, которые сцена меряет сама (resize, загрузка шрифтов).
   */
  setAvoidRects(rects: AvoidRect[] | null): void;
  /**
   * Зона дрона в герое (окно в композиции), CSS px окна при верхе героя у
   * верха окна; null — сбросить. Силуэт вписывается в неё; центр позы вне
   * зоны — герой переносится в центр зоны. Элемент data-scene-zone главнее.
   */
  setHeroZone(rect: AvoidRect | null): void;
  /** Какая модель показана: 'glb' — файл, 'stub' — процедурная заглушка. */
  readonly modelKind: 'glb' | 'stub';
  /**
   * Фон WebGL (src/scene/environment): текущий пресет или null — фон даёт
   * страница (окружение выключено или не стартовало).
   */
  readonly environment: string | null;
  /** Сменить пресет фона на лету ('stratosphere' | 'relief' | 'blueprint' | 'flow' | 'echelon'). */
  setEnvironment(preset: string): void;
  /** v5: глава-витрина и прогресс внутри неё (контракт — scene-api.ts). */
  showProject(id: string | null, progress: number): void;
  setExploded(id: string, exploded: boolean | null): void;
  onHotspots(cb: (frame: HotspotsFrame) => void): () => void;
  renderPoster(id: string, state: 'assembled' | 'exploded'): Promise<string | null>;
  /** Сверх v5: загрузить модель главы заранее (например, первой — при подходе к главам). */
  prefetchProject(id: string): void;
  /** Сверх v5: профиль качества машины ('low' | 'mid' | 'high') — для отладки и QA. */
  readonly quality: string;
  /** Сверх v5: текущая высота и фаза неба (null — фон WebGL не запущен). */
  getAltitude(): AltitudeDetail | null;
}
