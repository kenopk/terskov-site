import { html, type SafeHtml } from '../html';
import { tx, type Ctx } from '../context';
import { layout, pageHrefs, resumeHrefs, resumeLink } from '../layout';
import { ta } from '../context';
import { projectIndex } from './project-list';
import { chapterProjects, chapters, rail, railItems, showcaseData, skipProjects } from './showcase';
import { hasDraftMarker, TODO_MARK, type I18nText, type SectionId } from '../../content/schema';
import { media } from '../layout';

/** [УТОЧНИТЬ] в английском тексте — [TBD] (решение руководителя после разбора). */
const tbd = (pair: I18nText): I18nText => ({
  ru: pair.ru,
  en: pair.en.split(TODO_MARK).join('[TBD]'),
});

/**
 * Ключевой факт с числом: «70 %» оборачивается в одометр (motion S8, src/motion/odometer.ts).
 * Текст в DOM остаётся тем же — без JS и для чтецов это обычная строка.
 */
function withOdometer(ctx: Ctx, pair: I18nText): SafeHtml {
  const re = /(\d{1,3})(\s?%)/;
  const m = re.exec(pair.ru);
  const me = re.exec(pair.en);
  if (!m || !me || m[1] !== me[1]) return tx(ctx, pair);
  const [pre, post] = [pair.ru.slice(0, m.index), pair.ru.slice(m.index + m[0].length)];
  const [preE, postE] = [pair.en.slice(0, me.index), pair.en.slice(me.index + me[0].length)];
  const part = (ru: string, en: string) =>
    ru || en ? tx(ctx, { ru: ru || ' ', en: en || ' ' }) : null;
  return html`${part(pre, preE)}<span class="odo" data-odometer="${m[1]!}"
      ><span class="odo__value">${m[1]!}</span>${tx(ctx, { ru: m[2]!, en: me[2]! })}</span
    >${part(post, postE)}`;
}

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
  /** Глав-витрин с 3D (счётчик у заголовка «Проекты», как метка [ 01 / 07 ] в главе). */
  const chapterCount = chapterProjects(featured).length;
  const chapterIds = new Set(chapterProjects(featured).map((p) => p.slug));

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
            html`<div
              class="callout${hasDraftMarker(c.value.ru) ? ' callout--tbd' : ''}"
              data-callout="${c.id}"
            >
              <dt class="callout__name">${tx(ctx, c.label)}</dt>
              <dd class="callout__value">${tx(ctx, tbd(c.value))}</dd>
            </div>`,
        )}
      </dl>
      <p class="callouts__note" data-callouts-note>${tx(ctx, temp)}</p>
    </div>`;
  };

  const sections: Record<SectionId, () => SafeHtml> = {
    hero: () =>
      html`<div class="hero__drone-zone" data-scene-zone aria-hidden="true">${droneStill()}</div>
        <div class="hero__name-box" data-scene-avoid data-env-text>
          <h1 class="hero__name" id="hero-title" data-reveal="name">${tx(ctx, site.name.short)}</h1>
        </div>
        <div class="hero__plate" data-reveal="plate" data-scene-avoid data-env-text>
          <p class="hero__role">${tx(ctx, site.role)}</p>
          <p class="hero__lead">${tx(ctx, site.direction)}</p>
          <p class="hero__lead">${tx(ctx, site.zeroToHundred)}</p>
          <div class="hero__actions">
            <a class="btn" href="#projects" data-magnetic>${tx(ctx, ui.nav.projects)}</a>
            ${resumeLink(ctx, 'btn btn--ghost', ui.buttons.downloadCv)}
          </div>
        </div>
        ${callouts()}`,

    ru70: () =>
      sheet(
        'ru70',
        html`<h2 class="statement" id="ru70-title" data-reveal="heading">
            ${withOdometer(ctx, site.russianComponents)}
          </h2>
          <p class="lead sheet__lead">${tx(ctx, site.intro)}</p>`,
      ),

    projects: () =>
      html`<header class="showcase__head">
          <div class="showcase__intro" data-showcase-intro>
            ${heading('projects', ui.projectList.heading, 'section-title showcase__title')}
            <p class="showcase__meta">
              ${
                chapterCount
                  ? html`<span class="showcase__count" aria-hidden="true"
                      >[ 01 — ${String(chapterCount).padStart(2, '0')} ]</span
                    >`
                  : null
              }${skipProjects(ctx)}
            </p>
          </div>
        </header>
        ${chapters(ctx, featured)}
        <div class="showcase__index sheet sheet--wide" id="projects-index" tabindex="-1">
          <div class="sheet__paper" aria-hidden="true"></div>
          <div class="sheet__body">
            <h3 class="section-title showcase__index-title" data-reveal="heading">
              ${tx(ctx, ui.showcase.indexHeading)}
            </h3>
            ${projectIndex(ctx, projects, 'p', 4, chapterIds, true)}
            <p class="sheet__more" data-reveal="block">
              <a class="text-link" data-magnetic ${ta(ctx, { href: pageHrefs(ctx, 'projects') })}
                >${tx(ctx, ui.buttons.allProjects)}<span class="text-link__count"
                  >${projects.length}</span
                ></a
              >
            </p>
          </div>
        </div>`,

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
            ${resumeRow()}
          </ul>`,
      ),
  };

  /** Строка «Резюме — Открыть PDF» в контактах (только когда есть site.resume). */
  function resumeRow(): SafeHtml | null {
    const hrefs = resumeHrefs(ctx);
    if (!hrefs) return null;
    return html`<li class="contact-row contact-row--link contact-row--resume" data-reveal-item>
      <span class="contact-row__label">${tx(ctx, ui.buttons.resumeRow)}</span>
      <a class="contact-row__value" target="_blank" rel="noopener" ${ta(ctx, { href: hrefs })}
        >${tx(ctx, ui.buttons.resumeOpen)}<span class="visually-hidden">
          (${tx(ctx, ui.buttons.resume)}, ${tx(ctx, ui.buttons.opensInNewTab)})</span
        ></a
      ><span class="contact-row__arrow" aria-hidden="true">↗</span>
    </li>`;
  }

  /**
   * Статичный кадр дрона без WebGL (QA П2-2): рендер модели из drone.config.json →
   * fallback.still, пока его нет — кадр 3D (assets/models/preview/hero.webp).
   * loading="lazy": со сценой блок скрыт, и браузер файл не грузит.
   */
  function droneStill(): SafeHtml | null {
    const still = drone?.fallback?.still;
    const src =
      still?.src && ctx.fileExists(still.src)
        ? still.src
        : ctx.fileExists('assets/models/preview/hero.webp')
          ? 'assets/models/preview/hero.webp'
          : null;
    if (!src) return null;
    const alt = still?.alt ?? ui.scene.modelTemporaryLong;
    return html`<img
      class="hero__still"
      src="${media(ctx, src)}"
      ${ta(ctx, { alt })}
      width="1200"
      height="800"
      loading="lazy"
      decoding="async"
    />`;
  }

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
      </main>
      ${rail(ctx, railItems(ctx, featured))}`;

  return layout(
    ctx,
    { page: 'home', title: site.meta.title, description: site.meta.description },
    body,
    {
      scene: true,
      bodyClass: 'has-stage',
      extraData: { showcase: showcaseData(ctx, featured) },
      menuChapters: railItems(ctx, featured),
    },
  );
}
