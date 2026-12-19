import { html } from '../html';
import { tx, type Ctx } from '../context';
import { layout, pageHrefs } from '../layout';
import { ta } from '../context';
import { projectIndex } from './project-list';

/** «Все проекты»: тот же индекс, все записи; фото — статичный кадр без сцены. */
export function renderProjects(ctx: Ctx): string {
  const { site, ui, projects } = ctx.content;
  const body = () =>
    html`<main id="main" class="page page--inner">
      <div class="sheet sheet--right sheet--page" data-sheet="right">
        <div class="sheet__paper" aria-hidden="true" data-env-plate></div>
        <div class="sheet__body">
          <p class="page__back">
            <a class="text-link" ${ta(ctx, { href: pageHrefs(ctx, 'home', '#projects') })}
              ><span aria-hidden="true">← </span>${tx(ctx, ui.buttons.backHome)}</a
            >
          </p>
          <h1 class="section-title" data-reveal="heading">${tx(ctx, ui.projectList.allHeading)}</h1>
          ${projectIndex(ctx, projects, 'all', 2)}
        </div>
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
