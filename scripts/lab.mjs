// @ts-check
/**
 * «Лаборатория» для живых показов: npm run build:lab — дописывает в готовый dist/
 * папку dist/lab/ (после npm run build или build:preview; сайт не пересобирает).
 *
 *   /lab/                  index.html со ссылками (noindex)
 *   /lab/direction-a/      копия docs/design/direction-a/board/ (дизайнер А)
 *   /lab/direction-b/      копия docs/design/direction-b/board/ (дизайнер Б, bundle/)
 *   /lab/env-demo/         свежая сборка docs/scene/env-demo/ (сцена + фон WebGL)
 *   /lab/motion/           копия docs/motion/prototypes-2/ (+ index.html со списком)
 *   /lab/poster-tool/      свежая сборка docs/scene/poster-tool/ (постеры глав и кадр дрона)
 *
 * Правила: все пути относительные (папку можно открыть по любому адресу); в каждый
 * HTML вставляется <meta name="robots" content="noindex, nofollow">; в sitemap.xml и
 * robots.txt лаборатория не попадает, ссылок на неё с сайта нет.
 * Флаги: --dist <папка> (по умолчанию dist), --skip-env (без сборки демо сцены и
 * инструмента постеров).
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
const argOf = (/** @type {string} */ k) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
const DIST = join(ROOT, argOf('--dist') ?? 'dist');
const LAB = join(DIST, 'lab');
const NOINDEX = '<meta name="robots" content="noindex, nofollow" />';

/** Что кладём и откуда. Отсутствующий источник — предупреждение, не ошибка. */
const BOARDS = [
  {
    dir: 'direction-a',
    from: 'docs/design/direction-a/board',
    title: 'Направление А «Эшелон» — доска дизайнера',
    note: 'светлое небо над облачным морем, Jost, стекло «иней»',
  },
  {
    dir: 'direction-b',
    from: 'docs/design/direction-b/board',
    title: 'Направление Б «Обтекание» — доска дизайнера',
    note: 'тёмная стратосфера, линии тока вокруг дрона, Geologica',
  },
];
const MOTION = { dir: 'motion', from: 'docs/motion/prototypes-2' };
const ENV_DEMO = 'docs/scene/env-demo';
const POSTER_TOOL = 'docs/scene/poster-tool';

/** Не копируем исходники инструментов и служебное. */
const skip = (/** @type {string} */ src) =>
  !/(^|\/)(\.DS_Store|node_modules|tools)(\/|$)/.test(src);

/** @param {string} dir */
function htmlFiles(dir) {
  /** @type {string[]} */
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...htmlFiles(p));
    else if (name.endsWith('.html')) out.push(p);
  }
  return out;
}

