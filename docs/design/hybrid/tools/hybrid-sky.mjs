/* global console, process, URL */
/**
 * Гибрид (дизайнер Б, 2026-12-19): CPU-кадры пресета stratosphere с атмосферами
 * гибрида «день → ночь → рассвет» и статистика яркости по зонам текста.
 * Использует эталонную модель сцены (src/scene/environment/*) только для чтения.
 *   node --experimental-strip-types docs/design/hybrid/tools/hybrid-sky.mjs [ширина]
 * Выход: /tmp/hybrid-sky-out/<секция>-<w>x<h>.rgb (сырые RGB) + stats.json
 */
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { PRESETS, sectionAtmospheres, hexToLinear } from '../../../../src/scene/environment/presets.ts';
import { cameraRay, shadeDirection, skyUniforms } from '../../../../src/scene/environment/sky-model.ts';

const tokens = JSON.parse(readFileSync(new URL('../../../../design-tokens.json', import.meta.url), 'utf8'));
const hyb = tokens.scene.atmosphere.sections; // источник истины — design-tokens.json → scene.atmosphere
const hx = (s) => hexToLinear(s);
const toAtm = (o) => {
  const r = {};
  for (const [k, v] of Object.entries(o)) r[k] = typeof v === 'string' && v.startsWith('#') ? hx(v) : v;
  return r;
};
const base = PRESETS.stratosphere;
const def = {
  ...base,
  base: { ...base.base, ...toAtm(tokens.scene.atmosphere.base) },
  sections: Object.fromEntries(Object.entries(hyb).map(([k, v]) => [k, toAtm(v)])),
};
const SECTIONS = Object.keys(hyb);
const VIEWS = [
  [1440, 900],
  [1920, 1080],
  [390, 844],
];
const scale = Number(process.argv[2] ?? 0.5);
const out = new URL('file:///tmp/hybrid-sky-out/');
mkdirSync(out, { recursive: true });
const stats = {};
for (const [VW, VH] of VIEWS) {
  const W = Math.round(VW * scale), H = Math.round(VH * scale);
  const portrait = VH > VW ? tokens.scene.atmosphere.portrait ?? {} : {};
  const d2 = {
    ...def,
    sections: Object.fromEntries(
      SECTIONS.map((k) => [k, { ...def.sections[k], ...toAtm(portrait[k] ?? {}) }]),
    ),
  };
  const list = sectionAtmospheres(d2, SECTIONS);
  list.forEach((a, si) => {
    const U = skyUniforms(def, a);
    const pixelAngle = ((def.fovDeg * Math.PI) / 180) / H;
    const buf = Buffer.alloc(W * H * 3);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const nx = ((x + 0.5) / W) * 2 - 1;
        const ny = 1 - ((y + 0.5) / H) * 2;
        const dir = cameraRay(nx, ny, def.fovDeg, W / H, a.pitch, a.yaw);
        const c = shadeDirection(dir, U, { time: 8, travel: a.travelSpeed * 8, pixelAngle });
        const o = (y * W + x) * 3;
        for (let i = 0; i < 3; i++) buf[o + i] = Math.round(Math.min(1, Math.max(0, c[i])) * 255);
      }
    const name = `${SECTIONS[si]}-${VW}x${VH}`;
    writeFileSync(new URL(`${name}.rgb`, out), buf);
    stats[name] = { W, H, pitch: a.pitch };
  });
}
writeFileSync(new URL('stats.json', out), JSON.stringify(stats, null, 1));
console.log('ok', Object.keys(stats).length, 'кадров');
