/**
 * Чистая часть «черчения» (без DOM): кого рисовать сразу конечным видом, кого ждать
 * у края окна, ступенька и длительность сценария. Проверяется tests/unit/draw.test.ts.
 * Сценарий и классы — src/ui/draw.ts, анимации — src/styles/v3.css («черчение»).
 */

/** Конечный вид: прорисовано и анимация снята (will-change тоже). */
export const DRAWN = 'is-drawn';
export const DONE = 'is-done';

/** Ступенька между строками / миниатюрами, мс (spec §13: ≤ 40). */
export const STEP_MS = 30;
/** После скольких строк ступенька перестаёт расти (длинные таблицы не тянутся). */
export const STEP_CAP = 10;

/**
 * Длительности сценария, мс (должны совпадать с v3.css, блок «черчение»; сверку
 * держит tests/unit/draw.test.ts). Линии — 600–900 мс, чтобы прорисовку было видно
 * глазом; последняя строка начинает проявляться не позже чем через 1 с.
 */
export const DUR = {
  /** Рамка листа и разделители шапки, при первой загрузке. */
  frame: 600,
  /** Контур и линии таблицы (clip-path слева направо). */
  sweep: 760,
  /** Текст строки / миниатюра (opacity). */
  text: 300,
  /** Текст начинается, когда линии прочерчены больше чем наполовину. */
  textDelay: 440,
  /** Размерная линия цепи: от середины к стрелкам. */
  dim: 700,
  /** Подписи цепи (должность, длительность) — после линий. */
  dimText: 640,
  /** Выноска: точка → линия → полка → номер. */
  leader: 300,
  /** Окно документа: открытие / закрытие. */
  dialog: 200,
  /** Смена документа в окне. */
  swap: 120,
} as const;

export type DrawKind = 'table' | 'dim';

/** Ступенька для i-й строки, мс: 0, 30, 60 … не больше STEP_CAP ступенек. */
export function stepDelay(i: number): number {
  return Math.min(Math.max(0, Math.floor(i)), STEP_CAP) * STEP_MS;
}

/** Когда i-я строка начинает проявляться, мс от начала сценария. */
export function rowDelay(i: number): number {
  return DUR.textDelay + stepDelay(i);
}

/** Сколько длится сценарий элемента целиком (по нему снимается анимация и will-change). */
export function totalMs(kind: DrawKind, rows: number): number {
  const lastText = rowDelay(Math.max(0, rows - 1)) + DUR.text;
  // Цепь: ось с 80 мс, линия с 300 мс (+40 у второго размера), подписи с dimText (+40).
  if (kind === 'dim')
    return Math.max(80 + DUR.sweep, 300 + 40 + DUR.dim, DUR.dimText + 40 + DUR.text);
  return Math.max(DUR.sweep, lastText);
}

export interface ClassTarget {
  classList: {
    add(...t: string[]): void;
    contains(t: string): boolean;
  };
}

/** Сразу конечный вид, без анимации. */
export function settle(el: ClassTarget): void {
  el.classList.add(DRAWN, DONE);
}

export interface FirstPassEnv {
  /** Мягкий режим: «Движение: выключено», ?motion=soft или системное reduce. */
  reduced: boolean;
  /** Есть IntersectionObserver. */
  hasObserver: boolean;
  /** Высота окна. */
  vh: number;
}

/** Доля окна снизу, которую элемент должен пересечь, чтобы начать рисоваться. */
export const ENTER = 0.1;

/**
 * Что делать с непрорисованным элементом по его прямоугольнику (getBoundingClientRect —
 * clip-path на него не влияет):
 * - settle — весь выше окна (прокручен мимо, прыжок по якорю/End) или нулевого
 *   размера (скрыт на этой ширине): сразу конечный вид, рисовать некому смотреть;
 * - play — верх выше нижних 10 % окна: рисуем;
 * - wait — ещё ниже окна.
 */
export type Verdict = 'settle' | 'play' | 'wait';
export function verdict(r: { top: number; bottom: number }, vh: number): Verdict {
  if (r.bottom <= 0) return 'settle';
  if (r.top < vh * (1 - ENTER)) return 'play';
  return 'wait';
}

/** Разложить элементы по вердиктам (один проход чтений, потом записи). */
export function sortByView<T>(
  els: Iterable<T>,
  vh: number,
  rectOf: (el: T) => { top: number; bottom: number },
): Record<Verdict, T[]> {
  const out: Record<Verdict, T[]> = { settle: [], play: [], wait: [] };
  for (const el of els) out[verdict(rectOf(el), vh)].push(el);
  return out;
}

/**
 * Первый проход при запуске. Мягкий режим или нет наблюдателя — всё сразу конечным
 * видом. Иначе всё, что уже в окне или выше него (загрузка с #якорем, восстановленная
 * прокрутка), тоже сразу: контент был на экране до скрипта — прятать и рисовать заново
 * значит мигнуть. Остальное ждёт входа в кадр. Чтение размеров — один раз здесь.
 */
export function firstPass<T extends ClassTarget>(
  els: readonly T[],
  env: FirstPassEnv,
  rectOf: (el: T) => { top: number; bottom: number },
): T[] {
  if (env.reduced || !env.hasObserver) {
    els.forEach(settle);
    return [];
  }
  const rest: T[] = [];
  for (const el of els) {
    const r = rectOf(el);
    if (r.top < env.vh) settle(el);
    else rest.push(el);
  }
  return rest;
}
