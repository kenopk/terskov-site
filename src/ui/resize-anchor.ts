/**
 * Якорь прокрутки при изменении размера окна (QA-4 П2-3, кадры c06, c09).
 *
 * Высота глав — 170 svh: после resize прежний scrollY указывает в другое место
 * (кадр между главами, «Контакты» → ter-1).
 * Здесь: якорь (глава и её прогресс / блок и доля на середине окна, ./page-math)
 * запоминается по прокрутке, пока размер окна не меняется; после resize и тишины —
 * та же глава в том же прогрессе (в покое — ровно в точке покоя), Lenis
 * пересчитывается, слушатели получают событие page:relayout (сцене — зоны героя).
 */
import { getLenis } from '../motion/smooth';
import { captureAnchor, restoreY, type Block, type ScrollAnchor } from './page-math';

/** Тишина после последнего resize, мс. */
const QUIET_MS = 260;
export const RELAYOUT_EVENT = 'page:relayout';

export function initResizeAnchor(): void {
  const els = [
    ...document.querySelectorAll<HTMLElement>('[data-chapter]'),
    ...document.querySelectorAll<HTMLElement>('#projects-index'),
    ...document.querySelectorAll<HTMLElement>('[data-section]'),
  ];
  if (!els.length) return;

  /** Блоки в координатах документа. */
  const blocks = (): Block[] =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      const chapter = el.hasAttribute('data-chapter');
      return { id: el.id, top: window.scrollY + r.top, height: r.height, chapter };
    });

  let size = { w: window.innerWidth, h: window.innerHeight };
  let anchor: ScrollAnchor = captureAnchor(blocks(), window.scrollY, size.h);
  let restoring = false;

  const sameSize = () => window.innerWidth === size.w && window.innerHeight === size.h;
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      // Прокрутка от самого resize (браузер обрезал scrollY) якорь не перезаписывает.
      if (restoring || !sameSize()) return;
      anchor = captureAnchor(blocks(), window.scrollY, size.h);
    });
  };
  addEventListener('scroll', onScroll, { passive: true });

  let timer = 0;
  addEventListener(
    'resize',
    () => {
      clearTimeout(timer);
      timer = window.setTimeout(restore, QUIET_MS);
    },
    { passive: true },
  );

  function restore(): void {
    if (sameSize()) return; // только полосы прокрутки/мобильная панель — не трогаем
    restoring = true;
    size = { w: window.innerWidth, h: window.innerHeight };
    const lenis = getLenis();
    lenis?.resize();
    const list = blocks();
    const maxY = document.documentElement.scrollHeight - size.h;
    const y = restoreY(anchor, list, size.h, maxY);
    if (y !== null && Math.abs(y - window.scrollY) > 1) {
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo(0, y);
    }
    document.dispatchEvent(new CustomEvent(RELAYOUT_EVENT));
    requestAnimationFrame(() => {
      restoring = false;
      anchor = captureAnchor(blocks(), window.scrollY, size.h);
      // Пересчёт глав, высотомера и сцены по новой позиции.
      dispatchEvent(new Event('scroll'));
    });
  }
}
