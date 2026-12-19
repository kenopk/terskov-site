/**
 * Модель неба — эталон на TypeScript, тот же расчёт, что в шейдере (glsl.ts).
 * Без three и DOM. Нужна для:
 *  - производных uniform-ов шейдера (считаются на CPU раз в кадр);
 *  - цветов CSS-фолбэка без WebGL (fallback.ts);
 *  - света дрона из пресета (lighting.ts);
 *  - превью-рендера в node (src/scene/test/env-preview.mjs) и проверки цветов.
 *
 * Модель: однократное рассеяние Рэлея и Ми в экспоненциальной атмосфере с
 * аналитическим решением вдоль луча (источник постоянен, оптическая толща
 * через воздушную массу Кастена — Янга), солнечный свет ослаблен по своей
 * воздушной массе — отсюда закатные цвета. Планета — сфера радиуса planetKm,
 * наблюдатель на высоте altitudeKm: горизонт опускается и изгибается.
 * Результат в HDR → экспозиция → ACES (аппроксимация Наркович) → sRGB.
 */
import { sunDirection, type Atmosphere, type PresetDef, type RGB } from './presets.ts';

/* ---------- константы рассеяния ---------- */
/** Коэффициенты Рэлея на уровне моря, 1/км (680, 550, 440 нм). */
export const BETA_R: RGB = [5.8e-3, 13.5e-3, 33.1e-3];
export const BETA_M = 21e-3;
export const H_R = 8; // км
export const H_M = 1.2; // км
export const MIE_G = 0.76;
/** Угловой радиус солнечного диска с запасом на низкое разрешение фона, рад. */
export const SUN_DISC_COS: [number, number] = [Math.cos(0.012), Math.cos(0.007)];

/* ---------- вектор ---------- */
const v3 = (x: number, y: number, z: number): RGB => [x, y, z];
const add = (a: RGB, b: RGB): RGB => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const scale = (a: RGB, k: number): RGB => [a[0] * k, a[1] * k, a[2] * k];
const mix3 = (a: RGB, b: RGB, t: number): RGB => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
];
const expNeg = (a: RGB): RGB => [Math.exp(-a[0]), Math.exp(-a[1]), Math.exp(-a[2])];
const dot = (a: RGB, b: RGB) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a: RGB): RGB => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const fract = (x: number) => x - Math.floor(x);
export const luminance = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/* ---------- шум (как в glsl.ts: hash без синуса — устойчив во float32) ---------- */
export function hash12(x: number, y: number): number {
  let p0 = fract(x * 0.1031);
  let p1 = fract(y * 0.1031);
  let p2 = fract(x * 0.1031);
  const d = p0 * (p1 + 33.33) + p1 * (p2 + 33.33) + p2 * (p0 + 33.33);
  p0 += d;
  p1 += d;
  p2 += d;
  return fract((p0 + p1) * p2);
}
export function vnoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10);
  const uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = hash12(ix, iy);
  const b = hash12(ix + 1, iy);
  const c = hash12(ix, iy + 1);
  const d = hash12(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
/** fbm: октавы с поворотом mat2(.8,.6,-.6,.8) и шагом 2,03 (как в шейдере). */
export function fbm(x: number, y: number, octaves: number): number {
  let s = 0;
  let a = 0.5;
  let px = x;
  let py = y;
  for (let i = 0; i < octaves; i++) {
    s += a * vnoise(px, py);
    const nx = (0.8 * px - 0.6 * py) * 2.03 + 1.7;
    const ny = (0.6 * px + 0.8 * py) * 2.03 + 9.2;
    px = nx;
    py = ny;
    a *= 0.5;
  }
  return s;
}

/* ---------- тональная кривая ---------- */
export function aces(x: number): number {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0, 1);
}
export function encodeSrgb(x: number): number {
  const v = clamp(x, 0, 1);
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}
export function decodeSrgb(x: number): number {
  return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
}
const toDisplay = (hdr: RGB, exposure: number): RGB => [
  encodeSrgb(aces(hdr[0] * exposure)),
  encodeSrgb(aces(hdr[1] * exposure)),
  encodeSrgb(aces(hdr[2] * exposure)),
];
const encode3 = (c: RGB): RGB => [encodeSrgb(c[0]), encodeSrgb(c[1]), encodeSrgb(c[2])];

