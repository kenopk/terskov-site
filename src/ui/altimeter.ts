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

export function initAltimeter(): void {
  const root = document.querySelector<HTMLElement>('[data-altimeter]');
  const mark = root?.querySelector<HTMLElement>('[data-altimeter-mark]');
  if (!root || !mark) return;
  const ticks = Array.from(root.querySelectorAll<HTMLElement>('.altimeter__tick'));
  const targets = ticks.map((t) => {
    const id = t.querySelector<HTMLElement>('[data-altimeter-target]')?.dataset.altimeterTarget;
    return id ? document.getElementById(id) : null;
  });

  let max = 1;
  const layout = () => {
    const doc = document.documentElement;
    max = Math.max(1, doc.scrollHeight - window.innerHeight);
    const sy = window.scrollY;
    ticks.forEach((t, i) => {
      const el = targets[i];
      if (!el) return;
      const top = el.getBoundingClientRect().top + sy;
      const at = Math.min(1, Math.max(0, top / max));
      t.style.setProperty('--at', at.toFixed(4));
    });
    move();
  };

  let last = '';
  const move = () => {
    const p = Math.min(1, Math.max(0, window.scrollY / max)).toFixed(4);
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
