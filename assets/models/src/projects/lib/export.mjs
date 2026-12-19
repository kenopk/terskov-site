/* global Buffer */
/**
 * Экспорт витрин в GLB (общий модуль групп 3D-5А / 3D-5Б).
 *
 *   const { root } = build();             // в миллиметрах
 *   await exportShowcase(root, { slug, out, clips })
 *
 * 1) bakeScale: мм → единицы сцены (× 0,01; 1 ед. = 10 см), включая
 *    userData.explode; центр габарита (в собранном виде) → (0, 0, 0);
 * 2) клип `explode` (0 → 1 с): узлы с userData.explode = [dx,dy,dz] едут на
 *    это смещение; узлы с userData.hideOnExplode схлопываются за 0,25 с;
 * 3) GLTFExporter (three) → GLB;
 * 4) KHR_mesh_quantization: POSITION → int16 (нормированные), NORMAL → int8,
 *    деквантование — в TRS листового узла меша (мешы у нас всегда листья).
 *    GLTFLoader из three читает это без декодеров; вес ≈ вдвое меньше.
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import {
  AnimationClip,
  Box3,
  Quaternion,
  QuaternionKeyframeTrack,
  Scene,
  Vector3,
  VectorKeyframeTrack,
  Euler,
  Object3D,
  PerspectiveCamera,
  Sphere,
} from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { finishMaterials, makeLite } from './finish.mjs';
import { applyCopyLabels } from './labels.mjs';

// Node ≥ 22: Blob есть, FileReader нет — полифил для GLTFExporter.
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

export const SCALE = 0.01;

export function bakeScale(root, s = SCALE) {
  root.traverse((o) => {
    if (o !== root) o.position.multiplyScalar(s);
    if (o.isMesh) o.geometry.scale(s, s, s);
    if (Array.isArray(o.userData.explode)) o.userData.explode = o.userData.explode.map((v) => +(v * s).toFixed(5));
  });
}

export function centerRoot(root) {
  root.updateMatrixWorld(true);
  const box = new Box3();
  root.traverse((o) => {
    if (!o.isMesh || o.userData.noBounds) return;
    o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  const c = box.getCenter(new Vector3());
  for (const ch of root.children) ch.position.sub(c);
  root.updateMatrixWorld(true);
  return box.getSize(new Vector3());
}

/** Клип взрыв-схемы по userData.explode / hideOnExplode. */
export function explodeClip(root, dur = 1) {
  const tracks = [];
  root.traverse((o) => {
    const p = o.position;
    if (Array.isArray(o.userData.explode)) {
      const [dx, dy, dz] = o.userData.explode;
      tracks.push(new VectorKeyframeTrack(`${o.name}.position`, [0, dur], [p.x, p.y, p.z, p.x + dx, p.y + dy, p.z + dz]));
    }
    if (o.userData.hideOnExplode) {
      const s = o.scale;
      tracks.push(new VectorKeyframeTrack(`${o.name}.scale`, [0, dur * 0.25], [s.x, s.y, s.z, 1e-4, 1e-4, 1e-4]));
    }
  });
  return new AnimationClip('explode', dur, tracks);
}

/** Помощники для собственных клипов. */
export const posTrack = (o, times, offsets) =>
  new VectorKeyframeTrack(
    `${o.name}.position`,
    times,
    offsets.flatMap(([x, y, z]) => [o.position.x + x, o.position.y + y, o.position.z + z]),
  );
export const rotTrack = (o, times, eulersDeg) =>
  new QuaternionKeyframeTrack(
    `${o.name}.quaternion`,
    times,
    eulersDeg.flatMap(([x, y, z]) => {
      const q = new Quaternion().setFromEuler(new Euler(x * (Math.PI / 180), y * (Math.PI / 180), z * (Math.PI / 180)));
      return o.quaternion.clone().multiply(q).toArray();
    }),
  );
export const scaleTrack = (o, times, scales) =>
  new VectorKeyframeTrack(`${o.name}.scale`, times, scales.flatMap((s) => (Array.isArray(s) ? s : [s, s, s])));

