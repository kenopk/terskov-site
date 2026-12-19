import { html, jsonScript, raw, type SafeHtml } from './html';
import { fmt, same, t, ta, tx, type Ctx } from './context';
import { absolute, href, LANGS, otherLang, route, siteHref, type PageId } from './routes';
import { layerSources } from '../content/media';
import { hasDraftMarker, type I18nText, type SiteData } from '../content/schema';
import type { PageData } from '../lib/page-data';
import { envFrame } from './env';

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

/**
 * Встроенный в <head> скрипт (до первой отрисовки — без вспышки скрытых
 * состояний): класс .js, пропуск прелоадера при повторном визите в сессии,
 * режим движения html[data-motion="full|soft"] и data-motion-source
 * (порядок: ?motion → выбор site.motion, старое 'paused' → soft → система →
 * full; повторяет src/motion/env.ts). Storage — только в try (песочница).
 * Открыто как файл (file://) — браузеры не запускают модули, поэтому .js не
 * ставим: страница остаётся статичной, движение решает CSS по системной настройке.
 */
const HEAD_SCRIPT = `(function(d){if(location.protocol==='file:')return;d.classList.add('js');var m=null,s='default',v;try{v=new URLSearchParams(location.search).get('motion');if(v==='full'||v==='soft'){m=v;s='url'}}catch(e){}if(!m)try{v=localStorage.getItem('site.motion');if(v==='paused')v='soft';if(v==='full'||v==='soft'){m=v;s='user'}}catch(e){}if(!m){m=matchMedia('(prefers-reduced-motion: reduce)').matches?'soft':'full';s=m==='soft'?'system':'default'}d.dataset.motion=m;d.dataset.motionSource=s;try{if(sessionStorage.getItem('site.seen'))d.classList.add('no-preloader')}catch(e){}})(document.documentElement);`;

