/**
 * Раскладка подписей поверх сцены без пересечений (чистые функции, без DOM —
 * проверяются тестом tests/unit/place.test.ts).
 *
 * - placeChips: чипы характеристик дрона в герое (QA-3 П1-2). Чипы никогда не
 *   заходят в «запретные» прямоугольники (строки имени, плашка героя) и за край
 *   окна; если всем не хватает места — лишние чипы снимаются с конца списка,
 *   пометка «модель временная» остаётся до последнего; не помещается и она —
 *   скрывается всё.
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

/* ---------------- чипы дрона ---------------- */

export interface ChipInput {
  /** Экранный прямоугольник дрона. */
  drone: Rect;
  /** Размеры по порядку важности; если hasNote — последний элемент = пометка. */
  sizes: Size[];
  hasNote: boolean;
  /** Куда нельзя: строки имени, плашка героя и т. п. */
  obstacles: Rect[];
  /** Допустимая область (окно без шапки и полей). */
  bounds: Rect;
  /** column — столбик сбоку от дрона (десктоп, планшет); row — ряд под/над дроном (телефон). */
  mode: 'column' | 'row';
  gap?: number;
  gapToDrone?: number;
  /** Зазор до препятствий. */
  clear?: number;
  /**
   * v7 (ТЗ v3): закреплённая сторона — пробовать только её. Не помещается — чипы
   * скрываются, но на другую сторону не перескакивают (замечание владельца
   * «плашки прыгают слева направо»).
   */
  side?: ChipSide;
}

/** Сторона чипов относительно дрона: столбик слева/справа, ряд (столбик) под/над. */
export type ChipSide = 'left' | 'right' | 'under' | 'over';

/** Позиции левых верхних углов по индексам sizes; null — элемент скрыт. */
export type ChipLayout = (Pt | null)[];

export function placeChips(input: ChipInput): ChipLayout {
  return placeChipsSide(input).layout;
}

/** То же, что placeChips, плюс сторона, на которой чипы поместились (null — нигде). */
export function placeChipsSide(input: ChipInput): { layout: ChipLayout; side: ChipSide | null } {
  const { sizes, hasNote } = input;
  const n = sizes.length;
  const chipCount = hasNote ? n - 1 : n;
  // Сначала все чипы, затем по одному снимаем с конца; пометка — до последнего.
  for (let k = chipCount; k >= 0; k--) {
    const idx = [...Array(k).keys()];
    if (hasNote) idx.push(n - 1);
    if (!idx.length) break;
    const found = tryPlace(input, idx);
    if (found) {
      const out: ChipLayout = Array.from({ length: n }, () => null);
      idx.forEach((i, j) => (out[i] = found.pts[j]!));
      return { layout: out, side: found.side };
    }
  }
  return { layout: Array.from({ length: n }, () => null), side: null };
}

/** Порог «дрон долетел и висит» и порог снятия (гистерезис, без мигания на границе). */
export const ARRIVE_HOVER = 0.95;
export const LEAVE_HOVER = 0.85;

/**
 * v7: показывать ли чипы характеристик. Только после конца влёта (introDone) и
 * когда дрон висит (hover ≥ 0,95); снимаются, когда hover падает ниже 0,85
 * (дрон уходит в маршевый полёт) — между порогами сохраняется прошлое решение.
 */
export function chipsArrived(prev: boolean, introDone: boolean, hover: number): boolean {
  if (!introDone) return false;
  if (hover >= ARRIVE_HOVER) return true;
  if (hover < LEAVE_HOVER) return false;
  return prev;
}

function valid(rects: Rect[], input: ChipInput): boolean {
  const clear = input.clear ?? 16;
  return rects.every(
    (r) => inside(r, input.bounds) && input.obstacles.every((o) => !overlaps(r, o, clear)),
  );
}