/* ------------------------------------------------------------------ */

function parseGLB(buf) {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const jsonLen = dv.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jsonLen)));
  const binOff = 20 + jsonLen;
  const binLen = dv.getUint32(binOff, true);
  const bin = buf.subarray(binOff + 8, binOff + 8 + binLen);
  return { json, bin };
}

function writeGLB(json, bin) {
  let js = Buffer.from(JSON.stringify(json));
  const pad = (4 - (js.length % 4)) % 4;
  js = Buffer.concat([js, Buffer.alloc(pad, 0x20)]);
  const bpad = (4 - (bin.length % 4)) % 4;
  const b = Buffer.concat([bin, Buffer.alloc(bpad)]);
  const total = 12 + 8 + js.length + 8 + b.length;
  const h = Buffer.alloc(12);
  h.writeUInt32LE(0x46546c67, 0);
  h.writeUInt32LE(2, 4);
  h.writeUInt32LE(total, 8);
  const c0 = Buffer.alloc(8);
  c0.writeUInt32LE(js.length, 0);
  c0.writeUInt32LE(0x4e4f534a, 4);
  const c1 = Buffer.alloc(8);
  c1.writeUInt32LE(b.length, 0);
  c1.writeUInt32LE(0x004e4942, 4);
  return Buffer.concat([h, c0, js, c1, b]);
}

const COMP = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

function readFloats(json, bin, ai) {
  const a = json.accessors[ai];
  const bv = json.bufferViews[a.bufferView];
  const nc = NCOMP[a.type];
  const stride = bv.byteStride || nc * 4;
  const base = (bv.byteOffset || 0) + (a.byteOffset || 0);
  const dv = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const out = new Float32Array(a.count * nc);
  for (let i = 0; i < a.count; i++)
    for (let k = 0; k < nc; k++) out[i * nc + k] = dv.getFloat32(base + i * stride + k * 4, true);
  return out;
}

