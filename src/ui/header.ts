/**
 * Шапка не ложится на крупные заголовки (review-2 №3: «70 %» и «Опыт» уходили под
 * чип «Александр Терсков»).
 *
 * - Прокрутка вниз (дальше полэкрана от верха) — шапка уезжает вверх; прокрутка
 *   вверх на ≥ 24 px, верх страницы, фокус внутри шапки, открытое меню, подсказка
 *   «Анимации» — шапка видна.
 *   Читая вниз, посетитель не видит шапку поверх текста вовсе.
 * - Остановка прокрутки (≥ 200 мс) при видимой шапке: если крупный заголовок
 *   (имя, «70», заголовки секций) пересекает полосу шапки — плавно докручиваем на
 *   меньший сдвиг (≤ 30 % окна), чтобы он встал под шапку с зазором или ушёл за
 *   верх окна; в мягком режиме и при большом сдвиге — шапка прячется, прокрутка
 *   не трогается.
 * - Главы-витрины сюда не входят: у них своя точка покоя (showcase.ts).
 * Математика — page-math.ts (headingNudge, headerHidden), тесты — tests/unit.
 */
import { motion } from '../motion/env';
import { getLenis } from '../motion/smooth';
import { headerHidden, headingNudge, type Span } from './page-math';
import { perfFlag } from '../lib/debug-flags';

const BIG = '.hero__name, .odo, .section-title';
const IDLE_MS = 200;
const STEP = 24;
const NUDGE_MAX = 0.3;
const GAP = 16;

export function initHeader(): void {
  const header = document.querySelector<HTMLElement>('.site-header');
  if (!header) return;
  // ?noheaderfx — шапка неподвижна (замер: без обработчиков прокрутки и докрутки).
  if (perfFlag('noheaderfx')) return;
  const menu = document.querySelector<HTMLElement>('[data-menu]');
  const plates = Array.from(header.querySelectorAll<HTMLElement>('.site-header__plate'));

  let hidden = false;
  let from = window.scrollY;
  let lastY = from;
  let quietUntil = 0;
  let pointerDown = false;

  const menuOpen = () =>
    Boolean(menu && (menu.classList.contains('is-open') || safeMatches(menu, ':popover-open')));
  const pinned = () =>
    menuOpen() ||
    header.matches(':focus-within') ||
    Boolean(header.querySelector('.motion-hint.is-shown'));

  const set = (h: boolean) => {
    if (h && pinned()) h = false;
    if (h === hidden) return;
    hidden = h;
    header.classList.toggle('is-hidden', h);
  };

  /** Полоса шапки в окне (по плашкам: шапка сама — во всю ширину, без фона). */
  const band = (): Span => {
    let top = Infinity;
    let bottom = -Infinity;
    for (const p of plates) {
      const r = p.getBoundingClientRect();
      if (r.height <= 0) continue;
      top = Math.min(top, r.top);
      bottom = Math.max(bottom, r.bottom);
    }
    return Number.isFinite(top) ? { top, bottom } : { top: 0, bottom: 0 };
  };

  const headings = (): Span[] => {
    const vh = window.innerHeight;
    const out: Span[] = [];
    document.querySelectorAll<HTMLElement>(BIG).forEach((el) => {
      if (el.closest('[data-chapter]')) return;
      const r = el.getBoundingClientRect();
      if (r.bottom > 0 && r.top < vh) out.push({ top: r.top, bottom: r.bottom });
    });
    return out;
  };

  const settle = () => {
    if (hidden || pointerDown || performance.now() < quietUntil) return;
    const b = band();
    if (b.bottom <= 0) return;
    const d = headingNudge(headings(), b, window.innerHeight * NUDGE_MAX, GAP);
    if (d === 0) return;
    if (d === null || motion.reduced) return set(true);
    quietUntil = performance.now() + 900;
    const y = Math.max(0, window.scrollY + d);
    const lenis = getLenis();
    if (lenis) lenis.scrollTo(y, { duration: 0.6 });
    else window.scrollTo({ top: y, behavior: 'smooth' });
  };

  let idle = 0;
  let queued = false;
  const onScroll = () => {
    clearTimeout(idle);
    idle = window.setTimeout(settle, IDLE_MS);
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const y = window.scrollY;
      // Смена направления — новая точка отсчёта порога.
      if ((y - lastY) * (lastY - from) < 0) from = lastY;
      lastY = y;
      // Своя докрутка не прячет и не показывает шапку.
      if (performance.now() < quietUntil) return;
      const next = headerHidden(hidden, from, y, { top: window.innerHeight * 0.5, step: STEP });
      if (next !== hidden) {
        set(next);
        from = y;
      }
    });
  };

  window.addEventListener('scroll', onScroll, { passive: true });
  addEventListener('pointerdown', () => (pointerDown = true), { passive: true });
  addEventListener('pointerup', () => (pointerDown = false), { passive: true });
  addEventListener('pointercancel', () => (pointerDown = false), { passive: true });
  header.addEventListener('focusin', () => set(false));
  menu?.addEventListener('toggle', () => menuOpen() && set(false));
  // Курсор у верхнего края окна — шапка возвращается (мышь, не касание).
  addEventListener(
    'pointermove',
    (e) => {
      if (hidden && e.pointerType === 'mouse' && e.clientY < 24) set(false);
    },
    { passive: true },
  );
}

function safeMatches(el: Element, sel: string): boolean {
  try {
    return el.matches(sel);
  } catch {
    return false;
  }
}