export function headCommon(ctx: Ctx): SafeHtml {
  const { site } = ctx.content;
  return html`
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <meta name="color-scheme" content="dark" />
    <meta name="theme-color" content="#0A1426" />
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
/* Фото: слои неба и холма                                              */
/* ------------------------------------------------------------------ */

type LayerName = keyof SiteData['background']['layers'];
type Source = ReturnType<typeof layerSources>[number];

/** <source> по форматам одного набора (media — только у портретного). */
function sourcesHtml(ctx: Ctx, sources: Source[], sizes: string, mediaQuery?: string) {
  const formats = [...new Set(sources.map((s) => s.format))];
  return formats.map(
    (f) =>
      html`<source
        ${mediaQuery ? html`media="${mediaQuery}"` : null}
        type="image/${f === 'jpg' ? 'jpeg' : f}"
        srcset="
          ${sources
            .filter((s) => s.format === f)
            .map((s) => `${media(ctx, s.path)} ${s.width}w`)
            .join(', ')}
        "
        sizes="${sizes}"
      />`,
  );
}

/** Запрос для основного (16:9) набора, когда есть портретный: «не портрет». */
const notQuery = (q: string) => `not all and ${q}`;

/**
 * Слой фото: портретный кадр 3:4 (если есть, media из site.json) раньше
 * основного 16:9 — браузер берёт первый подходящий <source>. sizes — ширина
 * картинки при object-fit: cover (кадр шире окна), см. design-tokens.json → photo.frames.
 */
function picture(ctx: Ctx, name: LayerName, cls: string, fallback: string, priority: boolean) {
  const site = ctx.content.site;
  const bg = site.background;
  const portrait = bg.portrait;
  const { width, height } = bg.intrinsic;
  return html`<picture class="${cls}">
    ${
      portrait
        ? sourcesHtml(
            ctx,
            layerSources(site, portrait.layers[name], portrait),
            portrait.sizes,
            portrait.media,
          )
        : null
    }
    ${sourcesHtml(ctx, layerSources(site, bg.layers[name]), bg.sizes)}
    <img
      src="${media(ctx, fallback)}"
      alt=""
      width="${width}"
      height="${height}"
      decoding="async"
      ${priority ? raw(' fetchpriority="high"') : raw(' loading="eager"')}
    />
  </picture>`;
}

/**
 * Сцена-фон: небо (z sky) → [имя в герое, z name] → холм (z hill) → холст
 * сцены (z scene). Фото — обычный DOM: без JS и при ошибке WebGL это и есть
 * статичный кадр.
 */
export function stage(ctx: Ctx, withScene: boolean): SafeHtml {
  // Фон-окружение активно: фото не нужно вовсе (ни <picture>, ни preload) — CSS-кадр
  // пресета (--env-bg) на слое .stage__env, WebGL-фон сцены рисуется в нём же.
  if (envFrame(ctx.content))
    return html`<div class="stage" aria-hidden="true">
      <div class="stage__env" data-scene-env-root></div>
      ${withScene ? html`<div id="scene-root" class="scene-root"></div>` : null}
    </div>`;
  const bg = ctx.content.site.background;
  // Запасной <img> (браузер без <picture>/форматов): версия не шире 1920 — не тянуть 3840 JPEG.
  const fallbackOf = (list: Source[]) =>
    (list.filter((s) => s.width <= 1920).at(-1) ?? list.at(-1))?.path ?? '';
  const field = layerSources(ctx.content.site, bg.layers.field).filter(
    (s) => s.format === bg.layers.field.formats.at(-1),
  );
  const hill = layerSources(ctx.content.site, bg.layers.hill).filter(
    (s) => s.format === bg.layers.hill.formats[0],
  );
  return html`<div class="stage" aria-hidden="true">
    ${picture(ctx, 'sky', 'stage__layer stage__layer--sky', fallbackOf(field), true)}
    ${picture(ctx, 'hill', 'stage__layer stage__layer--hill', fallbackOf(hill), true)}
    ${withScene ? html`<div id="scene-root" class="scene-root"></div>` : null}
  </div>`;
}

/* ------------------------------------------------------------------ */
/* Шапка, прелоадер, подвал                                            */
/* ------------------------------------------------------------------ */

const NAV: { id: string; key: 'projects' | 'skills' | 'experience' | 'contacts' }[] = [
  { id: 'projects', key: 'projects' },
  { id: 'skills', key: 'skills' },
  { id: 'experience', key: 'experience' },
  { id: 'contacts', key: 'contacts' },
];

/** Пункт меню «Главы» (телефон): тот же список, что у рейки главной. */
export interface MenuChapter {
  href: string;
  label: SafeHtml;
}

/**
 * Меню на узком экране (QA П2-4): кнопка в шапке открывает popover — работает
 * без JS (атрибут popovertarget); src/ui/menu.ts закрывает его после выбора
 * пункта и даёт запасной путь браузерам без Popover API.
 */
function menu(ctx: Ctx, page: PageId, chapters: MenuChapter[]): SafeHtml {
  const { ui } = ctx.content;
  const onHome = page === 'home';
  const sectionHref = (id: string): SafeHtml =>
    onHome ? html` href="#${id}"` : ta(ctx, { href: pageHrefs(ctx, 'home', `#${id}`) });
  return html`<div class="menu" id="site-menu" popover data-menu data-env-plate>
    <div class="menu__head">
      <p class="menu__title">${tx(ctx, ui.nav.menuOpen)}</p>
      <button
        class="menu__close"
        type="button"
        popovertarget="site-menu"
        popovertargetaction="hide"
        data-menu-close
        ${ta(ctx, { 'aria-label': ui.nav.menuClose })}
      >
        <span aria-hidden="true">×</span>
      </button>
    </div>
    <nav class="menu__nav" ${ta(ctx, { 'aria-label': ui.nav.label })}>
      <ul class="menu__list" role="list">
        ${NAV.map(
          (n) =>
            html`<li>
              <a class="menu__link" ${sectionHref(n.id)}>${tx(ctx, ui.nav[n.key])}</a>
            </li>`,
        )}
        ${resumeHrefs(ctx)
          ? html`<li>${resumeLink(ctx, 'menu__link menu__link--pdf', ui.buttons.resume)}</li>`
          : null}
      </ul>
    </nav>
    ${
      chapters.length
        ? html`<nav class="menu__chapters" ${ta(ctx, { 'aria-label': ui.showcase.chapters })}>
            <p class="menu__subtitle" aria-hidden="true">${tx(ctx, ui.showcase.chapters)}</p>
            <ol class="menu__chapter-list" role="list">
              ${chapters.map(
                (c, i) =>
                  html`<li>
                    <a class="menu__chapter" href="${c.href}"
                      ><span class="menu__num" aria-hidden="true"
                        >${String(i + 1).padStart(2, '0')}</span
                      >${c.label}</a
                    >
                  </li>`,
              )}
            </ol>
          </nav>`
        : null
    }
  </div>`;
}

