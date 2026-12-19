/* global process, Buffer */
/**
 * Общий набор для генераторов временных 3D-витрин проектов (роль 5Б).
 * Только three (установлен) и node ≥ 22; ничего не скачивается.
 *
 * Соглашения (доска команды, 2026-12-19 18:45):
 *  - строим в миллиметрах, при экспорте всё умножается на 0,01
 *    (1 ед. = 10 см), центр габарита — в (0,0,0), верх +Y, «лицо» к +Z;
 *  - PBR без текстур, общие имена материалов (pcb_mask_*, pad_enig,
 *    solder_tin, silk_white, ic_epoxy, metal_*, plastic_*, glass_*, led_*);
 *  - корень = slug, под ним `assembly` (опора для поворотов в клипах);
 *    части `part_*` с extras.explode = [dx,dy,dz] (ед. модели);
 *    якоря `hotspot_*` (пустые узлы, extras.label {ru,en});
 *  - клипы: `explode` (0 → 1 с) + собственный клип проекта.
 * Это иллюстрации: размеры условные, марок, надписей и логотипов нет.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  AnimationClip,
  Box3,
  BufferGeometry,
  Color,
  CylinderGeometry,
  ExtrudeGeometry,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  Shape,
  SphereGeometry,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  VectorKeyframeTrack,
  BoxGeometry,
  Euler,
  CatmullRomCurve3,
} from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
// KHR_mesh_quantization — общий модуль группы 3D-5А (lib/export.mjs)
import { quantizeGLB, exportLite, liteBudget } from './lib/export.mjs';
import { finishMaterials } from './lib/finish.mjs';
import { applyCopyLabels } from './lib/labels.mjs';

export const DEG = Math.PI / 180;
export const UNIT = 0.01; // мм → единицы модели
export { Vector3, Vector2, Shape, Group, Object3D, Quaternion, Euler, Color };

/* ------------------------------------------------------------------ */
/* Материалы                                                             */

const phys = (o) => new MeshPhysicalMaterial(o);
const std = (o) => new MeshStandardMaterial(o);

export function pcbMask(suffix, hex) {
  return phys({
    name: `pcb_mask_${suffix}`,
    color: new Color(hex),
    roughness: 0.42,
    metalness: 0,
    clearcoat: 0.6,
    clearcoatRoughness: 0.3,
  });
}

export function led(suffix, hex, strength = 3) {
  return std({
    name: `led_${suffix}`,
    color: new Color(hex),
    emissive: new Color(hex),
    emissiveIntensity: strength,
    roughness: 0.25,
    metalness: 0,
  });
}

/** Набор общих материалов; создаётся заново для каждой модели. */
export function baseMaterials() {
  return {
    fr4: std({ name: 'fr4_edge', color: new Color('#C9B98F'), roughness: 0.7, metalness: 0 }),
    enig: std({ name: 'pad_enig', color: new Color('#E7C27A'), roughness: 0.25, metalness: 1 }),
    tin: std({ name: 'solder_tin', color: new Color('#D7DCE2'), roughness: 0.16, metalness: 1 }),
    silk: std({ name: 'silk_white', color: new Color('#F2F4F6'), roughness: 0.6, metalness: 0 }),
    epoxy: phys({
      name: 'ic_epoxy',
      color: new Color('#16181C'),
      roughness: 0.55,
      metalness: 0,
      clearcoat: 0.2,
      clearcoatRoughness: 0.6,
    }),
    ceramic: std({ name: 'ic_ceramic_tan', color: new Color('#B49A74'), roughness: 0.5, metalness: 0 }),
    steel: std({ name: 'metal_steel', color: new Color('#C4CAD1'), roughness: 0.26, metalness: 1 }),
    steelDark: std({ name: 'metal_graphite', color: new Color('#4A5059'), roughness: 0.32, metalness: 0.85 }),
    plasticBlack: std({ name: 'plastic_black', color: new Color('#1B1D21'), roughness: 0.5, metalness: 0 }),
  };
}

/* ------------------------------------------------------------------ */
/* Геометрия (все функции возвращают BufferGeometry в мм)               */

/** Применить сдвиг/поворот (градусы, порядок XYZ)/масштаб к геометрии. */
export function place(g, pos = [0, 0, 0], rotDeg = [0, 0, 0], scale = [1, 1, 1]) {
  const m = new Matrix4().compose(
    new Vector3(...pos),
    new Quaternion().setFromEuler(new Euler(rotDeg[0] * DEG, rotDeg[1] * DEG, rotDeg[2] * DEG)),
    new Vector3(...scale),
  );
  g.applyMatrix4(m);
  return g;
}

