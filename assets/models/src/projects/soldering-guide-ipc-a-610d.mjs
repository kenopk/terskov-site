/* global process */
/**
 * Временная 3D-витрина «Методичка и лабораторная по пайке (IPC-A-610D)»
 *   → assets/models/projects/soldering-guide-ipc-a-610d.glb
 *   node assets/models/src/projects/soldering-guide-ipc-a-610d.mjs
 *
 * Учебная плата с двумя зонами: выводной монтаж (DIP-корпус, осевой
 * резистор, радиальный конденсатор; снизу — пропаянные выводы с вогнутыми
 * галтелями) и поверхностный монтаж (чип-компоненты с галтелями, корпус с
 * выводами «крыло чайки»). Над платой — стилизованный паяльник, касающийся
 * паяного соединения, и пруток припоя. Без надписей, марок, цветовой
 * маркировки номиналов и характеристик. Размеры условные, мм.
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationClip, ExtrudeGeometry, MeshStandardMaterial, MeshPhysicalMaterial, Shape, Vector3, Group } from 'three';
import {
  baseMaterials,
  pcbMask,
  place,
  box,
  rbox,
  cyl,
  lathe,
  slab,
  roundedRect,
  sweep,
  tube,
  mesh,
  part,
  hotspot,
  posTrack,
  exportShowcase,
  Color,
  DEG,
} from './kit-5b.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../projects/soldering-guide-ipc-a-610d.glb');

const M = baseMaterials();
const mask = pcbMask('teal', '#13485A');
const tipMat = new MeshStandardMaterial({ name: 'metal_iron_tip', color: new Color('#8E959E'), roughness: 0.35, metalness: 1 });
const gripMat = new MeshPhysicalMaterial({ name: 'plastic_grip_graphite', color: new Color('#23272E'), roughness: 0.62, metalness: 0, sheen: 0.3 });
const accentMat = new MeshStandardMaterial({ name: 'plastic_accent', color: new Color('#CC1F5A'), roughness: 0.45, metalness: 0 });
const capSleeve = new MeshStandardMaterial({ name: 'plastic_capacitor_sleeve', color: new Color('#2A3342'), roughness: 0.4, metalness: 0.1 });
const hotGlow = new MeshStandardMaterial({ name: 'led_tip_heat', color: new Color('#FFB27A'), emissive: new Color('#FF7A3D'), emissiveIntensity: 1.2, roughness: 0.3, metalness: 0.8 });

const BW = 52;
const BD = 36;
const T = 1.6;

/** Вогнутая галтель: профиль в (a — от торца наружу, h — вверх), вытяжка по ширине w. */
function fillet(L, H, w) {
  const s = new Shape();
  s.moveTo(0, 0);
  s.lineTo(L, 0);
  s.quadraticCurveTo(L * 0.12, H * 0.12, 0, H);
  s.lineTo(0, 0);
  const g = new ExtrudeGeometry(s, { depth: w, bevelEnabled: false, curveSegments: 8 });
  g.translate(0, 0, -w / 2);
  return g; // a вдоль +X, h вдоль +Y, ширина по Z
}

/** Пропаянный вывод снизу платы: вогнутая «вулканическая» галтель + кончик вывода. */
function bottomJoint(x, z, padR = 1.0, leadR = 0.3) {
  const prof = [];
  for (let k = 0; k <= 6; k++) {
    const t = k / 6;
    prof.push([leadR + (padR - leadR) * (1 - t) ** 2.2, -t * 1.0]);
  }
  prof.push([leadR, -1.6], [leadR * 0.6, -1.85], [0, -1.9]);
  return place(lathe([[padR, 0], ...prof], 14), [x, 0, z]);
}

function ring(x, z, y, rIn = 0.5, rOut = 1.0, seg = 14) {
  return place(lathe([[rIn, 0], [rOut, 0], [rOut, 0.05], [rIn, 0.05], [rIn, 0]], seg), [x, y, z]);
}

