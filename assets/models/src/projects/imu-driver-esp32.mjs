/* global process */
/**
 * Временная 3D-витрина «Драйвер IMU для ESP32» → assets/models/projects/imu-driver-esp32.glb
 *   node assets/models/src/projects/imu-driver-esp32.mjs
 *
 * Стилизованная отладочная плата (модуль под экраном, USB, кнопки, штыревые
 * ряды) + плата инерциального модуля, связанные четырьмя проводами; над
 * датчиком — гизмо осей X/Y/Z (стрелки ускорений и дуги поворотов).
 * Без марок, надписей и характеристик. Размеры условные, мм.
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationClip } from 'three';
import {
  baseMaterials,
  pcbMask,
  led,
  place,
  box,
  rbox,
  cyl,
  lathe,
  sphere,
  torus,
  slab,
  roundedRect,
  tube,
  mesh,
  part,
  hotspot,
  rotTrack,
  exportShowcase,
  Color,
} from './kit-5b.mjs';
import { MeshStandardMaterial, Group, Object3D } from 'three';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../projects/imu-driver-esp32.glb');

const M = baseMaterials();
const maskDev = pcbMask('graphite', '#22262D');
const maskImu = pcbMask('cobalt', '#2347C4');
const maskModule = pcbMask('ink', '#15191F');
const trace = new MeshStandardMaterial({ name: 'pcb_trace_under_mask', color: new Color('#3A414B'), roughness: 0.35, metalness: 0.3 });
const ledAccent = led('accent', '#FF2E6A', 3);
const axisMat = (n, hex) =>
  new MeshStandardMaterial({ name: `axis_${n}`, color: new Color(hex), emissive: new Color(hex), emissiveIntensity: 1.4, roughness: 0.35, metalness: 0 });
const AX = { x: axisMat('x', '#FF4458'), y: axisMat('y', '#2FE08A'), z: axisMat('z', '#3F86FF') };
const axisCore = new MeshStandardMaterial({ name: 'axis_origin', color: new Color('#F4F6F8'), emissive: new Color('#FFFFFF'), emissiveIntensity: 0.6, roughness: 0.3, metalness: 0 });
const wireMat = (n, hex) => new MeshStandardMaterial({ name: `plastic_wire_${n}`, color: new Color(hex), roughness: 0.45, metalness: 0 });
const WIRES = [wireMat('white', '#EEF1F3'), wireMat('graphite', '#2A2F37'), wireMat('accent', '#CC1F5A'), wireMat('cobalt', '#2F6BFF')];

/* Плата: сердцевина FR4 + маска сверху и снизу. Контур в плоскости XZ. */
function board(parent, name, w, d, t, r, mask, pos) {
  const core = slab(roundedRect(w - 0.02, d - 0.02, r), t - 0.1, { y0: 0.05, curveSegments: 6 });
  const skins = [slab(roundedRect(w, d, r), 0.05, { y0: 0, curveSegments: 6 }), slab(roundedRect(w, d, r), 0.05, { y0: t - 0.05, curveSegments: 6 })];
  for (const g of [core, ...skins]) g.translate(...pos);
  mesh(parent, `${name}_core`, M.fr4, core);
  mesh(parent, `${name}_mask`, mask, skins);
}

/* Площадка со сквозным отверстием и пропаянным штырём (вид сверху). */
function thtPadGeos(x, y, z, withPin = true) {
  const ring = place(lathe([[0.45, 0], [0.85, 0], [0.85, 0.05], [0.45, 0.05], [0.45, 0]], 8), [x, y, z]);
  const fillet = withPin
    ? place(
        lathe(
          [
            [0.82, 0],
            [0.62, 0.08],
            [0.48, 0.22],
            [0.4, 0.45],
            [0.36, 0.7],
            [0.0, 0.72],
          ],
          8,
        ),
        [x, y + 0.05, z],
      )
    : null;
  const hole = withPin ? null : place(cyl(0.45, 0.45, 0.02, 10), [x, y + 0.01, z]);
  return { ring, fillet, hole };
}