/** Кандидаты по Y: у центра дрона, а также сразу под/над каждым препятствием. */
function yCandidates(center: number, size: number, input: ChipInput): number[] {
  const clear = (input.clear ?? 16) + 1;
  const ys = [center - size / 2];
  for (const o of input.obstacles) ys.push(o.y + o.h + clear, o.y - clear - size);
  ys.push(input.bounds.y, input.bounds.y + input.bounds.h - size);
  return ys.sort((a, b) => Math.abs(a + size / 2 - center) - Math.abs(b + size / 2 - center));
}

function tryPlace(input: ChipInput, idx: number[]): { pts: Pt[]; side: ChipSide } | null {
  const { drone, bounds } = input;
  const gap = input.gap ?? 8;
  const toDrone = input.gapToDrone ?? 24;
  const items = idx.map((i) => input.sizes[i]!);
  const cy = drone.y + drone.h / 2;
  const cx = drone.x + drone.w / 2;

  // Столбик: элементы друг под другом; align — край, к которому прижаты.
  const column = (edgeX: number, align: 'right' | 'left' | 'center', top: number): Rect[] => {
    let y = top;
    return items.map((s) => {
      const x = align === 'right' ? edgeX - s.w : align === 'left' ? edgeX : edgeX - s.w / 2;
      const r = { x, y, w: s.w, h: s.h };
      y += s.h + gap;
      return r;
    });
  };
  // Ряд (телефон): чипы в строку, пометка — строкой ниже по центру.
  const row = (top: number): Rect[] => {
    const chips = input.hasNote ? items.slice(0, -1) : items;
    const note = input.hasNote ? items[items.length - 1] : undefined;
    const rowW = chips.reduce((a, s) => a + s.w, 0) + gap * Math.max(0, chips.length - 1);
    const rowH = Math.max(0, ...chips.map((s) => s.h));
    let x = clampX(cx - rowW / 2, rowW, bounds);
    const out = chips.map((s) => {
      const r = { x, y: top, w: s.w, h: s.h };
      x += s.w + gap;
      return r;
    });
    if (note)
      out.push({
        x: clampX(cx - note.w / 2, note.w, bounds),
        y: top + (chips.length ? rowH + gap : 0),
        w: note.w,
        h: note.h,
      });
    return out;
  };

  const colW = Math.max(0, ...items.map((s) => s.w));
  const colH = items.reduce((a, s) => a + s.h, 0) + gap * Math.max(0, items.length - 1);
  const near = (top: number, h: number) => Math.abs(top + h / 2 - cy) <= drone.h / 2 + h / 2 + gap; // столбик рядом с дроном по высоте

  const tries: { side: ChipSide; run: () => Rect[] | null }[] = [];
  if (input.mode === 'column') {
    for (const side of ['left', 'right'] as const) {
      tries.push({
        side,
        run: () => {
          const edge = side === 'left' ? drone.x - toDrone : drone.x + drone.w + toDrone;
          for (const y of yCandidates(cy, colH, input)) {
            if (!near(y, colH)) continue;
            const rects = column(edge, side === 'left' ? 'right' : 'left', y);
            if (valid(rects, input)) return rects;
          }
          return null;
        },
      });
    }
  }
  const rowH = input.mode === 'row' ? row(0).reduce((a, r) => Math.max(a, r.y + r.h), 0) : colH;
  const under = drone.y + drone.h + gap;
  const over = drone.y - gap - rowH;
  for (const [side, top] of [
    ['under', under],
    ['over', over],
  ] as const) {
    tries.push({
      side,
      run: () => {
        const rects =
          input.mode === 'row'
            ? row(top)
            : column(clampX(cx - colW / 2, colW, bounds), 'left', top);
        return valid(rects, input) ? rects : null;
      },
    });
  }
  for (const t of tries) {
    if (input.side && t.side !== input.side) continue;
    const rects = t.run();
    if (rects) return { pts: rects.map((r) => ({ x: r.x, y: r.y })), side: t.side };
  }
  return null;
}

function clampX(x: number, w: number, b: Rect): number {
  return Math.max(b.x, Math.min(x, b.x + b.w - w));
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
