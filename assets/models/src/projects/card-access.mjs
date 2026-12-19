/**
 * Временная 3D-витрина «Доступ по карте»: настенный считыватель (корпус,
 * плата с антенной-катушкой) и бесконтактная карта перед ним, «поле» —
 * кольца-эффект. Иллюстрация, не чертёж: размеры и расстановка условные.
 *   node assets/models/src/projects/card-access.mjs [--out file.glb]
 */
import { AnimationClip, Group, Vector3 } from 'three';
import {
  Batch, makeBoard, qfn, crystal, jst, led, passiveRow, sot23, hotspot, part, slab, rectFrame, flatRing, box, disc, cyl,
} from './lib/parts.mjs';
import { shelf, row } from './lib/route.mjs';
import { exportShowcase, posTrack, scaleTrack, rotTrack } from './lib/export.mjs';
import { outPath, isMain } from './lib/cli.mjs';

export const SLUG = 'card-access';
const DEG = Math.PI / 180;

/** Прямоугольная спираль-катушка (дорожки) с n витками. */
function coil(ctx, cx, cz, w, d, n, step, wd, m) {
  for (let k = 0; k < n; k++) {
    const hw = w / 2 - k * step;
    const hd = d / 2 - k * step;
    const c = 2.2;
    ctx.trace(
      [
        [cx - hw + c, cz - hd],
        [cx + hw - c, cz - hd],
        [cx + hw, cz - hd + c],
        [cx + hw, cz + hd - c],
        [cx + hw - c, cz + hd],
        [cx - hw + c, cz + hd],
        [cx - hw, cz + hd - c],
        [cx - hw, cz - hd + c + (k < n - 1 ? step : 0)],
        [cx - hw + c + (k < n - 1 ? step : 0), cz - hd - (k < n - 1 ? 0 : 0) + (k < n - 1 ? step : 0) - step],
      ],
      wd,
      m,
    );
  }
}

function reader() {
  // Строим «лёжа» (лицо +Y, верх считывателя −Z), затем ставим к стене: X +90°.
  const rd = new Group();
  rd.name = 'reader';
  rd.rotation.x = 90 * DEG;
  const caseB = part('case_back', [0, -5.2, 0]);
  const cb = new Batch();
  cb.add('plastic_graphite', slab(62, 7, 96, { r: 9, bevel: 1.8, seg: 2, curve: 8 }));
  cb.add('metal_dark', slab(8, 0.3, 3, { r: 1.5, curve: 4 }), { pos: [0, 3.6, -40] });
  cb.add('metal_dark', slab(8, 0.3, 3, { r: 1.5, curve: 4 }), { pos: [0, 3.6, 40] });
  // Светлые акценты (отчёт QA 3, П2-5): полированная кромка по тыльному краю — силуэт
  // читается на тёмном фоне с любой стороны; световод индикатора на верхнем торце
  // (виден спереди, сбоку и сзади); подложка крепления светлее корпуса.
  cb.add('metal_steel', rectFrame(62.8, 96.8, 9.4, 1.2, 0.9, 8), { pos: [0, -3.0, 0] });
  cb.add('led_cyan', slab(16, 1.4, 1.2, { r: 0.6, curve: 4 }), { pos: [0, 1.2, -48.3] });
  cb.add('plastic_white', slab(34, 0.6, 58, { r: 5, bevel: 0.25, curve: 6 }), { pos: [0, -3.75, 0] });
  for (const z of [-22, 22]) cb.add('metal_steel', cyl(2.2, 0.5, 20), { pos: [0, -4.15, z] });
  cb.build('case_back', caseB);
  caseB.userData.explode = [0, -10, 0];

  const ctx = makeBoard({ w: 44, d: 74, r: 3, mask: 'pcb_mask_white', holes: [[-18.5, -33, 1.4], [18.5, -33, 1.4], [-18.5, 33, 1.4], [18.5, 33, 1.4]] });
  coil(ctx, 0, -14, 38, 38, 4, 1.6, 0.8, 'pad_enig');
  ctx.silkRect(0, -14, 41, 41, 0.14);
  const ic = qfn(ctx, 'chip_reader', { at: [0, 16], size: 5, n: 8, pitch: 0.5, seed: 3 });
  ic.userData.explode = [0, 9, 0];
  hotspot(ic, 'reader_ic', [0, 1.5, 0], { ru: 'микросхема считывателя', en: 'reader chip' });
  const xt = crystal(ctx, 'chip_crystal', { at: [9, 16], rot: 90 });
  xt.userData.explode = [0, 8, 0];
  const ldo = sot23(ctx, 'chip_ldo', { at: [-10, 24] });
  ldo.userData.explode = [0, 7, 0];
  const port = jst(ctx, 'connector_bus', { at: [0, 32.6], n: 8, pitch: 1.25, color: 'plastic_ivory' });
  port.userData.explode = [0, 7, 4];
  shelf(ctx, row(8, -1.75, 0.5, 18.75), row(8, -4.4, 1.25, 29.6), 20.6, 0.55);
  ctx.trace([[-1.25, 13.25], [-1.25, 9], [-3, 7.2], [-17.5, 7.2], [-17.5, 5]], 0.5);
  ctx.trace([[1.25, 13.25], [1.25, 9], [3, 7.2], [17.5, 7.2], [17.5, 5]], 0.5);
  for (const [x, z] of [[-6, 11], [6, 11], [-12, 20], [12, 22], [5, 26]]) ctx.via(x, z);
  const pb = new Batch();
  const passives = new Group();
  passives.name = 'passives';
  passiveRow(ctx, pb, { from: [-8, 11], to: [-8, 21], n: 6, size: '0603', rot: 90 });
  passiveRow(ctx, pb, { from: [5, 11], to: [13, 11], n: 5, size: '0603' });
  led(ctx, pb, { at: [-15, 30], color: 'led_cyan' });
  led(ctx, pb, { at: [15, 30], color: 'led_accent' });
  pb.build('passives', passives);
  passives.userData.explode = [0, 4, 0];
  const board = ctx.finish();
  board.add(ic, xt, ldo, port, passives);
  hotspot(board, 'antenna', [12, 1, -30], { ru: 'антенна-катушка', en: 'antenna coil' });
  board.userData.explode = [0, 10, 0];

  const caseF = part('case_front', [0, 6.0, 0]);
  const fb = new Batch();
  fb.add('glass_smoke', slab(62, 3.4, 96, { r: 9, bevel: 1.4, seg: 2, curve: 8 }));
  fb.add('plastic_accent', rectFrame(62.2, 96.2, 9.1, 1.0, 0.6), { pos: [0, -1.5, 0] });
  for (const r of [5, 9, 13]) fb.add('silk_white', flatRing(r, r + 0.35, 48), { pos: [0, 1.72, -14] });
  fb.add('led_white', box(22, 0.2, 1.2), { pos: [0, 1.72, 38] });
  // Индикатор считывателя над зоной прикладывания и тонкая стальная кромка лицевой рамки.
  fb.add('led_cyan', disc(1.5, 20), { pos: [0, 1.74, -42] });
  fb.add('metal_steel', rectFrame(62.4, 96.4, 9.2, 0.7, 0.5, 8), { pos: [0, 1.5, 0] });
  fb.build('case_front', caseF);
  caseF.userData.explode = [0, 26, 0];
  hotspot(caseF, 'tap', [0, 2, -14], { ru: 'зона прикладывания', en: 'tap zone' });
  rd.add(caseB, board, caseF);
  return rd;
}

