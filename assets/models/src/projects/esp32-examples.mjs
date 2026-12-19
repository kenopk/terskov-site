/**
 * Временная 3D-витрина «Драйверы и примеры для ESP32»: учебная плата с
 * радиомодулем, кнопкой, датчиком температуры, дисплеем и картой памяти.
 * Иллюстрация, не чертёж: формы, размеры и расстановка условные, картинка
 * на экране — абстрактные полосы и линия графика, без текста.
 *   node assets/models/src/projects/esp32-examples.mjs [--out file.glb]
 */
import { AnimationClip, Group } from 'three';
import {
  Batch, makeBoard, radioModule, usbc, tactButton, header, sot223, sdSocket, sdCard, led, passiveRow, hotspot, part,
  slab, box, quad,
} from './lib/parts.mjs';
import { shelf, col, row } from './lib/route.mjs';
import { exportShowcase, posTrack } from './lib/export.mjs';
import { outPath, isMain } from './lib/cli.mjs';

export const SLUG = 'esp32-examples';

/** Датчик температуры/влажности: корпус с решёткой, стоит на 3 ножках. */
function tempSensor(ctx, at) {
  const g = part('sensor', [at[0], ctx.top, at[1]]);
  const b = new Batch();
  const H = 14;
  b.add('plastic_white', slab(12, H, 5.6, { r: 0.6, bevel: 0.5, seg: 2, curve: 3 }), { pos: [0, 2.2 + H / 2, 0] });
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 5; j++) b.add('plastic_black', box(1.6, 1.2, 0.2), { pos: [-3.3 + i * 2.2, 2.2 + 4 + j * 1.9, 2.75] });
  for (let i = 0; i < 3; i++) {
    b.add('solder_tin', box(0.5, 2.4, 0.3), { pos: [(i - 1) * 2.54, 1.2, 0] });
    ctx.roundPad(at[0] + (i - 1) * 2.54, at[1], 0.85);
  }
  return b.build('sensor', g);
}

/** Модуль дисплея на стойках: плата, стекло, абстрактный интерфейс. */
function displayModule(ctx, at) {
  const g = part('display', [at[0], ctx.top + 7.5, at[1]]);
  const b = new Batch();
  b.add('pcb_mask_graphite', slab(27, 1.2, 27, { r: 1.2, bevel: 0.15, curve: 3 }));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add('pad_enig', quad(2.6, 2.6), { pos: [sx * 11.4, 0.61, sz * 11.4] });
  b.add('ic_epoxy', slab(26, 1.4, 17, { r: 0.4, bevel: 0.1, curve: 2 }), { pos: [0, 1.3, 1.5] });
  b.add('screen_black', quad(23.5, 12), { pos: [0, 2.01, 1.0] });
  for (let i = 0; i < 4; i++) {
    b.add('pad_enig', box(0.64, 7.5, 0.64), { pos: [(i - 1.5) * 2.54, -3.75, -11.4] });
    b.add('plastic_black', box(2.5, 2.5, 2.5), { pos: [(i - 1.5) * 2.54, -6.25, -11.4] });
    ctx.roundPad(at[0] + (i - 1.5) * 2.54, at[1] - 11.4, 0.85);
  }
  b.build('display', g);
  const ui = part('display_ui', [0, 2.03, 1.0]);
  const u = new Batch();
  // Полосы-«показатели» слева и линия графика справа (без текста).
  [0.8, 0.55, 0.7].forEach((v, i) => {
    u.add('screen_glow_dim', quad(8, 1.1), { pos: [-6.5, 0, -3.6 + i * 2.2] });
    u.add('screen_glow', quad(8 * v, 1.1), { pos: [-6.5 - 4 + 4 * v, 0.004, -3.6 + i * 2.2] });
  });
  const pts = Array.from({ length: 12 }, (_, k) => [1 + k * 0.85, 1.8 - 2.6 * Math.abs(Math.sin(k * 0.7 + 0.4)) * (0.6 + 0.4 * Math.cos(k * 0.3))]);
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, z0] = pts[k];
    const [x1, z1] = pts[k + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    u.add('screen_glow_accent', quad(len + 0.3, 0.32), { pos: [(x0 + x1) / 2, 0.006, (z0 + z1) / 2], rot: [0, Math.atan2(-(z1 - z0), x1 - x0), 0] });
  }
  u.add('screen_glow_dim', quad(10.5, 0.12), { pos: [6.2, 0.002, 3.2] });
  u.build('display_ui', ui);
  ui.userData.fx = true;
  ui.userData.explode = [0, 3, 0];
  g.add(ui);
  return g;
}

