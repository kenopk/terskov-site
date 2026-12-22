import { html, raw, type SafeHtml } from '../html';
import { fmt, ta, tx, type Ctx } from '../context';
import { layout, media, SHEETS } from '../layout';
import { chapters, showcaseData, specTable, chapterProjects } from './showcase';
import { album, viewerDialog } from './education';
import { hasDraftMarker, type I18nText } from '../../content/schema';
import { chainModel, chainWords } from './chain';
import { envFrame } from '../env';

/** [УТОЧНИТЬ] в английском тексте — [TBD] (решение руководителя после разбора). */
export const tb = (pair: I18nText): I18nText => ({
  ru: pair.ru,
  en: pair.en.split('[УТОЧНИТЬ]').join('[TBD]'),
});

/** Текст с пометкой [УТОЧНИТЬ] — красный карандаш нормоконтроля (класс tbd). */
export function marked(ctx: Ctx, pair: I18nText, cls = ''): SafeHtml {
  const draft = hasDraftMarker(pair.ru);
  const c = [cls, draft ? 'tbd' : ''].filter(Boolean).join(' ');
  return c ? html`<span class="${c}">${tx(ctx, tb(pair))}</span>` : tx(ctx, tb(pair));
}

/** Строка заголовка листа: h2 слева, пояснение курсивом справа (spec §3). */
export function sheetHead(
  ctx: Ctx,
  id: string,
  title: I18nText,
  note: SafeHtml | null,
  extra?: SafeHtml,
) {
  return html`<div class="sheet__head" data-draw="table">
    <h2 class="sheet__title" id="${id}-title">${tx(ctx, title)}</h2>
    ${note ? html`<p class="sheet__note">${note}</p>` : null} ${extra ?? null}
  </div>`;
}

/** Дата ISO «2006-09-04» → «04.09.2006». */
const dmy = (iso: string) => iso.split('-').reverse().join('.');

/**
 * Главная v3 «Чертёж» (docs/design/v3/spec.md): лист 1 «О себе» (имя на небе, факты,
 * дрон, характеристики после прилёта) → лист 2 «Образование» (путь + альбом
 * документов + окно просмотра) → лист 3 «Опыт» (размерная цепь, обязанности,
 * навыки) → лист 4 «Пет-проекты» (главы-виды с 3D + спецификация) → подвал-лист 5.
 * Хуки для анимации «черчения» — data-draw (docs/design/v3/handoff-motion.md).
 */
