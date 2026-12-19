/* global process */
/**
 * Отладочные ракурсы витрины тем же растеризатором, что постеры (не вид сайта):
 *   node assets/models/src/projects/views.mjs <slug> <азимут°> [азимут° …]  → /tmp/v-<slug>-<азимут>.webp
 * Например, 160 — тыл модели: проверить, что спина не «чёрная дыра».
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { loadGLB, boundsOf } from './lib/preview.mjs';
import { renderPoster, saveWebp } from './lib/poster.mjs';
const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(here, '../../projects');
const man = JSON.parse(readFileSync(resolve(dir, 'manifest.json')));
const [slug, ...az] = process.argv.slice(2);
const e = man.projects[slug];
const g = await loadGLB(resolve(dir, e.file));
const { sphere } = boundsOf(g.scene);
for (const a of az) {
  const cam = { ...e.camera, azimuthDeg: +a, target: [0, 0, 0] };
  const r = renderPoster(g.scene, cam, { W: 600, H: 400, radius: sphere.radius, center: sphere.center, fit: 0.74 });
  saveWebp(r.png, `/tmp/v-${slug}-${a}.webp`);
}
