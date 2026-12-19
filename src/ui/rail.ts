/**
 * Рейка глав — «высотомер» (showcase.md §2): отмечает пункт, чья цель содержит
 * середину окна (aria-current="true"), и катит номер «01 / 13». Ссылки — обычные
 * якоря (работают без JS, прокрутку ведёт smooth.ts). Заполнение шкалы — CSS
 * (animation-timeline: scroll(root)); где его нет — --rail-p отсюда.
 */
import { scene } from '../../design-tokens.json';

import { phaseOf } from './page-math';

/**
 * Фаза неба по цели рейки (токены scene.skyPhase): html[data-sky] меняет альфу стекла
 * и CSS-кадр неба без WebGL (слои фаз на .stage__env, src/lib/sky-phases.ts).
 */
const PHASE = ((scene as { skyPhase?: Record<string, string> }).skyPhase ?? {}) as Record<
  string,
  string
>;

export function initRail(): void {
  const rail = document.querySelector<HTMLElement>('[data-rail]');
  if (!rail) return;
  const links = Array.from(rail.querySelectorAll<HTMLAnchorElement>('[data-rail-target]'));
  const now = rail.querySelector<HTMLElement>('[data-rail-now]');
  const items = links
    .map((a) => ({ a, el: document.getElementById(a.dataset.railTarget!) }))
    .filter((x): x is { a: HTMLAnchorElement; el: HTMLElement } => Boolean(x.el));
  if (!items.length) return;
  // Глава лежит внутри секции «Проекты»: проверяем от самых вложенных к внешним.
  const order = [...items].sort((x, y) => (x.el.contains(y.el) ? 1 : y.el.contains(x.el) ? -1 : 0));

  let current = -1;
  const measure = () => {
    const mid = window.innerHeight / 2;
    let hit = order.find(({ el }) => {
      const r = el.getBoundingClientRect();
      return r.top <= mid && r.bottom > mid;
    });
    // Между целями (поля секций): последняя, чей верх выше середины.
    hit ??= [...items].reverse().find(({ el }) => el.getBoundingClientRect().top <= mid);
    const idx = hit ? items.indexOf(hit) : 0;
    const max = document.documentElement.scrollHeight - window.innerHeight;
    rail.style.setProperty('--rail-p', (max > 0 ? window.scrollY / max : 0).toFixed(4));
    if (idx === current) return;
    const phase = phaseOf(items[idx]!.a.dataset.railTarget ?? '', PHASE);
    if (document.documentElement.dataset.sky !== phase)
      document.documentElement.dataset.sky = phase;
    if (current >= 0) items[current]!.a.removeAttribute('aria-current');
    current = idx;
    items[idx]!.a.setAttribute('aria-current', 'true');
    rail.style.setProperty('--rail-i', String(idx));
    if (now) now.textContent = String(idx + 1).padStart(2, '0');
  };
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      measure();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  rail.classList.add('is-ready');
  measure();
}
