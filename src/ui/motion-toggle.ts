/**
 * Кнопка «Анимации» в шапке (system-v2.md §3; WCAG 2.2.2): aria-pressed="true"
 * — полные анимации, "false" — мягкий режим. Выбор запоминается и главнее
 * системной настройки. Разовая подсказка: если мягкий режим включён системой
 * (пользователь не выбирал), через motionModes.hint.delay рядом с кнопкой
 * появляется плашка «Анимации уменьшены… [Включить полные]»; закрывается
 * крестиком, Esc или действием и больше не показывается (site.motionHint).
 */
import { motion, MOTION_HINT_KEY } from '../motion/env';
import { motionModes } from '../../motion-tokens.json';

function hintSeen(): boolean {
  try {
    return localStorage.getItem(MOTION_HINT_KEY) === 'seen';
  } catch {
    return false;
  }
}

function markHintSeen(): void {
  try {
    localStorage.setItem(MOTION_HINT_KEY, 'seen');
  } catch {
    /* песочница: подсказка вернётся при перезагрузке */
  }
}

export function initMotionToggle(): void {
  const btns = document.querySelectorAll<HTMLButtonElement>('[data-motion-toggle]');
  const sync = () =>
    btns.forEach((b) => b.setAttribute('aria-pressed', String(motion.mode === 'full')));
  sync();
  btns.forEach((b) => b.addEventListener('click', () => motion.toggle()));
  motion.onChange(sync);
  initHint();
}

function initHint(): void {
  const hint = document.querySelector<HTMLElement>('[data-motion-hint]');
  if (!hint) return;
  const eligible = () => motion.mode === 'soft' && motion.source === 'system' && !hintSeen();
  let timer = 0;

  const close = (seen: boolean) => {
    window.clearTimeout(timer);
    if (seen) markHintSeen();
    if (hint.hidden) return;
    hint.classList.remove('is-shown');
    hint.hidden = true;
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') close(true);
  };
  const show = () => {
    if (!eligible()) return;
    hint.hidden = false;
    hint.setAttribute('role', 'status');
    requestAnimationFrame(() => hint.classList.add('is-shown'));
    document.addEventListener('keydown', onKey);
  };
  const schedule = () => {
    window.clearTimeout(timer);
    if (eligible()) timer = window.setTimeout(show, motionModes.hint.delay * 1000);
    else close(false);
  };

  hint.querySelector('[data-motion-hint-action]')?.addEventListener('click', () => {
    close(true);
    motion.setMode('full');
  });
  hint.querySelector('[data-motion-hint-close]')?.addEventListener('click', () => close(true));
  // Пользователь сам нажал «Анимации» — подсказка больше не нужна.
  motion.onChange(() => {
    if (motion.source === 'user') close(true);
    else schedule();
  });
  schedule();
}
