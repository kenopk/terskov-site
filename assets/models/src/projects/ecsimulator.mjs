/**
 * Временная 3D-витрина «Симулятор электронных схем»: монитор с окном
 * программы (схема, панель инструментов, осциллограмма) и объёмные
 * компоненты, «вылетающие» из схемы. Иллюстрация: без логотипов, надписей
 * и чужих элементов интерфейса; слои интерфейса — отдельные узлы.
 *   node assets/models/src/projects/ecsimulator.mjs [--out file.glb]
 */
import { AnimationClip, Group } from 'three';
import { Batch, hotspot, part, slab, quad, disc, flatRing, lathe, tube, box, cyl, rectFrame } from './lib/parts.mjs';
import { exportShowcase, posTrack, rotTrack } from './lib/export.mjs';
import { outPath, isMain } from './lib/cli.mjs';

export const SLUG = 'ecsimulator';
const DEG = Math.PI / 180;

/** Линия интерфейса: ломаная из плоских полос (лицо +Y). */
function uiLine(b, m, pts, w = 0.7, y = 0) {
  for (let k = 0; k < pts.length - 1; k++) {
    const [x0, z0] = pts[k];
    const [x1, z1] = pts[k + 1];
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-4) continue;
    b.add(m, quad(len + w, w), { pos: [(x0 + x1) / 2, y, (z0 + z1) / 2], rot: [0, Math.atan2(-(z1 - z0), x1 - x0), 0] });
  }
}

function screenLayers() {
  // Всё «лёжа» в плоскости XZ (верх окна −Z), монитор ставится X +90°.
  const win = part('ui_window', [0, 3.95, -2]);
  const wb = new Batch();
  wb.add('screen_panel', slab(128, 0.3, 80, { r: 3, curve: 6 }));
  wb.add('screen_bar', slab(128, 0.32, 7, { r: 1, curve: 4 }), { pos: [0, 0.02, -36.5] });
  ['led_accent', 'screen_glow_dim', 'screen_glow_dim'].forEach((m, i) => wb.add(m, disc(1.1, 14), { pos: [-58 + i * 4, 0.2, -36.5] }));
  for (let i = 0; i < 7; i++) wb.add('screen_bar', slab(6, 0.2, 6, { r: 1.2, curve: 4 }), { pos: [-58, 0.25, -26 + i * 8] });
  for (let i = 0; i < 7; i++) wb.add('screen_glow_dim', quad(2.6, 2.6), { pos: [-58, 0.37, -26 + i * 8] });
  // Сетка-точки холста.
  for (let i = 0; i < 16; i++) for (let j = 0; j < 9; j++) wb.add('screen_bar', disc(0.28, 4), { pos: [-44 + i * 6, 0.17, -28 + j * 6] });
  wb.build('ui_window', win);
  win.userData.explode = [0, 6, 0];

  // Схема: источник, резистор, конденсатор, диод, земля, узлы.
  const sch = part('ui_schematic', [0, 4.45, -2]);
  const sb = new Batch();
  const G = 'screen_glow';
  uiLine(sb, G, [[-36, -18], [-10, -18]]);
  uiLine(sb, G, [[-10, -18], [-8, -22], [-5, -14], [-2, -22], [1, -14], [4, -22], [6, -18]]); // резистор
  uiLine(sb, G, [[6, -18], [30, -18], [30, -6]]);
  uiLine(sb, G, [[24, -6], [36, -6]]); // конденсатор
  uiLine(sb, G, [[24, -2], [36, -2]]);
  uiLine(sb, G, [[30, -2], [30, 10]]);
  uiLine(sb, G, [[30, 10], [10, 10]]);
  uiLine(sb, G, [[10, 4], [10, 16]]); // диод: черта
  uiLine(sb, G, [[10, 10], [0, 4], [0, 16], [10, 10]]); // треугольник
  uiLine(sb, G, [[0, 10], [-36, 10], [-36, 2]]);
  uiLine(sb, G, [[-36, -18], [-36, -10]]);
  sb.add(G, flatRing(5.2, 5.9, 32), { pos: [-36, 0, -4] }); // источник
  uiLine(sb, G, [[-36, -7.5], [-36, -5]]);
  uiLine(sb, G, [[-37.3, -6.2], [-34.7, -6.2]]);
  uiLine(sb, G, [[-37.3, -1.5], [-34.7, -1.5]]);
  uiLine(sb, G, [[-20, 10], [-20, 18]]); // земля
  uiLine(sb, G, [[-25, 18], [-15, 18]]);
  uiLine(sb, G, [[-23, 21], [-17, 21]]);
  uiLine(sb, G, [[-21, 24], [-19, 24]]);
  for (const [x, z] of [[-36, -18], [30, -18], [30, 10], [-20, 10], [-36, 10]]) sb.add('screen_glow_accent', disc(1.3, 12), { pos: [x, 0.05, z] });
  sb.build('ui_schematic', sch);
  sch.userData.explode = [0, 16, 0];
  hotspot(sch, 'schematic', [0, 0.5, -2], { ru: 'схема', en: 'circuit' });

  // Осциллограмма: рамка, сетка, синусоида.
  const scope = part('ui_scope', [38, 4.8, 20]);
  const cb = new Batch();
  cb.add('screen_bar', slab(40, 0.3, 26, { r: 2, curve: 4 }));
  for (let i = 1; i < 4; i++) cb.add('screen_glow_dim', quad(38, 0.2), { pos: [0, 0.17, -13 + i * 6.5] });
  for (let i = 1; i < 6; i++) cb.add('screen_glow_dim', quad(0.2, 24), { pos: [-20 + i * 6.66, 0.17, 0] });
  const wave = Array.from({ length: 41 }, (_, k) => [-18 + k * 0.9, -8 * Math.sin(k * 0.31) * Math.exp(-k * 0.02)]);
  uiLine(cb, 'screen_glow_accent', wave, 0.8, 0.22);
  cb.build('ui_scope', scope);
  scope.userData.explode = [6, 22, 4];
  hotspot(scope, 'scope', [0, 0.5, 0], { ru: 'осциллограмма', en: 'waveform' });
  return [win, sch, scope];
}