/** noindex в каждый HTML; абсолютные пути «/…» — ошибка (лаборатория живёт в подпапке). */
function finalizeHtml(/** @type {string} */ dir) {
  /** @type {string[]} */
  const problems = [];
  for (const f of htmlFiles(dir)) {
    let s = readFileSync(f, 'utf8');
    if (!/name=["']robots["']/.test(s)) {
      s = /<head[^>]*>/i.test(s)
        ? s.replace(/<head[^>]*>/i, (m) => `${m}\n    ${NOINDEX}`)
        : `${NOINDEX}\n${s}`;
      writeFileSync(f, s);
    }
    for (const m of s.matchAll(/(?:src|href)=["'](\/[^/"'][^"']*)["']/g))
      problems.push(`${relative(DIST, f)}: ${m[1]}`);
  }
  return problems;
}

function copyDir(/** @type {string} */ from, /** @type {string} */ to) {
  const src = join(ROOT, from);
  if (!existsSync(src)) {
    console.warn(`  ! нет ${from} — пропущено`);
    return false;
  }
  cpSync(src, to, { recursive: true, filter: skip });
  return true;
}

/**
 * Сборка страницы сцены из docs/scene/<имя>/ (как её собственный build.mjs, но сразу
 * в dist/lab/<имя>): демо фона env-demo, инструмент постеров poster-tool.
 */
async function buildScenePage(/** @type {string} */ from, /** @type {string} */ out) {
  const input = join(ROOT, from, 'index.html');
  if (!existsSync(input)) {
    console.warn(`  ! нет ${from}/index.html — пропущено`);
    return false;
  }
  await build({
    root: ROOT,
    configFile: false,
    base: './',
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: out,
      emptyOutDir: true,
      assetsDir: 'assets',
      target: 'es2022',
      chunkSizeWarningLimit: 1024,
      rolldownOptions: { input, output: { comments: { legal: true } } },
    },
  });
  // Vite кладёт html по пути от корня (docs/scene/env-demo/index.html) — поднять наверх.
  const nested = join(out, from, 'index.html');
  if (existsSync(nested)) {
    const html = readFileSync(nested, 'utf8').replaceAll('../../../assets/', './assets/');
    writeFileSync(join(out, 'index.html'), html);
    rmSync(join(out, 'docs'), { recursive: true, force: true });
  }
  return true;
}

const esc = (/** @type {string} */ s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

function page(/** @type {string} */ title, /** @type {string} */ body) {
  return `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    ${NOINDEX}
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(title)}</title>
    <style>
      :root { color-scheme: dark; font-family: system-ui, sans-serif; background: #0b1020; color: #e8ecf4; }
      body { max-width: 46rem; margin: 0 auto; padding: 3rem 1.5rem; line-height: 1.5; }
      h1 { font-weight: 400; letter-spacing: -0.02em; }
      ul { list-style: none; padding: 0; display: grid; gap: 0.75rem; }
      a { display: block; padding: 1rem 1.25rem; border-radius: 14px; color: inherit; text-decoration: none;
          background: rgb(255 255 255 / 0.06); box-shadow: inset 0 0 0 1px rgb(255 255 255 / 0.14); }
      a:hover, a:focus-visible { background: rgb(255 255 255 / 0.12); }
      small { display: block; opacity: 0.7; }
      p { opacity: 0.75; }
    </style>
  </head>
  <body>
${body}
  </body>
</html>
`;
}

const list = (/** @type {{href: string, title: string, note?: string}[]} */ items) =>
  `    <ul>\n${items
    .map(
      (i) =>
        `      <li><a href="${i.href}">${esc(i.title)}${i.note ? `<small>${esc(i.note)}</small>` : ''}</a></li>`,
    )
    .join('\n')}\n    </ul>`;

if (!existsSync(join(DIST, 'index.html'))) {
  console.error(
    `Нет ${relative(ROOT, DIST)}/index.html — сначала npm run build (или build:preview).`,
  );
  process.exit(2);
}
rmSync(LAB, { recursive: true, force: true });
mkdirSync(LAB, { recursive: true });

/** @type {{href: string, title: string, note?: string}[]} */
const links = [];
for (const b of BOARDS)
  if (copyDir(b.from, join(LAB, b.dir)))
    links.push({ href: `${b.dir}/`, title: b.title, note: b.note });

if (!args.includes('--skip-env') && (await buildScenePage(ENV_DEMO, join(LAB, 'env-demo'))))
  links.push({
    href: 'env-demo/',
    title: 'Фон WebGL — демо пресетов сцены',
    note: 'stratosphere, relief, blueprint, flow (Б), echelon (А); ?env=… в адресе',
  });

if (!args.includes('--skip-env') && (await buildScenePage(POSTER_TOOL, join(LAB, 'poster-tool'))))
  links.push({
    href: 'poster-tool/',
    title: 'Постеры сцены — главы и кадр дрона',
    note: '«Нарисовать всё» → webp для режима без WebGL и мягкого режима (нужен WebGL)',
  });

if (copyDir(MOTION.from, join(LAB, MOTION.dir))) {
  const protos = readdirSync(join(LAB, MOTION.dir))
    .filter((f) => /^p\d.*\.html$/.test(f))
    .sort();
  const names = /** @type {Record<string, string>} */ ({
    p1: 'S1 → S8: предполётная проверка, имя, скан, чипы',
    p2: 'S2, S6, S11: имя на скорости, скан заголовков, табло RU/EN',
    p3: 'S5, S4, S8, S10, S9: стекло, захват, 70 %, линза, магнит',
    p4: 'S7: секции внахлёст, атмосфера, перелёты',
  });
  writeFileSync(
    join(LAB, MOTION.dir, 'index.html'),
    page(
      'Прототипы движения v2',
      `    <p><a href="../" style="display:inline;padding:0;background:none;box-shadow:none">← Лаборатория</a></p>
    <h1>Прототипы движения v2</h1>
    <p>Панель сверху в каждом прототипе: «Анимации: полные / мягкие», «Фон: А / Б», «Повторить». Параметр ?motion=soft тоже работает.</p>
${list(protos.map((f) => ({ href: f, title: f.replace(/\.html$/, ''), note: names[f.slice(0, 2)] })))}`,
    ),
  );
  links.push({
    href: `${MOTION.dir}/`,
    title: 'Прототипы движения v2',
    note: `${protos.length} прототипа`,
  });
}

writeFileSync(
  join(LAB, 'index.html'),
  page(
    'Лаборатория — показы команды',
    `    <h1>Лаборатория</h1>
    <p>Рабочие материалы для сравнения направлений: доски дизайнеров, демо фона WebGL и прототипы движения. Страница не индексируется и не связана с сайтом. Для WebGL нужен браузер с аппаратным ускорением (Chrome, Edge, Safari 17+, Firefox).</p>
${list(links)}
    <p><a href="../" style="display:inline;padding:0;background:none;box-shadow:none">← Сайт</a></p>`,
  ),
);

const problems = finalizeHtml(LAB);
let files = 0;
let bytes = 0;
const walk = (/** @type {string} */ d) => {
  for (const n of readdirSync(d)) {
    const p = join(d, n);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else {
      files++;
      bytes += st.size;
    }
  }
};
walk(LAB);
console.log(
  `✓ ${relative(ROOT, LAB)}/: ${links.length} разделов, ${files} файлов, ${(bytes / 1024 / 1024).toFixed(1)} МБ, noindex во всех HTML`,
);
if (problems.length) {
  console.error(`✗ Абсолютные пути в лаборатории (${problems.length}):`);
  for (const p of problems.slice(0, 20)) console.error(`  ${p}`);
  process.exit(1);
}
