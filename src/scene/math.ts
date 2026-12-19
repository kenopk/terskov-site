/**
 * Чистые функции сцены: без three, без DOM. Проверяются скриптом
 * src/scene/test/run.mjs (node --experimental-strip-types), см. docs/scene/tests.md.
 *
 * Единицы:
 * - экран — NDC: x, y ∈ [−1; 1], 0 — центр, +y вверх (как в drone.config.json);
 * - углы — градусы в системе камеры: yaw + нос вправо по экрану, pitch + нос вниз,
 *   roll + правый для зрителя борт ниже (как в docs/motion/storyboard.md);
 * - время — секунды.
 */

export interface Pose {
  /** NDC, центр модели. */
  x: number;
  y: number;
  /** Расстояние от камеры в радиусах описанной сферы модели. */
  depth: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Множитель масштаба (scaleMul из конфига). */
  scale: number;
}

export interface Range {
  /** Верх секции в координатах документа, px. */
  top: number;
  /** Высота секции, px. */
  height: number;
}

export type Ease = (t: number) => number;

export const clamp = (v: number, min: number, max: number): number =>
  v < min ? min : v > max ? max : v;

export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

export const clamp01 = (v: number): number => clamp(v, 0, 1);

/**
 * Кривая cubic-bezier(x1, y1, x2, y2), как в CSS. Решение x(s) = t методом
 * Ньютона с подстраховкой бисекцией. Точность ~1e-6.
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Ease {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (s: number) => ((ax * s + bx) * s + cx) * s;
  const sampleY = (s: number) => ((ay * s + by) * s + cy) * s;
  const slopeX = (s: number) => (3 * ax * s + 2 * bx) * s + cx;
  return (t: number) => {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let s = t;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(s) - t;
      if (Math.abs(err) < 1e-7) return sampleY(s);
      const d = slopeX(s);
      if (Math.abs(d) < 1e-6) break;
      s -= err / d;
    }
    let lo = 0;
    let hi = 1;
    s = t;
    for (let i = 0; i < 40; i++) {
      const x = sampleX(s);
      if (Math.abs(x - t) < 1e-7) break;
      if (x < t) lo = s;
      else hi = s;
      s = (lo + hi) / 2;
    }
    return sampleY(s);
  };
}

export const linear: Ease = (t) => clamp01(t);

/** Полусинус 0 → 1 → 0 на t ∈ [0; 1], без скачков на краях (торможение, дуга). */
export const halfSine = (t: number): number => (t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t));

/**
 * Экспоненциальное приближение к цели, не зависящее от частоты кадров.
 * tau — постоянная времени, с (за tau проходится ~63 % пути).
 */
export function damp(current: number, target: number, tau: number, dt: number): number {
  if (tau <= 0 || dt <= 0) return dt <= 0 ? current : target;
  return target + (current - target) * Math.exp(-dt / tau);
}

/**
 * Переводит «коэффициент на кадр при 60 к/с» (0,06; 0,12 из motion-tokens)
 * в постоянную времени для damp().
 */
export function perFrameToTau(perFrame: number, fps = 60): number {
  const k = clamp(perFrame, 1e-4, 0.9999);
  return -1 / (fps * Math.log(1 - k));
}

/**
 * GSAP scrub: N — «догоняет за N секунд». Для экспоненты берём tau = N/3:
 * за N секунд проходится ~95 % пути.
 */
export const scrubToTau = (scrub: number): number => Math.max(0, scrub) / 3;

/** Индекс секции, в которой находится точка c документа (последняя с top ≤ c). */
export function sectionIndexAt(c: number, ranges: readonly Range[]): number {
  let idx = 0;
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (r && r.top <= c) idx = i;
  }
  return idx;
}

/**
 * Непрерывная «координата секций» u ∈ [0; n−1] по линии чтения c (обычно
 * scrollY + высота окна / 2).
 *
 * Внутри секции есть зона удержания [hold0; hold1] (доли высоты) — там u = i.
 * Между концом удержания секции i и началом удержания i+1 — зона перехода,
 * u = i + ease(t). Так дрон висит, пока секция читается, и перелетает между ними.
 */
