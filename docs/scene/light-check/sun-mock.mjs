/* global console, URL */
/**
 * Макет диска солнца (review-2 №2) без браузера: небо героя эталонной моделью
 * в масштабе прохода 0,35 вокруг солнца → out/sun-bg-{disc,nodisc}.json
 * (RGB 0…255) и параметры спрайта (sun-sprite.ts). Склейка — sun-mock.py.
 * Это приближение (CPU-модель неба, апскейл билинейный, как у браузера).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import * as P from '../../../src/scene/environment/presets.ts';
import * as S from '../../../src/scene/environment/sky-model.ts';
import { placeSun, sunDiscLook } from '../../../src/scene/environment/sun-sprite.ts';

mkdirSync(new URL('out/', import.meta.url), { recursive: true });
const def = P.PRESETS.stratosphere;
const a = P.sectionAtmospheres(def, ['hero'])[0];
const U = S.skyUniforms(def, a);
const W = 1920, H = 1080, SC = 0.35;
const f = 1 / Math.tan((def.fovDeg * Math.PI) / 360);
const at = placeSun(S.worldToCamera(U.sunDir, a.pitch, a.yaw), f / (W / H), f, W, H);
const look = sunDiscLook(U);
// Окно 240×160 CSS px вокруг солнца.
const box = { x0: Math.round(at.x - 120), y0: Math.round(at.y - 80), w: 240, h: 160 };
const bw = Math.round(W * SC), bh = Math.round(H * SC);
function render(tag) {
  const x0 = Math.floor(box.x0 * SC) - 1, y0 = Math.floor(box.y0 * SC) - 1;
  const w = Math.ceil(box.w * SC) + 3, h = Math.ceil(box.h * SC) + 3;
  const px = [];
  for (let j = 0; j < h; j++)
    for (let i = 0; i < w; i++) {
      const d = S.cameraRay(((x0 + i + 0.5) / bw) * 2 - 1, 1 - ((y0 + j + 0.5) / bh) * 2, def.fovDeg, bw / bh, a.pitch, a.yaw);
      const c = S.shadeDirection(d, U, { time: 0, travel: 0, pixelAngle: 0.004 });
      px.push(c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)));
    }
  writeFileSync(new URL(`out/sun-bg-${tag}.json`, import.meta.url), JSON.stringify({ x0, y0, w, h, scale: SC, px }));
}
render('disc');
S.SUN_DISC_COS[0] = 1.5;
S.SUN_DISC_COS[1] = 2;
render('nodisc');
writeFileSync(new URL('out/sun-sprite.json', import.meta.url), JSON.stringify({ box, at, look }));
console.log('солнце', at, look);