export const box = (w, h, d) => new BoxGeometry(w, h, d);
export const rbox = (w, h, d, r, seg = 2) =>
  new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4));
export const cyl = (rt, rb, h, seg = 16, open = false) => new CylinderGeometry(rt, rb, h, seg, 1, open);
export const sphere = (r, ws = 12, hs = 8) => new SphereGeometry(r, ws, hs);
export const torus = (R, r, rs = 8, ts = 24, arc = Math.PI * 2) => new TorusGeometry(R, r, rs, ts, arc);

/** Тело вращения вокруг +Y; pts = [[r, y], …]. */
export const lathe = (pts, seg = 24) =>
  new LatheGeometry(
    pts.map(([r, y]) => new Vector2(Math.max(r, 1e-4), y)),
    seg,
  );

/** Прямоугольник со скруглёнными углами (центр в 0,0). */
export function roundedRect(w, h, r) {
  const s = new Shape();
  const x = -w / 2;
  const y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r);
  s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h);
  s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r);
  s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

/**
 * Плоская пластина из контура Shape (в плоскости XZ, толщина по +Y от y0).
 * Контур задаётся в координатах (x, z) — ось Y формы становится −Z… поэтому
 * поворачиваем: форма XY → плоскость XZ, вытяжка вверх.
 */
export function slab(shape, thickness, { bevel = 0, curveSegments = 8, y0 = 0 } = {}) {
  const g = new ExtrudeGeometry(shape, {
    depth: thickness - 2 * bevel,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments,
  });
  // экструзия идёт по +Z; поворачиваем так, чтобы толщина шла по +Y
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  return g;
}

/** Трубка по точкам (CatmullRom). */
export function tube(points, r, seg = 64, rad = 8, closed = false, tension = 0.5) {
  const c = new CatmullRomCurve3(
    points.map((p) => (p.isVector3 ? p : new Vector3(...p))),
    closed,
    'catmullrom',
    tension,
  );
  return new TubeGeometry(c, seg, r, rad, closed);
}

/**
 * Протяжка замкнутого профиля (массив [u,v] в мм, против часовой) вдоль
 * ломаной path с плоскостью, содержащей постоянную бинормаль `side`.
 * u идёт вдоль side, v — вдоль нормали пути. Торцы закрываются веером.
 */
export function sweep(path, profile, side = new Vector3(1, 0, 0), capEnds = true) {
  const P = path.map((p) => (p.isVector3 ? p : new Vector3(...p)));
  const n = P.length;
  const m = profile.length;
  const pos = [];
  const T = [];
  for (let i = 0; i < n; i++) {
    const t = new Vector3().subVectors(P[Math.min(i + 1, n - 1)], P[Math.max(i - 1, 0)]).normalize();
    T.push(t);
    const nrm = new Vector3().crossVectors(side, t).normalize();
    const b = new Vector3().crossVectors(t, nrm).normalize();
    for (const [u, v] of profile) {
      const q = P[i].clone().addScaledVector(b, u).addScaledVector(nrm, v);
      pos.push(q.x, q.y, q.z);
    }
  }
  const idx = [];
  for (let i = 0; i < n - 1; i++)
    for (let j = 0; j < m; j++) {
      const a = i * m + j;
      const b2 = i * m + ((j + 1) % m);
      const c = (i + 1) * m + j;
      const d = (i + 1) * m + ((j + 1) % m);
      idx.push(a, c, b2, b2, c, d);
    }
  // проверка обхода: нормаль первой грани должна смотреть наружу от оси пути
  const V = (k) => new Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  const fn = new Vector3().subVectors(V(idx[1]), V(idx[0])).cross(new Vector3().subVectors(V(idx[2]), V(idx[0])));
  const centre = P[0].clone().lerp(P[1], 0.5);
  if (fn.dot(V(idx[0]).sub(centre)) < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
  const sideG = new BufferGeometry();
  sideG.setAttribute('position', new Float32BufferAttribute(pos, 3));
  sideG.setIndex(idx);
  sideG.computeVertexNormals();
  const parts = [sideG];
  if (capEnds)
    for (const [ring, dir] of [[0, T[0].clone().negate()], [n - 1, T[n - 1]]]) {
      const cp = pos.slice(ring * m * 3, (ring + 1) * m * 3);
      const ci = [];
      for (let j = 1; j < m - 1; j++) ci.push(0, j, j + 1);
      const A = new Vector3(cp[0], cp[1], cp[2]);
      const B = new Vector3(cp[3], cp[4], cp[5]);
      const C = new Vector3(cp[6], cp[7], cp[8]);
      const f = new Vector3().subVectors(B, A).cross(new Vector3().subVectors(C, A));
      if (f.dot(dir) < 0) for (let k = 0; k < ci.length; k += 3) [ci[k + 1], ci[k + 2]] = [ci[k + 2], ci[k + 1]];
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute(cp, 3));
      g.setIndex(ci);
      g.computeVertexNormals();
      parts.push(g);
    }
  return parts.length === 1 ? sideG : mergeGeometries(parts, false);
}

