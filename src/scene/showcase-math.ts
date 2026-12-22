/**
 * Витрина проектов: чистая логика без three и DOM (проверяется в node).
 * - чтение записи manifest.json (assets/models/projects/README.md);
 * - фазы главы по прокрутке (docs/ux/showcase.md §1.2):
 *   0–0,15 прилёт · 0,15–0,40 поворот · 0,40–0,70 взрыв (точка покоя 0,55)
 *   · 0,70–0,85 сборка и «паспортный» ракурс · 0,85–1 уход;
 * - раскрытие деталей и подписей по одной (stagger);
 * - кэш моделей «не больше 3 в памяти» (LRU с защитой текущей и соседних).
 */

export type Vec3 = [number, number, number];

export interface HotspotSpec {
  /** Имя узла (hotspot_<id>). */
  node: string;
  /** id без префикса — ключ подписи в контенте и data-hotspot в DOM. */
  id: string;
  label: { ru: string; en: string } | null;
}

export interface ProjectSpec {
  key: string;
  file: string;
  /** Ракурс «паспорта»: азимут от +Z к +X, возвышение, поле зрения. */
  camera: { azimuthDeg: number; elevationDeg: number; fovDeg: number };
  explode: { node: string; offset: Vec3 }[];
  hideOnExplode: string[];
  fx: string[];
  hotspots: HotspotSpec[];
  temporary: boolean;
  signatureClip: string | null;
  /** Габарит собранной модели [x, y, z] (manifest → size), для «проявления» до загрузки; null — нет. */
  size: Vec3 | null;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const strList = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function vec3(v: unknown): Vec3 | null {
  if (!Array.isArray(v) || v.length !== 3) return null;
  const [x, y, z] = v.map((a) => (typeof a === 'number' && Number.isFinite(a) ? a : NaN));
  return Number.isFinite((x as number) + (y as number) + (z as number))
    ? [x as number, y as number, z as number]
    : null;
}

/** id якоря из имени узла: 'hotspot_mcu' → 'mcu'. */
export const hotspotId = (node: string): string => node.replace(/^hotspot_/, '');

/** Запись manifest.projects[key] → ProjectSpec; null — записи нет или она без file. */
export function readProjectSpec(manifest: unknown, key: string): ProjectSpec | null {
  const projects = isObj(manifest) && isObj(manifest.projects) ? manifest.projects : null;
  const e = projects && isObj(projects[key]) ? (projects[key] as Obj) : null;
  if (!e) return null;
  const file = str(e.file);
  if (!file) return null;
  const cam = isObj(e.camera) ? e.camera : {};
  const explode: ProjectSpec['explode'] = [];
  if (Array.isArray(e.explode))
    for (const x of e.explode) {
      if (!isObj(x)) continue;
      const node = str(x.node);
      const offset = vec3(x.offset);
      if (node && offset) explode.push({ node, offset });
    }
  const hotspots: HotspotSpec[] = [];
  if (Array.isArray(e.hotspots))
    for (const h of e.hotspots) {
      if (!isObj(h)) continue;
      const node = str(h.node);
      if (!node) continue;
      const l = isObj(h.label) ? h.label : null;
      hotspots.push({
        node,
        id: hotspotId(node),
        label: l ? { ru: str(l.ru) ?? '', en: str(l.en) ?? str(l.ru) ?? '' } : null,
      });
    }
  return {
    key,
    file,
    camera: {
      azimuthDeg: num(cam.azimuthDeg, -25),
      elevationDeg: num(cam.elevationDeg, 25),
      fovDeg: num(cam.fovDeg, 30),
    },
    explode,
    hideOnExplode: strList(e.hideOnExplode),
    fx: strList(e.fx),
    hotspots,
    temporary: e.temporary !== false,
    signatureClip: str(e.signatureClip),
    size: (() => {
      const v = vec3(e.size);
      return v && v.every((x) => x > 0) ? v : null;
    })(),
  };
}

/** Порядок якорей для показа: список страницы (id) главнее порядка manifest; ≤ 4. */
export function orderHotspots(spec: readonly HotspotSpec[], wanted?: readonly string[]): HotspotSpec[] {
  if (!wanted || wanted.length === 0) return spec.slice(0, 4);
  const byId = new Map(spec.map((h) => [h.id, h]));
  const out: HotspotSpec[] = [];
  for (const id of wanted) {
    const h = byId.get(id) ?? byId.get(hotspotId(id));
    if (h && !out.includes(h)) out.push(h);
  }
  return out.slice(0, 4);
}

/* ---------- кривые ---------- */

export const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Плавный шаг на отрезке [a, b]. */
export function smooth(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / Math.max(1e-6, b - a));
  return t * t * (3 - 2 * t);
}
/** «Выход экспо»: быстрый старт, мягкая посадка (прилёт). */
export const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * clamp01(t)));
/** «Вход куб»: мягкий старт (уход). */
export const easeInCubic = (t: number): number => clamp01(t) ** 3;