/** Воздушная масса Кастена — Янга по косинусу эффективного зенитного угла x ∈ [0; 1]. */
export function airmass(x: number): number {
  const xx = clamp(x, 0, 1);
  const deg = (Math.acos(xx) * 180) / Math.PI;
  return 1 / (xx + 0.50572 * Math.pow(96.07995 - deg, -1.6364));
}

/**
 * Производные величины для шейдера: всё, что не зависит от направления
 * пикселя, считается здесь (раз в кадр), шейдер только читает.
 */
export interface SkyUniforms {
  sunDir: RGB;
  /** Солнечный свет на высоте наблюдателя (с ослаблением и сумеречным множителем). */
  sunV: RGB;
  /** Солнечный свет у земли. */
  sunG: RGB;
  colR: RGB;
  colM: number;
  ext: RGB;
  colRg: RGB;
  colMg: number;
  extG: RGB;
  /** Косинус зенитного угла горизонта (≤ 0: горизонт опущен). */
  muH: number;
  altKm: number;
  planetKm: number;
  exposure: number;
  night: RGB;
  albedo: RGB;
  cloud: [number, number, number, number]; // покрытие, яркость, высота км, масштаб км
  zenith: RGB;
  horizon: RGB;
  ground: RGB;
  gradMix: number;
  stars: number;
  limb: RGB;
  limbGlow: number;
  gridColor: RGB;
  gridOpacity: number;
  gridSize: number;
  camH: number;
  accent: RGB;
  pulse: number;
  rays: number;
  raysColor: RGB;
  tint: RGB;
  physical: boolean;
}

export function skyUniforms(def: PresetDef, a: Atmosphere): SkyUniforms {
  const R = def.planetKm;
  const h = Math.max(0, a.altitudeKm);
  const muH = -Math.sqrt(Math.max(0, 1 - (R / (R + h)) ** 2));
  const colR = scale(BETA_R, a.rayleigh * H_R * Math.exp(-h / H_R));
  const colM = BETA_M * a.mie * H_M * Math.exp(-h / H_M) + BETA_M * a.haze;
  const ext = add(colR, v3(1.1 * colM, 1.1 * colM, 1.1 * colM));
  const sunDir = sunDirection(a.sunElevation, a.sunAzimuth);
  const xs = (sunDir[1] - muH) / (1 - muH);
  const tw = smoothstep(-0.12, 0.02, xs);
  const sunV = scale(expNeg(scale(ext, airmass(Math.max(xs, 0)))), a.sunIntensity * tw);
  const colRg = scale(BETA_R, a.rayleigh * H_R * (1 - Math.exp(-h / H_R)));
  const colMg = BETA_M * a.mie * H_M * (1 - Math.exp(-h / H_M)) + BETA_M * a.haze;
  const extG = add(colRg, v3(1.1 * colMg, 1.1 * colMg, 1.1 * colMg));
  const m0 = 1.1 * (BETA_M * a.mie * H_M + BETA_M * a.haze);
  const col0 = add(scale(BETA_R, a.rayleigh * H_R), v3(m0, m0, m0));
  const twG = smoothstep(-0.12, 0.02, sunDir[1]);
  const sunG = scale(expNeg(scale(col0, airmass(Math.max(sunDir[1], 0)))), a.sunIntensity * twG);
  return {
    sunDir,
    sunV,
    sunG,
    colR,
    colM,
    ext,
    colRg,
    colMg,
    extG,
    muH,
    altKm: h,
    planetKm: R,
    exposure: a.exposure,
    night: a.night,
    albedo: a.albedo,
    cloud: [a.cloudCover, a.cloudBrightness, Math.min(a.cloudAltitudeKm, h * 0.9), 16],
    zenith: a.zenith,
    horizon: a.horizon,
    ground: a.ground,
    gradMix: def.features.physicalSky ? a.gradientMix : 1,
    stars: def.features.stars ? a.stars : 0,
    limb: a.limbColor,
    limbGlow: def.features.limb ? a.limbGlow : 0,
    gridColor: a.gridColor,
    gridOpacity: def.features.grid && !def.features.terrain ? a.gridOpacity : 0,
    gridSize: a.gridSize,
    camH: def.cameraHeight,
    accent: a.accent,
    pulse: a.pulse,
    rays: def.features.rays ? a.rays : 0,
    raysColor: a.raysColor,
    tint: a.tint,
    physical: def.features.physicalSky,
  };
}

