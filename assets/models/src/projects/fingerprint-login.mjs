/**
 * Временная 3D-витрина «Вход по отпечатку пальца»: круглый ёмкостный датчик
 * на кабеле и отладочная плата с радиомодулем. Иллюстрация, не чертёж:
 * формы и размеры условные; узор «отпечатка» — абстрактные дуги-эффект.
 *   node assets/models/src/projects/fingerprint-login.mjs [--out file.glb]
 */
import { AnimationClip, Group } from 'three';
import {
  Batch, makeBoard, radioModule, usbc, tactButton, header, sot23, crystal, led, passiveRow, hotspot, part,
  lathe, flatRing, disc, wires, box, slab, jst,
} from './lib/parts.mjs';
import { shelf, col } from './lib/route.mjs';
import { exportShowcase, scaleTrack, posTrack } from './lib/export.mjs';
import { outPath, isMain } from './lib/cli.mjs';

export const SLUG = 'fingerprint-login';
const DEG = Math.PI / 180;

function sensorModule() {
  // Датчик лежит в плоскости XZ, «лицо» +Y; группа наклоняется к камере.
  const sensor = part('sensor', [-40, 7, 7]);
  sensor.rotation.set(28 * DEG, 0, 0, 'YXZ');
  sensor.rotation.y = 8 * DEG;
  const body = part('sensor_body');
  const bb = new Batch();
  bb.add('plastic_black', lathe([[0, -5], [10.6, -5], [11.2, -4.4], [11.2, 0], [0, 0]], 40));
  bb.add('plastic_graphite', box(7, 3.2, 6), { pos: [12.2, -2.6, 0] });
  bb.add('plastic_ivory', slab(4.5, 2.4, 6.2, { bevel: 0.2, curve: 2 }), { pos: [15.8, -2.6, 0] });
  for (let i = 0; i < 6; i++) bb.add('plastic_black', box(0.3, 1.3, 0.62), { pos: [18.1, -2.5, (i - 2.5) * 0.95] });
  bb.build('sensor_body', body);
  const bezel = part('sensor_bezel', [0, 0, 0]);
  const zb = new Batch();
  zb.add('metal_steel', lathe([[9.0, 0.0], [11.4, 0.0], [11.6, 0.4], [11.4, 1.2], [10.4, 1.6], [9.4, 1.45], [9.0, 1.0]], 48));
  zb.build('sensor_bezel', bezel);
  bezel.userData.explode = [0, 9, 0];
  const face = part('sensor_face', [0, 0, 0]);
  const fb = new Batch();
  fb.add('sensor_face', lathe([[0, 0.55], [8.9, 0.55], [9.05, 0.85], [8.6, 1.02], [0, 1.02]], 48));
  fb.build('sensor_face', face);
  face.userData.explode = [0, 4.5, 0];
  // Узор: дуги разного радиуса с разрывами — абстрактный «отпечаток».
  const scan = part('fx_scan', [0, 1.05, 0]);
  const sb = new Batch();
  for (let k = 0; k < 9; k++) {
    const r = 1.0 + k * 0.85;
    const gap = 0.5 + ((k * 37) % 5) * 0.12;
    const start = (k * 73 * DEG) % (Math.PI * 2);
    sb.add('fx_scan', flatRing(r, r + 0.16, 28, start, Math.PI * 2 - gap));
  }
  sb.add('fx_scan', disc(0.4, 10), { pos: [0, 0.002, 0] });
  sb.build('fx_scan', scan);
  scan.userData.fx = true;
  face.add(scan);
  const ring = part('fx_ring', [0, 1.7, 0]);
  const rb = new Batch();
  rb.add('led_accent', flatRing(10.0, 10.5, 48));
  rb.build('fx_ring', ring);
  ring.userData.fx = true;
  bezel.add(ring);
  sensor.add(body, bezel, face);
  hotspot(sensor, 'sensor', [0, 2.5, 0], { ru: 'датчик отпечатка', en: 'fingerprint sensor' });
  sensor.userData.explode = [-4, 6, 0];
  return sensor;
}

