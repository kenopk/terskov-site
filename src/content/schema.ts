/**
 * Схемы контента (Zod 4). Единственный источник правды о том, какие поля
 * допустимы в content/*.json и content/projects/<slug>/project.json.
 * Тексты интерфейса и страниц живут в content/, здесь — только структура.
 *
 * Формат текстов — как у копирайтера (docs/copy/copy.json): каждый текстовый
 * узел — пара { ru, en }. Ключи, начинающиеся с «_», служебные: схема их
 * пропускает (`looseNotes`), на сайт они не выводятся.
 */
import { z } from 'zod';

/** Маркер «данных нет — уточнить у владельца» (ТЗ §16). */
export const TODO_MARK = '[УТОЧНИТЬ]';
/** Все маркеры незавершённого текста; находятся проверкой и показываются как предупреждения. */
export const DRAFT_MARKERS = ['[УТОЧНИТЬ]', '[ЗАПОЛНИТЬ', '[ЧЕРНОВИК]'] as const;
export const hasDraftMarker = (s: string) => DRAFT_MARKERS.some((m) => s.includes(m));

export const LANGS = ['ru', 'en'] as const;
export type Lang = (typeof LANGS)[number];

const text = z.string().trim().min(1, 'пустая строка');

/** Пара «русский + английский»; оба языка обязательны (ТЗ §8, §9). */
export const i18nText = z.strictObject({ ru: text, en: text });
export type I18nText = z.infer<typeof i18nText>;

const i18nTextMax = (max: number) =>
  z.strictObject({
    ru: text.max(max, `не длиннее ${max} символов`),
    en: text.max(max, `не длиннее ${max} символов`),
  });

/**
 * strictObject, который пропускает служебные ключи «_…» (заметки людей).
 * Любой другой незнакомый ключ — ошибка (опечатка в имени поля).
 */
function strictWithNotes<T extends z.ZodRawShape>(shape: T) {
  return z.preprocess((v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    return Object.fromEntries(Object.entries(v).filter(([k]) => !k.startsWith('_')));
  }, z.strictObject(shape));
}

const httpsUrl = z.url({ protocol: /^https$/, error: 'нужен адрес вида https://…' });

/** Путь к файлу внутри репозитория, от корня: «assets/images/…». */
const repoPath = z
  .string()
  .regex(/^assets\/[A-Za-z0-9._\-/{}]+$/, 'путь от корня репозитория, начинается с assets/');

/* ------------------------------------------------------------------ */
/* project.json                                                        */
/* ------------------------------------------------------------------ */

export const PROJECT_STATUSES = ['idea', 'in-progress', 'done'] as const;
export const LINK_KINDS = ['repo', 'demo', 'docs'] as const;

/** Диапазон лет «2025–2026» (короткое тире, как в типографике копирайтера). */
export const YEAR_RANGE_RE = /^(20\d{2})–(20\d{2})$/;

/**
 * year — необязательное служебное поле: владелец решил год на сайте не показывать,
 * только статус (ответы на КТ1, 2026-12-19). Поле можно не указывать или указать null;
 * если указано — число (2000–2100), диапазон "2025–2026" или "[УТОЧНИТЬ]". На сайт не выводится.
 */
export const projectYear = z
  .union(
    [
      z.number().int().min(2000).max(2100),
      z
        .string()
        .regex(YEAR_RANGE_RE)
        .refine((s) => {
          const m = YEAR_RANGE_RE.exec(s);
          return !!m && Number(m[1]) < Number(m[2]);
        }),
      z.literal(TODO_MARK),
    ],
    { error: `число (2026), диапазон через короткое тире ("2025–2026"), "${TODO_MARK}" или null` },
  )
  .nullable()
  .optional();

export const projectLink = z.strictObject({
  label: text,
  url: httpsUrl,
  kind: z.enum(LINK_KINDS, { error: `одно из: ${LINK_KINDS.join(', ')}` }),
});