const phaseR = (c: number) => 0.0596831 * (1 + c * c);
function phaseM(c: number): number {
  const g = MIE_G;
  const g2 = g * g;
  return (0.1193662 * (1 - g2) * (1 + c * c)) / ((2 + g2) * Math.pow(1 + g2 - 2 * g * c, 1.5));
}

/** Пересечение луча из точки на высоте h с ближней стороной сферы радиуса R + hs, км; −1 — нет. */
export function sphereHit(dirY: number, R: number, h: number, hs: number): number {
  const b = (R + h) * dirY;
  const c = (h - hs) * (2 * R + h + hs);
  const disc = b * b - c;
  if (b > 0 || disc < 0) return -1;
  return -b - Math.sqrt(disc);
}

export interface ShadeOptions {
  time: number;
  /** Сдвиг по полёту, м (сетка). */
  travel: number;
  /** Угловой размер пикселя, рад (для сглаживания линий в эталоне; в шейдере — fwidth). */
  pixelAngle: number;
  /** Без облаков, звёзд и наложений — только небо (для света и фолбэка). */
  plain?: boolean;
}

/** Физическое небо/земля в HDR (линейно) для направления dir (мир, +Y вверх). */
export function physicalRadiance(dir: RGB, U: SkyUniforms, o: ShadeOptions): RGB {
  const c = dot(dir, U.sunDir);
  const pr = phaseR(c);
  const pm = phaseM(c);
  const R = U.planetKm;
  const h = U.altKm;
  const x = (dir[1] - U.muH) / (1 - U.muH);
  // Небо
  const m = airmass(Math.max(x, 0));
  const tau = scale(U.ext, m);
  const sc = add(scale(U.colR, pr), v3(U.colM * pm, U.colM * pm, U.colM * pm));
  const one = expNeg(tau);
  let sky: RGB = [
    (U.sunV[0] * sc[0] * (1 - one[0])) / U.ext[0],
    (U.sunV[1] * sc[1] * (1 - one[1])) / U.ext[1],
    (U.sunV[2] * sc[2] * (1 - one[2])) / U.ext[2],
  ];
  const disc = smoothstep(SUN_DISC_COS[0], SUN_DISC_COS[1], c);
  sky = add(sky, scale(U.sunV, disc * 40));
  sky = add(sky, scale(U.night, 0.6 + 0.4 * (1 - clamp(x, 0, 1))));
  // Земля
  const t = sphereHit(dir[1], R, h, 0);
  if (t < 0) return sky;
  let albedo = U.albedo;
  let tPath = t;
  if (!o.plain && U.cloud[0] > 0) {
    const tc = sphereHit(dir[1], R, h, U.cloud[2]);
    if (tc > 0) {
      const px = dir[0] * tc;
      const pz = dir[2] * tc;
      const qx = px / U.cloud[3] + o.time * 0.004;
      const qz = pz / U.cloud[3] + o.time * 0.0015;
      const d = fbm(qx, qz, 5);
      const th = 1 - U.cloud[0];
      const alpha = smoothstep(th - 0.08, th + 0.12, d);
      const d2 = fbm(qx + U.sunDir[0] * 0.08, qz + U.sunDir[2] * 0.08, 5);
      const shade = clamp(0.62 + (d - d2) * 5, 0.3, 1.2);
      const cloudAlb = 0.9 * U.cloud[1] * shade;
      albedo = mix3(albedo, v3(cloudAlb, cloudAlb, cloudAlb * 1.02), alpha);
      tPath = t + (tc - t) * alpha;
    }
  }
  const n = norm(v3(dir[0] * t, R + h + dir[1] * t, dir[2] * t));
  const cosS = Math.max(dot(n, U.sunDir), 0);
  const s = Math.min(tPath / Math.max(h, 0.05), 40);
  const tauG = scale(U.extG, s);
  const oneG = expNeg(tauG);
  const scG = add(scale(U.colRg, pr), v3(U.colMg * pm, U.colMg * pm, U.colMg * pm));
  const surf = scale(mul(albedo, U.sunG), cosS / Math.PI);
  let gnd: RGB = add(mul(surf, oneG), [
    (U.sunG[0] * scG[0] * (1 - oneG[0])) / Math.max(U.extG[0], 1e-6),
    (U.sunG[1] * scG[1] * (1 - oneG[1])) / Math.max(U.extG[1], 1e-6),
    (U.sunG[2] * scG[2] * (1 - oneG[2])) / Math.max(U.extG[2], 1e-6),
  ]);
  gnd = add(gnd, scale(U.night, 0.3));
  // Сглаживание линии горизонта (ширина ~0,15°).
  const k = smoothstep(-0.0026, 0.0026, dir[1] - U.muH);
  return mix3(gnd, sky, k);
}