function header(ctx: Ctx, page: PageId, chapters: MenuChapter[] = []): SafeHtml {
  const { site, ui } = ctx.content;
  const onHome = page === 'home';
  const sectionHref = (id: string): SafeHtml =>
    onHome ? html` href="#${id}"` : ta(ctx, { href: pageHrefs(ctx, 'home', `#${id}`) });
  return html`<header class="site-header">
    <div class="site-header__plate site-header__plate--brand" data-env-plate>
      <a
        class="site-header__brand"
        ${onHome ? raw('href="#main"') : ta(ctx, { href: pageHrefs(ctx, 'home') })}
        >${tx(ctx, site.name.short)}</a
      >
    </div>
    <div class="site-header__plate site-header__plate--tools" data-env-plate>
      <nav class="site-nav" ${ta(ctx, { 'aria-label': ui.nav.label })}>
        <ul class="site-nav__list" role="list">
          ${NAV.map(
            (n) =>
              html`<li>
                <a class="site-nav__link" ${sectionHref(n.id)}>${tx(ctx, ui.nav[n.key])}</a>
              </li>`,
          )}
        </ul>
      </nav>
      <div class="lang-switch" role="group" ${ta(ctx, { 'aria-label': ui.langSwitch.label })}>
        ${LANGS.map((l) => {
          const active = l === ctx.lang;
          return html`<a
            class="lang-switch__item${active ? ' is-active' : ''}"
            data-lang-switch="${l}"
            href="${href(ctx, l, page)}"
            hreflang="${l}"
            lang="${l}"
            ${
              active
                ? raw(' aria-current="true"')
                : html` aria-label="${t(ctx, ui.langSwitch.ariaToOther)}"`
            }
            >${l.toUpperCase()}</a
          >`;
        })}
        <span class="lang-switch__bar" aria-hidden="true"></span>
      </div>
      ${resumeLink(
        ctx,
        'site-header__pdf',
        html`<span class="site-header__pdf-long">${tx(ctx, ui.buttons.resume)}</span
          ><span class="site-header__pdf-short" aria-hidden="true">PDF</span>`,
      )}
      <button class="motion-toggle" type="button" aria-pressed="true" data-motion-toggle>
        <span class="motion-toggle__icon" aria-hidden="true"></span
        ><span class="motion-toggle__label">${tx(ctx, ui.motion.label)}</span>
      </button>
      <button
        class="menu-button"
        type="button"
        popovertarget="site-menu"
        aria-controls="site-menu"
        aria-expanded="false"
        data-menu-open
      >
        <span class="menu-button__icon" aria-hidden="true"></span
        ><span class="menu-button__label">${tx(ctx, ui.nav.menuOpen)}</span>
      </button>
    </div>
    ${motionHint(ctx)} ${menu(ctx, page, chapters)}
  </header>`;
}

/**
 * Разовая подсказка при системном reduce (system-v2.md §3 п. 6): стеклянная
 * плашка у переключателя, не модальная. Показывает src/ui/motion-toggle.ts.
 */
function motionHint(ctx: Ctx): SafeHtml {
  const { ui } = ctx.content;
  return html`<div class="motion-hint plate" data-motion-hint data-env-plate hidden>
    <p class="motion-hint__text" id="motion-hint-text">${tx(ctx, ui.motion.hint)}</p>
    <button class="motion-hint__action btn" type="button" data-motion-hint-action>
      ${tx(ctx, ui.motion.hintAction)}
    </button>
    <button
      class="motion-hint__close"
      type="button"
      data-motion-hint-close
      ${ta(ctx, { 'aria-label': ui.motion.hintClose })}
    >
      <span aria-hidden="true">×</span>
    </button>
  </div>`;
}

