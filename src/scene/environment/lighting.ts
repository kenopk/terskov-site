/**
 * Свет дрона из пресета окружения: ключевой (солнце или луна — плавно по
 * весам), полусфера неба/земли и контровая подсветка. Направления — в системе
 * камеры дрона (она неподвижна и смотрит в −Z), как lighting в drone.config.json.
 * Без three и DOM.
 */
import { MOON_DIR } from './terrain-model.ts';
import type { Atmosphere, PresetDef, RGB } from './presets.ts';
import {
  clamp,
  decodeSrgb,
  luminance,
  shadeDirection,
  skyUniforms,
  smoothstep,
  worldToCamera,
} from './sky-model.ts';

export interface DroneLighting {
  /** Направление НА источник, система камеры дрона. */
  keyDir: RGB;
  /** Цвет ключа (линейный, максимум канала 1). */
  keyColor: RGB;
  /** Множитель к lighting.sun.intensity конфига (≈ 1 днём, меньше в сумерках). */
  keyIntensity: number;
  hemiSky: RGB;
  hemiGround: RGB;
  /** Множитель к lighting.hemisphere.intensity. */
  hemiIntensity: number;
  rimDir: RGB;
  rimColor: RGB;
  /** Абсолютная интенсивность контрового света (0 — выключен). */
  rimIntensity: number;
}

const normMax = (c: RGB): RGB => {
  const m = Math.max(c[0], c[1], c[2], 1e-6);
  return [c[0] / m, c[1] / m, c[2] / m];
};
const norm = (a: RGB): RGB => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const decode3 = (c: RGB): RGB => [decodeSrgb(c[0]), decodeSrgb(c[1]), decodeSrgb(c[2])];
/** Луна #C9D8FF (дизайнер Б, studio.drone): ночью ключ дрона — холодный. */
const MOON_COLOR: RGB = [0.584, 0.686, 1];

export function droneLighting(def: PresetDef, a: Atmosphere): DroneLighting {
  const U = skyUniforms(def, a);
  // Солнце: пропускание атмосферы (физическое небо) или белое (градиентное).
  const T: RGB = def.features.physicalSky
    ? [U.sunV[0] / a.sunIntensity, U.sunV[1] / a.sunIntensity, U.sunV[2] / a.sunIntensity]
    : (() => {
        const k = smoothstep(-2, 6, a.sunElevation);
        return [k, k * 0.98, k * 0.94] as RGB;
      })();
  // Вес солнца гаснет плавно с его высотой: из стратосферы солнце видно и под
  // горизонтом (−20…−30°), и без этого ключ резко перескакивал на луну.
  const ws = Math.min(1, Math.max(T[0], T[1], T[2]) * 1.1) * smoothstep(-38, 4, a.sunElevation);
  const wm = clamp(a.moon, 0, 2) * 0.6;
  const total = ws + wm;
  const sunCol = normMax(T);
  const keyWorld = norm([
    U.sunDir[0] * ws + MOON_DIR[0] * wm + 1e-6,
    U.sunDir[1] * ws + MOON_DIR[1] * wm,
    U.sunDir[2] * ws + MOON_DIR[2] * wm,
  ]);
  // Ключ ниже горизонта светил бы снизу — поднимаем к мягкому верхнему свету.
  const keyCam = worldToCamera(keyWorld, a.pitch, a.yaw);
  if (keyCam[1] < 0.15) keyCam[1] = 0.15;
  const keyColor: RGB =
    total > 1e-6
      ? normMax([
          (sunCol[0] * ws + MOON_COLOR[0] * wm) / total,
          (sunCol[1] * ws + MOON_COLOR[1] * wm) / total,
          (sunCol[2] * ws + MOON_COLOR[2] * wm) / total,
        ])
      : MOON_COLOR;
  const o = { time: 0, travel: 0, pixelAngle: 0.002, plain: true };
  const up = decode3(shadeDirection(norm([0, 1, -0.6]), U, o));
  const down = decode3(shadeDirection(norm([0, -1, -0.6]), U, o));
  const horizon = decode3(shadeDirection(norm([0, U.muH + 0.02, -1]), U, o));
  return {
    keyDir: norm(keyCam),
    keyColor,
    // Ночью ключ — луна не слабее ~1,6 (× sunIntensity 3): дрон не тёмный силуэт (review-1).
    keyIntensity: clamp(total, 0.12 + 0.75 * Math.min(1, Math.max(0, a.moon)), 1.3),
    hemiSky: normMax(up),
    hemiGround: normMax(down),
    hemiIntensity: clamp(luminance(horizon) * 1.6 + luminance(up) * 0.6, 0.12, 1.2),
    rimDir: norm([0.3, 0.55, -1]),
    rimColor: a.rimColor,
    // Контровой ≥ 2,2 при rim 0,6 (кромка на ночном небе, design-tokens.json → studio.drone).
    rimIntensity: clamp(a.rim, 0, 3) * 4,
  };
}
