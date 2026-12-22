/**
 * Окно просмотра документа (spec §8): нативный <dialog> + showModal() — фокус
 * внутри окна, Esc закрывает (событие cancel), подложка ::backdrop без размытия.
 * - Открытие: клик по ячейке альбома (без JS это ссылка на скан первой страницы).
 *   Фокус — на «Закрыть», при закрытии возвращается на ячейку.
 * - Закрытие: «Закрыть», Esc, клик по подложке (по самому <dialog> вне листа).
 * - ← / → и кнопки внизу — соседний документ; страницы — столбиком, «Стр. N из M»
 *   по прокрутке внутри окна.
 * - Масштаб (мышь): клик по скану — «По окну» ↔ «1:1» (натуральный размер картинки,
 *   прокрутка внутри окна). На касании — штатный жест увеличения.
 * - Загрузка — рамка нужного размера (pages[].w/h) и «Загружается скан…»; ошибка —
 *   та же рамка и текст --signal. Скачивания и pdf.js нет.
 * - Движение (spec §13): открытие и закрытие — лист opacity + scale 0,98 → 1 и подложка
 *   opacity за 200 мс; смена документа — страницы проявляются за 120 мс. Web Animations
 *   API, только opacity/transform. Мягкий режим — без анимации.
 */
import { getLenis } from '../motion/smooth';
import { motion } from '../motion/env';
import { DUR } from './draw-plan';

const EASE = 'cubic-bezier(0.2, 0, 0, 1)';
const SHEET_IN: Keyframe[] = [
  { opacity: 0, transform: 'scale(0.98)' },
  { opacity: 1, transform: 'scale(1)' },
];
const FADE_IN: Keyframe[] = [{ opacity: 0 }, { opacity: 1 }];

interface Page {
  src: string;
  w: number;
  h: number;
}
interface Item {
  slug: string;
  short: { ru: string; en: string };
  title: string;
  org: string;
  period: string;
  hours: number | string;
  pages: Page[];
}
type Pair = { ru: string; en: string };
interface Data {
  ui: Record<
    'of' | 'page' | 'pageOf' | 'zoomFit' | 'zoomFull' | 'loading' | 'error' | 'originalLang',
    Pair
  >;
  items: Item[];
}

const fill = (s: string, vars: Record<string, string | number>) =>
  s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));

