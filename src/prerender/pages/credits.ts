import { html, type SafeHtml } from '../html';
import { ta, tx, type Ctx } from '../context';
import { layout, pageHrefs } from '../layout';
import type { CreditsData, I18nText } from '../../content/schema';
import { envFrame } from '../env';

type Val = string | I18nText;
type Item = { title: Val; author: Val; license: Val; url?: string; note?: I18nText };

/**
 * «Авторы и лицензии»: фон (фото из site.json → background, только если фон
 * WebGL выключен; иначе — строка о собственной графике), модель дрона
 * (drone.config.json → credits, если файл модели есть в сборке; иначе пункты
 * kind=model из credits.json), шрифты и библиотеки (credits.json).
 */
export function renderCredits(ctx: Ctx): string {
  const { site, ui, credits, drone } = ctx.content;
  const P = ui.pages.credits;
  const bg = site.background;
  /** Строка как есть или пара ru/en (переводимая). */
  const val = (v: Val) => (typeof v === 'string' ? v : tx(ctx, v));

  const list = (items: Item[]): SafeHtml =>
    html`<ul class="credits" role="list">
      ${items.map(
        (c) =>
          html`<li class="credits__item" data-reveal-item>
            <h3 class="credits__title">${val(c.title)}</h3>
            <dl class="spec spec--compact">
              <div class="spec__row">
                <dt class="spec__key">${tx(ctx, P.author)}</dt>
                <dd class="spec__value">${val(c.author)}</dd>
              </div>
              <div class="spec__row">
                <dt class="spec__key">${tx(ctx, P.license)}</dt>
                <dd class="spec__value">${val(c.license)}</dd>
              </div>
              ${
                c.url
                  ? html`<div class="spec__row">
                      <dt class="spec__key">${tx(ctx, P.source)}</dt>
                      <dd class="spec__value">
                        <a class="text-link" href="${c.url}" target="_blank" rel="noopener"
                          >${c.url.replace(/^https:\/\//, '')}<span class="visually-hidden">
                            (${tx(ctx, ui.buttons.opensInNewTab)})</span
                          ></a
                        >
                      </dd>
                    </div>`
                  : null
              }
            </dl>
            ${c.note ? html`<p class="credits__note">${tx(ctx, c.note)}</p>` : null}
          </li>`,
      )}
    </ul>`;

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

  const group = (h: I18nText, items: Item[]) =>
    items.length
      ? html`<section class="credits-group">
          <h2 class="subsection-title" data-reveal="heading">${tx(ctx, h)}</h2>
          ${list(items)}
        </section>`
      : null;

  const body = () =>
    html`<main id="main" class="page page--inner">
      <div class="sheet sheet--right sheet--page" data-sheet="right">
        <div class="sheet__paper" aria-hidden="true" data-env-plate></div>
        <div class="sheet__body">
          <p class="page__back">
            <a class="text-link" ${ta(ctx, { href: pageHrefs(ctx, 'home') })}
              ><span aria-hidden="true">← </span>${tx(ctx, ui.buttons.backHome)}</a
            >
          </p>
          <h1 class="section-title" data-reveal="heading">${tx(ctx, P.title)}</h1>
          ${
            envFrame(ctx.content)
              ? html`<section class="credits-group">
                  <h2 class="subsection-title" data-reveal="heading">${tx(ctx, P.envHeading)}</h2>
                  <p class="lead credits__lead">${tx(ctx, P.envText)}</p>
                </section>`
              : html`<section class="credits-group">
                  <h2 class="subsection-title" data-reveal="heading">${tx(ctx, P.photoHeading)}</h2>
                  <p class="lead credits__lead">${tx(ctx, credits.photo ?? bg.license)}</p>
                  ${list([{ title: 'Bliss', author: `${bg.author} (© ${bg.rightsHolder})`, license: '—', url: bg.source }])}
                </section>`
          }
          ${group(P.modelHeading, model)} ${group(P.fontsHeading, byKind('font'))}
          ${group(P.librariesHeading, [...byKind('library'), ...byKind('other')])}
        </div>
      </div>
    </main>`;
  return layout(ctx, { page: 'credits', title: P.metaTitle, description: P.metaDescription }, body);
}