/* ---------- фазы главы ---------- */

export const PHASES = {
  arrive: [0, 0.15],
  turn: [0.15, 0.4],
  explode: [0.4, 0.55],
  hold: [0.55, 0.7],
  assemble: [0.7, 0.85],
  leave: [0.85, 1],
  /** Волна «лидар-скана»: запуск при входе в поворот и второй проход при взрыве (по времени). */
  scanEnter: 0.15,
  scanExplode: 0.4,
  /** Точка покоя (snap): модель раскрыта, все подписи видны. */
  rest: 0.55,
} as const;

export interface Phase {
  /** Модель в кадре (прогресс внутри главы). */
  visible: boolean;
  /** Сдвиг от центра зоны модели в долях её ширины / высоты (+x вправо, +y вверх). */
  x: number;
  y: number;
  /** Масштаб (1 — вписана в зону). */
  scale: number;
  /** Поворот поверх «паспортного» ракурса, ° (Y — вертушка, X — тангаж). */
  yawDeg: number;
  pitchDeg: number;
  /** Раскрытие 0…1. */
  explode: number;
  /** Модель «стоит» в центре (прилёт закончен, уход не начат) — фон можно заморозить. */
  settled: boolean;
  /** Прилёт 0…1 и уход 0…1 (для тени-подставки и подписей). */
  arrive: number;
  leave: number;
}

/**
 * Фаза по прогрессу главы p (0…1). reduced — мягкий режим: без движения,
 * модель стоит в «паспортном» ракурсе собранной, взрыв — только вручную.
 * manualExplode — значение «Разобрать/Собрать» (null — по прокрутке).
 */
