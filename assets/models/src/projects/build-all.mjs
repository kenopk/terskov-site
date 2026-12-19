/* global console, process */
/**
 * Собрать все 7 витрин группы 3D-5А, обновить manifest.json и превью.
 *   node assets/models/src/projects/build-all.mjs [--no-preview] [--only slug,slug]
 *
 * manifest.json общий с группой 3D-5Б: записи других slug не трогаем.
 * Узлы взрыв-схемы, якоря и клипы берутся из готового GLB (extras.explode,
 * hotspot_*, animations), ракурс и подписи — из таблицы ниже.
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { exportShowcase } from './lib/export.mjs';
import { Vector3 } from 'three';
import { loadGLB, render, savePreview, boundsOf, applyExplode } from './lib/preview.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, '../../projects');
const manifestPath = resolve(outDir, 'manifest.json');

const CAPTION = { ru: 'модель временная', en: 'temporary model' };

/** Ракурс: азимут от +Z к +X, высота над горизонтом, дистанция в радиусах описанной сферы. */
export const TABLE = {
  'flight-controller-pixhawk': {
    camera: { azimuthDeg: -28, elevationDeg: 34, distance: 3.2, fovDeg: 30 },
    alt: { ru: 'Временная 3D-модель: плата полётного контроллера в корпусе с дымчатой крышкой', en: 'Temporary 3D model: a flight controller board in a case with a smoked lid' },
  },
  'fingerprint-login': {
    camera: { azimuthDeg: -16, elevationDeg: 38, distance: 3.0, fovDeg: 30 },
    alt: { ru: 'Временная 3D-модель: круглый датчик отпечатка на кабеле и плата с радиомодулем', en: 'Temporary 3D model: a round fingerprint sensor on a cable and a board with a radio module' },
  },
  'card-access': {
    camera: { azimuthDeg: -28, elevationDeg: 12, distance: 3.3, fovDeg: 30 },
    alt: { ru: 'Временная 3D-модель: настенный считыватель с антенной-катушкой и бесконтактная карта', en: 'Temporary 3D model: a wall reader with an antenna coil and a contactless card' },
  },
  'ter-1': {
    camera: { azimuthDeg: -25, elevationDeg: 38, distance: 3.1, fovDeg: 30 },
    alt: { ru: 'Временная 3D-модель: отладочная плата с микроконтроллером и штыревыми рядами', en: 'Temporary 3D model: a development board with a microcontroller and pin headers' },
  },
  'bsync-k1921vg015': {
    camera: { azimuthDeg: -20, elevationDeg: 36, distance: 3.0, fovDeg: 30 },
    alt: { ru: 'Временная 3D-модель: модуль с микроконтроллером и адаптер прошивки на перемычках', en: 'Temporary 3D model: a microcontroller module and a programming adapter on jumper wires' },
  },
  'esp32-examples': {
    camera: { azimuthDeg: -24, elevationDeg: 40, distance: 2.9, fovDeg: 30 },
    alt: { ru: 'Временная 3D-модель: учебная плата с кнопкой, датчиком, дисплеем и картой памяти', en: 'Temporary 3D model: a learning board with a button, a sensor, a display and a memory card' },
  },
  ecsimulator: {
    camera: { azimuthDeg: -22, elevationDeg: 10, distance: 3.0, fovDeg: 30 },
    alt: { ru: 'Временная 3D-модель: монитор с окном схемы и объёмные компоненты', en: 'Temporary 3D model: a monitor with a circuit window and floating 3D parts' },
  },
};

