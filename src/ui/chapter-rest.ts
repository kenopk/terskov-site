/**
 * Точка покоя главы-витрины: прогресс, на котором модель раскрыта и видны все
 * подписи (= PHASES.rest в src/scene/showcase-math.ts). Используется для snap,
 * клавиш PageDown/PageUp и переходов по якорю #project-… (QA-3 П2-1, П2-2).
 */
export const REST = 0.55;

/**
 * Фаза поворота главы (= PHASES.turn в src/scene/showcase-math.ts): модель
 * делает полный оборот — подписи узлов в это время не показываются.
 */
export const TURN: readonly [number, number] = [0.15, 0.4];
export const inTurn = (p: number): boolean => p >= TURN[0] && p < TURN[1];

/** Глава — липкий кадр с прокруткой внутри (десктоп), а не экран ленты/столбца. */
export function isStickyChapter(el: HTMLElement): boolean {
  return el.hasAttribute('data-chapter') && el.offsetHeight > window.innerHeight * 1.2;
}

/** Сколько px от верха главы до её точки покоя (0 — не липкая глава). */
export function restOffset(el: HTMLElement): number {
  if (!isStickyChapter(el)) return 0;
  return Math.round(REST * (el.offsetHeight - window.innerHeight));
}
