/**
 * Детали для временных 3D-витрин плат (общий модуль групп 3D-5А / 3D-5Б).
 * Строим в миллиметрах; перед экспортом export.mjs → bakeScale(root, 0.01)
 * переводит в единицы сцены (1 ед. = 10 см). Плата лежит в плоскости XZ,
 * верх +Y, «лицо» (разъёмы, к камере) +Z. Всё условное: это иллюстрации,
 * а не чертежи изделий; надписей, номеров и логотипов нет — только
 * нейтральные штрихи.
 *
 * Batch собирает геометрию по материалам и сливает её в один меш на материал
 * (меньше узлов и вызовов отрисовки). Мешы — всегда листья: именованные
 * части (board, chip_*, connector_* …) — группы, их и двигает взрыв-схема.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  CircleGeometry,
  CylinderGeometry,
  Euler,
  ExtrudeGeometry,
  PlaneGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  Object3D,
  Path,
  Quaternion,
  RingGeometry,
  Shape,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mat, traceFor } from './materials.mjs';

export const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ */
/* Batch                                                                 */

function clean(geo) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  g.clearGroups();
  return g;
}

export function matrixOf({ pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1] } = {}) {
  return new Matrix4().compose(
    new Vector3(...pos),
    new Quaternion().setFromEuler(new Euler(rot[0], rot[1], rot[2], 'YXZ')),
    new Vector3(...scale),
  );
}

export class Batch {
  constructor() {
    this.items = new Map();
  }
  /** Добавить геометрию с материалом; tf = {pos, rot:[x,y,z] рад, scale} или Matrix4. */
  add(matName, geo, tf = {}) {
    const g = clean(geo);
    g.applyMatrix4(tf.isMatrix4 ? tf : matrixOf(tf));
    if (!this.items.has(matName)) this.items.set(matName, []);
    this.items.get(matName).push(g);
    return this;
  }
  get empty() {
    return this.items.size === 0;
  }
  /** Слить в группу name (меш на материал) или добавить в существующую группу. */
  build(name, into = null) {
    const group = into ?? new Group();
    if (!into) group.name = name;
    for (const [m, list] of this.items) {
      const merged = mergeVertices(mergeGeometries(list, false), 1e-4);
      const mesh = new Mesh(merged, mat(m));
      mesh.name = `${name}__${m}`;
      group.add(mesh);
    }
    return group;
  }
}