/** Что сцене нужно знать о GLB: узлы взрыва, эффекты, якоря, клипы, ракурс. */
function describe(gltf) {
  const explode = [];
  const hide = [];
  const hotspots = [];
  const fx = [];
  let pose = null;
  gltf.scene.traverse((o) => {
    const e = o.userData?.explode;
    if (Array.isArray(e)) explode.push({ node: o.name, offset: e.map((v) => +(+v).toFixed(4)) });
    if (o.userData?.hideOnExplode) hide.push(o.name);
    if (o.userData?.fx || o.name.startsWith('fx_')) if (!fx.includes(o.name) && !o.isMesh) fx.push(o.name);
    if (o.name.startsWith('hotspot_')) hotspots.push({ node: o.name, label: o.userData.label });
    if (o.name === 'pose_passport') pose = o;
  });
  const clips = gltf.animations.map((a) => ({ name: a.name, duration: +a.duration.toFixed(2) }));
  let camera = null;
  if (pose) {
    const { sphere } = boundsOf(gltf.scene);
    const v = pose.getWorldPosition(new Vector3()).sub(sphere.center);
    const len = v.length();
    camera = {
      azimuthDeg: +((Math.atan2(v.x, v.z) * 180) / Math.PI).toFixed(1),
      elevationDeg: +((Math.asin(v.y / len) * 180) / Math.PI).toFixed(1),
      distance: +(len / sphere.radius).toFixed(2),
      fovDeg: pose.userData.fov ?? 30,
      target: [0, 0, 0],
    };
  }
  return { explode, hide, fx, hotspots, clips, posePassport: pose ? 'pose_passport' : null, camera };
}

/** Облегчённый вариант группы Б: файл <slug>-lite.glb рядом с полным. */
function liteInfo(slug) {
  const f = resolve(outDir, `${slug}-lite.glb`);
  if (!existsSync(f)) return null;
  const buf = readFileSync(f);
  const jl = buf.readUInt32LE(12);
  const json = JSON.parse(buf.subarray(20, 20 + jl).toString('utf8'));
  let tris = 0;
  for (const m of json.meshes) for (const p of m.primitives) tris += json.accessors[p.indices].count / 3;
  return { file: `${slug}-lite.glb`, bytes: buf.length, triangles: tris };
}

const only = (() => {
  const i = process.argv.indexOf('--only');
  return i > 0 ? process.argv[i + 1].split(',') : Object.keys(TABLE);
})();
// Старые «CAD»-превью (светлый фон) — только по флагу --preview; витрине нужны постеры (posters.mjs).
const preview = process.argv.includes('--preview');

const manifest = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8'))
  : { version: 1, projects: {} };
manifest.version = 1;
manifest.conventions = {
  units: '1 ед. = 10 см (мм × 0,01); центр габарита в собранном виде — (0,0,0); верх +Y; «лицо» к камере +Z',
  explode: 'узлы с extras.explode [dx,dy,dz] (в ед. модели, в системе родителя) — смещение при полном разборе; extras.hideOnExplode — спрятать при разборе; клип `explode` 0→1 с делает то же',
  hotspots: 'пустые узлы hotspot_*; extras.label {ru,en} — только подтверждённая подпись копирайтера (docs/copy/showcase.json без `_check`), у неподтверждённых якорей подписи нет — сайт их не подписывает',
  fx: 'узлы fx_* (extras.fx) — эффекты (свечение, кольца, импульсы), их можно гасить в режиме soft',
  camera: 'azimuthDeg — от +Z к +X, elevationDeg — над горизонтом, distance — в радиусах описанной сферы собранной модели, target — центр габарита',
  materials: 'общие имена PBR: pcb_mask_*, pcb_trace_*, fr4_edge, pad_enig, solder_tin, silk_white, ic_epoxy, metal_*, plastic_*, glass_* (прозрачные), led_*/screen_glow* (эмиссия), fx_* (эффекты)',
  compression: 'KHR_mesh_quantization (позиции int16, нормали int8) — GLTFLoader из three читает без декодеров',
  lite: 'lite {file, bytes, triangles} — облегчённая копия для телефона (≤ 14 тыс. и ≈ 60 % полной): те же узлы, extras, клипы и материалы; геометрия кластеризована (lib/finish.mjs)',
  poster: 'poster {assembled, exploded, width, height, bytes} — статичные кадры для режима без WebGL (тёмный фон гибрида, студийный свет, lib/poster.mjs), webp ≤ 60 КБ; пути от папки projects/',
  lighting: 'витрины рассчитаны на тёмную сцену: key #F2F6FF сверху-слева-спереди, rim #9FD8FF снизу-сзади, полусфера #6F8FC0/#05070D, PMREM с яркой полосой горизонта (направление Б); маска — лак clearcoat 1 / 0,05, нужен источник отражений',
};
manifest.caption = CAPTION;
manifest.projects ??= {};

