/* global console, process */
/**
 * Проверка витрин по общему manifest.json (обе группы):
 *   node assets/models/src/projects/check.mjs [slug …]
 * Заголовок и чанки GLB, ≤ 600 КБ, 5–40 тыс. треугольников, расширения
 * (только известные three без декодеров), узлы из manifest (взрыв, якоря,
 * эффекты, pose_passport), ≤ 4 якоря, нет узлов-«надписей», загрузка через
 * GLTFLoader, клипы explode + свой, центр габарита около 0; облегчённый
 * вариант lite (≤ 15 тыс. треуг., те же узлы и клипы) и постеры WebP ≤ 60 КБ.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Box3, Vector3 } from 'three';
import { loadGLB } from './lib/preview.mjs';
import { copyLabel } from './lib/labels.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(here, '../../projects');
const manifest = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8'));
const want = process.argv.slice(2);
const KNOWN = new Set(['KHR_mesh_quantization', 'KHR_materials_emissive_strength', 'KHR_materials_clearcoat', 'KHR_materials_transmission', 'KHR_materials_ior', 'KHR_materials_specular']);
const MAX = 600 * 1024;
let fail = 0;
const ok = (c, m) => {
  console.log(`${c ? '  ✓' : '  ✗'} ${m}`);
  if (!c) fail++;
};

for (const [slug, e] of Object.entries(manifest.projects)) {
  if (want.length && !want.includes(slug)) continue;
  console.log(`${slug} (${e.group})`);
  const file = resolve(dir, e.file);
  ok(existsSync(file), `файл ${e.file}`);
  if (!existsSync(file)) continue;
  const buf = readFileSync(file);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  ok(dv.getUint32(0, true) === 0x46546c67 && dv.getUint32(4, true) === 2, 'магия glTF, версия 2');
  ok(dv.getUint32(8, true) === buf.byteLength, 'длина в заголовке = размер файла');
  const jl = dv.getUint32(12, true);
  ok(dv.getUint32(16, true) === 0x4e4f534a && dv.getUint32(20 + jl + 4, true) === 0x004e4942, 'чанки JSON + BIN');
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jl)));
  ok(buf.byteLength <= MAX, `размер ${(buf.byteLength / 1024).toFixed(1)} КиБ ≤ 600`);
  ok(buf.byteLength === e.bytes, 'размер совпадает с manifest');
  let tris = 0;
  for (const m of json.meshes) for (const p of m.primitives) tris += json.accessors[p.indices].count / 3;
  ok(tris >= 5000 && tris <= 40000, `треугольников ${tris} (5–40 тыс.)`);
  const ext = json.extensionsRequired ?? [];
  ok(ext.every((x) => KNOWN.has(x)), `обязательные расширения: ${ext.join(', ') || '—'}`);
  ok((json.textures?.length ?? 0) === 0 && (json.images?.length ?? 0) === 0, 'без текстур');
  const names = new Set(json.nodes.map((n) => n.name));
  ok(names.has(slug), `корень = ${slug}`);
  const bad = [...names].filter((n) => /logo|label_text|decal|brand/i.test(n ?? ''));
  ok(bad.length === 0, 'нет узлов логотипов/надписей');
  const miss = [...e.explode.map((x) => x.node), ...e.hotspots.map((h) => h.node), ...(e.fx ?? []), ...(e.hideOnExplode ?? [])].filter((n) => !names.has(n));
  ok(miss.length === 0, `узлы из manifest есть в GLB${miss.length ? ': нет ' + miss.join(', ') : ''}`);
  ok(e.hotspots.length >= 1 && e.hotspots.length <= 4, `якорей ${e.hotspots.length} (1–4)`);
  const lbBad = e.hotspots.filter((h) => JSON.stringify(h.label ?? null) !== JSON.stringify(copyLabel(slug, h.node.replace(/^hotspot_/, ''))));
  ok(lbBad.length === 0, `подписи якорей = подтверждённые тексты docs/copy/showcase.json (без подписи: ${e.hotspots.filter((h) => !h.label).map((h) => h.node).join(', ') || '—'})${lbBad.length ? '; расходятся: ' + lbBad.map((h) => h.node).join(', ') : ''}`);
  const glbLb = json.nodes.filter((n) => n.name?.startsWith('hotspot_')).filter((n) => JSON.stringify(n.extras?.label ?? null) !== JSON.stringify(copyLabel(slug, n.name.replace(/^hotspot_/, ''))));
  ok(glbLb.length === 0, `extras.label в GLB = manifest${glbLb.length ? '; расходятся: ' + glbLb.map((n) => n.name).join(', ') : ''}`);
  ok(!e.posePassport || names.has('pose_passport'), 'pose_passport');
  // Анимация только групп: мешы-листья не должны быть целями каналов.
  const meshNodes = new Set(json.nodes.map((n, i) => (n.mesh !== undefined ? i : -1)).filter((i) => i >= 0));
  const animMesh = (json.animations ?? []).flatMap((a) => a.channels.map((c) => c.target.node)).filter((i) => meshNodes.has(i));
  ok(animMesh.length === 0, 'клипы не двигают мешы напрямую (квантование)');
  let gltf;
  try {
    gltf = await loadGLB(file);
    ok(true, 'GLTFLoader (three) читает файл');
  } catch (err) {
    ok(false, `GLTFLoader: ${err.message}`);
    continue;
  }
  const clipNames = gltf.animations.map((a) => a.name);
  ok(clipNames.includes('explode') && clipNames.length >= 2, `клипы: ${clipNames.join(', ')}`);
  const box = new Box3();
  gltf.scene.traverse((o) => o.isMesh && box.expandByObject(o, true));
  const c = box.getCenter(new Vector3());
  const s = box.getSize(new Vector3());
  ok(c.length() < 0.02 * Math.max(s.x, s.y, s.z) + 1e-3, `центр габарита ≈ 0 (${c.toArray().map((v) => v.toFixed(3)).join(', ')})`);
  ok(e.caption?.ru === 'модель временная' && e.caption?.en === 'temporary model', 'подпись «модель временная»');
  ok(names.has('pose_passport') && e.posePassport === 'pose_passport', 'узел pose_passport в GLB и в manifest');

  // Облегчённый вариант для телефона.
  const lf = e.lite && resolve(dir, e.lite.file);
  ok(!!lf && existsSync(lf), `lite: ${e.lite?.file ?? 'нет записи'}`);
  if (lf && existsSync(lf)) {
    const lb = readFileSync(lf);
    const ljl = lb.readUInt32LE(12);
    const lj = JSON.parse(new TextDecoder().decode(lb.subarray(20, 20 + ljl)));
    let lt = 0;
    for (const m of lj.meshes) for (const p of m.primitives) lt += lj.accessors[p.indices].count / 3;
    ok(lt <= 15000 && lt < tris, `lite: треугольников ${lt} (≤ 15 тыс., меньше полной)`);
    ok(lb.length === e.lite.bytes && lt === e.lite.triangles, 'lite: размер и треугольники совпадают с manifest');
    ok(lb.length < buf.byteLength, `lite: ${(lb.length / 1024).toFixed(1)} КиБ < полной`);
    const lnames = new Set(lj.nodes.map((n) => n.name));
    const lmiss = [...names].filter((n) => n && !lnames.has(n) && !/__/.test(n));
    ok(lmiss.length === 0, `lite: те же узлы (части, якоря, fx, pose_passport)${lmiss.length ? ': нет ' + lmiss.join(', ') : ''}`);
    try {
      const lg = await loadGLB(lf);
      const ln = lg.animations.map((a) => a.name).join(',');
      ok(ln === clipNames.join(','), `lite: GLTFLoader, клипы ${ln}`);
    } catch (err) {
      ok(false, `lite: GLTFLoader: ${err.message}`);
    }
  }

  // Постеры (режим без WebGL).
  for (const k of ['assembled', 'exploded']) {
    const pf = e.poster?.[k] && resolve(dir, e.poster[k]);
    const exists = !!pf && existsSync(pf);
    ok(exists, `постер ${k}: ${e.poster?.[k] ?? 'нет записи'}`);
    if (!exists) continue;
    const pb = readFileSync(pf);
    ok(pb.subarray(0, 4).toString() === 'RIFF' && pb.subarray(8, 12).toString() === 'WEBP', `постер ${k}: WebP`);
    ok(pb.length <= 60 * 1024, `постер ${k}: ${(pb.length / 1024).toFixed(1)} КиБ ≤ 60`);
  }
}
console.log(fail ? `ОШИБОК: ${fail}` : 'всё в порядке');
process.exit(fail ? 1 : 0);
