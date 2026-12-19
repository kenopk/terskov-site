/**
 * Точка покоя главы-витрины в DOM (числа и чистая математика — ./page-math):
 * snap, клавиши PageDown/PageUp и переходы по якорю #project-… (QA-3 П2-1, П2-2).
 */
import { isSticky, restOffsetOf } from './page-math';

export { REST, TURN, inTurn } from './page-math';

/** Глава — липкий кадр с прокруткой внутри (десктоп), а не экран ленты/столбца. */
export function isStickyChapter(el: HTMLElement): boolean {
  return el.hasAttribute('data-chapter') && isSticky(el.offsetHeight, window.innerHeight);
}

/** Сколько px от верха главы до её точки покоя (0 — не липкая глава). */
export function restOffset(el: HTMLElement): number {
  if (!el.hasAttribute('data-chapter')) return 0;
  return restOffsetOf(el.offsetHeight, window.innerHeight);
}

/** Верх цели якоря после перехода по #id: scroll-padding-top корня + scroll-margin-top цели. */
export function anchorOffset(el: HTMLElement): number {
  const px = (v: string) => {
    const n = parseFloat(v);
    return Number.isFinite(n) ? n : 0;
  };
  return (
    px(getComputedStyle(document.documentElement).scrollPaddingTop) +
    px(getComputedStyle(el).scrollMarginTop)
  );
}
