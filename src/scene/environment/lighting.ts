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
const lerp3 = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const WHITE: RGB = [1, 1, 1];
/** Верхний студийный ключ: сверху, чуть справа и со стороны камеры. */
const STUDIO_KEY: RGB = norm([0.35, 0.85, 0.4]);
/** Контровой по умолчанию: сзади-сверху-справа (как было до review-2). */
const RIM_DEFAULT: RGB = norm([0.3, 0.55, -1]);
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
  // Свет «продуктовой съёмки» (review-2 №4): физический источник (солнце/луна)
  // почти всегда ЗА дроном — оно в кадре над ним, — и лицевые грани видели только
  // голубую полусферу (серо-синий плоский дрон). Ключ переносим на сторону камеры:
  // та же сторона кадра и высота, что у светила, z → |z|, и смешиваем с верхним
  // студийным ключом; само светило остаётся контровым светом (кромка крыла).
  const src = worldToCamera(keyWorld, a.pitch, a.yaw);
  const front = norm([src[0], Math.max(src[1], 0.25), 0.6 * Math.abs(src[2])]);
  const keyCam = norm(lerp3(front, STUDIO_KEY, 0.5));
  const back = norm([src[0], Math.max(src[1], 0.3), -Math.max(Math.abs(src[2]), 0.6)]);
  const rimCam = norm(lerp3(back, RIM_DEFAULT, 0.4));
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
    keyDir: keyCam,
    keyColor,
    // Ночью ключ — луна не слабее ~1,6 (× sunIntensity 3): дрон не тёмный силуэт (review-1).
    // Днём ключ ×1,05: белый лак — самый светлый объект кадра (как у Exosat).
    keyIntensity: clamp(total * 1.05, 0.12 + 0.75 * Math.min(1, Math.max(0, a.moon)), 1.4),
    // Полусфера неба наполовину к белому: иначе насыщенно-синий заполняющий
    // красит белый корпус в серо-голубой.
    hemiSky: lerp3(normMax(up), WHITE, 0.45),
    hemiGround: normMax(down),
    hemiIntensity: clamp(luminance(horizon) * 1.6 + luminance(up) * 0.6, 0.12, 1.2),
    rimDir: rimCam,
    rimColor: a.rimColor,
    // Контровой 3 при rim 0,6 (холодная кромка; design-tokens.json → studio.drone).
    rimIntensity: clamp(a.rim, 0, 3) * 5,
  };
}