export function initViewer(): void {
  const found = document.querySelector<HTMLDialogElement>('[data-viewer]');
  const raw = document.getElementById('certs-data')?.textContent;
  const cells = Array.from(document.querySelectorAll<HTMLAnchorElement>('[data-cert]'));
  if (!found || !raw || !cells.length || typeof found.showModal !== 'function') return;
  const dialog: HTMLDialogElement = found;
  let data: Data;
  try {
    data = JSON.parse(raw) as Data;
  } catch {
    return;
  }
  const $ = <T extends HTMLElement>(sel: string) => dialog.querySelector<T>(sel)!;
  const sheet = dialog.querySelector<HTMLElement>('.viewer__sheet');
  /** Анимация листа и подложки; reverse — закрытие. Возвращает, когда закончится. */
  function animateDialog(reverse: boolean): Promise<unknown> {
    if (motion.reduced || !sheet || typeof sheet.animate !== 'function') return Promise.resolve();
    const opts: KeyframeAnimationOptions = {
      duration: DUR.dialog,
      easing: EASE,
      direction: reverse ? 'reverse' : 'normal',
    };
    const runs: Animation[] = [sheet.animate(SHEET_IN, opts)];
    try {
      runs.push(dialog.animate(FADE_IN, { ...opts, pseudoElement: '::backdrop' }));
    } catch {
      /* без анимации подложки (старый движок) — лист всё равно мягко */
    }
    return Promise.all(runs.map((a) => a.finished)).catch(() => undefined);
  }
  let closing = false;
  const pagesBox = $<HTMLElement>('[data-v-pages]');
  const out = {
    pos: $<HTMLElement>('[data-v-pos]'),
    title: $<HTMLElement>('[data-v-title]'),
    org: $<HTMLElement>('[data-v-org]'),
    period: $<HTMLElement>('[data-v-period]'),
    hours: $<HTMLElement>('[data-v-hours]'),
    page: $<HTMLElement>('[data-v-page]'),
    zoom: $<HTMLElement>('[data-v-zoom]'),
  };
  const btnClose = $<HTMLButtonElement>('[data-v-close]');
  const btnPrev = $<HTMLButtonElement>('[data-v-prev]');
  const btnNext = $<HTMLButtonElement>('[data-v-next]');
  const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'ru');
  const t = (k: keyof Data['ui'], vars: Record<string, string | number> = {}) =>
    fill(data.ui[k][lang()], vars);

  let index = 0;
  let opener: HTMLElement | null = null;
  let full = false;

  function render(i: number): void {
    index = (i + data.items.length) % data.items.length;
    const it = data.items[index]!;
    out.pos.textContent = t('of', { n: index + 1, total: data.items.length });
    // Название и организация — как в документе (по-русски, lang="ru"); на EN-странице
    // подсказка говорит, что это язык оригинала. [УТОЧНИТЬ] по-английски — [TBD].
    const tbd = (v: string) => (lang() === 'en' ? v.split('[УТОЧНИТЬ]').join('[TBD]') : v);
    out.title.textContent = it.title;
    out.title.title = lang() === 'en' ? `${it.title} (${t('originalLang')})` : it.title;
    out.org.textContent = it.org;
    out.org.title = it.org;
    out.org.lang = 'ru';
    out.period.textContent = tbd(it.period);
    out.hours.textContent = tbd(String(it.hours));
    out.hours.classList.toggle('tbd', typeof it.hours !== 'number');
    out.period.classList.toggle('tbd', it.period.includes('['));
    full = false;
    dialog.classList.remove('is-full');
    out.zoom.textContent = t('zoomFit');
    pagesBox.replaceChildren(
      ...it.pages.map((p, k) => {
        const fig = document.createElement('figure');
        fig.className = 'viewer__page is-loading';
        fig.style.setProperty('--w', String(p.w));
        fig.style.setProperty('--h', String(p.h));
        fig.style.aspectRatio = `${p.w} / ${p.h}`;
        const img = new Image(p.w, p.h);
        img.alt = `${it.title} — ${t('page', { n: k + 1 })}`;
        img.decoding = 'async';
        // Первая страница — сразу, остальные — когда до них докрутят внутри окна.
        img.loading = k === 0 ? 'eager' : 'lazy';
        img.draggable = false;
        const state = document.createElement('p');
        state.className = 'viewer__state note';
        state.textContent = t('loading');
        img.addEventListener('load', () => fig.classList.remove('is-loading'));
        img.addEventListener('error', () => {
          fig.classList.remove('is-loading');
          fig.classList.add('is-error');
          state.textContent = t('error');
        });
        img.src = p.src;
        fig.append(img, state);
        if (it.pages.length > 1) {
          const cap = document.createElement('figcaption');
          cap.className = 'viewer__cap draft';
          cap.textContent = t('page', { n: k + 1 });
          fig.append(cap);
        }
        return fig;
      }),
    );
    pagesBox.scrollTo(0, 0);
    updatePage();
  }

  function updatePage(): void {
    const figs = Array.from(pagesBox.querySelectorAll<HTMLElement>('.viewer__page'));
    const total = figs.length;
    const box = pagesBox.getBoundingClientRect();
    let n = 1;
    figs.forEach((f, k) => {
      if (f.getBoundingClientRect().top < box.top + box.height / 2) n = k + 1;
    });
    out.page.textContent = t('pageOf', { n, total });
  }

  function open(i: number, from: HTMLElement): void {
    opener = from;
    closing = false;
    render(i);
    getLenis()?.stop();
    dialog.showModal();
    document.documentElement.classList.add('has-dialog');
    btnClose.focus();
    void animateDialog(false);
  }

  function close(): void {
    if (!dialog.open || closing) return;
    closing = true;
    void animateDialog(true).then(() => {
      closing = false;
      if (dialog.open) dialog.close();
    });
  }

  /** Соседний документ: страницы проявляются за 120 мс (без сдвига). */
  function swap(i: number): void {
    render(i);
    if (!motion.reduced && typeof pagesBox.animate === 'function')
      pagesBox.animate(FADE_IN, { duration: DUR.swap, easing: EASE });
  }

  // Esc: то же мягкое закрытие, что и кнопкой (по умолчанию <dialog> закрылся бы сразу).
  dialog.addEventListener('cancel', (e) => {
    e.preventDefault();
    close();
  });

  dialog.addEventListener('close', () => {
    document.documentElement.classList.remove('has-dialog');
    getLenis()?.start();
    pagesBox.replaceChildren();
    opener?.focus({ preventScroll: true });
  });

  cells.forEach((a) =>
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      e.preventDefault();
      open(Number(a.dataset.cert ?? 0), a);
    }),
  );
  btnClose.addEventListener('click', close);
  btnPrev.addEventListener('click', () => swap(index - 1));
  btnNext.addEventListener('click', () => swap(index + 1));
  // Клик по подложке: цель — сам <dialog> (лист внутри занимает не всё окно).
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  dialog.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      swap(index - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      swap(index + 1);
    }
  });
  // Масштаб 1:1 мышью: клик по скану.
  pagesBox.addEventListener('click', (e) => {
    if (!(e.target instanceof HTMLImageElement)) return;
    if (!matchMedia('(pointer: fine)').matches) return;
    full = !full;
    dialog.classList.toggle('is-full', full);
    out.zoom.textContent = t(full ? 'zoomFull' : 'zoomFit');
    if (full) {
      // Точка под курсором остаётся под курсором (приблизительно).
      const img = e.target;
      const r = img.getBoundingClientRect();
      const fx = (e.clientX - r.left) / r.width;
      const fy = (e.clientY - r.top) / r.height;
      requestAnimationFrame(() => {
        const r2 = img.getBoundingClientRect();
        pagesBox.scrollBy(r2.left + fx * r2.width - e.clientX, r2.top + fy * r2.height - e.clientY);
      });
    }
  });
  let queued = false;
  pagesBox.addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        updatePage();
      });
    },
    { passive: true },
  );
}
