/**
 * Одометр (motion S8, counter.odometer): каждая цифра — колонка 0–9, колонка
 * прокатывается к значению, старшие разряды позже. Разметка пререндера —
 * <span class="odo" data-odometer="70"><span class="odo__value">70</span>…</span>:
 * без JS и для чтецов это обычный текст. Колонки добавляются визуально рядом
 * (aria-hidden), исходное число прячется только на время показа колонок.
 * Запуск — при входе в окно (IntersectionObserver, один раз). Мягкий режим — без колонок.
 */
import { motion } from './env';
import { counter } from '../../motion-tokens.json';

const C = (counter as { odometer?: { duration?: number; stagger?: number } }).odometer;

export function initOdometers(root: ParentNode = document): void {
  if (motion.reduced) return;
  const els = Array.from(root.querySelectorAll<HTMLElement>('[data-odometer]'));
  if (!els.length) return;
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        roll(e.target as HTMLElement);
      }
    },
    { threshold: 0.6 },
  );
  els.forEach((el) => {
    build(el);
    io.observe(el);
  });
}

function build(el: HTMLElement): void {
  const value = el.querySelector<HTMLElement>('.odo__value');
  const digits = (el.dataset.odometer ?? '').replace(/\D/g, '');
  if (!value || !digits || el.querySelector('.odo__cols')) return;
  const cols = document.createElement('span');
  cols.className = 'odo__cols';
  cols.setAttribute('aria-hidden', 'true');
  for (const d of digits) {
    const col = document.createElement('span');
    col.className = 'odo__col';
    col.dataset.d = d;
    const strip = document.createElement('span');
    strip.className = 'odo__strip';
    // Два круга цифр: колонка успевает «прокатиться», а не просто встать.
    strip.textContent = '0123456789'.repeat(2).split('').join('\n');
    col.append(strip);
    cols.append(col);
  }
  value.before(cols);
  el.classList.add('has-cols');
}

function roll(el: HTMLElement): void {
  const dur = C?.duration ?? 1.1;
  const step = C?.stagger ?? 0.06;
  const cols = Array.from(el.querySelectorAll<HTMLElement>('.odo__col'));
  cols.forEach((col, i) => {
    const d = Number(col.dataset.d ?? 0);
    col.style.setProperty('--odo-dur', `${dur + 0.3}s`);
    // старшие разряды позже (counter.odometer: +0,06 с на разряд)
    col.style.setProperty('--odo-delay', `${(cols.length - 1 - i) * step + 0.05}s`);
    col.style.setProperty('--odo-to', String(10 + d));
  });
  requestAnimationFrame(() => el.classList.add('is-rolling'));
}