/** Профиль скруглённого прямоугольника (для sweep), w × h, радиус r. */
export function roundedProfile(w, h, r, seg = 3) {
  const out = [];
  const cx = w / 2 - r;
  const cy = h / 2 - r;
  const corners = [
    [cx, cy, 0],
    [-cx, cy, 90],
    [-cx, -cy, 180],
    [cx, -cy, 270],
  ];
  for (const [x, y, a0] of corners)
    for (let k = 0; k <= seg; k++) {
      const a = (a0 + (90 * k) / seg) * DEG;
      out.push([x + r * Math.cos(a), y + r * Math.sin(a)]);
    }
  return out;
}

/** Слить геометрии в одну (без uv, индексированную). */
export function merge(geos) {
  const list = geos.flat().filter(Boolean).map((g) => {
    let x = g;
    for (const k of Object.keys(x.attributes)) if (k !== 'position' && k !== 'normal') x.deleteAttribute(k);
    if (!x.getAttribute('normal')) x.computeVertexNormals();
    if (!x.index) x = mergeVertices(x, 1e-5);
    return x;
  });
  if (list.length === 1) return list[0];
  const g = mergeGeometries(list, false);
  if (!g) throw new Error('mergeGeometries: несовместимые атрибуты');
  return g;
}

/** Меш из набора геометрий. */
export function mesh(parent, name, mat, geos) {
  const m = new Mesh(merge(Array.isArray(geos) ? geos : [geos]), mat);
  m.name = name;
  parent.add(m);
  return m;
}

/** Часть для взрыв-схемы: смещение explode в мм (при экспорте → ед.). */
export function part(parent, name, explode = [0, 0, 0], pos = [0, 0, 0]) {
  const g = new Group();
  g.name = name.startsWith('part_') ? name : `part_${name}`;
  g.position.set(...pos);
  g.userData.explode = explode;
  parent.add(g);
  return g;
}

/** Якорь подписи. */
export function hotspot(parent, name, pos, ru, en) {
  const o = new Object3D();
  o.name = name.startsWith('hotspot_') ? name : `hotspot_${name}`;
  o.position.set(...pos);
  o.userData.label = { ru, en };
  parent.add(o);
  return o;
}

/* ------------------------------------------------------------------ */
/* Анимации                                                              */

/** Клип explode: каждая part_* с ненулевым extras.explode сдвигается за 1 с. */
export function explodeClip(root, duration = 1) {
  const tracks = [];
  root.traverse((o) => {
    const e = o.userData?.explode;
    if (!o.name.startsWith('part_') || !e || (e[0] === 0 && e[1] === 0 && e[2] === 0)) return;
    const p = o.position;
    tracks.push(
      new VectorKeyframeTrack(
        `${o.name}.position`,
        [0, duration * 0.5, duration],
        [p.x, p.y, p.z, p.x + e[0] * 0.75, p.y + e[1] * 0.75, p.z + e[2] * 0.75, p.x + e[0], p.y + e[1], p.z + e[2]],
      ),
    );
  });
  return new AnimationClip('explode', duration, tracks);
}

/** Трек поворота по ключам [время, [x,y,z] градусы] относительно исходного кватерниона. */
export function rotTrack(node, keys) {
  const q0 = node.quaternion.clone();
  const times = [];
  const vals = [];
  for (const [t, [x, y, z]] of keys) {
    const q = q0.clone().multiply(new Quaternion().setFromEuler(new Euler(x * DEG, y * DEG, z * DEG)));
    times.push(t);
    vals.push(q.x, q.y, q.z, q.w);
  }
  return new QuaternionKeyframeTrack(`${node.name}.quaternion`, times, vals);
}

/** Трек позиции по ключам [время, [dx,dy,dz] ед. модели] относительно исходной. */
export function posTrack(node, keys) {
  const p = node.position;
  return new VectorKeyframeTrack(
    `${node.name}.position`,
    keys.map((k) => k[0]),
    keys.flatMap(([, d]) => [p.x + d[0], p.y + d[1], p.z + d[2]]),
  );
}

/** Трек масштаба по ключам [время, s]. */
export function scaleTrack(node, keys) {
  return new VectorKeyframeTrack(
    `${node.name}.scale`,
    keys.map((k) => k[0]),
    keys.flatMap(([, s]) => [s, s, s]),
  );
}

/* ------------------------------------------------------------------ */
/* Сборка и экспорт                                                      */

