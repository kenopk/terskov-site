/* global console, process */
/**
 * Проверка assets/models/drone.glb без браузера:
 *   node --experimental-strip-types assets/models/src/check-glb.mjs [--render DIR]
 *
 * 1) заголовок GLB, длины чанков, JSON парсится; узлы, меши, материалы;
 * 2) имена узлов винтов и огней; размер ≤ model.maxBytes;
 * 3) загрузка через GLTFLoader (three) и подготовка rigModel сцены —
 *    находятся ли 4 подъёмных и 1 маршевый винт, нормализация;
 * 4) --render DIR — грубые кадры программным растеризатором (PNG, освещение
 *    по Ламберту) для глазной проверки формы. Это НЕ вид сцены сайта.
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { Box3, Matrix4, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '..', '..', '..');
const file = resolve(repo, 'assets/models/drone.glb');
const cfgRaw = JSON.parse(readFileSync(resolve(repo, 'content/drone.config.json'), 'utf8'));
const tokens = JSON.parse(readFileSync(resolve(repo, 'motion-tokens.json'), 'utf8'));

let fail = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? '  ✓' : '  ✗'} ${msg}`);
  if (!cond) fail++;
};

/* 1. GLB */
const buf = readFileSync(file);
const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
console.log(`${file}`);
ok(dv.getUint32(0, true) === 0x46546c67, 'магия glTF');
ok(dv.getUint32(4, true) === 2, 'версия 2');
ok(dv.getUint32(8, true) === buf.byteLength, `длина в заголовке = размер файла (${buf.byteLength} Б)`);
const jsonLen = dv.getUint32(12, true);
ok(dv.getUint32(16, true) === 0x4e4f534a, 'первый чанк JSON');
const json = JSON.parse(new TextDecoder().decode(buf.subarray(20, 20 + jsonLen)));
const binOff = 20 + jsonLen;
ok(dv.getUint32(binOff + 4, true) === 0x004e4942, 'второй чанк BIN');
const maxBytes = cfgRaw.model?.maxBytes ?? 3 * 1024 * 1024;
ok(buf.byteLength <= maxBytes, `размер ${(buf.byteLength / 1024).toFixed(0)} КиБ ≤ ${maxBytes / 1024} КиБ`);
const names = json.nodes.map((n) => n.name);
console.log(
  `  узлов ${json.nodes.length}, мешей ${json.meshes.length}, материалов ${json.materials.length}, текстур ${json.textures?.length ?? 0}`,
);
console.log(`  расширения: ${(json.extensionsUsed ?? []).join(', ') || '—'}`);
let tris = 0;
for (const m of json.meshes)
  for (const p of m.primitives) tris += json.accessors[p.indices].count / 3;
ok(tris >= 20000 && tris <= 60000, `треугольников ${tris} (цель 20–60 тыс.)`);
for (const n of ['prop_lift_0', 'prop_lift_1', 'prop_lift_2', 'prop_lift_3', 'prop_cruise'])
  ok(names.includes(n), `узел ${n}`);
for (const n of ['nav_light_left', 'nav_light_right', 'nav_light_tail']) ok(names.includes(n), `узел ${n}`);
const badWords = names.filter((n) => /logo|text|label|decal/i.test(n));
ok(badWords.length === 0, 'нет узлов с надписями/логотипами');

/* 3. GLTFLoader + rigModel */
const { readSceneConfig } = await import(resolve(repo, 'src/scene/config.ts'));
const { rigModel } = await import(resolve(repo, 'src/scene/rig.ts'));
const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
const cfg = readSceneConfig(cfgRaw, tokens);
const rig = rigModel(gltf.scene, cfg, 'glb');
const lift = rig.propellers.filter((p) => p.kind === 'lift');
const cruise = rig.propellers.filter((p) => p.kind === 'cruise');
ok(lift.length === 4, `сцена нашла подъёмных винтов: ${lift.length}`);
ok(cruise.length === 1, `сцена нашла маршевых винтов: ${cruise.length}`);
console.log(
  '  порядок подъёмных: ' + lift.map((p) => `${p.node.name}(${p.direction > 0 ? '+' : '−'})`).join(', '),
);
const box = new Box3().setFromObject(rig.root, true);
const size = box.getSize(new Vector3());
console.log(
  `  после нормализации: габарит ${size.x.toFixed(2)} × ${size.y.toFixed(2)} × ${size.z.toFixed(2)} (X×Y×Z)`,
);
ok(size.x > size.z && size.x > size.y, 'размах (X) — наибольший размер');
ok(rig.anchors.size === cfg.callouts.length, `маркеры подписей: ${rig.anchors.size}`);
const mats = new Set();
gltf.scene.traverse((o) => o.isMesh && mats.add(o.material.name));
console.log(`  материалы: ${[...mats].join(', ')}`);

/* 4. Растеризатор */
const ri = process.argv.indexOf('--render');
if (ri > 0) {
  const dir = resolve(process.argv[ri + 1] ?? '/tmp/vtol-preview');
  mkdirSync(dir, { recursive: true });
  const views = [
    ['hero', -28, 14, 0], // yaw, pitch(вниз), roll
    ['front', 0, 0, 0],
    ['top', 0, 89.9, 0],
    ['side', 90, 0, 0],
    ['rear34', 150, 18, 0],
    ['below', -30, -35, 0],
  ];
  for (const [name, yaw, pitch, roll] of views) {
    const png = render(gltf.scene, yaw, pitch, roll, 1200, 800);
    writeFileSync(resolve(dir, `${name}.png`), png);
  }
  console.log(`  кадры: ${dir}/{${views.map((v) => v[0]).join(',')}}.png`);
}
process.exit(fail ? 1 : 0);