function monitor() {
  const mon = new Group();
  mon.name = 'monitor';
  mon.position.set(0, 72, 0);
  mon.rotation.x = 90 * DEG;
  const frame = part('display_frame');
  const fb = new Batch();
  fb.add('plastic_graphite', slab(160, 7, 100, { r: 5, bevel: 1.6, seg: 2, curve: 8 }));
  fb.add('screen_black', slab(154, 0.6, 90, { r: 2.5, curve: 6 }), { pos: [0, 3.4, -2] });
  fb.add('plastic_accent', box(40, 0.4, 0.8), { pos: [0, 3.6, 48.6] });
  fb.add('metal_dark', slab(60, 4, 40, { r: 6, bevel: 1, curve: 6 }), { pos: [0, -5, 0] });
  // Светлые акценты (отчёт QA 3, П2-5): полированная кромка лицевой рамки, светлая
  // тыльная крышка со стальным кольцом крепления и тонкая полоса подсветки по
  // периметру тыла — монитор читается на тёмном фоне и при развороте спиной.
  fb.add('metal_steel', rectFrame(160.8, 100.8, 5.4, 1.1, 1.0, 8), { pos: [0, 2.9, 0] });
  fb.add('plastic_white', slab(118, 0.8, 70, { r: 8, bevel: 0.3, curve: 8 }), { pos: [0, -3.75, 0] });
  fb.add('metal_steel', rectFrame(64, 44, 7, 1.0, 0.6, 8), { pos: [0, -7.1, 0] });
  fb.add('screen_glow_dim', rectFrame(150, 90, 4.5, 0.9, 0.3, 8), { pos: [0, -3.62, 0] });
  fb.add('led_cyan', slab(10, 0.6, 1.2, { r: 0.5, curve: 4 }), { pos: [56, 3.7, 48.4] });
  fb.build('display_frame', frame);
  mon.add(frame, ...screenLayers());
  hotspot(frame, 'monitor', [70, 4, 40], { ru: 'окно программы', en: 'app window' });
  return mon;
}

function stand() {
  const s = part('stand', [0, 0, -8]);
  const b = new Batch();
  b.add('metal_steel', slab(80, 3, 44, { r: 18, bevel: 1.2, seg: 2, curve: 10 }), { pos: [0, 1.5, 0] });
  b.add('metal_steel', slab(14, 52, 6, { r: 3, bevel: 1.2, seg: 2, curve: 6 }), { pos: [0, 27, -4] });
  b.build('stand', s);
  s.userData.explode = [0, -10, -6];
  return s;
}