/** Тег — ключ словаря content/tags.json (латиница, цифры, дефис). Неизвестный ключ — предупреждение. */
const tagKey = z
  .string()
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'ключ тега из content/tags.json: латиница, цифры, дефис')
  .max(32, 'тег не длиннее 32 символов');

/** id якоря модели: узел hotspot_<id> в GLB (латиница, цифры, подчёркивание, дефис). */
const hotspotId = z.string().regex(/^[a-z0-9][a-z0-9_-]*$/, 'латиница, цифры, «_» или «-»');

/**
 * Витрина проекта на главной (docs/ux/showcase.md §1.2, §1.6): глава с 3D-моделью.
 * model — ключ в assets/models/projects/manifest.json (файл, explode, camera, превью);
 * poster — свои кадры, иначе previews из manifest; tagline — одна строка ≤ 80 знаков
 * (нет — выводится summary); hotspots — подписи якорей hotspot_<id> (≤ 4; нет —
 * нейтральные названия из manifest); temporaryModel — метка «условная модель»
 * (нет — manifest.temporary).
 */
export const showcaseSchema = strictWithNotes({
  model: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'ключ модели в manifest.json'),
  /** Короткое название для рейки глав и меню (≤ 24 знаков); нет — title. */
  shortTitle: i18nTextMax(24).optional(),
  poster: z.strictObject({ assembled: repoPath, exploded: repoPath.optional() }).optional(),
  tagline: i18nTextMax(80).optional(),
  hotspots: z
    .array(strictWithNotes({ id: hotspotId, label: i18nTextMax(40) }))
    .max(4, 'не больше 4 подписей на модель')
    .optional(),
  temporaryModel: z.boolean().optional(),
});
export type ShowcaseData = z.infer<typeof showcaseSchema>;

/** assets/models/projects/manifest.json (ведут 3D): только поля, нужные странице. */
export const modelsManifestSchema = z.object({
  version: z.number(),
  projects: z.record(
    z.string(),
    z.object({
      file: z.string(),
      bytes: z.number().optional(),
      temporary: z.boolean().optional(),
      alt: i18nText.optional(),
      hotspots: z.array(z.object({ node: z.string(), label: i18nText.optional() })).optional(),
      previews: z.array(z.string()).optional(),
    }),
  ),
});
export type ModelsManifest = z.infer<typeof modelsManifestSchema>;

export const projectSchema = strictWithNotes({
  title: i18nText,
  summary: i18nTextMax(160),
  year: projectYear,
  status: z.enum(PROJECT_STATUSES, { error: `одно из: ${PROJECT_STATUSES.join(', ')}` }),
  tags: z.array(tagKey).max(8, 'не больше 8 тегов'),
  links: z.array(projectLink),
  order: z.number({ error: 'число' }).finite(),
  featured: z.boolean({ error: 'true или false' }),
  cover: repoPath.optional(),
  /** Глава-витрина на главной (только featured). */
  showcase: showcaseSchema.optional(),
});
export type ProjectData = z.infer<typeof projectSchema>;
export type ProjectLink = z.infer<typeof projectLink>;

/** content/tags.json: { "esp-idf": { "ru": "ESP-IDF", "en": "ESP-IDF" }, … } */
export const tagsSchema = z.record(tagKey, i18nText);
export type TagsData = z.infer<typeof tagsSchema>;

/* ------------------------------------------------------------------ */
/* site.json                                                           */
/* ------------------------------------------------------------------ */

/**
 * Листы главной v3 «Чертёж» (порядок — site.json → layout.order; id совпадают с
 * drone.config.json → sections): 1 О себе (hero), 2 Образование, 3 Опыт, 4 Пет-проекты,
 * 5 Контакты (подвал-основная надпись).
 */
