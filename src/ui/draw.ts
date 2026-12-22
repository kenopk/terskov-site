/**
 * «Черчение» (spec §13, хуки — docs/design/v3/handoff-motion.md). Одно движение:
 * сначала прочерчиваются линии, потом проявляется текст. Анимации — CSS (v3.css,
 * блок «черчение»), здесь только классы и один наблюдатель:
 * - data-draw="table" | "dim" получают is-drawn, когда их верх поднялся выше нижних
 *   10 % окна — один раз; событие draw:in { el }. Прокрученное мимо (якорь, End,
 *   высотомер) — сразу конечный вид. Решение — по getBoundingClientRect элемента
 *   (draw-plan.ts → verdict), а IntersectionObserver смотрит на НЕобрезанную обёртку
 *   и только будит проверку: на самом элементе clip-path inset(0 100% 0 0), и его
 *   пересечение с окном нулевое (QA-10 П1). Страховка — проверка через 300 мс после
 *   остановки прокрутки, на scrollend, hashchange, load и resize;
 * - через totalMs() — is-done: анимация и will-change сняты, остаётся конечный вид;
 * - строки, миниатюры альбома, засечки цепи получают data-draw-row и --i (ступенька);
 * - html.draw-ready ставится здесь последним, после успешной настройки: до него (без
 *   JS, модуль не загрузился, ошибка) всё видно, CSS прячет непрорисованное только под
 *   html.draw-ready[data-motion='full']; ошибка в проверке снимает draw-ready;
 * - рамка листа и разделители шапки рисуются чистым CSS с первой отрисовки (режим
 *   ставит скрипт в <head>), здесь — html.frame-drawn, чтобы не повторять их при
 *   смене режима;
 * - мягкий режим и уже видимое при загрузке — сразу конечный вид (draw-plan.ts).
 */
import { motion } from '../motion/env';
import {
  DONE,
  DRAWN,
  firstPass,
  settle,
  sortByView,
  stepDelay,
  totalMs,
  type DrawKind,
} from './draw-plan';

export const DRAW_EVENT = 'draw:in';

const ROW = 'data-draw-row';
const timers = new WeakMap<HTMLElement, number>();

/** Строки, которые проявляются по очереди: --i на каждой (один раз, без чтения размеров). */
function markRows(el: HTMLElement): number {
  // Рамка вида главы: только подпись «Вид Г» и ось — точки узлов и витрину ведёт сцена.
  let rows = el.matches('.view')
    ? Array.from(el.querySelectorAll<HTMLElement>(':scope > .view__label, :scope > .view__axis'))
    : Array.from(el.querySelectorAll<HTMLElement>('tr, .album__cell, .stamp__right > *'));
  if (!rows.length && !el.matches('.view')) rows = Array.from(el.children) as HTMLElement[];
  rows.forEach((r, i) => {
    r.setAttribute(ROW, '');
    r.style.setProperty('--i', String(Math.min(i, 10)));
  });
  return rows.length;
}

/** Цепь опыта: засечки и размеры по очереди. */
function markChain(el: HTMLElement): void {
  el.querySelectorAll<HTMLElement>('.chain__tick').forEach((t, i) =>
    t.style.setProperty('--i', String(Math.min(i, 10))),
  );
  el.querySelectorAll<HTMLElement>('.chain__dim').forEach((d, i) =>
    d.style.setProperty('--k', String(i)),
  );
}

const kindOf = (el: HTMLElement): DrawKind => (el.dataset.draw === 'dim' ? 'dim' : 'table');
const rowsOf = new WeakMap<HTMLElement, number>();

function finishLater(el: HTMLElement): void {
  window.clearTimeout(timers.get(el));
  const ms = totalMs(kindOf(el), rowsOf.get(el) ?? 1) + 60;
  timers.set(
    el,
    window.setTimeout(() => el.classList.add(DONE), ms),
  );
}

/** Запустить сценарий элемента (вход в кадр или прилёт дрона для таблицы характеристик). */
function play(el: HTMLElement): void {
  if (motion.reduced) {
    settle(el);
    return;
  }
  el.classList.remove(DONE);
  el.classList.add(DRAWN);
  finishLater(el);
}

/**
 * Прорисовать элемент заново один раз (таблица характеристик после прилёта: на
 * первом экране она уже is-done, но скрыта до прилёта). Без draw-ready или в мягком
 * режиме — просто конечный вид.
 */
export function drawIn(el: HTMLElement): void {
  if (!document.documentElement.classList.contains('draw-ready') || motion.reduced) {
    settle(el);
    return;
  }
  if (el.dataset.drawReplayed) return;
  el.dataset.drawReplayed = '1';
  play(el);
}

