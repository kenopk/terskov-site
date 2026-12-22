/**
 * Загрузка и проверка всего контента. Работает только внутри Vite
 * (import.meta.glob): при пререндере (ssrLoadModule) и в `npm run validate`.
 * В клиентский бандл не попадает.
 */
import {
  certificatesSchema,
  creditsSchema,
  DRAFT_MARKERS,
  droneForPageSchema,
  modelsManifestSchema,
  projectSchema,
  siteSchema,
  tagsSchema,
  uiSchema,
  type Certificate,
  type CreditsData,
  type DroneForPage,
  type I18nText,
  type ModelsManifest,
  type ProjectData,
  type SiteData,
  type TagsData,
  type UiData,
} from './schema';
import { check, ContentError } from './errors';

/** Папки, начинающиеся с «_», игнорируются (шаблон и черновики). */
const projectFiles = import.meta.glob<unknown>(
  ['/content/projects/*/project.json', '!/content/projects/_*/project.json'],
  { eager: true, import: 'default' },
);
const rootFiles = import.meta.glob<unknown>(
  [
    '/content/site.json',
    '/content/ui.json',
    '/content/credits.json',
    '/content/tags.json',
    '/content/drone.config.json',
  ],
  { eager: true, import: 'default' },
);

/** Диплом и сертификаты (ТЗ v3, п. 8): данные готовят исследователи, картинки — assets/certs/. */
const certificateFiles = import.meta.glob<unknown>('/src/content/certificates.json', {
  eager: true,
  import: 'default',
});

const manifestFiles = import.meta.glob<unknown>('/assets/models/projects/manifest.json', {
  eager: true,
  import: 'default',
});

export const MODELS_DIR = 'assets/models/projects';

/** Глава-витрина, собранная из project.json → showcase и manifest.json моделей. */
export interface Showcase {
  /** Ключ в manifest.json. */
  key: string;
  /** Путь к GLB от корня репозитория. */
  model: string;
  poster: { assembled: string; exploded: string | null };
  tagline: I18nText;
  /** Короткое название для рейки и меню. */
  shortTitle: I18nText;
  hotspots: { id: string; label: I18nText }[];
  temporary: boolean;
  alt: I18nText | null;
}

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface Project extends ProjectData {
  slug: string;
  /** Путь к файлу от корня репозитория — для сообщений. */
  file: string;
  /** Глава-витрина (есть showcase и модель в manifest), иначе null. */
  chapter: Showcase | null;
}

export interface Content {
  site: SiteData;
  ui: UiData;
  credits: CreditsData;
  /** Словарь тегов: ключ → { ru, en }. */
  tags: TagsData;
  /** Поля drone.config.json, нужные странице (выноски, подпись, атрибуция); null — файла нет. */
  drone: DroneForPage | null;
  /** Все проекты, отсортированы по order, затем по slug. */
  projects: Project[];
  /** manifest.json моделей проектов (ведут 3D); null — файла нет или он не читается. */
  models: ModelsManifest | null;
  /** Диплом и сертификаты по порядку альбома (лист 2). */
  certificates: Certificate[];
  /** Предупреждения: маркеры [УТОЧНИТЬ]/[ЗАПОЛНИТЬ]/[ЧЕРНОВИК] и мягкие правила. */
  warnings: string[];
}

function findMarkers(value: unknown, file: string, path: string, out: string[]): void {
  if (typeof value === 'string') {
    const m = DRAFT_MARKERS.find((mark) => value.includes(mark));
    if (m) out.push(`${file} → ${path || '(значение)'}: содержит ${m.replace(/\[|\]/g, '')}`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => findMarkers(v, file, `${path}[${i}]`, out));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith('_')) continue;
      findMarkers(v, file, path ? `${path}.${k}` : k, out);
    }
  }
}

export interface LoadOptions {
  /** true — маркеры незавершённого текста становятся ошибками (для релиза). */
  strict?: boolean;
}

