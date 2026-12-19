/* global Buffer */
/**
 * Превью-кадры витрин без браузера: GLB → GLTFLoader (three) → программный
 * растеризатор (студийный свет: ключ, заполнение, контровой, небо/пол для
 * металла; 2× сглаживание) → PNG → WebP (ImageMagick `convert`).
 * Это проверка формы и взрыв-схемы, НЕ вид сцены сайта (PBR там другой).
 */
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { Box3, Matrix4, Sphere, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

export async function loadGLB(file) {
  const buf = readFileSync(file);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new Promise((res, rej) => new GLTFLoader().parse(ab, '', res, rej));
}

/** Сдвинуть узлы по extras.explode (доля t), спрятать hideOnExplode. */
export function applyExplode(scene, t) {
  scene.traverse((o) => {
    const e = o.userData?.explode;
    if (Array.isArray(e)) {
      o.userData.__base ??= o.position.clone();
      o.position.copy(o.userData.__base).add(new Vector3(...e).multiplyScalar(t));
    }
    if (o.userData?.hideOnExplode) o.visible = t < 0.2;
  });
  scene.updateMatrixWorld(true);
}

export function boundsOf(scene) {
  scene.updateMatrixWorld(true);
  const box = new Box3().setFromObject(scene, true);
  return { box, sphere: box.getBoundingSphere(new Sphere()) };
}

const clamp = (x) => Math.min(1, Math.max(0, x));
const aces = (x) => clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));

/**
 * cam = { azimuthDeg, elevationDeg, distance (в радиусах сферы), fovDeg, target? }
 * radius — радиус описанной сферы в собранном виде (чтобы кадры были сравнимы).
 */