export function sectionCoordinate(
  c: number,
  ranges: readonly Range[],
  hold: readonly [number, number] = [0.15, 0.85],
  ease: Ease = linear,
): number {
  const n = ranges.length;
  if (n === 0) return 0;
  const i = sectionIndexAt(c, ranges);
  const r = ranges[i] as Range;
  const h = Math.max(1, r.height);
  const p = (c - r.top) / h;
  const zone = (a: Range, b: Range): number => {
    const start = a.top + hold[1] * Math.max(1, a.height);
    const end = b.top + hold[0] * Math.max(1, b.height);
    if (end <= start) return c >= end ? 1 : 0;
    return ease(clamp01((c - start) / (end - start)));
  };
  if (p > hold[1] && i < n - 1) return i + zone(r, ranges[i + 1] as Range);
  if (p < hold[0] && i > 0) return i - 1 + zone(ranges[i - 1] as Range, r);
  return i;
}

/** Ближайшая к u секция (для режима без движения: перестановка, а не полёт). */
export const nearestSection = (u: number, n: number): number =>
  clamp(Math.round(u), 0, Math.max(0, n - 1));

/**
 * Поза между остановками a и b. Путь — дуга: к y добавляется arcLift·sin(πt)
 * (NDC, + вверх), чтобы дрон перелетал, а не полз по прямой.
 */
export function interpolatePose(a: Pose, b: Pose, t: number, arcLift = 0): Pose {
  const k = clamp01(t);
  return {
    x: lerp(a.x, b.x, k),
    y: lerp(a.y, b.y, k) + arcLift * halfSine(k),
    depth: lerp(a.depth, b.depth, k),
    yaw: lerp(a.yaw, b.yaw, k),
    pitch: lerp(a.pitch, b.pitch, k),
    roll: lerp(a.roll, b.roll, k),
    scale: lerp(a.scale, b.scale, k),
  };
}

/** Поза по координате u для списка остановок. */
export function poseAt(u: number, poses: readonly Pose[], arcLift = 0): Pose {
  if (poses.length === 0) throw new Error('poseAt: пустой список поз');
  const n = poses.length;
  const uu = clamp(u, 0, n - 1);
  const i = Math.min(Math.floor(uu), n - 1);
  const j = Math.min(i + 1, n - 1);
  return interpolatePose(poses[i] as Pose, poses[j] as Pose, uu - i, arcLift);
}

/** Линейная интерполяция числового свойства по u (свет, видимость выносок). */
export function valueAt(u: number, values: readonly number[]): number {
  if (values.length === 0) return 0;
  const n = values.length;
  const uu = clamp(u, 0, n - 1);
  const i = Math.min(Math.floor(uu), n - 1);
  const j = Math.min(i + 1, n - 1);
  return lerp(values[i] as number, values[j] as number, uu - i);
}

export interface BankParams {
  rollGain: number;
  rollMax: number;
  pitchGain: number;
  pitchMax: number;
}

/**
 * Крен и наклон от скорости (storyboard §3).
 * vx, vy — скорость в долях ширины экрана в секунду (+x вправо, +y вверх).
 * roll = clamp(rollGain·vx, ±rollMax) — правый борт вниз при движении вправо;
 * pitch = clamp(pitchGain·|v|, 0…pitchMax) — нос вниз при любом движении.
 */
export function bankFromVelocity(
  vx: number,
  vy: number,
  p: BankParams,
): { roll: number; pitch: number } {
  const speed = Math.hypot(vx, vy);
  return {
    roll: clamp(p.rollGain * vx, -p.rollMax, p.rollMax),
    pitch: clamp(p.pitchGain * speed, 0, p.pitchMax),
  };
}

/**
 * Торможение: нос задирается на amplitude° по полусинусу за duration секунд
 * после остановки. elapsed — время с начала торможения. Отрицательный pitch = нос вверх.
 */
export function brakePitch(elapsed: number, amplitude = 3, duration = 0.9): number {
  if (duration <= 0) return 0;
  return -Math.abs(amplitude) * halfSine(elapsed / duration);
}

/**
 * Висение: качание по y (NDC) и крену с периодом period, кривая ease в обе
 * стороны (yoyo). Возвращает смещения от позы.
 */
