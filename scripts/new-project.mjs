// @ts-check
/**
 * npm run new-project <slug>
 * Копирует content/projects/_template в content/projects/<slug> и ставит order
 * на 10 больше максимального. Slug: латиница в нижнем регистре, цифры, дефис.
 */
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = 'content/projects';
const TEMPLATE = join(ROOT, '_template');
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const slug = process.argv[2];

function fail(/** @type {string} */ msg) {
  console.error(`✗ ${msg}`);
  console.error(
    'Использование: npm run new-project <slug>   (пример: npm run new-project flight-controller)',
  );
  process.exit(1);
}

if (!slug) fail('не указан slug');
if (slug.startsWith('_'))
  fail(`«${slug}»: папки с «_» сайт игнорирует — выберите имя без подчёркивания`);
if (!SLUG_RE.test(slug))
  fail(`«${slug}»: только латиница в нижнем регистре, цифры и дефис между словами`);
if (slug.length > 60) fail(`«${slug}»: не длиннее 60 символов`);
if (!existsSync(TEMPLATE)) fail(`нет шаблона ${TEMPLATE}`);

const target = join(ROOT, slug);
if (existsSync(target)) fail(`папка ${target} уже существует`);

let maxOrder = 0;
for (const dir of readdirSync(ROOT, { withFileTypes: true })) {
  if (!dir.isDirectory() || dir.name.startsWith('_')) continue;
  try {
    const p = JSON.parse(readFileSync(join(ROOT, dir.name, 'project.json'), 'utf8'));
    if (typeof p.order === 'number') maxOrder = Math.max(maxOrder, p.order);
  } catch {
    /* битый файл покажет validate */
  }
}

cpSync(TEMPLATE, target, { recursive: true });
rmSync(join(target, 'README.md'), { force: true }); // описание полей остаётся в шаблоне
const file = join(target, 'project.json');
const data = JSON.parse(readFileSync(file, 'utf8'));
data.order = maxOrder + 10;
writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

console.log(`✓ Создано: ${file} (order ${data.order})`);
console.log('  Дальше: заполните поля (описание — content/projects/_template/README.md),');
console.log('  проверьте `npm run validate` и сделайте commit.');
