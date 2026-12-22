/**
 * Кнопки «Движение: включено / выключено» (шапка и лист-меню «Ещё»; WCAG 2.2.2):
 * aria-pressed="true" — полный режим, "false" — мягкий (всё сразу в конечном виде,
 * сцена без влёта и петель). Выбор запоминается и главнее системной настройки
 * (src/motion/env.ts). Подпись значения показывает CSS по html[data-motion].
 */
import { motion } from '../motion/env';

export function initMotionToggle(): void {
  const btns = document.querySelectorAll<HTMLButtonElement>('[data-motion-toggle]');
  const sync = () =>
    btns.forEach((b) => b.setAttribute('aria-pressed', String(motion.mode === 'full')));
  sync();
  btns.forEach((b) => b.addEventListener('click', () => motion.toggle()));
  motion.onChange(sync);
}