export const SECTION_IDS = ['hero', 'education', 'experience', 'projects', 'contacts'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

const sectionId = z.enum(SECTION_IDS, { error: `одно из: ${SECTION_IDS.join(', ')}` });
const textSide = z.enum(['left', 'right', 'center'], { error: 'left, right или center' });

/** Ссылка контакта: https://…, mailto:… или заготовка с маркером [ЗАПОЛНИТЬ…] (выводится текстом). */
const contactUrl = z
  .string()
  .refine(
    (s) => hasDraftMarker(s) || /^(https:\/\/|mailto:)\S+$/.test(s),
    'https://…, mailto:… или заготовка с [ЗАПОЛНИТЬ: …]',
  );

const photoLayer = z.strictObject({
  /** Шаблон пути: {w} — ширина, {ext} — формат. */
  pattern: repoPath.refine(
    (s) => s.includes('{w}') && s.includes('{ext}'),
    'шаблон должен содержать {w} и {ext}',
  ),
  /** Форматы по убыванию предпочтения; последний — запасной для <img>. */
  formats: z.array(z.enum(['avif', 'webp', 'jpg', 'png'])).min(1),
});

const photoLayers = z.strictObject({
  /** Цельный кадр: запасной <img> без WebP/AVIF и статичный кадр. */
  field: photoLayer,
  /** Небо (ниже горизонта залито цветом неба). */
  sky: photoLayer,
  /** Холм с прозрачностью выше горизонта. */
  hill: photoLayer,
});

const intrinsicSize = z.strictObject({ width: z.number().int(), height: z.number().int() });

/**
 * Набор версий фото для своего кадра (например, портретный 3:4): подключается
 * в <picture> как <source media> раньше основного набора.
 */
const photoSet = z.strictObject({
  /** Медиазапрос, при котором браузер берёт этот набор: "(max-aspect-ratio: 1/1)". */
  media: text,
  intrinsic: intrinsicSize,
  widths: z.array(z.number().int().positive()).min(1),
  /** Атрибут sizes для этого набора (ширина картинки при object-fit: cover). */
  sizes: text,
  layers: photoLayers,
});

export const siteSchema = strictWithNotes({
  /** full — ФИО (в листе 1 по строкам), initials — шапка и штамп, surname — шапка телефона. */
  name: z.strictObject({ full: i18nText, short: i18nText, initials: i18nText, surname: i18nText }),
  role: i18nText,
  /** Лист 1 «О себе»: дата рождения (ISO) и уровень образования. */
  about: z.strictObject({
    birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'ГГГГ-ММ-ДД'),
    education: i18nText,
  }),
  direction: i18nText,
  zeroToHundred: i18nText,
  zeroToHundredShort: i18nText,
  russianComponents: i18nText,
  intro: i18nText,
  meta: z.strictObject({
    title: i18nText,
    description: i18nTextMax(160),
    favicon: repoPath.nullable(),
    ogImage: repoPath.nullable(),
  }),
  /**
   * Свой домен без https:// и пути, например "terskovalexanderilich.com"; null — GitHub Pages.
   * При заданном домене сборка берёт SITE_URL = https://<домен>/ и кладёт dist/CNAME
   * (scripts/site-url.mjs, docs/architecture/README.md «Свой домен»).
   */
  domain: z
    .string()
    .regex(
      /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/,
      'домен без https:// и пути, строчными: terskovalexanderilich.com',
    )
    .nullable(),
  /** PDF-резюме по языкам; null — ссылки на PDF не выводятся (файла ещё нет). */
  resume: z.strictObject({ ru: repoPath, en: repoPath }).nullable(),
  background: z.strictObject({
    author: text,
    rightsHolder: text,
    /** Лицензия/права фото (ТЗ §6). */
    license: i18nText,
    source: httpsUrl,
    /** Размер основного кадра (16:9, кроп оригинала). */
    intrinsic: intrinsicSize,
    /** Ширины подготовленных версий; больше intrinsic.width не растягиваем. */
    widths: z.array(z.number().int().positive()).min(1),
    /** Атрибут sizes основного набора (и imagesizes у preload). */
    sizes: text.default('100vw'),
    layers: photoLayers,
    /** Портретный кадр (3:4): телефоны и планшеты в портрете. */
    portrait: photoSet.optional(),
  }),
  layout: z.strictObject({
    /** Порядок секций главной страницы; каждая секция не более одного раза. */
    order: z
      .array(sectionId)
      .min(1)
      .refine((a) => new Set(a).size === a.length, 'секции не должны повторяться'),
    /** С какой стороны текст секции; дрон уходит в противоположную (ТЗ §6). */
    textSide: z.partialRecord(sectionId, textSide),
    /** Сколько проектов показывать на главной (featured, по order). */
    featuredLimit: z.number().int().min(1).max(20),
  }),
  sections: z.strictObject({
    skills: z.strictObject({
      heading: i18nText,
      items: z.array(z.strictObject({ label: i18nText, text: i18nText })).min(1),
    }),
    experience: z.strictObject({
      heading: i18nText,
      /** Пояснение курсивом в строке заголовка листа. */
      note: i18nText,
      present: i18nText,
      items: z.array(
        z.strictObject({
          org: i18nText,
          position: i18nText,
          period: i18nText,
          start: z.string().regex(/^\d{4}-\d{2}$/, 'ГГГГ-ММ'),
          end: z
            .string()
            .regex(/^\d{4}-\d{2}$/, 'ГГГГ-ММ')
            .nullable(),
          points: z.array(i18nText),
        }),
      ),
    }),
    /** Лист 2: таблица пути (позиции по порядку); документы — src/content/certificates.json. */
    education: z.strictObject({
      heading: i18nText,
      note: i18nText,
      items: z
        .array(
          z.strictObject({
            org: i18nText,
            what: i18nText,
            /** Годы: «2026», «2023–2026» или [УТОЧНИТЬ] — одинаково в обоих языках. */
            years: text,
          }),
        )
        .min(1),
    }),
    contacts: z.strictObject({
      heading: i18nText,
      note: i18nText,
      lead: i18nText,
      items: z.array(
        z.strictObject({
          id: z.enum(['email', 'telegram', 'github', 'gitflic', 'other']),
          label: i18nText,
          /** Видимый текст: адрес, ник. Пока данных нет — "[ЗАПОЛНИТЬ: …]". */
          value: text,
          url: contactUrl.optional(),
        }),
      ),
    }),
  }),
});
export type SiteData = z.infer<typeof siteSchema>;

