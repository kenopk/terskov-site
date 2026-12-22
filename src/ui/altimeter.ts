/**
 * Высотомер в поле подшивки (spec §5, только ≥ 1024 px): вертикальная линия,
 * засечки начала листов (ссылки) и маркер текущей высоты.
 * - Засечка листа стоит на доле документа, где начинается лист (по раскладке:
 *   resize, высота страницы — ResizeObserver); без JS — равномерно (пререндер).
 * - Маркер — доля прокрутки страницы, напрямую от scrollY (без сглаживания:
 *   спецификация — не дольше 100 мс), в мягком режиме тоже напрямую (прыгает).
 * - Засечка текущего листа — класс is-current (линия 2 px --signal), по событию
 *   sheet:change шапки (src/ui/header.ts).
 * Числа высоты — те же, что у сцены (presets.ts → пререндер, envFrame().altitudes).
 */
import { SHEET_EVENT, type SheetChange } from './header';
import { altimeterMarkAt, altimeterTickAt } from './page-math';

export function initAltimeter(): void {
  const root = document.querySelector<HTMLElement>('[data-altimeter]');
  const mark = root?.querySelector<HTMLElement>('[data-altimeter-mark]');
  if (!root || !mark) return;
  const ticks = Array.from(root.querySelectorAll<HTMLElement>('.altimeter__tick'));
  const targets = ticks.map((t) => {
    const id = t.querySelector<HTMLElement>('[data-altimeter-target]')?.dataset.altimeterTarget;
    return id ? document.getElementById(id) : null;
  });

  // QA-8 П2-1: засечки равномерно (по доле документа листы 1–3 слипались вверху —
  // пет-проекты занимают большую часть страницы), маркер — кусочно по листам.
  ticks.forEach((t, i) => t.style.setProperty('--at', altimeterTickAt(i, ticks.length).toFixed(4)));
  let max = 1;
  let tops: number[] = [];
  const layout = () => {
    const doc = document.documentElement;
    max = Math.max(1, doc.scrollHeight - window.innerHeight);
    const sy = window.scrollY;
    // Лист «начался», когда его верх дошёл до шапки (scroll-padding-top, как у якорей).
    const pad = parseFloat(getComputedStyle(doc).scrollPaddingTop) || 0;
    tops = targets.map((el, i) =>
      el ? el.getBoundingClientRect().top + sy - pad : (tops[i - 1] ?? 0),
    );
    last = '';
    move();
  };

  let last = '';
  const move = () => {
    const p = altimeterMarkAt(window.scrollY, tops, max).toFixed(4);
    if (p === last) return;
    last = p;
    mark.style.setProperty('--at', p);
  };

  let queued = false;
  addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        move();
      });
    },
    { passive: true },
  );
  addEventListener('resize', layout, { passive: true });
  if (typeof ResizeObserver !== 'undefined') {
    let t = 0;
    new ResizeObserver(() => {
      clearTimeout(t);
      t = window.setTimeout(layout, 120);
    }).observe(document.body);
  }
  document.addEventListener(SHEET_EVENT, (e) => {
    const { id } = (e as CustomEvent<SheetChange>).detail;
    ticks.forEach((t, i) => t.classList.toggle('is-current', targets[i]?.id === id));
  });
  root.classList.add('is-live');
  layout();
}