mkdirSync(resolve(outDir, 'preview'), { recursive: true });

for (const slug of only) {
  const mod = await import(`./${slug}.mjs`);
  const out = resolve(outDir, `${slug}.glb`);
  const stats = await exportShowcase(mod.build(), { out, clips: mod.clips, passport: TABLE[slug].camera });
  const gltf = await loadGLB(out);
  const { explode, hide, fx, hotspots, clips, posePassport } = describe(gltf);
  manifest.projects[slug] = {
    file: `${slug}.glb`,
    bytes: stats.bytes,
    triangles: stats.tris,
    size: stats.size.map((v) => +v.toFixed(3)),
    group: '3D-5А',
    temporary: true,
    caption: CAPTION,
    alt: TABLE[slug].alt,
    camera: { ...TABLE[slug].camera, target: [0, 0, 0] },
    posePassport,
    turntable: { axis: 'y', degPerSec: 8 },
    explode,
    hideOnExplode: hide,
    fx,
    hotspots,
    clips,
    signatureClip: clips.find((c) => c.name !== 'explode')?.name ?? null,
    lite: stats.lite ? { file: stats.lite.file, bytes: stats.lite.bytes, triangles: stats.lite.tris } : manifest.projects[slug]?.lite ?? null,
    poster: manifest.projects[slug]?.poster ?? null,
    previews: manifest.projects[slug]?.poster ? [manifest.projects[slug].poster.assembled, manifest.projects[slug].poster.exploded] : [],
    generator: `assets/models/src/projects/${slug}.mjs`,
  };
  if (preview) {
    const { sphere } = boundsOf(gltf.scene);
    const opts = { radius: sphere.radius, center: sphere.center, W: 1200, H: 800 };
    savePreview(render(gltf.scene, TABLE[slug].camera, opts), resolve(outDir, `preview/${slug}.webp`));
    applyExplode(gltf.scene, 1);
    const cam = { ...TABLE[slug].camera, distance: TABLE[slug].camera.distance * 1.12 };
    savePreview(render(gltf.scene, cam, opts), resolve(outDir, `preview/${slug}-exploded.webp`));
  }
}

// Записи группы 3D-5Б: из их manifest-5b.json + данные из самих GLB.
const bPath = resolve(outDir, 'manifest-5b.json');
if (existsSync(bPath)) {
  const b = JSON.parse(readFileSync(bPath, 'utf8'));
  for (const m of b.models ?? []) {
    const file = resolve(outDir, `${m.slug}.glb`);
    if (!existsSync(file)) continue;
    const gltf = await loadGLB(file);
    const d = describe(gltf);
    manifest.projects[m.slug] = {
      file: `${m.slug}.glb`,
      bytes: m.bytes,
      triangles: m.triangles,
      size: m.size,
      group: '3D-5Б',
      temporary: m.temporary ?? true,
      caption: CAPTION,
      alt: m.title,
      camera: d.camera,
      posePassport: d.posePassport,
      turntable: { axis: 'y', degPerSec: 8 },
      explode: d.explode,
      hideOnExplode: d.hide,
      fx: d.fx,
      hotspots: m.hotspots?.map((h) => ({ node: h.node, label: h.label })) ?? d.hotspots,
      clips: m.clips ?? d.clips,
      signatureClip: (m.clips ?? d.clips).find((c) => c.name !== 'explode')?.name ?? null,
      lite: liteInfo(m.slug) ?? manifest.projects[m.slug]?.lite ?? null,
      poster: manifest.projects[m.slug]?.poster ?? null,
      previews: manifest.projects[m.slug]?.poster ? [manifest.projects[m.slug].poster.assembled, manifest.projects[m.slug].poster.exploded] : [],
      generator: m.source,
    };
  }
}

const sorted = Object.fromEntries(Object.keys(manifest.projects).sort().map((k) => [k, manifest.projects[k]]));
manifest.projects = sorted;
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
console.log(`manifest: ${manifestPath} (${Object.keys(sorted).length} записей)`);
