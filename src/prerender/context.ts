import type { Content } from '../content/load';
import type { I18nText, Lang } from '../content/schema';
import { raw, escapeHtml, type SafeHtml } from './html';
import type { Here, PageId, Urls } from './routes';

export interface RenderOptions extends Urls {
  /**
   * Собранные CSS/JS и шрифты для preload — пути ОТ КОРНЯ САЙТА («_app/main-x.js»)
   * или абсолютные URL; к относительным добавляется base/«../».
   */
  assets: { css: string[]; js: string[]; preload: { href: string; type: string }[] };
  /** Регистрирует файл «assets/…» для копирования и возвращает путь от корня сайта. */
  mediaUrl: (repoPath: string) => string;
  /** true — маркеры [УТОЧНИТЬ]/[ЗАПОЛНИТЬ]/[ЧЕРНОВИК] роняют сборку. */
  strict?: boolean;
  /** Есть ли файл в репозитории (путь «assets/…»); для необязательных ресурсов. */
  fileExists: (repoPath: string) => boolean;
  /** Метка сборки для прелоадера (дата или короткий хэш). */
  build: string;
  /** Предпросмотр: корень dist/ сразу отдаёт русскую главную. */
  rootIsHome?: boolean;
}

/**
 * Словарь подмены языка без перезагрузки (ТЗ §7): каждый переводимый текст
 * получает номер; соседний язык встраивается в страницу массивом по этим номерам.
 * Структура страниц одинакова для ru и en, поэтому номера совпадают.
 */
export class I18nRegistry {
  readonly pairs: I18nText[] = [];
  readonly attrs: { name: string; pair: I18nText }[] = [];
  add(pair: I18nText): number {
    return this.pairs.push(pair) - 1;
  }
  addAttr(name: string, pair: I18nText): number {
    return this.attrs.push({ name, pair }) - 1;
  }
}

export interface Ctx extends RenderOptions, Here {
  content: Content;
  lang: Lang;
  page: PageId | 'root' | '404';
  i18n: I18nRegistry;
}

/** Достаёт строку нужного языка из пары {ru, en} (без регистрации для подмены). */
export const t = (ctx: Ctx, v: I18nText) => v[ctx.lang];

/** Подстановки {n}, {year} в обе строки пары. */
export function fmt(pair: I18nText, vars: Record<string, string | number>): I18nText {
  const sub = (s: string) =>
    s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
  return { ru: sub(pair.ru), en: sub(pair.en) };
}

/**
 * Переводимый текст: <span data-t="N">текст</span>. При смене языка JS
 * меняет textContent по номеру. Если оба языка совпадают (ESP-IDF, C++) —
 * просто текст, без обёртки.
 */
export function tx(ctx: Ctx, pair: I18nText): SafeHtml {
  if (pair.ru === pair.en) return raw(escapeHtml(pair.ru));
  const id = ctx.i18n.add(pair);
  return raw(`<span data-t="${id}">${escapeHtml(pair[ctx.lang])}</span>`);
}

/**
 * Переводимые атрибуты: ` aria-label="…" href="…" data-ta="aria-label:3 href:4"`.
 * Значения, одинаковые в обоих языках, не регистрируются.
 */
export function ta(ctx: Ctx, attrs: Record<string, I18nText>): SafeHtml {
  const parts: string[] = [];
  const refs: string[] = [];
  for (const [name, pair] of Object.entries(attrs)) {
    parts.push(` ${name}="${escapeHtml(pair[ctx.lang])}"`);
    if (pair.ru !== pair.en) refs.push(`${name}:${ctx.i18n.addAttr(name, pair)}`);
  }
  if (refs.length) parts.push(` data-ta="${refs.join(' ')}"`);
  return raw(parts.join(''));
}

/** Пара из одной строки (одинаковой в обоих языках). */
export const same = (s: string): I18nText => ({ ru: s, en: s });
