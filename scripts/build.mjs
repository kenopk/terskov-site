// @ts-check
/**
 * npm run build            — сайт для GitHub Pages (абсолютные пути от base).
 * npm run build:preview    — предпросмотр для КТ2: относительные пути (Vite base './',
 *                            ссылки «../en/index.html»), корень dist/ = русская главная;
 *                            папку dist/ можно открыть/выложить в любом месте.
 *
 * Шаги:
 *   1) клиентская сборка Vite (src/main.ts + CSS) → dist/_app/, манифест;
 *   2) пререндер: src/prerender/render.ts через Vite SSR → dist/{ru,en}/…, index.html,
 *      404.html, sitemap.xml, robots.txt; проверка контента — внутри, ошибка роняет сборку;
 *   3) копирование медиа из assets/ → dist/media/;
 *   4) свой домен (content/site.json → domain или CUSTOM_DOMAIN, см. site-url.mjs) →
 *      dist/CNAME с именем домена (в предпросмотре не кладётся).
 */
import { execSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { build } from 'vite';
import { createMediaRegistry } from './media.mjs';
import { resolveSite } from './site-url.mjs';
import { reportError, withSsrModule } from './vite-ssr.mjs';

const OUT = 'dist';
const strict = process.env.STRICT_CONTENT === '1';
const preview = process.argv.includes('--preview') || process.env.PREVIEW === '1';

/** Метка сборки для прелоадера: короткий хэш коммита, иначе дата. */
function buildId() {
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] })
      .toString()
      .trim();
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

try {
  const site = resolveSite();
  console.log(
    `→ сайт: ${site.siteUrl} (base ${preview ? './ — предпросмотр, относительные пути' : site.basePath})${site.domain ? `, свой домен ${site.domain}` : ''}${strict ? ', строгий контент' : ''}`,
  );

  await build({ logLevel: 'warn', ...(preview ? { base: './' } : {}) });

  /** @type {Record<string, {file: string, css?: string[], assets?: string[], isEntry?: boolean}>} */
  const manifest = JSON.parse(readFileSync(join(OUT, '.vite/manifest.json'), 'utf8'));
  const entry = manifest['src/main.ts'];
  if (!entry) throw new Error('В манифесте Vite нет src/main.ts');
  // Пути от корня сайта; пререндер сам добавит base или «../».
  const fontFiles = [...(entry.assets ?? []), ...Object.values(manifest).map((m) => m.file)];
  // v3: прямой IBM Plex Sans Condensed (кириллица и латиница) — текст первого экрана;
  // OpenGost Type B — штамп и графы шапки на первом экране.
  const preloadFonts = [...new Set(fontFiles)].filter((f) =>
    /(ibm-plex-sans-(cyrillic|latin)-wdth-normal|OpenGostTypeB-Regular).*\.woff2$/.test(f),
  );
  const assets = {
    js: [entry.file],
    css: entry.css ?? [],
    preload: preloadFonts.map((href) => ({ href, type: 'font/woff2' })),
  };

  const media = createMediaRegistry();
  const result = await withSsrModule('/src/prerender/render.ts', (m) =>
    m.renderSite({
      siteUrl: site.siteUrl,
      basePath: site.basePath,
      relative: preview,
      rootIsHome: preview,
      assets,
      mediaUrl: media.url,
      fileExists: (/** @type {string} */ p) => existsSync(p),
      build: buildId(),
      strict,
    }),
  );

  for (const f of result.files) {
    const target = join(OUT, f.path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, f.body);
  }
  const copied = media.copyTo(OUT);
  // GitHub Pages: при выкладке через Actions файл CNAME игнорируется (домен задаётся в
  // Settings → Pages), но нужен при выкладке из ветки и не мешает — кладём всегда при домене.
  if (site.domain && !preview) {
    writeFileSync(join(OUT, 'CNAME'), `${site.domain}\n`);
    console.log(`✓ dist/CNAME: ${site.domain}`);
  }
  rmSync(join(OUT, '.vite'), { recursive: true, force: true });

  for (const w of result.warnings) console.warn(`  ! ${w}`);
  console.log(
    `✓ Страниц и служебных файлов: ${result.files.length}, проектов: ${result.projects}, медиа: ${copied}, предупреждений: ${result.warnings.length}`,
  );
  printSizes(OUT);
  if (preview) {
    const abs = result.files
      .filter(
        (/** @type {{path: string}} */ f) => f.path.endsWith('.html') && f.path !== '404.html',
      )
      .flatMap((/** @type {{path: string, body: string}} */ f) =>
        [...f.body.matchAll(/(?:src|href|srcset)="(\/[^"/][^"]*)"/g)].map(
          (m) => `${f.path}: ${m[1]}`,
        ),
      );
    if (abs.length) {
      console.warn(`  ! В предпросмотре остались абсолютные пути (${abs.length}):`);
      for (const a of abs.slice(0, 10)) console.warn(`    ${a}`);
    } else
      console.log('✓ Предпросмотр: абсолютных путей /… в HTML нет; корень dist/ — русская главная');
  }
} catch (err) {
  reportError(err);
  process.exit(1);
}

/** @param {string} dir */
function printSizes(dir) {
  /** @type {[string, number][]} */
  const rows = [];
  const walk = (/** @type {string} */ d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else rows.push([relative(dir, p), st.size]);
    }
  };
  walk(dir);
  rows.sort((a, b) => b[1] - a[1]);
  const total = rows.reduce((s, r) => s + r[1], 0);
  for (const [p, size] of rows) console.log(`  ${(size / 1024).toFixed(1).padStart(8)} КБ  ${p}`);
  console.log(`  ${(total / 1024).toFixed(1).padStart(8)} КБ  всего в ${dir}/`);
}
