/* global console, process, URL */
/**
 * Превью фона без браузера: CPU-рендер эталонной модели (sky-model.ts,
 * terrain-model.ts) в PNG. Это НЕ кадр WebGL: шум и сглаживание в шейдере
 * чуть другие, частицы и движение не показаны. Нужен, чтобы команда видела
 * цвет, свет, композицию пресетов по секциям.
 *   node --experimental-strip-types src/scene/test/env-preview.mjs [ширина]
 * Результат: docs/scene/env-preview/<пресет>-<секция>.png и sheet-<пресет>.png
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { Buffer } from 'node:buffer';
import { PRESETS, sectionAtmospheres, sunDirection } from '../environment/presets.ts';
import { flowColor, echelonColor } from '../environment/fallback.ts';
import {
  cameraRay,
  shadeDirection,
  skyUniforms,
  smoothstep,
  encodeSrgb,
  gridLine,
} from '../environment/sky-model.ts';
import {
  marchTerrain,
  terrainLit,
  terrainNormal,
  MOON_DIR,
} from '../environment/terrain-model.ts';

const W = Number(process.argv[2] ?? 480);
const H = Math.round((W * 9) / 16);
const SECTIONS = ['hero', 'ru70', 'projects', 'skills', 'experience', 'contacts'];
const out = new URL('../../../docs/scene/env-preview/', import.meta.url);
mkdirSync(out, { recursive: true });

/* ---------- PNG (RGB, 8 бит) ---------- */
const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(buf) {
  let c = -1;
  for (const b of buf) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(w, h, rgb) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const fract = (x) => x - Math.floor(x);
const screenB = (a, b) => a.map((v, i) => 1 - (1 - v) * (1 - Math.min(1, Math.max(0, b[i]))));
const enc = (c) => c.map(encodeSrgb);

function render(def, a, time = 8) {
  const U = skyUniforms(def, a);
  const buf = Buffer.alloc(W * H * 3);
  const pixelAngle = ((def.fovDeg * Math.PI) / 180) / H;
  const travel = a.travelSpeed * time;
  const sunDir = sunDirection(a.sunElevation, a.sunAzimuth);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = ((x + 0.5) / W) * 2 - 1;
      const ny = 1 - ((y + 0.5) / H) * 2;
      const dir = cameraRay(nx, ny, def.fovDeg, W / H, a.pitch, a.yaw);
      // flow: только небо и край Земли (линии тока — в превью дизайнера Б, direction-b/preview).
      let col = def.features.flow
        ? flowColor(a, (y + 0.5) / H, H)
        : def.features.echelon
          ? echelonColor(a, (y + 0.5) / H)
          : shadeDirection(dir, U, { time, travel, pixelAngle });
      if (def.features.terrain && dir[1] < 0.05) {
        const cam = [0, def.cameraHeight, 0];
        const t = marchTerrain(cam, dir, travel);
        if (t > 0) {
          const px = dir[0] * t;
          const py = def.cameraHeight + dir[1] * t;
          const pz = dir[2] * t;
          const n = terrainNormal(px, pz - travel);
          let c = terrainLit(n, sunDir, U.sunG, MOON_DIR, a.moon, a.horizon, a.night, a.exposure);
          const sky = shadeDirection(dir, U, { time, travel, pixelAngle, plain: true });
          const f = 1 - Math.exp(-t * a.fogDensity);
          c = c.map((v, i) => v + (sky[i] - v) * f);
          // Изолинии: ширина пикселя по склону вместо fwidth.
          const ndot = Math.max(Math.abs(dir[0] * n[0] + dir[1] * n[1] + dir[2] * n[2]), 0.15);
          const foot = (t * pixelAngle) / ndot;
          const slope = Math.sqrt(Math.max(0, 1 - n[1] * n[1])) / Math.max(n[1], 0.05);
          const cc = (py + 0.6) / a.lineSpacing;
          const fw = (slope * foot) / a.lineSpacing + 1e-4;
          const d = Math.abs(fract(cc - 0.5) - 0.5);
          const line = 1 - smoothstep(0, fw * 1.2 + 0.02, d);
          const d4 = Math.abs(fract(cc / 4 - 0.5) - 0.5);
          const line4 = 1 - smoothstep(0, (fw / 4) * 1.5 + 0.006, d4);
          const fade = Math.exp(-t / 45) * (1 - 0.7 * f) * (1 - smoothstep(0.6, 1.4, fw));
          const wave = fract(t / 30 - time * 0.12);
          const pulse = a.pulse * Math.exp(-Math.abs(wave - 0.5) * 24);
          const glow = a.lineOpacity * (0.45 * line + line4) * fade * (1 + 1.5 * pulse);
          const lc = enc(a.lineColor).map((v, i) => v + (enc(a.accent)[i] - v) * Math.min(1, pulse * 1.3));
          c = screenB(c, lc.map((v) => v * glow));
          const gx = px / a.gridSize;
          const gz = (pz - travel) / a.gridSize;
          const gfw = foot / a.gridSize;
          const gl = (v) => gridLine(v, gfw, 1);
          const g = Math.max(gl(gx), gl(gz)) * a.gridOpacity * Math.exp(-t / 30);
          c = screenB(c, enc(a.gridColor).map((v) => v * g));
          col = c;
        }
      }
      const o = (y * W + x) * 3;
      buf[o] = Math.round(Math.min(1, Math.max(0, col[0])) * 255);
      buf[o + 1] = Math.round(Math.min(1, Math.max(0, col[1])) * 255);
      buf[o + 2] = Math.round(Math.min(1, Math.max(0, col[2])) * 255);
    }
  }
  return buf;
}

const only = process.argv[3];
for (const def of Object.values(PRESETS)) {
  if (only && def.id !== only) continue;
  const list = sectionAtmospheres(def, SECTIONS);
  // Лист: 2 колонки × 3 ряда секций.
  const sheet = Buffer.alloc(W * 2 * H * 3 * 3);
  const t0 = Date.now();
  list.forEach((a, i) => {
    const img = render(def, a);
    writeFileSync(new URL(`${def.id}-${SECTIONS[i]}.png`, out), png(W, H, img));
    const cx = (i % 2) * W;
    const cy = Math.floor(i / 2) * H;
    for (let y = 0; y < H; y++) img.copy(sheet, ((cy + y) * W * 2 + cx) * 3, y * W * 3, (y + 1) * W * 3);
  });
  writeFileSync(new URL(`sheet-${def.id}.png`, out), png(W * 2, H * 3, sheet));
  console.log(`${def.id}: ${SECTIONS.length} кадров ${W}×${H}, ${((Date.now() - t0) / 1000).toFixed(1)} с`);
}