/** Разбить ExtrudeGeometry по группам материалов → массив геометрий. */
export function splitGroups(geo) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const out = [];
  for (const gr of geo.groups) {
    const part = new BufferGeometry();
    for (const k of ['position', 'normal']) {
      const a = g.getAttribute(k);
      part.setAttribute(k, new BufferAttribute(a.array.slice(gr.start * 3, (gr.start + gr.count) * 3), 3));
    }
    out[gr.materialIndex] = out[gr.materialIndex]
      ? mergeGeometries([out[gr.materialIndex], part])
      : part;
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Примитивы (центр в 0, высота по Y)                                     */

export function roundedRect(w, d, r, holes = []) {
  const s = new Shape();
  const x0 = -w / 2;
  const y0 = -d / 2;
  r = Math.max(0, Math.min(r, w / 2 - 1e-3, d / 2 - 1e-3));
  if (r < 1e-3) {
    s.moveTo(x0, y0).lineTo(x0 + w, y0).lineTo(x0 + w, y0 + d).lineTo(x0, y0 + d).lineTo(x0, y0);
  } else {
    s.moveTo(x0 + r, y0);
    s.lineTo(x0 + w - r, y0);
    s.absarc(x0 + w - r, y0 + r, r, -Math.PI / 2, 0, false);
    s.lineTo(x0 + w, y0 + d - r);
    s.absarc(x0 + w - r, y0 + d - r, r, 0, Math.PI / 2, false);
    s.lineTo(x0 + r, y0 + d);
    s.absarc(x0 + r, y0 + d - r, r, Math.PI / 2, Math.PI, false);
    s.lineTo(x0, y0 + r);
    s.absarc(x0 + r, y0 + r, r, Math.PI, 1.5 * Math.PI, false);
  }
  // Отверстия: shape.y = −z мира (после поворота), поэтому z → −z.
  for (const [x, z, hr] of holes) {
    const p = new Path();
    p.absarc(x, -z, hr, 0, Math.PI * 2, true);
    s.holes.push(p);
  }
  return s;
}

/**
 * Скруглённая в плане плита с фаской: w (X) × h (Y) × d (Z).
 * r — радиус углов в плане, bevel — фаска/скругление рёбер.
 */
export function slab(w, h, d, { r = 0, bevel = 0, seg = 1, curve = 6, holes = [] } = {}) {
  const bv = Math.max(0, Math.min(bevel, h / 2 - 1e-3, w / 2 - 1e-3, d / 2 - 1e-3));
  const shape = roundedRect(w - 2 * bv, d - 2 * bv, Math.max(0, r - bv), holes.map(([x, z, hr]) => [x, z, hr + bv]));
  const geo = new ExtrudeGeometry(shape, {
    depth: Math.max(1e-3, h - 2 * bv),
    bevelEnabled: bv > 0,
    bevelThickness: bv,
    bevelSize: bv,
    bevelSegments: bv > 0 ? seg : 0,
    curveSegments: curve,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -(h - 2 * bv) / 2, 0);
  return geo;
}

/** Рамка (кольцо) по скруглённому прямоугольнику: наружный w×d, стенка wall. */
export function rectFrame(w, d, r, wall, h, curve = 8) {
  const outer = roundedRect(w, d, r);
  const inner = roundedRect(w - 2 * wall, d - 2 * wall, Math.max(0.01, r - wall));
  const hole = new Path(inner.getPoints(curve).reverse());
  outer.holes.push(hole);
  return extrudeShape(outer, h, { curve });
}

/** Плита из произвольного контура (Shape в XY, ось Z → Y). */
export function extrudeShape(shape, h, { bevel = 0, seg = 1, curve = 8 } = {}) {
  const geo = new ExtrudeGeometry(shape, {
    depth: Math.max(1e-3, h - 2 * bevel),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: bevel > 0 ? seg : 0,
    curveSegments: curve,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -(h - 2 * bevel) / 2, 0);
  return geo;
}

export const box = (w, h, d) => new BoxGeometry(w, h, d);
/** Плоский прямоугольник лицом вверх (+Y): дорожки, площадки, шелкография. */
export function quad(w, d) {
  const g = new PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  return g;
}
/** Плоский брусок на плате без нижней грани (её не видно) — экономит вершины. */
export function boxNB(w, h, d) {
  const g = new BoxGeometry(w, h, d);
  const idx = Array.from(g.index.array);
  idx.splice(18, 6); // группа −Y
  g.setIndex(idx);
  return g;
}
export const cyl = (r, h, seg = 12, r2 = r) => new CylinderGeometry(r2, r, h, seg);
/** Тело вращения вокруг Y по профилю [[r, y], …]. */
export const lathe = (pts, seg = 24) => new LatheGeometry(pts.map(([r, y]) => new Vector2(r, y)), seg);
/** Плоское кольцо/дуга в плоскости XZ (нормаль +Y). */
export function flatRing(r0, r1, seg = 24, start = 0, len = Math.PI * 2) {
  const g = new RingGeometry(r0, r1, seg, 1, start, len);
  g.rotateX(-Math.PI / 2);
  return g;
}
export function disc(r, seg = 16) {
  const g = new CircleGeometry(r, seg);
  g.rotateX(-Math.PI / 2);
  return g;
}
/** Трубка-провод по точкам [[x,y,z]…]. */
export function tube(points, r = 0.45, tubular = 40, radial = 6) {
  const c = new CatmullRomCurve3(points.map((p) => new Vector3(...p)), false, 'centripetal');
  return new TubeGeometry(c, tubular, r, radial, false);
}

/** Объект-якорь для подсветки (пустой узел). */
export function hotspot(parent, name, pos, label) {
  const o = new Object3D();
  o.name = `hotspot_${name}`;
  o.position.set(...pos);
  o.userData.label = label;
  parent.add(o);
  return o;
}

/** Именованная часть: группа в точке at=[x,y,z], поворот rotY (град). */
export function part(name, at = [0, 0, 0], rotY = 0) {
  const g = new Group();
  g.name = name;
  g.position.set(...at);
  g.rotation.y = rotY * DEG;
  return g;
}

/* ------------------------------------------------------------------ */
/* Плата                                                                  */

/**
 * Плата и её «слой меди»: ctx с методами для дорожек, площадок, переходных
 * отверстий и шелкографии. Компоненты ставятся отдельными группами на ctx.top.
 */
export function makeBoard({ w, d, t = 1.6, r = 2, holes = [], mask = 'pcb_mask_navy', name = 'board' }) {
  const group = new Group();
  group.name = name;
  const batch = new Batch();
  const top = t / 2;
  const core = slab(w, t, d, { r, bevel: 0.18, seg: 1, curve: 8, holes });
  const [caps, sides] = splitGroups(core);
  batch.add(mask, caps);
  batch.add('fr4_edge', sides);
  for (const [x, z, hr] of holes) {
    batch.add('pad_enig', flatRing(hr + 0.05, hr + 1.1, 20), { pos: [x, top + 0.012, z] });
    batch.add('pad_enig', flatRing(hr + 0.05, hr + 1.1, 20), { pos: [x, -top - 0.012, z], rot: [Math.PI, 0, 0] });
    const barrel = new CylinderGeometry(hr + 0.06, hr + 0.06, t, 20, 1, true);
    barrel.scale(-1, 1, 1); // нормали внутрь отверстия
    batch.add('solder_tin', barrel, { pos: [x, 0, z] });
  }
  const tr = traceFor(mask);
  const ctx = {
    group,
    batch,
    top,
    mask,
    w,
    d,
    /** Дорожка по точкам [[x,z]…], ширина wd. */
    trace(pts, wd = 0.3, m = null) {
      const tm = m ?? tr;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x0, z0] = pts[i];
        const [x1, z1] = pts[i + 1];
        const len = Math.hypot(x1 - x0, z1 - z0);
        if (len < 1e-4) continue;
        const ang = Math.atan2(-(z1 - z0), x1 - x0);
        // Плоская полоса, продлённая на полширины — стыки без «швов».
        batch.add(tm, quad(len + wd * 0.9, wd), { pos: [(x0 + x1) / 2, top + 0.03, (z0 + z1) / 2], rot: [0, ang, 0] });
      }
      return ctx;
    },
    /** Шина из n параллельных дорожек по средней линии pts, шаг s. */
    bus(pts, n, s = 0.7, wd = 0.25) {
      for (let k = 0; k < n; k++) {
        const o = (k - (n - 1) / 2) * s;
        const off = pts.map(([x, z], i) => {
          const a = pts[Math.max(0, i - 1)];
          const b = pts[Math.min(pts.length - 1, i + 1)];
          const dx = b[0] - a[0];
          const dz = b[1] - a[1];
          const l = Math.hypot(dx, dz) || 1;
          // смещение по нормали (на изломах 45° — приближённо, с поправкой)
          const k45 = i > 0 && i < pts.length - 1 ? 1.08 : 1;
          return [x - (dz / l) * o * k45, z + (dx / l) * o * k45];
        });
        ctx.trace(off, wd);
      }
      return ctx;
    },
    pad(x, z, pw, pd, m = 'pad_enig', rotY = 0) {
      batch.add(m, quad(pw, pd), { pos: [x, top + 0.04, z], rot: [0, rotY, 0] });
      return ctx;
    },
    roundPad(x, z, rr, m = 'pad_enig') {
      batch.add(m, disc(rr, 10), { pos: [x, top + 0.04, z] });
      return ctx;
    },
    via(x, z) {
      batch.add('pad_enig', flatRing(0.14, 0.32, 8), { pos: [x, top + 0.04, z] });
      batch.add('ic_epoxy', disc(0.14, 6), { pos: [x, top + 0.04, z] });
      return ctx;
    },
    /** Прямоугольная рамка шелкографии. */
    silkRect(x, z, rw, rd, lw = 0.14, rotY = 0) {
      const m = matrixOf({ pos: [x, 0, z], rot: [0, rotY * DEG, 0] });
      const y = top + 0.05;
      const parts = [
        [0, -rd / 2, rw, lw],
        [0, rd / 2, rw, lw],
        [-rw / 2, 0, lw, rd],
        [rw / 2, 0, lw, rd],
      ];
      for (const [px, pz, a, b] of parts)
        batch.add('silk_white', quad(a, b), m.clone().multiply(matrixOf({ pos: [px, y, pz] })));
      return ctx;
    },
    /** Уголки шелкографии (как у разъёмов). */
    silkCorners(x, z, rw, rd, l = 1.2, lw = 0.14) {
      const y = top + 0.05;
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          batch.add('silk_white', quad(l, lw), { pos: [x + sx * (rw / 2 - l / 2), y, z + sz * rd / 2] });
          batch.add('silk_white', quad(lw, l), { pos: [x + sx * rw / 2, y, z + sz * (rd / 2 - l / 2)] });
        }
      return ctx;
    },
    /** Нейтральные штрихи шелкографии (вместо надписей). */
    silkTicks(x, z, n, { step = 0.9, len = [0.6, 1.4], lw = 0.14, vertical = false, seed = 1 } = {}) {
      let s = seed;
      const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      for (let i = 0; i < n; i++) {
        const l = len[0] + (len[1] - len[0]) * rnd();
        const px = vertical ? x : x + i * step;
        const pz = vertical ? z + i * step : z;
        batch.add('silk_white', vertical ? quad(l, lw) : quad(lw, l), { pos: [px, top + 0.05, pz] });
      }
      return ctx;
    },
    silkDot(x, z, rr = 0.35) {
      batch.add('silk_white', disc(rr, 10), { pos: [x, top + 0.05, z] });
      return ctx;
    },
    /** Закончить: слить слои в группу платы. */
    finish() {
      batch.build(name, group);
      return group;
    },
  };
  return ctx;
}

