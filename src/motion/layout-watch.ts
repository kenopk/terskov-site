/**
 * Пересчёт ScrollTrigger при изменении высоты страницы (QA-3 П1-1).
 *
 * Старты появлений («top 82%») считаются по положению элементов. Если после
 * этого страница выросла или сжалась (шрифты, постеры глав, модели, индекс
 * проектов, смена языка), старты нижних секций уезжают — «Контакты» не
 * проявлялись совсем, «Навыки»/«Опыт» — с опозданием. Здесь: ResizeObserver на
 * body (меняется высота — refresh), плюс загрузка шрифтов, окна, моделей глав
 * и картинок; всё сводится в один refresh через 150 мс тишины.
 */
import { ScrollTrigger } from './gsap';
import { SCENE_EVENTS } from '../scene-api';

const QUIET_MS = 150;
let started = false;

export function watchLayout(): void {
  if (started || typeof ResizeObserver === 'undefined') return;
  started = true;
  let timer = 0;
  const refresh = () => {
    clearTimeout(timer);
    timer = window.setTimeout(() => ScrollTrigger.refresh(), QUIET_MS);
  };
  let height = document.body.scrollHeight;
  new ResizeObserver(() => {
    const h = document.body.scrollHeight;
    if (Math.abs(h - height) < 1) return;
    height = h;
    refresh();
  }).observe(document.body);
  void document.fonts?.ready.then(refresh);
  addEventListener('load', refresh, { once: true });
  // Модель главы показана, картинки (постеры, кадр дрона) догрузились.
  document.addEventListener(SCENE_EVENTS.projectReady, refresh);
  document.querySelectorAll<HTMLImageElement>('main img').forEach((img) => {
    if (!img.complete) img.addEventListener('load', refresh, { once: true });
  });
  refresh();
}
