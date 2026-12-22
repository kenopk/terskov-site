import { html, jsonScript, type SafeHtml } from '../html';
import { fmt, tx, type Ctx } from '../context';
import { media } from '../layout';
import { TODO_MARK, type Certificate, type I18nText } from '../../content/schema';

/**
 * Лист 2: альбом документов (spec §7) и окно просмотра (spec §8).
 * Альбом — таблица с общими линиями (не карточки): номер позиции, миниатюра,
 * короткое название, год и часы. Без JS ячейка — ссылка на скан первой страницы;
 * с JS открывает нативный <dialog> (src/ui/viewer.ts). Исходных PDF на сайте нет:
 * просмотр картинками, без скачивания и без pdf.js.
 */

const dm = (iso: string) => iso.split('-').reverse().slice(0, 2).join('.');
const dmy = (iso: string) => iso.split('-').reverse().join('.');
const yearOf = (s: string) => /^20\d{2}/.exec(s)?.[0] ?? null;

/** Год обучения: конец периода, иначе дата выдачи; нет даты — [УТОЧНИТЬ]. */
export function certYear(c: Certificate): string {
  return yearOf(c.date.to ?? '') ?? yearOf(c.date.issued) ?? TODO_MARK;
}

/** Период для окна: «23.09–11.11.2025», «12.01.2026–30.06.2026», «03.07.2026», «2026». */
export function certPeriod(c: Certificate): string {
  const { from, to, issued } = c.date;
  if (from && to)
    return yearOf(from) === yearOf(to) ? `${dm(from)}–${dmy(to)}` : `${dmy(from)}–${dmy(to)}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(issued)) return dmy(issued);
  return issued;
}

const hoursOf = (c: Certificate) => (typeof c.hours === 'number' ? c.hours : null);

/** «2026, 110 ч» / «2025» / [УТОЧНИТЬ]. */
function meta(ctx: Ctx, c: Certificate): SafeHtml {
  const E = ctx.content.ui.education;
  const year = certYear(c);
  const h = hoursOf(c);
  if (year === TODO_MARK)
    return html`<span class="tbd">${tx(ctx, { ru: TODO_MARK, en: '[TBD]' })}</span>`;
  return h ? html`${year}, ${tx(ctx, fmt(E.hours, { n: h }))}` : html`${year}`;
}

export function album(ctx: Ctx): SafeHtml | null {
  const { certificates, ui } = ctx.content;
  if (!certificates.length) return null;
  const E = ui.education;
  return html`<div class="album-wrap">
    <h3 class="visually-hidden" id="album-title">${tx(ctx, E.album)}</h3>
    <ol class="album" role="list" aria-labelledby="album-title" data-draw="table">
      ${certificates.map((c, i) => {
        const page = c.pages[0]!;
        return html`<li class="album__item">
          <a
            class="album__cell"
            href="${media(ctx, page.src)}"
            data-cert="${String(i)}"
            aria-haspopup="dialog"
          >
            <span class="album__pos" aria-hidden="true">${String(i + 1)}</span>
            <span class="album__thumb"
              ><img
                src="${media(ctx, c.thumb.src)}"
                alt=""
                width="${String(c.thumb.w)}"
                height="${String(c.thumb.h)}"
                loading="lazy"
                decoding="async"
            /></span>
            <span class="album__caption">
              <span class="album__title">${tx(ctx, c.short)}</span>
              <span class="album__meta note">${meta(ctx, c)}</span>
              <span class="album__open" aria-hidden="true">${tx(ctx, E.open)}</span>
            </span>
          </a>
        </li>`;
      })}
    </ol>
  </div>`;
}

/**
 * Окно просмотра: нативный <dialog> + showModal() (фокус внутри, Esc, ::backdrop).
 * Строка-штамп сверху (поз., документ, организация, период, часы, «Закрыть»),
 * страницы столбиком, нижняя строка (соседние документы, страница, масштаб,
 * подсказка). Наполняет src/ui/viewer.ts из <script id="certs-data">.
 */
export function viewerDialog(ctx: Ctx): SafeHtml | null {
  const { certificates, ui } = ctx.content;
  if (!certificates.length) return null;
  const V = ui.viewer;
  const pick = (k: keyof typeof V) => ({ ru: V[k].ru, en: V[k].en });
  const data = {
    ui: {
      of: pick('of'),
      page: pick('page'),
      pageOf: pick('pageOf'),
      zoomFit: pick('zoomFit'),
      zoomFull: pick('zoomFull'),
      loading: pick('loading'),
      error: pick('error'),
      originalLang: pick('originalLang'),
    },
    items: certificates.map((c) => ({
      slug: c.slug,
      short: c.short,
      title: c.title,
      org: c.org,
      period: certPeriod(c),
      hours: hoursOf(c) ?? TODO_MARK,
      pages: c.pages.map((p) => ({ src: media(ctx, p.src), w: p.w, h: p.h })),
    })),
  };
  const cell = (cls: string, label: I18nText, attr: string, extra = '') =>
    html`<div class="vcell ${cls}">
      <span class="cell__label">${tx(ctx, label)}</span
      ><span class="cell__value" data-v-${attr} ${extra ? html`${extra}` : null}></span>
    </div>`;
  return html`<dialog class="viewer" data-viewer aria-labelledby="viewer-title" data-lenis-prevent>
      <div class="viewer__sheet">
        <div class="viewer__top">
          ${cell('vcell--pos', V.pos, 'pos')}
          <div class="vcell vcell--doc">
            <span class="cell__label">${tx(ctx, V.doc)}</span
            ><span
              class="cell__value viewer__title"
              id="viewer-title"
              lang="ru"
              data-v-title
            ></span>
          </div>
          ${cell('vcell--org', V.org, 'org')} ${cell('vcell--period', V.period, 'period')}
          ${cell('vcell--hours', V.hours, 'hours')}
          <button class="vcell viewer__close" type="button" data-v-close>
            ${tx(ctx, V.close)}
          </button>
        </div>
        <div class="viewer__pages" data-v-pages tabindex="-1"></div>
        <div class="viewer__bottom">
          <button class="viewer__nav viewer__nav--prev" type="button" data-v-prev>
            ${tx(ctx, V.prev)}
          </button>
          <span class="viewer__stat draft" data-v-page></span>
          <span class="viewer__stat viewer__zoom draft" data-v-zoom></span>
          <span class="viewer__hint note"
            ><span class="when-fine">${tx(ctx, V.hint)}</span
            ><span class="when-coarse">${tx(ctx, V.hintTouch)}</span></span
          >
          <button class="viewer__nav viewer__nav--next" type="button" data-v-next>
            ${tx(ctx, V.next)}
          </button>
        </div>
      </div>
    </dialog>
    <script type="application/json" id="certs-data">
      ${jsonScript(data)}
    </script>`;
}