export function showcasePhase(
  p: number,
  reduced = false,
  manualExplode: number | null = null,
): Phase {
  const v = Number.isFinite(p) ? p : 0;
  const visible = v > 0.001 && v < 0.999;
  if (reduced) {
    const e = manualExplode ?? 0;
    return {
      visible,
      x: 0,
      y: 0,
      scale: 1,
      yawDeg: 0,
      pitchDeg: 0,
      explode: e,
      settled: visible,
      arrive: 1,
      leave: 0,
    };
  }
  const a = easeOutExpo(clamp01(v / PHASES.arrive[1]));
  const turn = smooth(PHASES.turn[0], PHASES.turn[1], v);
  const asm = smooth(PHASES.assemble[0], PHASES.assemble[1], v);
  const lv = easeInCubic(clamp01((v - PHASES.leave[0]) / (PHASES.leave[1] - PHASES.leave[0])));
  const scrollExplode =
    smooth(PHASES.explode[0], PHASES.explode[1], v) - smooth(PHASES.assemble[0], PHASES.assemble[1], v);
  const explode = clamp01(manualExplode ?? scrollExplode);
  // Поворот: прилёт с разворотом −70° → 0, вертушка — полный оборот 0 → 360° на повороте,
  // так что раскрытие и подписи (0,40–0,70) идут ЛИЦОМ к зрителю («паспорт» + 0°);
  // сборка — в том же ракурсе, уход — с доворотом +40°. (Было 0 → 200° → 360°: в точке
  // покоя модель стояла на 200° — тыльной стороной, QA отчёт 3, П2-3.)
  const yaw = -70 * (1 - a) + 360 * turn + 40 * lv;
  // Тангаж: 0 → +10° на повороте (видна «крыша»), обратно к паспорту при сборке.
  const pitch = 10 * turn * (1 - asm);
  return {
    visible,
    // Прилетает справа-сверху, уходит влево-вверх (как дрон-курьер, showcase.md §1.1).
    x: 1.35 * (1 - a) - 1.45 * lv,
    y: 0.3 * (1 - a) + 0.32 * lv,
    scale: lerp(0.6, 1, a) * lerp(1, 0.8, lv),
    yawDeg: yaw,
    pitchDeg: pitch,
    explode,
    settled: visible && a > 0.98 && lv < 0.02,
    arrive: a,
    leave: lv,
  };
}

/**
 * Отклонение «лица» модели от зрителя на фазе p, ° (0 — анфас «паспорта»,
 * 180 — тыльной стороной): по модулю 360, в диапазоне 0…180.
 */
export function faceOffsetDeg(p: number, reduced = false): number {
  const y = showcasePhase(p, reduced).yawDeg;
  const m = ((y % 360) + 360) % 360;
  return m > 180 ? 360 - m : m;
}

/**
 * Дрон в главах-витринах: насколько он «ушёл» из кадра модели (0 — на своей
 * позе секции, 1 — улетел вверх-вдаль за кадр главы). Курьер: виден только
 * на стыке глав (прогресс 0 и 1 — кадр главы ещё/уже не закреплён, модели нет),
 * уходит, как только модель начинает прилёт, и возвращается, когда модель
 * уже улетела. p = null — вне глав.
 */
export function courierAway(p: number | null): number {
  if (p === null || !Number.isFinite(p)) return 0;
  return smooth(0, 0.03, p) * (1 - smooth(0.985, 1, p));
}

/* ---------- лидар-скан (по времени, design-tokens.json → lidar) ---------- */

/** Кубический Безье (0,0)-(x1,y1)-(x2,y2)-(1,1) как CSS cubic-bezier: y по x. */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number, x: number): number {
  const xx = clamp01(x);
  const bx = (t: number) => 3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t;
  const by = (t: number) => 3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t;
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (bx(mid) < xx) lo = mid;
    else hi = mid;
  }
  return by((lo + hi) / 2);
}

export const SCAN = {
  /** Проход при входе главы и второй — при взрыве, с. */
  enter: 1.4,
  explode: 0.9,
  /** Точки сетки живут после прохода плоскости, с. */
  life: 0.9,
  /**
   * v11: «проявление» модели главы — плоскость скана снизу вверх, под ней
   * полные материалы, над ней — облако точек габарита. Всегда при появлении
   * модели в главе (и если она готова заранее), с.
   */
  reveal: 1.2,
  /** v11: модель ещё не готова — облако точек сканируется по кругу: проход и пауза, с. */
  loop: 1.8,
  loopSweep: 1.3,
} as const;

/** Положение плоскости скана 0…1 в круговом проходе «облака точек» (модель не готова). */
export function scanLoop(t: number): number {
  if (!(t > 0)) return 0;
  const k = t % SCAN.loop;
  return k >= SCAN.loopSweep ? 1 : cubicBezier(0.3, 0, 0.1, 1, k / SCAN.loopSweep);
}

