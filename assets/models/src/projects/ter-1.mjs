/* global process */
/**
 * Временная 3D-витрина проекта ter-1: отладочная плата на российском МК.
 * Иллюстрация, не чертёж: размеры, число выводов и расстановка условные.
 *   node assets/models/src/projects/ter-1.mjs [--out file.glb]
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationClip, Group } from 'three';
import {
  Batch, makeBoard, qfp, header, usbc, crystal, sot223, tactButton, led, passive, passiveRow, hotspot, inductor,
} from './lib/parts.mjs';
import { shelf, col } from './lib/route.mjs';
import { exportShowcase, posTrack, rotTrack } from './lib/export.mjs';

export const SLUG = 'ter-1';
const here = dirname(fileURLToPath(import.meta.url));
const ai = process.argv.indexOf('--out');
const OUT = ai > 0 ? resolve(process.argv[ai + 1]) : resolve(here, '../../projects', `${SLUG}.glb`);

export function build() {
  const root = new Group();
  root.name = SLUG;
  const W = 78;
  const D = 36;
  const ctx = makeBoard({ w: W, d: D, r: 3, mask: 'pcb_mask_wine', holes: [[-35.5, -14, 1.6], [35.5, -14, 1.6], [-35.5, 14, 1.6], [35.5, 14, 1.6]] });
  const top = ctx.top;

  // МК в центре, лёгкий поворот 0°.
  const mcu = qfp(ctx, 'chip_mcu', { at: [-2, 0], size: 10, n: 16, pitch: 0.5, h: 1.4, seed: 7 });
  mcu.userData.explode = [0, 14, 0];
  hotspot(mcu, 'mcu', [0, 2.2, 0], { ru: 'микроконтроллер', en: 'microcontroller' });

  // Штыревые ряды вдоль длинных кромок.
  const hTop = header(ctx, 'connector_header_top', { at: [-2, -15.2], n: 20 });
  const hBot = header(ctx, 'connector_header_bottom', { at: [-2, 15.2], n: 20 });
  hTop.userData.explode = [0, 9, -6];
  hBot.userData.explode = [0, 9, 6];
  hotspot(hTop, 'pins', [0, 9, 0], { ru: 'выводы', en: 'pin headers' });

  // Разводка: МК → штыри (верх и низ) полками с фасками 45°.
  const pitchH = 2.54;
  const hx0 = -2 - 9.5 * pitchH;
  const pick = [2, 3, 4, 5, 6, 7, 8, 11, 12, 13, 14, 15, 16, 17];
  const topPins = pick.map((k) => [hx0 + k * pitchH, -14.1]);
  const botPins = pick.map((k) => [hx0 + k * pitchH, 14.1]);
  const mcuPins = (z) => pick.map((_, i) => [-2 - 3.25 + i * 0.5, z]);
  shelf(ctx, mcuPins(-6.75), topPins, -8.2, 0.62);
  shelf(ctx, mcuPins(6.75), botPins, 8.2, 0.62);
  // Боковые выводы МК → кварц, SWD и стабилизатор.
  shelf(ctx, col(5, -1.0, 0.5, 4.75), col(5, -7.0, 0.62, 20.4), 6.4, 0.55, { axis: 'x' });
  shelf(ctx, col(5, -1.0, 0.5, -8.75), col(5, -3.2, 0.9, -21.5), -10.2, 0.55, { axis: 'x' });
  ctx.trace([[-30, -2], [-24, -2], [-20, 2], [-12, 2], [-8.6, 0.5]], 0.5);
  ctx.trace([[-30, 2.5], [-26, 2.5], [-22, 6.5], [-14, 6.5]], 0.5);
  for (const [x, z] of [[-14, 6.5], [-24, -2], [10, -8], [12, 9], [20, 2], [-20, -8], [24, -10], [-28, 9]]) ctx.via(x, z);

  // Питание и периферия.
  const usb = usbc(ctx, 'connector_usb', { at: [-W / 2 + 2.9, 0], rot: -90 });
  usb.userData.explode = [-6, 6, 0];
  hotspot(usb, 'usb', [0, 3.3, 3.5], { ru: 'USB-C', en: 'USB-C' });
  const ldo = sot223(ctx, 'chip_ldo', { at: [-26, -7], rot: 0 });
  ldo.userData.explode = [0, 8, 0];
  const ind = inductor(ctx, 'chip_inductor', { at: [-25, 8.5], s: 4.2, h: 2.2 });
  ind.userData.explode = [0, 7, 0];
  const xt = crystal(ctx, 'chip_crystal', { at: [8, -5.5], rot: 90 });
  xt.userData.explode = [0, 10, 0];
  const xt2 = crystal(ctx, 'chip_crystal_rtc', { at: [8, 5.5], w: 2.0, d: 1.6 });
  xt2.userData.explode = [0, 10, 0];
  const swd = header(ctx, 'connector_swd', { at: [22, -4], rot: 90, n: 5, rows: 2, pitch: 1.27, pinH: 3.2, base: 1.6 });
  swd.userData.explode = [6, 8, 0];
  hotspot(swd, 'swd', [0, 4, 0], { ru: 'разъём отладки', en: 'debug connector' });
  const btnR = tactButton(ctx, 'button_reset', { at: [31, 6.5], s: 4.5 });
  const btnU = tactButton(ctx, 'button_user', { at: [31, -4.5], s: 4.5, cap: 'plastic_white' });
  btnR.userData.explode = [4, 9, 0];
  btnU.userData.explode = [4, 9, 0];

  const pb = new Batch();
  const passives = new Group();
  passives.name = 'passives';
  passiveRow(ctx, pb, { from: [-8.6, -4], to: [-8.6, 4], n: 6, size: '0402', rot: 90 });
  passiveRow(ctx, pb, { from: [4.6, -3.5], to: [4.6, 3.5], n: 5, size: '0402', rot: 90 });
  passiveRow(ctx, pb, { from: [-5, -8.4], to: [1, -8.4], n: 4, size: '0402' });
  passiveRow(ctx, pb, { from: [-5, 8.4], to: [1, 8.4], n: 4, size: '0402' });
  passiveRow(ctx, pb, { from: [-30, -1.5], to: [-30, 3.5], n: 3, size: '0805', rot: 90, kinds: 'c' });
  passiveRow(ctx, pb, { from: [-20, -6], to: [-20, -2], n: 3, size: '0603', rot: 90 });
  passiveRow(ctx, pb, { from: [13, -2], to: [13, 2], n: 3, size: '0603', rot: 90, kinds: 'rcr' });
  passiveRow(ctx, pb, { from: [26.5, -9.5], to: [26.5, 9.5], n: 5, size: '0603', rot: 90, kinds: 'r' });
  led(ctx, pb, { at: [35, -6.5], rot: 90, color: 'led_cyan' });
  led(ctx, pb, { at: [35, -1], rot: 90, color: 'led_accent' });
  led(ctx, pb, { at: [35, 2], rot: 90, color: 'led_accent' });
  passive(ctx, pb, { at: [15, 9], size: '1206', kind: 'c' });
  pb.build('passives', passives);
  passives.userData.explode = [0, 5, 0];

  // Шелкография: рамки, штрихи, уголки (без надписей).
  ctx.silkRect(-2, 0, 15.5, 15.5).silkDot(-9.8, 7.8).silkCorners(-2, 0, 13, 13);
  ctx.silkTicks(-30, 12.6, 6, { step: 1.1, seed: 5 });
  ctx.silkTicks(17, -12, 5, { step: 1.1, seed: 11 });
  ctx.silkRect(31, 1, 7.5, 19);
  ctx.silkTicks(-13, -12.2, 3, { seed: 3 });

  const board = ctx.finish();
  board.add(mcu, hTop, hBot, usb, ldo, ind, xt, xt2, swd, btnR, btnU, passives);
  root.add(board);
  void top;
  return root;
}

export const clips = (root) => {
  const mcu = root.getObjectByName('chip_mcu');
  const T = [0, 0.8, 2.2, 3];
  // «Фокус на МК»: чип поднимается, разворачивается и возвращается.
  return [
    new AnimationClip('chip_focus', 3, [
      posTrack(mcu, T, [[0, 0, 0], [0, 0.1, 0], [0, 0.1, 0], [0, 0, 0]]),
      rotTrack(mcu, T, [[0, 0, 0], [0, 45, 0], [0, 135, 0], [0, 180, 0]]),
    ]),
  ];
};

if (import.meta.url === `file://${process.argv[1]}`) {
  await exportShowcase(build(), { out: OUT, clips });
}
