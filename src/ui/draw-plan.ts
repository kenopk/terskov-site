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

/** Длительности сценария, мс (должны совпадать с v3.css, блок «черчение»). */
export const DUR = {
  /** Рамка листа и разделители шапки, при первой загрузке. */
  frame: 600,
  /** Контур и линии таблицы (clip-path слева направо). */
  sweep: 420,
  /** Текст строки / миниатюра (opacity). */
  text: 260,
  /** Текст начинается, когда линии почти прочерчены. */
  textDelay: 300,
  /** Размерная линия цепи: от середины к стрелкам. */
  dim: 500,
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

/** Сколько длится сценарий элемента целиком (по нему снимается анимация и will-change). */
export function totalMs(kind: DrawKind, rows: number): number {
  const lastText = DUR.textDelay + stepDelay(Math.max(0, rows - 1)) + DUR.text;
  // Цепь: линия с 300 мс (+40 у второго размера), подписи с 720 мс (+40).
  if (kind === 'dim') return Math.max(DUR.sweep, 300 + 40 + DUR.dim, 720 + 40 + DUR.text);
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

/**
 * Первый проход при запуске. Мягкий режим или нет наблюдателя — всё сразу конечным
 * видом. Иначе уже видимое на первом экране тоже сразу (контент был на экране до
 * скрипта — прятать и рисовать заново значит мигнуть); остальное ждёт входа в кадр.
 * Чтение размеров — один раз здесь, не в кадре.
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
    if (r.top < env.vh && r.bottom > 0) settle(el);
    else rest.push(el);
  }
  return rest;
}
