/**
 * Временная 3D-витрина «Прошивка модуля BSync»: модуль с микроконтроллером
 * и адаптер прошивки USB→JTAG, соединённые перемычками; «импульсы данных»
 * бегут по проводам (эффект). Иллюстрация, не чертёж: формы, размеры и число
 * выводов условные, ни одна деталь не изображает конкретную микросхему.
 *   node assets/models/src/projects/bsync-k1921vg015.mjs [--out file.glb]
 */
import { AnimationClip, CatmullRomCurve3, Group, Vector3 } from 'three';
import {
  Batch, makeBoard, qfp, qfn, soic, crystal, usbc, header, led, passiveRow, hotspot, part, slab, wires, box,
} from './lib/parts.mjs';
import { shelf, row, col } from './lib/route.mjs';
import { exportShowcase, posTrack, scaleTrack } from './lib/export.mjs';
import { outPath, isMain } from './lib/cli.mjs';

export const SLUG = 'bsync-k1921vg015';

function moduleBoard() {
  const ctx = makeBoard({ w: 32, d: 26, r: 1.5, mask: 'pcb_mask_navy', name: 'board_module' });
  // Полуотверстия по краям — модуль для монтажа на плату.
  for (const sx of [-1, 1]) for (let i = 0; i < 9; i++) ctx.pad(sx * 15.6, -10.2 + i * 2.54, 1.6, 1.4);
  for (let i = 0; i < 11; i++) ctx.pad(-12.7 + i * 2.54, 12.6, 1.4, 1.6);
  const mcu = qfp(ctx, 'chip_mcu', { at: [-1.5, 1], size: 7, n: 12, pitch: 0.5, h: 1.4, seed: 41 });
  mcu.userData.explode = [0, 12, 0];
  hotspot(mcu, 'mcu', [0, 2.2, 0], { ru: 'микроконтроллер', en: 'microcontroller' });
  const xt = crystal(ctx, 'chip_crystal_module', { at: [8.5, 4], rot: 90 });
  xt.userData.explode = [0, 9, 0];
  const jt = header(ctx, 'connector_jtag', { at: [3, -9.6], n: 5, rows: 2, pitch: 1.27, pinH: 3.4, base: 1.6 });
  jt.userData.explode = [0, 8, -3];
  hotspot(jt, 'jtag', [0, 4.6, 0], { ru: 'разъём отладки', en: 'debug connector' });
  shelf(ctx, row(10, -3.75, 0.5, -4.25), row(10, 0.46, 0.0, -8.2).map((_, i) => [0.46 + (i % 5) * 1.27, -8.6 + Math.floor(i / 5) * 0]), -6.0, 0.36, { wd: 0.16, c0: 0.3 });
  shelf(ctx, row(10, -3.75, 0.5, 6.25), row(10, -11.43, 2.54, 11.4).slice(0, 10), 8.0, 0.4, { wd: 0.16, c0: 0.3 });
  shelf(ctx, col(8, -0.75, 0.5, -6.25), col(8, -7.6, 2.54, -14.6), -9.0, 0.45, { axis: 'x', wd: 0.16 });
  for (const [x, z] of [[6, -3], [7, 8], [-9, -9], [-8, 9]]) ctx.via(x, z);
  const pb = new Batch();
  const passives = new Group();
  passives.name = 'passives_module';
  passiveRow(ctx, pb, { from: [4.6, -3], to: [4.6, 2], n: 4, size: '0402', rot: 90 });
  passiveRow(ctx, pb, { from: [-8, -4], to: [-8, 5], n: 5, size: '0402', rot: 90 });
  led(ctx, pb, { at: [11.5, -6], rot: 90, color: 'led_accent' });
  pb.build('passives_module', passives);
  passives.userData.explode = [0, 5, 0];
  ctx.silkRect(-1.5, 1, 11.5, 11.5).silkDot(-6.4, 5.9).silkTicks(9, 9, 4, { seed: 6 });
  const board = ctx.finish();
  board.add(mcu, xt, jt, passives);
  board.position.set(26, 0, 4);
  board.rotation.y = -0.12;
  board.userData.explode = [10, 0, 0];
  return board;
}