/** Перевод локальной точки компонента (x,z) в координаты платы. */
function toBoard(at, rotY, x, z) {
  const c = Math.cos(rotY * DEG);
  const s = Math.sin(rotY * DEG);
  return [at[0] + x * c + z * s, at[1] - x * s + z * c];
}

/* ------------------------------------------------------------------ */
/* Корпуса микросхем                                                      */

/** Профиль ножки «крыло чайки» (вид сбоку): x наружу, y вверх. */
function gullLeg(L, hy, tt, wd) {
  const k = 0.32 * L;
  const s = new Shape();
  s.moveTo(-0.2, hy + tt / 2);
  s.lineTo(k + tt * 0.25, hy + tt / 2);
  s.lineTo(k + 0.3 * L + tt * 0.25, tt);
  s.lineTo(L, tt);
  s.lineTo(L, 0);
  s.lineTo(k + 0.3 * L - tt * 0.25, 0);
  s.lineTo(k - tt * 0.25, hy - tt / 2);
  s.lineTo(-0.2, hy - tt / 2);
  s.lineTo(-0.2, hy + tt / 2);
  const e = new ExtrudeGeometry(s, { depth: wd, bevelEnabled: false });
  e.translate(0, 0, -wd / 2);
  // Торцы ножки не видны за соседними — оставляем только боковые грани.
  return splitGroups(e)[1];
}

