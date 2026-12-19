/* global console, process */
/**
 * «Лицо +Z» и якоря на лицевой стороне (все записи manifest.json):
 *   node assets/models/src/projects/check-front.mjs [slug …]
 *
 * Для собранной модели (взрыв 0):
 *   1) pose_passport стоит со стороны +Z (камера смотрит на лицо модели) и
 *      смотрит в центр габарита;
 *   2) каждый hotspot_* из камеры pose_passport — перед камерой, в кадре
 *      (|NDC| ≤ 0,95) и не закрыт непрозрачной геометрией (луч камера → якорь
 *      не встречает непрозрачный меш раньше, чем за 4 % радиуса до якоря;
 *      прозрачные glass_* и fx_* не считаются).
 * Это проверка геометрии GLB, не вида сайта: сцена может поворачивать модель
 * поверх «паспорта» (вертушка, взрыв), тогда якоря временно уходят на тыл.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PerspectiveCamera, Raycaster, Vector3 } from 'three';
import { loadGLB, boundsOf } from './lib/preview.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const dir = resolve(here, '../../projects');
const manifest = JSON.parse(readFileSync(resolve(dir, 'manifest.json'), 'utf8'));
const want = process.argv.slice(2);
let fail = 0;
const ok = (c, m) => {
  console.log(`${c ? '  ✓' : '  ✗'} ${m}`);
  if (!c) fail++;
};
const transparent = (o) => {
  const m = o.material;
  return /^fx_|^glass_/.test(m?.name ?? '') || /^fx_/.test(o.name) || (m?.transparent && (m.opacity ?? 1) < 0.9);
};

for (const [slug, e] of Object.entries(manifest.projects)) {
  if (want.length && !want.includes(slug)) continue;
  console.log(`${slug}`);
  const gltf = await loadGLB(resolve(dir, e.file));
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const { sphere } = boundsOf(root);
  const pose = root.getObjectByName('pose_passport');
  ok(!!pose, 'узел pose_passport');
  if (!pose) continue;
  const cam = new PerspectiveCamera(pose.userData.fov ?? e.camera?.fovDeg ?? 30, 1.5, 0.001, 1000);
  pose.matrixWorld.decompose(cam.position, cam.quaternion, cam.scale);
  cam.scale.set(1, 1, 1);
  cam.updateMatrixWorld(true);
  const toC = sphere.center.clone().sub(cam.position);
  ok(cam.position.z - sphere.center.z > 0.3 * toC.length(), `pose_passport со стороны +Z (z камеры ${cam.position.z.toFixed(2)}, центр ${sphere.center.z.toFixed(2)})`);
  const look = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
  ok(look.angleTo(toC) < 0.05, `pose_passport смотрит в центр габарита (${((look.angleTo(toC) * 180) / Math.PI).toFixed(1)}°)`);

  const meshes = [];
  root.traverse((o) => o.isMesh && o.visible && !transparent(o) && meshes.push(o));
  const ray = new Raycaster();
  const tol = 0.04 * sphere.radius;
  const hs = [];
  root.traverse((o) => o.name.startsWith('hotspot_') && hs.push(o));
  for (const h of hs) {
    const p = h.getWorldPosition(new Vector3());
    const ndc = p.clone().project(cam);
    const inFront = p.clone().applyMatrix4(cam.matrixWorldInverse).z < 0;
    const inFrame = Math.abs(ndc.x) <= 0.95 && Math.abs(ndc.y) <= 0.95;
    const d = p.distanceTo(cam.position);
    ray.set(cam.position, p.clone().sub(cam.position).normalize());
    ray.far = d;
    const hit = ray.intersectObjects(meshes, false)[0];
    const clear = !hit || hit.distance >= d - tol;
    ok(inFront && inFrame && clear, `${h.name}: ${inFront && inFrame ? 'в кадре' : 'вне кадра'}${clear ? ', виден' : `, закрыт «${hit.object.name || hit.object.parent?.name}» (${hit.object.material?.name}) на ${((d - hit.distance) / sphere.radius).toFixed(2)} R до якоря`}`);
  }
}
console.log(fail ? `ОШИБОК: ${fail}` : 'всё в порядке');
process.exit(fail ? 1 : 0);
