import { html, raw, type SafeHtml } from '../html';
import { fmt, ta, tx, type Ctx } from '../context';
import { layout, pageHrefs } from '../layout';
import type { Project } from '../../content/load';
import { chapterProjects, viewLetter } from './showcase';

/**
 * «Все проекты» (v3, минимально): тот же лист чертежа — строка заголовка и
 * таблица-спецификация «Поз. | Наименование | Описание | Модель 3D | Статус | Ссылки».
 * Строки — якоря #pc-<slug> (на них ведут таблицы главной). Постеров и карточек нет.
 */
export function renderProjects(ctx: Ctx): string {
  const { site, ui, projects } = ctx.content;
  const P = ui.projects;
  const featured = projects.filter((p) => p.featured).slice(0, site.layout.featuredLimit);
  const views = new Map(chapterProjects(featured).map((p, i) => [p.slug, i]));
  const body = () =>
    html`<main id="main" class="page page--inner">
      <section class="sheet sheet--page" aria-labelledby="page-title">
        <div class="sheet__head" data-draw="table">
          <h1 class="sheet__title" id="page-title">${tx(ctx, ui.projectList.allHeading)}</h1>
          <p class="sheet__note">
            <a class="link" ${ta(ctx, { href: pageHrefs(ctx, 'home', '#projects') })}
              >${tx(ctx, ui.buttons.backHome)}</a
            >
          </p>
        </div>
        <table class="table spec spec--all" data-draw="table">
          <caption class="visually-hidden">
            ${tx(ctx, ui.pages.projects.metaDescription)}
          </caption>
          <thead>
            <tr>
              <th scope="col" class="col-pos">${tx(ctx, ui.sheet.pos)}</th>
              <th scope="col">${tx(ctx, P.name)}</th>
              <th scope="col" class="spec__desc">${tx(ctx, P.description)}</th>
              <th scope="col" class="spec__model">${tx(ctx, P.model3dShort)}</th>
              <th scope="col" class="spec__status">${tx(ctx, ui.sheet.status)}</th>
              <th scope="col" class="spec__links">${tx(ctx, P.links)}</th>
            </tr>
          </thead>
          <tbody>
            ${projects.map((p, i) => row(ctx, p, i, views.get(p.slug)))}
          </tbody>
        </table>
      </section>
    </main>`;
  const title = {
    ru: `${ui.projectList.allHeading.ru} · ${site.name.short.ru}`,
    en: `${ui.projectList.allHeading.en} · ${site.name.short.en}`,
  };
  return layout(
    ctx,
    { page: 'projects', title, description: ui.pages.projects.metaDescription },
    body,
    { section: ui.projectList.allHeading },
  );
}

function row(ctx: Ctx, p: Project, i: number, view: number | undefined): SafeHtml {
  const { ui } = ctx.content;
  const newTab = tx(ctx, ui.buttons.opensInNewTab);
  const links = p.links.map(
    (l) =>
      html`<li>
        <a class="link" href="${l.url}" target="_blank" rel="noopener noreferrer"
          >${tx(ctx, ui.projectList.linkKind[l.kind])}: ${l.label}<span class="visually-hidden">
            (${newTab})</span
          ></a
        >
      </li>`,
  );
  return html`<tr class="spec__row" id="pc-${p.slug}" data-project="${p.slug}">
    <td class="col-pos draft-num">${String(i + 1)}</td>
    <th scope="row" class="spec__name">${tx(ctx, p.title)}</th>
    <td class="spec__desc">${tx(ctx, p.summary)}</td>
    <td class="spec__model draft">
      ${
        view === undefined
          ? raw('—')
          : html`<a class="link" ${ta(ctx, { href: pageHrefs(ctx, 'home', `#project-${p.slug}`) })}
              >${tx(ctx, fmt(ui.projects.view, { letter: '' }))}${tx(ctx, viewLetter(ctx, view))}</a
            >`
      }
    </td>
    <td class="spec__status">${tx(ctx, ui.status[p.status])}</td>
    <td class="spec__links">
      ${
        links.length
          ? html`<ul class="dashlist" role="list">
              ${links}
            </ul>`
          : html`<span class="note">${tx(ctx, ui.projectList.repoSoon)}</span>`
      }
    </td>
  </tr>`;
}
