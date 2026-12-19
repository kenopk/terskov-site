/**
 * Фолбэк без WebGL: статичный CSS-градиент того же пресета, посчитанный той
 * же моделью неба (sky-model.ts), что и шейдер. Без three: страница может
 * импортировать этот файл напрямую (вес — несколько КБ).
 *
 * CSS-переменные на элементе (обычно <html>):
 *   --env-bg       linear-gradient(...) — фон всего окна (position: fixed слой)
 *   --env-top, --env-horizon, --env-bottom — опорные цвета (hex)
 *   --env-ink      цвет текста прямо на фоне (тёмный или светлый — по контрасту)
 *   --env-plate    полупрозрачная плашка под текст (rgba), в тон фону
 * и атрибут data-scene-env="<пресет>".
 */
import {
  atmosphereAt,
  linearToHex,
  readEnvironmentConfig,
  sectionAtmospheres,
  sunDirection,
  type Atmosphere,
  type PresetDef,
  type RGB,
} from './presets.ts';
import { cameraRay, decodeSrgb, encodeSrgb, shadeDirection, skyUniforms } from './sky-model.ts';
import { marchTerrain, terrainLit, terrainNormal, MOON_DIR } from './terrain-model.ts';

const toHex = (c: RGB) => linearToHex([decodeSrgb(c[0]), decodeSrgb(c[1]), decodeSrgb(c[2])]);

/** Цвет кадра фона (sRGB 0…1) в точке экрана без наложений и анимации. */
export function frameColor(
  def: PresetDef,
  a: Atmosphere,
  xNdc: number,
  yFrac: number,
  aspect = 16 / 9,
): RGB {
  if (def.features.flow) return flowColor(a, yFrac);
  if (def.features.echelon) return echelonColor(a, yFrac);
  const U = skyUniforms(def, a);
  const dir = cameraRay(xNdc, 1 - 2 * yFrac, def.fovDeg, aspect, a.pitch, a.yaw);
  const sky = shadeDirection(dir, U, { time: 0, travel: 0, pixelAngle: 0.002, plain: true });
  if (!def.features.terrain || dir[1] >= 0.02) return sky;
  const cam: RGB = [0, def.cameraHeight, 0];
  const t = marchTerrain(cam, dir, 0);
  if (t < 0) return sky;
  const px = dir[0] * t;
  const pz = dir[2] * t;
  const lit = terrainLit(
    terrainNormal(px, pz),
    sunDirection(a.sunElevation, a.sunAzimuth),
    U.sunG,
    MOON_DIR,
    a.moon,
    a.horizon,
    a.night,
    a.exposure,
  );
  const f = 1 - Math.exp(-t * a.fogDensity);
  return [lit[0] + (sky[0] - lit[0]) * f, lit[1] + (sky[1] - lit[1]) * f, lit[2] + (sky[2] - lit[2]) * f];
}

/** Пресет flow без линий и звёзд: небо и край Земли по центральной вертикали (как FLOW_FRAG). */
export function flowColor(a: Atmosphere, yFrac: number, H = 900): RGB {
  const e = (c: RGB): RGB => [encodeSrgb(c[0]), encodeSrgb(c[1]), encodeSrgb(c[2])];
  const ink = e(a.zenith);
  const dusk = e(a.horizon);
  const earth = e(a.ground);
  const glow = e(a.limbColor);
  const h = (a.horizonY > 0 ? a.horizonY : 0.88) * H - yFrac * H;
  let col: RGB;
  if (h > 0) {
    const t = Math.pow(Math.min(1, h / (H * 0.62)), 0.5);
    col = [0, 1, 2].map((i) => (dusk[i] as number) + ((ink[i] as number) - (dusk[i] as number)) * t) as RGB;
    const warm = a.dawn * Math.exp(-h / (H * 0.18));
    col = [col[0] + 0.32 * warm, col[1] + 0.2 * warm, col[2] + 0.22 * warm];
  } else {
    const k = Math.min(1, -h / 260);
    col = [0, 1, 2].map((i) => (earth[i] as number) * (2 - k)) as RGB;
  }
  const g = Math.exp(-Math.abs(h) / 1.8) * 0.85 + (h > 0 ? Math.exp(-h / 46) * 0.32 : Math.exp(h / 12) * 0.22);
  return [0, 1, 2].map((i) =>
    Math.min(1, ((col[i] as number) + (glow[i] as number) * g) * (a.tint[i] as number)),
  ) as RGB;
}

/**
 * Пресет echelon без облаков и лидара: небо и среднее облачное море по
 * центральной вертикали (палитра board/sky.js дизайнера А).
 */