/** Нейтральная «маркировка» на крышке — 2–3 штриха и метка первого вывода. */
function chipMarks(b, bw, bd, h, seed = 3, dot = true) {
  let s = seed;
  const rnd = () => ((s = (s * 48271) % 2147483647) / 2147483647);
  const lines = bw > 4 ? 3 : bw > 2.2 ? 2 : 0;
  for (let i = 0; i < lines; i++) {
    const l = bw * (0.35 + 0.3 * rnd());
    b.add('ic_mark', quad(l, Math.min(0.32, bd * 0.08)), {
      pos: [-bw * 0.25 + l / 2, h + 0.008, (i - (lines - 1) / 2) * bd * 0.16],
    });
  }
  if (dot && bw > 1.6) b.add('ic_mark', disc(Math.min(0.5, bw * 0.06), 10), { pos: [-bw / 2 + bw * 0.14, h + 0.008, bd / 2 - bd * 0.14] });
}

/**
 * Корпус с ножками «крыло чайки»: QFP (4 стороны), SOIC/SOT (2 стороны).
 * sides: [['x+'|'x-'|'z+'|'z-', n, pitch]].
 */
export function gullPackage(ctx, name, { at, rot = 0, bw, bd, h = 1.4, sides, legL = 1.0, legW = 0.22, standoff = 0.1, seed = 3 }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  b.add('ic_epoxy', slab(bw, h, bd, { r: 0.15, bevel: Math.min(0.14, h * 0.12), seg: 1, curve: 3 }), { pos: [0, standoff + h / 2, 0] });
  chipMarks(b, bw, bd, standoff + h, seed);
  const leg = gullLeg(legL, standoff + h * 0.42, 0.12, legW);
  const dirs = { 'x+': 0, 'z-': 90, 'x-': 180, 'z+': 270 };
  for (const [side, n, pitch] of sides) {
    const a = dirs[side] * DEG;
    const half = side[0] === 'x' ? bw / 2 : bd / 2;
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * pitch;
      const m = matrixOf({ rot: [0, a, 0] }).multiply(matrixOf({ pos: [half, 0, o] }));
      b.add('solder_tin', leg, m);
      const p = new Vector3(half + legL * 0.78, 0, o).applyMatrix4(matrixOf({ rot: [0, a, 0] }));
      const [px, pz] = toBoard(at, rot, p.x, p.z);
      const long = side[0] === 'x' ? 0 : 90;
      ctx.pad(px, pz, legL * 0.85, legW * 1.45, 'pad_enig', (rot + long) * DEG);
    }
  }
  return b.build(name, g);
}

