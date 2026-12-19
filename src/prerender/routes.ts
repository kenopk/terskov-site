import { LANGS, type Lang } from '../content/schema';

export type PageId = 'home' | 'projects' | 'credits';

export const PAGES: PageId[] = ['home', 'projects', 'credits'];

/** Путь страницы относительно корня сайта: «ru/», «en/projects/». */
export function route(lang: Lang, page: PageId): string {
  return page === 'home' ? `${lang}/` : `${lang}/${page}/`;
}

/** Глубина страницы от корня сайта: «» → 0, «ru/» → 1, «ru/projects/» → 2. */
export const depthOf = (path: string) => path.split('/').filter(Boolean).length;

export function otherLang(lang: Lang): Lang {
  return lang === 'ru' ? 'en' : 'ru';
}

export interface Urls {
  /** Абсолютный адрес сайта со слэшем на конце: https://kenopk.github.io/repo/ */
  siteUrl: string;
  /** Путь от корня домена со слэшем на конце: /repo/ */
  basePath: string;
  /**
   * Режим предпросмотра (npm run build:preview): все ссылки и ассеты —
   * относительные («../media/…», «../en/index.html»), сайт открывается из любой папки.
   */
  relative?: boolean;
}

/** Где лежит текущая страница — для относительных ссылок. */
export interface Here extends Urls {
  /** Путь текущей страницы от корня сайта («ru/», «» для корня). */
  here: string;
}

/** Ссылка на файл/папку сайта (путь от корня сайта: «media/x.webp», «ru/»). */
export function siteHref(u: Here, path: string): string {
  if (!u.relative) return u.basePath + path;
  const up = '../'.repeat(depthOf(u.here));
  const target = path === '' || path.endsWith('/') ? `${path}index.html` : path;
  return (up || './') + target;
}

export const href = (u: Here, lang: Lang, page: PageId) => siteHref(u, route(lang, page));
export const absolute = (u: Urls, lang: Lang, page: PageId) => u.siteUrl + route(lang, page);

export { LANGS };