/** Запечь масштаб мм → ед. во всей иерархии (позиции, геометрию, extras). */
function bakeScale(root, s) {
  root.traverse((o) => {
    if (o === root) return;
    o.position.multiplyScalar(s);
    if (o.isMesh) o.geometry.scale(s, s, s);
    if (Array.isArray(o.userData.explode)) o.userData.explode = o.userData.explode.map((v) => +(v * s).toFixed(5));
  });
}

/** Сдвинуть детей assembly так, чтобы центр габарита попал в начало координат. */
function centerAssembly(assembly) {
  assembly.updateMatrixWorld(true);
  const bb = new Box3();
  assembly.traverse((o) => {
    if (o.isMesh) bb.expandByObject(o, true);
  });
  const c = bb.getCenter(new Vector3());
  for (const ch of assembly.children) ch.position.sub(c);
  assembly.updateMatrixWorld(true);
  return bb;
}

// Node 22: Blob есть, FileReader нет — полифил для GLTFExporter.
if (typeof globalThis.FileReader === 'undefined') {
  globalThis.FileReader = class {
    readAsArrayBuffer(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = buf;
        this.onloadend?.();
      });
    }
    readAsDataURL(blob) {
      blob.arrayBuffer().then((buf) => {
        this.result = `data:${blob.type || 'application/octet-stream'};base64,${Buffer.from(buf).toString('base64')}`;
        this.onloadend?.();
      });
    }
  };
}

/**
 * Собрать витрину: build(assembly) строит в мм и возвращает функцию клипов
 * (вызывается ПОСЛЕ запекания масштаба и центрирования).
 */
export async function exportShowcase({ slug, out, meta, build, passport }) {
  const root = new Group();
  root.name = slug;
  const assembly = new Group();
  assembly.name = 'assembly';
  root.add(assembly);
  const makeClips = build(assembly);
  bakeScale(root, UNIT);
  centerAssembly(assembly);
  root.userData = {
    kind: 'project-showcase',
    slug,
    temporary: true,
    units: 'mm*0.01',
    up: '+Y',
    front: '+Z',
    note: 'Иллюстрация, построена кодом (three.js). Без марок и характеристик.',
    ...meta,
  };
  const clips = [explodeClip(assembly), ...(makeClips ? makeClips(assembly) : [])];
  // «паспортный» ракурс ¾ (UX): пустой узел-камера, −Z смотрит в центр
  const bb = new Box3().setFromObject(assembly, true);
  const radius = bb.getSize(new Vector3()).length() / 2;
  const pp = passport ?? { yaw: -32, pitch: 30 };
  const dist = radius / Math.sin((15 * Math.PI) / 180) * 1.08;
  const cam = new Object3D();
  cam.name = 'pose_passport';
  const dir = new Vector3(0, 0, 1)
    .applyAxisAngle(new Vector3(1, 0, 0), -pp.pitch * DEG)
    .applyAxisAngle(new Vector3(0, 1, 0), -pp.yaw * DEG);
  cam.position.copy(dir.multiplyScalar(dist));
  // Object3D.lookAt разворачивает к цели +Z, а камера three смотрит вдоль −Z —
  // ориентацию берём у PerspectiveCamera (иначе «паспорт» смотрел от модели, 180°).
  const look = new PerspectiveCamera(30);
  look.position.copy(cam.position);
  look.lookAt(0, 0, 0);
  cam.quaternion.copy(look.quaternion);
  cam.userData = { fov: 30, target: [0, 0, 0], note: 'камера three.js: смотрит вдоль −Z узла' };
  root.add(cam);
  const scene = new Scene();
  scene.add(root);
  scene.updateMatrixWorld(true);

  let tris = 0;
  const names = new Set();
  scene.traverse((o) => {
    if (names.has(o.name) && o.name) throw new Error(`повтор имени узла: ${o.name}`);
    names.add(o.name);
    if (!o.isMesh) return;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  finishMaterials(scene);
  applyCopyLabels(scene, slug);
  const raw = Buffer.from(await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, animations: clips }));
  const { glb, quantized } = quantizeGLB(raw);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, glb);
  if (!process.argv.includes('--quiet'))
    process.stdout.write(
      `${slug}.glb: ${tris} треуг., ${(glb.length / 1024).toFixed(1)} КиБ (без квантования ${(raw.length / 1024).toFixed(1)}), квантовано мешей ${quantized}, клипы: ${clips.map((c) => c.name).join(', ')}\n`,
    );
  const lite = await exportLite(scene, clips, out.replace(/\.glb$/, '-lite.glb'), { target: liteBudget(tris), quiet: process.argv.includes('--quiet') });
  return { tris, bytes: glb.length, lite };
}
