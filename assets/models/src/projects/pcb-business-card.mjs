/* global process */
/**
 * Временная 3D-витрина «Плата-визитка программиста» → assets/models/projects/pcb-business-card.glb
 *   node assets/models/src/projects/pcb-business-card.mjs
 *
 * Печатная плата размером с визитку: чёрная маска, золочёные контакты
 * (ламели разъёма на выступе, сенсорные площадки), ряд светодиодов,
 * микроконтроллер, дорожки под маской; на обороте — держатель батарейки и
 * пустые рамки шелкографии под контакты. Надписей, марок и логотипов нет.
 * Размеры условные, мм.
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationClip, MeshStandardMaterial, Shape } from 'three';
import {
  baseMaterials,
  pcbMask,
  led,
  place,
  box,
  rbox,
  cyl,
  lathe,
  slab,
  mesh,
  part,
  hotspot,
  rotTrack,
  exportShowcase,
  Color,
  DEG,
} from './kit-5b.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../projects/pcb-business-card.glb');

const M = baseMaterials();
const mask = pcbMask('black', '#101216');
const trace = new MeshStandardMaterial({ name: 'pcb_trace_under_mask', color: new Color('#262B33'), roughness: 0.3, metalness: 0.35 });
const ledCool = led('cool', '#8FC2FF', 3.2);
const ledAccent = led('accent', '#FF2E6A', 3.2);
const ledLens = new MeshStandardMaterial({ name: 'plastic_led_lens', color: new Color('#F5F7FA'), roughness: 0.2, metalness: 0, transparent: true, opacity: 0.55 });

const W = 90; // X
const D = 50; // Z
const T = 1.0;
const TZ = 2; // ряд сенсорных площадок

/* Контур платы с выступом-разъёмом слева (форма в XY, Y формы = −Z модели). */
function cardShape() {
  const s = new Shape();
  const r = 3;
  const hw = W / 2;
  const hd = D / 2;
  s.moveTo(-hw + r, -hd);
  s.lineTo(hw - r, -hd);
  s.absarc(hw - r, -hd + r, r, -Math.PI / 2, 0, false);
  s.lineTo(hw, hd - r);
  s.absarc(hw - r, hd - r, r, 0, Math.PI / 2, false);
  s.lineTo(-hw + r, hd);
  s.absarc(-hw + r, hd - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-hw, 6);
  s.lineTo(-hw - 11, 6);
  s.absarc(-hw - 11, 5, 1, Math.PI / 2, Math.PI, false);
  s.lineTo(-hw - 12, -5);
  s.absarc(-hw - 11, -5, 1, Math.PI, Math.PI * 1.5, false);
  s.lineTo(-hw, -6);
  s.lineTo(-hw, -hd + r);
  s.absarc(-hw + r, -hd + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/** Отрезки дорожки по ломаной [[x,z],…] на высоте y. */
function route(list, pts, y, w = 0.35) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x1, z1] = pts[i];
    const [x2, z2] = pts[i + 1];
    const L = Math.hypot(x2 - x1, z2 - z1);
    list.push(place(box(L + w * 0.6, 0.03, w), [(x1 + x2) / 2, y, (z1 + z2) / 2], [0, -Math.atan2(z2 - z1, x2 - x1) / DEG, 0]));
  }
}

/** Уголки-скобки шелкографии вокруг пустой области. */
function brackets(list, x0, z0, x1, z1, y, len = 3, w = 0.35) {
  for (const [x, sx] of [[x0, 1], [x1, -1]])
    for (const [z, sz] of [[z0, 1], [z1, -1]]) {
      list.push(place(box(len, 0.03, w), [x + (sx * len) / 2, y, z + (sz * w) / 2]));
      list.push(place(box(w, 0.03, len), [x + (sx * w) / 2, y, z + (sz * len) / 2]));
    }
}

