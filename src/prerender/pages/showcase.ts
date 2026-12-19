import { html, type SafeHtml } from '../html';
import { fmt, ta, tx, type Ctx } from '../context';
import { media } from '../layout';
import type { Project } from '../../content/load';
import type { ShowcaseProject } from '../../scene-api';

/**
 * Главы-витрины проектов (docs/ux/showcase.md §1.2, §1.6, §2, §3).
 *
 * Каждая глава — <article> длиной 130vh с закреплённым кадром (sticky 100svh):
 * в центре — 3D-модель сцены (scene-api v5: showProject / scene:hotspots), до её
 * загрузки, без WebGL и в мягком режиме — постеры «собрано / в разборе»
 * (assets/models/projects/preview/*.webp, собственные рендеры команды). Текст
 * главы — внизу слева: метка [ 02 / 07 ], название (h3), одна строка, статус,
 * кнопка репозитория. Подписи узлов — DOM-список: со сценой стоят у якорей
 * модели, без неё — по углам кадра («зрение дрона»).
 */

const pad = (n: number) => String(n).padStart(2, '0');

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

/** Стрелка «↗» — только CSS (::after), вне доступного имени ссылки (QA П3-3 → П3-2). */
function repoActions(ctx: Ctx, p: Project): SafeHtml {
  const { ui } = ctx.content;
  const S = ui.showcase;
  const newTab = tx(ctx, ui.buttons.opensInNewTab);
  const repos = p.links.filter((l) => l.kind === 'repo');
  if (!repos.length) return html`<span class="chapter__soon">${tx(ctx, S.repoSoon)}</span>`;
  if (repos.length === 1) {
    const r = repos[0]!;
    return html`<a
      class="btn btn--glass chapter__repo"
      href="${r.url}"
      target="_blank"
      rel="noopener noreferrer"
      data-magnetic
      data-arrow
      >${tx(ctx, S.repo)}<span class="visually-hidden"> ${r.label} (${newTab})</span></a
    >`;
  }
  return html`<details class="chapter__repos">
    <summary class="btn btn--glass">${tx(ctx, fmt(S.repos, { n: repos.length }))}</summary>
    <ul class="chapter__repos-list" role="list">
      ${repos.map(
        (r) =>
          html`<li>
            <a href="${r.url}" target="_blank" rel="noopener noreferrer" data-arrow
              >${r.label}<span class="visually-hidden"> (${newTab})</span></a
            >
          </li>`,
      )}
    </ul>
  </details>`;
}

function chapter(ctx: Ctx, p: Project, i: number, total: number): SafeHtml {
  const { ui } = ctx.content;
  const S = ui.showcase;
  const ch = p.chapter!;
  const id = `project-${p.slug}`;
  const titleId = `${id}-title`;
  const alt = ch.alt ?? p.title;
  // Постеры 3:2 (1200×800 или 900×600): атрибуты задают пропорцию против сдвига вёрстки.
  const [w, h] = [1200, 800];
  return html`<article
    class="chapter"
    id="${id}"
    data-chapter="${p.slug}"
    aria-labelledby="${titleId}"
    style="--chapter-i: ${String(i)}"
  >
    <div class="chapter__frame" data-chapter-frame>
      <figure
        class="chapter__visual"
        data-chapter-visual
        data-scene-showcase
        data-state="assembled"
      >
        <div class="chapter__posters" data-chapter-posters>
          <img
            class="chapter__poster chapter__poster--assembled"
            src="${media(ctx, ch.poster.assembled)}"
            ${ta(ctx, { alt })}
            width="${String(w)}"
            height="${String(h)}"
            loading="lazy"
            decoding="async"
          />
          ${
            ch.poster.exploded
              ? html`<img
                  class="chapter__poster chapter__poster--exploded"
                  src="${media(ctx, ch.poster.exploded)}"
                  alt=""
                  width="${String(w)}"
                  height="${String(h)}"
                  loading="lazy"
                  decoding="async"
                />`
              : null
          }
        </div>
        <span class="chapter__corners" aria-hidden="true"></span>
        ${
          ch.temporary
            ? html`<figcaption class="chapter__badge">
                <span aria-hidden="true">[ </span>${tx(ctx, S.temporaryModel)}<span
                  aria-hidden="true"
                >
                  ]</span
                >
              </figcaption>`
            : null
        }
      </figure>
      ${
        ch.hotspots.length
          ? html`<ul class="chapter__hotspots" data-hotspots aria-hidden="true">
              ${ch.hotspots.map(
                (hs, k) =>
                  html`<li class="hotspot" data-hotspot="${hs.id}" style="--k: ${String(k)}">
                    <span class="hotspot__ring" aria-hidden="true"></span
                    ><span class="hotspot__label">${tx(ctx, hs.label)}</span>
                  </li>`,
              )}
            </ul>`
          : null
      }
      <div class="chapter__text plate" data-env-plate>
        <p class="chapter__index">
          <span aria-hidden="true">[ ${pad(i + 1)} / ${pad(total)} ]</span
          ><span class="visually-hidden">${tx(ctx, fmt(S.chapterCount, { n: i + 1, total }))}</span>
        </p>
        <h3 class="chapter__title" id="${titleId}">${tx(ctx, p.title)}</h3>
        <p class="chapter__tagline">${tx(ctx, ch.tagline)}</p>
        ${
          ch.hotspots.length
            ? html`<ul
                class="chapter__parts"
                data-parts
                role="list"
                ${ta(ctx, { 'aria-label': S.hotspots })}
              >
                ${ch.hotspots.map(
                  (hs) =>
                    html`<li class="chapter__part" data-part="${hs.id}">${tx(ctx, hs.label)}</li>`,
                )}
              </ul>`
            : null
        }
        <div class="chapter__meta">
          <p class="chapter__status" data-status="${p.status}">
            <i class="chapter__mark" aria-hidden="true"></i>${tx(ctx, ui.status[p.status])}
          </p>
          ${repoActions(ctx, p)}
          ${
            ch.poster.exploded
              ? html`<button
                  class="btn btn--ghost chapter__explode"
                  type="button"
                  aria-pressed="false"
                  data-explode
                >
                  <span class="chapter__explode-on">${tx(ctx, S.explode)}</span
                  ><span class="chapter__explode-off">${tx(ctx, S.assemble)}</span>
                </button>`
              : null
          }
        </div>
      </div>
    </div>
  </article>`;
}