/** Градиентное небо в линейном RGB. */
export function gradientRadiance(dir: RGB, U: SkyUniforms): RGB {
  const x = (dir[1] - U.muH) / (1 - U.muH);
  if (x >= 0) return mix3(U.horizon, U.zenith, Math.pow(clamp(x, 0, 1), 0.55));
  return mix3(U.horizon, U.ground, smoothstep(0, 0.12, -x));
}

/** Цвет пикселя на экране (sRGB 0…1) для направления dir — как фрагментный шейдер неба. */
export function shadeDirection(dir: RGB, U: SkyUniforms, o: ShadeOptions): RGB {
  let col: RGB;
  const grad = encode3(gradientRadiance(dir, U));
  if (U.physical) {
    const phys = toDisplay(physicalRadiance(dir, U, o), U.exposure);
    col = mix3(phys, grad, U.gradMix);
  } else col = grad;
  if (o.plain) return mul(col, U.tint);
  const x = (dir[1] - U.muH) / (1 - U.muH);
  // Кромка горизонта
  if (U.limbGlow > 0) {
    const ax = Math.abs(dir[1] - U.muH);
    const g = U.limbGlow * (Math.exp(-ax / 0.0035) + 0.35 * Math.exp(-ax / 0.03));
    col = screen(col, scale(U.limb, g));
  }
  // Лучи от солнца
  if (U.rays > 0 && x > -0.02) {
    const c = dot(dir, U.sunDir);
    if (c > 0) {
      const b1 = norm(Math.abs(U.sunDir[1]) < 0.99 ? cross(U.sunDir, [0, 1, 0]) : [1, 0, 0]);
      const b2 = cross(U.sunDir, b1);
      const vx = dot(dir, b1);
      const vy = dot(dir, b2);
      const ang = Math.atan2(vy, vx);
      const n = vnoise(Math.cos(ang) * 7 + o.time * 0.03, Math.sin(ang) * 7 - o.time * 0.02);
      const beams = Math.pow(n, 3) * Math.pow(c, 6) * smoothstep(-0.02, 0.04, x);
      col = screen(col, scale(U.raysColor, beams * U.rays));
    }
  }
  // Звёзды
  if (U.stars > 0 && x > 0) {
    const st = starField(dir, o.time) * U.stars * (1 - smoothstep(0.04, 0.3, luminance(col)));
    col = add(col, v3(st, st, st * 1.05));
  }
  // Сетка на плоскости
  if (U.gridOpacity > 0 && dir[1] < -1e-4) {
    const g = gridLines(dir, U, o);
    col = mix3(col, mix3(U.gridColor.map(encodeSrgb) as RGB, encode3(U.accent), g.pulse), g.a);
  }
  col = mul(col, U.tint);
  return [clamp(col[0], 0, 1), clamp(col[1], 0, 1), clamp(col[2], 0, 1)];
}