function render(scene, yawDeg, pitchDeg, rollDeg, W, H) {
  const D = Math.PI / 180;
  // Камера смотрит вдоль −Z; модель поворачиваем: yaw вокруг Y, pitch вокруг X.
  const rot = new Matrix4()
    .makeRotationX(pitchDeg * D)
    .multiply(new Matrix4().makeRotationY(yawDeg * D))
    .multiply(new Matrix4().makeRotationZ(rollDeg * D));
  scene.updateMatrixWorld(true);
  const tris = [];
  scene.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    const g = o.geometry;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const idx = g.index;
    const m = rot.clone().multiply(o.matrixWorld);
    const nm = new Matrix4().extractRotation(m);
    const P = [];
    const N = [];
    const a = new Vector3();
    for (let i = 0; i < pos.count; i++) {
      P.push(a.fromBufferAttribute(pos, i).applyMatrix4(m).clone());
      N.push(a.fromBufferAttribute(nor, i).applyMatrix4(nm).normalize().clone());
    }
    const mat = o.material;
    const col = mat.color.clone().convertLinearToSRGB();
    const em = mat.emissive ? mat.emissive.clone().multiplyScalar(mat.emissiveIntensity ?? 1) : null;
    const alpha = mat.transparent ? mat.opacity : 1;
    const n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      const ia = idx ? idx.getX(i) : i;
      const ib = idx ? idx.getX(i + 1) : i + 1;
      const ic = idx ? idx.getX(i + 2) : i + 2;
      tris.push({ p: [P[ia], P[ib], P[ic]], n: [N[ia], N[ib], N[ic]], col, em, alpha, metal: mat.metalness, rough: mat.roughness });
    }
  });
  const bb = new Box3();
  for (const t of tris) for (const p of t.p) bb.expandByPoint(p);
  const c = bb.getCenter(new Vector3());
  const s = bb.getSize(new Vector3());
  const scale = 0.9 * Math.min(W / s.x, H / s.y);
  const zbuf = new Float32Array(W * H).fill(-Infinity);
  const img = new Float32Array(W * H * 3);
  for (let i = 0; i < W * H; i++) {
    const y = Math.floor(i / W) / H;
    img[i * 3] = 0.82 - 0.1 * y;
    img[i * 3 + 1] = 0.86 - 0.1 * y;
    img[i * 3 + 2] = 0.9 - 0.08 * y;
  }
  const L = new Vector3(-0.5, 0.75, 0.45).normalize();
  const Hh = L.clone().add(new Vector3(0, 0, 1)).normalize();
  const shade = (t, nrm) => {
    const ndl = Math.max(0, nrm.dot(L));
    const amb = 0.32 + 0.18 * nrm.y;
    const spec = Math.pow(Math.max(0, nrm.dot(Hh)), lerpN(8, 120, 1 - t.rough)) * (0.25 + 0.6 * t.metal);
    const out = [0, 0, 0];
    const k = (1 - 0.5 * t.metal);
    for (let j = 0; j < 3; j++) {
      const base = [t.col.r, t.col.g, t.col.b][j];
      out[j] = base * (amb + 0.85 * ndl * k) + spec + (t.em ? [t.em.r, t.em.g, t.em.b][j] * 0.35 : 0);
    }
    return out;
  };
  const glass = [];
  const draw = (t) => {
    const sp = t.p.map((p) => [W / 2 + (p.x - c.x) * scale, H / 2 - (p.y - c.y) * scale, p.z]);
    const [A, B, C] = sp;
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0])));
    const x1 = Math.min(W - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1])));
    const y1 = Math.min(H - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) / area;
        const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * A[2] + w1 * B[2] + w2 * C[2];
        const i = y * W + x;
        if (z <= zbuf[i]) continue;
        let nn = t.n[0].clone().multiplyScalar(w0).addScaledVector(t.n[1], w1).addScaledVector(t.n[2], w2).normalize();
        if (nn.z < 0) nn = nn.negate(); // двусторонний вид
        const col = shade(t, nn);
        if (t.alpha < 1) {
          for (let j = 0; j < 3; j++) img[i * 3 + j] = img[i * 3 + j] * (1 - t.alpha) + col[j] * t.alpha;
          continue;
        }
        zbuf[i] = z;
        for (let j = 0; j < 3; j++) img[i * 3 + j] = col[j];
      }
  };
  for (const t of tris) (t.alpha < 1 ? glass : null)?.push(t) ?? draw(t);
  for (const t of glass) draw(t);
  // PNG
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++)
      for (let j = 0; j < 3; j++) {
        const lin = Math.min(1, Math.max(0, img[(y * W + x) * 3 + j]));
        raw[y * (W * 3 + 1) + 1 + x * 3 + j] = Math.round(lin * 255);
      }
  }
  return pngEncode(raw, W, H);
}

function lerpN(a, b, t) {
  return a + (b - a) * t;
}

function pngEncode(raw, W, H) {
  const crcTable = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b) => {
    let c = 0xffffffff;
    for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const cr = Buffer.alloc(4);
    cr.writeUInt32BE(crc(td));
    return Buffer.concat([len, td, cr]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