function build(asm) {
  /* ---------------- плата ---------------- */
  const brd = part(asm, 'board', [0, 0, 0]);
  const shape = roundedRect(BW, BD, 2.5);
  mesh(brd, 'board_core', M.fr4, slab(shape, T - 0.1, { y0: 0.05, curveSegments: 6 }));
  mesh(brd, 'board_mask', mask, [slab(shape, 0.05, { y0: 0, curveSegments: 6 }), slab(shape, 0.05, { y0: T - 0.05, curveSegments: 6 })]);

  const padsTop = [];
  const padsBot = [];
  const jointsBot = [];
  const wetTop = [];
  const holes = [];
  const thtHole = (x, z) => {
    padsTop.push(ring(x, z, T));
    padsBot.push(ring(x, z, -0.05));
    jointsBot.push(bottomJoint(x, z));
    // смачивание сверху: тонкий мениск вокруг вывода
    wetTop.push(place(lathe([[0.95, 0], [0.7, 0.06], [0.45, 0.22], [0.31, 0.45], [0.0, 0.46]], 12), [x, T + 0.05, z]));
    void holes;
  };

  // шелкография — рамки посадочных мест и разделительная линия зон
  const silk = [];
  const frame = (cx, cz, w, d, lw = 0.25) => {
    silk.push(place(box(w, 0.03, lw), [cx, T + 0.015, cz - d / 2]), place(box(w, 0.03, lw), [cx, T + 0.015, cz + d / 2]));
    silk.push(place(box(lw, 0.03, d), [cx - w / 2, T + 0.015, cz]), place(box(lw, 0.03, d), [cx + w / 2, T + 0.015, cz]));
  };
  for (let k = 0; k < 13; k++) silk.push(place(box(0.3, 0.03, 1.4), [0, T + 0.015, -15.3 + k * 2.55]));

  /* ---------------- выводной монтаж ---------------- */
  const tht = part(asm, 'tht_parts', [0, 12, 0]);
  // DIP-8
  const DIP = [-13, -6];
  mesh(tht, 'dip8_body', M.epoxy, place(rbox(10.2, 3.3, 6.4, 0.35, 2), [DIP[0], T + 0.6 + 1.65, DIP[1]]));
  mesh(tht, 'dip8_mark', M.plasticBlack, place(cyl(0.6, 0.6, 0.06, 14), [DIP[0] - 3.8, T + 0.6 + 3.31, DIP[1] - 1.8]));
  const legs = [];
  for (let i = 0; i < 4; i++)
    for (const sz of [-1, 1]) {
      const x = DIP[0] - 3.81 + i * 2.54;
      const z = DIP[1] + sz * 3.81;
      const path = [
        [x, T + 0.6 + 1.6, DIP[1] + sz * 3.2],
        [x, T + 0.6 + 1.6, z - sz * 0.15],
        [x, T + 0.6 + 1.2, z],
        [x, T + 0.4, z],
        [x, -1.7, z],
      ];
      legs.push(sweep(path, [[-0.3, -0.12], [0.3, -0.12], [0.3, 0.12], [-0.3, 0.12]], new Vector3(1, 0, 0)));
      thtHole(x, z);
      void 0;
    }
  mesh(tht, 'dip8_leads', M.tin, legs);
  frame(DIP[0], DIP[1], 11.6, 9.6);
  // осевой резистор (без цветовой маркировки)
  const AX = [-13, 8];
  mesh(
    tht,
    'axial_body',
    M.ceramic,
    place(
      lathe([[0, -3.3], [0.9, -3.25], [1.25, -2.9], [1.25, -2.2], [1.05, -1.8], [1.05, 1.8], [1.25, 2.2], [1.25, 2.9], [0.9, 3.25], [0, 3.3]], 20),
      [AX[0], T + 1.6, AX[1]],
      [0, 0, 90],
    ),
  );
  const axLeads = [];
  for (const sx of [-1, 1]) {
    const x0 = AX[0] + sx * 3.2;
    const xh = AX[0] + sx * 5.08;
    axLeads.push(tube([[x0, T + 1.6, AX[1]], [xh - sx * 0.8, T + 1.6, AX[1]], [xh, T + 1.0, AX[1]], [xh, T - 0.4, AX[1]], [xh, -1.7, AX[1]]], 0.3, 20, 6, false, 0.2));
    thtHole(xh, AX[1]);
  }
  mesh(tht, 'axial_leads', M.tin, axLeads);
  frame(AX[0], AX[1], 12.5, 3.6);
  // радиальный конденсатор
  const RC = [-21.5, 12.5];
  mesh(tht, 'radial_can', capSleeve, place(lathe([[0, 0.4], [2.3, 0.4], [2.5, 0.7], [2.5, 6.3], [2.3, 6.6], [0, 6.6]], 28), [RC[0], T + 0.4, RC[1]]));
  mesh(tht, 'radial_top', M.steel, place(cyl(2.05, 2.05, 0.08, 28), [RC[0], T + 7.02, RC[1]]));
  const rcl = [];
  for (const sx of [-1, 1]) {
    rcl.push(place(cyl(0.25, 0.25, 2.9, 8), [RC[0] + sx * 1.25, T + 0.4 - 1.05, RC[1]]));
    thtHole(RC[0] + sx * 1.25, RC[1]);
  }
  mesh(tht, 'radial_leads', M.tin, rcl);
  silk.push(ring(RC[0], RC[1], T, 2.9, 3.15, 32));

  mesh(brd, 'tht_pads_top', M.enig, padsTop);
  mesh(brd, 'tht_pads_bottom', M.enig, padsBot);
  mesh(brd, 'tht_wetting_top', M.tin, wetTop);
  const bj = part(asm, 'tht_joints', [0, -8, 0]);
  mesh(bj, 'tht_bottom_fillets', M.tin, jointsBot);
  // Якорь — у вывода на лицевой стороне (галтель снизу из «паспорта» не видна).
  hotspot(bj, 'tht_joint', [DIP[0] - 3.81, 8 + T + 0.7, DIP[1] + 3.81], 'Выводной монтаж', 'Through-hole joint');

  /* ---------------- поверхностный монтаж ---------------- */
  const smd = part(asm, 'smd_parts', [0, 9, 0]);
  const smdPads = [];
  const smdFil = [];
  const chips = [];
  const terms = [];
  const CH = [];
  for (let k = 0; k < 3; k++) CH.push([7 + k * 6.6, -10]);
  for (const [cx, cz] of CH) {
    const L = 3.2;
    const W = 1.6;
    const H = 0.6;
    smdPads.push(place(box(1.6, 0.05, 1.9), [cx - 1.75, T + 0.025, cz]), place(box(1.6, 0.05, 1.9), [cx + 1.75, T + 0.025, cz]));
    chips.push(place(box(L - 0.8, H, W), [cx, T + 0.05 + H / 2, cz]));
    terms.push(place(rbox(0.42, H + 0.02, W + 0.02, 0.08, 1), [cx - L / 2 + 0.2, T + 0.05 + H / 2, cz]), place(rbox(0.42, H + 0.02, W + 0.02, 0.08, 1), [cx + L / 2 - 0.2, T + 0.05 + H / 2, cz]));
    // галтели к торцам (вогнутые)
    smdFil.push(place(fillet(0.95, H * 0.75, W), [cx + L / 2, T + 0.05, cz]));
    smdFil.push(place(fillet(0.95, H * 0.75, W), [cx - L / 2, T + 0.05, cz], [0, 180, 0]));
    frame(cx, cz, 6.0, 3.0, 0.2);
  }
  // корпус с выводами «крыло чайки» (8 выводов)
  const SO = [13.5, 6];
  chips.push(place(rbox(4.9, 1.45, 3.9, 0.2, 1), [SO[0], T + 0.15 + 0.72, SO[1]]));
  const gull = [];
  for (let i = 0; i < 4; i++)
    for (const sz of [-1, 1]) {
      const x = SO[0] - 1.905 + i * 1.27;
      const z0 = SO[1] + sz * 1.95;
      const path = [
        [x, T + 0.85, z0 - sz * 0.1],
        [x, T + 0.85, z0 + sz * 0.35],
        [x, T + 0.55, z0 + sz * 0.6],
        [x, T + 0.2, z0 + sz * 0.85],
        [x, T + 0.16, z0 + sz * 1.0],
        [x, T + 0.16, z0 + sz * 1.85],
      ];
      gull.push(sweep(path, [[-0.21, -0.1], [0.21, -0.1], [0.21, 0.1], [-0.21, 0.1]], new Vector3(1, 0, 0)));
      smdPads.push(place(box(0.6, 0.05, 1.9), [x, T + 0.025, z0 + sz * 1.3]));
      // галтель носка и пятки
      smdFil.push(place(fillet(0.35, 0.2, 0.42), [x, T + 0.05, z0 + sz * 1.85], [0, sz > 0 ? -90 : 90, 0]));
      smdFil.push(place(fillet(0.45, 0.32, 0.42), [x, T + 0.05, z0 + sz * 0.95], [0, sz > 0 ? 90 : -90, 0]));
    }
  frame(SO[0], SO[1], 7, 8.4, 0.2);
  mesh(brd, 'smd_pads', M.enig, smdPads);
  mesh(brd, 'smd_fillets', M.tin, smdFil);
  mesh(brd, 'silk_outlines', M.silk, silk);
  mesh(smd, 'smd_bodies', M.epoxy, chips);
  mesh(smd, 'smd_terminations', M.tin, terms);
  mesh(smd, 'gullwing_leads', M.tin, gull);
  hotspot(brd, 'smd_joint', [CH[0][0] + 2.1, T + 0.8, CH[0][1]], 'Поверхностный монтаж', 'SMD joint');
  hotspot(brd, 'gullwing', [SO[0] - 1.905, T + 0.6, SO[1] + 3.6], 'Выводы «крыло чайки»', 'Gull-wing leads');

  /* ---------------- паяльник (стилизованно) ---------------- */
  // касается правой галтели второго чип-компонента; ось жала — локальная −Y
  const touch = new Vector3(CH[1][0] + 1.6 + 0.35, T + 0.38, CH[1][1]);
  const iron = part(asm, 'iron', [10, 24, -8], touch.toArray());
  const ironBody = new Group();
  ironBody.name = 'iron_body';
  iron.add(ironBody);
  // наклон: ось паяльника идёт вверх-вправо-назад
  ironBody.rotation.set(-30 * DEG, 0, -32 * DEG, 'YXZ');
  ironBody.scale.setScalar(0.62);
  const axisPts = (r, y0) => r.map(([rr, yy]) => [rr, yy + y0]);
  mesh(ironBody, 'iron_tip', tipMat, lathe(axisPts([[0, 0], [0.35, 0.15], [0.55, 1.2], [1.1, 6], [1.6, 11], [1.75, 13], [1.75, 14]], 0), 28));
  mesh(ironBody, 'iron_tip_tinned', M.tin, lathe([[0, -0.02], [0.4, 0.12], [0.62, 1.4], [0.7, 2.2], [0, 2.2]], 20));
  mesh(ironBody, 'iron_heat_band', hotGlow, place(cyl(1.62, 1.62, 1.2, 28), [0, 9.8, 0]));
  mesh(ironBody, 'iron_sleeve', M.steel, lathe([[1.9, 14], [2.6, 14.6], [2.6, 34], [3.4, 35], [3.4, 37], [0, 37]], 32));
  mesh(ironBody, 'iron_collar', M.steelDark, lathe([[4.2, 37], [5.2, 37.6], [5.4, 40], [5.2, 42], [4.3, 42.6], [0, 42.6]], 32));
  const grip = lathe([[4.3, 42.6], [5.6, 44], [6.4, 48], [6.6, 58], [6.2, 72], [5.4, 82], [4.4, 86], [3.2, 88], [0, 88]], 36);
  mesh(ironBody, 'iron_grip', gripMat, grip);
  const rings = [];
  for (let k = 0; k < 5; k++) rings.push(place(cyl(6.72, 6.72, 0.9, 36, true), [0, 49 + k * 2.4, 0]));
  mesh(ironBody, 'iron_grip_rings', M.plasticBlack, rings);
  mesh(ironBody, 'iron_accent_ring', accentMat, place(cyl(6.5, 6.5, 1.6, 36, true), [0, 76, 0]));
  mesh(ironBody, 'iron_cable', M.plasticBlack, tube([[0, 87, 0], [0, 96, 0], [1, 104, 0.5]], 2.2, 16, 10));
  hotspot(iron, 'iron_tip', [0, 0, 0], 'Жало паяльника', 'Soldering iron tip');

  /* ---------------- пруток припоя ---------------- */
  const wire = part(asm, 'solder_wire', [-4, 10, 8]);
  const wp = [
    [touch.x + 0.2, T + 0.75, touch.z + 1.1],
    [touch.x - 0.5, T + 3.5, touch.z + 2.6],
    [touch.x - 1.8, T + 8.5, touch.z + 4.8],
    [touch.x - 4.5, T + 14, touch.z + 7],
    [touch.x - 9, T + 19, touch.z + 8.5],
  ];
  mesh(wire, 'solder_wire_strand', M.tin, tube(wp, 0.45, 48, 8));

  return (assembly) => {
    const ir = assembly.getObjectByName('part_iron');
    const sw = assembly.getObjectByName('part_solder_wire');
    const away = ir.userData.explode.map((v) => v * 0.45);
    const wAway = sw.userData.explode.map((v) => v * 0.35);
    const z = [0, 0, 0];
    return [
      new AnimationClip('iron_touch', 4.4, [
        posTrack(ir, [
          [0, away],
          [0.9, [away[0] * 0.08, away[1] * 0.08, away[2] * 0.08]],
          [1.1, z],
          [2.5, z],
          [3.4, away],
          [4.4, away],
        ]),
        posTrack(sw, [
          [0, wAway],
          [1.1, wAway],
          [1.6, z],
          [2.2, z],
          [2.7, wAway],
          [4.4, wAway],
        ]),
      ]),
    ];
  };
}

await exportShowcase({
  slug: 'soldering-guide-ipc-a-610d',
  out: process.argv.includes('--out') ? resolve(process.argv[process.argv.indexOf('--out') + 1]) : OUT,
  meta: {
    title: { ru: 'Методичка и лабораторная по пайке — временная витрина', en: 'Soldering guide and lab — temporary showcase' },
    clips: { explode: 'взрыв-схема 0→1 с', iron_touch: 'паяльник подводится к соединению, подаётся припой, отвод; цикл 4,4 с' },
  },
  build,
});
