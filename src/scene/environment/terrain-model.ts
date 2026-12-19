/**
 * Рельеф пресета relief — эталон на TypeScript (как TERRAIN_* в glsl.ts).
 * Без three и DOM: высоты для проверки «долина под камерой свободна» и
 * превью-рендер в node (лучевой марш по карте высот вместо сетки вершин).
 */
import { vnoise, clamp, smoothstep, aces, encodeSrgb } from './sky-model.ts';
import type { RGB } from './presets.ts';

/** Высота рельефа, м, в точке (x, z) поля (z — уже со сдвигом полёта). */
export function terrainHeight(x: number, z: number): number {
  let qx = x * 0.055;
  let qz = z * 0.055;
  let r = 0;
  let a = 0.5;
  for (let i = 0; i < 5; i++) {
    const n = vnoise(qx, qz);
    const k = 1 - Math.abs(2 * n - 1);
    r += a * k * k;
    const nx = (0.8 * qx - 0.6 * qz) * 2.03 + 1.7;
    const nz = (0.6 * qx + 0.8 * qz) * 2.03 + 9.2;
    qx = nx;
    qz = nz;
    a *= 0.5;
  }
  const big = vnoise(x * 0.012 + 3.1, z * 0.012 - 1.7);
  const valley = smoothstep(2, 16, Math.abs(x));
  return Math.pow(r, 1.7) * (7 + 15 * big) * (0.1 + 0.9 * valley) - 0.6;
}

/** Нормаль по конечным разностям (шаг как в шейдере). */
export function terrainNormal(x: number, z: number): RGB {
  const e = 0.18;
  const hx = terrainHeight(x + e, z) - terrainHeight(x - e, z);
  const hz = terrainHeight(x, z + e) - terrainHeight(x, z - e);
  const l = Math.hypot(hx, 2 * e, hz);
  return [-hx / l, (2 * e) / l, -hz / l];
}

/** Луч из камеры до рельефа: расстояние, м, или −1 (уходит за дальнюю границу). */
export function marchTerrain(
  cam: RGB,
  dir: RGB,
  travel: number,
  maxDist = 90,
): number {
  let t = 0.3;
  let prev = t;
  for (let i = 0; i < 160 && t < maxDist; i++) {
    const px = cam[0] + dir[0] * t;
    const py = cam[1] + dir[1] * t;
    const pz = cam[2] + dir[2] * t;
    const gap = py - terrainHeight(px, pz - travel);
    if (gap < 0) {
      let lo = prev;
      let hi = t;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) / 2;
        const g =
          cam[1] + dir[1] * mid - terrainHeight(cam[0] + dir[0] * mid, cam[2] + dir[2] * mid - travel);
        if (g < 0) hi = mid;
        else lo = mid;
      }
      return (lo + hi) / 2;
    }
    prev = t;
    t += clamp(gap * 0.45, 0.04, 1.5);
  }
  return -1;
}

/** Освещённый цвет поверхности на дисплее до тумана (как в TERRAIN_FRAG). */
export function terrainLit(
  n: RGB,
  sunDir: RGB,
  sunG: RGB,
  moonDir: RGB,
  moon: number,
  horizon: RGB,
  night: RGB,
  exposure: number,
): RGB {
  const alb: RGB = [0.045, 0.055, 0.07];
  const ds = Math.max(n[0] * sunDir[0] + n[1] * sunDir[1] + n[2] * sunDir[2], 0) / Math.PI;
  const dm = Math.max(n[0] * moonDir[0] + n[1] * moonDir[1] + n[2] * moonDir[2], 0);
  const hemi = 0.5 + 0.5 * n[1];
  const moonC: RGB = [0.55, 0.66, 0.9];
  const out: RGB = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const amb = (horizon[i] as number) * 0.55 + (night[i] as number) * 30;
    const lit = (sunG[i] as number) * ds + (moonC[i] as number) * 0.35 * moon * dm + amb * hemi;
    out[i] = encodeSrgb(aces((alb[i] as number) * lit * exposure));
  }
  return out;
}

/** Направление на луну в мире фона: высоко слева-сзади (холодный ключ ночью). */
export const MOON_DIR: RGB = (() => {
  const e = (38 * Math.PI) / 180;
  const a = (-62 * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
})();
