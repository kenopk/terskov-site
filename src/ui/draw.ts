/**
 * Хуки «черчения» (spec §13; полный сценарий — отдел анимации, описание хуков —
 * docs/design/v3/handoff-motion.md). Вёрстка даёт только минимальное появление:
 * - элементы с data-draw="table" | "dim" получают класс is-drawn, когда ≥ 25 %
 *   их высоты (или 25 % окна для высоких) попало в окно — один раз;
 * - html.draw-ready ставится здесь: до этого (и без JS, и если модуль не загрузился)
 *   всё видно сразу, CSS прячет непрорисованное только под html.draw-ready;
 * - мягкий режим («Движение: выключено», системное reduce) — всё сразу is-drawn.
 * Событие draw:in { el } — для отдела анимации (свой сценарий вместо CSS-перехода).
 */
import { motion } from '../motion/env';

export const DRAW_EVENT = 'draw:in';

export function initDraw(): void {
  const html = document.documentElement;
  const els = Array.from(
    document.querySelectorAll<HTMLElement>('[data-draw="table"], [data-draw="dim"]'),
  );
  const mark = (el: HTMLElement) => {
    if (el.classList.contains('is-drawn')) return;
    el.classList.add('is-drawn');
    el.dispatchEvent(new CustomEvent(DRAW_EVENT, { bubbles: true, detail: { el } }));
  };
  if (motion.reduced || typeof IntersectionObserver === 'undefined') {
    els.forEach(mark);
    return;
  }
  // Уже видимые при загрузке — сразу, без перехода (первый экран не мигает).
  const vh = window.innerHeight;
  const rest: HTMLElement[] = [];
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (r.top < vh && r.bottom > 0) el.classList.add('is-drawn');
    else rest.push(el);
  }
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        const r = e.boundingClientRect;
        const need = Math.min(r.height * 0.25, window.innerHeight * 0.25);
        if (e.intersectionRect.height >= need - 1) {
          mark(e.target as HTMLElement);
          io.unobserve(e.target);
        }
      }
    },
    { threshold: [0, 0.1, 0.25, 0.5] },
  );
  rest.forEach((el) => io.observe(el));
  html.classList.add('draw-ready');
  motion.onChange(() => {
    if (motion.reduced) els.forEach(mark);
  });
}