/* ------------------------------------------------------------------ */
/* ui.json — словарь интерфейса (пары ru/en)                            */
/* ------------------------------------------------------------------ */

const pairs = <K extends string>(keys: readonly K[]) =>
  strictWithNotes(Object.fromEntries(keys.map((k) => [k, i18nText])) as Record<K, typeof i18nText>);

export const uiSchema = strictWithNotes({
  nav: pairs([
    'label',
    'skipToContent',
    'about',
    'skills',
    'experience',
    'education',
    'projects',
    'contacts',
    'menuOpen',
    'menuClose',
  ]),
  buttons: pairs([
    'allProjects',
    'openRepo',
    'reposCount',
    'downloadCv',
    /** «Резюме, PDF» — ссылка в шапке, контактах и подвале (есть site.resume). */
    'resume',
    /** Подпись строки контактов и текст её ссылки. */
    'resumeRow',
    'resumeOpen',
    'backToTop',
    'backHome',
    'opensInNewTab',
  ]),
  langSwitch: strictWithNotes({
    label: i18nText,
    current: i18nText,
    other: i18nText,
    ariaToOther: i18nText,
    /** Самоназвания языков: «Русский», «English» (не переводятся). */
    names: z.strictObject({ ru: text, en: text }),
  }),
  projectList: strictWithNotes({
    heading: i18nText,
    allHeading: i18nText,
    colTitle: i18nText,
    colStatus: i18nText,
    colTags: i18nText,
    repoSoon: i18nText,
    linkKind: pairs(LINK_KINDS),
  }),
  status: pairs(PROJECT_STATUSES),
  scene: pairs(['modelTemporary', 'modelTemporaryLong', 'calloutsHeading', 'fallbackNote']),
  motion: pairs(['label']),
  showcase: pairs([
    'view',
    'temporaryModel',
    'repo',
    'repos',
    'repoSoon',
    'chapterCount',
    'hotspots',
  ]),
  footer: pairs(['copyright', 'credits', 'photoNote', 'envNote']),
  /** v3 «Чертёж»: графы шапки и штампа, листы, высотомер. */
  sheet: pairs([
    'about',
    'education',
    'experience',
    'projects',
    'contacts',
    'sheet',
    'sheets',
    'sheetOf',
    'section',
    'mail',
    'telegram',
    'resume',
    'resumeRu',
    'resumeEn',
    'theme',
    'themeDay',
    'themeNight',
    'motion',
    'motionOn',
    'motionOff',
    'lang',
    'more',
    'moreLabel',
    'goto',
    'altimeter',
    'km',
    'pos',
    'status',
  ]),
  about: pairs([
    'birth',
    'education',
    'scrollHint',
    'specs',
    'item',
    'value',
    'seeDimension',
    'still',
  ]),
  education: pairs(['org', 'what', 'orgWhat', 'years', 'album', 'open', 'hours']),
  viewer: pairs([
    'label',
    'pos',
    'of',
    'doc',
    'org',
    'period',
    'hours',
    'close',
    'prev',
    'next',
    'page',
    'pageOf',
    'zoomFit',
    'zoomFull',
    'hint',
    'hintTouch',
    'loading',
    'error',
    'originalLang',
  ]),
  experience: pairs([
    'position',
    'period',
    'chain',
    'now',
    'years1',
    'years2',
    'years5',
    'months',
    'monthNames',
    'skill',
    'skillText',
  ]),
  projects: pairs([
    'note',
    'noteMixed',
    'cells',
    'cellsLabel',
    'view',
    'letters',
    'designation',
    'name',
    'node',
    'page',
    'pageLink',
    'caption',
    'fallback',
    'spec',
    'model3d',
    'model3dShort',
    'description',
    'links',
  ]),
  contacts: pairs([
    'resumeNote',
    'resumeNotePhone',
    'phoneNote',
    'drawn',
    'date',
    'designation',
    'name',
    'siteKind',
    'city',
    'stamp',
  ]),
  pages: strictWithNotes({
    notFound: pairs(['metaTitle', 'code', 'title', 'text']),
    credits: pairs([
      'metaTitle',
      'metaDescription',
      'title',
      'photoHeading',
      'photoText',
      'envHeading',
      'envText',
      'modelHeading',
      'fontsHeading',
      'librariesHeading',
      'author',
      'license',
      'source',
    ]),
    projects: pairs(['metaDescription']),
    root: pairs(['title']),
  }),
});
export type UiData = z.infer<typeof uiSchema>;