export function build() {
  const root = new Group();
  root.name = SLUG;
  const W = 86;
  const D = 58;
  const ctx = makeBoard({ w: W, d: D, r: 3, mask: 'pcb_mask_navy', holes: [[-39.5, -25, 1.6], [39.5, -25, 1.6], [-39.5, 25, 1.6], [39.5, 25, 1.6]] });
  const mod = radioModule(ctx, 'chip_module', { at: [-22, -11], w: 18, d: 25.5 });
  mod.userData.explode = [0, 14, 0];
  const usb = usbc(ctx, 'connector_usb', { at: [-W / 2 + 2.9, 14], rot: -90 });
  usb.userData.explode = [-8, 5, 0];
  const btn = tactButton(ctx, 'button', { at: [-14, 15], s: 6 });
  btn.userData.explode = [0, 10, 0];
  hotspot(btn, 'button', [0, 5.2, 0], { ru: 'кнопка', en: 'button' });
  const sensor = tempSensor(ctx, [2, 15]);
  sensor.userData.explode = [0, 12, 4];
  hotspot(sensor, 'sensor', [0, 17, 0], { ru: 'датчик температуры', en: 'temperature sensor' });
  const disp = displayModule(ctx, [18, -10]);
  disp.userData.explode = [0, 14, 0];
  hotspot(disp, 'display', [0, 2.5, 1], { ru: 'дисплей', en: 'display' });
  const sd = sdSocket(ctx, 'connector_sd', { at: [33, 15], rot: 90 });
  sd.userData.explode = [0, 7, 0];
  hotspot(sd, 'sd', [0, 1.6, 0], { ru: 'карта памяти', en: 'memory card' });
  const card = sdCard('sd_card', [33 + 6.5, ctx.top + 0.8, 15], 90);
  card.userData.explode = [14, 9, 0];
  const ldo = sot223(ctx, 'chip_ldo', { at: [-30, 18] });
  ldo.userData.explode = [0, 8, 0];
  const hdr = header(ctx, 'connector_header', { at: [8, 25.5], n: 16 });
  hdr.userData.explode = [0, 8, 6];

  // Разводка от модуля к периферии.
  shelf(ctx, col(6, -3, 1.27, -12.6), col(6, -16.0, 0.0, 6).map((_, i) => [6.2 + i * 0.6, -21.4 + 0]).map(([x, z], i) => [16.0 + (i - 1.5) * 2.54 > 0 ? 18 + (i - 2.5) * 2.54 : x, -21.4]), -9.0, 0.55, { axis: 'z' });
  shelf(ctx, row(6, -27, 1.27, 2.4), row(6, -16.3, 1.0, 11.6), 5.0, 0.55);
  shelf(ctx, row(5, -20, 1.27, 2.4), row(5, 0.0, 2.54, 14.2), 7.6, 0.55);
  ctx.trace([[-12.6, 0], [10, 0], [14, 4], [24, 4], [28, 8], [28, 12.8]], 0.3);
  ctx.trace([[-12.6, 1.2], [9.5, 1.2], [13.5, 5.2], [23.5, 5.2], [27, 8.7], [27, 12.8]], 0.3);
  ctx.trace([[-12.6, -1.2], [10.5, -1.2], [14.5, 2.8], [24.5, 2.8], [29, 7.3], [29, 12.8]], 0.3);
  shelf(ctx, row(10, -6, 1.27, 6.5), row(10, -11.05, 2.54, 24.3), 19.5, 0.5);
  for (const [x, z] of [[-10, -4], [6, -3], [12, 9], [-31, 4], [-35, 12], [25, 22], [-8, 22], [36, -6]]) ctx.via(x, z);

  const pb = new Batch();
  const passives = new Group();
  passives.name = 'passives';
  passiveRow(ctx, pb, { from: [-36, 4], to: [-36, 12], n: 4, size: '0805', rot: 90, kinds: 'c' });
  passiveRow(ctx, pb, { from: [-9, 9], to: [-9, 21], n: 5, size: '0603', rot: 90 });
  passiveRow(ctx, pb, { from: [9, 9], to: [9, 19], n: 4, size: '0603', rot: 90, kinds: 'rc' });
  passiveRow(ctx, pb, { from: [26, -24], to: [36, -24], n: 4, size: '0603', kinds: 'r' });
  led(ctx, pb, { at: [-36, -16], rot: 90, color: 'led_cyan' });
  led(ctx, pb, { at: [-36, -12], rot: 90, color: 'led_accent' });
  pb.build('passives', passives);
  passives.userData.explode = [0, 5, 0];
  ctx.silkRect(18, -10, 29, 29).silkRect(-14, 15, 8.5, 8.5).silkRect(2, 15, 13, 6.5).silkTicks(-36, -22, 6, { step: 1.1, seed: 31 });
  ctx.silkTicks(30, -18, 5, { step: 1.1, seed: 12 });

  const board = ctx.finish();
  board.add(mod, usb, btn, sensor, disp, sd, card, ldo, hdr, passives);
  root.add(board);
  return root;
}

export const clips = (root) => {
  const card = root.getObjectByName('sd_card');
  // «Карта»: выезжает из гнезда и вставляется обратно.
  return [new AnimationClip('sd_insert', 2.4, [posTrack(card, [0, 0.9, 1.4, 2.4], [[0, 0, 0], [0.12, 0, 0], [0.12, 0, 0], [0, 0, 0]])])];
};

if (isMain(import.meta.url)) await exportShowcase(build(), { out: outPath(import.meta.url, SLUG), clips });
