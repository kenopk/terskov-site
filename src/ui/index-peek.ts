/**
 * Индекс «Все проекты коротко»: постер модели при наведении или фокусе на строку
 * (review-2 №6). Один кадр на индекс (.pindex__peek, position: fixed) — двигается
 * только transform и opacity, вёрстка не сдвигается.
 *
 * - Мышь: кадр идёт за курсором справа от него (у правого края окна — слева),
 *   в полном режиме — с мягкой инерцией, в мягком — сразу на месте.
 * - Клавиатура: фокус в строке — кадр у правого края окна, по центру строки.
 * - Касания и устройства без наведения — кадра нет (описание и так в строке).
 * - Постеры — те же webp, что у глав (assets/models/projects/poster): грузятся при
 *   первом наведении на индекс, не при загрузке страницы.
 */
import { motion } from '../motion/env';

const OFFSET = 28;
const EDGE = 16;
const EASE = 0.22;

export function initIndexPeek(): void {
  const fine = matchMedia('(hover: hover) and (pointer: fine)');
  document.querySelectorAll<HTMLElement>('[data-pindex]').forEach((root) => {
    const box = root.querySelector<HTMLElement>('[data-pindex-peek]');
    const img = box?.querySelector<HTMLImageElement>('img');
    if (!box || !img) return;
    const rows = Array.from(root.querySelectorAll<HTMLElement>('.prow[data-poster]'));
    if (!rows.length) return;
    // Лист — контейнер запросов (container-type = layout containment): внутри него
    // position: fixed отсчитывался бы от листа. Кадр живёт прямо в body.
    document.body.append(box);

    let warmed = false;
    const warm = () => {
      if (warmed) return;
      warmed = true;
      for (const r of rows) new Image().src = r.dataset.poster!;
    };

    let current: HTMLElement | null = null;
    let x = 0;
    let y = 0;
    let tx = 0;
    let ty = 0;
    let raf = 0;
    // Размер кадра читается один раз (и после resize): offsetWidth после записи
    // transform в tick заставлял пересчитывать раскладку на каждом pointermove.
    let sized: { w: number; h: number } | null = null;
    const size = () => (sized ??= { w: box.offsetWidth, h: box.offsetHeight });
    addEventListener('resize', () => (sized = null), { passive: true });

    let painted = '';
    const paint = () => {
      const t = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      if (t === painted) return;
      painted = t;
      box.style.transform = t;
    };
    const tick = () => {
      raf = 0;
      x += (tx - x) * EASE;
      y += (ty - y) * EASE;
      if (Math.abs(tx - x) < 0.3 && Math.abs(ty - y) < 0.3) {
        x = tx;
        y = ty;
      } else raf = requestAnimationFrame(tick);
      paint();
    };
    const moveTo = (nx: number, ny: number, jump: boolean) => {
      tx = nx;
      ty = ny;
      if (jump || motion.reduced) {
        x = tx;
        y = ty;
        paint();
        return;
      }
      if (!raf) raf = requestAnimationFrame(tick);
    };

    /** Кадр у курсора: справа от него, у края окна — слева; по вертикали в окне. */
    const atPointer = (cx: number, cy: number, jump: boolean) => {
      const { w, h } = size();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let nx = cx + OFFSET;
      if (nx + w > vw - EDGE) nx = cx - OFFSET - w;
      const ny = Math.min(Math.max(cy - h / 2, EDGE), vh - h - EDGE);
      moveTo(Math.max(EDGE, nx), ny, jump);
    };
    /** Кадр для фокуса: у правого края окна, по центру строки. */
    const atRow = (row: HTMLElement) => {
      const { w, h } = size();
      const r = row.getBoundingClientRect();
      const vh = window.innerHeight;
      const nx = window.innerWidth - w - Math.max(EDGE, window.innerWidth * 0.06);
      const ny = Math.min(Math.max(r.top + r.height / 2 - h / 2, EDGE), vh - h - EDGE);
      moveTo(nx, ny, true);
    };

    const show = (row: HTMLElement | null) => {
      if (row === current) return;
      current = row;
      if (!row) {
        box.classList.remove('is-on');
        return;
      }
      const src = row.dataset.poster!;
      if (img.getAttribute('src') !== src) {
        box.classList.remove('is-ready');
        img.src = src;
        if (img.complete) box.classList.add('is-ready');
        else img.addEventListener('load', () => box.classList.add('is-ready'), { once: true });
      }
      box.classList.add('is-on');
    };

    const isMouse = (e: PointerEvent) =>
      (e.pointerType === 'mouse' || e.pointerType === 'pen') && fine.matches;
    const keyboardFocus = (row: HTMLElement) => {
      try {
        return Boolean(row.querySelector(':focus-visible'));
      } catch {
        return false;
      }
    };
    rows.forEach((row) => {
      const enter = (e: PointerEvent) => {
        if (!isMouse(e)) return;
        warm();
        const jump = !current; // из пустоты — сразу у курсора, между строками — плавно
        show(row);
        atPointer(e.clientX, e.clientY, jump);
      };
      row.addEventListener('pointerenter', enter);
      row.addEventListener('pointermove', (e) => {
        if (current !== row) enter(e);
        else atPointer(e.clientX, e.clientY, false);
      });
      row.addEventListener('focusin', () => {
        if (!fine.matches || !keyboardFocus(row)) return;
        warm();
        show(row);
        atRow(row);
      });
    });
    root.addEventListener('pointerleave', () => show(null));
    root.addEventListener('focusout', (e) => {
      if (!root.contains(e.relatedTarget as Node | null)) show(null);
    });
    // Прокрутка уводит строку из-под курсора — кадр гаснет до следующего движения.
    window.addEventListener('scroll', () => current && show(null), { passive: true });
  });
}
