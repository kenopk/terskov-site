/**
 * Временная 3D-витрина: плата полётного контроллера в корпусе с дымчатой
 * крышкой. Иллюстрация, не чертёж: расстановка, число выводов и размеры
 * условные; ни одна деталь не изображает конкретную микросхему.
 *   node assets/models/src/projects/flight-controller-pixhawk.mjs [--out file.glb]
 */
import { AnimationClip, Group, Shape } from 'three';
import {
  Batch, makeBoard, qfp, qfn, soic, crystal, inductor, sot223, usbc, jst, sdSocket, led, passive, passiveRow,
  hotspot, part, slab, extrudeShape, box, rectFrame,
} from './lib/parts.mjs';
import { shelf, col } from './lib/route.mjs';
import { exportShowcase, rotTrack } from './lib/export.mjs';
import { outPath, isMain } from './lib/cli.mjs';

export const SLUG = 'flight-controller-pixhawk';

export function build() {
  const root = new Group();
  root.name = SLUG;
  const W = 56;
  const D = 46;
  const ctx = makeBoard({
    w: W, d: D, r: 3.5, mask: 'pcb_mask_graphite',
    holes: [[-24.5, -19.5, 1.6], [24.5, -19.5, 1.6], [-24.5, 19.5, 1.6], [24.5, 19.5, 1.6]],
  });

  const mcu = qfp(ctx, 'chip_mcu', { at: [-5, -3], size: 14, n: 25, pitch: 0.5, h: 1.4, seed: 17 });
  mcu.userData.explode = [0, 16, 0];
  hotspot(mcu, 'mcu', [0, 2.2, 0], { ru: 'основной микроконтроллер', en: 'main microcontroller' });
  const io = qfp(ctx, 'chip_io', { at: [15.5, -9.5], size: 7, n: 12, pitch: 0.5, h: 1.4, seed: 29 });
  io.userData.explode = [0, 13, 0];
  const imuA = qfn(ctx, 'sensor_imu_a', { at: [11, 5], size: 3, n: 4, seed: 5 });
  const imuB = qfn(ctx, 'sensor_imu_b', { at: [15.5, 5], size: 3, n: 4, seed: 9 });
  const baro = qfn(ctx, 'sensor_baro', { at: [20, 5], size: 3, n: 3, metalLid: true });
  for (const s of [imuA, imuB, baro]) s.userData.explode = [0, 18, 0];
  hotspot(imuB, 'sensors', [0, 1.5, 0], { ru: 'датчики движения и давления', en: 'motion and pressure sensors' });
  const flash = soic(ctx, 'chip_flash', { at: [-21, 6], rot: 90, seed: 13 });
  flash.userData.explode = [0, 10, 0];
  const xt = crystal(ctx, 'chip_crystal', { at: [7.5, -12.5] });
  xt.userData.explode = [0, 11, 0];
  const l1 = inductor(ctx, 'chip_inductor_a', { at: [-20.5, -11], s: 4.5, h: 2.4 });
  const l2 = inductor(ctx, 'chip_inductor_b', { at: [-14.5, -14], s: 3.6, h: 2 });
  const ldo = sot223(ctx, 'chip_ldo', { at: [-20.5, -3.5] });
  for (const c of [l1, l2, ldo]) c.userData.explode = [0, 9, 0];

  const usb = usbc(ctx, 'connector_usb', { at: [W / 2 - 2.9, 3], rot: 90 });
  usb.userData.explode = [8, 6, 0];
  const sd = sdSocket(ctx, 'connector_sd', { at: [3, -16.6], rot: 180 });
  sd.userData.explode = [0, 7, -8];

  // Разъёмы периферии вдоль передней кромки и слева.
  const front = [[-19.5, 6], [-10.5, 4], [-2, 6], [7, 4], [16, 6]];
  const jsts = front.map(([x, n], i) => {
    const j = jst(ctx, `connector_port_${i}`, { at: [x, 19.6], n });
    j.userData.explode = [0, 7, 8];
    return j;
  });
  hotspot(jsts[2], 'ports', [0, 5, 0], { ru: 'разъёмы периферии', en: 'peripheral ports' });
  const sideJ = [-6, 4].map((z, i) => {
    const j = jst(ctx, `connector_side_${i}`, { at: [-W / 2 + 2.7, z], rot: -90, n: 4 });
    j.userData.explode = [-8, 7, 0];
    return j;
  });

  // Разводка: МК → передние разъёмы; МК → датчики и сопроцессор.
  const targets = [];
  for (const [x, n] of front.slice(0, 4))
    for (let k = 0; k < n; k++) targets.push([x + (k - (n - 1) / 2) * 1.25, 16.6]);
  const src = targets.map((_, i) => [-5 - 5.75 + i * 0.5, 5.15]);
  shelf(ctx, src, targets, 7.2, 0.5, { wd: 0.18, c0: 0.4 });
  shelf(ctx, col(8, -7.5, 0.5, 3.15), col(8, -13.0, 0.5, 11.5), 7.0, 0.5, { axis: 'x', wd: 0.18 });
  shelf(ctx, col(6, 0.5, 0.5, 3.15), [[11, 3.4], [11.5, 3.4], [15.5, 3.4], [16, 3.4], [20, 3.4], [20.5, 3.4]], 4.6, 0.45, { axis: 'z', wd: 0.18 });
  shelf(ctx, col(8, -7, 0.5, -13.15), col(8, -2.0, 0.9, -24.0), -15.6, 0.5, { axis: 'x', wd: 0.18 });
  ctx.trace([[-20.5, -8.4], [-20.5, -6.6]], 0.8);
  ctx.trace([[-18, -11], [-16.4, -11], [-14.5, -12.9]], 0.8);
  ctx.trace([[W / 2 - 7, 1], [21, 1], [19, -1], [12, -1]], 0.35);
  ctx.trace([[W / 2 - 7, 5], [24, 5], [24, 1.6]], 0.35);
  for (const [x, z] of [[-12.6, -12.5], [-9, -13.3], [4.5, 8.8], [9, 9.6], [-14.4, 9], [-16, 2], [22.5, -14], [12, -15.5], [-1, -14.2], [21.5, 10]]) ctx.via(x, z);

  const pb = new Batch();
  const passives = new Group();
  passives.name = 'passives';
  passiveRow(ctx, pb, { from: [-13.6, -9], to: [-13.6, 3], n: 8, size: '0402', rot: 90 });
  passiveRow(ctx, pb, { from: [3.6, -9], to: [3.6, -5], n: 3, size: '0402', rot: 90 });
  passiveRow(ctx, pb, { from: [10, 8.6], to: [21, 8.6], n: 7, size: '0402' });
  passiveRow(ctx, pb, { from: [11, -4], to: [20, -4], n: 5, size: '0402' });
  passiveRow(ctx, pb, { from: [-24, -15], to: [-24, -7], n: 4, size: '0805', rot: 90, kinds: 'c' });
  passiveRow(ctx, pb, { from: [-17, 12], to: [-9, 12], n: 5, size: '0603', kinds: 'rc' });
  led(ctx, pb, { at: [24.5, -6], rot: 90, color: 'led_cyan' });
  led(ctx, pb, { at: [24.5, -9], rot: 90, color: 'led_accent' });
  led(ctx, pb, { at: [24.5, -12], rot: 90, color: 'led_white' });
  passive(ctx, pb, { at: [-1, 12], size: '1206', kind: 'c' });
  pb.build('passives', passives);
  passives.userData.explode = [0, 5, 0];

  ctx.silkRect(-5, -3, 19.5, 19.5).silkDot(-14.2, 5.8).silkRect(15.5, 5, 14, 5.2);
  ctx.silkTicks(-9, 14, 7, { step: 1.1, seed: 21 });
  ctx.silkTicks(13, -14.6, 4, { step: 1.1, seed: 4 });
  // Стрелка «вперёд» — нейтральный знак ориентации.
  const ar = new Shape();
  ar.moveTo(0, 3).lineTo(2.2, 0).lineTo(0.8, 0).lineTo(0.8, -3).lineTo(-0.8, -3).lineTo(-0.8, 0).lineTo(-2.2, 0).lineTo(0, 3);
  ctx.batch.add('silk_white', extrudeShape(ar, 0.02), { pos: [16, ctx.top + 0.05, 13], rot: [0, Math.PI / 2, 0] });

  const board = ctx.finish();
  board.add(mcu, io, imuA, imuB, baro, flash, xt, l1, l2, ldo, usb, sd, ...jsts, ...sideJ, passives);

  // Корпус: основание и дымчатая крышка со скруглением.
  const caseB = part('case_bottom', [0, -ctx.top - 3.2, 0]);
  const bb = new Batch();
  bb.add('plastic_graphite', slab(W + 6, 6, D + 6, { r: 6, bevel: 1.6, seg: 2, curve: 8 }));
  for (const [x, z] of [[-24.5, -19.5], [24.5, -19.5], [-24.5, 19.5], [24.5, 19.5]])
    bb.add('metal_dark', slab(3.6, 0.4, 3.6, { r: 1.8, curve: 3 }), { pos: [x, 3.1, z] });
  bb.build('case_bottom', caseB);
  caseB.userData.explode = [0, -14, 0];
  const caseT = part('case_top', [0, ctx.top + 4.6, 0]);
  const tb = new Batch();
  tb.add('glass_smoke', slab(W + 6, 8.6, D + 6, { r: 6, bevel: 3, seg: 3, curve: 8 }));
  tb.add('plastic_accent', rectFrame(W + 6.3, D + 6.3, 6.1, 1.2, 0.7), { pos: [0, -4.0, 0] });
  const chev = new Shape();
  chev.moveTo(0, 2.6).lineTo(4, -1.4).lineTo(2.6, -2.6).lineTo(0, -0.1).lineTo(-2.6, -2.6).lineTo(-4, -1.4).lineTo(0, 2.6);
  tb.add('plastic_white', extrudeShape(chev, 0.2), { pos: [18, 4.35, 0], rot: [0, -Math.PI / 2, 0] });
  tb.add('led_white', box(10, 0.15, 0.5), { pos: [-16, 4.32, 15] });
  tb.build('case_top', caseT);
  caseT.userData.explode = [0, 30, 0];
  hotspot(caseT, 'case', [-10, 4.5, -10], { ru: 'корпус', en: 'enclosure' });

  root.add(caseB, board, caseT);
  return root;
}

export const clips = (root) => {
  const T = [0, 1, 2, 3, 4];
  // «Наклон»: плата покачивается, как при работе датчиков движения.
  return [new AnimationClip('tilt', 4, [rotTrack(root, T, [[0, 0, 0], [7, 0, -5], [-4, 0, 6], [5, 0, 3], [0, 0, 0]])])];
};

if (isMain(import.meta.url)) await exportShowcase(build(), { out: outPath(import.meta.url, SLUG), clips });