/** Объёмные компоненты (увеличенные, как иконки). */
function components() {
  const out = [];
  // Резистор: корпус-«гантель» с полосами, выводы.
  const r = part('component_resistor', [-52, 58, 46]);
  r.rotation.set(0, 0, 18 * DEG);
  const rb = new Batch();
  const body = lathe([[0, -13], [3.6, -13], [4.6, -11.5], [4.6, -7], [3.9, -5.5], [3.9, 5.5], [4.6, 7], [4.6, 11.5], [3.6, 13], [0, 13]], 24);
  body.rotateZ(90 * DEG);
  rb.add('plastic_ivory', body);
  [['plastic_accent', -7], ['ic_epoxy', -2.5], ['plastic_accent', 2], ['pad_enig', 8]].forEach(([m, x]) => {
    const band = cyl(4.05, 1.6, 24);
    band.rotateZ(90 * DEG);
    rb.add(m, band, { pos: [x, 0, 0] });
  });
  rb.add('metal_steel', tube([[-13, 0, 0], [-22, 0, 0], [-26, -4, 0], [-26, -14, 0]], 0.55, 20, 6));
  rb.add('metal_steel', tube([[13, 0, 0], [22, 0, 0], [26, -4, 0], [26, -14, 0]], 0.55, 20, 6));
  rb.build('component_resistor', r);
  r.userData.explode = [-18, 10, 16];
  out.push(r);
  // Конденсатор (банка): гильза, крышка, кольцо.
  const c = part('component_capacitor', [58, 40, 40]);
  c.rotation.set(-12 * DEG, 0, -14 * DEG);
  const cb = new Batch();
  cb.add('plastic_graphite', lathe([[0, 0], [7, 0], [7.4, 0.6], [7.4, 19], [7, 20], [0, 20]], 32));
  cb.add('plastic_accent', cyl(7.45, 3, 32), { pos: [0, 15, 0] });
  cb.add('metal_steel', cyl(6.7, 0.4, 32), { pos: [0, 20.1, 0] });
  cb.add('metal_dark', box(9, 0.2, 0.6), { pos: [0, 20.35, 0] });
  cb.add('metal_dark', box(0.6, 0.2, 9), { pos: [0, 20.35, 0] });
  for (const x of [-2.5, 2.5]) cb.add('metal_steel', cyl(0.5, 12, 8), { pos: [x, -6, 0] });
  cb.build('component_capacitor', c);
  c.userData.explode = [18, 6, 16];
  out.push(c);
  // Светодиод: купол со свечением, ободок, выводы.
  const l = part('component_led', [42, 98, 34]);
  l.rotation.set(20 * DEG, 0, 22 * DEG);
  const lb = new Batch();
  lb.add('led_accent', lathe([[0, 12], [3, 11.6], [5, 9.5], [5, 1.2], [5.8, 1.2], [5.8, 0], [0, 0]], 28));
  for (const x of [-1.3, 1.3]) lb.add('metal_steel', cyl(0.45, 12, 8), { pos: [x, -6, 0] });
  lb.build('component_led', l);
  l.userData.explode = [12, 14, 14];
  out.push(l);
  // Микросхема в корпусе с выводами в два ряда.
  const m = part('component_chip', [-40, 104, 30]);
  m.rotation.set(28 * DEG, -20 * DEG, -10 * DEG);
  const mb = new Batch();
  mb.add('ic_epoxy', slab(20, 6, 10, { r: 0.6, bevel: 0.6, seg: 2, curve: 3 }));
  mb.add('ic_mark', disc(1, 12), { pos: [-7.5, 3.01, -2.8] });
  for (let i = 0; i < 4; i++)
    for (const s of [-1, 1]) {
      mb.add('metal_steel', box(1.2, 0.5, 2.2), { pos: [-7.5 + i * 5, -1.5, s * 6] });
      mb.add('metal_steel', box(0.8, 5, 0.5), { pos: [-7.5 + i * 5, -3.8, s * 7] });
    }
  mb.build('component_chip', m);
  m.userData.explode = [-14, 14, 14];
  out.push(m);
  hotspot(c, 'components', [0, 22, 0], { ru: 'компоненты схемы', en: 'circuit parts' });
  return out;
}

export function build() {
  const root = new Group();
  root.name = SLUG;
  root.add(stand(), monitor(), ...components());
  return root;
}

export const clips = (root) => {
  // «Сборка»: компоненты прилетают из глубины экрана на свои места.
  const tracks = [];
  ['component_resistor', 'component_capacitor', 'component_led', 'component_chip'].forEach((n, i) => {
    const o = root.getObjectByName(n);
    const t0 = i * 0.18;
    const from = [-o.position.x * 0.6, 0, -0.45];
    tracks.push(posTrack(o, [0, t0, t0 + 1.2, 2.2], [from, from, [0, 0, 0], [0, 0, 0]]));
    tracks.push(rotTrack(o, [0, t0, t0 + 1.2, 2.2], [[0, 180, 40], [0, 180, 40], [0, 0, 0], [0, 0, 0]]));
  });
  return [new AnimationClip('assemble', 2.2, tracks)];
};

if (isMain(import.meta.url)) await exportShowcase(build(), { out: outPath(import.meta.url, SLUG), clips });