export function qfp(ctx, name, { at, rot = 0, size = 10, n = 16, pitch = 0.5, h = 1.4, seed }) {
  return gullPackage(ctx, name, {
    at, rot, bw: size, bd: size, h, seed,
    sides: ['x+', 'x-', 'z+', 'z-'].map((s) => [s, n, pitch]),
  });
}
export function soic(ctx, name, { at, rot = 0, n = 4, pitch = 1.27, bw = 3.9, bd = 4.9, h = 1.45, seed }) {
  return gullPackage(ctx, name, { at, rot, bw, bd, h, seed, legL: 1.05, legW: 0.4, sides: [['x+', n, pitch], ['x-', n, pitch]] });
}
export function sot23(ctx, name, { at, rot = 0 }) {
  const g = gullPackage(ctx, name, { at, rot, bw: 1.3, bd: 2.9, h: 1.0, legL: 0.55, legW: 0.4, sides: [['x+', 1, 0.95], ['x-', 2, 1.9]] });
  return g;
}
export function sot223(ctx, name, { at, rot = 0 }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  b.add('ic_epoxy', slab(6.5, 1.6, 3.5, { r: 0.12, bevel: 0.14, curve: 3 }), { pos: [0, 0.9, 0] });
  const legS = gullLeg(1.2, 0.75, 0.15, 0.7);
  for (const o of [-2.3, 0, 2.3]) b.add('solder_tin', legS, matrixOf({ rot: [0, -Math.PI / 2, 0] }).multiply(matrixOf({ pos: [1.75, 0, -o] })));
  const tab = gullLeg(1.2, 0.75, 0.15, 3.0);
  b.add('solder_tin', tab, matrixOf({ rot: [0, Math.PI / 2, 0] }).multiply(matrixOf({ pos: [1.75, 0, 0] })));
  for (const o of [-2.3, 0, 2.3]) {
    const [px, pz] = toBoard(at, rot, o, 2.6);
    ctx.pad(px, pz, 0.95, 1.6);
  }
  const [px, pz] = toBoard(at, rot, 0, -2.6);
  ctx.pad(px, pz, 3.4, 1.6, 'pad_enig', rot * DEG);
  return b.build(name, g);
}

/** QFN/LGA: тело без ножек, торцы выводов на кромках. */
export function qfn(ctx, name, { at, rot = 0, size = 5, n = 8, pitch = 0.5, h = 0.85, seed, metalLid = false }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  b.add(metalLid ? 'metal_steel' : 'ic_epoxy', slab(size, h, size, { r: 0.08, bevel: 0.06, curve: 2 }), { pos: [0, 0.02 + h / 2, 0] });
  if (metalLid) b.add('ic_epoxy', cyl(size * 0.08, 0.02, 10), { pos: [size * 0.2, h + 0.03, size * 0.2] });
  else chipMarks(b, size, size, 0.02 + h, seed);
  for (const a of [0, 90, 180, 270]) {
    for (let i = 0; i < n; i++) {
      const o = (i - (n - 1) / 2) * pitch;
      const m = matrixOf({ rot: [0, a * DEG, 0] });
      b.add('solder_tin', box(0.22, 0.2, pitch * 0.5), m.clone().multiply(matrixOf({ pos: [size / 2 + 0.02, 0.1, o] })));
      const p = new Vector3(size / 2 + 0.15, 0, o).applyMatrix4(m);
      const [px, pz] = toBoard(at, rot, p.x, p.z);
      ctx.pad(px, pz, 0.6, pitch * 0.55, 'pad_enig', (rot + (a % 180 === 0 ? 0 : 90)) * DEG);
    }
  }
  return b.build(name, g);
}

/** Пассив 0402/0603/0805: керамика (конденсатор) или чёрный верх (резистор). */
const PASSIVE = { '0402': [1.0, 0.5, 0.35], '0603': [1.6, 0.8, 0.45], '0805': [2.0, 1.25, 0.5], '1206': [3.2, 1.6, 0.55] };
export function passive(ctx, b, { at, rot = 0, size = '0603', kind = 'c' }) {
  const [L, W, H] = PASSIVE[size];
  const y = ctx.top;
  const m = matrixOf({ pos: [at[0], y, at[1]], rot: [0, rot * DEG, 0] });
  const capL = L * 0.2;
  b.add(kind === 'c' ? 'ceramic_mlcc' : 'ic_epoxy', box(L - 2 * capL + 0.02, H, W * 0.98), m.clone().multiply(matrixOf({ pos: [0, H / 2 + 0.03, 0] })));
  for (const s of [-1, 1])
    b.add('solder_tin', box(capL, H + 0.02, W), m.clone().multiply(matrixOf({ pos: [s * (L / 2 - capL / 2), H / 2 + 0.03, 0] })));
  for (const s of [-1, 1]) {
    const [px, pz] = toBoard(at, rot, s * (L / 2 - capL / 4), 0);
    ctx.pad(px, pz, capL * 1.6, W * 1.15, 'pad_enig', rot * DEG);
  }
}

