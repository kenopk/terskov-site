import { html, raw } from '../html';
import type { Ctx } from '../context';
import { headCommon, tidy } from '../layout';
import { absolute, href, LANGS } from '../routes';

export const LANG_STORAGE_KEY = 'site.lang';

/**
 * Корень «/»: выбор языка. С JS — сразу редирект (запомненный выбор → язык
 * браузера → en); параметры (?debug, ?quality, ?motion, ?scene…) и #якорь
 * переносятся на страницу языка. Без JS — две ссылки. Скрипт встроен, чтобы сработать до
 * загрузки остального.
 */
export function renderRoot(ctx: Ctx): string {
  const { site, ui } = ctx.content;
  const targets = Object.fromEntries(LANGS.map((l) => [l, href(ctx, l, 'home')]));
  const script = `(function(){try{var t=${JSON.stringify(targets)};var s=localStorage.getItem(${JSON.stringify(
    LANG_STORAGE_KEY,
  )});var l=t[s]?s:null;if(!l){var n=(navigator.languages&&navigator.languages.length?navigator.languages:[navigator.language||'']);for(var i=0;i<n.length;i++){var c=String(n[i]).toLowerCase().slice(0,2);if(t[c]){l=c;break}}}location.replace(t[l||'en']+location.search+location.hash)}catch(e){}})();`;

  return tidy(
    html`<!doctype html>
      <html lang="ru" data-page="root">
        <head>
          ${headCommon(ctx)}
          <title>${site.name.short.ru} · ${site.name.short.en}</title>
          <meta name="description" content="${site.meta.description.ru}" />
          <link rel="canonical" href="${ctx.siteUrl}" />
          ${LANGS.map((l) => html`<link rel="alternate" hreflang="${l}" href="${absolute(ctx, l, 'home')}" />`)}
          <link rel="alternate" hreflang="x-default" href="${ctx.siteUrl}" />
          <script>
            ${raw(script)};
          </script>
        </head>
        <body class="page-plain">
          <main id="main" class="plain">
            <h1 class="visually-hidden">
              ${site.name.short.ru} · <span lang="en">${site.name.short.en}</span>
            </h1>
            ${LANGS.map(
              (l) =>
                html`<section class="plain__block sheet" lang="${l}">
                  <div class="sheet__head">
                    <h2 class="sheet__title">${ui.pages.root.title[l]}</h2>
                  </div>
                  <p class="plain__body">
                    <a class="link" href="${targets[l]}" hreflang="${l}"
                      >${ui.langSwitch.names[l]}</a
                    >
                  </p>
                </section>`,
            )}
          </main>
        </body>
      </html> `,
  );
}