export function idleOffset(
  time: number,
  bobY: number,
  bobRoll: number,
  period: number,
  ease: Ease = (t) => 0.5 - 0.5 * Math.cos(Math.PI * t),
): { y: number; roll: number } {
  if (period <= 0) return { y: 0, roll: 0 };
  const half = period / 2;
  const phase = ((time % period) + period) % period;
  const t = phase < half ? phase / half : 1 - (phase - half) / half;
  const s = 2 * ease(t) - 1; // −1…1
  // Крен сдвинут на четверть периода — движение не выглядит «механическим».
  const phase2 = (((time + period / 4) % period) + period) % period;
  const t2 = phase2 < half ? phase2 / half : 1 - (phase2 - half) / half;
  const s2 = 2 * ease(t2) - 1;
  return { y: bobY * s, roll: bobRoll * s2 };
}

/**
 * Переводит экранную позицию (NDC) и глубину в координаты камеры three.js
 * (камера в начале координат, смотрит в −Z).
 */
export function ndcToView(
  x: number,
  y: number,
  depth: number,
  fovDeg: number,
  aspect: number,
): { x: number; y: number; z: number } {
  const t = Math.tan((fovDeg * Math.PI) / 360);
  return { x: x * depth * t * aspect, y: y * depth * t, z: -depth };
}

/**
 * Поправка размера под соотношение сторон: позиции заданы для 16:9; на узком
 * экране дрон уменьшается, чтобы не заходить в колонку текста.
 */
export function aspectFit(aspect: number, ref = 16 / 9, min = 0.6): number {
  if (aspect >= ref) return 1;
  return clamp(Math.sqrt(aspect / ref), min, 1);
}

/** Видимый радиус модели в NDC по горизонтали и вертикали. */
export function screenRadius(
  radius: number,
  depth: number,
  fovDeg: number,
  aspect: number,
): { rx: number; ry: number } {
  const t = Math.tan((fovDeg * Math.PI) / 360);
  const ry = radius / Math.max(1e-6, depth * t);
  return { rx: ry / Math.max(1e-6, aspect), ry };
}

/** Модель целиком за пределами экрана — можно не рисовать. */
export function isOffscreen(x: number, y: number, rx: number, ry: number): boolean {
  return Math.abs(x) > 1 + rx || Math.abs(y) > 1 + ry;
}

/**
 * Выноски «отцепляются» в начале прокрутки героя: в диапазоне
 * [0; range] прогресса героя прозрачность падает 1 → 0 (storyboard §2).
 */
export function calloutRetract(scrollY: number, heroTop: number, heroHeight: number, range = 0.08) {
  if (heroHeight <= 0 || range <= 0) return 1;
  const p = (scrollY - heroTop) / heroHeight;
  return 1 - clamp01(p / range);
}

/**
 * Адаптивное разрешение: если средний кадр дольше budgetMs, шаг вниз;
 * если заметно быстрее, шаг вверх (не выше max).
 */
export function nextPixelRatio(
  avgFrameMs: number,
  current: number,
  min: number,
  max: number,
  budgetMs = 20,
  step = 0.25,
): number {
  if (avgFrameMs > budgetMs && current > min) return Math.max(min, current - step);
  if (avgFrameMs < budgetMs * 0.55 && current < max) return Math.min(max, current + step);
  return current;
}

/** Зеркальная поза: дрон на другой стороне экрана, нос снова к тексту. */
export function mirrorPose(p: Pose): Pose {
  return { ...p, x: -p.x, yaw: -p.yaw, roll: -p.roll };
}

/**
 * С какой стороны текст → на какой стороне должен быть дрон.
 * 'left' (текст слева) → дрон справа (x ≥ 0), 'right' → слева, 'center' — без правила.
 */
export function droneSideOk(textSide: 'left' | 'right' | 'center', x: number, eps = 0.05): boolean {
  if (textSide === 'left') return x >= -eps;
  if (textSide === 'right') return x <= eps;
  return true;
}

/* ------------------------------------------------------------------ */
/* Ключевые кадры с «дрейфом» в зоне удержания (holdDrift)              */

/**
 * Координата по ключевым кадрам v ∈ [0; 2n−1]. У каждой секции два кадра:
 * начало удержания (2i) и конец удержания (2i+1, поза + holdDrift).
 * В зоне удержания v идёт линейно 2i → 2i+1 (медленный дрейф: набор высоты,
 * снижение), в зоне перехода — 2i+1 → 2i+2 по кривой ease (перелёт).
 */