/** Россыпь пассивов вдоль линии (детерминированно). */
export function passiveRow(ctx, b, { from, to, n, size = '0402', rot = 0, kinds = 'crcc' }) {
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0.5 : i / (n - 1);
    passive(ctx, b, { at: [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t], rot, size, kind: kinds[i % kinds.length] });
  }
}

export function crystal(ctx, name, { at, rot = 0, w = 3.2, d = 2.5 }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  b.add('ceramic_mlcc', slab(w, 0.3, d, { r: 0.15, curve: 2 }), { pos: [0, 0.17, 0] });
  b.add('metal_steel', slab(w - 0.25, 0.5, d - 0.25, { r: 0.2, bevel: 0.1, curve: 2 }), { pos: [0, 0.57, 0] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const [px, pz] = toBoard(at, rot, sx * w * 0.32, sz * d * 0.3);
    ctx.pad(px, pz, w * 0.3, d * 0.32);
  }
  return b.build(name, g);
}

/** Светодиод 0603 со светящейся линзой. */
export function led(ctx, b, { at, rot = 0, color = 'led_accent' }) {
  const m = matrixOf({ pos: [at[0], ctx.top, at[1]], rot: [0, rot * DEG, 0] });
  b.add('plastic_white', box(1.6, 0.35, 0.8), m.clone().multiply(matrixOf({ pos: [0, 0.2, 0] })));
  b.add(color, slab(1.0, 0.2, 0.6, { bevel: 0.08, curve: 1 }), m.clone().multiply(matrixOf({ pos: [0, 0.45, 0] })));
  for (const s of [-1, 1]) {
    const [px, pz] = toBoard(at, rot, s * 0.7, 0);
    ctx.pad(px, pz, 0.6, 0.9, 'pad_enig', rot * DEG);
  }
}

/** Силовой дроссель / индуктивность. */
export function inductor(ctx, name, { at, rot = 0, s = 4, h = 2 }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  b.add('metal_dark', slab(s, h, s, { r: s * 0.15, bevel: 0.2, curve: 3 }), { pos: [0, h / 2 + 0.02, 0] });
  b.add('ic_mark', cyl(s * 0.18, 0.02, 12), { pos: [0, h + 0.03, 0] });
  for (const sx of [-1, 1]) {
    const [px, pz] = toBoard(at, rot, sx * s * 0.42, 0);
    ctx.pad(px, pz, s * 0.25, s * 0.7);
  }
  return b.build(name, g);
}

/* ------------------------------------------------------------------ */
/* Разъёмы и механика                                                    */

/** Штыревой разъём: n × rows, шаг pitch; ось ряда — X. */
export function header(ctx, name, { at, rot = 0, n, rows = 1, pitch = 2.54, pinH = 6, base = 2.5, female = false }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  const W = n * pitch;
  const D = rows * pitch;
  if (female) {
    b.add('plastic_black', slab(W, 8.5, D, { r: 0.2, bevel: 0.2, curve: 2 }), { pos: [0, 4.25, 0] });
  } else {
    b.add('plastic_black', slab(W - 0.1, base, D - 0.1, { r: 0.2, bevel: 0.25, curve: 2 }), { pos: [0, base / 2, 0] });
  }
  for (let i = 0; i < n; i++)
    for (let j = 0; j < rows; j++) {
      const x = (i - (n - 1) / 2) * pitch;
      const z = (j - (rows - 1) / 2) * pitch;
      if (female) {
        b.add('ic_epoxy', box(pitch * 0.42, 0.04, pitch * 0.42), { pos: [x, 8.51, z] });
      } else {
        const pw = pitch * 0.25;
        b.add('pad_enig', box(pw, pinH, pw), { pos: [x, base + pinH / 2 - 0.15, z] });
        b.add('pad_enig', cyl(pw * 0.72, pw * 0.5, 4, pw * 0.15), { pos: [x, base + pinH - 0.15 + pw * 0.25, z], rot: [0, Math.PI / 4, 0] });
      }
      const [px, pz] = toBoard(at, rot, x, z);
      ctx.roundPad(px, pz, pitch * 0.33);
    }
  ctx.silkRect(at[0], at[1], rot % 180 === 0 ? W + 0.4 : D + 0.4, rot % 180 === 0 ? D + 0.4 : W + 0.4);
  return b.build(name, g);
}

/** USB-C на кромке; front — куда смотрит гнездо (локальная +Z). */
export function usbc(ctx, name, { at, rot = 0 }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  const st = (w, h, r) => {
    const s = new Shape();
    s.moveTo(-w / 2 + r, -h / 2);
    s.lineTo(w / 2 - r, -h / 2);
    s.absarc(w / 2 - r, 0, r, -Math.PI / 2, Math.PI / 2, false);
    s.lineTo(-w / 2 + r, h / 2);
    s.absarc(-w / 2 + r, 0, r, Math.PI / 2, 1.5 * Math.PI, false);
    return s;
  };
  const shell = new ExtrudeGeometry(st(8.94, 3.26, 1.6), { depth: 7.0, bevelEnabled: true, bevelThickness: 0.15, bevelSize: 0.12, bevelSegments: 1, curveSegments: 8 });
  shell.translate(0, 0, -3.5);
  b.add('metal_steel', shell, { pos: [0, 1.65, 0] });
  const hole = new ExtrudeGeometry(st(8.0, 2.4, 1.15), { depth: 0.05, bevelEnabled: false, curveSegments: 8 });
  b.add('screen_black', hole, { pos: [0, 1.65, 3.58] });
  b.add('plastic_black', slab(6.6, 0.7, 0.4, { bevel: 0.1, curve: 1 }), { pos: [0, 1.65, 3.45] });
  for (const sx of [-1, 1]) b.add('metal_steel', box(0.6, 1.0, 1.2), { pos: [sx * 4.6, 0.5, -1.2] });
  for (let i = 0; i < 6; i++) {
    const [px, pz] = toBoard(at, rot, (i - 2.5) * 0.9, -4.0);
    ctx.pad(px, pz, 0.35, 1.0, 'pad_enig', rot * DEG);
  }
  return b.build(name, g);
}

/** Разъём с защёлкой (тип «малый шаг»): n контактов, гнёзда смотрят в +Z. */
export function jst(ctx, name, { at, rot = 0, n = 4, pitch = 1.25, color = 'plastic_ivory', h = 4.25, d = 4.5 }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  const W = (n - 1) * pitch + 3;
  b.add(color, slab(W, h, d, { r: 0.25, bevel: 0.22, curve: 2 }), { pos: [0, h / 2, 0] });
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * pitch;
    b.add('plastic_black', box(pitch * 0.62, h * 0.55, 0.3), { pos: [x, h * 0.48, d / 2 - 0.12] });
    b.add('pad_enig', box(0.3, 0.6, 1.2), { pos: [x, 0.3, -d / 2 - 0.4] });
    const [px, pz] = toBoard(at, rot, x, -d / 2 - 0.6);
    ctx.pad(px, pz, 0.5, 1.5, 'pad_enig', rot * DEG);
  }
  b.add(color, box(W * 0.5, 0.35, 0.8), { pos: [0, h + 0.15, d * 0.15] });
  for (const sx of [-1, 1]) {
    b.add('solder_tin', box(0.8, 1.2, 1.6), { pos: [sx * (W / 2 + 0.3), 0.6, 0.6] });
    const [px, pz] = toBoard(at, rot, sx * (W / 2 + 0.3), 0.6);
    ctx.pad(px, pz, 1.2, 2.0, 'pad_enig', rot * DEG);
  }
  return b.build(name, g);
}

