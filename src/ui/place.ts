/**
 * Геометрия подписей поверх сцены (чистые функции, без DOM — проверяются тестом
 * tests/unit/place.test.ts).
 *
 * - arrived: характеристики дрона показываются только после прилёта (ТЗ v3).
 * - leaderGeometry / dimensionGeometry: выноски к деталям дрона (точка → наклонная
 *   линия 30–60° → полка с номером) и размерная линия размаха (spec §6, ГОСТ 2.307
 *   по духу). Сторона выноски выбирается один раз на раскладку и не меняется.
 * - layoutLabels: подписи узлов модели в главе-витрине (QA-3 П2-3). Кольцо стоит
 *   на якоре, подпись — справа или слева от него, при тесноте — на строку выше
 *   или ниже (без линий-выносок). Подписи отталкиваются друг от друга, от
 *   колец, от плашки текста, шапки и рейки. Видимыми остаются минимум `min`
 *   (если якорей столько есть); остальные — в списке под заголовком главы.
 */

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface Size {
  w: number;
  h: number;
}
export interface Pt {
  x: number;
  y: number;
}

/** Пересекаются ли прямоугольники (pad — минимальный зазор между ними). */
export function overlaps(a: Rect, b: Rect, pad = 0): boolean {
  return (
    a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad
  );
}

/** Целиком внутри границ (допуск 0,5 px на округления). */
export function inside(a: Rect, b: Rect): boolean {
  const e = 0.5;
  return (
    a.x >= b.x - e && a.y >= b.y - e && a.x + a.w <= b.x + b.w + e && a.y + a.h <= b.y + b.h + e
  );
}

function overlapArea(a: Rect, b: Rect): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/* ---------------- лист 1: прилёт, выноски, размер ---------------- */

/** Порог «дрон долетел и висит» и порог снятия (гистерезис, без мигания на границе). */
export const ARRIVE_HOVER = 0.95;
export const LEAVE_HOVER = 0.85;

/**
 * Показывать ли характеристики дрона (таблица, выноски, размер). Только после конца
 * влёта (introDone) и когда дрон висит (hover ≥ 0,95); снимаются, когда hover
 * падает ниже 0,85 (дрон уходит в маршевый полёт) — между порогами прежнее решение.
 */
export function arrived(prev: boolean, introDone: boolean, hover: number): boolean {
  if (!introDone) return false;
  if (hover >= ARRIVE_HOVER) return true;
  if (hover < LEAVE_HOVER) return false;
  return prev;
}

/** Направление выноски от детали: вверх-влево или вверх-вправо. */
export type LeaderDir = 'left' | 'right';

export interface Leader {
  dot: Pt;
  /** Конец наклонной линии = начало полки. */
  knee: Pt;
  /** Конец полки. */
  end: Pt;
  /** Точка подписи номера (над серединой полки). */
  text: Pt;
  /** Прямоугольник полки с номером — для проверки пересечений. */
  box: Rect;
}

/**
 * Выноска: точка на детали → линия под углом `angle`° к горизонту (30–60) длиной
 * `len` → горизонтальная полка `shelf` px; номер над полкой. Направление — в сторону
 * от центра дрона (выбирается один раз: leaderDir).
 */
export function leaderGeometry(
  pt: Pt,
  dir: LeaderDir,
  o: { len?: number; angle?: number; shelf?: number; textH?: number } = {},
): Leader {
  const len = o.len ?? 56;
  const a = (Math.min(60, Math.max(30, o.angle ?? 50)) * Math.PI) / 180;
  const shelf = o.shelf ?? 28;
  const th = o.textH ?? 22;
  const sx = dir === 'right' ? 1 : -1;
  const knee = { x: pt.x + sx * len * Math.cos(a), y: pt.y - len * Math.sin(a) };
  const end = { x: knee.x + sx * shelf, y: knee.y };
  const x0 = Math.min(knee.x, end.x);
  return {
    dot: pt,
    knee,
    end,
    text: { x: (knee.x + end.x) / 2, y: knee.y - 5 },
    box: { x: x0, y: knee.y - th, w: shelf, h: th + 2 },
  };
}

/** Сторона выноски: деталь левее центра дрона — выноска влево, иначе вправо. */
export function leaderDir(pt: Pt, drone: Rect): LeaderDir {
  return pt.x < drone.x + drone.w / 2 ? 'left' : 'right';
}

export interface Dimension {
  /** Размерная линия. */
  a: Pt;
  b: Pt;
  /** Выносные линии: от детали до точки на 6 px за размерной. */
  extA: [Pt, Pt];
  extB: [Pt, Pt];
  /** Подпись над серединой линии. */
  text: Pt;
}