/** Адреса PDF-резюме по языкам (стабильные имена в dist/files/); нет файла — null. */
export function resumeHrefs(ctx: Ctx): { ru: string; en: string } | null {
  const { site } = ctx.content;
  if (!site.resume) return null;
  return { ru: media(ctx, site.resume.ru), en: media(ctx, site.resume.en) };
}

/**
 * Ссылка на PDF-резюме текущего языка (label — пара ru/en или готовая разметка);
 * нет файла — нет ссылки.
 */
export function resumeLink(
  ctx: Ctx,
  cls: string,
  label?: I18nText | SafeHtml,
): SafeHtml | null {
  const { ui } = ctx.content;
  const hrefs = resumeHrefs(ctx);
  if (!hrefs) return null;
  const text = !label ? 'PDF' : 'ru' in label ? tx(ctx, label) : label;
  return html`<a class="${cls}" target="_blank" rel="noopener" ${ta(ctx, { href: hrefs })}
    >${text}<span class="visually-hidden">
      (${tx(ctx, ui.buttons.downloadCv)}, ${tx(ctx, ui.buttons.opensInNewTab)})</span
    ></a
  >`;
}

/**
 * Прелоадер «Предполётная проверка» (motion system-v2.md S1, F3): стекло на весь
 * экран, чек-лист по реальным событиям загрузки, линейка из 96 штрихов и счётчик.
 * Виден только при html.js и первом визите в сессии; ведёт src/motion/preloader.ts.
 * Подписи строк чек-листа — на языке страницы (смена языка до конца загрузки не нужна).
 */
function preloader(ctx: Ctx): SafeHtml {
  const { ui } = ctx.content;
  const F = ui.preflight;
  const row = (id: string, label: I18nText) =>
    html`<li class="preflight__row" data-check="${id}">
      <span class="preflight__key">${label[ctx.lang]}</span><span class="preflight__lead"></span
      ><span class="preflight__val" data-check-val>···</span>
    </li>`;
  return html`<div class="preloader" id="preloader" role="status" aria-live="polite">
    <span class="visually-hidden">${tx(ctx, ui.preloader.status)}</span>
    <div class="preflight" aria-hidden="true">
      <div class="preflight__glass"></div>
      <p class="preflight__title">${F.title[ctx.lang]}</p>
      <ul class="preflight__list" role="list">
        ${row('fonts', F.fonts)} ${row('scene', F.scene)} ${row('model', F.model)}
        ${row('background', F.background)}
      </ul>
      <div class="preflight__bottom">
        <p class="preflight__counter"><span data-preflight-count>000</span></p>
        <div class="preflight__ruler" data-preflight-ruler>
          <span class="preflight__ticks"></span><span class="preflight__ticks preflight__ticks--lit"></span>
        </div>
        <span class="preflight__horizon" data-preflight-horizon></span>
      </div>
    </div>
  </div>`;
}

function footer(ctx: Ctx): SafeHtml {
  const { site, ui } = ctx.content;
  const contacts = site.sections.contacts.items;
  const item = (c: (typeof contacts)[number]) => {
    const linkable = c.url && !hasDraftMarker(c.url);
    return html`<li>
      <span class="site-footer__label">${tx(ctx, c.label)}</span> ${
        linkable
          ? html`<a
              href="${c.url}"
              ${c.url!.startsWith('https:') ? raw(' target="_blank" rel="noopener"') : null}
              >${c.value}</a
            >`
          : html`<span>${c.value}</span>`
      }
    </li>`;
  };
  const year = new Date().getFullYear();
  return html`<footer class="site-footer">
    <div class="site-footer__grid">
      <ul class="site-footer__col" role="list">
        ${contacts.filter((c) => c.id === 'email' || c.id === 'telegram').map(item)}
      </ul>
      <ul class="site-footer__col" role="list">
        ${contacts.filter((c) => c.id !== 'email' && c.id !== 'telegram').map(item)}
      </ul>
      <div class="site-footer__col">
        <p><a ${ta(ctx, { href: pageHrefs(ctx, 'credits') })}>${tx(ctx, ui.footer.credits)}</a></p>
        ${resumeLink(ctx, 'site-footer__pdf', ui.buttons.resume)}
        <p class="site-footer__note">
          ${tx(ctx, envFrame(ctx.content) ? ui.footer.envNote : ui.footer.photoNote)}
        </p>
        <p class="site-footer__note">${tx(ctx, fmt(ui.footer.copyright, { year }))}</p>
        <p>
          <a class="site-footer__top" href="#main"
            >${tx(ctx, ui.buttons.backToTop)} <span aria-hidden="true">↑</span></a
          >
        </p>
      </div>
    </div>
  </footer>`;
}

