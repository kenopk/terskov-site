/**
 * Параллакс фото-слоёв (storyboard §5) и уход имени героя.
 * Сдвиги — motion-tokens: небо −3vh за всю страницу, холм −9vh за время
 * героя. Холм движется только вверх относительно неба (под гребнем — заливка
 * неба, concept §11). Имя лежит над холмом (концепт «Правки после КТ2», К3):
 * при прокрутке героя оно уходит вверх вместе с небом и гаснет к 40 %
 * (motion-tokens → text.heroNameExit); ход «холм закрывает имя» отменён.
 * Выключено при reduced-motion/паузе и на телефоне.
 */
import { gsap, ScrollTrigger } from './gsap';
import { motion, T } from './env';

let triggers: ScrollTrigger[] = [];

const vh = (token: string) => (parseFloat(token) / 100) * window.innerHeight;

export function initParallax(): void {
  killParallax();
  if (motion.reduced || motion.mobile) return;
  const sky = document.querySelector<HTMLElement>('.stage__layer--sky');
  const hill = document.querySelector<HTMLElement>('.stage__layer--hill');
  const hero = document.getElementById('hero');
  // Двигается сам заголовок, а не .hero__name-box: на коробке висит data-scene-avoid,
  // и сцена должна мерить её без сдвига прокрутки (src/scene/index.ts → avoidRects).
  const name = document.querySelector<HTMLElement>('.hero__name');

  if (sky) {
    triggers.push(
      ScrollTrigger.create({
        start: 0,
        end: 'max',
        scrub: true,
        animation: gsap.fromTo(
          sky,
          { y: 0 },
          { y: () => vh(T.distance.parallaxSky), ease: 'none', paused: true },
        ),
        invalidateOnRefresh: true,
      }),
    );
  }
  if (hill && hero) {
    triggers.push(
      ScrollTrigger.create({
        trigger: hero,
        start: 'top top',
        end: 'bottom top',
        scrub: true,
        animation: gsap.fromTo(
          hill,
          { y: 0 },
          { y: () => vh(T.distance.parallaxHill), ease: 'none', paused: true },
        ),
        invalidateOnRefresh: true,
      }),
    );
  }
  if (name && hero) {
    // Имя движется со скоростью неба: в потоке оно ушло бы на всю прокрутку,
    // поэтому сдвиг = прокрутка + сдвиг неба (небо: parallaxSky за всю страницу).
    const exit = T.text.heroNameExit;
    const skyPerPx = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      return max > 0 ? vh(T.distance.parallaxSky) / max : 0;
    };
    const tl = gsap
      .timeline({ paused: true })
      .fromTo(
        name,
        { y: 0 },
        { y: () => hero.offsetHeight * (1 + skyPerPx()), ease: 'none', duration: 1 },
        0,
      )
      .fromTo(
        name,
        { opacity: 1 },
        // immediateRender: false — не ставить opacity: 1 до входа героя (CSS прячет имя до intro-ready).
        { opacity: 0, ease: 'none', duration: exit.fadeTo - exit.fadeFrom, immediateRender: false },
        exit.fadeFrom,
      );
    triggers.push(
      ScrollTrigger.create({
        trigger: hero,
        start: 'top top',
        end: 'bottom top',
        scrub: true,
        animation: tl,
        invalidateOnRefresh: true,
      }),
    );
  }
}

export function killParallax(): void {
  triggers.forEach((t) => t.kill());
  triggers = [];
  gsap.set('.stage__layer--sky, .stage__layer--hill, .hero__name', {
    clearProps: 'transform,opacity',
  });
}
