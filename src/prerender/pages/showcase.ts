import { html, raw, type SafeHtml } from '../html';
import { fmt, ta, tx, type Ctx } from '../context';
import { media, pageHrefs } from '../layout';
import type { Project } from '../../content/load';
import type { I18nText } from '../../content/schema';
import type { ShowcaseProject } from '../../scene-api';

/**
 * Лист 4 «Пет-проекты» (spec §10): главы-виды и спецификация всех проектов.
 *
 * Глава — <article> 170svh с закреплённым кадром (sticky на весь экран, отступ под
 * шапку внутри): слева рамка вида (окно в сцену: модель только 3D, scene-api v5/v7),
 * в углу графа «Вид Г», через центр — штрихпунктирная ось; справа таблица проекта.
 * Выноски к узлам — после scene:chapter-visual { state: 'ready' } (src/ui/showcase.ts).
 * Постер — только запасной вариант: без WebGL, без JS, при 'error' и scene:lost.
 */

/** Только главы с моделью (featured + showcase + запись в manifest). */
export const chapterProjects = (projects: Project[]) =>
  projects.filter((p): p is Project & { chapter: NonNullable<Project['chapter']> } =>
    Boolean(p.featured && p.chapter),
  );

/** Данные глав для сцены (page-data → context.showcase). */
export function showcaseData(ctx: Ctx, projects: Project[]): ShowcaseProject[] {
  return chapterProjects(projects).map((p) => ({
    id: p.slug,
    model: media(ctx, p.chapter.model),
    manifestKey: p.chapter.key,
    hotspots: p.chapter.hotspots.map((h) => h.id),
    poster: {
      assembled: media(ctx, p.chapter.poster.assembled),
      exploded: p.chapter.poster.exploded ? media(ctx, p.chapter.poster.exploded) : null,
    },
    temporary: p.chapter.temporary,
  }));
}

/** Буква вида по номеру главы: А, Б, В… (EN — A, B, C…). */
export function viewLetter(ctx: Ctx, i: number) {
  const L = ctx.content.ui.projects.letters;
  return { ru: L.ru.split(',')[i] ?? String(i + 1), en: L.en.split(',')[i] ?? String(i + 1) };
}

/** Ссылка на описание проекта на странице «Все проекты». */
const projectHref = (ctx: Ctx, p: Project) =>
  ta(ctx, { href: pageHrefs(ctx, 'projects', `#pc-${p.slug}`) });

function chapter(ctx: Ctx, p: Project, i: number, total: number): SafeHtml {
  const { ui } = ctx.content;
  const P = ui.projects;
  const ch = p.chapter!;
  const id = `project-${p.slug}`;
  const titleId = `${id}-title`;
  const alt = ch.alt ?? p.title;
  const letter = viewLetter(ctx, i);
  // Ритм листа (QA-10 АД п. 4): первый проект — крупный вид, остальные компактнее,
  // вид у компактных чередуется слева / справа от таблицы.
  const size = i === 0 ? 'chapter--lead' : `chapter--compact chapter--${i % 2 ? 'odd' : 'even'}`;
  return html`<article
    class="chapter ${size}"
    id="${id}"
    data-chapter="${p.slug}"
    aria-labelledby="${titleId}"
    style="--chapter-i: ${String(i)}"
  >
    <div class="chapter__frame" data-chapter-frame>
      <figure class="view" data-chapter-visual data-draw="table">
        <div class="view__zone" data-scene-showcase></div>
        <p class="view__label" aria-hidden="true">
          ${tx(ctx, fmt(P.view, { letter: '' }))}${tx(ctx, letter)}
        </p>
        <span class="view__axis" aria-hidden="true"></span>
        <div class="chapter__posters" data-chapter-posters>
          <img
            class="chapter__poster"
            src="${media(ctx, ch.poster.assembled)}"
            ${ta(ctx, { alt, title: P.fallback })}
            width="1200"
            height="800"
            loading="lazy"
            decoding="async"
          />
        </div>
        ${
          ch.hotspots.length
            ? html`<ul class="chapter__hotspots" data-hotspots aria-hidden="true">
                ${ch.hotspots.map(
                  (hs, k) =>
                    html`<li class="hotspot" data-hotspot="${hs.id}" style="--k: ${String(k)}">
                      <span class="hotspot__dot"></span><span class="hotspot__line"></span
                      ><span class="hotspot__label">${String(k + 1)}</span>
                    </li>`,
                )}
              </ul>`
            : null
        }
      </figure>
      <div class="view-table chapter__text" data-draw="table">
        <table class="table">
          <tbody>
            <tr class="view-table__head">
              <th scope="row">${tx(ctx, P.designation)}</th>
              <td><h3 class="view-table__title" id="${titleId}">${tx(ctx, p.title)}</h3></td>
            </tr>
            <tr>
              <th scope="row">${tx(ctx, P.name)}</th>
              <td>${tx(ctx, ch.tagline)}</td>
            </tr>
            <tr>
              <th scope="row">${tx(ctx, ui.sheet.status)}</th>
              <td data-status="${p.status}">${tx(ctx, ui.status[p.status])}</td>
            </tr>
            ${ch.hotspots.map(
              (hs, k) =>
                html`<tr data-part="${hs.id}">
                  <th scope="row">
                    <span class="view-table__pos draft-num" aria-hidden="true"
                      >${String(k + 1)}</span
                    >${tx(ctx, fmt(P.node, { n: k + 1 }))}
                  </th>
                  <td>${tx(ctx, hs.label)}</td>
                </tr>`,
            )}
            <tr>
              <th scope="row">${tx(ctx, P.page)}</th>
              <td>
                <a
                  class="link"
                  ${projectHref(ctx, p)}
                  ${ta(ctx, {
                    'aria-label': {
                      ru: `${P.pageLink.ru}: ${p.title.ru}`,
                      en: `${P.pageLink.en}: ${p.title.en}`,
                    },
                  })}
                  >${tx(ctx, P.pageLink)}</a
                >
              </td>
            </tr>
          </tbody>
        </table>
        <p class="view-table__caption draft">
          ${caption(ctx, fmt(P.caption, { n: i + 1, total }))}
        </p>
      </div>
    </div>
  </article>`;
}

