// @ts-check
/**
 * npm run validate — только проверка контента (схема Zod, оба языка, файлы).
 * STRICT_CONTENT=1 — маркеры [УТОЧНИТЬ]/[ЗАПОЛНИТЬ]/[ЧЕРНОВИК] считаются ошибками.
 */
import { existsSync } from 'node:fs';
import { reportError, withSsrModule } from './vite-ssr.mjs';

const strict = process.env.STRICT_CONTENT === '1';

try {
  const { content, refs } = await withSsrModule('/src/content/media.ts', (m) => {
    const content = m.loadContent({ strict });
    return { content, refs: m.referencedFiles(content) };
  });
  /** @type {{file: string, field: string, path: string}[]} */
  const missing = refs.filter((/** @type {{path: string}} */ p) => !existsSync(p.path));
  if (missing.length) {
    console.error('\nОшибки в контенте:');
    for (const m of missing) console.error(`  ✗ ${m.file} → ${m.field}: файл ${m.path} не найден`);
    process.exit(1);
  }
  for (const w of content.warnings) console.warn(`  ! ${w}`);
  console.log(
    `✓ Контент в порядке: ${content.projects.length} проект(ов), предупреждений: ${content.warnings.length}${strict ? ' (строгий режим)' : ''}`,
  );
} catch (err) {
  reportError(err);
  process.exit(1);
}
