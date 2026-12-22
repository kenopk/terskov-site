/**
 * Магнит (storyboard §8): кнопки-контуры, RU/EN, ссылки профилей смещаются
 * к указателю максимум на 3 px; при уходе возвращаются (settle, 0,5 с).
 * Только pointer: fine, не при reduced-motion. Системный курсор не заменяем.
 */
import { gsap } from './gsap';
import { motion, T } from './env';

export function initMagnet(): void {
  if (!matchMedia('(pointer: fine)').matches) return;
  const max = parseFloat(T.hover.magnetic.max);
  const targets = document.querySelectorAll<HTMLElement>(
    '[data-magnetic], .btn, .lang-switch__item, .contact-row--link .contact-row__value, .motion-toggle',
  );
  targets.forEach((el) => {
    const toX = gsap.quickTo(el, 'x', { duration: 0.35, ease: 'tap' });
    const toY = gsap.quickTo(el, 'y', { duration: 0.35, ease: 'tap' });
    el.addEventListener('pointermove', (e) => {
      if (motion.reduced) return;
      const r = el.getBoundingClientRect();
      const dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
      const dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
      toX(gsap.utils.clamp(-1, 1, dx) * max);
      toY(gsap.utils.clamp(-1, 1, dy) * max);
    });
    el.addEventListener('pointerleave', () => {
      gsap.to(el, {
        x: 0,
        y: 0,
        duration: T.hover.magnetic.returnDuration,
        ease: 'settle',
        overwrite: true,
      });
    });
  });
}
