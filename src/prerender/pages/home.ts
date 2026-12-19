import { html, type SafeHtml } from '../html';
import { tx, type Ctx } from '../context';
import { layout, pageHrefs, resumeLink } from '../layout';
import { ta } from '../context';
import { projectIndex } from './project-list';
import { hasDraftMarker, type SectionId } from '../../content/schema';

/**
 * Главная: герой (имя на небе над холмом, окно дрона над/правее имени,
 * плашка, характеристики дрона) → ru70 → проекты → навыки → опыт и
 * образование → контакты. Все секции после героя — полупрозрачные листы,
 * стыкуются без зазоров, стороны чередуются (концепт «Правки после КТ2», К4).
 * Порядок и стороны — content/site.json → layout.
 */
export function renderHome(ctx: Ctx): string {
  const { site, ui, projects, drone } = ctx.content;
  const S = site.sections;
  const featured = projects.filter((p) => p.featured).slice(0, site.layout.featuredLimit);

  const heading = (id: string, pair: { ru: string; en: string }, cls = 'section-title') =>
    html`<h2 class="${cls}" id="${id}-title" data-reveal="heading">${tx(ctx, pair)}</h2>`;

  /** Лист секции; сторона — site.json → layout.textSide (center → лист слева). */
  const sheet = (id: SectionId, inner: SafeHtml) => {
    const side = site.layout.textSide[id] === 'right' ? 'right' : 'left';
    return html`<div class="sheet sheet--${side}" data-sheet="${side}">
      <div class="sheet__paper" aria-hidden="true" data-env-plate></div>
      <div class="sheet__body">${inner}</div>
    </div>`;
  };

  /**
   * Характеристики дрона. Без JS и без WebGL — список <dl> на плашке в потоке
   * страницы (src/styles/main.css). Со сценой — полупрозрачные чипы рядом с
   * дроном, без линий (src/ui/callouts.ts). Прозрачность подложки чипа —
   * drone.config.json → callouts.style.opacity.
   */
  const callouts = (): SafeHtml | null => {
    const items = drone?.callouts?.items ?? [];
    if (!items.length) return null;
    const temp = ui.scene.modelTemporary;
    const alpha = drone?.callouts?.style?.opacity;
    return html`<div
      class="callouts"
      data-callouts
      ${alpha === undefined ? null : html` style="--chip-alpha: ${String(alpha)}"`}
    >
      <p class="callouts__title" id="callouts-title">${tx(ctx, ui.scene.calloutsHeading)}</p>
      <dl class="callouts__list" aria-labelledby="callouts-title">
        ${items.map(
          (c) =>
            html`<div class="callout" data-callout="${c.id}">
              <dt class="callout__name">${tx(ctx, c.label)}</dt>
              <dd class="callout__value">${tx(ctx, c.value)}</dd>
            </div>`,
        )}
      </dl>
      <p class="callouts__note" data-callouts-note>${tx(ctx, temp)}</p>
      <p class="callouts__fallback">${tx(ctx, ui.scene.fallbackNote)}</p>
    </div>`;
  };

  const sections: Record<SectionId, () => SafeHtml> = {
    hero: () =>
      html`<div class="hero__name-box" data-scene-avoid data-env-text>
          <h1 class="hero__name" id="hero-title" data-reveal="name">${tx(ctx, site.name.short)}</h1>
        </div>
        <div class="hero__drone-zone" data-scene-zone aria-hidden="true"></div>
        <div class="hero__plate plate" data-reveal="plate" data-scene-avoid data-env-plate>
          <p class="hero__role">${tx(ctx, site.role)}</p>
          <p class="hero__lead">${tx(ctx, site.direction)}</p>
          <p class="hero__lead">${tx(ctx, site.zeroToHundred)}</p>
          <div class="hero__actions">
            <a class="btn" href="#projects" data-magnetic>${tx(ctx, ui.nav.projects)}</a>
            ${resumeLink(ctx, 'btn', ui.buttons.downloadCv)}
          </div>
        </div>
        ${callouts()}`,

    ru70: () =>
      sheet(
        'ru70',
        html`${heading('ru70', site.russianComponents, 'statement')}
          <p class="lead sheet__lead">${tx(ctx, site.intro)}</p>`,
      ),

    projects: () =>
      sheet(
        'projects',
        html`${heading('projects', ui.projectList.heading)} ${projectIndex(ctx, featured, 'p')}
          <p class="sheet__more" data-reveal="block">
            <a class="text-link" data-magnetic ${ta(ctx, { href: pageHrefs(ctx, 'projects') })}
              >${tx(ctx, ui.buttons.allProjects)}<span class="text-link__count"
                >${projects.length}</span
              ></a
            >
          </p>`,
      ),

    skills: () =>
      sheet(
        'skills',
        html`${heading('skills', S.skills.heading)}
          <dl class="spec">
            ${S.skills.items.map(
              (it) =>
                html`<div class="spec__row" data-reveal-item>
                  <dt class="spec__key">${tx(ctx, it.label)}</dt>
                  <dd class="spec__value">${tx(ctx, it.text)}</dd>
                </div>`,
            )}
          </dl>`,
      ),

    experience: () =>
      sheet(
        'experience',
        html`${heading('experience', S.experience.heading)}
          <ol class="timeline" role="list">
            ${S.experience.items.map(
              (it) =>
                html`<li class="timeline__item" data-reveal-item>
                  <p class="timeline__period">${tx(ctx, it.period)}</p>
                  <div class="timeline__body">
                    <h3 class="timeline__title">${tx(ctx, it.position)}</h3>
                    <p class="timeline__org">${tx(ctx, it.org)}</p>
                    ${
                      it.points.length
                        ? html`<ul class="timeline__points" role="list">
                            ${it.points.map((pt) => html`<li>${tx(ctx, pt)}</li>`)}
                          </ul>`
                        : null
                    }
                  </div>
                </li>`,
            )}
          </ol>
          <h3 class="subsection-title" data-reveal="heading">${tx(ctx, S.education.heading)}</h3>
          <ul class="timeline timeline--edu" role="list">
            ${S.education.items.map(
              (it) =>
                html`<li class="timeline__item" data-reveal-item>
                  <p class="timeline__period">${it.period ? tx(ctx, it.period) : null}</p>
                  <div class="timeline__body">
                    <h4 class="timeline__title">${tx(ctx, it.org)}</h4>
                    ${it.specialty ? html`<p class="timeline__org">${tx(ctx, it.specialty)}</p>` : null}
                    ${it.qualification ? html`<p class="timeline__note">${tx(ctx, it.qualification)}</p>` : null}
                    ${it.text ? html`<p class="timeline__note">${tx(ctx, it.text)}</p>` : null}
                  </div>
                </li>`,
            )}
          </ul>`,
      ),

    contacts: () =>
      sheet(
        'contacts',
        html`${heading('contacts', S.contacts.heading)}
          <p class="lead sheet__lead">${tx(ctx, S.contacts.lead)}</p>
          <ul class="contact-list" role="list">
            ${S.contacts.items.map((c) => {
              const linkable = c.url && !hasDraftMarker(c.url);
              const external = linkable && c.url!.startsWith('https:');
              return html`<li
                class="contact-row${linkable ? ' contact-row--link' : ''}"
                data-reveal-item
              >
                <span class="contact-row__label">${tx(ctx, c.label)}</span>
                ${
                  linkable
                    ? html`<a
                          class="contact-row__value"
                          href="${c.url}"
                          ${external ? html` target="_blank" rel="noopener"` : null}
                          >${c.value}${
                            external
                              ? html`<span class="visually-hidden">
                                  (${tx(ctx, ui.buttons.opensInNewTab)})</span
                                >`
                              : null
                          }</a
                        ><span class="contact-row__arrow" aria-hidden="true"
                          >${external ? '↗' : '→'}</span
                        >`
                    : html`<span class="contact-row__value">${c.value}</span>`
                }
              </li>`;
            })}
          </ul>`,
      ),
  };

  const body = () =>
    html`<main id="main" class="page page--home">
      ${site.layout.order.map((id) => {
        const side = site.layout.textSide[id] ?? 'left';
        return html`<section
          id="${id}"
          class="section section--${id}"
          data-section="${id}"
          data-text-side="${side}"
          aria-labelledby="${id}-title"
        >
          ${sections[id]()}
        </section>`;
      })}
    </main>`;

  return layout(
    ctx,
    { page: 'home', title: site.meta.title, description: site.meta.description },
    body,
    { scene: true, bodyClass: 'has-stage' },
  );
}
