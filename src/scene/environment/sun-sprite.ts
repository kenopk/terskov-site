/**
 * Диск солнца и ореол в ПОЛНОМ разрешении поверх фона (review-2 №2, v10 — к/с).
 *
 * Фон рисуется в масштабе 0,22…0,6 и растягивается браузером, поэтому диск
 * радиусом ~12 px превращался в «восьмиугольник» из 4–5 пикселей прохода.
 * v8 рисовал диск DOM-слоем с radial-gradient — QA-6: этот слой стоил ~10 к/с
 * на UHD 610 (запись стиля в каждом кадре фона → полный цикл стилей/отрисовки
 * страницы и перестройка слоёв композитора). v10: DOM-слоя нет. Фон публикует
 * кадр солнца (SunFrame: центр, радиус, цвет, прозрачность — CSS px), а рисует
 * его холст дрона (src/scene/sun-layer.ts) маленьким квадом в своём проходе
 * с аналитическим сглаживанием края; холст дрона и так в полном разрешении и
 * лежит прямо над холстом фона (между ними в DOM ничего нет: z sky 0 → scene 1).
 * Пока холст дрона не может (прозрачен, ещё не показан) — диск рисует купол
 * (uniform uSunDisc = 1), как с флагом ?nosun.
 *
 * Чистая часть (sunDiscLook, placeSun, sunFrame, haloAlpha) — без DOM и three,
 * проверяется в node.
 */
import { aces, clamp, encodeSrgb, smoothstep, type SkyUniforms } from './sky-model.ts';
import type { RGB } from './presets.ts';

/** Угловой радиус диска, рад: ~внешний край прежнего smoothstep(0,012 → 0,007) — тот же видимый размер, что был на сайте (~29 px на 1080). */
export const SUN_DISC_RADIUS = 0.0125;
/** Яркость диска относительно пропускания атмосферы (как `* 40.0` в glsl.ts). */
const DISC_GAIN = 40;
/** Радиус ореола в радиусах диска. */
export const HALO_RADII = 7;

export interface SunDiscLook {
  /** Цвет диска на дисплее (sRGB 0…1). */
  rgb: RGB;
  /** Непрозрачность диска 0…1 (0 — не рисовать). */
  alpha: number;
}

/**
 * Цвет и видимость диска по uniform-ам неба: тот же расчёт, что в шейдере
 * (пропускание × 40 × экспозиция → ACES → sRGB × оттенок), гаснет с
 * пропусканием, при градиентном небе (gradMix) и за кромкой Земли.
 */
export function sunDiscLook(U: SkyUniforms): SunDiscLook {
  if (!U.physical) return { rgb: [1, 1, 1], alpha: 0 };
  const lin: RGB = [
    U.sunV[0] * DISC_GAIN * U.exposure,
    U.sunV[1] * DISC_GAIN * U.exposure,
    U.sunV[2] * DISC_GAIN * U.exposure,
  ];
  const rgb: RGB = [
    clamp(encodeSrgb(aces(lin[0])) * U.tint[0], 0, 1),
    clamp(encodeSrgb(aces(lin[1])) * U.tint[1], 0, 1),
    clamp(encodeSrgb(aces(lin[2])) * U.tint[2], 0, 1),
  ];
  const peak = Math.max(lin[0], lin[1], lin[2]);
  // Кромка Земли: центр диска уходит за неё — диск гаснет за ±0,8 радиуса.
  const limb = smoothstep(-0.8 * SUN_DISC_RADIUS, 0.8 * SUN_DISC_RADIUS, U.sunDir[1] - U.muH);
  const alpha = clamp(peak / 0.6, 0, 1) * clamp(1 - U.gradMix, 0, 1) * limb;
  return { rgb, alpha: alpha < 0.004 ? 0 : alpha };
}

export interface SunPlacement {
  /** Центр диска, CSS px от левого верхнего угла холста. */
  x: number;
  y: number;
  /** Радиус диска, CSS px. */
  r: number;
}

/**
 * Экранное положение по направлению на солнце в системе камеры (three: камера
 * смотрит в −Z) и элементам проекции P[0], P[5]. null — солнце за камерой
 * или дальше ореола от края кадра.
 */
export function placeSun(
  view: RGB,
  p0: number,
  p5: number,
  width: number,
  height: number,
): SunPlacement | null {
  const z = -view[2];
  if (z <= 1e-3) return null;
  const nx = (p0 * view[0]) / z;
  const ny = (p5 * view[1]) / z;
  const x = ((nx + 1) / 2) * width;
  const y = ((1 - ny) / 2) * height;
  // Радиус: угол × масштаб проекции (растяжение у края кадра при FOV 50° < 10 %).
  const r = (SUN_DISC_RADIUS * p5 * height) / 2;
  const pad = r * HALO_RADII;
  if (x < -pad || y < -pad || x > width + pad || y > height + pad) return null;
  return { x, y, r };
}

/** Кадр солнца для холста дрона (CSS px окна). */
export interface SunFrame {
  x: number;
  y: number;
  /** Радиус диска, px (квантован по 0,25 px). */
  r: number;
  rgb: RGB;
  alpha: number;
}

/** Кадр по виду и положению; null — рисовать нечего. Квантование — чтобы не будить холст дрона по пустякам. */
export function sunFrame(look: SunDiscLook, at: SunPlacement | null): SunFrame | null {
  if (!at || look.alpha <= 0) return null;
  const q = (v: number, step: number) => Math.round(v / step) * step;
  return {
    x: q(at.x, 0.1),
    y: q(at.y, 0.1),
    r: Math.max(0.5, q(at.r, 0.25)),
    rgb: [q(look.rgb[0], 1 / 255), q(look.rgb[1], 1 / 255), q(look.rgb[2], 1 / 255)],
    alpha: q(look.alpha, 1 / 255),
  };
}

/** Кадры совпадают (перерисовка холста дрона не нужна). */
export function sameSunFrame(a: SunFrame | null, b: SunFrame | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.x === b.x &&
    a.y === b.y &&
    a.r === b.r &&
    a.alpha === b.alpha &&
    a.rgb[0] === b.rgb[0] &&
    a.rgb[1] === b.rgb[1] &&
    a.rgb[2] === b.rgb[2]
  );
}

/** Опорные точки ореола: расстояние в радиусах диска → непрозрачность (как в v8). */
export const HALO_STOPS: readonly (readonly [number, number])[] = [
  [0.9, 0.55],
  [1.6, 0.26],
  [3, 0.09],
  [5, 0.025],
  [HALO_RADII, 0],
];

/**
 * Непрозрачность диска с ореолом на расстоянии d px от центра (диск радиуса r,
 * край сглажен на ±aa px) — тот же расчёт, что во фрагментном шейдере sun-layer.ts.
 */
export function haloAlpha(d: number, r: number, aa = 0.75): number {
  const disc = 1 - smoothstep(r - aa, r + aa, d);
  const k = d / r;
  let halo = 0;
  const first = HALO_STOPS[0] as readonly [number, number];
  if (k <= first[0]) halo = first[1];
  else {
    for (let i = 1; i < HALO_STOPS.length; i++) {
      const [k1, a1] = HALO_STOPS[i] as readonly [number, number];
      const [k0, a0] = HALO_STOPS[i - 1] as readonly [number, number];
      if (k <= k1) {
        halo = a0 + ((a1 - a0) * (k - k0)) / (k1 - k0);
        break;
      }
    }
  }
  return disc + halo * (1 - disc);
}