/* ------------------------------------------------------------------ */
/* Документ                                                             */
/* ------------------------------------------------------------------ */

function pageData(ctx: Ctx, page: PageId, extra: Partial<PageData>): PageData {
  const { ui } = ctx.content;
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
    preloader: Object.fromEntries(Object.entries(ui.preloader).map(([k, v]) => [k, v[ctx.lang]])),
    preflight: Object.fromEntries(
      Object.entries(ui.preflight)
        .filter(([k]) => !k.startsWith('_'))
        .map(([k, v]) => [k, v[ctx.lang]]),
    ),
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
  /** Слои фото + холст сцены (только главная). */
  scene?: boolean;
  extraData?: Partial<PageData>;
  bodyClass?: string;
  /** Пункты «Главы» в меню телефона (главная). */
  menuChapters?: MenuChapter[];
}

export function layout(
  ctx: Ctx,
  meta: PageMeta,
  body: () => SafeHtml,
  opts: LayoutOptions = {},
): string {
  const { site } = ctx.content;
  const other = otherLang(ctx.lang);
  const canonical = absolute(ctx, ctx.lang, meta.page);
  const og = site.meta.ogImage ? new URL(ctx.mediaUrl(site.meta.ogImage), ctx.siteUrl).href : null;

  // Порядок регистрации переводимых строк одинаков для ru и en: шапка → тело → подвал.
  const headerHtml = header(ctx, meta.page, opts.menuChapters ?? []);
  const pre = opts.scene ? preloader(ctx) : null;
  const bodyHtml = body();
  const footerHtml = footer(ctx);
  const bg = ctx.content.site.background;
  const avifOnly = (list: Source[]) => list.filter((s) => s.format === 'avif');
  const srcset = (list: Source[]) =>
    list.map((s) => `${media(ctx, s.path)} ${s.width}w`).join(', ');
  const env = envFrame(ctx.content);
  // Окружение активно — фото не грузим (LCP, вес): preload неба не нужен.
  const skyAvif = env ? [] : avifOnly(layerSources(site, bg.layers.sky));
  const portrait = bg.portrait;
  const skyAvifPortrait =
    portrait && !env ? avifOnly(layerSources(site, portrait.layers.sky, portrait)) : [];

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
        ${
          skyAvif.length
            ? html`<link
                rel="preload"
                as="image"
                type="image/avif"
                imagesrcset="${srcset(skyAvif)}"
                imagesizes="${bg.sizes}"
                ${portrait && skyAvifPortrait.length ? html`media="${notQuery(portrait.media)}"` : null}
                fetchpriority="high"
              />`
            : null
        }
        ${
          portrait && skyAvifPortrait.length
            ? html`<link
                rel="preload"
                as="image"
                type="image/avif"
                imagesrcset="${srcset(skyAvifPortrait)}"
                imagesizes="${portrait.sizes}"
                media="${portrait.media}"
                fetchpriority="high"
              />`
            : null
        }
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
        <a class="skip-link" href="#main">${tx(ctx, ctx.content.ui.nav.skipToContent)}</a>
        ${pre} ${headerHtml} ${stage(ctx, Boolean(opts.scene))} ${bodyHtml} ${footerHtml}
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

export { raw, route, same };
