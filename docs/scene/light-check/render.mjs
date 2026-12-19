/* global console, process */
/**
 * Проверка света дрона без браузера: программный растеризатор 3D-группы
 * (assets/models/src/projects/lib/poster.mjs, GGX + лак), свет — droneLighting()
 * пресета stratosphere по секциям, отражения — небо того же пресета (3 полосы).
 * Это приближение three (ACES, интенсивности / π), не снимок сайта.
 *   node --experimental-strip-types docs/scene/light-check/render.mjs [метка]
 * → docs/scene/light-check/out/<метка>-<секция>.png (+ сводка яркости в консоли).
 */
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Box3, Sphere } from 'three';
import { loadGLB } from '../../../assets/models/src/projects/lib/preview.mjs';
import { renderPoster } from '../../../assets/models/src/projects/lib/poster.mjs';
import * as P from '../../../src/scene/environment/presets.ts';
import { droneLighting } from '../../../src/scene/environment/lighting.ts';
import { shadeDirection, skyUniforms, decodeSrgb } from '../../../src/scene/environment/sky-model.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const label = process.argv[2] ?? 'now';
const cfg = JSON.parse(readFileSync(resolve(root, 'content/drone.config.json'), 'utf8'));
const D = Math.PI / 180;
const IDS = ['hero', 'ru70', 'projects', 'skills', 'experience', 'contacts'];
const def = P.PRESETS.stratosphere;
const list = P.sectionAtmospheres(def, IDS);
const out = resolve(here, 'out');
mkdirSync(out, { recursive: true });
const dec = (c) => c.map(decodeSrgb);
const norm = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};

for (const [i, id] of IDS.entries()) {
  if (!['hero', 'ru70', 'projects', 'contacts'].includes(id)) continue;
  const a = list[i];
  const l = droneLighting(def, a);
  const U = skyUniforms(def, a);
  const o = { time: 0, travel: 0, pixelAngle: 0.002, plain: true };
  const up = dec(shadeDirection(norm([0, 1, -0.4]), U, o));
  const hz = dec(shadeDirection(norm([0, U.muH + 0.02, -1]), U, o));
  const dn = dec(shadeDirection(norm([0, -1, -0.4]), U, o));
  const g = await loadGLB(resolve(root, 'assets/models/drone.glb'));
  const r = cfg.sections.items[id]?.rotationDeg ?? cfg.sections.items.hero.rotationDeg;
  g.scene.rotation.set(r.pitch * D, r.yaw * D, -(r.roll ?? 0) * D, 'ZXY');
  g.scene.updateMatrixWorld(true);
  const sphere = new Box3().setFromObject(g.scene, true).getBoundingSphere(new Sphere());
  const L = cfg.lighting;
  const k = (I) => I / Math.PI;
  const light = {
    lights: [
      { dir: l.keyDir, color: l.keyColor, k: k(L.sun.intensity * l.keyIntensity), shadow: true },
      { dir: l.rimDir, color: l.rimColor, k: k(l.rimIntensity) },
    ],
    hemi: {
      sky: l.hemiSky,
      ground: l.hemiGround,
      k: k(L.hemisphere.intensity * l.hemiIntensity),
    },
    env: { k: 1, top: up, bottom: dn, band: hz, bandK: 1 },
    exposure: L.exposure,
  };
  // Фон кадра — небо у горизонта и зенит (для сравнения яркости дрона с фоном).
  const { png } = renderPoster(g.scene, { azimuthDeg: 0, elevationDeg: 0, distance: 3.2, fovDeg: cfg.camera?.fovDeg ?? 35 }, {
    W: 600, H: 400, ss: 1, radius: sphere.radius, center: sphere.center, light, transparent: true, fit: 0.9,
  });
  writeFileSync(resolve(out, `${label}-${id}.png`), png);
  const f = (v) => v.map((x) => x.toFixed(2)).join(',');
  console.log(`${id}: key [${f(l.keyDir)}] ×${l.keyIntensity.toFixed(2)} · rim [${f(l.rimDir)}] ×${l.rimIntensity.toFixed(2)} · hemi [${f(l.hemiSky)}] ×${l.hemiIntensity.toFixed(2)}`);
}