export type Hold = readonly [number, number];

/**
 * hold — общая зона удержания [начало; конец] (доли высоты секции) или своя
 * для каждой секции (массив; недостающие берут последнюю). Своя зона нужна
 * герою: отлёт начинается почти сразу после начала прокрутки (departHold).
 */
export function keyCoordinate(
  c: number,
  ranges: readonly Range[],
  hold: Hold | readonly Hold[] = [0.15, 0.85],
  ease: Ease = linear,
): number {
  const n = ranges.length;
  if (n === 0) return 0;
  const holdOf = (k: number): Hold => {
    if (typeof hold[0] === 'number') return hold as Hold;
    const list = hold as readonly Hold[];
    return list[Math.min(k, list.length - 1)] ?? [0.15, 0.85];
  };
  const i = sectionIndexAt(c, ranges);
  const r = ranges[i] as Range;
  const h = Math.max(1, r.height);
  const p = (c - r.top) / h;
  const hi = holdOf(i);
  const zone = (ia: number): number => {
    const a = ranges[ia] as Range;
    const b = ranges[ia + 1] as Range;
    const start = a.top + holdOf(ia)[1] * Math.max(1, a.height);
    const end = b.top + holdOf(ia + 1)[0] * Math.max(1, b.height);
    if (end <= start) return c >= end ? 1 : 0;
    return ease(clamp01((c - start) / (end - start)));
  };
  if (p > hi[1]) return i < n - 1 ? 2 * i + 1 + zone(i) : 2 * i + 1;
  if (p < hi[0]) return i > 0 ? 2 * i - 1 + zone(i - 1) : 0;
  const span = Math.max(1e-6, hi[1] - hi[0]);
  return 2 * i + (p - hi[0]) / span;
}

/**
 * Зона удержания героя, когда из него дрон улетает: конец удержания — линия
 * чтения после прокрутки на departAfter высоты окна от верха страницы.
 * Так отлёт начинается сразу, как посетитель начал листать, а не на 85 % героя.
 */
export function departHold(viewportH: number, hero: Range, departAfter: number, base: Hold): Hold {
  const h = Math.max(1, hero.height);
  const line = viewportH / 2 + Math.max(0, departAfter) * viewportH;
  const end = clamp((line - hero.top) / h, base[0] + 0.01, 1);
  return [base[0], end];
}

/** Ключевая координата → координата секций u (для света, выносок, веса героя). */
export function keyToSection(v: number): number {
  const k = Math.max(0, v);
  const seg = Math.floor(k);
  const f = k - seg;
  if (seg % 2 === 0) return seg / 2; // удержание секции seg/2
  return (seg - 1) / 2 + f; // перелёт к следующей
}

/** Секция → ключевая координата её середины удержания (для режима без движения). */
export const sectionToKey = (u: number): number => 2 * u + 0.5;

/** Ключевые кадры из поз и дрейфа: [начало0, конец0, начало1, конец1, …]. */
export function keyPoses(
  poses: readonly Pose[],
  drift: readonly { x: number; y: number }[],
): Pose[] {
  const out: Pose[] = [];
  poses.forEach((p, i) => {
    const d = drift[i] ?? { x: 0, y: 0 };
    out.push({ ...p }, { ...p, x: p.x + d.x, y: p.y + d.y });
  });
  return out;
}

/** Поза по ключевой координате; дуга — только на перелётах (нечётные отрезки). */
export function poseAtKeys(v: number, keys: readonly Pose[], arcLift = 0): Pose {
  if (keys.length === 0) throw new Error('poseAtKeys: пустой список');
  const n = keys.length;
  const vv = clamp(v, 0, n - 1);
  const i = Math.min(Math.floor(vv), n - 1);
  const j = Math.min(i + 1, n - 1);
  return interpolatePose(keys[i] as Pose, keys[j] as Pose, vv - i, i % 2 === 1 ? arcLift : 0);
}

/**
 * Цвет источника по цветовой температуре (приближение Таннера Хелланда,
 * 1000–40000 K), линейные доли 0…1 в sRGB-пространстве.
 */