export function render(scene, cam, { W = 1200, H = 800, ss = 2, radius, center } = {}) {
  const w = W * ss;
  const h = H * ss;
  const D = Math.PI / 180;
  const az = cam.azimuthDeg * D;
  const el = cam.elevationDeg * D;
  const tgt = new Vector3(...(cam.target ?? [0, 0, 0])).add(center ?? new Vector3());
  const eye = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el))
    .multiplyScalar(cam.distance * radius)
    .add(tgt);
  const view = new Matrix4().lookAt(eye, tgt, new Vector3(0, 1, 0)).setPosition(eye).invert();
  const f = 1 / Math.tan((cam.fovDeg * D) / 2);
  const aspect = w / h;
  // Свет в мировых координатах.
  const lights = [
    { d: new Vector3(-0.55, 0.8, 0.45).normalize(), c: [1.0, 0.98, 0.95], k: 1.15 },
    { d: new Vector3(0.7, 0.35, 0.5).normalize(), c: [0.75, 0.82, 1.0], k: 0.45 },
    { d: new Vector3(0.1, 0.45, -0.9).normalize(), c: [1.0, 1.0, 1.0], k: 0.7 },
  ];
  const env = (r) => {
    const t = clamp((r.y + 0.15) / 0.75);
    const sky = [0.92, 0.95, 1.0];
    const gnd = [0.18, 0.2, 0.24];
    const box = Math.pow(clamp(r.dot(lights[0].d)), 24) * 3.0 + Math.pow(clamp(r.dot(lights[2].d)), 30) * 2.0;
    return [0, 1, 2].map((j) => gnd[j] + (sky[j] - gnd[j]) * t * t * (3 - 2 * t) + box);
  };
  const zb = new Float32Array(w * h).fill(Infinity);
  const img = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = y / h;
      const i = (y * w + x) * 3;
      img[i] = 0.86 - 0.12 * v;
      img[i + 1] = 0.89 - 0.11 * v;
      img[i + 2] = 0.93 - 0.09 * v;
    }
  const tris = [];
  scene.traverse((o) => {
    if (!o.isMesh || !o.visible) return;
    let vis = true;
    o.traverseAncestors((a) => (vis &&= a.visible));
    if (!vis) return;
    const g = o.geometry;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const idx = g.index;
    const mw = o.matrixWorld;
    const nm = new Matrix4().copy(mw).invert().transpose();
    const P = [];
    const N = [];
    const a = new Vector3();
    for (let k = 0; k < pos.count; k++) {
      P.push(a.fromBufferAttribute(pos, k).applyMatrix4(mw).clone());
      N.push(a.fromBufferAttribute(nor, k).applyMatrix4(nm).normalize().clone());
    }
    const m = o.material;
    const lin = m.color.clone();
    const em = m.emissive && m.emissiveIntensity ? m.emissive.clone().multiplyScalar(m.emissiveIntensity) : null;
    const t = {
      col: [lin.r, lin.g, lin.b],
      em: em && em.r + em.g + em.b > 0 ? [em.r, em.g, em.b] : null,
      alpha: m.transparent ? m.opacity : 1,
      metal: m.metalness ?? 0,
      rough: m.roughness ?? 0.5,
      cc: m.clearcoat ?? 0,
    };
    const n = idx ? idx.count : pos.count;
    for (let k = 0; k < n; k += 3) {
      const ia = idx ? idx.getX(k) : k;
      const ib = idx ? idx.getX(k + 1) : k + 1;
      const ic = idx ? idx.getX(k + 2) : k + 2;
      tris.push({ m: t, p: [P[ia], P[ib], P[ic]], n: [N[ia], N[ib], N[ic]] });
    }
  });
  const proj = (p) => {
    const q = p.clone().applyMatrix4(view);
    const zc = -q.z;
    return [w / 2 + (q.x * f * w) / 2 / aspect / zc, h / 2 - (q.y * f * h) / 2 / zc, zc];
  };
  const shade = (t, nrm, wp) => {
    const V = eye.clone().sub(wp).normalize();
    let nn = nrm;
    if (nn.dot(V) < 0) nn = nn.clone().negate();
    const R = V.clone().negate().reflect(nn);
    const e = env(R);
    const out = [0, 0, 0];
    const rough = t.rough;
    const sh = 4 + (1 - rough) * (1 - rough) * 220;
    const fres = 0.04 + 0.96 * Math.pow(1 - clamp(nn.dot(V)), 5);
    for (let j = 0; j < 3; j++) {
      const base = t.col[j];
      let diff = (0.22 + 0.16 * nn.y) * (1 - t.metal);
      let spec = 0;
      for (const L of lights) {
        const ndl = clamp(nn.dot(L.d));
        diff += ndl * L.k * L.c[j] * (1 - t.metal) * 0.95;
        const Hh = L.d.clone().add(V).normalize();
        spec += Math.pow(clamp(nn.dot(Hh)), sh) * L.k * L.c[j] * (0.15 + 0.85 * (1 - rough)) * (sh / 60) * 0.35;
      }
      const refl = e[j] * (t.metal ? base * (0.35 + 0.65 * (1 - rough)) : fres * (1 - rough) * 0.6 + t.cc * fres * 0.5);
      out[j] = base * diff + spec * (t.metal ? base + 0.2 : 0.6) + refl + (t.em ? t.em[j] * 0.45 : 0);
    }
    return out;
  };
  const draw = (t) => {
    const sp = t.p.map(proj);
    if (sp.some((s) => s[2] <= 0.01)) return;
    const [A, B, C] = sp;
    const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(area) < 1e-9) return;
    const x0 = Math.max(0, Math.floor(Math.min(A[0], B[0], C[0])));
    const x1 = Math.min(w - 1, Math.ceil(Math.max(A[0], B[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], B[1], C[1])));
    const y1 = Math.min(h - 1, Math.ceil(Math.max(A[1], B[1], C[1])));
    const iz = [1 / A[2], 1 / B[2], 1 / C[2]];
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((B[0] - px) * (C[1] - py) - (B[1] - py) * (C[0] - px)) / area;
        const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = 1 / (w0 * iz[0] + w1 * iz[1] + w2 * iz[2]);
        const i = y * w + x;
        if (z >= zb[i]) continue;
        const b0 = w0 * iz[0] * z;
        const b1 = w1 * iz[1] * z;
        const b2 = w2 * iz[2] * z;
        const nn = t.n[0].clone().multiplyScalar(b0).addScaledVector(t.n[1], b1).addScaledVector(t.n[2], b2).normalize();
        const wp = t.p[0].clone().multiplyScalar(b0).addScaledVector(t.p[1], b1).addScaledVector(t.p[2], b2);
        const col = shade(t.m, nn, wp);
        if (t.m.alpha < 1) {
          for (let j = 0; j < 3; j++) img[i * 3 + j] = img[i * 3 + j] * (1 - t.m.alpha) + col[j] * t.m.alpha;
          continue;
        }
        zb[i] = z;
        for (let j = 0; j < 3; j++) img[i * 3 + j] = col[j];
      }
  };
  const opaque = tris.filter((t) => t.m.alpha >= 1);
  const glass = tris.filter((t) => t.m.alpha < 1);
  for (const t of opaque) draw(t);
  const depth = (t) => proj(t.p[0].clone().add(t.p[1]).add(t.p[2]).multiplyScalar(1 / 3))[2];
  glass.sort((a, b) => depth(b) - depth(a));
  for (const t of glass) draw(t);
  // Даунсэмпл + тон.
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) {
    raw[y * (W * 3 + 1)] = 0;
    for (let x = 0; x < W; x++)
      for (let j = 0; j < 3; j++) {
        let s = 0;
        for (let dy = 0; dy < ss; dy++) for (let dx = 0; dx < ss; dx++) s += img[((y * ss + dy) * w + x * ss + dx) * 3 + j];
        const lin = aces((s / (ss * ss)) * 1.05);
        raw[y * (W * 3 + 1) + 1 + x * 3 + j] = Math.round(Math.pow(lin, 1 / 2.2) * 255);
      }
  }
  return pngEncode(raw, W, H);
}

export function savePreview(png, webpPath) {
  const tmp = webpPath.replace(/\.webp$/, '.png');
  writeFileSync(tmp, png);
  execFileSync('convert', [tmp, '-quality', '82', webpPath]);
  unlinkSync(tmp);
}

function pngEncode(raw, W, H) {
  const table = new Uint32Array(256).map((_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b) => {
    let c = 0xffffffff;
    for (const x of b) c = table[(c ^ x) & 0xff] ^ (c >>> 8);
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
