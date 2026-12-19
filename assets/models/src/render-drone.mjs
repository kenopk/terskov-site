/* global console */
/**
 * Статичные кадры дрона без браузера (режим без WebGL, слабые устройства):
 *   node assets/models/src/render-drone.mjs
 *
 * → assets/models/renders/drone-hero.webp — поза героя (drone.config.json →
 *   sections.items.hero.rotationDeg), прозрачный фон, свет «дня в стратосфере»
 *   (солнце слева-сверху, холодный контровой, небо/дымка снизу) — ложится на
 *   CSS-фолбэк фона героя; 1200×800, ≤ 60 КБ.
 * → assets/models/renders/drone-night.webp — та же модель на тёмной сцене гибрида
 *   (ключ #F2F6FF + контровой #9FD8FF + полоса горизонта): проверка, что белый
 *   корпус — самый светлый объект кадра, а не тёмный силуэт; запасной кадр
 *   для ночных глав.
 * Программный растеризатор (projects/lib/poster.mjs), не снимок сцены сайта.
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Box3, Sphere } from 'three';
import { loadGLB } from './projects/lib/preview.mjs';
import { renderPoster, saveWebp, STUDIO } from './projects/lib/poster.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..');
const cfg = JSON.parse(readFileSync(resolve(here, '../../../content/drone.config.json'), 'utf8'));
const D = Math.PI / 180;
const hex = (h) => {
  const n = parseInt(h.slice(1), 16);
  const s = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  return s.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
};

async function posed() {
  const g = await loadGLB(resolve(root, 'drone.glb'));
  const r = cfg.sections.items.hero.rotationDeg;
  const m = g.scene;
  // Как в сцене: порядок ZXY, y = yaw, x = pitch, z = −roll (пространство камеры).
  m.rotation.set(r.pitch * D, r.yaw * D, -(r.roll ?? 0) * D, 'ZXY');
  m.updateMatrixWorld(true);
  const sphere = new Box3().setFromObject(m, true).getBoundingSphere(new Sphere());
  return { scene: m, sphere };
}

const cam = { azimuthDeg: 0, elevationDeg: 0, distance: 3.2, fovDeg: cfg.camera?.fovDeg ?? 35 };

// День в стратосфере (пресет stratosphere: солнце слева, высота ≈ 16–28°, rim #BFE3FF).
const DAY = {
  lights: [
    { dir: [-0.77, 0.47, 0.44], color: hex('#FFF4E6'), k: 2.7, shadow: true },
    { dir: [0.3, 0.55, -1], color: hex('#BFE3FF'), k: 1.3 },
    { dir: [0.6, -0.4, 0.3], color: hex('#8FA6C4'), k: 0.35 },
  ],
  hemi: { sky: hex('#8CAEF0'), ground: hex('#4E5D6E'), k: 0.75 },
  env: { k: 1, band: hex('#CFE6FF'), bandK: 1.2, top: hex('#2F5FC4'), bottom: hex('#4E5D6E'), softbox: 4, stripK: 0 },
  exposure: 1.0,
};

{
  const { scene, sphere } = await posed();
  const { png } = renderPoster(scene, cam, { W: 1200, H: 800, radius: sphere.radius, center: sphere.center, light: DAY, transparent: true, fit: 0.92 });
  const r = saveWebp(png, resolve(root, 'renders/drone-hero.webp'), { maxKB: 60, alpha: true });
  console.log(`drone-hero.webp: ${(r.bytes / 1024).toFixed(1)} КиБ (q ${r.quality}), прозрачный фон`);
}
{
  const { scene, sphere } = await posed();
  const { png } = renderPoster(scene, { ...cam, elevationDeg: 6 }, { W: 1200, H: 800, radius: sphere.radius, center: sphere.center, light: STUDIO, fit: 0.8, pool: 0.03, horizon: 0.7, noPlinth: true });
  const r = saveWebp(png, resolve(root, 'renders/drone-night.webp'), { maxKB: 60 });
  console.log(`drone-night.webp: ${(r.bytes / 1024).toFixed(1)} КиБ (q ${r.quality})`);
}