/**
 * v11 (отзыв владельца: «сначала картинка, потом резко 3D»): что показывает
 * глава при WebGL. Постера нет никогда: scan — облако точек / идёт проявление,
 * ready — модель проявлена целиком, error — модели не будет (страница может
 * показать постер как фолбэк).
 */
export type ChapterVisualState = import('../scene-api').ChapterVisualState;

export function chapterVisualState(o: {
  id: string | null;
  failed: boolean;
  ready: boolean;
  /** Время проявления в этом заходе в главу, с (< 0 — не начиналось). */
  revealT: number;
  reduced: boolean;
}): ChapterVisualState {
  if (o.id === null) return 'ready';
  if (o.failed) return 'error';
  if (!o.ready) return 'scan';
  if (o.reduced) return 'ready';
  return o.revealT >= SCAN.reveal ? 'ready' : 'scan';
}

/**
 * Состояние прохода за время t (с) длительностью dur: положение плоскости
 * 0…1 (снизу вверх, cubic-bezier(.3,0,.1,1)) и сила (гаснет за SCAN.life после).
 */
export function scanSweep(t: number, dur: number): { pos: number; amount: number; done: boolean } {
  if (t < 0) return { pos: 0, amount: 0, done: true };
  const pos = cubicBezier(0.3, 0, 0.1, 1, t / dur);
  const tail = Math.max(0, t - dur);
  const amount = t <= dur ? 1 : Math.max(0, 1 - tail / SCAN.life);
  return { pos, amount, done: tail >= SCAN.life };
}

/**
 * Когда запускать проход: при пересечении прогрессом главы 0,15 (вход) и 0,40
 * (взрыв) вперёд. Возврат ниже 0,1 или смена главы — снова «не было».
 */
export class ScanTrigger {
  private id: string | null = null;
  private prev = 0;
  private fired = { enter: false, explode: false };

  update(id: string | null, p: number): 'enter' | 'explode' | null {
    if (id !== this.id) {
      this.id = id;
      this.fired = { enter: false, explode: false };
      this.prev = p;
      // Попали в главу сразу посередине (переход по ссылке) — проход входа всё равно один раз.
      if (id !== null && p >= PHASES.scanEnter && p < PHASES.scanExplode) {
        this.fired.enter = true;
        return 'enter';
      }
      if (id !== null && p >= PHASES.scanExplode) this.fired = { enter: true, explode: true };
      return null;
    }
    const prev = this.prev;
    this.prev = p;
    if (p < 0.1) this.fired = { enter: false, explode: false };
    if (!this.fired.explode && prev < PHASES.scanExplode && p >= PHASES.scanExplode) {
      this.fired = { enter: true, explode: true };
      return 'explode';
    }
    if (!this.fired.enter && prev < PHASES.scanEnter && p >= PHASES.scanEnter) {
      this.fired.enter = true;
      return 'enter';
    }
    return null;
  }
}

/**
 * Раскрытие i-й детали из n при общем раскрытии e: детали стартуют по
 * очереди (span — доля хода, которую проходит одна деталь), сборка — в
 * обратном порядке (та же формула: e убывает).
 */
export function explodeStagger(e: number, i: number, n: number, span = 0.55): number {
  if (n <= 1) return smooth(0, 1, e);
  const start = (i / (n - 1)) * (1 - span);
  return smooth(start, start + span, e);
}

/** Порядок раскрытия: сначала детали с большим сдвигом (верхние слои), затем остальные. */
export function staggerOrder(offsets: readonly Vec3[]): number[] {
  const len = (o: Vec3) => Math.hypot(o[0], o[1], o[2]);
  return offsets
    .map((o, i) => ({ i, k: o[1] * 2 + len(o) }))
    .sort((a, b) => b.k - a.k || a.i - b.i)
    .map((x) => x.i);
}

