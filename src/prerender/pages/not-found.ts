import { html, raw } from '../html';
import type { Ctx } from '../context';
import { headCommon, tidy } from '../layout';
import { envFrame } from '../env';
import { href, LANGS } from '../routes';

/**
 * 404.html для GitHub Pages: отдаётся по любому несуществующему адресу,
 * поэтому ссылки и стили — от корня сайта (basePath). Оба языка на одной странице.
 * v3: тот же лист чертежа — небо темы (CSS-кадр пресета), сетка, рамка и штамп
 * «404» вместо номера листа; без шапки и без клиентского кода.
 */
export function renderNotFound(ctx: Ctx): string {
  const { ui } = ctx.content;
  const nf = ui.pages.notFound;
  const env = envFrame(ctx.content);
  return tidy(
    html`<!doctype html>
      <html
        lang="ru"
        data-page="404"
        ${env ? html`data-scene-env="${env.preset}" style="${env.style}"` : null}
      >
        <head>
          ${headCommon(ctx)}
          <title>${nf.metaTitle.ru} · ${nf.metaTitle.en}</title>
          <meta name="robots" content="noindex" />
        </head>
        <body class="page-plain">
          ${raw('<div class="stage" aria-hidden="true"><div class="stage__env"></div><div class="sheet-grid"></div></div><div class="sheet-frame" aria-hidden="true"></div>')}
          <main id="main" class="plain">
            ${LANGS.map(
              (l) =>
                html`<section class="plain__block sheet" lang="${l}">
                  <div class="sheet__head">
                    <h1 class="sheet__title">${nf.title[l]}</h1>
                    <p class="sheet__note draft">${nf.code[l]}</p>
                  </div>
                  <div class="plain__body">
                    <p>${nf.text[l]}</p>
                    <p>
                      <a class="link" href="${href(ctx, l, 'home')}" hreflang="${l}"
                        >${ui.buttons.backHome[l]}</a
                      >
                    </p>
                  </div>
                </section>`,
            )}
          </main>
        </body>
      </html> `,
  );
}