function card() {
  const c = part('card', [58, 0, 38]);
  c.rotation.set(90 * DEG - 10 * DEG, -38 * DEG, 6 * DEG, 'YXZ');
  const shell = part('card_shell');
  const sb = new Batch();
  sb.add('plastic_white', slab(54, 0.8, 85.6, { r: 3.2, bevel: 0.25, curve: 8 }));
  sb.add('plastic_accent', box(54.02, 0.82, 9), { pos: [0, 0, -28] });
  sb.build('card_shell', shell);
  const coilG = part('card_coil');
  const kb = new Batch();
  for (let k = 0; k < 3; k++) {
    const hw = 22 - k * 1.2;
    const hd = 36 - k * 1.2;
    const y = 0.0;
    kb.add('copper_bare', box(hw * 2, 0.12, 0.5), { pos: [0, y, -hd] });
    kb.add('copper_bare', box(hw * 2, 0.12, 0.5), { pos: [0, y, hd] });
    kb.add('copper_bare', box(0.5, 0.12, hd * 2), { pos: [-hw, y, 0] });
    kb.add('copper_bare', box(0.5, 0.12, hd * 2), { pos: [hw, y, 0] });
  }
  kb.add('ic_epoxy', slab(5, 0.5, 5, { bevel: 0.1, curve: 1 }), { pos: [12, 0.1, 18] });
  kb.build('card_coil', coilG);
  coilG.userData.explode = [0, 12, 0];
  c.add(shell, coilG);
  hotspot(c, 'card', [0, 1, 20], { ru: 'бесконтактная карта', en: 'contactless card' });
  c.userData.explode = [16, 0, 14];
  return c;
}

function field() {
  const f = new Group();
  f.name = 'fx_field';
  f.position.set(0, 14, 13);
  f.userData.fx = true;
  f.userData.hideOnExplode = true;
  for (let i = 0; i < 3; i++) {
    const g = part(`fx_field_${i}`, [0, 0, i * 6]);
    const b = new Batch();
    b.add('fx_field', flatRing(9 + i * 4, 9.4 + i * 4, 48), { rot: [90 * DEG, 0, 0] });
    b.build(`fx_field_${i}`, g);
    f.add(g);
  }
  return f;
}

export function build() {
  const root = new Group();
  root.name = SLUG;
  root.add(reader(), card(), field());
  void Vector3;
  return root;
}

export const clips = (root) => {
  const c = root.getObjectByName('card');
  const rings = [0, 1, 2].map((i) => root.getObjectByName(`fx_field_${i}`));
  const T = [0, 1, 1.8, 2.8];
  return [
    // «Касание»: карта подлетает к считывателю, поле пульсирует, карта уходит.
    new AnimationClip('tap', 2.8, [
      posTrack(c, T, [[0, 0, 0], [-0.3, 0.1, -0.12], [-0.3, 0.1, -0.12], [0, 0, 0]]),
      rotTrack(c, T, [[0, 0, 0], [8, 0, -6], [8, 0, -6], [0, 0, 0]]),
      ...rings.map((r, i) => scaleTrack(r, [0, 0.9 + i * 0.12, 1.3 + i * 0.12, 1.9 + i * 0.12, 2.8], [0.6, 0.6, 1.15, 0.6, 0.6])),
    ]),
  ];
};

if (isMain(import.meta.url)) await exportShowcase(build(), { out: outPath(import.meta.url, SLUG), clips });
