import { html, raw } from '../html';
import type { Ctx } from '../context';
import { headCommon, tidy } from '../layout';
import { envFrame } from '../env';
import { href, LANGS } from '../routes';

/**
 * 404.html для GitHub Pages: отдаётся по любому несуществующему адресу,
 * поэтому ссылки и стили — от корня сайта (basePath). Оба языка на одной странице.
 * Новый стиль (QA П3-3): тот же фон-окружение (CSS-кадр пресета, без WebGL),
 * стеклянная плашка, крупный код «404» моно-метками, как главы витрины.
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
        <body class="page-plain page-404">
          ${env ? raw('<div class="stage" aria-hidden="true"><div class="stage__env"></div></div>') : null}
          <main id="main" class="page page--plain page--404">
            <p class="plain__code" aria-hidden="true">
              <span class="plain__code-num">${nf.code.ru}</span>
              <span class="plain__code-tag">[ signal lost ]</span>
            </p>
            <div class="plain__blocks">
              ${LANGS.map(
                (l) =>
                  html`<section class="plain__block plate" lang="${l}">
                    <h1 class="plain__title">${nf.title[l]}</h1>
                    <p class="lead">${nf.text[l]}</p>
                    <p>
                      <a class="btn" href="${href(ctx, l, 'home')}" hreflang="${l}"
                        >${ui.buttons.backHome[l]}</a
                      >
                    </p>
                  </section>`,
              )}
            </div>
          </main>
        </body>
      </html> `,
  );
}
