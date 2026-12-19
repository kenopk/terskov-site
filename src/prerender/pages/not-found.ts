import { html } from '../html';
import type { Ctx } from '../context';
import { headCommon, tidy } from '../layout';
import { href, LANGS } from '../routes';

/**
 * 404.html для GitHub Pages: отдаётся по любому несуществующему адресу,
 * поэтому ссылки и стили — от корня сайта (basePath). Оба языка на одной странице.
 */
export function renderNotFound(ctx: Ctx): string {
  const { ui } = ctx.content;
  const nf = ui.pages.notFound;
  return tidy(
    html`<!doctype html>
      <html lang="ru" data-page="404">
        <head>
          ${headCommon(ctx)}
          <title>${nf.metaTitle.ru} · ${nf.metaTitle.en}</title>
          <meta name="robots" content="noindex" />
        </head>
        <body class="page-plain">
          <main id="main" class="page page--plain">
            <p class="plain__code" aria-hidden="true">${nf.code.ru}</p>
            ${LANGS.map(
              (l) =>
                html`<section class="plain__block" lang="${l}">
                  <h1 class="section-title">${nf.title[l]}</h1>
                  <p class="lead">${nf.text[l]}</p>
                  <p>
                    <a class="btn" href="${href(ctx, l, 'home')}" hreflang="${l}"
                      >${ui.buttons.backHome[l]}</a
                    >
                  </p>
                </section>`,
            )}
          </main>
        </body>
      </html> `,
  );
}