/** Прозрачность i-й подписи из n: появляются по одной, пока раскрытие идёт от 0,5 к 1. */
export function hotspotOpacity(explode: number, i: number, n: number, reduced = false): number {
  if (reduced) return 1;
  if (n <= 0) return 0;
  // Окна появления: 0,5 → 0,95 по очереди (последняя видна полностью до точки покоя).
  const step = 0.45 / Math.max(1, n);
  return smooth(0.5 + i * step, Math.min(0.95, 0.5 + (i + 1) * step + 0.05), explode);
}

/* ---------- раскладка: зона модели ---------- */

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Зона модели по умолчанию (px окна), если страница не дала [data-scene-showcase]:
 * десктоп — центр-право, не выше 55 % высоты (showcase.md §1.2); телефон —
 * верхняя половина по центру (текст главы снизу).
 */
export function defaultShowcaseZone(width: number, height: number): Rect {
  if (width < 700)
    return { x0: width * 0.06, x1: width * 0.94, y0: height * 0.14, y1: height * 0.56 };
  return { x0: width * 0.36, x1: width * 0.88, y0: height * 0.17, y1: height * 0.75 };
}

/**
 * Расстояние до модели радиуса r (после нормализации) так, чтобы её сфера
 * заняла fill от меньшей стороны зоны; и центр зоны в системе камеры.
 */
export function placeInZone(
  zone: Rect,
  view: { width: number; height: number },
  fovDeg: number,
  r = 1,
  fill = 0.92,
): { distance: number; x: number; y: number } {
  const zw = Math.max(1, zone.x1 - zone.x0);
  const zh = Math.max(1, zone.y1 - zone.y0);
  const rPx = (Math.min(zw, zh) / 2) * fill;
  const t = Math.tan((fovDeg * Math.PI) / 360);
  const distance = (r * view.height) / (2 * rPx * t);
  const cx = (zone.x0 + zone.x1) / 2;
  const cy = (zone.y0 + zone.y1) / 2;
  const aspect = view.width / view.height;
  return {
    distance,
    x: ((cx / view.width) * 2 - 1) * distance * t * aspect,
    y: (1 - (cy / view.height) * 2) * distance * t,
  };
}

/* ---------- кэш моделей ---------- */

/**
 * LRU ключей с вместимостью cap. touch() — ключ использован; возвращает
 * ключи, которые надо выгрузить (самые старые, кроме защищённых).
 */
export class Lru {
  private order: string[] = [];
  private cap: number;
  constructor(cap = 3) {
    this.cap = cap;
  }

  /**
   * Ключ использован (модель загружена / показана). Если места нет, а все
   * остальные защищены (текущая глава и соседи), выгружается сам ключ —
   * так поздно догрузившаяся «чужая» модель не держит 4-ю в памяти (QA П3).
   */
  touch(key: string, protect: readonly string[] = []): string[] {
    this.order = this.order.filter((k) => k !== key);
    this.order.push(key);
    const out = this.trim(protect, key);
    if (this.order.length > this.cap && !protect.includes(key)) {
      this.order = this.order.filter((k) => k !== key);
      out.push(key);
    }
    return out;
  }

  /** Выгрузить лишнее по давности (кроме защищённых и keep); вызывать при смене главы. */
  trim(protect: readonly string[] = [], keep?: string): string[] {
    const out: string[] = [];
    while (this.order.length > this.cap) {
      const victim = this.order.find((k) => k !== keep && !protect.includes(k));
      if (!victim) break;
      this.order = this.order.filter((k) => k !== victim);
      out.push(victim);
    }
    return out;
  }

  delete(key: string): void {
    this.order = this.order.filter((k) => k !== key);
  }

  keys(): string[] {
    return [...this.order];
  }
}

/** Соседи главы id в порядке страницы: [предыдущая, следующая] (null — нет). */
export function neighbours(order: readonly string[], id: string): [string | null, string | null] {
  const i = order.indexOf(id);
  if (i < 0) return [null, null];
  return [order[i - 1] ?? null, order[i + 1] ?? null];
}