function adapterBoard() {
  const ctx = makeBoard({ w: 42, d: 22, r: 2, mask: 'pcb_mask_graphite', name: 'board_adapter', holes: [[-18.5, -8, 1.2], [18.5, -8, 1.2], [-18.5, 8, 1.2], [18.5, 8, 1.2]] });
  const usb = usbc(ctx, 'connector_usb', { at: [-21 + 2.9, 0], rot: -90 });
  usb.userData.explode = [-6, 5, 0];
  const br = qfn(ctx, 'chip_bridge', { at: [0, 0], size: 7, n: 12, pitch: 0.5, seed: 23 });
  br.userData.explode = [0, 11, 0];
  hotspot(br, 'bridge', [0, 1.6, 0], { ru: 'мост USB → JTAG', en: 'USB → JTAG bridge' });
  const ee = soic(ctx, 'chip_eeprom', { at: [-9, -5.5], rot: 90, seed: 19 });
  ee.userData.explode = [0, 9, 0];
  const xt = crystal(ctx, 'chip_crystal_adapter', { at: [-9, 5] });
  xt.userData.explode = [0, 9, 0];
  const hd = header(ctx, 'connector_adapter', { at: [15.5, 0], rot: 90, n: 5, rows: 2, pitch: 2.54, pinH: 6 });
  hd.userData.explode = [6, 8, 0];
  shelf(ctx, col(8, -1.75, 0.5, 3.75), col(8, -5.08, 2.54 / 2, 12.5).map(([x, z], i) => [x, -5.08 + (i % 4) * 2.54 + (i > 3 ? 0.5 : 0)]), 6.0, 0.5, { axis: 'x', wd: 0.2 });
  ctx.trace([[-15, -1], [-8, -1], [-5, 1], [-3.75, 1]], 0.25);
  ctx.trace([[-15, 1], [-8.5, 1], [-6.5, 3], [-3.75, 3]], 0.25);
  for (const [x, z] of [[-4, -7], [4, -7], [4, 7], [-13, 7]]) ctx.via(x, z);
  const pb = new Batch();
  const passives = new Group();
  passives.name = 'passives_adapter';
  passiveRow(ctx, pb, { from: [-5, -6.8], to: [5, -6.8], n: 6, size: '0402' });
  passiveRow(ctx, pb, { from: [-5, 6.8], to: [5, 6.8], n: 6, size: '0402' });
  led(ctx, pb, { at: [9, -7.5], color: 'led_cyan' });
  led(ctx, pb, { at: [9, 7.5], color: 'led_accent' });
  pb.build('passives_adapter', passives);
  passives.userData.explode = [0, 5, 0];
  ctx.silkRect(0, 0, 9.5, 9.5).silkDot(-4.2, 4.2).silkTicks(-15, 9, 5, { seed: 2 });
  const board = ctx.finish();
  board.add(usb, br, ee, xt, hd, passives);
  board.position.set(-24, 0, -2);
  board.rotation.y = 0.1;
  board.userData.explode = [-10, 0, 0];
  hotspot(board, 'adapter', [-10, 2.4, -9], { ru: 'адаптер прошивки', en: 'programming adapter' });
  return board;
}

export function build() {
  const root = new Group();
  root.name = SLUG;
  const mod = moduleBoard();
  const ad = adapterBoard();
  root.add(mod, ad);
  root.updateMatrixWorld(true);
  // Перемычки: от штырей адаптера к разъёму модуля.
  const colors = ['wire_red', 'wire_yellow', 'wire_green', 'wire_blue', 'wire_white'];
  const paths = colors.map((m, i) => {
    const a = ad.getObjectByName('connector_adapter').localToWorld(new Vector3((i - 2) * 2.54, 8.6, -1.27));
    const b = mod.getObjectByName('connector_jtag').localToWorld(new Vector3((i - 2) * 1.27, 5.2, -0.64));
    const mid = a.clone().lerp(b, 0.5);
    return {
      m,
      pts: [
        a.toArray(),
        [a.x + 2, a.y + 6, a.z - 1 + i * 0.3],
        [mid.x, mid.y + 12 + i * 0.6, mid.z - 8 - i * 0.8],
        [b.x - 1, b.y + 6, b.z - 2],
        b.toArray(),
      ],
    };
  });
  const cable = wires('wires', paths, 0.4);
  cable.userData.hideOnExplode = true;
  root.add(cable);
  // Импульсы данных — маленькие светящиеся капсулы на проводах (эффект).
  const fx = new Group();
  fx.name = 'fx_pulses';
  fx.userData.fx = true;
  fx.userData.hideOnExplode = true;
  for (let i = 0; i < 3; i++) {
    const p = part(`fx_pulse_${i}`);
    const b = new Batch();
    b.add('led_cyan', slab(1.6, 1.6, 1.6, { r: 0.8, bevel: 0.6, seg: 2, curve: 6 }));
    b.build(`fx_pulse_${i}`, p);
    const curve = new CatmullRomCurve3(paths[i + 1].pts.map((q) => new Vector3(...q)), false, 'centripetal');
    p.userData.curve = curve.getPoints(10).map((v) => v.toArray());
    p.position.copy(curve.getPoint(0));
    p.scale.setScalar(0.001); // видны только в клипе flash
    fx.add(p);
  }
  root.add(fx);
  void box;
  return root;
}

export const clips = (root) => {
  const tracks = [];
  for (let i = 0; i < 3; i++) {
    const p = root.getObjectByName(`fx_pulse_${i}`);
    // Точки пути в мм → единицы и в систему корня после центрирования:
    // путь задан в мм относительно корня; смещение центра уже в p.position.
    const base = p.position.clone();
    const pts = p.userData.curve.map((q) => new Vector3(...q).multiplyScalar(0.01));
    const shift = base.clone().sub(pts[0]);
    const t0 = i * 0.35;
    const times = pts.map((_, k) => +(t0 + (k / (pts.length - 1)) * 1.6).toFixed(3));
    tracks.push(posTrack(p, times, pts.map((q) => q.clone().add(shift).sub(base).toArray())));
    tracks.push(scaleTrack(p, [0, t0, t0 + 0.1, t0 + 1.5, t0 + 1.6, 2.4], [0.001, 0.001, 1, 1, 0.001, 0.001]));
    delete p.userData.curve;
  }
  // «Прошивка»: три импульса бегут от адаптера к модулю.
  return [new AnimationClip('flash', 2.4, tracks)];
};

if (isMain(import.meta.url)) await exportShowcase(build(), { out: outPath(import.meta.url, SLUG), clips });
