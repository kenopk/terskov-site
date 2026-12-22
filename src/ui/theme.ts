/**
 * Тема по местному времени (spec §12): светлая «ватман» 07:00–18:59 по часам
 * устройства, тёмная «синька» иначе. Первую тему ставит скрипт в <head> до первой
 * отрисовки (src/prerender/layout.ts → HEAD_SCRIPT): ?theme → выбор кнопкой
 * (localStorage site.theme) → часы. Здесь:
 * - кнопки «Тема» (шапка и лист-меню «Ещё»): переключают и запоминают выбор;
 * - при теме по часам — проверка раз в минуту и на visibilitychange (граница часа);
 * - meta theme-color = --paper темы; сцене — SceneHandle.setTheme (через onTheme);
 * - смена цвета 600 мс только у шапки, подвала и сетки: класс html.theme-anim на
 *   время перехода (src/styles/v3.css), иначе — мгновенно.
 */
import { light as paperLight, dark as paperDark } from '../prerender/theme-colors';

export type Theme = 'light' | 'dark';
export const THEME_KEY = 'site.theme';

const html = document.documentElement;

/** Тема по часам: 07:00–18:59 — светлая. */
export const clockTheme = (d = new Date()): Theme => {
  const h = d.getHours();
  return h >= 7 && h < 19 ? 'light' : 'dark';
};

export const currentTheme = (): Theme => (html.dataset.theme === 'dark' ? 'dark' : 'light');

const listeners = new Set<(t: Theme) => void>();

/** Подписка на смену темы (сцена). Возвращает отписку. */
export function onTheme(fn: (t: Theme) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

let animTimer = 0;
function apply(t: Theme, source: string): void {
  const prev = html.dataset.theme;
  html.dataset.themeSource = source;
  if (prev === t) return;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches && html.dataset.motion !== 'soft') {
    html.classList.add('theme-anim');
    clearTimeout(animTimer);
    animTimer = window.setTimeout(() => html.classList.remove('theme-anim'), 700);
  }
  html.dataset.theme = t;
  document
    .querySelector('meta[name="theme-color"]')
    ?.setAttribute('content', t === 'dark' ? paperDark : paperLight);
  listeners.forEach((fn) => fn(t));
}

export function initTheme(): void {
  // Без скрипта в <head> (file://, старый кэш): поставить тему сейчас.
  if (!html.dataset.theme) apply(clockTheme(), 'clock');
  document.querySelectorAll<HTMLButtonElement>('[data-theme-toggle]').forEach((b) =>
    b.addEventListener('click', () => {
      const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
      try {
        localStorage.setItem(THEME_KEY, next);
      } catch {
        /* песочница: выбор живёт до перезагрузки */
      }
      apply(next, 'user');
    }),
  );
  const recheck = () => {
    if (html.dataset.themeSource === 'clock') apply(clockTheme(), 'clock');
  };
  window.setInterval(recheck, 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') recheck();
  });
}
