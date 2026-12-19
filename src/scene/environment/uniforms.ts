/** Uniform-ы шейдеров фона: создание и запись из модели неба (без DOM). */
import { Matrix3, Vector2, Vector3, Vector4, type IUniform } from 'three';
import type { PresetDef } from './presets.ts';
import type { SkyUniforms } from './sky-model.ts';

export type U = Record<string, IUniform>;

/** Uniform-ы неба: создать (значения подставит writeSky). */
export function makeSkyUniforms(): U {
  const v = () => ({ value: new Vector3() });
  const f = () => ({ value: 0 });
  return {
    uSunDir: v(),
    uSunV: v(),
    // Диск солнца в куполе (только с #define SUN_DISC_UNIFORM): 1 — рисует купол, 0 — холст дрона (v10).
    uSunDisc: { value: 1 },
    uSunG: v(),
    uColR: v(),
    uColM: f(),
    uExt: v(),
    uColRg: v(),
    uColMg: f(),
    uExtG: v(),
    uMuH: f(),
    uAltKm: f(),
    uPlanetKm: f(),
    uExposure: f(),
    uNight: v(),
    uAlbedo: v(),
    uCloud: { value: new Vector4() },
    uZenith: v(),
    uHorizon: v(),
    uGround: v(),
    uGradMix: f(),
    uStars: f(),
    uLimb: v(),
    uLimbGlow: f(),
    uGridColor: v(),
    uGridOpacity: f(),
    uGridSize: { value: 1 },
    uCamH: { value: 1 },
    uAccent: v(),
    uPulse: f(),
    uRays: f(),
    uRaysColor: v(),
    uTint: { value: new Vector3(1, 1, 1) },
    uTime: f(),
    uTravel: f(),
    uViewToWorld: { value: new Matrix3() },
    uEnvGain: { value: 1 },
    // Маска текста (имя): прямоугольник в px буфера (x0, y0 снизу, x1, y1) и множители звёзд / лучей.
    uTextRect: { value: new Vector4(-1e4, -1e4, -1e4, -1e4) },
    uTextMask: { value: new Vector2(1, 1) },
  };
}

/** Перенести производные модели неба в uniform-ы (раз в кадр, без аллокаций). */
export function writeSky(u: U, s: SkyUniforms): void {
  const set3 = (k: string, c: readonly number[]) =>
    (u[k]?.value as Vector3).set(c[0] as number, c[1] as number, c[2] as number);
  const set1 = (k: string, x: number) => {
    (u[k] as IUniform).value = x;
  };
  set3('uSunDir', s.sunDir);
  set3('uSunV', s.sunV);
  set3('uSunG', s.sunG);
  set3('uColR', s.colR);
  set1('uColM', s.colM);
  set3('uExt', s.ext);
  set3('uColRg', s.colRg);
  set1('uColMg', s.colMg);
  set3('uExtG', s.extG);
  set1('uMuH', s.muH);
  set1('uAltKm', s.altKm);
  set1('uPlanetKm', s.planetKm);
  set1('uExposure', s.exposure);
  set3('uNight', s.night);
  set3('uAlbedo', s.albedo);
  (u.uCloud?.value as Vector4).set(s.cloud[0], s.cloud[1], s.cloud[2], s.cloud[3]);
  set3('uZenith', s.zenith);
  set3('uHorizon', s.horizon);
  set3('uGround', s.ground);
  set1('uGradMix', s.gradMix);
  set1('uStars', s.stars);
  set3('uLimb', s.limb);
  set1('uLimbGlow', s.limbGlow);
  set3('uGridColor', s.gridColor);
  set1('uGridOpacity', s.gridOpacity);
  set1('uGridSize', s.gridSize);
  set1('uCamH', s.camH);
  set3('uAccent', s.accent);
  set1('uPulse', s.pulse);
  set1('uRays', s.rays);
  set3('uRaysColor', s.raysColor);
  set3('uTint', s.tint);
}

/** #define возможностей пресета для шейдеров. */
/** Облака на слабых машинах: октавы шума и второй (теневой) проход (src/scene/perf.ts). */
export interface CloudQuality {
  cloudOctaves: number;
  cloudShade: boolean;
}

export function featureDefines(def: PresetDef, q?: CloudQuality | null): Record<string, string> {
  const d: Record<string, string> = {};
  const f = def.features;
  if (q && f.clouds) {
    d.CLOUD_OCT = String(Math.max(2, Math.min(5, Math.round(q.cloudOctaves))));
    if (!q.cloudShade) d.CLOUD_FLAT = '';
  }
  if (f.physicalSky) d.FEAT_PHYSICAL = '';
  if (f.clouds) d.FEAT_CLOUDS = '';
  if (f.stars) d.FEAT_STARS = '';
  if (f.limb) d.FEAT_LIMB = '';
  if (f.grid && !f.terrain) d.FEAT_GRID = '';
  if (f.rays) d.FEAT_RAYS = '';
  return d;
}

