import { html, raw, type SafeHtml } from '../html';
import { fmt, same, tx, type Ctx } from '../context';
import type { Project } from '../../content/load';
import { media } from '../layout';

/**
 * Индекс-список проектов (ТЗ §4, §9; docs/ux/structure.md §4; концепт §9–10):
 * - одна ссылка repo → название-ссылка, область нажатия — вся строка (новая вкладка);
 * - несколько repo → кнопка aria-expanded + список ссылок (без JS список раскрыт);
 * - repo нет → строка не кликабельна, «Репозиторий скоро».
 * Краткое описание каждой строки лежит в DOM (aria-describedby); строка-индикатор
 * внизу листа дублирует его при наведении/фокусе и скрыта от чтецов.
 */
export function projectIndex(
  ctx: Ctx,
  projects: Project[],
  idPrefix: string,
  /** Уровень заголовка строки: h4 под h3 индекса на главной, h2 сразу под h1 на «Все проекты» (QA П3-1). */
  level: 2 | 3 | 4 = 3,
  /** Проекты с главой-витриной на этой странице: строка получает ссылку «Смотреть главу». */
  chapters: ReadonlySet<string> = new Set(),
  /**
   * Постер модели при наведении/фокусе на строку (review-2 №6, src/ui/index-peek.ts):
   * один плавающий кадр на индекс, position: fixed, только transform/opacity — без
   * сдвига вёрстки; строкам — data-poster. Без JS и на касаниях не показывается.
   */
  peek = false,
): SafeHtml {
  const { ui } = ctx.content;
  const pl = ui.projectList;
  return html`<div class="pindex" data-pindex>
    <div class="pindex__head" aria-hidden="true" data-reveal="block">
      <span>${tx(ctx, pl.colTitle)}</span><span>${tx(ctx, pl.colTags)}</span
      ><span>${tx(ctx, pl.colStatus)}</span><span></span>
    </div>
    <ul class="pindex__list" role="list">
      ${projects.map((p) =>
        row(ctx, p, `${idPrefix}-${p.slug}`, level, chapters.has(p.slug), peek),
      )}
    </ul>
    <p class="pindex__indicator" aria-hidden="true" data-pindex-indicator></p>
    ${
      peek
        ? html`<figure class="pindex__peek" aria-hidden="true" data-pindex-peek>
            <img alt="" width="1200" height="800" decoding="async" />
          </figure>`
        : null
    }
  </div>`;
}

function row(
  ctx: Ctx,
  p: Project,
  id: string,
  level: 2 | 3 | 4,
  hasChapter: boolean,
  peek: boolean,
): SafeHtml {
  const { ui, tags } = ctx.content;
  const pl = ui.projectList;
  const repos = p.links.filter((l) => l.kind === 'repo');
  const extra = p.links.filter((l) => l.kind !== 'repo');
  const kind = repos.length === 1 ? 'link' : repos.length > 1 ? 'group' : 'soon';
  const ids = {
    tags: `${id}-t`,
    status: `${id}-s`,
    sum: `${id}-d`,
    links: `${id}-l`,
  };
  const describedBy = [ids.status, p.tags.length ? ids.tags : null, ids.sum]
    .filter(Boolean)
    .join(' ');
  const newTab = tx(ctx, ui.buttons.opensInNewTab);
  const title = html`<span class="prow__title-text">${tx(ctx, p.title)}</span>`;

  let hit: SafeHtml;
  let end: SafeHtml;
  if (kind === 'link') {
    const r = repos[0]!;
    hit = html`<a
      class="prow__hit"
      href="${r.url}"
      target="_blank"
      rel="noopener noreferrer"
      aria-describedby="${describedBy}"
      >${title}<span class="visually-hidden"> (${tx(ctx, ui.buttons.openRepo)}, ${newTab})</span></a
    >`;
    end = html`<span class="prow__end prow__arrow" aria-hidden="true">↗</span>`;
  } else if (kind === 'group') {
    hit = html`<button
      class="prow__hit"
      type="button"
      aria-expanded="true"
      aria-controls="${ids.links}"
      aria-describedby="${describedBy}"
    >
      ${title}<span class="visually-hidden"
        >, ${tx(ctx, fmt(ui.buttons.reposCount, { n: repos.length }))}</span
      >
    </button>`;
    end = html`<span class="prow__end prow__toggle" aria-hidden="true"
      ><span class="prow__count">${repos.length}</span><span class="prow__plus"></span
    ></span>`;
  } else {
    hit = title;
    end = html`<span class="prow__end prow__soon">${tx(ctx, pl.repoSoon)}</span>`;
  }

  const tagList = p.tags.map((k) => tags[k] ?? same(k));
  const poster = peek && p.chapter ? media(ctx, p.chapter.poster.assembled) : null;
  // Атрибуты строки одной вставкой: тег <li class="prow…"> остаётся в одной строке
  // (tests/static/check-dist.mjs считает строки индекса по нему).
  const attrs = html`data-project="${p.slug}" ${poster ? html`data-poster="${poster}"` : null}`;
  return html`<li class="prow prow--${kind}" ${attrs} data-reveal-item>
    <div class="prow__head">
      ${raw(`<h${level} class="prow__title">`)}${hit}${raw(`</h${level}>`)}
      ${
        tagList.length
          ? html`<span class="prow__tags" id="${ids.tags}"
              ><span class="visually-hidden">${tx(ctx, pl.colTags)}: </span>${tagList.map(
                (tag, i) =>
                  html`${i ? raw('<span class="prow__sep" aria-hidden="true"> · </span>') : null}<span
                      class="prow__tag"
                      >${tx(ctx, tag)}</span
                    >`,
              )}</span
            >`
          : html`<span class="prow__tags"></span>`
      }
      <span class="prow__status" id="${ids.status}" data-status="${p.status}"
        ><span class="visually-hidden">${tx(ctx, pl.colStatus)}: </span
        ><i class="prow__mark" aria-hidden="true"></i>${tx(ctx, ui.status[p.status])}</span
      >
      ${end}
      <p class="prow__summary" id="${ids.sum}">${tx(ctx, p.summary)}</p>
    </div>
    ${
      kind === 'group'
        ? html`<ul class="prow__links" id="${ids.links}" role="list" data-lenis-prevent>
            ${repos.map(
              (l) =>
                html`<li>
                  <a href="${l.url}" target="_blank" rel="noopener noreferrer" data-arrow
                    >${l.label}<span class="visually-hidden"> (${newTab})</span></a
                  >
                </li>`,
            )}
          </ul>`
        : null
    }
    ${
      hasChapter
        ? html`<p class="prow__chapter">
            <a class="text-link" href="#project-${p.slug}"
              >${tx(ctx, ui.showcase.view)}<span class="visually-hidden"
                >: ${tx(ctx, p.title)}</span
              >
              <span aria-hidden="true">↑</span></a
            >
          </p>`
        : null
    }
    ${
      extra.length
        ? html`<ul class="prow__extra" role="list">
            ${extra.map(
              (l) =>
                html`<li>
                  <a href="${l.url}" target="_blank" rel="noopener noreferrer"
                    >${tx(ctx, pl.linkKind[l.kind])}: ${l.label}<span class="visually-hidden">
                      (${newTab})</span
                    ></a
                  >
                </li>`,
            )}
          </ul>`
        : null
    }
  </li>`;
}