/** 7 глав подряд + «Пропустить проекты» в начале. */
export function chapters(ctx: Ctx, projects: Project[]): SafeHtml {
  const list = chapterProjects(projects);
  if (!list.length) return html``;
  return html`<div class="chapters" data-chapters>
    ${list.map((p, i) => chapter(ctx, p, i, list.length))}
  </div>`;
}

/** Ссылка «Пропустить проекты ↓» (видна при фокусе и как мелкая кнопка у заголовка). */
export function skipProjects(ctx: Ctx): SafeHtml {
  return html`<a class="skip-chapters" href="#projects-index"
    >${tx(ctx, ctx.content.ui.showcase.skip)} <span aria-hidden="true">↓</span></a
  >`;
}

export interface RailItem {
  href: string;
  label: SafeHtml;
  target: string;
  kind: 'section' | 'chapter';
}

/**
 * Рейка глав — «высотомер» (showcase.md §2, гибрид: рейка-высотомер из А):
 * ссылки-якоря работают без JS; активную отмечает src/ui/rail.ts (aria-current).
 * Видна от 1024 px; на телефоне те же пункты — в меню «Главы» (шапка).
 */
export function rail(ctx: Ctx, items: RailItem[]): SafeHtml {
  return html`<nav class="rail" data-rail ${ta(ctx, { 'aria-label': ctx.content.ui.rail.label })}>
    <p class="rail__count" aria-hidden="true">
      <span class="rail__now" data-rail-now>01</span
      ><span class="rail__total"> / ${pad(items.length)}</span>
    </p>
    <ol class="rail__list" role="list">
      ${items.map(
        (it, i) =>
          html`<li class="rail__item rail__item--${it.kind}">
            <a class="rail__link" href="${it.href}" data-rail-target="${it.target}"
              ><span class="rail__num" aria-hidden="true">${pad(i + 1)}</span
              ><span class="rail__label">${it.label}</span></a
            >
          </li>`,
      )}
    </ol>
    <span class="rail__track" aria-hidden="true"><span class="rail__fill"></span></span>
  </nav>`;
}

/** Пункты рейки главной: старт, 70 %, 7 глав, индекс, навыки, опыт, контакты. */
export function railItems(ctx: Ctx, projects: Project[]): RailItem[] {
  const { site, ui } = ctx.content;
  const R = ui.rail;
  const items: RailItem[] = [];
  for (const id of site.layout.order) {
    if (id === 'projects') {
      for (const p of chapterProjects(projects))
        items.push({
          href: `#project-${p.slug}`,
          label: tx(ctx, p.chapter.shortTitle),
          target: `project-${p.slug}`,
          kind: 'chapter',
        });
      items.push({
        href: '#projects-index',
        label: tx(ctx, R.index),
        target: 'projects-index',
        kind: 'section',
      });
    } else items.push({ href: `#${id}`, label: tx(ctx, R[id]), target: id, kind: 'section' });
  }
  return items;
}