/**
 * Подпись главы «Проект N из M. Модель поворачивается при прокрутке»: вторая фраза —
 * отдельно (view-table__turn), её не видно при статичном рендере (QA-8 П3-6).
 */
function caption(ctx: Ctx, pair: I18nText): SafeHtml {
  const cut = (s: string): [string, string] => {
    const k = s.indexOf('. ');
    return k < 0 ? [s, ''] : [s.slice(0, k + 1), s.slice(k + 2)];
  };
  const [ru0, ru1] = cut(pair.ru);
  const [en0, en1] = cut(pair.en);
  if (!ru1 && !en1) return tx(ctx, pair);
  return html`${tx(ctx, { ru: ru0, en: en0 })}<span class="view-table__turn">
      ${tx(ctx, { ru: ru1, en: en1 })}</span
    >`;
}

/** Главы подряд. */
export function chapters(ctx: Ctx, projects: Project[]): SafeHtml {
  const list = chapterProjects(projects);
  if (!list.length) return html``;
  // Подпись «Статичный рендер…» — одна на лист, мелко, над первой главой (QA-10 АД п. 3);
  // у каждого постера она же — в title.
  return html`<div class="chapters" data-chapters>
    <p class="chapters__fallback note">${tx(ctx, ctx.content.ui.projects.fallback)}</p>
    ${list.map((p, i) => chapter(ctx, p, i, list.length))}
  </div>`;
}

/**
 * Спецификация всех проектов (spec §10): «Поз. | Наименование | Модель 3D | Статус»;
 * «вид А…Ж» у глав, «—» у остальных; строка текущей главы подсвечена (src/ui/showcase.ts,
 * класс is-current). Строка — ссылка на описание проекта (вся строка нажимается).
 */
export function specTable(ctx: Ctx, all: Project[], featured: Project[]): SafeHtml {
  const { ui } = ctx.content;
  const P = ui.projects;
  const views = new Map(chapterProjects(featured).map((p, i) => [p.slug, i]));
  return html`<div class="spec-wrap" id="projects-index" tabindex="-1">
    <table class="table spec" data-draw="table">
      <caption class="visually-hidden">
        ${tx(ctx, P.spec)}
      </caption>
      <thead>
        <tr>
          <th scope="col" class="col-pos">${tx(ctx, ui.sheet.pos)}</th>
          <th scope="col">${tx(ctx, P.name)}</th>
          <th scope="col" class="spec__model">
            <span class="when-wide">${tx(ctx, P.model3d)}</span
            ><span class="when-narrow" aria-hidden="true">${tx(ctx, P.model3dShort)}</span>
          </th>
          <th scope="col" class="spec__status">${tx(ctx, ui.sheet.status)}</th>
        </tr>
      </thead>
      <tbody>
        ${all.map((p, i) => {
          const v = views.get(p.slug);
          return html`<tr class="spec__row" data-spec-row="${p.slug}">
            <td class="col-pos draft-num">${String(i + 1)}</td>
            <td>
              <a class="spec__link" ${projectHref(ctx, p)}>${tx(ctx, p.title)}</a>
            </td>
            <td class="spec__model draft">
              ${
                v === undefined
                  ? raw('—')
                  : html`<a class="spec__view" href="#project-${p.slug}"
                      >${tx(ctx, fmt(P.view, { letter: '' }))}${tx(ctx, viewLetter(ctx, v))}</a
                    >`
              }
            </td>
            <td class="spec__status">${tx(ctx, ui.status[p.status])}</td>
          </tr>`;
        })}
      </tbody>
    </table>
  </div>`;
}