/* ------------------------------------------------------------------ */
/* credits.json — «Авторы и лицензии»                                   */
/* ------------------------------------------------------------------ */

const textOrI18n = z.union([text, i18nText]);

export const creditsSchema = strictWithNotes({
  /** Текст о фото фона на странице «Авторы и лицензии»; нет — site.json → background.license. */
  photo: i18nText.optional(),
  items: z.array(
    z.strictObject({
      kind: z.enum(['model', 'font', 'library', 'other']),
      title: textOrI18n,
      author: textOrI18n,
      license: textOrI18n,
      /** Источник; у собственной работы может не быть. */
      url: httpsUrl.optional(),
      note: i18nText.optional(),
    }),
  ),
});
export type CreditsData = z.infer<typeof creditsSchema>;

/* ------------------------------------------------------------------ */
/* drone.config.json — только поля, которые читает страница              */
/* (файл ведёт 3D-дизайнер; остальное читает сцена)                     */
/* ------------------------------------------------------------------ */

export const droneForPageSchema = z.object({
  temporaryLabel: i18nText.optional(),
  model: z.object({ src: repoPath }).optional(),
  callouts: z
    .object({
      items: z.array(
        z.object({
          id: z.string().regex(/^[a-z0-9-]+$/, 'латиница, цифры, дефис'),
          label: i18nText,
          value: i18nText,
          source: z.string().nullable().optional(),
          side: z.string().optional(),
        }),
      ),
      /** Подложка чипа: альфа 0…1 (полупрозрачная, без blur — ТЗ §4). */
      style: z.object({ opacity: z.number().min(0).max(1).optional() }).optional(),
    })
    .optional(),
  /**
   * Атрибуция модели. title/author/license — строка или пара {ru, en};
   * source необязателен: у собственной модели внешнего источника нет (заявка 3D).
   */
  credits: z
    .object({
      title: textOrI18n,
      author: textOrI18n,
      source: httpsUrl.optional(),
      license: textOrI18n,
      licenseUrl: httpsUrl.optional(),
      changes: i18nText.optional(),
    })
    .optional(),
  /**
   * Фон WebGL (блок environment, читает src/scene/environment/presets.ts).
   * Странице нужен только для CSS-фолбэка в пререндере (--env-*), поэтому без схемы.
   */
  environment: z.unknown().optional(),
  fallback: z
    .object({
      still: z
        .object({ src: repoPath, alt: i18nText.optional(), widthVw: z.number().optional() })
        .optional(),
    })
    .optional(),
});
export type DroneForPage = z.infer<typeof droneForPageSchema>;

