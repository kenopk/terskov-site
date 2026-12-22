// @ts-check
/**
 * Статическая проверка собранного сайта (QA, роль 10).
 *
 *   cd /home/user/site-v2 && npm run build:preview && node tests/static/check-dist.mjs
 *   node tests/static/check-dist.mjs --dist dist --json docs/qa/last-dist.json
 *
 * Работает и для обычной сборки (npm run build): режим определяется по page-data.relative.
 * Ошибки → код выхода 1. Пакетов npm не требует.
 *
 * Что проверяется (ТЗ §7, §9, §15, §16; docs/plan.md):
 *  pages      — есть все страницы обоих языков, корень, 404, sitemap, robots
 *  links      — каждая локальная ссылка/ассет (href, src, srcset, url() в CSS, import() в JS)
 *               указывает на существующий файл; #якоря существуют на целевой странице
 *  preview    — в предпросмотре нет абсолютных путей «/…» (кроме 404.html)
 *  seo        — <html lang> = язык папки, canonical абсолютный, hreflang ru/en/x-default
 *  headings   — ровно один h1, уровни не перескакивают (h2 → h4)
 *  a11y       — alt у каждого <img>, уникальные id, ссылки aria-describedby/labelledby/
 *               controls на существующие id, target=_blank с rel=noopener и пометкой
 *               «новая вкладка», у индекса проектов role=list, шапка колонок скрыта
 *  words      — запрещённые слова (госзакуп, 44-ФЗ, собран, готово, запущ) в тексте
 *               и в словаре соседнего языка
 *  markers    — [ЗАПОЛНИТЬ…] — ошибка; [УТОЧНИТЬ] — предупреждение (разрешены владельцем
 *               только в характеристиках дрона); [ЧЕРНОВИК] — ошибка
 *  weight     — страница до модели ≤ 1,5 МБ (сырые байты; gzip — для справки),
 *               модель (.glb/.gltf) ≤ 3 МБ
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, posix } from 'node:path';
import { gzipSync } from 'node:zlib';
import {
  attrValues,
  createReport,
  fmtKB,
  jsonScript,
  jsonStrings,
  MB,
  read,
  size,
  tags,
  visibleText,
  walk,
} from './lib.mjs';

const args = process.argv.slice(2);
const argOf = (/** @type {string} */ k) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const DIST = argOf('--dist') ?? 'dist';
const JSON_OUT = argOf('--json');

const R = createReport(`Статическая проверка ${DIST}/`);

if (!existsSync(join(DIST, 'index.html'))) {
  console.error(`Нет ${DIST}/index.html — сначала npm run build:preview (или build).`);
  process.exit(2);
}

const files = walk(DIST);
const fileSet = new Set(files);
const htmlFiles = files.filter((f) => f.endsWith('.html'));
const pages = new Map(htmlFiles.map((f) => [f, read(join(DIST, f))]));

/* ---------- режим сборки и base ---------- */
const ruHome = pages.get('ru/index.html') ?? '';
const pd = jsonScript(ruHome, 'page-data');
const preview = Boolean(pd?.relative);
const canonical = /<link rel="canonical" href="([^"]+)"/.exec(ruHome)?.[1] ?? '';
const basePath = canonical ? new URL(canonical).pathname.replace(/ru\/$/, '') : '/';
R.ok('mode', `${preview ? 'предпросмотр (относительные пути)' : 'боевая сборка'}, base ${basePath}`);

/* ---------- pages ---------- */
const expected = [
  'index.html',
  '404.html',
  'ru/index.html',
  'en/index.html',
  'ru/projects/index.html',
  'en/projects/index.html',
  'ru/credits/index.html',
  'en/credits/index.html',
  'sitemap.xml',
  'robots.txt',
];
const missing = expected.filter((p) => !fileSet.has(p));
if (missing.length) R.error('pages', `нет файлов: ${missing.join(', ')}`);
else R.ok('pages', `все ${expected.length} обязательных файлов на месте`);

/* ---------- ids по страницам (для якорей) ---------- */
/** @type {Map<string, string[]>} */
const idsOf = new Map();
for (const [f, h] of pages) idsOf.set(f, attrValues(h, 'id'));

/**
 * Разрешить ссылку относительно страницы → путь файла в dist (или null — внешняя).
 * @param {string} from  страница (путь в dist)
 * @param {string} ref   значение атрибута
 */