/**
 * Размерная линия размаха: по краям силуэта дрона, ниже него на `gap` px; выносные
 * линии от уровня крыла `wingY` (точка законцовки) до 6 px за размерной линией.
 */
export function dimensionGeometry(drone: Rect, wingY: number, gap = 28): Dimension {
  const y = drone.y + drone.h + gap;
  const x0 = drone.x;
  const x1 = drone.x + drone.w;
  const top = Math.min(wingY, y - 8);
  return {
    a: { x: x0, y },
    b: { x: x1, y },
    extA: [
      { x: x0, y: top },
      { x: x0, y: y + 6 },
    ],
    extB: [
      { x: x1, y: top },
      { x: x1, y: y + 6 },
    ],
    text: { x: (x0 + x1) / 2, y: y - 6 },
  };
}

/* ---------------- подписи узлов ---------------- */

export interface LabelInput {
  id: string;
  /** Якорь (центр кольца). */
  x: number;
  y: number;
  /** Размер подписи (без кольца). */
  w: number;
  h: number;
}

export interface LabelPlace {
  /** Подпись справа (false — слева, ряд развёрнут). */
  right: boolean;
  /** Сдвиг подписи по вертикали относительно кольца, px. */
  dy: number;
}

export interface LabelOptions {
  obstacles: Rect[];
  bounds: Rect;
  /** Диаметр кольца и зазор кольцо — подпись (CSS: .hotspot gap). */
  ring?: number;
  gap?: number;
  /** Минимальный зазор между подписями. */
  pad?: number;
  /** Сколько подписей показать в любом случае (если якорей столько есть). */
  min?: number;
  /** Прошлые решения по id — пробуются первыми (без дрожания между кадрами). */
  prev?: ReadonlyMap<string, LabelPlace>;
}

export interface LabelResult {
  placed: Map<string, LabelPlace>;
  /** Не поместились — в список под заголовком. */
  overflow: string[];
}

/** Прямоугольник подписи для варианта place. */
export function labelRect(l: LabelInput, p: LabelPlace, ring = 14, gap = 10): Rect {
  const x = p.right ? l.x + ring / 2 + gap : l.x - ring / 2 - gap - l.w;
  return { x, y: l.y - l.h / 2 + p.dy, w: l.w, h: l.h };
}

export function layoutLabels(labels: LabelInput[], o: LabelOptions): LabelResult {
  const ring = o.ring ?? 14;
  const gap = o.gap ?? 10;
  const pad = o.pad ?? 6;
  const min = o.min ?? 2;
  const rings: Rect[] = labels.map((l) => ({
    x: l.x - ring / 2,
    y: l.y - ring / 2,
    w: ring,
    h: ring,
  }));
  const taken: Rect[] = [];
  const placed = new Map<string, LabelPlace>();
  const overflow: LabelInput[] = [];

  const options = (l: LabelInput): LabelPlace[] => {
    const step = l.h + 4;
    const all: LabelPlace[] = [];
    for (const dy of [0, -step, step]) for (const right of [true, false]) all.push({ right, dy });
    const was = o.prev?.get(l.id);
    if (was) all.unshift(was);
    return all;
  };
  const free = (r: Rect, self: number) =>
    inside(r, o.bounds) &&
    o.obstacles.every((b) => !overlaps(r, b, pad)) &&
    taken.every((b) => !overlaps(r, b, pad)) &&
    rings.every((b, i) => i === self || !overlaps(r, b, 2));

  labels.forEach((l, i) => {
    const ok = options(l).find((p) => free(labelRect(l, p, ring, gap), i));
    if (!ok) return void overflow.push(l);
    placed.set(l.id, ok);
    taken.push(labelRect(l, ok, ring, gap));
  });

  // Минимум видимых: доставляем из «лишних» вариант с наименьшим наложением (в окне).
  while (placed.size < min && overflow.length) {
    let bestK = -1;
    let bestP: LabelPlace | null = null;
    let bestCost = Infinity;
    for (let k = 0; k < overflow.length; k++) {
      const l = overflow[k]!;
      for (const p of options(l)) {
        const r = labelRect(l, p, ring, gap);
        if (!inside(r, o.bounds)) continue;
        const cost =
          [...taken, ...o.obstacles].reduce((a, b) => a + overlapArea(r, b), 0) +
          rings.reduce((a, b) => a + overlapArea(r, b), 0);
        if (cost < bestCost) {
          bestCost = cost;
          bestK = k;
          bestP = p;
        }
      }
    }
    if (bestK < 0 || !bestP) break;
    const k = bestK;
    const p = bestP;
    const l = overflow.splice(k, 1)[0]!;
    placed.set(l.id, p);
    taken.push(labelRect(l, p, ring, gap));
  }
  return { placed, overflow: overflow.map((l) => l.id) };
}
