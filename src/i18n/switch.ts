/**
 * Переключатель RU/EN без перезагрузки сцены (ТЗ §7, storyboard §9).
 *
 * Пререндер помечает каждый переводимый текст `data-t="N"`, атрибуты —
 * `data-ta="aria-label:N href:M"`, а тексты соседнего языка встраивает в
 * `<script id="i18n-alt">` массивами по тем же номерам. Клик по RU/EN:
 * видимые тексты гаснут (только opacity: это строчные span) → подмена текстов, атрибутов, <html lang>, title,
 * description, canonical → history.replaceState на /en/ или /ru/ → возврат
 * к тому же месту → тексты проявляются; сцене — setLanguage().
 * Без JS (или если подмена невозможна) — обычная ссылка на соседнюю страницу.
 */
import type { Lang } from '../content/schema';
import { readAltLang, type PageData } from '../lib/page-data';
import { motion, T } from '../motion/env';
import { getLenis } from '../motion/smooth';

export const LANG_STORAGE_KEY = 'site.lang';

export function rememberLang(lang: Lang): void {
  try {
    localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    /* приватный режим — не критично */
  }
}

/** id секции, верх которой ближе всего к верху окна (уже прокрученной). */
export function currentSectionId(): string | null {
  let best: string | null = null;
  for (const el of document.querySelectorAll<HTMLElement>('[data-section]')) {
    if (el.getBoundingClientRect().top <= window.innerHeight * 0.35) best = el.id;
  }
  return best;
}

interface LangPack {
  t: string[];
  a: string[];
  title: string;
  description: string;
  url: string;
  canonical: string;
  ariaToOther: string;
  announce: string;
}

export interface SwitchHooks {
  /** Перед подменой (зарезервировано: отдел анимации, «черчение» текста). */
  beforeSwap?: () => void;
  /** После подмены (сцена: setLanguage). */
  afterSwap?: (lang: Lang) => void;
}

export function initLangSwitch(data: PageData, hooks: SwitchHooks = {}): void {
  rememberLang(data.lang);
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('a[data-lang-switch]'));
  const alt = readAltLang();
  // В корне предпросмотра (here = '') замена адреса сменила бы глубину относительных ссылок.
  const inPlace = Boolean(alt) && data.here !== '';

  // Узлы ищутся заново при каждой подмене (разметку могут перестроить анимации).
  // Исходные тексты снимаются при запуске.
  const textNodes = collectText();
  const attrNodes = collectAttrs();

  const packs = new Map<Lang, LangPack>();
  if (alt) {
    const a: string[] = [];
    attrNodes.forEach((n) => (a[n.id] = n.el.getAttribute(n.name) ?? ''));
    packs.set(data.lang, {
      t: textNodes.map((el) => el?.textContent ?? ''),
      a,
      title: document.title,
      description:
        document.querySelector('meta[name="description"]')?.getAttribute('content') ?? '',
      url: data.alternates[data.lang],
      canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? '',
      ariaToOther: alt.ariaToOtherSelf,
      announce: alt.announceSelf,
    });
    packs.set(alt.lang, alt);
  }

  let busy = false;
  for (const a of links) {
    a.addEventListener('click', async (ev) => {
      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
      const target = a.dataset.langSwitch as Lang;
      ev.preventDefault();
      if (target === data.lang || busy) return;
      rememberLang(target);
      const pack = packs.get(target);
      if (!inPlace || !pack) {
        const id = currentSectionId();
        const url = new URL(a.href);
        if (id && id !== 'hero') url.hash = id;
        location.assign(url.href);
        return;
      }
      busy = true;
      try {
        await swap(target, pack);
      } catch (err) {
        // Тексты могли остаться погашенными (opacity 0) — вернуть их.
        console.error('[lang] смена языка прервана', err);
        document.querySelectorAll<HTMLElement>('[data-t]').forEach((el) => (el.style.opacity = ''));
      } finally {
        busy = false;
      }
    });
  }

  async function swap(target: Lang, pack: LangPack): Promise<void> {
    hooks.beforeSwap?.();
    const textNodes = collectText();
    const attrNodes = collectAttrs();
    const animate = !motion.reduced;
    links.forEach((l) => {
      const active = l.dataset.langSwitch === target;
      l.classList.toggle('is-active', active);
    });

    // Якорь: секция у верха окна и смещение от её верха.
    const anchor = document.getElementById(currentSectionId() ?? '') ?? null;
    const offset = anchor ? anchor.getBoundingClientRect().top : 0;

    const visible = animate ? textNodes.filter((el) => el && inView(el)) : [];
    if (visible.length) await fade(visible, 1, 0, T.langSwitch.out.duration * 1000);

    textNodes.forEach((el, i) => {
      if (el && pack.t[i] !== undefined) el.textContent = pack.t[i]!;
    });
    attrNodes.forEach((n) => {
      const v = pack.a[n.id];
      if (v !== undefined) n.el.setAttribute(n.name, v);
    });
    const root = document.documentElement;
    root.lang = target;
    document.title = pack.title;
    document.querySelector('meta[name="description"]')?.setAttribute('content', pack.description);
    document.querySelector('link[rel="canonical"]')?.setAttribute('href', pack.canonical);
    links.forEach((l) => {
      if (l.dataset.langSwitch === target) {
        l.setAttribute('aria-current', 'true');
        l.removeAttribute('aria-label');
      } else {
        l.removeAttribute('aria-current');
        l.setAttribute('aria-label', pack.ariaToOther);
      }
    });
    // В песочнице (iframe с непрозрачным origin) смена адреса бросает SecurityError:
    // язык всё равно меняется, адрес остаётся прежним (QA П1-2).
    try {
      history.replaceState(history.state, '', pack.url + location.hash);
    } catch {
      /* адрес не меняем */
    }
    data.lang = target;

    if (anchor) {
      const y = window.scrollY + anchor.getBoundingClientRect().top - offset;
      const lenis = getLenis();
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo(0, y);
    }
    hooks.afterSwap?.(target);
    const live = document.getElementById('live-region');
    if (live) live.textContent = pack.announce;

    if (visible.length) void fade(visible, 0, 1, T.langSwitch.in.duration * 1000);
  }
}

/**
 * Прозрачность строк (только opacity: строчные span, без сдвига) через Web Animations;
 * в конце инлайн-стиль снимается. Без WAAPI — мгновенно.
 */
async function fade(els: HTMLElement[], from: number, to: number, ms: number): Promise<void> {
  const ease = 'cubic-bezier(0.2, 0, 0, 1)';
  const runs = els.map((el) => {
    el.style.opacity = String(to);
    if (typeof el.animate !== 'function') return Promise.resolve();
    return el
      .animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: ease })
      .finished.catch(() => undefined);
  });
  await Promise.all(runs);
  if (to === 1) els.forEach((el) => (el.style.opacity = ''));
}

function collectText(): HTMLElement[] {
  const out: HTMLElement[] = [];
  document
    .querySelectorAll<HTMLElement>('[data-t]')
    .forEach((el) => (out[Number(el.dataset.t)] = el));
  return out;
}

function collectAttrs(): { el: HTMLElement; name: string; id: number }[] {
  const out: { el: HTMLElement; name: string; id: number }[] = [];
  document.querySelectorAll<HTMLElement>('[data-ta]').forEach((el) => {
    for (const ref of (el.dataset.ta ?? '').split(' ')) {
      const [name, id] = ref.split(':');
      if (name && id) out.push({ el, name, id: Number(id) });
    }
  });
  return out;
}

function inView(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight && r.width > 0;
}