export function kelvinToRgb(kelvin: number): { r: number; g: number; b: number } {
  const t = clamp(kelvin, 1000, 40000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  return { r: clamp(r, 0, 255) / 255, g: clamp(g, 0, 255) / 255, b: clamp(b, 0, 255) / 255 };
}

/** Оттенок «температура k относительно базовой»: множители по каналам (база → 1,1,1), яркость 1. */
export function kelvinTint(kelvin: number, base: number): { r: number; g: number; b: number } {
  const a = kelvinToRgb(kelvin);
  const z = kelvinToRgb(base);
  const r = a.r / Math.max(1e-6, z.r);
  const g = a.g / Math.max(1e-6, z.g);
  const b = a.b / Math.max(1e-6, z.b);
  // Яркость задаёт sunIntensityMul, оттенок — только цвет: нормируем по яркости (Rec. 709).
  const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return { r: r / y, g: g / y, b: b / y };
}

/**
 * Общий множитель размера модели: описанная сфера дрона в позе героя занимает
 * heroFraction высоты окна (UX: «дрон не крупнее 38 % высоты»). Позиции в NDC
 * от множителя не зависят; соотношение размеров секций (scaleMul / depth) сохраняется.
 */
export function sizeForHeroFraction(
  heroFraction: number,
  heroDepth: number,
  heroScale: number,
  radius: number,
  fovDeg: number,
): number {
  const t = Math.tan((fovDeg * Math.PI) / 360);
  return (heroFraction * heroDepth * t) / Math.max(1e-6, radius * heroScale);
}

/* ------------------------------------------------------------------ */
/* Самолётный режим: барражирование, крупный план, «близость»           */

export interface LoiterParams {
  /** Период виража, с. */
  period: number;
  /** Смещение по экрану (NDC) вдоль поперечной оси дрона. */
  x: number;
  /** Доля изменения глубины (вперёд-назад по ходу). */
  depth: number;
  /** Рыскание, градусы. */
  yaw: number;
  /** Крен в вираже вокруг продольной оси дрона, градусы. */
  bank: number;
  /** Покачивание по высоте, NDC. */
  bobY: number;
}

/**
 * Плавные виражи самолёта в зоне удержания: нос рыскает ±yaw, дрон кренится
 * В СТОРОНУ поворота (bank > 0 — правое крыло пилота вниз, поворот вправо,
 * yaw убывает) и смещается поперёк курса. baseYaw — курс позы (0 — нос к
 * зрителю): поперечное смещение видно на экране как x·cos(курса), а вдоль
 * взгляда — как изменение глубины ∝ sin(курса).
 */
export function loiterOffset(
  time: number,
  baseYaw: number,
  p: LoiterParams,
): { x: number; y: number; depthMul: number; yaw: number; bank: number } {
  if (p.period <= 0) return { x: 0, y: 0, depthMul: 1, yaw: 0, bank: 0 };
  const w = (2 * Math.PI) / p.period;
  const s = Math.sin(w * time);
  const c = Math.cos(w * time);
  const yr = (baseYaw * Math.PI) / 180;
  return {
    x: p.x * Math.cos(yr) * s,
    y: p.bobY * Math.sin(2 * w * time),
    depthMul: 1 + p.depth * Math.sin(yr) * s,
    yaw: p.yaw * c,
    bank: p.bank * s,
  };
}

/**
 * Крен самолёта от скорости рыскания (координированный разворот):
 * yawRate > 0 (нос влево для пилота) → левое крыло вниз → bank < 0.
 */
export function bankFromYawRate(yawRateDegPerSec: number, gain: number, max: number): number {
  return clamp(-gain * yawRateDegPerSec, -Math.abs(max), Math.abs(max));
}

/** Видимый размер позы: масштаб / глубина. */
export const apparentSize = (p: Pick<Pose, 'scale' | 'depth'>): number =>
  p.scale / Math.max(1e-6, p.depth);

/**
 * Маршевые секции «меньше и дальше»: видимый размер не больше maxRelative от
 * героя. Если поза крупнее, она отодвигается вглубь (масштаб не трогаем —
 * перспектива остаётся честной). modes[i] — 'hover' | 'cruise'.
 */
export function capCruiseDepth(
  poses: readonly Pose[],
  modes: readonly string[],
  maxRelative: number,
): Pose[] {
  const hero = poses[0];
  if (!hero || maxRelative <= 0) return poses.map((p) => ({ ...p }));
  const h = apparentSize(hero);
  return poses.map((p, i) => {
    if (i === 0 || modes[i] !== 'cruise') return { ...p };
    const rel = apparentSize(p) / Math.max(1e-9, h);
    return rel > maxRelative ? { ...p, depth: (p.depth * rel) / maxRelative } : { ...p };
  });
}

/**
 * «Близость» 0…1 для подписей характеристик: 1 — дрон в размере героя,
 * 0 — видимый размер ≤ far от героя (маршевые секции).
 */
export function proximity(size: number, heroSize: number, far: number): number {
  const rel = size / Math.max(1e-9, heroSize);
  const f = clamp(far, 0, 0.99);
  return clamp01((rel - f) / (1 - f));
}

/** Прозрачность подписей по близости: 0 ниже threshold − fade, 1 от threshold. */
export function proximityOpacity(p: number, threshold: number, fade: number): number {
  if (fade <= 0) return p >= threshold ? 1 : 0;
  const t = clamp01((p - (threshold - fade)) / fade);
  return t * t * (3 - 2 * t);
}

export interface ScreenRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Во сколько раз можно увеличить дрон (k ≤ 1 — уменьшить), чтобы его экранный
 * прямоугольник остался в окне с полем margin (и в зоне дрона bounds, если
 * она задана) и не задел ни одну зону avoid
 * (с отступом pad). Масштаб — вокруг центра дрона center; ext — расстояния от
 * центра до краёв прямоугольника при текущем размере, px.
 * Зона, внутри которой лежит сам центр, масштабом не решается: она
 * пропускается и попадает в blocked (сцена предупреждает в консоли).
 */
export function fitScale(
  center: { x: number; y: number },
  ext: { l: number; r: number; t: number; b: number },
  view: { w: number; h: number },
  margin: number,
  avoid: readonly ScreenRect[] = [],
  pad = 0,
  bounds: ScreenRect | null = null,
): { k: number; blocked: number[] } {
  const e = 1e-6;
  let k = Infinity;
  const lim = (room: number, size: number) => (size > e ? Math.max(0, room) / size : Infinity);
  // Допустимая область: окно минус поле, а если задана зона дрона — их пересечение.
  const b = {
    x0: Math.max(margin, bounds?.x0 ?? -Infinity),
    y0: Math.max(margin, bounds?.y0 ?? -Infinity),
    x1: Math.min(view.w - margin, bounds?.x1 ?? Infinity),
    y1: Math.min(view.h - margin, bounds?.y1 ?? Infinity),
  };
  k = Math.min(
    k,
    lim(center.x - b.x0, ext.l),
    lim(b.x1 - center.x, ext.r),
    lim(center.y - b.y0, ext.t),
    lim(b.y1 - center.y, ext.b),
  );
  const blocked: number[] = [];
  avoid.forEach((a0, idx) => {
    const a = { x0: a0.x0 - pad, y0: a0.y0 - pad, x1: a0.x1 + pad, y1: a0.y1 + pad };
    if (center.x >= a.x0 && center.x <= a.x1 && center.y >= a.y0 && center.y <= a.y1) {
      blocked.push(idx);
      return;
    }
    let best = 0;
    if (a.x0 >= center.x) best = Math.max(best, lim(a.x0 - center.x, ext.r));
    if (a.x1 <= center.x) best = Math.max(best, lim(center.x - a.x1, ext.l));
    if (a.y0 >= center.y) best = Math.max(best, lim(a.y0 - center.y, ext.b));
    if (a.y1 <= center.y) best = Math.max(best, lim(center.y - a.y1, ext.t));
    k = Math.min(k, best);
  });
  return { k: Number.isFinite(k) ? k : 1, blocked };
}

/** Экранный прямоугольник набора точек (px); null — точек нет. */
export function boundsOf(points: readonly { x: number; y: number }[]): ScreenRect | null {
  if (points.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x0, y0, x1, y1 };
}

/**
 * Угол стоящего винта: подводится к ближайшему «парковочному» (лопасти вдоль
 * балки), чтобы остановленные подъёмные винты не торчали поперёк.
 */
export function parkAngle(angle: number, park: number, period: number): number {
  if (period <= 0) return angle;
  const k = Math.round((angle - park) / period);
  return park + k * period;
}