export function initDraw(): void {
  const html = document.documentElement;
  // Рамка и шапка: CSS-анимация с первой отрисовки (DUR.frame). Когда она закончится
  // (или если её уже нет) — статичная граница того же вида; при включении движения
  // позже рамка не перерисовывается.
  const frameDone = () => html.classList.add('frame-drawn');
  const running = [document.querySelector('.sheet-frame'), document.querySelector('.head')].flatMap(
    (n) => n?.getAnimations?.({ subtree: true }) ?? [],
  );
  if (motion.reduced || !running.length) frameDone();
  else void Promise.all(running.map((a) => a.finished)).then(frameDone, frameDone);

  const els = Array.from(
    document.querySelectorAll<HTMLElement>('[data-draw="table"], [data-draw="dim"]'),
  );
  for (const el of els) {
    if (kindOf(el) === 'dim') markChain(el);
    else rowsOf.set(el, markRows(el));
  }
  const mark = (el: HTMLElement) => {
    if (el.classList.contains(DRAWN)) return;
    play(el);
    el.dispatchEvent(new CustomEvent(DRAW_EVENT, { bubbles: true, detail: { el } }));
  };

  const pending = new Set(
    firstPass(
      els,
      {
        reduced: motion.reduced,
        hasObserver: typeof IntersectionObserver !== 'undefined',
        vh: window.innerHeight,
      },
      (el) => el.getBoundingClientRect(),
    ),
  );
  let stop = () => {};
  // Движение выключили посреди прорисовки — сразу конечный вид у всего.
  motion.onChange(() => {
    if (!motion.reduced) return;
    html.classList.add('frame-drawn');
    els.forEach(settle);
    pending.clear();
    stop();
  });
  if (!pending.size) {
    html.classList.add('draw-ready');
    return;
  }

  // Наблюдаем обёртку без clip-path: ближайший предок, который сам не прячется.
  const wrapOf = (el: HTMLElement): Element => {
    let w: HTMLElement | null = el.parentElement;
    while (w?.matches('[data-draw="table"], [data-draw="dim"]')) w = w.parentElement;
    return w ?? el;
  };
  let io: IntersectionObserver | null = null;
  let raf = 0;
  let idle = 0;
  let tick = 0;
  const off: Array<() => void> = [];
  const listen = (t: EventTarget, type: string, fn: () => void) => {
    t.addEventListener(type, fn, { passive: true });
    off.push(() => t.removeEventListener(type, fn));
  };
  stop = () => {
    io?.disconnect();
    io = null;
    cancelAnimationFrame(raf);
    window.clearTimeout(idle);
    window.clearTimeout(tick);
    off.splice(0).forEach((f) => f());
  };
  /** Аварийно: показать всё как без скрипта. */
  const bail = (err: unknown) => {
    console.error('[draw]', err);
    stop();
    html.classList.remove('draw-ready');
  };

  const sweep = () => {
    raf = 0;
    if (!pending.size || motion.reduced) return;
    try {
      // Сначала все чтения, потом записи классов — один пересчёт раскладки.
      const v = sortByView(pending, window.innerHeight, (el) => el.getBoundingClientRect());
      for (const el of v.settle) {
        pending.delete(el);
        settle(el);
      }
      for (const el of v.play) {
        pending.delete(el);
        mark(el);
      }
      if (!pending.size) stop();
    } catch (err) {
      bail(err);
    }
  };
  const soon = () => {
    if (!raf) raf = requestAnimationFrame(sweep);
  };
  // Страховка: прокрутка остановилась (≈ 300 мс тишины) — проверить всё.
  const later = (ms = 300) => {
    window.clearTimeout(idle);
    idle = window.setTimeout(sweep, ms);
  };

  try {
    io = new IntersectionObserver(soon, {
      rootMargin: '0px 0px 15% 0px',
      threshold: [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1],
    });
    const wraps = new Set(Array.from(pending, wrapOf));
    wraps.forEach((w) => io!.observe(w));
    // Во время прокрутки — не чаще раза в 120 мс (обёртка-лист может быть выше окна,
    // и её доля пересечения долго не меняется), после остановки — ещё раз.
    listen(window, 'scroll', () => {
      later();
      if (!tick)
        tick = window.setTimeout(() => {
          tick = 0;
          soon();
        }, 120);
    });
    listen(window, 'scrollend', sweep);
    listen(window, 'resize', () => later());
    listen(window, 'load', () => later(0));
    // Переход по якорю (высотомер, ссылка #education): сразу и после плавной прокрутки.
    listen(window, 'hashchange', () => {
      soon();
      later();
    });
  } catch (err) {
    // Нет наблюдателя или он упал — без анимации, всё сразу видно.
    console.error('[draw]', err);
    stop();
    pending.forEach(settle);
    pending.clear();
  }
  html.classList.add('draw-ready');
  // Прямая ссылка с #якорем: браузер может докрутить уже после запуска модуля.
  later();
}

/** Ступенька для кода вне CSS (выноски): та же, что у строк. */
export { stepDelay };
