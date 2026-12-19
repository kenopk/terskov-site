/* global console, process, URL */
/**
 * Сборка страницы постеров отдельно от сайта (основной build не трогается):
 *   node docs/scene/poster-tool/build.mjs          → docs/scene/poster-tool/build/
 *   node docs/scene/poster-tool/build.mjs --dev    → dev-сервер Vite (страница /docs/scene/poster-tool/)
 * Корень Vite — корень репозитория, чтобы сцена нашла /assets/models/*.glb.
 */
import { build, createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import { renameSync, rmSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';

const root = fileURLToPath(new URL('../../../', import.meta.url));
const here = fileURLToPath(new URL('./', import.meta.url));
const out = fileURLToPath(new URL('./build/', import.meta.url));

if (process.argv.includes('--dev')) {
  const server = await createServer({ root, configFile: false, server: { open: false } });
  await server.listen();
  server.printUrls();
  console.log('Откройте /docs/scene/poster-tool/index.html');
} else {
  rmSync(out, { recursive: true, force: true });
  await build({
    root,
    configFile: false,
    base: './',
    publicDir: false,
    logLevel: 'warn',
    build: {
      outDir: out,
      emptyOutDir: true,
      assetsDir: 'assets',
      target: 'es2022',
      rolldownOptions: { input: here + 'index.html', output: { comments: { legal: true } } },
    },
  });
  // Vite кладёт html по пути от корня (docs/scene/poster-tool/index.html) — поднять наверх.
  const nested = out + 'docs/scene/poster-tool/index.html';
  if (existsSync(nested)) {
    renameSync(nested, out + 'index.html');
    rmSync(out + 'docs', { recursive: true, force: true });
    const html = readFileSync(out + 'index.html', 'utf8').replaceAll('../../../assets/', './assets/');
    writeFileSync(out + 'index.html', html);
  }
  // Собранный код не проверяем линтером проекта (как vendor у motion).
  for (const f of readdirSync(out + 'assets'))
    if (f.endsWith('.js')) {
      const p = out + 'assets/' + f;
      writeFileSync(p, '/* eslint-disable */\n' + readFileSync(p, 'utf8'));
    }
  console.log('Готово:', out, readdirSync(out + 'assets').length, 'файлов в assets/');
}