/* Штыревой ряд снизу: пластиковая планка + штыри. */
function headerBelow(n, x, z0, pitch, yBottom, axis = 'z') {
  const plastic = [];
  const pins = [];
  for (let i = 0; i < n; i++) {
    const c = z0 + i * pitch;
    const [px, pz] = axis === 'z' ? [x, c] : [c, x];
    plastic.push(place(box(2.5, 2.5, 2.5), [px, yBottom - 1.25, pz]));
    pins.push(place(box(0.64, 8.6, 0.64), [px, yBottom - 4.3 + 0.9, pz]));
    pins.push(place(cyl(0.18, 0.32, 0.4, 6), [px, yBottom - 8.6 + 0.9 - 0.2, pz], [180, 0, 0]));
  }
  return { plastic, pins };
}

function smd(list, matList, x, y, z, w, d, h, rotY = 0) {
  // корпус + луженые торцы (резистор/конденсатор)
  const body = place(box(w * 0.7, h, d), [0, h / 2, 0]);
  const e1 = place(box(w * 0.15, h * 1.02, d * 1.02), [-w * 0.425, h / 2, 0]);
  const e2 = place(box(w * 0.15, h * 1.02, d * 1.02), [w * 0.425, h / 2, 0]);
  for (const g of [body, e1, e2]) place(g, [x, y, z], [0, rotY, 0]);
  list.body.push(body);
  list.ends.push(e1, e2);
  void matList;
}

