/* global process */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Путь выхода: --out FILE или assets/models/projects/<slug>.glb. */
export function outPath(metaUrl, slug) {
  const ai = process.argv.indexOf('--out');
  if (ai > 0) return resolve(process.argv[ai + 1]);
  return resolve(dirname(fileURLToPath(metaUrl)), '../../projects', `${slug}.glb`);
}
export const isMain = (metaUrl) => fileURLToPath(metaUrl) === resolve(process.argv[1] ?? '');