export function echelonColor(a: Atmosphere, yFrac: number): RGB {
  const alt = Math.min(1, Math.max(0, a.alt));
  const L = (x: RGB, y: RGB): RGB => [0, 1, 2].map((i) => (x[i] as number) + ((y[i] as number) - (x[i] as number)) * alt) as RGB;
  const zen = L([0.1725, 0.3647, 0.7216], [0.0941, 0.2353, 0.549]);
  const mid = L([0.4784, 0.6431, 0.8706], [0.3098, 0.498, 0.7961]);
  const haze = L([0.9176, 0.9451, 0.9725], [0.8275, 0.8824, 0.949]);
  const sea: RGB = [0.86, 0.9, 0.95];
  const tv = 0.3443;
  const pitch = ((3.2 + 7.8 * alt) * Math.PI) / 180;
  const dy = (1 - 2 * yFrac) * tv;
  const y = (dy * Math.cos(pitch) + Math.sin(pitch)) / Math.hypot(1, dy);
  const mixc = (x: RGB, z: RGB, t: number): RGB => [0, 1, 2].map((i) => (x[i] as number) + ((z[i] as number) - (x[i] as number)) * t) as RGB;
  let col: RGB;
  if (y >= 0) {
    const e = Math.min(1, y);
    col = mixc(mixc(haze, mid, 1 - Math.exp(-e * 14)), zen, 1 - Math.exp(-e * 4.2));
  } else {
    const dist = (1 + 2.2 * alt) / Math.max(-y, 1e-3);
    col = mixc(sea, haze, 1 - Math.exp(-dist * (0.07 - 0.03 * alt)));
  }
  col = mixc(col, haze, Math.exp(-Math.abs(y) * 60) * 0.85);
  return [0, 1, 2].map((i) => Math.min(1, (col[i] as number) * a.exposure * (a.tint[i] as number))) as RGB;
}

export interface FallbackStop {
  /** Позиция по высоте окна, % (0 — верх). */
  at: number;
  hex: string;
}

/** Опорные цвета по центральной вертикали кадра (усреднение трёх столбцов). */
export function fallbackStops(def: PresetDef, a: Atmosphere, count = 9): FallbackStop[] {
  const out: FallbackStop[] = [];
  for (let i = 0; i < count; i++) {
    const y = i / (count - 1);
    const cols = [-0.6, 0, 0.6].map((x) => frameColor(def, a, x, y));
    const avg: RGB = [0, 1, 2].map(
      (k) => cols.reduce((s, c) => s + (c[k] as number), 0) / cols.length,
    ) as RGB;
    out.push({ at: Math.round(y * 1000) / 10, hex: toHex(avg) });
  }
  return out;
}

/** Относительная яркость WCAG для hex. */
export function relLuminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => decodeSrgb(v / 255));
  return 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);
}
export function contrast(a: string, b: string): number {
  const la = relLuminance(a);
  const lb = relLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

export const INK_DARK = '#15203A';
export const INK_LIGHT = '#F4F6F8';

export interface FallbackCss {
  preset: string;
  stops: FallbackStop[];
  vars: Record<string, string>;
  /** Минимальный контраст выбранного --env-ink к фону в полосе текста (15–85 % высоты). */
  inkContrast: number;
}

/** CSS-фолбэк пресета для секции (по умолчанию первая секция — герой). */
export function fallbackCss(def: PresetDef, a: Atmosphere): FallbackCss {
  const stops = fallbackStops(def, a);
  const bg = `linear-gradient(180deg, ${stops.map((s) => `${s.hex} ${s.at}%`).join(', ')})`;
  const band = stops.filter((s) => s.at >= 15 && s.at <= 85);
  const minC = (ink: string) => Math.min(...band.map((s) => contrast(ink, s.hex)));
  const dark = minC(INK_DARK);
  const light = minC(INK_LIGHT);
  const ink = dark >= light ? INK_DARK : INK_LIGHT;
  const mid = stops[Math.floor(stops.length / 2)]?.hex ?? '#808080';
  const n = parseInt(mid.slice(1), 16);
  const plate =
    ink === INK_DARK
      ? `rgba(${Math.min(255, ((n >> 16) & 255) + 40)}, ${Math.min(255, ((n >> 8) & 255) + 40)}, ${Math.min(255, (n & 255) + 40)}, 0.62)`
      : `rgba(${((n >> 16) & 255) >> 1}, ${((n >> 8) & 255) >> 1}, ${(n & 255) >> 1}, 0.55)`;
  return {
    preset: def.id,
    stops,
    vars: {
      '--env-bg': bg,
      '--env-top': stops[0]?.hex ?? mid,
      '--env-horizon': mid,
      '--env-bottom': stops.at(-1)?.hex ?? mid,
      '--env-ink': ink,
      '--env-plate': plate,
    },
    inkContrast: Math.round(Math.max(dark, light) * 100) / 100,
  };
}

/**
 * Поставить фолбэк на элемент: CSS-переменные и data-scene-env. Сцена
 * вызывает это сама при старте окружения; страница — когда WebGL не стартует.
 * `rawEnv` — блок environment из drone.config.json (или undefined).
 */
export function applyEnvFallback(
  el: HTMLElement,
  rawEnv: unknown,
  sectionId = 'hero',
  forcePreset?: string,
): FallbackCss | null {
  const cfg = readEnvironmentConfig(rawEnv, forcePreset);
  if (!cfg.def) {
    delete el.dataset.sceneEnv;
    return null;
  }
  const atmo = atmosphereAt(sectionAtmospheres(cfg.def, [sectionId]), 0);
  const css = fallbackCss(cfg.def, atmo);
  for (const [k, v] of Object.entries(css.vars)) el.style.setProperty(k, v);
  el.dataset.sceneEnv = cfg.def.id;
  return css;
}