/** KHR_mesh_quantization по месту. */
export function quantizeGLB(buf) {
  const { json, bin } = parseGLB(buf);
  const newData = []; // { data: Buffer, stride }
  const meshNodes = new Map();
  json.nodes.forEach((n, i) => {
    if (n.mesh === undefined) return;
    if (!meshNodes.has(n.mesh)) meshNodes.set(n.mesh, []);
    meshNodes.get(n.mesh).push(i);
  });
  let quantized = 0;
  for (const [mi, nodes] of meshNodes) {
    if (nodes.length !== 1) continue;
    const node = json.nodes[nodes[0]];
    if (node.children?.length || node.matrix) continue;
    const mesh = json.meshes[mi];
    const posIds = [...new Set(mesh.primitives.map((p) => p.attributes.POSITION))];
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    const posData = new Map(posIds.map((ai) => [ai, readFloats(json, bin, ai)]));
    for (const arr of posData.values())
      for (let i = 0; i < arr.length; i += 3)
        for (let k = 0; k < 3; k++) {
          min[k] = Math.min(min[k], arr[i + k]);
          max[k] = Math.max(max[k], arr[i + k]);
        }
    const c = [0, 1, 2].map((k) => (min[k] + max[k]) / 2);
    const e = Math.max(...[0, 1, 2].map((k) => (max[k] - min[k]) / 2)) || 1;
    const remap = new Map();
    for (const [ai, arr] of posData) {
      const count = arr.length / 3;
      const out = Buffer.alloc(count * 8);
      const qmin = [32767, 32767, 32767];
      const qmax = [-32767, -32767, -32767];
      for (let i = 0; i < count; i++)
        for (let k = 0; k < 3; k++) {
          const q = Math.max(-32767, Math.min(32767, Math.round(((arr[i * 3 + k] - c[k]) / e) * 32767)));
          out.writeInt16LE(q, i * 8 + k * 2);
          qmin[k] = Math.min(qmin[k], q);
          qmax[k] = Math.max(qmax[k], q);
        }
      newData.push({ data: out, stride: 8 });
      json.accessors.push({
        bufferView: -newData.length, // временно: отрицательный = новый вид
        componentType: 5122,
        normalized: true,
        count,
        type: 'VEC3',
        min: qmin,
        max: qmax,
      });
      remap.set(ai, json.accessors.length - 1);
    }
    const nrmRemap = new Map();
    for (const p of mesh.primitives) {
      p.attributes.POSITION = remap.get(p.attributes.POSITION);
      const ni = p.attributes.NORMAL;
      if (ni === undefined) continue;
      if (!nrmRemap.has(ni)) {
        const arr = readFloats(json, bin, ni);
        const count = arr.length / 3;
        const out = Buffer.alloc(count * 4);
        for (let i = 0; i < count; i++) {
          const l = Math.hypot(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]) || 1;
          for (let k = 0; k < 3; k++) out.writeInt8(Math.round((arr[i * 3 + k] / l) * 127), i * 4 + k);
        }
        newData.push({ data: out, stride: 4 });
        json.accessors.push({ bufferView: -newData.length, componentType: 5120, normalized: true, count, type: 'VEC3' });
        nrmRemap.set(ni, json.accessors.length - 1);
      }
      p.attributes.NORMAL = nrmRemap.get(ni);
    }
    // Деквантование в TRS узла: M' = T·R·S · T(c)·S(e)
    const t = node.translation ?? [0, 0, 0];
    const r = node.rotation ?? [0, 0, 0, 1];
    const s = node.scale ?? [1, 1, 1];
    const tc = new Vector3(s[0] * c[0], s[1] * c[1], s[2] * c[2]).applyQuaternion(new Quaternion(...r));
    node.translation = [t[0] + tc.x, t[1] + tc.y, t[2] + tc.z];
    node.scale = [s[0] * e, s[1] * e, s[2] * e];
    quantized++;
  }

  // Используемые аксессоры.
  const used = new Set();
  for (const m of json.meshes)
    for (const p of m.primitives) {
      Object.values(p.attributes).forEach((a) => used.add(a));
      if (p.indices !== undefined) used.add(p.indices);
    }
  for (const an of json.animations ?? []) for (const s of an.samplers) used.add(s.input).add(s.output);
  const accMap = new Map();
  const accessors = [];
  json.accessors.forEach((a, i) => {
    if (!used.has(i)) return;
    accMap.set(i, accessors.length);
    accessors.push(a);
  });
  json.accessors = accessors;
  for (const m of json.meshes)
    for (const p of m.primitives) {
      for (const k of Object.keys(p.attributes)) p.attributes[k] = accMap.get(p.attributes[k]);
      if (p.indices !== undefined) p.indices = accMap.get(p.indices);
    }
  for (const an of json.animations ?? [])
    for (const s of an.samplers) {
      s.input = accMap.get(s.input);
      s.output = accMap.get(s.output);
    }

  // Пересобрать BIN только из используемых видов.
  const chunks = [];
  let off = 0;
  const views = [];
  const viewMap = new Map();
  const pushView = (data, proto) => {
    const pad = (4 - (off % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      off += pad;
    }
    views.push({ ...proto, buffer: 0, byteOffset: off, byteLength: data.length });
    chunks.push(data);
    off += data.length;
    return views.length - 1;
  };
  for (const a of json.accessors) {
    const key = a.bufferView;
    if (viewMap.has(key)) {
      a.bufferView = viewMap.get(key);
      continue;
    }
    let idx;
    if (key < 0) {
      const nd = newData[-key - 1];
      idx = pushView(nd.data, { byteStride: nd.stride, target: 34962 });
    } else {
      const bv = json.bufferViews[key];
      const data = Buffer.from(bin.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength));
      const proto = {};
      if (bv.byteStride) proto.byteStride = bv.byteStride;
      if (bv.target) proto.target = bv.target;
      idx = pushView(data, proto);
    }
    viewMap.set(key, idx);
    a.bufferView = idx;
  }
  json.bufferViews = views;
  json.buffers = [{ byteLength: off }];
  if (quantized) {
    json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'KHR_mesh_quantization'])];
    json.extensionsRequired = [...new Set([...(json.extensionsRequired ?? []), 'KHR_mesh_quantization'])];
  }
  return { glb: writeGLB(json, Buffer.concat(chunks)), quantized };
}

