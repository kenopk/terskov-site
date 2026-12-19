import type { Lang } from '../content/schema';
import type { ShowcaseProject } from '../scene-api';

/** Данные, которые пререндер кладёт в <script id="page-data">. */
export interface PageData {
  lang: Lang;
  page: 'home' | 'projects' | 'credits';
  /** Ссылка на корень сайта: «/repo/» или относительная («../») в режиме предпросмотра. */
  base: string;
  /** Путь страницы от корня сайта («ru/», «» — корень в предпросмотре). */
  here: string;
  relative: boolean;
  alternates: Record<Lang, string>;
  build: string;
  projects: number;
  /** Шаблоны строк прелоадера на языке страницы (content/ui.json → preloader). */
  preloader: Record<string, string>;
  /** Главы-витрины главной (scene-api v5 → context.showcase); на других страницах нет. */
  showcase?: ShowcaseProject[];
  /** Подписи прелоадера «Предполётная проверка» (content/ui.json → preflight). */
  preflight?: Record<string, string>;
}

/** Тексты соседнего языка (<script id="i18n-alt">). */
export interface AltLangData {
  lang: Lang;
  title: string;
  description: string;
  url: string;
  canonical: string;
  ariaToOther: string;
  ariaToOtherSelf: string;
  announce: string;
  announceSelf: string;
  t: string[];
  a: string[];
}

function readJson<T>(id: string): T | null {
  const el = document.getElementById(id);
  if (!el?.textContent) return null;
  try {
    return JSON.parse(el.textContent) as T;
  } catch {
    return null;
  }
}

export const readPageData = () => readJson<PageData>('page-data');
export const readAltLang = () => readJson<AltLangData>('i18n-alt');