function resolveRef(from, ref) {
  const r = ref.trim();
  if (!r || /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(r)) return null; // http:, mailto:, data:, //cdn
  if (r.startsWith('#')) return { file: from, hash: r.slice(1) };
  const [pathPart, hash = ''] = r.split('#');
  const clean = pathPart.split('?')[0];
  let p;
  if (clean.startsWith('/')) {
    if (!clean.startsWith(basePath)) return { file: clean, hash, outside: true };
    p = clean.slice(basePath.length);
  } else p = posix.normalize(posix.join(posix.dirname(from), clean));
  if (p === '.' || p === '') p = 'index.html';
  if (p.endsWith('/')) p += 'index.html';
  else if (!posix.extname(p) && fileSet.has(`${p}/index.html`)) p += '/index.html';
  return { file: p.replace(/^\.\//, ''), hash };
}

/* ---------- links ---------- */
let linkCount = 0;
const brokenLinks = new Set();
const brokenAnchors = new Set();
for (const [f, h] of pages) {
  const refs = [
    ...attrValues(h, 'href'),
    ...attrValues(h, 'src'),
    ...attrValues(h, 'srcset').flatMap((s) =>
      s
        .split(',')
        .map((x) => x.trim().split(/\s+/)[0])
        .filter(Boolean),
    ),
  ];
  for (const ref of refs) {
    const res = resolveRef(f, ref);
    if (!res) continue;
    linkCount++;
    if (res.outside) {
      brokenLinks.add(`${f}: ${ref} (вне base ${basePath})`);
      continue;
    }
    if (!fileSet.has(res.file)) {
      brokenLinks.add(`${f}: ${ref} → ${res.file} (нет файла)`);
      continue;
    }
    if (res.hash && res.file.endsWith('.html') && !idsOf.get(res.file)?.includes(res.hash))
      brokenAnchors.add(`${f}: ${ref} (нет id="${res.hash}" в ${res.file})`);
  }
}
// CSS url() и динамические import() в JS — относительно файла
for (const f of files.filter((x) => /\.(css|js)$/.test(x))) {
  const src = read(join(DIST, f));
  const refs = [
    ...[...src.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/g)].map((m) => m[1]),
    ...[...src.matchAll(/import\(\s*[`"'](\.\/[^`"']+)[`"']\s*\)/g)].map((m) => m[1]),
  ];
  for (const ref of refs) {
    if (/^(data:|#|[a-z]+:)/i.test(ref)) continue;
    linkCount++;
    const p = posix.normalize(posix.join(posix.dirname(f), ref));
    if (!fileSet.has(p)) brokenLinks.add(`${f}: ${ref} → ${p} (нет файла)`);
  }
}
if (brokenLinks.size) for (const b of brokenLinks) R.error('links', b);
else R.ok('links', `локальных ссылок и ассетов проверено: ${linkCount}, битых нет`);
if (brokenAnchors.size) for (const b of brokenAnchors) R.error('anchors', b);
else R.ok('anchors', 'все #якоря ведут на существующие id');

/* ---------- preview: абсолютные пути ---------- */
if (preview) {
  const abs = [];
  for (const [f, h] of pages) {
    if (f === '404.html') continue;
    for (const m of h.matchAll(/(?:src|href|srcset)="\s*(\/[^"/][^"]*)"/g)) abs.push(`${f}: ${m[1]}`);
  }
  if (abs.length) abs.slice(0, 20).forEach((a) => R.error('preview', `абсолютный путь: ${a}`));
  else R.ok('preview', 'абсолютных путей «/…» нет (кроме 404.html, она живёт от base)');
  // папка _app: хостинг артефактов переименовывает её в app — строк «_app/» внутри JS/CSS быть не должно
  const inner = files
    .filter((x) => /\.(css|js)$/.test(x))
    .filter((x) => read(join(DIST, x)).includes('_app/'));
  if (inner.length) R.warn('preview', `строка «_app/» внутри ${inner.join(', ')} — переименование _app→app сломает ссылки`);
  else R.ok('preview', 'внутри JS/CSS нет строки «_app/» (переименование _app→app безопасно)');
}

/* ---------- seo ---------- */
const langPages = htmlFiles.filter((f) => /^(ru|en)\//.test(f));
for (const f of langPages) {
  const h = pages.get(f) ?? '';
  const lang = f.slice(0, 2);
  const htmlLang = /<html[^>]*\slang="([^"]+)"/.exec(h)?.[1];
  if (htmlLang !== lang) R.error('seo', `${f}: <html lang="${htmlLang}">, ожидается ${lang}`);
  const can = /<link rel="canonical" href="([^"]+)"/.exec(h)?.[1];
  if (!can || !/^https:\/\//.test(can)) R.error('seo', `${f}: нет абсолютного canonical (${can})`);
  else if (!can.includes(`/${lang}/`)) R.error('seo', `${f}: canonical ${can} не на /${lang}/`);
  const alts = tags(h, 'link').filter((t) => t.attrs.rel === 'alternate' && t.attrs.hreflang);
  const hl = new Map(alts.map((t) => [t.attrs.hreflang, t.attrs.href]));
  for (const k of ['ru', 'en', 'x-default'])
    if (!hl.get(k)?.startsWith('https://')) R.error('seo', `${f}: нет hreflang="${k}" с абсолютным адресом`);
  if (!/<title>[^<]{5,}<\/title>/.test(h)) R.error('seo', `${f}: пустой или короткий <title>`);
  if (!/<meta name="description" content="[^"]{20,}"/.test(h)) R.warn('seo', `${f}: нет description ≥ 20 символов`);
  if (!/<meta name="viewport"/.test(h)) R.error('seo', `${f}: нет meta viewport`);
}
R.ok('seo', `lang/canonical/hreflang/title проверены на ${langPages.length} страницах`);

/* ---------- headings ---------- */
for (const f of htmlFiles.filter((x) => x !== '404.html' && !(preview && x === 'index.html'))) {
  const h = pages.get(f) ?? '';
  const levels = [...h.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
  const h1 = levels.filter((l) => l === 1).length;
  if (h1 !== 1) R.error('headings', `${f}: h1 — ${h1} шт. (нужен ровно один)`);
  for (let i = 1; i < levels.length; i++)
    if (levels[i] > levels[i - 1] + 1)
      R.error('headings', `${f}: скачок уровня h${levels[i - 1]} → h${levels[i]} (заголовок №${i + 1})`);
  if (levels[0] !== 1) R.warn('headings', `${f}: первый заголовок — h${levels[0]}, не h1`);
}
R.ok('headings', 'единственный h1 и порядок уровней проверены');

/* ---------- a11y ---------- */
for (const [f, h] of pages) {
  tags(h, 'img').forEach((t, i) => {
    if (!('alt' in t.attrs)) R.error('a11y', `${f}: <img> №${i + 1} без alt (${t.attrs.src ?? ''})`);
    if (!t.attrs.width || !t.attrs.height) R.warn('a11y', `${f}: <img> №${i + 1} без width/height (сдвиг вёрстки)`);
  });
  const ids = idsOf.get(f) ?? [];
  const dup = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (dup.length) R.error('a11y', `${f}: повторяющиеся id: ${dup.join(', ')}`);
  for (const a of ['aria-describedby', 'aria-labelledby', 'aria-controls'])
    for (const v of attrValues(h, a))
      for (const id of v.split(/\s+/).filter(Boolean))
        if (!ids.includes(id)) R.error('a11y', `${f}: ${a}="${v}" — нет id="${id}"`);
  for (const t of tags(h, 'a').filter((x) => x.attrs.target === '_blank')) {
    if (!/noopener/.test(t.attrs.rel ?? '')) R.error('a11y', `${f}: target=_blank без rel=noopener: ${t.attrs.href}`);
  }
  // пометка «новая вкладка» внутри каждой ссылки target=_blank (или aria-label с ней)
  for (const m of h.matchAll(/<a\s[^>]*target="_blank"[^>]*>([\s\S]*?)<\/a>/g)) {
    const inner = visibleText(m[1]).toLowerCase();
    const label = /aria-label="([^"]*)"/.exec(m[0])?.[1]?.toLowerCase() ?? '';
    if (!/нов(ой|ую) вкладк|new tab/.test(inner + ' ' + label))
      R.warn('a11y', `${f}: ссылка в новую вкладку без пометки для чтения с экрана: ${/href="([^"]*)"/.exec(m[0])?.[1]}`);
  }
  if (/class="pindex"/.test(h)) {
    if (!/<ul class="pindex__list" role="list"/.test(h)) R.error('a11y', `${f}: у списка индекса нет role="list" (Safari снимает семантику при list-style:none)`);
    if (!/class="pindex__head" aria-hidden="true"/.test(h)) R.warn('a11y', `${f}: шапка колонок индекса не скрыта от чтения с экрана`);
    const rows = (h.match(/<li class="prow/g) ?? []).length;
    const st = (h.match(/class="prow__status"/g) ?? []).length;
    if (rows !== st) R.error('a11y', `${f}: строк индекса ${rows}, статусов ${st}`);
  }
  if (!/<main[\s>]/.test(h) && f !== '404.html' && !(f === 'index.html' && !preview)) R.warn('a11y', `${f}: нет <main>`);
}
R.ok('a11y', 'alt, id, aria-ссылки, новые вкладки, индекс проектов проверены');

/* ---------- words + markers ---------- */
const FORBIDDEN = [
  [/госзакуп/i, 'госзакуп'],
  [/44\s*-?\s*ФЗ/i, '44-ФЗ'],
  [/собран/i, 'собран'],
  [/готово/i, 'готово'],
  [/запущ/i, 'запущ'],
];
const FORBIDDEN_EN = [
  [/government procurement|public procurement/i, 'procurement'],
  [/44-FZ/i, '44-FZ'],
  [/\bassembled\b/i, 'assembled'],
  [/\blaunched\b/i, 'launched'],
];
for (const [f, h] of pages) {
  const texts = [visibleText(h), ...jsonStrings(jsonScript(h, 'i18n-alt')), ...jsonStrings(jsonScript(h, 'page-data'))];
  const all = texts.join(' \n ');
  const attrsText = [...attrValues(h, 'aria-label'), ...attrValues(h, 'alt'), ...attrValues(h, 'title'), ...attrValues(h, 'content')].join(' \n ');
  const hay = `${all} \n ${attrsText}`;
  for (const [re, name] of FORBIDDEN) {
    const m = re.exec(hay);
    if (m) R.error('words', `${f}: запрещённое «${name}»: …${hay.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}…`);
  }
  for (const [re, name] of FORBIDDEN_EN) {
    const m = re.exec(hay);
    if (m) R.warn('words', `${f}: EN-аналог запрещённого «${name}»: …${hay.slice(Math.max(0, m.index - 40), m.index + 40).replace(/\s+/g, ' ')}…`);
  }
  const fill = hay.match(/\[(?:ЗАПОЛНИТЬ|FILL)[^\]]*\]/g);
  if (fill) R.error('markers', `${f}: ${fill.length} × ${[...new Set(fill)].join(', ')}`);
  const draft = hay.match(/\[(?:ЧЕРНОВИК|DRAFT)\]/g);
  if (draft) R.error('markers', `${f}: ${draft.length} × [ЧЕРНОВИК]`);
  const clarify = hay.match(/\[(?:УТОЧНИТЬ|TBC|TBD|CLARIFY)[^\]]*\]/g);
  if (clarify) R.warn('markers', `${f}: ${clarify.length} × ${[...new Set(clarify)].join(', ')} (допустимо только в характеристиках дрона)`);
}
// бандлы: тексты выносок дрона и прелоадера живут в JS
for (const f of files.filter((x) => x.endsWith('.js'))) {
  const s = read(join(DIST, f));
  for (const [re, name] of FORBIDDEN.filter(([, n]) => n !== 'собран')) {
    const m = re.exec(s);
    if (m) R.warn('words', `${f}: «${name}» в бандле: …${s.slice(Math.max(0, m.index - 40), m.index + 40)}…`);
  }
  if (/\[ЗАПОЛНИТЬ/.test(s)) R.error('markers', `${f}: [ЗАПОЛНИТЬ] в бандле`);
}
R.ok('words', 'поиск запрещённых слов выполнен (текст, словарь соседнего языка, атрибуты, бандлы)');

/* ---------- weight ---------- */
const sz = (/** @type {string} */ p) => (fileSet.has(p) ? size(join(DIST, p)) : 0);
const gz = (/** @type {string} */ p) => (fileSet.has(p) ? gzipSync(read(join(DIST, p))).length : 0);
const appFiles = files.filter((x) => /^_?app\//.test(x));
const js = appFiles.filter((x) => x.endsWith('.js') && !/\.(glb|gltf)$/.test(x));
const css = appFiles.filter((x) => x.endsWith('.css'));
const fonts = appFiles.filter((x) => /\.woff2?$/.test(x));
/** Вариант фона по ширине (первый формат srcset — его и возьмёт браузер). */
function bgFor(width) {
  const h = ruHome;
  const sets = attrValues(h, 'srcset').filter((s) => !/portrait/.test(s));
  const picks = [];
  for (const layer of ['sky', 'hill']) {
    const set = sets.find((s) => s.includes(`/${layer}-`) || s.includes(`media/${layer}-`));
    if (!set) continue;
    const cands = set.split(',').map((x) => x.trim().split(/\s+/)).map(([u, w]) => ({ u, w: parseInt(w, 10) }));
    const pick = cands.find((c) => c.w >= width) ?? cands.at(-1);
    const r = pick ? resolveRef('ru/index.html', pick.u) : null;
    if (r && !r.outside) picks.push(r.file);
  }
  return picks;
}
const htmlRu = sz('ru/index.html');
const base = htmlRu + css.reduce((s, x) => s + sz(x), 0) + fonts.reduce((s, x) => s + sz(x), 0);
const jsAll = js.reduce((s, x) => s + sz(x), 0);
const fav = files.filter((x) => /favicon/.test(x)).reduce((s, x) => s + sz(x), 0);
for (const [label, w] of [['1920 (ноутбук, DPR 1)', 1920], ['3840 (4K или DPR 2)', 3840]]) {
  const bg = bgFor(w);
  const bgBytes = bg.reduce((s, x) => s + sz(x), 0);
  const total = base + jsAll + fav + bgBytes;
  const gzTotal = gz('ru/index.html') + css.reduce((s, x) => s + gz(x), 0) + fonts.reduce((s, x) => s + sz(x), 0) + js.reduce((s, x) => s + gz(x), 0) + fav + bgBytes;
  const msg = `главная до модели, экран ${label}: ${fmtKB(total)} (HTML ${fmtKB(htmlRu)}, CSS+шрифты ${fmtKB(base - htmlRu)}, JS ${fmtKB(jsAll)}, фон ${fmtKB(bgBytes)} [${bg.map((b) => posix.basename(b)).join(', ')}]); после gzip ≈ ${fmtKB(gzTotal)}`;
  if (total > 1.5 * MB) R.error('weight', `${msg} — больше 1,5 МБ`);
  else R.ok('weight', msg);
}
const models = files.filter((x) => /\.(glb|gltf|bin)$/i.test(x));
if (!models.length) R.warn('weight', 'модели (.glb/.gltf) в dist нет — сцена на заглушке; проверка ≤ 3 МБ отложена');
for (const m of models) {
  const s = sz(m);
  if (s > 3 * MB) R.error('weight', `модель ${m}: ${fmtKB(s)} — больше 3 МБ`);
  else R.ok('weight', `модель ${m}: ${fmtKB(s)} ≤ 3 МБ`);
  // Сцена грузит GLB без MeshoptDecoder (ТЗ v3, облегчение): такое сжатие не прочтётся.
  if (/\.glb$/i.test(m) && glbExtensions(join(DIST, m)).includes('EXT_meshopt_compression'))
    R.error('weight', `модель ${m}: EXT_meshopt_compression — в сцене нет декодера (src/scene/model.ts)`);
}

/** extensionsUsed из JSON-чанка GLB (заголовок 12 байт, длина чанка — байты 12…15). */
function glbExtensions(/** @type {string} */ path) {
  try {
    const b = readFileSync(path);
    const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString('utf8'));
    return Array.isArray(json.extensionsUsed) ? json.extensionsUsed : [];
  } catch {
    return [];
  }
}
const bigJs = js.filter((x) => sz(x) > 300 * 1024);
for (const b of bigJs) R.warn('weight', `крупный чанк ${b}: ${fmtKB(sz(b))} (gzip ${fmtKB(gz(b))})`);

/* ---------- итог ---------- */
const errors = R.print();
if (JSON_OUT) {
  writeFileSync(JSON_OUT, JSON.stringify({ dist: DIST, preview, items: R.items }, null, 2));
  console.log(`JSON: ${JSON_OUT}`);
}
process.exit(errors ? 1 : 0);
// неиспользуемые импорты для tsc не нужны
void normalize;
void dirname;