export function loadContent(opts: LoadOptions = {}): Content {
  const problems: string[] = [];
  const warnings: string[] = [];

  const need = (key: string): unknown => {
    if (!(key in rootFiles)) problems.push(`${key.slice(1)}: файл не найден`);
    return rootFiles[key];
  };
  const site = check(siteSchema, need('/content/site.json'), 'content/site.json', problems);
  const ui = check(uiSchema, need('/content/ui.json'), 'content/ui.json', problems);
  const credits = check(
    creditsSchema,
    need('/content/credits.json'),
    'content/credits.json',
    problems,
  );

  const tags = check(tagsSchema, need('/content/tags.json'), 'content/tags.json', problems);
  const droneRaw = rootFiles['/content/drone.config.json'];
  // drone.config.json ведёт 3D-дизайнер: ошибка в нём не роняет сборку страницы,
  // а только убирает выноски и атрибуцию модели (предупреждение).
  let drone: DroneForPage | null = null;
  if (droneRaw !== undefined) {
    const soft: string[] = [];
    drone = check(droneForPageSchema, droneRaw, 'content/drone.config.json', soft) ?? null;
    warnings.push(...soft.map((w) => `${w} (выноски не выводятся)`));
  }

  // manifest.json моделей ведут 3D: ошибка в нём убирает модели глав (остаются постеры/текст).
  let models: ModelsManifest | null = null;
  const manifestRaw = manifestFiles['/assets/models/projects/manifest.json'];
  if (manifestRaw !== undefined) {
    const soft: string[] = [];
    models = check(modelsManifestSchema, manifestRaw, `${MODELS_DIR}/manifest.json`, soft) ?? null;
    warnings.push(...soft.map((w) => `${w} (главы-витрины без моделей)`));
  }

  const certRaw = certificateFiles['/src/content/certificates.json'];
  const certificates =
    certRaw === undefined
      ? []
      : (check(certificatesSchema, certRaw, 'src/content/certificates.json', problems) ?? []);

  const projects: Project[] = [];
  for (const [key, raw] of Object.entries(projectFiles)) {
    const file = key.slice(1);
    const slug = key.split('/')[3] ?? '';
    if (!SLUG_RE.test(slug)) {
      problems.push(
        `${file}: имя папки «${slug}» — только латиница в нижнем регистре, цифры и дефис`,
      );
      continue;
    }
    const data = check(projectSchema, raw, file, problems);
    if (!data) continue;
    projects.push({ ...data, slug, file, chapter: chapterOf(data, file, models, warnings) });
    findMarkers(raw, file, '', warnings);
  }

  if (site) findMarkers(site, 'content/site.json', '', warnings);
  if (drone?.callouts)
    findMarkers(drone.callouts, 'content/drone.config.json', 'callouts', warnings);
  if (tags) {
    for (const p of projects)
      for (const tag of p.tags)
        if (!(tag in tags))
          warnings.push(`${p.file} → tags: «${tag}» нет в content/tags.json (выведется как есть)`);
  }

  if (problems.length) throw new ContentError(problems);

  projects.sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));

  // Мягкие правила — предупреждения.
  const orders = new Map<number, string[]>();
  for (const p of projects) orders.set(p.order, [...(orders.get(p.order) ?? []), p.slug]);
  for (const [order, slugs] of orders) {
    if (slugs.length > 1) warnings.push(`order=${order} одинаковый у: ${slugs.join(', ')}`);
  }
  for (const p of projects) {
    const repos = p.links.filter((l) => l.kind === 'repo');
    if (p.status === 'done' && repos.length === 0) {
      warnings.push(`${p.file}: status=done, но нет ссылки kind=repo`);
    }
  }

  if (opts.strict && warnings.length) {
    throw new ContentError(warnings.map((w) => `[STRICT] ${w}`));
  }

  return {
    site: site!,
    ui: ui!,
    credits: credits!,
    tags: tags!,
    drone,
    projects,
    models,
    certificates,
    warnings,
  };
}

/** project.json → showcase + manifest → глава; чего нет в контенте — берётся из manifest. */
function chapterOf(
  p: ProjectData,
  file: string,
  models: ModelsManifest | null,
  warnings: string[],
): Showcase | null {
  const sc = p.showcase;
  if (!sc) return null;
  const entry = models?.projects[sc.model];
  if (!entry) {
    warnings.push(`${file} → showcase.model: «${sc.model}» нет в ${MODELS_DIR}/manifest.json`);
    return null;
  }
  const previews = (entry.previews ?? []).map((x) => `${MODELS_DIR}/${x}`);
  const assembled = sc.poster?.assembled ?? previews[0];
  if (!assembled) {
    warnings.push(`${file} → showcase: нет постера (poster и manifest.previews пусты)`);
    return null;
  }
  const nodeIds = (entry.hotspots ?? []).map((h) => h.node.replace(/^hotspot_/, ''));
  const hotspots =
    sc.hotspots ??
    (entry.hotspots ?? [])
      .filter((h) => h.label)
      .slice(0, 4)
      .map((h) => ({ id: h.node.replace(/^hotspot_/, ''), label: h.label! }));
  // Синхронно с 3D: подпись выводится, только если 3D подтвердили её в manifest
  // (label у узла есть). Узел без label — подпись ждёт ответа владельца.
  const confirmed = new Set(
    (entry.hotspots ?? []).filter((h) => h.label).map((h) => h.node.replace(/^hotspot_/, '')),
  );
  for (const h of hotspots)
    if (!nodeIds.includes(h.id))
      warnings.push(`${file} → showcase.hotspots: «${h.id}» — в модели нет узла hotspot_${h.id}`);
    else if (!confirmed.has(h.id))
      warnings.push(
        `${file} → showcase.hotspots: «${h.id}» — в manifest.json у hotspot_${h.id} нет label (подпись не подтверждена)`,
      );
  if (!sc.tagline) warnings.push(`${file} → showcase.tagline: нет — выводится summary`);
  return {
    key: sc.model,
    model: `${MODELS_DIR}/${entry.file}`,
    poster: {
      assembled,
      exploded: sc.poster ? (sc.poster.exploded ?? null) : (previews[1] ?? null),
    },
    tagline: sc.tagline ?? p.summary,
    shortTitle: sc.shortTitle ?? p.title,
    hotspots,
    temporary: sc.temporaryModel ?? entry.temporary ?? true,
    alt: entry.alt ?? null,
  };
}
