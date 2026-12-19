// @ts-check
/**
 * Загрузка TS-модулей проекта через Vite (с import.meta.glob) из Node-скриптов.
 */
import { createServer } from 'vite';

/**
 * @template T
 * @param {string} id модуль от корня проекта, например '/src/content/load.ts'
 * @param {(mod: any) => Promise<T> | T} fn
 * @returns {Promise<T>}
 */
export async function withSsrModule(id, fn) {
  const server = await createServer({
    logLevel: 'silent',
    appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const mod = await server.ssrLoadModule(id);
    return await fn(mod);
  } finally {
    await server.close();
  }
}

/** Печатает ошибку контента коротко, остальные — со стеком. */
export function reportError(err) {
  if (err && typeof err === 'object' && 'problems' in err) {
    console.error(`\n${err.message}\n`);
    console.error('Исправьте поля выше и запустите снова. Схема: src/content/schema.ts');
  } else if (
    err &&
    typeof err === 'object' &&
    'plugin' in err &&
    String(err.plugin).includes('json')
  ) {
    const file = String(/** @type {any} */ (err).id ?? '').replace(process.cwd() + '/', '');
    console.error(
      `\nОшибка в контенте:\n  ✗ ${file}: файл не является корректным JSON — ${/** @type {any} */ (err).message}\n`,
    );
    console.error('Проверьте запятые, кавычки и скобки (подойдёт любой JSON-валидатор).');
  } else {
    console.error(err);
  }
}
