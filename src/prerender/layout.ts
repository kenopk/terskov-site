import { html, jsonScript, raw, type SafeHtml } from './html';
import { fmt, ta, tx, type Ctx } from './context';
import { absolute, href, LANGS, otherLang, route, siteHref, type PageId } from './routes';
import { type I18nText } from '../content/schema';
import type { PageData } from '../lib/page-data';
import { envFrame } from './env';
import { light as themeLight, dark as themeDark } from './theme-colors';

/**
 * Каркас страниц v3 «Чертёж» (docs/design/v3/spec.md §3–§4, §11, §12): шапка-штамп
 * с контактами (всегда на виду), рамка листа и координатная сетка над небом, слой
 * сцены, подвал — основная надпись с контактами. Листы главной — pages/home.ts.
 */

export interface PageMeta {
  page: PageId;
  title: I18nText;
  description: I18nText;
}

/** Ссылка на ассет сборки (путь от корня сайта или абсолютный URL). */
export const assetHref = (ctx: Ctx, p: string) => (/^[a-z]+:|^\//.test(p) ? p : siteHref(ctx, p));
/** Ссылка на медиафайл из assets/ (регистрирует копирование в dist/media). */
export const media = (ctx: Ctx, repoPath: string) => siteHref(ctx, ctx.mediaUrl(repoPath));

/** Пара ссылок на страницу в обоих языках (для подмены языка без перезагрузки). */
export const pageHrefs = (ctx: Ctx, page: PageId, hash = ''): I18nText => ({
  ru: href(ctx, 'ru', page) + hash,
  en: href(ctx, 'en', page) + hash,
});

/** Листы главной по порядку: id секции (= drone.config.json) и ключ названия в ui.sheet. */
export const SHEETS = [
  { id: 'hero', key: 'about' },
  { id: 'education', key: 'education' },
  { id: 'experience', key: 'experience' },
  { id: 'projects', key: 'projects' },
  { id: 'contacts', key: 'contacts' },
] as const;

/**
 * Встроенный в <head> скрипт (до первой отрисовки — без мигания темы и состояний):
 * - класс .js (кроме file:// — там модули не запускаются, страница статична);
 * - тема html[data-theme] (spec §12): ?theme=light|dark → выбор кнопкой «Тема»
 *   (localStorage site.theme) → часы устройства: светлая 07:00–18:59, тёмная иначе;
 *   data-theme-source = url | user | clock; meta theme-color = --paper темы;
 * - режим движения html[data-motion="full|soft"] и data-motion-source (порядок:
 *   ?motion → выбор site.motion, старое 'paused' → soft → система → full;
 *   повторяет src/motion/env.ts). Storage — только в try (песочница).
 * Тема без JS (и для file://) — @media (prefers-color-scheme) в токенах.
 */
const HEAD_SCRIPT = `(function(d){if(location.protocol==='file:')return;d.classList.add('js');var q=null,v,t=null,ts='clock',m=null,s='default';try{q=new URLSearchParams(location.search)}catch(e){}if(q){v=q.get('theme');if(v==='light'||v==='dark'){t=v;ts='url'}}if(!t)try{v=localStorage.getItem('site.theme');if(v==='light'||v==='dark'){t=v;ts='user'}}catch(e){}if(!t){var h=new Date().getHours();t=h>=7&&h<19?'light':'dark'}d.dataset.theme=t;d.dataset.themeSource=ts;var c=document.querySelector('meta[name="theme-color"]');if(c)c.setAttribute('content',t==='dark'?'${themeDark}':'${themeLight}');if(q){v=q.get('motion');if(v==='full'||v==='soft'){m=v;s='url'}}if(!m)try{v=localStorage.getItem('site.motion');if(v==='paused')v='soft';if(v==='full'||v==='soft'){m=v;s='user'}}catch(e){}if(!m){m=matchMedia('(prefers-reduced-motion: reduce)').matches?'soft':'full';s=m==='soft'?'system':'default'}d.dataset.motion=m;d.dataset.motionSource=s})(document.documentElement);`;

export function headCommon(ctx: Ctx): SafeHtml {
  const { site } = ctx.content;
  return html`
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="light dark" />
    <meta name="theme-color" content="${themeLight}" />
    <script>
      ${raw(HEAD_SCRIPT)};
    </script>
    ${ctx.assets.preload.map(
      (p) =>
        html`<link
          rel="preload"
          href="${assetHref(ctx, p.href)}"
          as="font"
          type="${p.type}"
          crossorigin
        />`,
    )}
    ${
      site.meta.favicon
        ? html`<link rel="icon" href="${media(ctx, site.meta.favicon)}" type="image/svg+xml" />`
        : null
    }
    ${ctx.assets.css.map((c) => html`<link rel="stylesheet" href="${assetHref(ctx, c)}" />`)}
    ${ctx.assets.js.map((j) => html`<script type="module" src="${assetHref(ctx, j)}"></script>`)}
  `;
}

/* ------------------------------------------------------------------ */
/* Слои: небо → сетка → сцена; рамка листа                              */
/* ------------------------------------------------------------------ */

/**
 * Небо (CSS-кадр пресета темы, WebGL-фон сцены рисует в нём же) → координатная
 * сетка (между холстом фона и холстом дрона: дрон перекрывает сетку) → холст сцены.
 */
export function stage(ctx: Ctx, withScene: boolean): SafeHtml {
  const env = envFrame(ctx.content);
  return html`<div class="stage" aria-hidden="true">
    <div class="stage__env" ${env ? raw(' data-scene-env-root') : null}></div>
    <div class="sheet-grid"></div>
    ${withScene ? html`<div id="scene-root" class="scene-root"></div>` : null}
  </div>`;
}

/** Рамка листа: линия s по внутренней границе, поля за рамкой — бумага (spec §3). */
const frame = (): SafeHtml =>
  html`<div class="sheet-frame" aria-hidden="true" data-draw="frame"></div>`;

/* ------------------------------------------------------------------ */
/* Резюме PDF                                                           */
/* ------------------------------------------------------------------ */

/** Адреса PDF-резюме по языкам (стабильные имена в dist/files/); нет файла — null. */
export function resumeHrefs(ctx: Ctx): { ru: string; en: string } | null {
  const { site } = ctx.content;
  if (!site.resume) return null;
  return { ru: media(ctx, site.resume.ru), en: media(ctx, site.resume.en) };
}

/** Ссылка на PDF одного языка (RU или EN) с пометкой для чтения с экрана. */
function pdfLink(ctx: Ctx, l: 'ru' | 'en', cls: string, label?: SafeHtml): SafeHtml | null {
  const { ui } = ctx.content;
  const hrefs = resumeHrefs(ctx);
  if (!hrefs) return null;
  const S = ui.sheet;
  return html`<a class="${cls}" href="${hrefs[l]}" hreflang="${l}" target="_blank" rel="noopener"
    >${label ?? l.toUpperCase()}<span class="visually-hidden">
      (${tx(ctx, l === 'ru' ? S.resumeRu : S.resumeEn)}, ${tx(ctx, ui.buttons.opensInNewTab)})</span
    ></a
  >`;
}

/** «PDF, RU / EN» — две ссылки в одной графе. */
function pdfPair(ctx: Ctx, cls: string): SafeHtml | null {
  if (!resumeHrefs(ctx)) return null;
  return html`PDF, ${pdfLink(ctx, 'ru', cls)} / ${pdfLink(ctx, 'en', cls)}`;
}

/* ------------------------------------------------------------------ */
/* Шапка-штамп                                                          */
/* ------------------------------------------------------------------ */

const contact = (ctx: Ctx, id: 'email' | 'telegram' | 'github' | 'gitflic') =>
  ctx.content.site.sections.contacts.items.find((c) => c.id === id) ?? null;

/** Ссылка на контакт; https — в новой вкладке с пометкой. */
function contactLink(ctx: Ctx, id: 'email' | 'telegram' | 'github' | 'gitflic', cls: string) {
  const c = contact(ctx, id);
  if (!c?.url) return c ? html`<span class="${cls}">${c.value}</span>` : null;
  const ext = c.url.startsWith('https:');
  return html`<a
    class="${cls}"
    href="${c.url}"
    ${ext ? raw(' target="_blank" rel="noopener"') : null}
    >${c.value}${
      ext
        ? html`<span class="visually-hidden">
            (${tx(ctx, ctx.content.ui.buttons.opensInNewTab)})</span
          >`
        : null
    }</a
  >`;
}

/** Переключатель RU / EN (подмена без перезагрузки — src/i18n/switch.ts). */
function langLinks(ctx: Ctx, page: PageId, cls: string): SafeHtml {
  const { ui } = ctx.content;
  return html`${LANGS.map((l, i) => {
    const active = l === ctx.lang;
    return html`${i ? raw('<span aria-hidden="true"> / </span>') : null}<a
        class="${cls}${active ? ' is-active' : ''}"
        data-lang-switch="${l}"
        href="${href(ctx, l, page)}"
        hreflang="${l}"
        lang="${l}"
        ${
          active
            ? raw(' aria-current="true"')
            : html` aria-label="${ui.langSwitch.ariaToOther[ctx.lang]}"`
        }
        >${l.toUpperCase()}</a
      >`;
  })}`;
}

/** Кнопка темы: значение «День / Ночь» показывает CSS по html[data-theme] — без мигания. */
function themeButton(ctx: Ctx, cls: string): SafeHtml {
  const S = ctx.content.ui.sheet;
  return html`<button class="${cls}" type="button" data-theme-toggle>
    <span class="cell__label">${tx(ctx, S.theme)}</span
    ><span class="cell__value"
      ><span class="when-light">${tx(ctx, S.themeDay)}</span
      ><span class="when-dark">${tx(ctx, S.themeNight)}</span></span
    >
  </button>`;
}

/** Кнопка «Движение: включено / выключено» (src/ui/motion-toggle.ts, aria-pressed). */
function motionButton(ctx: Ctx, cls: string): SafeHtml {
  const S = ctx.content.ui.sheet;
  return html`<button class="${cls}" type="button" aria-pressed="true" data-motion-toggle>
    <span class="cell__label">${tx(ctx, S.motion)}</span
    ><span class="cell__value"
      ><span class="when-full">${tx(ctx, S.motionOn)}</span
      ><span class="when-soft">${tx(ctx, S.motionOff)}</span></span
    >
  </button>`;
}

/** Ссылка на лист главной: на главной — якорь, на внутренних — адрес главной с якорем. */
function sheetHref(ctx: Ctx, page: PageId, id: string): SafeHtml {
  return page === 'home'
    ? html` href="#${id}"`
    : ta(ctx, { href: pageHrefs(ctx, 'home', `#${id}`) });
}

/**
 * Лист-меню «Ещё» (телефон и планшет до 1023 px, spec §4): строки по 48 px той же
 * графикой. popover — открывается и закрывается без JS (Esc, повторное нажатие,
 * клик мимо); src/ui/header.ts закрывает его после выбора пункта.
 */
function moreMenu(ctx: Ctx, page: PageId): SafeHtml {
  const { ui } = ctx.content;
  const S = ui.sheet;
  const hrefs = resumeHrefs(ctx);
  return html`<div class="more" id="more-menu" popover data-more>
    <ul class="more__list" role="list">
      ${
        hrefs
          ? html`<li>${pdfLink(ctx, 'ru', 'more__row', tx(ctx, S.resumeRu))}</li>
              <li>${pdfLink(ctx, 'en', 'more__row', tx(ctx, S.resumeEn))}</li>`
          : null
      }
      <li>${themeButton(ctx, 'more__row more__row--btn')}</li>
      <li>${motionButton(ctx, 'more__row more__row--btn')}</li>
      <li class="more__row more__row--lang">
        <span class="cell__label">${tx(ctx, S.lang)}</span
        ><span class="cell__value">${langLinks(ctx, page, 'more__lang')}</span>
      </li>
    </ul>
    <nav class="more__sheets" ${ta(ctx, { 'aria-label': S.goto })}>
      <ol class="more__list" role="list">
        ${SHEETS.map(
          (s, i) =>
            html`<li>
              <a class="more__row" ${sheetHref(ctx, page, s.id)}
                ><span class="more__num" aria-hidden="true">${String(i + 1)}</span
                >${tx(ctx, S[s.key])}</a
              >
            </li>`,
        )}
      </ol>
    </nav>
  </div>`;
}

/**
 * Шапка-штамп (spec §4): полоса бумаги у верхней линии рамки, графы разделены
 * линиями s. Всегда на виду. 1440: имя · почта · Telegram · резюме · раздел · тема ·
 * движение · язык · лист / листов. До 1023 px: фамилия · почта · Telegram · «Лист N
 * из 5» · «Ещё». Раздел и номер листа ведёт src/ui/header.ts.
 */
function header(ctx: Ctx, page: PageId, section: I18nText): SafeHtml {
  // Названия всех листов (на главной) — видно одно, текущее (src/ui/header.ts).
  const names: I18nText[] =
    page === 'home' ? SHEETS.map((s) => ctx.content.ui.sheet[s.key]) : [section];
  const { site, ui } = ctx.content;
  const S = ui.sheet;
  const onHome = page === 'home';
  const total = onHome ? SHEETS.length : 1;
  const home = onHome ? raw(' href="#main"') : ta(ctx, { href: pageHrefs(ctx, 'home') });
  const email = contact(ctx, 'email');
  const tg = contact(ctx, 'telegram');
  return html`<header class="head" data-draw="head">
    <a class="cell cell--name" ${home}
      ><span class="head__long">${tx(ctx, site.name.initials)}</span
      ><span class="head__short" aria-hidden="true">${tx(ctx, site.name.surname)}</span></a
    >
    ${
      email?.url
        ? html`<a class="cell cell--link cell--mail" href="${email.url}"
            ><span class="cell__label">${tx(ctx, S.mail)}</span
            ><span class="cell__value cell__u">${email.value}</span></a
          >`
        : null
    }
    ${
      tg?.url
        ? html`<a class="cell cell--link cell--tg" href="${tg.url}" target="_blank" rel="noopener"
            ><span class="cell__label">${tx(ctx, S.telegram)}</span
            ><span class="cell__value cell__u">${tg.value}</span
            ><span class="visually-hidden"> (${tx(ctx, ui.buttons.opensInNewTab)})</span></a
          >`
        : null
    }
    ${
      resumeHrefs(ctx)
        ? html`<div class="cell cell--wide cell--resume">
            <span class="cell__label">${tx(ctx, S.resume)}</span
            ><span class="cell__value">${pdfPair(ctx, 'cell__u cell__pdf')}</span>
          </div>`
        : null
    }
    <div class="cell cell--wide cell--section">
      <span class="cell__label">${tx(ctx, S.section)}</span
      ><span class="cell__value" data-head-section
        >${names.map(
          (nm, i) =>
            html`<span data-head-name="${String(i)}" ${i ? raw(' hidden') : null}
              >${tx(ctx, nm)}</span
            >`,
        )}</span
      >
    </div>
    ${themeButton(ctx, 'cell cell--btn cell--wide cell--theme')}
    ${motionButton(ctx, 'cell cell--btn cell--wide cell--motion')}
    <div
      class="cell cell--wide cell--lang"
      role="group"
      ${ta(ctx, { 'aria-label': ui.langSwitch.label })}
    >
      <span class="cell__label" aria-hidden="true">${tx(ctx, S.lang)}</span
      ><span class="cell__value">${langLinks(ctx, page, 'cell__u cell__lang')}</span>
    </div>
    <div class="cell cell--sheet" aria-hidden="true">
      <span class="cell__label">${tx(ctx, S.sheet)}</span
      ><span class="cell__num" data-head-sheet>1</span>
    </div>
    <div class="cell cell--sheet cell--sheets cell--wide" aria-hidden="true">
      <span class="cell__label">${tx(ctx, S.sheets)}</span
      ><span class="cell__num">${String(total)}</span>
    </div>
    <div class="cell cell--sheet-of" aria-hidden="true">
      <span class="cell__value"
        >${tx(ctx, S.sheet)} <span data-head-sheet>1</span> ${tx(ctx, { ru: 'из', en: 'of' })}
        ${String(total)}</span
      >
    </div>
    <button
      class="cell cell--btn cell--more"
      type="button"
      popovertarget="more-menu"
      aria-controls="more-menu"
      aria-expanded="false"
      data-more-open
      ${ta(ctx, { 'aria-label': S.moreLabel })}
    >
      ${tx(ctx, S.more)}
    </button>
    ${moreMenu(ctx, page)}
  </header>`;
}

/* ------------------------------------------------------------------ */
/* Высотомер (поле подшивки, ≥ 1024 px)                                 */
/* ------------------------------------------------------------------ */

/**
 * Высотомер (spec §5): засечки начала листов с высотой камеры фона (те же числа,
 * что у сцены: presets.ts через envFrame().altitudes) и маркер текущей высоты.
 * Положение засечек и маркера по прокрутке ставит src/ui/altimeter.ts; без JS
 * засечки стоят равномерно. Засечки — ссылки на листы.
 */
function altimeter(ctx: Ctx): SafeHtml | null {
  const env = envFrame(ctx.content);
  if (!env) return null;
  const S = ctx.content.ui.sheet;
  const ids = SHEETS.map((s) => s.id);
  const alt = env.altitudes(ids);
  const km = (i: number): string => {
    const a = alt[i] ?? 0;
    // Пет-проекты — длинный лист: высота растёт от его середины к следующему листу.
    if (ids[i] === 'projects' && alt[i + 1] !== undefined) {
      const b = Math.round((a + (alt[i + 1] as number)) / 2);
      return b > a ? `${a}–${b}` : String(a);
    }
    return String(a);
  };
  return html`<nav class="altimeter" data-altimeter ${ta(ctx, { 'aria-label': S.altimeter })}>
    <span class="altimeter__line" aria-hidden="true"></span>
    <ol class="altimeter__list" role="list">
      ${SHEETS.map(
        (s, i) =>
          html`<li class="altimeter__tick" style="--at: ${(i / (SHEETS.length - 1)).toFixed(3)}">
            <a
              class="altimeter__link"
              href="#${s.id}"
              data-altimeter-target="${s.id}"
              ${ta(ctx, {
                'aria-label': {
                  ru: `${S.sheet.ru} ${i + 1}: ${S[s.key].ru}, ${km(i)} ${S.km.ru}`,
                  en: `${S.sheet.en} ${i + 1}: ${S[s.key].en}, ${km(i)} ${S.km.en}`,
                },
              })}
              ><span class="altimeter__text" aria-hidden="true"
                ><span class="altimeter__km">${km(i)} ${tx(ctx, S.km)}</span
                ><span class="altimeter__name">${tx(ctx, S[s.key])}</span></span
              ></a
            >
          </li>`,
      )}
    </ol>
    <span class="altimeter__mark" aria-hidden="true" data-altimeter-mark></span>
  </nav>`;
}

/* ------------------------------------------------------------------ */
/* Подвал — лист 5 «Контакты», основная надпись                         */
/* ------------------------------------------------------------------ */

/** Строка штампа «подпись графы | значение». */
const stampRow = (label: SafeHtml, value: SafeHtml | null, cls = ''): SafeHtml =>
  html`<tr class="stamp__row${cls}">
    <th class="stamp__label" scope="row">${label}</th>
    <td class="stamp__value">${value}</td>
  </tr>`;

/**
 * Подвал (spec §11): заголовок листа, слева текст «Пишите…», справа штамп по образу
 * формы 1 (без граф «Пров.», «Т. контр.», «Н. контр.», «Утв.», децимального номера и
 * организации). На главной — лист 5 (секция сцены contacts), на внутренних — тот же штамп.
 */
function footer(ctx: Ctx, onHome: boolean): SafeHtml {
  const { site, ui } = ctx.content;
  const S = ui.sheet;
  const C = ui.contacts;
  const sec = site.sections.contacts;
  const now = new Date();
  const date = `${String(now.getMonth() + 1).padStart(2, '0')}.${now.getFullYear()}`;
  const total = onHome ? SHEETS.length : 1;
  const n = onHome ? SHEETS.length : 1;
  const attrs = onHome
    ? raw(
        ' id="contacts" data-section="contacts" data-text-side="left" data-sheet-n="5" aria-labelledby="contacts-title"',
      )
    : raw(' aria-labelledby="contacts-title"');
  return html`<footer class="sheet sheet--contacts site-footer" ${attrs}>
    <div class="sheet__head" data-draw="table">
      <h2 class="sheet__title" id="contacts-title">${tx(ctx, sec.heading)}</h2>
      <p class="sheet__note">${tx(ctx, sec.note)}</p>
    </div>
    <div class="contacts">
      <div class="contacts__text" data-draw="table">
        <p class="contacts__lead">${tx(ctx, sec.lead)}</p>
        <p class="contacts__body">
          <span class="when-wide">${tx(ctx, C.resumeNote)}</span
          ><span class="when-narrow">${tx(ctx, C.resumeNotePhone)}</span>
        </p>
        <p class="contacts__note">${tx(ctx, C.phoneNote)}</p>
        <p class="contacts__credits">
          <a class="link" ${ta(ctx, { href: pageHrefs(ctx, 'credits') })}
            >${tx(ctx, ui.footer.credits)}</a
          >
        </p>
      </div>
      <div class="stamp" data-draw="table">
        <table class="stamp__left">
          <caption class="visually-hidden">
            ${tx(ctx, C.stamp)}
          </caption>
          <tbody>
            ${stampRow(tx(ctx, C.designation), html`kenopk`, ' stamp__row--narrow')}
            ${stampRow(
              tx(ctx, C.name),
              html`${tx(ctx, site.name.full)}, ${tx(ctx, C.siteKind)}`,
              ' stamp__row--narrow',
            )}
            ${stampRow(tx(ctx, C.drawn), tx(ctx, site.name.initials))}
            ${stampRow(tx(ctx, S.mail), contactLink(ctx, 'email', 'link'))}
            ${stampRow(tx(ctx, S.telegram), contactLink(ctx, 'telegram', 'link'))}
            ${stampRow(html`GitHub`, contactLink(ctx, 'github', 'link'))}
            ${stampRow(html`GitFlic`, contactLink(ctx, 'gitflic', 'link'))}
            ${resumeHrefs(ctx) ? stampRow(tx(ctx, S.resume), pdfPair(ctx, 'link')) : null}
            ${stampRow(tx(ctx, C.date), html`<span class="draft">${date}</span>`)}
            ${stampRow(
              tx(ctx, S.sheet),
              html`<span class="draft"
                >${String(n)} ${tx(ctx, { ru: 'из', en: 'of' })} ${String(total)}</span
              >`,
              ' stamp__row--narrow',
            )}
          </tbody>
        </table>
        <div class="stamp__right" aria-hidden="true">
          <p class="stamp__code">kenopk</p>
          <div class="stamp__mid">
            <div class="stamp__title">
              <p class="stamp__name">${tx(ctx, site.name.full)}</p>
              <p class="stamp__kind">${tx(ctx, C.siteKind)}</p>
            </div>
            <div class="stamp__sheet">
              <span class="stamp__glabel">${tx(ctx, S.sheet)}</span
              ><span class="stamp__gnum">${String(n)}</span>
            </div>
            <div class="stamp__sheet">
              <span class="stamp__glabel">${tx(ctx, S.sheets)}</span
              ><span class="stamp__gnum">${String(total)}</span>
            </div>
          </div>
          <p class="stamp__city">${tx(ctx, fmt(C.city, { year: now.getFullYear() }))}</p>
        </div>
      </div>
    </div>
  </footer>`;
}

/* ------------------------------------------------------------------ */
/* Документ                                                             */
/* ------------------------------------------------------------------ */

function pageData(ctx: Ctx, page: PageId, extra: Partial<PageData>): PageData {
  return {
    lang: ctx.lang,
    page,
    base: siteHref(ctx, ''),
    here: ctx.here,
    relative: Boolean(ctx.relative),
    alternates: Object.fromEntries(
      LANGS.map((l) => [l, href(ctx, l, page)]),
    ) as PageData['alternates'],
    build: ctx.build,
    projects: ctx.content.projects.length,
    ...extra,
  };
}

/** Тексты соседнего языка по номерам из реестра — для подмены без перезагрузки. */
function altLangData(ctx: Ctx, meta: PageMeta) {
  const other = otherLang(ctx.lang);
  return {
    lang: other,
    title: meta.title[other],
    description: meta.description[other],
    url: href(ctx, other, meta.page),
    canonical: absolute(ctx, other, meta.page),
    ariaToOther: ctx.content.ui.langSwitch.ariaToOther[other],
    ariaToOtherSelf: ctx.content.ui.langSwitch.ariaToOther[ctx.lang],
    announce: `${ctx.content.ui.langSwitch.label[other]}: ${ctx.content.ui.langSwitch.names[other]}`,
    announceSelf: `${ctx.content.ui.langSwitch.label[ctx.lang]}: ${ctx.content.ui.langSwitch.names[ctx.lang]}`,
    t: ctx.i18n.pairs.map((p) => p[other]),
    a: ctx.i18n.attrs.map((a) => a.pair[other]),
  };
}

export interface LayoutOptions {
  /** Холст сцены и высотомер (только главная). */
  scene?: boolean;
  extraData?: Partial<PageData>;
  bodyClass?: string;
  /** Значение графы «Раздел» до первой прокрутки (на главной — «О себе»). */
  section?: I18nText;
}

export function layout(
  ctx: Ctx,
  meta: PageMeta,
  body: () => SafeHtml,
  opts: LayoutOptions = {},
): string {
  const { site, ui } = ctx.content;
  const other = otherLang(ctx.lang);
  const canonical = absolute(ctx, ctx.lang, meta.page);
  const og = site.meta.ogImage ? new URL(ctx.mediaUrl(site.meta.ogImage), ctx.siteUrl).href : null;
  const onHome = meta.page === 'home';

  // Порядок регистрации переводимых строк одинаков для ru и en: шапка → тело → подвал.
  const headerHtml = header(ctx, meta.page, opts.section ?? ui.sheet.about);
  const altHtml = opts.scene ? altimeter(ctx) : null;
  const bodyHtml = body();
  const footerHtml = footer(ctx, onHome);
  const env = envFrame(ctx.content);

  const doc = html`<!doctype html>
    <html
      lang="${ctx.lang}"
      dir="ltr"
      data-page="${meta.page}"
      ${env ? html`data-scene-env="${env.preset}" style="${env.style}"` : null}
    >
      <head>
        ${headCommon(ctx)}
        <title>${meta.title[ctx.lang]}</title>
        <meta name="description" content="${meta.description[ctx.lang]}" />
        <link rel="canonical" href="${canonical}" />
        ${LANGS.map((l) => html`<link rel="alternate" hreflang="${l}" href="${absolute(ctx, l, meta.page)}" />`)}
        <link rel="alternate" hreflang="x-default" href="${ctx.siteUrl}" />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="${site.name.short[ctx.lang]}" />
        <meta property="og:title" content="${meta.title[ctx.lang]}" />
        <meta property="og:description" content="${meta.description[ctx.lang]}" />
        <meta property="og:url" content="${canonical}" />
        <meta property="og:locale" content="${ctx.lang === 'ru' ? 'ru_RU' : 'en_US'}" />
        <meta property="og:locale:alternate" content="${other === 'ru' ? 'ru_RU' : 'en_US'}" />
        ${og ? html`<meta property="og:image" content="${og}" /><meta name="twitter:card" content="summary_large_image" />` : html`<meta name="twitter:card" content="summary" />`}
        <script type="application/json" id="page-data">
          ${jsonScript(pageData(ctx, meta.page, opts.extraData ?? {}))}
        </script>
      </head>
      <body class="${opts.bodyClass ?? ''}">
        <a class="skip-link" href="#main">${tx(ctx, ui.nav.skipToContent)}</a>
        ${headerHtml} ${stage(ctx, Boolean(opts.scene))} ${frame()} ${altHtml} ${bodyHtml}
        ${footerHtml}
        <p class="visually-hidden" aria-live="polite" id="live-region"></p>
        <script type="application/json" id="i18n-alt">
          ${jsonScript(altLangData(ctx, meta))}
        </script>
      </body>
    </html> `;
  return tidy(doc);
}

/** Убирает пустые строки, оставшиеся от условных вставок. */
export function tidy(doc: SafeHtml): string {
  return (
    doc.value
      .split('\n')
      .filter((line) => line.trim() !== '')
      .join('\n') + '\n'
  );
}

export { raw, route };