/** Тактовая кнопка s×s с круглым колпачком. */
export function tactButton(ctx, name, { at, rot = 0, s = 6, cap = 'plastic_accent', capR = null }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  const h = s * 0.55;
  b.add('plastic_black', slab(s, h, s, { r: 0.4, bevel: 0.2, curve: 3 }), { pos: [0, h / 2, 0] });
  b.add('metal_steel', slab(s, 0.25, s, { r: 0.4, bevel: 0.05, curve: 3 }), { pos: [0, h + 0.12, 0] });
  const cr = capR ?? s * 0.29;
  b.add(cap, lathe([[0, 0], [cr, 0], [cr, s * 0.22], [cr * 0.9, s * 0.27], [0, s * 0.28]], 24), { pos: [0, h + 0.2, 0] });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.add('solder_tin', box(0.7, 0.25, 1.0), { pos: [sx * (s / 2 + 0.3), 0.12, sz * s * 0.33] });
    const [px, pz] = toBoard(at, rot, sx * (s / 2 + 0.3), sz * s * 0.33);
    ctx.pad(px, pz, 1.2, 1.2);
  }
  return b.build(name, g);
}

/** Гнездо карты памяти: металлический кожух; front — локальная +Z. */
export function sdSocket(ctx, name, { at, rot = 0 }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  b.add('metal_steel', slab(12.4, 1.5, 12.0, { r: 0.4, bevel: 0.12, curve: 2 }), { pos: [0, 0.78, 0] });
  for (let i = 0; i < 4; i++) b.add('metal_dark', box(9.5, 0.03, 0.25), { pos: [0, 1.545, -3.6 + i * 1.6] });
  b.add('screen_black', box(11.2, 0.9, 0.05), { pos: [0, 0.78, 6.0] });
  for (let i = 0; i < 8; i++) {
    const [px, pz] = toBoard(at, rot, -3.85 + i * 1.1, -6.8);
    ctx.pad(px, pz, 0.6, 1.4, 'pad_enig', rot * DEG);
  }
  for (const sx of [-1, 1]) {
    const [px, pz] = toBoard(at, rot, sx * 6.6, 3);
    ctx.pad(px, pz, 1.2, 2.2, 'pad_enig', rot * DEG);
  }
  return b.build(name, g);
}

