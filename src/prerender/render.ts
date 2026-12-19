/**
 * Точка входа пререндера. Загружается через Vite (ssrLoadModule) из
 * scripts/build.mjs и из dev-плагина в vite.config.js. Возвращает
 * готовые файлы; на диск пишет вызывающий код.
 */
import { loadContent, type Content } from '../content/load';
import { LANGS, type Lang } from '../content/schema';
import { I18nRegistry, type Ctx, type RenderOptions } from './context';
import { renderCredits } from './pages/credits';
import { renderHome } from './pages/home';
import { renderNotFound } from './pages/not-found';
import { renderProjects } from './pages/projects';
import { renderRoot } from './pages/root';
import { route, type PageId } from './routes';
import { renderRobots, renderSitemap } from './seo';

export interface OutputFile {
  /** Путь относительно dist/: «ru/index.html», «sitemap.xml». */
  path: string;
  body: string;
}

export interface RenderResult {
  files: OutputFile[];
  warnings: string[];
  projects: number;
}

export type { RenderOptions };

const RENDER: Record<PageId, (ctx: Ctx) => string> = {
  home: renderHome,
  projects: renderProjects,
  credits: renderCredits,
};

function makeCtx(
  opts: RenderOptions,
  content: Content,
  lang: Lang,
  page: Ctx['page'],
  here: string,
): Ctx {
  return { ...opts, content, lang, page, here, i18n: new I18nRegistry() };
}

export function renderSite(opts: RenderOptions): RenderResult {
  const content = loadContent({ strict: opts.strict });
  const files: OutputFile[] = [];

  for (const lang of LANGS) {
    for (const page of ['home', 'projects', 'credits'] as const) {
      const path = route(lang, page);
      files.push({
        path: `${path}index.html`,
        body: RENDER[page](makeCtx(opts, content, lang, page, path)),
      });
    }
  }
  // Предпросмотр: корень сразу отдаёт русскую главную (те же относительные пути от корня).
  files.push({
    path: 'index.html',
    body: opts.rootIsHome
      ? renderHome(makeCtx(opts, content, 'ru', 'home', ''))
      : renderRoot(makeCtx(opts, content, 'ru', 'root', '')),
  });
  files.push({
    path: '404.html',
    body: renderNotFound(makeCtx({ ...opts, relative: false }, content, 'ru', '404', '')),
  });
  files.push({ path: 'sitemap.xml', body: renderSitemap(opts) });
  files.push({ path: 'robots.txt', body: renderRobots(opts) });

  return { files, warnings: content.warnings, projects: content.projects.length };
}
