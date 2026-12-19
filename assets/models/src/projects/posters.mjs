/* global console, process */
/**
 * Постеры витрин для режима без WebGL (обе группы) и запись в manifest.json:
 *   node assets/models/src/projects/posters.mjs [slug …]
 *
 * Для каждой записи manifest.projects: собранный вид (ракурс camera из
 * manifest) и разобранный (extras.explode = 1, дистанция ×1,12) →
 * projects/poster/<slug>.webp и <slug>-exploded.webp (1200×800, ≤ 60 КБ; объект
 * кадрируется на 74 % / 78 % кадра, ракурс — азимут и высота из manifest),
 * поля poster и previews; заодно обновляет lite по файлу <slug>-lite.glb.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGLB, boundsOf, applyExplode } from './lib/preview.mjs';
import { renderPoster, saveWebp } from './lib/poster.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(here, '../../projects');
const mPath = resolve(dir, 'manifest.json');
const manifest = JSON.parse(readFileSync(mPath, 'utf8'));
const want = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const W = 1200;
const H = 800;
mkdirSync(resolve(dir, 'poster'), { recursive: true });

function liteOf(slug) {
  const f = resolve(dir, `${slug}-lite.glb`);
  if (!existsSync(f)) return null;
  const buf = readFileSync(f);
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  let tris = 0;
  for (const m of json.meshes) for (const p of m.primitives) tris += json.accessors[p.indices].count / 3;
  return { file: `${slug}-lite.glb`, bytes: buf.length, triangles: tris };
}

for (const [slug, e] of Object.entries(manifest.projects)) {
  if (want.length && !want.includes(slug)) continue;
  const gltf = await loadGLB(resolve(dir, e.file));
  const { sphere } = boundsOf(gltf.scene);
  const cam = { ...e.camera, target: [0, 0, 0] };
  const opts = { W, H, radius: sphere.radius, center: sphere.center, fit: 0.74 };
  const a = renderPoster(gltf.scene, cam, opts);
  const sa = saveWebp(a.png, resolve(dir, `poster/${slug}.webp`));
  // Разбор: пол — на уровне собранного вида, чтобы кадры были сравнимы.
  const floorY = a.bounds.min.y - sphere.radius * 0.015;
  applyExplode(gltf.scene, 1);
  const ex = renderPoster(gltf.scene, { ...cam, distance: cam.distance * 1.12 }, { ...opts, fit: 0.78, floorY: Math.min(floorY, boundsOf(gltf.scene).box.min.y - sphere.radius * 0.015) });
  const sb = saveWebp(ex.png, resolve(dir, `poster/${slug}-exploded.webp`));
  e.poster = { assembled: `poster/${slug}.webp`, exploded: `poster/${slug}-exploded.webp`, width: W, height: H, bytes: [sa.bytes, sb.bytes] };
  e.previews = [e.poster.assembled, e.poster.exploded];
  e.lite = liteOf(slug) ?? e.lite ?? null;
  console.log(`${slug}: постеры ${(sa.bytes / 1024).toFixed(1)} / ${(sb.bytes / 1024).toFixed(1)} КиБ (q ${sa.quality}/${sb.quality})${e.lite ? `, lite ${e.lite.triangles} треуг. ${(e.lite.bytes / 1024).toFixed(1)} КиБ` : ''}`);
}
writeFileSync(mPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`manifest: ${mPath}`);