export function build() {
  const root = new Group();
  root.name = SLUG;
  const W = 54;
  const D = 26;
  const ctx = makeBoard({ w: W, d: D, r: 2, mask: 'pcb_mask_navy', holes: [[-24.5, -10.5, 1.3], [24.5, -10.5, 1.3], [-24.5, 10.5, 1.3], [24.5, 10.5, 1.3]] });
  const mod = radioModule(ctx, 'chip_module', { at: [10, 0], rot: -90, w: 18, d: 25.5 });
  mod.userData.explode = [0, 12, 0];
  hotspot(mod, 'module', [0, 4, 3], { ru: 'микроконтроллер с радио', en: 'microcontroller with radio' });
  const usb = usbc(ctx, 'connector_usb', { at: [-W / 2 + 2.9, 0], rot: -90 });
  usb.userData.explode = [-6, 5, 0];
  const b1 = tactButton(ctx, 'button_boot', { at: [-17, -6.5], s: 3.8, cap: 'plastic_white' });
  const b2 = tactButton(ctx, 'button_reset', { at: [-17, 6.5], s: 3.8 });
  b1.userData.explode = [0, 8, 0];
  b2.userData.explode = [0, 8, 0];
  const ldo = sot23(ctx, 'chip_ldo', { at: [-9, -3.5], rot: 90 });
  ldo.userData.explode = [0, 7, 0];
  const xt = crystal(ctx, 'chip_crystal', { at: [-9, 3.5], w: 2.5, d: 2.0 });
  xt.userData.explode = [0, 7, 0];
  const hTop = header(ctx, 'connector_header_top', { at: [0, -11.6], n: 19 });
  const hBot = header(ctx, 'connector_header_bottom', { at: [0, 11.6], n: 19 });
  hTop.userData.explode = [0, 7, -5];
  hBot.userData.explode = [0, 7, 5];
  const port = jst(ctx, 'connector_sensor', { at: [-2, -5.2], n: 6, rot: 180, color: 'plastic_ivory' });
  port.userData.explode = [0, 6, 0];
  hotspot(port, 'port', [0, 4.5, 0], { ru: 'разъём датчика (UART)', en: 'sensor connector (UART)' });

  // Разводка: модуль → штыри и к разъёму датчика.
  shelf(ctx, col(7, -7.5, 1.27, -2.4), col(7, -8.5, 0.0, -9).map(([x], i) => [-20 + i * 2.54, -10.3]).map(([x, z]) => [z, x]), -4.0, 0.5, { axis: 'x' });
  shelf(ctx, col(6, 1.5, 1.27, -2.4), [0, 1, 2, 3, 4, 5].map((i) => [10.3, -14 + i * 2.54]).map(([z, x]) => [z, x]).map(([z, x]) => [z, x]).map(([z, x]) => [z, x]), -6.5, 0.5, { axis: 'x' });
  ctx.trace([[-21, 0], [-14, 0], [-11, -3], [-9, -3]], 0.5);
  ctx.trace([[-21, 1.6], [-14.5, 1.6], [-12.4, 3.5], [-10.2, 3.5]], 0.3);
  for (const [x, z] of [[-6, 6.5], [-4, 8], [4, -8.5], [22, 8], [-13, -8.5], [-6, -8.6]]) ctx.via(x, z);

  const pb = new Batch();
  const passives = new Group();
  passives.name = 'passives';
  passiveRow(ctx, pb, { from: [-13, -3], to: [-13, 3], n: 4, size: '0402', rot: 90 });
  passiveRow(ctx, pb, { from: [-6, -8.6], to: [-6, 8.6], n: 3, size: '0603', rot: 90, kinds: 'cr' });
  led(ctx, pb, { at: [-21, -8.5], color: 'led_cyan' });
  led(ctx, pb, { at: [-21, 8.5], color: 'led_accent' });
  pb.build('passives', passives);
  passives.userData.explode = [0, 4, 0];
  ctx.silkRect(10, 0, 26.5, 19).silkTicks(-24, -7.6, 4, { seed: 8 }).silkCorners(-17, 0, 7, 19, 1);

  const board = ctx.finish();
  board.add(mod, usb, b1, b2, ldo, xt, hTop, hBot, port, passives);
  board.position.set(14, 0, 0);
  hotspot(board, 'board', [24, 1.4, 2], { ru: 'плата', en: 'board' });

  const sensor = sensorModule();
  // Кабель: от разъёма датчика к разъёму на плате (в координатах корня).
  const cols = ['wire_red', 'wire_black', 'wire_yellow', 'wire_green', 'wire_blue', 'wire_white'];
  sensor.updateMatrixWorld(true);
  const list = cols.map((m, i) => {
    const off = (i - 2.5) * 0.95;
    const a = sensor.localToWorld(new (sensor.position.constructor)(18.4, -2.5, off));
    const portX = 14 - 2 + (2.5 - i) * 1.25;
    return {
      m,
      pts: [
        [a.x, a.y, a.z],
        [a.x + 4, a.y - 1 - i * 0.2, a.z + 1],
        [-8, 4.5 + i * 0.35, -9.5 - i * 0.4],
        [portX - 0.5, 4.2, -9.6],
        [portX, 2.6, -7.8],
      ],
    };
  });
  const cable = wires('wires', list, 0.42);
  cable.userData.hideOnExplode = true;
  root.add(board, sensor, cable);
  return root;
}

export const clips = (root) => {
  const scan = root.getObjectByName('fx_scan');
  const ring = root.getObjectByName('fx_ring');
  const face = root.getObjectByName('sensor_face');
  return [
    // «Скан»: узор расходится из центра, кольцо пульсирует, лицо датчика чуть проседает.
    new AnimationClip('scan', 2, [
      scaleTrack(scan, [0, 0.9, 1.6, 2], [0.05, 1, 1, 0.05]),
      scaleTrack(ring, [0, 0.5, 1.1, 2], [1, 1.06, 1, 1]),
      posTrack(face, [0, 0.3, 1.4, 2], [[0, 0, 0], [0, -0.003, 0], [0, -0.003, 0], [0, 0, 0]]),
    ]),
  ];
};

if (isMain(import.meta.url)) await exportShowcase(build(), { out: outPath(import.meta.url, SLUG), clips });