export function renderHome(ctx: Ctx): string {
  const { site, ui, projects, drone } = ctx.content;
  const S = site.sections;
  const featured = projects.filter((p) => p.featured).slice(0, site.layout.featuredLimit);

  const sheetAttrs = (id: string, n: number) =>
    raw(
      ` id="${id}" data-section="${id}" data-text-side="${site.layout.textSide[id as 'hero'] ?? 'left'}" data-sheet-n="${n}" aria-labelledby="${id}-title"`,
    );

  /* ---------------- лист 1: О себе ---------------- */

  /** Статичный рендер дрона без WebGL: drone.config.json → fallback.still или preview/hero.webp. */
  function droneStill(): SafeHtml | null {
    const still = drone?.fallback?.still;
    const src =
      still?.src && ctx.fileExists(still.src)
        ? still.src
        : ctx.fileExists('assets/models/preview/hero.webp')
          ? 'assets/models/preview/hero.webp'
          : null;
    if (!src) return null;
    return html`<img
      class="about__still"
      src="${media(ctx, src)}"
      ${ta(ctx, { alt: still?.alt ?? ui.about.still })}
      width="1200"
      height="800"
      loading="lazy"
      decoding="async"
    />`;
  }

  /**
   * Земля под статичным рендером (QA-10 АД п. 3, spec §6): тонкая линия горизонта
   * с засечками шагом сетки листа и отметка высоты ▽ под дроном — та же высота
   * камеры, что у высотомера (presets.ts через envFrame). Видна только без сцены.
   */
  function ground(): SafeHtml {
    const km = envFrame(ctx.content)?.altitudes(['hero'])[0];
    return html`<span class="about__ground">
      <span class="about__horizon"></span>
      ${
        km === undefined
          ? null
          : html`<span class="about__level"
              ><span class="about__level-text draft"
                >${String(km)} ${tx(ctx, ui.sheet.km)}</span
              ></span
            >`
      }
    </span>`;
  }

  /**
   * Таблица «Поз. | Характеристика | Значение» (spec §6): шесть строк из
   * drone.config.json → callouts; со сценой появляется после прилёта дрона
   * (src/ui/callouts.ts), без сцены видна сразу. Номера позиций = номера на полках
   * выносок (поз. 2–4) и у размерной линии (поз. 1).
   */
  function specs(): SafeHtml | null {
    const items = drone?.callouts?.items ?? [];
    if (!items.length) return null;
    const A = ui.about;
    return html`<div class="specs" data-callouts data-scene-avoid data-draw="table">
      <table class="table specs__table">
        <caption class="visually-hidden">
          ${tx(ctx, A.specs)}
        </caption>
        <thead>
          <tr>
            <th scope="col" class="col-pos">${tx(ctx, ui.sheet.pos)}</th>
            <th scope="col">${tx(ctx, A.item)}</th>
            <th scope="col">${tx(ctx, A.value)}</th>
          </tr>
        </thead>
        <tbody>
          ${items.map(
            (c, i) =>
              html`<tr data-callout="${c.id}" data-pos="${String(i + 1)}">
                <td class="col-pos draft-num">${String(i + 1)}</td>
                <th scope="row">${tx(ctx, c.label)}</th>
                <td class="specs__value">
                  ${
                    c.id === 'wingspan'
                      ? html`<span class="when-dim note">${tx(ctx, A.seeDimension)}</span
                          ><span class="when-nodim">${marked(ctx, c.value, 'draft')}</span>`
                      : marked(ctx, c.value, 'draft')
                  }
                </td>
              </tr>`,
          )}
        </tbody>
      </table>
    </div>`;
  }

  /*
   * Первый экран-плакат (QA-10, арт-директор п. 2): имя на всю ширину поля листа,
   * под ним размерная линия от рамки до рамки (рамка — выносная линия), над линией
   * вместо числа — пояснение «кто я» (spec §6).
   */
  const about = () => {
    const A = ui.about;
    return html`<section class="sheet sheet--about" ${sheetAttrs('hero', 1)}>
      <div class="about">
        <div class="about__id" data-scene-avoid data-env-text>
          <h1 class="hero__name about__name" id="hero-title">${tx(ctx, site.name.full)}</h1>
          <div class="about__dim">
            <span class="about__dim-arrow about__dim-arrow--l" aria-hidden="true"></span>
            <p class="about__role">${tx(ctx, site.role)}</p>
            <span class="about__dim-arrow about__dim-arrow--r" aria-hidden="true"></span>
          </div>
        </div>
        <table class="table facts" data-scene-avoid data-draw="table">
          <tbody>
            <tr>
              <th scope="row">${tx(ctx, A.birth)}</th>
              <td><span class="draft">${dmy(site.about.birthDate)}</span></td>
            </tr>
            <tr>
              <th scope="row">${tx(ctx, A.education)}</th>
              <td>${tx(ctx, site.about.education)}</td>
            </tr>
          </tbody>
        </table>
        <div class="about__drone" data-scene-zone aria-hidden="true">
          ${droneStill()}${ground()}
        </div>
        ${specs()}
        <p class="about__hint note" data-scroll-hint>
          <span class="about__arrow" aria-hidden="true"></span>${tx(ctx, A.scrollHint)}
        </p>
      </div>
      <svg class="leaders" data-leaders aria-hidden="true" focusable="false"></svg>
    </section>`;
  };

  /* ---------------- лист 2: Образование ---------------- */

  const education = () => {
    const E = ui.education;
    return html`<section class="sheet sheet--education" ${sheetAttrs('education', 2)}>
      ${sheetHead(ctx, 'education', S.education.heading, tx(ctx, S.education.note))}
      <table class="table path" data-draw="table">
        <thead>
          <tr>
            <th scope="col" class="col-pos">${tx(ctx, ui.sheet.pos)}</th>
            <th scope="col" class="path__org">
              <span class="when-wide">${tx(ctx, E.org)}</span
              ><span class="when-narrow">${tx(ctx, E.orgWhat)}</span>
            </th>
            <th scope="col" class="path__what">${tx(ctx, E.what)}</th>
            <th scope="col" class="path__years">${tx(ctx, E.years)}</th>
          </tr>
        </thead>
        <tbody>
          ${S.education.items.map(
            (it, i) =>
              html`<tr>
                <td class="col-pos draft-num">${String(i + 1)}</td>
                <th scope="row" class="path__org">${tx(ctx, it.org)}</th>
                <td class="path__what">${marked(ctx, it.what)}</td>
                <td class="path__years">${marked(ctx, { ru: it.years, en: it.years }, 'draft')}</td>
              </tr>`,
          )}
        </tbody>
      </table>
      ${album(ctx)}
    </section>`;
  };

  /* ---------------- лист 3: Опыт ---------------- */

  const experience = () => {
    const X = ui.experience;
    const items = S.experience.items;
    const chain = chainModel(ctx, items, new Date());
    // Старое место слева (по оси времени), на телефоне CSS ставит новое сверху.
    const byTime = [...items].sort((a, b) => a.start.localeCompare(b.start));
    return html`<section class="sheet sheet--experience" ${sheetAttrs('experience', 3)}>
      ${sheetHead(ctx, 'experience', S.experience.heading, tx(ctx, S.experience.note))}
      <figure
        class="chain"
        data-chain
        data-chain-end="${chain.end}"
        data-chain-data="${JSON.stringify({
          items: byTime.map((it) => ({ start: it.start, end: it.end })),
          words: chainWords(ctx),
        })}"
        data-draw="dim"
      >
        <figcaption class="visually-hidden">${tx(ctx, X.chain)}</figcaption>
        <div class="chain__field" aria-hidden="true">
          <span class="chain__axis"></span>
          ${chain.ticks.map(
            (t, i) =>
              html`<span
                class="chain__tick chain__tick--${t.kind}${i === 0 ? ' chain__tick--start' : ''}${i === chain.ticks.length - 1 ? ' chain__tick--end' : ''}"
                data-month="${t.month}"
                style="--x: ${t.x.toFixed(4)}"
                ><span class="chain__tick-label">${tx(ctx, t.label)}</span></span
              >`,
          )}
          ${chain.spans.map(
            (s, i) =>
              html`<div
                class="chain__dim${s.open ? ' chain__dim--open' : ''}"
                style="--a: ${s.a.toFixed(4)}; --b: ${s.b.toFixed(4)}"
                data-chain-span="${String(i)}"
                ${s.open ? raw(` data-chain-open="${s.from}"`) : null}
              >
                <span class="chain__ext chain__ext--a"></span
                ><span class="chain__ext chain__ext--b"></span><span class="chain__line"></span>
                <span class="chain__title">${tx(ctx, s.title)}</span
                ><span class="chain__len draft" data-chain-len>${tx(ctx, s.length)}</span>
              </div>`,
          )}
        </div>
        <ol class="visually-hidden" role="list">
          ${items.map((it) => html`<li>${tx(ctx, it.position)}: ${tx(ctx, it.period)}</li>`)}
        </ol>
      </figure>
      <table class="table duties" data-draw="table">
        <thead>
          <tr>
            ${byTime.map(
              (it) =>
                html`<th scope="col" class="duties__head" data-start="${it.start}">
                  <h3 class="duties__position">${tx(ctx, it.position)}</h3>
                  <span class="duties__period note">${tx(ctx, it.period)}</span>
                </th>`,
            )}
          </tr>
        </thead>
        <tbody>
          <tr>
            ${byTime.map(
              (it) =>
                html`<td class="duties__cell" data-start="${it.start}">
                  <ul class="dashlist" role="list">
                    ${it.points.map((pt) => html`<li>${tx(ctx, pt)}</li>`)}
                  </ul>
                </td>`,
            )}
          </tr>
        </tbody>
      </table>
      <table class="table skills" data-draw="table">
        <caption class="visually-hidden">
          ${tx(ctx, S.skills.heading)}
        </caption>
        <thead>
          <tr>
            <th scope="col" class="skills__key">${tx(ctx, X.skill)}</th>
            <th scope="col">${tx(ctx, X.skillText)}</th>
          </tr>
        </thead>
        <tbody>
          ${S.skills.items.map(
            (it) =>
              html`<tr>
                <th scope="row" class="skills__key">${tx(ctx, it.label)}</th>
                <td>${tx(ctx, it.text)}</td>
              </tr>`,
          )}
        </tbody>
      </table>
    </section>`;
  };

  /* ---------------- лист 4: Пет-проекты ---------------- */

  const petProjects = () => {
    const P = ui.projects;
    const list = chapterProjects(featured);
    const allInProgress = list.every((p) => p.status === 'in-progress');
    const note = tx(ctx, fmt(allInProgress ? P.note : P.noteMixed, { n: list.length }));
    // «~70 %» → 7 закрашенных клеток из 10 (site.json → russianComponents).
    const pct = Number(/(\d{1,3})\s?%/.exec(site.russianComponents.ru)?.[1] ?? '0');
    const filled = Math.max(0, Math.min(10, Math.round(pct / 10)));
    const cells = html`<div
      class="ru-cells"
      role="img"
      ${ta(ctx, { 'aria-label': fmt(P.cellsLabel, { n: pct }) })}
    >
      <span class="ru-cells__row" aria-hidden="true"
        >${Array.from(
          { length: 10 },
          (_, i) => html`<i class="ru-cells__cell${i < filled ? ' is-on' : ''}"></i>`,
        )}</span
      ><span class="ru-cells__count draft" aria-hidden="true"
        >${tx(ctx, fmt(P.cells, { n: filled }))}</span
      ><span class="ru-cells__note note" aria-hidden="true"
        >${tx(ctx, site.russianComponents)}</span
      >
    </div>`;
    return html`<section class="sheet sheet--projects" ${sheetAttrs('projects', 4)}>
      ${sheetHead(ctx, 'projects', ui.sheet.projects, note, cells)} ${chapters(ctx, featured)}
      ${specTable(ctx, projects, featured)}
    </section>`;
  };

  const body = () =>
    html`<main id="main" class="page page--home">
        ${about()} ${education()} ${experience()} ${petProjects()}
      </main>
      ${viewerDialog(ctx)}`;

  return layout(
    ctx,
    { page: 'home', title: site.meta.title, description: site.meta.description },
    body,
    {
      scene: true,
      bodyClass: 'has-stage',
      section: ui.sheet[SHEETS[0].key],
      extraData: { showcase: showcaseData(ctx, featured) },
    },
  );
}
