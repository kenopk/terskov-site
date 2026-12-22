import { html, type SafeHtml } from '../html';
import { fmt, same, ta, tx, type Ctx } from '../context';
import { layout, media, pageHrefs } from '../layout';
import type { Project } from '../../content/load';
import { chapterProjects } from './showcase';

/**
 * «Все проекты» (review-2 №5): страница смотрится, а не читается — сетка карточек с
 * постерами моделей (assets/models/projects/poster, те же кадры, что у глав главной):
 * при наведении и фокусе постер «собрано» сменяется постером «в разборе». В карточке —
 * номер [ 01 / 11 ], статус, название, одна строка, теги-чипы, ссылки (репозиторий,
 * «Смотреть» — глава на главной, демо/документация).
 * Первая карточка на широком экране — во две колонки (постер слева, текст справа).
 * Фон — фиксированная шторка на весь экран поверх неба: без листа-подложки и без
 * горизонтального шва под шапкой.
 */
export function renderProjects(ctx: Ctx): string {
  const { site, ui, projects } = ctx.content;
  const featured = projects.filter((p) => p.featured).slice(0, site.layout.featuredLimit);
  const onHome = new Set(chapterProjects(featured).map((p) => p.slug));
  const body = () =>
    html`<main id="main" class="page page--inner page--projects">
      <div class="projects">
        <header class="projects__head">
          <p class="page__back">
            <a class="text-link" ${ta(ctx, { href: pageHrefs(ctx, 'home', '#projects') })}
              ><span aria-hidden="true">← </span>${tx(ctx, ui.buttons.backHome)}</a
            >
          </p>
          <h1 class="section-title projects__title" data-reveal="heading">
            ${tx(ctx, ui.projectList.allHeading)}<sup class="projects__count" aria-hidden="true"
              >${String(projects.length)}</sup
            >
          </h1>
          <p class="lead projects__lead">${tx(ctx, ui.pages.projects.metaDescription)}</p>
        </header>
        <ul class="pgrid" role="list">
          ${projects.map((p, i) => card(ctx, p, i, projects.length, onHome.has(p.slug)))}
        </ul>
      </div>
    </main>`;
  const title = {
    ru: `${ui.projectList.allHeading.ru} · ${site.name.short.ru}`,
    en: `${ui.projectList.allHeading.en} · ${site.name.short.en}`,
  };
  return layout(
    ctx,
    { page: 'projects', title, description: ui.pages.projects.metaDescription },
    body,
  );
}

const pad = (n: number) => String(n).padStart(2, '0');

function card(ctx: Ctx, p: Project, i: number, total: number, onHome: boolean): SafeHtml {
  const { ui, tags } = ctx.content;
  const S = ui.showcase;
  const pl = ui.projectList;
  const id = `pc-${p.slug}`;
  const ch = p.chapter;
  const newTab = tx(ctx, ui.buttons.opensInNewTab);
  const eager = i < 3;
  const repos = p.links.filter((l) => l.kind === 'repo');
  const extra = p.links.filter((l) => l.kind !== 'repo');
  const tagList = p.tags.map((k) => tags[k] ?? same(k));

  const visual = ch
    ? html`<figure class="pcard__visual">
        <img
          class="pcard__poster"
          src="${media(ctx, ch.poster.assembled)}"
          ${ta(ctx, { alt: ch.alt ?? p.title })}
          width="1200"
          height="800"
          loading="${eager ? 'eager' : 'lazy'}"
          decoding="async"
        />
        ${
          ch.poster.exploded
            ? html`<img
                class="pcard__poster pcard__poster--exploded"
                src="${media(ctx, ch.poster.exploded)}"
                alt=""
                width="1200"
                height="800"
                loading="lazy"
                decoding="async"
              />`
            : null
        }
        <span class="pcard__corners" aria-hidden="true"></span>
        ${
          ch.temporary
            ? html`<figcaption class="pcard__badge">
                <span aria-hidden="true">[ </span>${tx(ctx, S.temporaryModel)}<span
                  aria-hidden="true"
                >
                  ]</span
                >
              </figcaption>`
            : null
        }
      </figure>`
    : null;

  const repoLinks = !repos.length
    ? html`<span class="pcard__soon">${tx(ctx, pl.repoSoon)}</span>`
    : repos.length === 1
      ? html`<a
          class="btn btn--glass pcard__repo"
          href="${repos[0]!.url}"
          target="_blank"
          rel="noopener noreferrer"
          data-arrow
          >${tx(ctx, S.repo)}<span class="visually-hidden"> ${repos[0]!.label} (${newTab})</span></a
        >`
      : html`<p class="pcard__repos-label">${tx(ctx, fmt(S.repos, { n: repos.length }))}</p>
          <ul class="pcard__repos" role="list">
            ${repos.map(
              (r) =>
                html`<li>
                  <a href="${r.url}" target="_blank" rel="noopener noreferrer" data-arrow
                    >${r.label}<span class="visually-hidden"> (${newTab})</span></a
                  >
                </li>`,
            )}
          </ul>`;

  return html`<li
    class="pcard${ch ? '' : ' pcard--text'}"
    id="${id}"
    data-project="${p.slug}"
    data-reveal-item
  >
    <article class="pcard__inner" aria-labelledby="${id}-t">
      ${visual}
      <div class="pcard__body">
        <p class="pcard__meta">
          <span class="pcard__num" aria-hidden="true">[ ${pad(i + 1)} / ${pad(total)} ]</span>
          <span class="prow__status pcard__status" data-status="${p.status}"
            ><span class="visually-hidden">${tx(ctx, pl.colStatus)}: </span
            ><i class="prow__mark" aria-hidden="true"></i>${tx(ctx, ui.status[p.status])}</span
          >
        </p>
        <h2 class="pcard__title" id="${id}-t">${tx(ctx, p.title)}</h2>
        <p class="pcard__text">${tx(ctx, ch?.tagline ?? p.summary)}</p>
        ${
          tagList.length
            ? html`<ul class="pcard__tags" role="list" ${ta(ctx, { 'aria-label': pl.colTags })}>
                ${tagList.map((tag) => html`<li class="pcard__tag">${tx(ctx, tag)}</li>`)}
              </ul>`
            : null
        }
        <div class="pcard__actions">
          ${repoLinks}
          ${
            onHome
              ? html`<a
                  class="text-link pcard__view"
                  ${ta(ctx, { href: pageHrefs(ctx, 'home', `#project-${p.slug}`) })}
                  >${tx(ctx, S.view)}<span class="visually-hidden">: ${tx(ctx, p.title)}</span>
                  <span aria-hidden="true">→</span></a
                >`
              : null
          }
          ${extra.map(
            (l) =>
              html`<a
                class="text-link pcard__extra"
                href="${l.url}"
                target="_blank"
                rel="noopener noreferrer"
                >${tx(ctx, pl.linkKind[l.kind])}<span class="visually-hidden">
                  ${l.label} (${newTab})</span
                ></a
              >`,
          )}
        </div>
      </div>
    </article>
  </li>`;
}
