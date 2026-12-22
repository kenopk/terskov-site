import { html, type SafeHtml } from '../html';
import { ta, tx, type Ctx } from '../context';
import { layout, pageHrefs } from '../layout';
import type { CreditsData, I18nText } from '../../content/schema';
import { envFrame } from '../env';

type Val = string | I18nText;
type Item = { title: Val; author: Val; license: Val; url?: string; note?: I18nText };

/**
 * «Авторы и лицензии» (v3, минимально): лист чертежа — строка заголовка и таблицы
 * «Наименование | Автор | Лицензия | Источник» по группам: фон, модель дрона
 * (drone.config.json → credits, если файл модели есть; иначе kind=model из
 * credits.json), шрифты и библиотеки (credits.json).
 */
export function renderCredits(ctx: Ctx): string {
  const { site, ui, credits, drone } = ctx.content;
  const P = ui.pages.credits;
  const bg = site.background;
  const val = (v: Val) => (typeof v === 'string' ? v : tx(ctx, v));

  const table = (caption: I18nText, items: Item[]): SafeHtml =>
    html`<table class="table credits" data-draw="table">
      <caption class="credits__caption">
        <h2 class="credits__heading">${tx(ctx, caption)}</h2>
      </caption>
      <thead>
        <tr>
          <th scope="col">${tx(ctx, { ru: 'Наименование', en: 'Name' })}</th>
          <th scope="col">${tx(ctx, P.author)}</th>
          <th scope="col">${tx(ctx, P.license)}</th>
          <th scope="col">${tx(ctx, P.source)}</th>
        </tr>
      </thead>
      <tbody>
        ${items.map(
          (c) =>
            html`<tr>
              <th scope="row">
                ${val(c.title)}${c.note ? html`<span class="note credits__note">${tx(ctx, c.note)}</span>` : null}
              </th>
              <td>${val(c.author)}</td>
              <td>${val(c.license)}</td>
              <td>
                ${
                  c.url
                    ? html`<a class="link" href="${c.url}" target="_blank" rel="noopener"
                        >${c.url.replace(/^https:\/\//, '')}<span class="visually-hidden">
                          (${tx(ctx, ui.buttons.opensInNewTab)})</span
                        ></a
                      >`
                    : '—'
                }
              </td>
            </tr>`,
        )}
      </tbody>
    </table>`;

  const byKind = (kind: CreditsData['items'][number]['kind']) =>
    credits.items.filter((c) => c.kind === kind);
  const own = drone?.credits;
  const model: Item[] =
    own && drone.model && ctx.fileExists(drone.model.src)
      ? [
          {
            title: own.title,
            author: own.author,
            license: own.license,
            url: own.source,
            note: own.changes,
          },
        ]
      : byKind('model');
  const group = (h: I18nText, items: Item[]) => (items.length ? table(h, items) : null);

  const body = () =>
    html`<main id="main" class="page page--inner">
      <section class="sheet sheet--page" aria-labelledby="page-title">
        <div class="sheet__head" data-draw="table">
          <h1 class="sheet__title" id="page-title">${tx(ctx, P.title)}</h1>
          <p class="sheet__note">
            <a class="link" ${ta(ctx, { href: pageHrefs(ctx, 'home') })}
              >${tx(ctx, ui.buttons.backHome)}</a
            >
          </p>
        </div>
        <div class="credits-body">
          ${
            envFrame(ctx.content)
              ? html`<div class="credits__text" data-draw="table">
                  <h2 class="credits__heading">${tx(ctx, P.envHeading)}</h2>
                  <p>${tx(ctx, P.envText)}</p>
                </div>`
              : group(P.photoHeading, [
                  {
                    title: 'Bliss',
                    author: `${bg.author} (© ${bg.rightsHolder})`,
                    license: '—',
                    url: bg.source,
                  },
                ])
          }
          ${group(P.modelHeading, model)} ${group(P.fontsHeading, byKind('font'))}
          ${group(P.librariesHeading, [...byKind('library'), ...byKind('other')])}
        </div>
      </section>
    </main>`;
  return layout(
    ctx,
    { page: 'credits', title: P.metaTitle, description: P.metaDescription },
    body,
    {
      section: P.title,
    },
  );
}
