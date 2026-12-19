// @ts-check
import { existsSync } from 'node:fs';
/**
 * Vite-плагин для `npm run dev`: отдаёт те же пререндеренные страницы, что и
 * сборка, но с dev-ассетами (HMR). Контент перечитывается на каждый запрос;
 * правка content/ перезагружает страницу.
 */

/**
 * @param {{ siteUrl: string, basePath: string, domain?: string | null }} site
 * @returns {import('vite').Plugin}
 */
export function devPrerender(site) {
  return {
    name: 'site:dev-prerender',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (req.method !== 'GET' || !req.url) return next();
        let path = req.url.split('?')[0] ?? '/';
        if (path.startsWith(site.basePath)) path = path.slice(site.basePath.length);
        else if (path.startsWith('/')) path = path.slice(1);
        const isPage =
          path === '' ||
          path.endsWith('/') ||
          path.endsWith('.html') ||
          path.endsWith('.xml') ||
          path === 'robots.txt';
        if (!isPage) return next();
        const file = path === '' || path.endsWith('/') ? `${path}index.html` : path;
        try {
          const mod = await server.ssrLoadModule('/src/prerender/render.ts');
          const result = mod.renderSite({
            basePath: site.basePath,
            siteUrl: `http://localhost:${server.config.server.port ?? 5173}${site.basePath}`,
            assets: { js: ['/src/main.ts'], css: [], preload: [] }, // transformIndexHtml сам добавит base
            mediaUrl: (/** @type {string} */ p) => p, // dev-сервер отдаёт assets/ из корня проекта
            fileExists: (/** @type {string} */ p) => existsSync(p),
            build: 'dev',
          });
          const found = result.files.find((/** @type {any} */ f) => f.path === file);
          const out = found ?? result.files.find((/** @type {any} */ f) => f.path === '404.html');
          let body = out.body;
          const type = file.endsWith('.xml')
            ? 'application/xml'
            : file.endsWith('.txt')
              ? 'text/plain'
              : 'text/html';
          if (type === 'text/html') body = await server.transformIndexHtml(req.url, body);
          res.statusCode = found ? 200 : 404;
          res.setHeader('Content-Type', `${type}; charset=utf-8`);
          res.end(body);
        } catch (err) {
          const e = /** @type {Error} */ (err);
          res.statusCode = 500;
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.end(
            `<!doctype html><meta charset="utf-8"><title>Ошибка контента</title><pre style="white-space:pre-wrap;padding:2rem">${String(e.message).replace(/</g, '&lt;')}</pre>`,
          );
        }
      });
    },
    handleHotUpdate({ file, server }) {
      if (file.includes('/content/') || file.includes('/src/prerender/')) {
        server.ws.send({ type: 'full-reload' });
        return [];
      }
    },
  };
}