function build(asm) {
  /* ---------------- отладочная плата ---------------- */
  const DEV = [-24, 0, 0];
  const T = 1.6;
  const dev = part(asm, 'devboard', [0, 0, 0]);
  board(dev, 'devboard', 26, 52, T, 1.2, maskDev, DEV);

  // площадки двух рядов (15 × 2) с пропаянными штырями
  const rings = [];
  const fillets = [];
  const pitch = 2.54;
  const rowX = [DEV[0] - 11.43, DEV[0] + 11.43];
  for (const x of rowX)
    for (let i = 0; i < 15; i++) {
      const p = thtPadGeos(x, T, -17.78 + i * pitch);
      rings.push(p.ring);
      fillets.push(p.fillet);
    }
  // крепёжные отверстия
  const holes = [];
  for (const [x, z] of [[-9.5, -21.5], [9.5, -21.5], [-9.5, 23.5], [9.5, 23.5]]) {
    rings.push(place(lathe([[0.72, 0], [1.3, 0], [1.3, 0.05], [0.72, 0.05], [0.72, 0]], 14), [DEV[0] + x, T, z]));
    holes.push(place(cyl(0.72, 0.72, 0.02, 12), [DEV[0] + x, T + 0.012, z]));
  }
  mesh(dev, 'devboard_pads', M.enig, rings);
  mesh(dev, 'devboard_solder', M.tin, fillets);
  mesh(dev, 'devboard_holes', M.plasticBlack, holes);

  // дорожки под маской (немного, только связи компонентов)
  const tr = [];
  const seg = (x1, z1, x2, z2, w = 0.3) => {
    const dx = x2 - x1;
    const dz = z2 - z1;
    const L = Math.hypot(dx, dz);
    tr.push(place(box(L, 0.03, w), [(x1 + x2) / 2, T + 0.015, (z1 + z2) / 2], [0, (-Math.atan2(dz, dx) * 180) / Math.PI, 0]));
  };
  const X = (x) => DEV[0] + x;
  seg(X(-4), 13, X(-4), 4);
  seg(X(-2), 13, X(-2), 6);
  seg(X(0), 13, X(0), 2);
  seg(X(6), 17, X(6), 6);
  seg(X(6), 6, X(2.5), 2.5);
  seg(X(-4), 4, X(-7.5), 0.5);
  seg(X(3.5), 19, X(-2), 19, 0.45);
  seg(X(-2), 19, X(-4), 16, 0.45);
  mesh(dev, 'devboard_traces', trace, tr);

  // USB-разъём на торце +Z
  const usbShell = place(rbox(9, 3.2, 7.4, 1.1, 2), [X(0), T + 1.6, 23.3]);
  const usbFeet = [place(box(1.2, 0.8, 2), [X(-4.9), T + 0.4, 21.6]), place(box(1.2, 0.8, 2), [X(4.9), T + 0.4, 21.6])];
  mesh(dev, 'usb_shell', M.steel, [usbShell, ...usbFeet]);
  mesh(dev, 'usb_mouth', M.plasticBlack, place(rbox(7.4, 1.9, 0.6, 0.6, 1), [X(0), T + 1.6, 26.85]));

  // кнопки
  const btnBase = [];
  const btnCap = [];
  for (const x of [-8, 8]) {
    btnBase.push(place(rbox(4.2, 1.5, 3.2, 0.3, 1), [X(x), T + 0.75, 20.5]));
    btnCap.push(place(cyl(0.85, 0.95, 0.7, 14), [X(x), T + 1.85, 20.5]));
  }
  mesh(dev, 'buttons_base', M.steelDark, btnBase);
  mesh(dev, 'buttons_cap', M.plasticBlack, btnCap);

  // стабилизатор (SOT-223), мост USB (QFN), светодиод, пассивы
  mesh(dev, 'ic_regulator', M.epoxy, place(rbox(6.5, 1.6, 3.5, 0.15, 1), [X(6), T + 0.8, 14]));
  const regLegs = [place(box(3, 0.2, 1.2), [X(6), T + 0.1, 16.3])];
  for (const dx of [-2.3, 0, 2.3]) regLegs.push(place(box(0.7, 0.2, 1.4), [X(6 + dx), T + 0.1, 11.6]));
  mesh(dev, 'ic_regulator_leads', M.tin, regLegs);
  mesh(dev, 'ic_bridge', M.epoxy, place(rbox(4, 0.9, 4, 0.12, 1), [X(-3), T + 0.45, 14]));
  const bridgePads = [];
  for (let i = 0; i < 6; i++) {
    const o = -1.6 + i * 0.64;
    bridgePads.push(place(box(0.3, 0.12, 0.5), [X(-3 + o), T + 0.06, 16.1]), place(box(0.3, 0.12, 0.5), [X(-3 + o), T + 0.06, 11.9]));
  }
  mesh(dev, 'ic_bridge_pads', M.tin, bridgePads);
  mesh(dev, 'led_status', ledAccent, place(rbox(1.6, 0.55, 0.8, 0.1, 1), [X(-7), T + 0.28, 9]));
  const L = { body: [], ends: [] };
  for (const [x, z, r] of [[-7, 12, 0], [-7, 6, 0], [2.5, 7, 90], [4, 7, 90], [8, 9, 0], [8, 5, 0], [-1, 9, 0], [1.5, 10.5, 90]])
    smd(L, null, X(x), T, z, 1.6, 0.8, 0.5, r);
  mesh(dev, 'passives_body', M.ceramic, L.body);
  mesh(dev, 'passives_ends', M.tin, L.ends);


  /* ---------------- штыревые ряды снизу ---------------- */
  const hdr = part(asm, 'headers', [0, -12, 0]);
  const hp = [];
  const hpins = [];
  for (const x of rowX) {
    const h = headerBelow(15, x, -17.78, pitch, 0);
    hp.push(...h.plastic);
    hpins.push(...h.pins);
  }
  mesh(hdr, 'headers_plastic', M.plasticBlack, hp);
  mesh(hdr, 'headers_pins', M.enig, hpins);

  /* ---------------- модуль с экраном ---------------- */
  const mod = part(asm, 'module', [0, 6, 0]);
  const MZ = -13.75;
  const modShape = roundedRect(18, 25.5, 0.4);
  const modPcb = slab(modShape, 0.8, { y0: T, curveSegments: 3 });
  modPcb.translate(X(0), 0, MZ);
  mesh(mod, 'module_pcb', maskModule, modPcb);
  // полубоковые контакты по трём сторонам
  const cast = [];
  for (let i = 0; i < 14; i++) {
    const z = MZ - 4.6 + i * 1.27;
    if (z > -1.4) continue;
    cast.push(place(box(0.5, 0.82, 0.9), [X(-9), T + 0.4, z]), place(box(0.5, 0.82, 0.9), [X(9), T + 0.4, z]));
  }
  for (let i = 0; i < 10; i++) cast.push(place(box(0.9, 0.82, 0.5), [X(-5.7 + i * 1.27), T + 0.4, -1.0]));
  mesh(mod, 'module_castellations', M.enig, cast);
  // меандр антенны (под маской, без надписей)
  const ant = [];
  const ay = T + 0.8 + 0.02;
  let zA = -25.2;
  for (let k = 0; k < 5; k++) {
    ant.push(place(box(13, 0.04, 0.5), [X(0), ay, zA]));
    const side = k % 2 === 0 ? 6.25 : -6.25;
    if (k < 4) ant.push(place(box(0.5, 0.04, 1.4), [X(side), ay, zA + 0.7]));
    zA += 1.4;
  }
  mesh(mod, 'module_antenna', trace, ant);
  // начинка под экраном
  mesh(mod, 'module_soc', M.epoxy, place(rbox(5, 0.85, 5, 0.12, 1), [X(-1.5), T + 0.8 + 0.42, -9.5]));
  mesh(mod, 'module_crystal', M.steel, place(rbox(2.5, 0.7, 2, 0.15, 1), [X(4), T + 0.8 + 0.35, -13]));
  const mp = { body: [], ends: [] };
  for (const [x, z] of [[4, -7], [4, -5], [-6, -12], [-6, -6], [2, -15], [-2, -15]]) smd(mp, null, X(x), T + 0.8, z, 1.0, 0.5, 0.45, 0);
  mesh(mod, 'module_passives', M.ceramic, mp.body);
  mesh(mod, 'module_passive_ends', M.tin, mp.ends);
  hotspot(mod, 'module', [X(-1.5), T + 3.6, -9.5], 'Микроконтроллер', 'Microcontroller');

  const shield = part(asm, 'shield', [0, 16, 0]);
  const sh = [place(rbox(16.4, 2.5, 17.6, 0.5, 2), [X(0), T + 0.8 + 1.25, -9.9])];
  mesh(shield, 'module_shield', M.steel, sh);

  /* ---------------- плата инерциального модуля ---------------- */
  const IMU = [22, 0, 2];
  const imu = part(asm, 'imu', [10, 7, 0]);
  const IT = 1.2;
  board(imu, 'imu_board', 18, 14, IT, 1.0, maskImu, IMU);
  const ir = [];
  const ifl = [];
  const ih = [];
  const padX = IMU[0] - 9 + 1.6;
  const imuPadZ = [];
  for (let i = 0; i < 6; i++) {
    const z = IMU[2] - 6.35 + i * 2.54;
    imuPadZ.push(z);
    const p = thtPadGeos(padX, IT, z);
    ir.push(p.ring);
    ifl.push(p.fillet);
  }
  for (const z of [IMU[2] - 4.6, IMU[2] + 4.6]) {
    const p = thtPadGeos(IMU[0] + 6.4, IT, z, false);
    ir.push(p.ring);
    ih.push(place(cyl(0.45, 0.45, 0.02, 10), [IMU[0] + 6.4, IT + 0.01, z]));
  }
  mesh(imu, 'imu_pads', M.enig, ir);
  mesh(imu, 'imu_solder', M.tin, ifl);
  mesh(imu, 'imu_holes', M.plasticBlack, ih);
  const ihb = headerBelow(6, padX, IMU[2] - 6.35, 2.54, 0);
  mesh(imu, 'imu_header_plastic', M.plasticBlack, ihb.plastic);
  mesh(imu, 'imu_header_pins', M.enig, ihb.pins);
  // датчик (QFN) + пассивы
  const CHIP = [IMU[0] + 1.5, IT, IMU[2]];
  mesh(imu, 'imu_sensor', M.epoxy, place(rbox(3, 0.9, 3, 0.1, 1), [CHIP[0], IT + 0.45, CHIP[2]]));
  const qp = [];
  for (let i = 0; i < 4; i++) {
    const o = -1.05 + i * 0.7;
    qp.push(
      place(box(0.25, 0.1, 0.4), [CHIP[0] + o, IT + 0.05, CHIP[2] - 1.65]),
      place(box(0.25, 0.1, 0.4), [CHIP[0] + o, IT + 0.05, CHIP[2] + 1.65]),
      place(box(0.4, 0.1, 0.25), [CHIP[0] - 1.65, IT + 0.05, CHIP[2] + o]),
      place(box(0.4, 0.1, 0.25), [CHIP[0] + 1.65, IT + 0.05, CHIP[2] + o]),
    );
  }
  mesh(imu, 'imu_sensor_pads', M.tin, qp);
  const ip = { body: [], ends: [] };
  for (const [x, z, r] of [[-3.2, -3.5, 90], [-3.2, 3.5, 90], [5.2, 0, 0], [1.5, -4.6, 0]]) smd(ip, null, IMU[0] + x, IT, IMU[2] + z, 1.0, 0.5, 0.45, r);
  mesh(imu, 'imu_passives', M.ceramic, ip.body);
  mesh(imu, 'imu_passive_ends', M.tin, ip.ends);
  const itr = [];
  for (let i = 0; i < 4; i++) {
    const z = imuPadZ[i + 1];
    itr.push(place(box(CHIP[0] - 1.6 - padX - 0.9, 0.03, 0.25), [(padX + 0.9 + CHIP[0] - 1.6) / 2, IT + 0.015, z]));
  }
  mesh(imu, 'imu_traces', trace, itr);
  hotspot(imu, 'imu', [CHIP[0], IT + 1.2, CHIP[2] + 3], 'Датчик IMU', 'IMU sensor');

  /* ---------------- провода (шина) ---------------- */
  const wires = part(asm, 'wires', [4, 9, 0]);
  const devPadZ = [-17.78 + 6 * pitch, -17.78 + 7 * pitch, -17.78 + 8 * pitch, -17.78 + 9 * pitch];
  for (let i = 0; i < 4; i++) {
    const x1 = rowX[1];
    const z1 = devPadZ[i];
    const x2 = padX;
    const z2 = imuPadZ[i + 1];
    const y0 = T + 0.75;
    const yI = IT + 0.75;
    const h = 7 + i * 1.3;
    const pts = [
      [x1, y0, z1],
      [x1 + 0.6, y0 + 3, z1],
      [x1 + 5, y0 + h, z1 + (z2 - z1) * 0.2],
      [(x1 + x2) / 2, y0 + h + 2.2, (z1 + z2) / 2],
      [x2 - 5, yI + h - 1, z2 - (z2 - z1) * 0.2],
      [x2 - 0.6, yI + 3, z2],
      [x2, yI, z2],
    ];
    mesh(wires, `wire_${i}`, WIRES[i], tube(pts, 0.55, 56, 6));
  }
  hotspot(wires, 'bus', [(rowX[1] + padX) / 2, T + 13.5, (devPadZ[1] + imuPadZ[2]) / 2], 'Линии связи', 'Bus wires');

  /* ---------------- гизмо осей ---------------- */
  const axes = part(asm, 'axes', [10, 22, 0], [CHIP[0], IT + 0.9, CHIP[2]]);
  const LEN = 20;
  mesh(axes, 'axis_origin_ball', axisCore, sphere(1.1, 16, 10));
  const arrow = (dir) => {
    const shaft = place(cyl(0.42, 0.42, LEN - 3.6, 12), [0, (LEN - 3.6) / 2 + 1, 0]);
    const head = place(cyl(0, 1.35, 3.6, 16), [0, LEN - 1.8 + 1, 0]);
    const rot = dir === 'x' ? [0, 0, -90] : dir === 'z' ? [90, 0, 0] : [0, 0, 0];
    return [place(shaft, [0, 0, 0], rot), place(head, [0, 0, 0], rot)];
  };
  for (const a of ['x', 'y', 'z']) mesh(axes, `axis_${a}_arrow`, AX[a], arrow(a));
  // дуги поворотов (гироскоп) — отдельные узлы, чтобы вращаться в клипе
  const arcNodes = {};
  for (const a of ['x', 'y', 'z']) {
    const ring = torus(4.2, 0.28, 6, 36, Math.PI * 1.5);
    const tip = place(cyl(0, 0.85, 2.2, 10), [4.2, -0.8, 0], [0, 0, 0]);
    const g = [ring, tip];
    // кольцо лежит в XY; ось кольца = +Z → разворачиваем к оси a
    const rot = a === 'x' ? [0, 90, 0] : a === 'y' ? [-90, 0, 0] : [0, 0, 0];
    const node = new Group();
    node.name = `axis_${a}_gyro`;
    axes.add(node);
    mesh(node, `axis_${a}_gyro_arc`, AX[a], g.map((x) => place(x, [0, 0, 0], rot)));
    const along = LEN * 0.62;
    node.position.set(a === 'x' ? along : 0, a === 'y' ? along : 0, a === 'z' ? along : 0);
    arcNodes[a] = node;
  }
  hotspot(axes, 'axes', [0, LEN * 0.55, 0], 'Оси X, Y, Z', 'X, Y, Z axes');
  // якоря букв осей (не hotspot): сайт ставит к ним «X», «Y», «Z»
  for (const [a, p] of [['x', [LEN + 2.5, 0, 0]], ['y', [0, LEN + 2.5, 0]], ['z', [0, 0, LEN + 2.5]]]) {
    const o = new Object3D();
    o.name = `axis_label_${a}`;
    o.position.set(...p);
    o.userData.text = a.toUpperCase();
    axes.add(o);
  }

  return (assembly) => {
    // tilt: плавное покачивание всей сборки (оси следуют за платой) + дуги вращаются
    const tilt = [
      rotTrack(assembly, [
        [0, [0, 0, 0]],
        [1.5, [9, 0, -6]],
        [3, [0, 0, 0]],
        [4.5, [-7, 0, 8]],
        [6, [0, 0, 0]],
      ]),
    ];
    for (const [a, axis] of [['x', [1, 0, 0]], ['y', [0, 1, 0]], ['z', [0, 0, 1]]]) {
      const node = arcNodes[a];
      const keys = [];
      for (let k = 0; k <= 4; k++) keys.push([k * 1.5, axis.map((v) => v * 90 * k)]);
      tilt.push(rotTrack(node, keys));
    }
    return [new AnimationClip('tilt', 6, tilt)];
  };
}

const r = await exportShowcase({
  slug: 'imu-driver-esp32',
  out: process.argv.includes('--out') ? resolve(process.argv[process.argv.indexOf('--out') + 1]) : OUT,
  meta: {
    title: { ru: 'Драйвер IMU для ESP32 — временная витрина', en: 'IMU driver for ESP32 — temporary showcase' },
    clips: { explode: 'взрыв-схема 0→1 с', tilt: 'покачивание сборки, вращение дуг осей, цикл 6 с' },
  },
  build,
});
void r;