/**
 * Пустой узел pose_passport — «паспортный» ракурс ¾: камера three в этом узле
 * смотрит вдоль его −Z на центр габарита; extras.fov — вертикальный угол.
 * cam = { azimuthDeg, elevationDeg, distance (в радиусах описанной сферы), fovDeg }.
 */
export function addPassport(root, cam) {
  root.updateMatrixWorld(true);
  const box = new Box3();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));
  });
  const sphere = box.getBoundingSphere(new Sphere());
  const D = Math.PI / 180;
  const dir = new Vector3(
    Math.sin(cam.azimuthDeg * D) * Math.cos(cam.elevationDeg * D),
    Math.sin(cam.elevationDeg * D),
    Math.cos(cam.azimuthDeg * D) * Math.cos(cam.elevationDeg * D),
  );
  const c = new PerspectiveCamera(cam.fovDeg);
  c.position.copy(sphere.center).addScaledVector(dir, cam.distance * sphere.radius);
  c.lookAt(sphere.center);
  const o = new Object3D();
  o.name = 'pose_passport';
  o.position.copy(c.position);
  o.quaternion.copy(c.quaternion);
  o.userData.fov = cam.fovDeg;
  root.add(o);
  return o;
}

export function countTriangles(obj) {
  let tris = 0;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return tris;
}

/**
 * Полный экспорт. root — группа (имя = slug), построенная в мм.
 * clips(root) → массив AnimationClip (собственные), вызывается после
 * масштабирования и центрирования.
 */
export async function exportShowcase(root, { out, clips = () => [], quantize = true, quiet = false, passport = null, lite = true, liteTarget = null }) {
  bakeScale(root);
  const size = centerRoot(root);
  if (passport) addPassport(root, passport);
  const scene = new Scene();
  scene.name = root.name;
  scene.add(root);
  scene.updateMatrixWorld(true);
  finishMaterials(scene);
  applyCopyLabels(scene, root.name);
  const animations = [explodeClip(root), ...clips(root)];
  const tris = countTriangles(scene);
  const raw = Buffer.from(await new GLTFExporter().parseAsync(scene, { binary: true, onlyVisible: true, animations }));
  const { glb, quantized } = quantize ? quantizeGLB(raw) : { glb: raw, quantized: 0 };
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, glb);
  if (!quiet)
    console.log(
      `${root.name}: ${tris} треуг., ${(glb.length / 1024).toFixed(1)} КиБ (без квантования ${(raw.length / 1024).toFixed(1)}), квантовано мешей ${quantized}, габарит ${size.toArray().map((v) => v.toFixed(3)).join(' × ')} ед.`,
    );
  const res = { tris, bytes: glb.length, size: size.toArray(), animations: animations.map((a) => a.name) };
  if (lite) res.lite = await exportLite(scene, animations, out.replace(/\.glb$/, '-lite.glb'), { target: liteTarget ?? liteBudget(tris), quiet });
  return res;
}

/** Бюджет облегчённой копии: ≤ 14 тыс. и ≈ 60 % полной (телефону — заметно легче). */
export const liteBudget = (tris) => Math.min(14000, Math.round(tris * 0.6));

/** Облегчённая копия (телефон): те же узлы, клипы, материалы; ≤ target треугольников. */
export async function exportLite(scene, animations, out, { target = 14000, quiet = false } = {}) {
  const { scene: lite, tris } = makeLite(scene, { target, quiet });
  const raw = Buffer.from(await new GLTFExporter().parseAsync(lite, { binary: true, onlyVisible: true, animations }));
  const { glb } = quantizeGLB(raw);
  writeFileSync(out, glb);
  if (!quiet) console.log(`  → ${out.split('/').pop()}: ${tris} треуг., ${(glb.length / 1024).toFixed(1)} КиБ`);
  return { tris, bytes: glb.length, file: out.split('/').pop() };
}