/** Карта памяти (отдельная деталь). */
export function sdCard(name, at, rotY = 0) {
  const g = part(name, at, rotY);
  const b = new Batch();
  const s = new Shape();
  s.moveTo(-5.5, -7.5).lineTo(5.5, -7.5).lineTo(5.5, 6.5).lineTo(4.5, 7.5).lineTo(-5.5, 7.5).lineTo(-5.5, -7.5);
  b.add('plastic_graphite', extrudeShape(s, 0.8, { bevel: 0.12, curve: 1 }), { pos: [0, 0.4, 0] });
  b.add('plastic_accent', box(9, 0.02, 1.6), { pos: [0, 0.81, -4.6] });
  return b.build(name, g);
}

/** Металлический экран модуля с нижней платой и антенной-меандром. */
export function radioModule(ctx, name, { at, rot = 0, w = 18, d = 25.5, mask = 'pcb_mask_graphite', antenna = true }) {
  const g = part(name, [at[0], ctx.top, at[1]], rot);
  const b = new Batch();
  b.add(mask, slab(w, 0.8, d, { r: 0.4, bevel: 0.1, curve: 2 }), { pos: [0, 0.4, 0] });
  const canD = antenna ? d * 0.7 : d - 1.5;
  const cz = antenna ? d / 2 - canD / 2 - 0.7 : 0;
  b.add('metal_steel', slab(w - 1.6, 2.4, canD, { r: 0.6, bevel: 0.25, seg: 2, curve: 3 }), { pos: [0, 0.8 + 1.2, cz] });
  for (let i = 0; i < 3; i++) b.add('metal_dark', box((w - 4) * (0.4 + 0.25 * (i % 2)), 0.02, 0.22), { pos: [-(w - 4) * 0.1, 3.21, cz - 2 + i * 1.4] });
  if (antenna) {
    const z0 = -d / 2 + 1.0;
    const ah = d * 0.22;
    const xs = [];
    for (let i = 0; i < 6; i++) xs.push(-w / 2 + 2 + i * ((w - 4) / 5));
    for (let i = 0; i < xs.length; i++) {
      b.add('pad_enig', box(0.45, 0.03, ah), { pos: [xs[i], 0.815, z0 + ah / 2] });
      if (i < xs.length - 1) b.add('pad_enig', box(xs[i + 1] - xs[i] + 0.45, 0.03, 0.45), { pos: [(xs[i] + xs[i + 1]) / 2, 0.815, i % 2 ? z0 : z0 + ah] });
    }
  }
  // Полуотверстия по краям.
  const n = Math.floor((d - 4) / 1.27);
  for (const sx of [-1, 1])
    for (let i = 0; i < n; i++) b.add('pad_enig', box(0.9, 0.82, 0.6), { pos: [sx * (w / 2 - 0.4), 0.41, d / 2 - 2 - i * 1.27] });
  return b.build(name, g);
}

/** Провода (одна группа): [{pts:[[x,y,z]…], m:'wire_red'}]. */
export function wires(name, list, r = 0.45) {
  const g = new Group();
  g.name = name;
  const b = new Batch();
  for (const { pts, m } of list) b.add(m, tube(pts, r, 36, 6));
  return b.build(name, g);
}

/** Сдвинуть точку платы в мировые координаты группы платы (для проводов). */
export const P = (x, y, z) => [x, y, z];