function build(asm) {
  const top = T + 0.015;
  const bot = -0.015;

  /* ---------------- плата ---------------- */
  const board = part(asm, 'board', [0, 0, 0]);
  const shape = cardShape();
  mesh(board, 'card_core', M.fr4, slab(shape, T - 0.1, { y0: 0.05, curveSegments: 8 }));
  mesh(board, 'card_mask', mask, [slab(shape, 0.05, { y0: 0, curveSegments: 8 }), slab(shape, 0.05, { y0: T - 0.05, curveSegments: 8 })]);

  // ламели разъёма (сверху) — 4 контакта
  const fingers = [];
  for (const [z, len] of [[-3.75, 8], [-1.25, 7], [1.25, 7], [3.75, 8]])
    fingers.push(place(box(len, 0.06, 1.6), [-W / 2 - 11.5 + len / 2 + 0.6, T + 0.01, z]));
  // сенсорные площадки
  const touch = [];
  const touchX = [10, 22, 34];
  for (const x of touchX) touch.push(place(cyl(3.4, 3.4, 0.06, 32), [x, T + 0.01, TZ]));
  // отверстие под шнурок (металлизированное)
  touch.push(place(lathe([[1.4, -0.03], [2.4, -0.03], [2.4, T + 0.04], [1.4, T + 0.04], [1.4, -0.03]], 24), [39, 0, -18.5]));
  mesh(board, 'pads_enig', M.enig, [...fingers, ...touch]);
  mesh(board, 'lanyard_hole', M.plasticBlack, place(cyl(1.4, 1.4, T + 0.02, 20), [39, T / 2, -18.5]));

  // шелкография: кольца вокруг сенсорных площадок, скобки пустой области под имя
  const silk = [];
  for (const x of touchX) silk.push(place(lathe([[4.3, 0], [4.65, 0], [4.65, 0.03], [4.3, 0.03], [4.3, 0]], 40), [x, T, TZ]));
  brackets(silk, -2, -19, 36, -6, top);
  // оборот: скобки пустой области под контакты
  const silkBack = [];
  brackets(silkBack, -38, -19, 2, 19, bot - 0.01);
  mesh(board, 'silk_front', M.silk, silk);
  mesh(board, 'silk_back', M.silk, silkBack.map((g) => g));

  // дорожки под маской: от микроконтроллера к светодиодам и площадкам
  const tr = [];
  const MCU = [-32, -11];
  const ledX = [];
  for (let i = 0; i < 8; i++) ledX.push(-12 + i * 6.5);
  // шина из 8 параллельных дорожек: вниз от МК, 45°, вдоль ряда, спуск к светодиоду
  ledX.forEach((x, k) => {
    const xv = MCU[0] - 2.4 + k * 0.8;
    const zh = 14 - k * 0.9;
    route(tr, [[xv, MCU[1] + 3.3], [xv, zh - 4], [xv + 4, zh], [x, zh], [x, 16.6]], top - 0.005, 0.3);
  });
  // три дорожки к сенсорным площадкам: вправо от МК, 45° вниз, вдоль, спуск к площадке
  touchX.forEach((x, j) => {
    const zs = MCU[1] + 0.2 - j * 1.1;
    const zh = TZ - 4.2 - j * 0.9;
    const xd = -26 + j * 0.2;
    route(tr, [[MCU[0] + 3.4, zs], [xd, zs], [xd + (zh - zs), zh], [x, zh], [x, TZ - 3.2]], top - 0.005, 0.3);
  });
  route(tr, [[-W / 2 - 3, -3.75], [-W / 2 + 6, -3.75], [MCU[0] - 3.4, -12]], top - 0.005, 0.45);
  route(tr, [[-W / 2 - 3, 3.75], [-W / 2 + 6, 3.75], [-W / 2 + 9, 0.5], [MCU[0] - 3.4, -9]], top - 0.005, 0.45);
  mesh(board, 'traces_front', trace, tr);
  // обратная сторона: шина питания к держателю батарейки
  const trb = [];
  route(trb, [[-W / 2 - 3, 1.25], [-W / 2 + 10, 1.25], [10, 1.25]], bot + 0.005, 0.6);
  mesh(board, 'traces_back', trace, trb);
  hotspot(board, 'contacts', [-W / 2 - 6, T + 0.4, 0], 'Контакты разъёма', 'Connector contacts');
  hotspot(board, 'touch_pads', [touchX[1], T + 0.4, TZ], 'Сенсорные площадки', 'Touch pads');

  /* ---------------- микроконтроллер ---------------- */
  const mcu = part(asm, 'mcu', [0, 7, 0]);
  mesh(mcu, 'mcu_body', M.epoxy, place(rbox(6, 0.9, 6, 0.12, 1), [MCU[0], T + 0.45, MCU[1]]));
  const mp = [];
  for (let i = 0; i < 7; i++) {
    const o = -2.4 + i * 0.8;
    mp.push(
      place(box(0.3, 0.12, 0.55), [MCU[0] + o, T + 0.06, MCU[1] - 3.1]),
      place(box(0.3, 0.12, 0.55), [MCU[0] + o, T + 0.06, MCU[1] + 3.1]),
      place(box(0.55, 0.12, 0.3), [MCU[0] - 3.1, T + 0.06, MCU[1] + o]),
      place(box(0.55, 0.12, 0.3), [MCU[0] + 3.1, T + 0.06, MCU[1] + o]),
    );
  }
  mesh(mcu, 'mcu_pads', M.tin, mp);
  mesh(mcu, 'mcu_crystal', M.steel, place(rbox(3.2, 0.8, 2.5, 0.2, 1), [MCU[0] - 7.5, T + 0.4, MCU[1] + 6]));

  /* ---------------- пассивы ---------------- */
  const pas = part(asm, 'passives', [0, 4, 0]);
  const pb = [];
  const pe = [];
  for (const [x, z, r] of [[-26, -16, 0], [-26, -6, 0], [-38, -4, 90], [-36, -16, 90], [-22, 0, 0], [-22, -19, 0]]) {
    pb.push(place(box(1.1, 0.5, 0.8), [x, T + 0.25, z], [0, r, 0]));
    pe.push(place(box(0.25, 0.51, 0.81), [x + (r ? 0 : -0.68), T + 0.255, z + (r ? -0.68 : 0)], [0, r, 0]));
    pe.push(place(box(0.25, 0.51, 0.81), [x + (r ? 0 : 0.68), T + 0.255, z + (r ? 0.68 : 0)], [0, r, 0]));
  }
  mesh(pas, 'passives_body', M.ceramic, pb);
  mesh(pas, 'passives_ends', M.tin, pe);

  /* ---------------- светодиоды ---------------- */
  const leds = part(asm, 'leds', [0, 5, 0]);
  const lb = [];
  const lpad = [];
  const lCool = [];
  const lAcc = [];
  ledX.forEach((x, i) => {
    lb.push(place(rbox(3.2, 0.7, 1.6, 0.12, 1), [x, T + 0.35, 17.5]));
    lpad.push(place(box(0.5, 0.72, 1.62), [x - 1.4, T + 0.36, 17.5]), place(box(0.5, 0.72, 1.62), [x + 1.4, T + 0.36, 17.5]));
    (i === 7 ? lAcc : lCool).push(place(rbox(2, 0.25, 1.1, 0.1, 1), [x, T + 0.78, 17.5]));
  });
  mesh(leds, 'leds_body', M.silk, lb);
  mesh(leds, 'leds_pads', M.tin, lpad);
  mesh(leds, 'leds_glow_cool', ledCool, lCool);
  mesh(leds, 'leds_glow_accent', ledAccent, lAcc);
  mesh(leds, 'leds_lens', ledLens, ledX.map((x) => place(rbox(2.4, 0.3, 1.3, 0.12, 1), [x, T + 0.9, 17.5])));
  hotspot(leds, 'leds', [ledX[3], T + 1.4, 17.5], 'Светодиоды', 'LEDs');

  /* ---------------- держатель батарейки (оборот) ---------------- */
  const bat = part(asm, 'battery', [0, -12, 0]);
  const BX = 20;
  const BZ = 2;
  // корпус-основание
  mesh(bat, 'battery_holder_base', M.plasticBlack, place(lathe([[0, 0], [11.2, 0], [11.4, -0.3], [11.4, -1.6], [11.0, -1.8], [0, -1.8]], 48), [BX, 0, BZ]));
  // батарейка
  mesh(bat, 'battery_cell', M.steel, place(lathe([[0, -1.6], [9.9, -1.6], [10, -1.75], [10, -4.6], [9.6, -4.8], [8.6, -4.8], [8.6, -4.85], [0, -4.85]], 48), [BX, 0, BZ]));
  // прижимная пружина-скоба
  const clip = [
    place(box(22, 0.3, 6), [BX + 1, -5.0, BZ]),
    place(box(0.3, 3.4, 6), [BX + 12, -3.3, BZ]),
    place(box(3, 0.3, 6), [BX + 13.3, -1.75, BZ]),
  ];
  mesh(bat, 'battery_clip', M.steelDark, clip);
  // Якорь — на лицевой стороне над держателем (сам держатель на тыле, из «паспорта» не виден).
  hotspot(bat, 'battery', [BX, 12 + T + 0.4, BZ], 'Держатель батарейки', 'Coin cell holder');

  return (assembly) => {
    const keys = [
      [0, [0, 0, 0]],
      [0.4, [0, 0, 0]],
      [1.0, [90, 0, 0]],
      [1.6, [180, 0, 0]],
      [3.0, [180, 0, 0]],
      [3.6, [270, 0, 0]],
      [4.2, [360, 0, 0]],
      [5.0, [360, 0, 0]],
    ];
    return [new AnimationClip('flip', 5, [rotTrack(assembly, keys)])];
  };
}

await exportShowcase({
  slug: 'pcb-business-card',
  out: process.argv.includes('--out') ? resolve(process.argv[process.argv.indexOf('--out') + 1]) : OUT,
  meta: {
    title: { ru: 'Плата-визитка программиста — временная витрина', en: "Programmer's PCB business card — temporary showcase" },
    clips: { explode: 'взрыв-схема 0→1 с', flip: 'переворот на оборот и обратно, цикл 5 с' },
  },
  build,
});