/* ------------------------------------------------------------------ */
/* src/content/certificates.json — диплом и сертификаты (ТЗ v3, п. 8)   */
/* ------------------------------------------------------------------ */

/**
 * Вид документа, как он назван на бланке: диплом, удостоверение о повышении
 * квалификации, свидетельство о профессии рабочего, сертификат.
 */
export const CERTIFICATE_KINDS = [
  'diploma',
  'udostoverenie',
  'svidetelstvo',
  'sertifikat',
] as const;

/** Дата ISO «2025-06-30», только год «2026» или [УТОЧНИТЬ] (в документе даты нет). */
const ISO_DAY_RE = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const certDay = z.string().regex(ISO_DAY_RE, 'дата вида 2025-06-30');
const certIssued = z.union([certDay, z.string().regex(/^20\d{2}$/), z.literal(TODO_MARK)], {
  error: `дата "2025-06-30", год "2026" или "${TODO_MARK}"`,
});

/** Картинка страницы: закрашенный WebP в assets/certs/<slug>/ и её размеры (против сдвига вёрстки). */
const certImage = z.strictObject({
  src: repoPath.refine((p) => p.startsWith('assets/certs/') && p.endsWith('.webp'), {
    error: 'картинка из assets/certs/…/*.webp',
  }),
  w: z.number().int().positive(),
  h: z.number().int().positive(),
});

export const certificateSchema = strictWithNotes({
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'латиница, цифры, дефис'),
  kind: z.enum(CERTIFICATE_KINDS),
  /** Короткое название для подписи в альбоме (v3, доска boards.py → CERT_SHORT); полное — title. */
  short: i18nText,
  /** Название программы / специальности — как в документе (только русский). */
  title: text,
  org: text,
  /** issued — дата выдачи; from/to — период обучения, если указан. */
  date: z.strictObject({ issued: certIssued, from: certDay.optional(), to: certDay.optional() }),
  /** Объём в часах, если он написан в документе одной цифрой; иначе [УТОЧНИТЬ]. */
  hours: z.union([z.number().int().positive(), z.literal(TODO_MARK)]),
  pages: z.array(certImage).min(1),
  thumb: certImage,
  /** Служебное пояснение (что ещё написано в документе, почему [УТОЧНИТЬ]). */
  note: text.optional(),
});
export type Certificate = z.infer<typeof certificateSchema>;

/** Порядок в файле = порядок на сайте: диплом первым, дальше от новых к старым. */
export const certificatesSchema = z
  .array(certificateSchema)
  .min(1)
  .refine((list) => new Set(list.map((c) => c.slug)).size === list.length, {
    error: 'slug повторяется',
  });
