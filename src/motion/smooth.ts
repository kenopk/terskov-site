/**
 * Плавная прокрутка Lenis (storyboard §10): свой rAF (autoRaf). Не создаётся при
 * мягком режиме («Движение: выключено», системное reduce) и на телефоне.
 */
import Lenis from 'lenis';
import { motion, T } from './env';
import { restOffset } from '../ui/chapter-rest';

let lenis: Lenis | null = null;

export function getLenis(): Lenis | null {
  return lenis;
}

export function startSmooth(): void {
  if (lenis || motion.reduced || motion.mobile) return;
  const o = T.scroll.lenis;
  lenis = new Lenis({
    lerp: o.lerp,
    smoothWheel: o.smoothWheel,
    wheelMultiplier: o.wheelMultiplier,
    touchMultiplier: o.touchMultiplier,
    syncTouch: o.syncTouch,
    autoRaf: true,
    anchors: false, // якоря ведём сами: длительность по расстоянию (storyboard §6)
    stopInertiaOnNavigate: o.stopInertiaOnNavigate,
  });
}

export function stopSmooth(): void {
  if (!lenis) return;
  lenis.destroy();
  lenis = null;
}

/**
 * Прокрутка к элементу: 0,9 с + 0,15 с на экран расстояния, 0,9…2,2 с, кривая glide.
 * Глава-витрина — сразу к точке покоя (модель в кадре и раскрыта), а не к верху
 * главы, где модели ещё нет и висел бы постер (QA-3 П2-2).
 */
export function scrollToTarget(target: HTMLElement, onDone?: () => void): void {
  // Явная прокрутка (Lenis и window.scrollTo с top) scroll-padding-top не учитывает:
  // заголовок листа уходил под шапку (QA-8 П3-1). Главе — точка покоя, без поля.
  const rest = restOffset(target);
  const pad = rest
    ? 0
    : parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
  const top = target.getBoundingClientRect().top + rest - pad;
  if (!lenis || motion.reduced) {
    window.scrollTo({ top: window.scrollY + top, behavior: motion.reduced ? 'auto' : 'smooth' });
    onDone?.();
    return;
  }
  const s = T.scroll.scrollTo;
  const screens = Math.abs(top) / window.innerHeight;
  const duration = Math.min(
    s.durationMax,
    Math.max(s.durationMin, 0.9 + s.durationPerViewport * screens),
  );
  const [x1, y1, x2, y2] = T.easing.glide.cubicBezier as [number, number, number, number];
  lenis.scrollTo(window.scrollY + top, {
    duration,
    easing: bezier(x1, y1, x2, y2),
    onComplete: () => onDone?.(),
  });
}

/** Кубическая Безье → функция t∈[0,1] (для Lenis, которому нужен JS-easing). */
function bezier(x1: number, y1: number, x2: number, y2: number): (t: number) => number {
  const cx = 3 * x1,
    bx = 3 * (x2 - x1) - cx,
    ax = 1 - cx - bx;
  const cy = 3 * y1,
    by = 3 * (y2 - y1) - cy,
    ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x) => {
    let t = x;
    for (let i = 0; i < 6; i++) {
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= (sx(t) - x) / d;
    }
    return sy(Math.min(1, Math.max(0, t)));
  };
}

/** Клики по внутренним якорям (#projects) — через scrollToTarget; фокус переносится в цель. */
export function initAnchors(): void {
  document.addEventListener('click', (ev) => {
    if (
      ev.defaultPrevented ||
      ev.button !== 0 ||
      ev.metaKey ||
      ev.ctrlKey ||
      ev.shiftKey ||
      ev.altKey
    )
      return;
    const a = (ev.target as Element | null)?.closest<HTMLAnchorElement>('a[href^="#"]');
    if (!a) return;
    const id = a.getAttribute('href')!.slice(1);
    const target = id ? document.getElementById(id) : null;
    if (!target) return;
    ev.preventDefault();
    scrollToTarget(target, () => {
      if (
        !target.hasAttribute('tabindex') &&
        !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(target.tagName)
      )
        target.setAttribute('tabindex', '-1');
      target.focus({ preventScroll: true });
    });
    // После прокрутки и в try: в песочнице смена адреса бросает SecurityError (QA П2-1).
    try {
      history.replaceState(null, '', `#${id}`);
    } catch {
      /* адрес не меняем */
    }
  });
}