function cross(a: RGB, b: RGB): RGB {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
/** Смешение «экран» в пространстве дисплея: 1 − (1 − a)(1 − b). */
function screen(a: RGB, b: RGB): RGB {
  return [
    1 - (1 - a[0]) * (1 - clamp(b[0], 0, 1)),
    1 - (1 - a[1]) * (1 - clamp(b[1], 0, 1)),
    1 - (1 - a[2]) * (1 - clamp(b[2], 0, 1)),
  ];
}

/** Звёзды: ячейки по сферическим координатам, ~1 звезда на 60 ячеек, мерцание. */
export function starField(dir: RGB, time: number): number {
  const u = Math.atan2(dir[0], -dir[2]) * 57.3;
  const v = Math.asin(clamp(dir[1], -1, 1)) * 57.3;
  const cx = Math.floor(u * 3);
  const cy = Math.floor(v * 3);
  const h = hash12(cx, cy);
  if (h < 0.983) return 0;
  const jx = hash12(cx + 17.1, cy + 3.7);
  const jy = hash12(cx + 5.3, cy + 41.9);
  const dx = fract(u * 3) - (0.2 + 0.6 * jx);
  const dy = fract(v * 3) - (0.2 + 0.6 * jy);
  const d = Math.hypot(dx, dy);
  const tw = 0.7 + 0.3 * Math.sin(time * (1 + 3 * jx) + h * 40);
  return smoothstep(0.32, 0, d) * (h - 0.983) * 59 * tw;
}

/**
 * Линия сетки постоянной экранной толщины: coord — координата в ячейках,
 * fw — изменение coord на пиксель (fwidth), widthPx — толщина в пикселях.
 * Где ячейка мельче ~3 пикселей, линии гаснут (без муара у горизонта).
 */
export function gridLine(coord: number, fw: number, widthPx: number): number {
  const d = Math.abs(fract(coord - 0.5) - 0.5);
  const half = 0.5 * widthPx * fw;
  return (1 - smoothstep(half, half + fw, d)) * (1 - smoothstep(0.08, 0.25, fw));
}

/** Линии перспективной сетки: альфа покрытия и вес импульса. */
export function gridLines(
  dir: RGB,
  U: SkyUniforms,
  o: ShadeOptions,
): { a: number; pulse: number } {
  const t = U.camH / -dir[1];
  const px = dir[0] * t;
  const pz = dir[2] * t - o.travel;
  // Производные координаты сетки по пикселю (в шейдере — fwidth).
  const fwx = (t * o.pixelAngle) / U.gridSize;
  const fwz = (t * o.pixelAngle) / (U.gridSize * Math.max(-dir[1], 1e-3));
  const minor = Math.max(gridLine(px / U.gridSize, fwx, 1), gridLine(pz / U.gridSize, fwz, 1));
  const major = Math.max(
    gridLine(px / (U.gridSize * 5), fwx / 5, 1.6),
    gridLine(pz / (U.gridSize * 5), fwz / 5, 1.6),
  );
  const fade = Math.exp(-t / (U.gridSize * 35));
  const band = fract(pz / (U.gridSize * 24) + o.time * 0.045);
  const pulse = U.pulse * Math.exp(-Math.abs(band - 0.5) * 30);
  return {
    a: clamp((0.55 * minor + major) * fade * U.gridOpacity * (1 + 2 * pulse), 0, 1),
    pulse: clamp(pulse * 1.5, 0, 1),
  };
}

/* ---------- камера фона и превью ---------- */

/** Луч камеры фона: pitch (+ вверх) и yaw (+ вправо), NDC пикселя. */
export function cameraRay(
  ndcX: number,
  ndcY: number,
  fovDeg: number,
  aspect: number,
  pitchDeg: number,
  yawDeg: number,
): RGB {
  const th = Math.tan((fovDeg * Math.PI) / 360);
  const d: RGB = norm([ndcX * th * aspect, ndcY * th, -1]);
  const p = (pitchDeg * Math.PI) / 180;
  const yv = (yawDeg * Math.PI) / 180;
  // Наклон вокруг X (+ вверх: луч (0,0,−1) получает y = sin p), затем поворот вокруг Y (+ вправо: к +X).
  const y1 = d[1] * Math.cos(p) - d[2] * Math.sin(p);
  const z1 = d[1] * Math.sin(p) + d[2] * Math.cos(p);
  const x1 = d[0];
  return [x1 * Math.cos(yv) - z1 * Math.sin(yv), y1, x1 * Math.sin(yv) + z1 * Math.cos(yv)];
}

/** Повернуть мировое направление в систему камеры фона (обратное к cameraRay). */
export function worldToCamera(d: RGB, pitchDeg: number, yawDeg: number): RGB {
  const p = (pitchDeg * Math.PI) / 180;
  const yv = (yawDeg * Math.PI) / 180;
  const x1 = d[0] * Math.cos(yv) + d[2] * Math.sin(yv);
  const z1 = -d[0] * Math.sin(yv) + d[2] * Math.cos(yv);
  const y = d[1] * Math.cos(p) + z1 * Math.sin(p);
  const z = -d[1] * Math.sin(p) + z1 * Math.cos(p);
  return [x1, y, z];
}

/** Цвет экрана в точке (вертикальная доля 0 — верх, 1 — низ) по центру кадра, без наложений. */
export function columnColor(
  def: PresetDef,
  a: Atmosphere,
  yFrac: number,
  aspect = 16 / 9,
  xNdc = 0,
): RGB {
  const U = skyUniforms(def, a);
  const dir = cameraRay(xNdc, 1 - 2 * yFrac, def.fovDeg, aspect, a.pitch, a.yaw);
  return shadeDirection(dir, U, { time: 0, travel: 0, pixelAngle: 0.002, plain: true });
}
