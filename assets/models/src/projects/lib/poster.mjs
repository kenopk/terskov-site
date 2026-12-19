/* global Buffer */
/**
 * Постеры витрин и статичный кадр дрона без браузера и без WebGL:
 * GLB → GLTFLoader (three) → программный растеризатор с отложенным
 * затенением → PNG (RGB или RGBA) → WebP (ImageMagick `convert`, ≤ maxKB).
 *
 * Свет — «студия на тёмной сцене» гибрида (дизайнер Б, README направления Б,
 * «Свет дрона»): ключевой холодно-белый #F2F6FF сверху-слева-спереди,
 * контровой #9FD8FF снизу-сзади («свет горизонта», обводит кромки),
 * полусфера #6F8FC0 / #05070D, окружение для отражений — тёмный верх,
 * яркая полоса горизонта, софтбокс ключа (зеркальный блик на лаке маски).
 * Свет задан в системе КАМЕРЫ — все постеры освещены одинаково при любом ракурсе.
 *
 * Модель затенения: GGX + Шлик (аналитические источники), лак (clearcoat)
 * вторым слоем, отражения окружения с размытием по шероховатости,
 * карта теней ключевого света (PCF), мягкая контактная тень на «полу»,
 * свечение эмиссии (bloom), кольцо-подставка, Neutral или ACES, sRGB. Фон — градиент ночного неба Б
 * (#0A1426 → #1B2C4A у горизонта → #070F1E) с мягким пятном света за объектом.
 *
 * Это статичная картинка для режима без WebGL, а не снимок сцены сайта.
 */
import { writeFileSync, unlinkSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { Color, Matrix4, Vector3 } from 'three';

const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const aces = (x) => clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14));
const lin = (hex) => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Палитра гибрида (direction-b/README.md, таблица цветов). */
export const NIGHT = {
  skyTop: lin('#0A1426'),
  dusk: lin('#1B2C4A'),
  earth: lin('#070F1E'),
  glow: lin('#9FD8FF'),
  key: lin('#F2F6FF'),
  rim: lin('#9FD8FF'),
  hemiSky: lin('#6F8FC0'),
  hemiGround: lin('#05070D'),
};

/**
 * Свет по умолчанию — design-tokens.json → studio (дизайнер Б, spec гибрида §10.1).
 * Камера: +x вправо, +y вверх, +z к зрителю; dir — направление НА источник.
 * Окружение: два софтбокса из токенов (белая полоса слева сверху, голубая справа
 * сзади) + полоса-софтбокс за объектом на высоте камеры (даёт градиент-блик на
 * плоском лаке маски — «зеркальный блик», просьба руководителя) + слабая полоса
 * горизонта. Тон-маппинг Neutral (Khronos PBR Neutral), экспозиция 1,0.
 */
export const STUDIO = {
  lights: [
    { dir: [-0.55, 0.75, 0.55], color: lin('#F4F7FF'), k: 2.6, shadow: true },
    { dir: [0.6, 0.35, -0.75], color: lin('#9FD8FF'), k: 3.2 },
    { dir: [-0.7, 0.2, -0.65], color: lin('#8FD3FF'), k: 1.6 },
  ],
  hemi: { sky: NIGHT.hemiSky, ground: NIGHT.hemiGround, k: 0.35 },
  env: {
    k: 1.0,
    band: NIGHT.glow,
    bandK: 0.3,
    top: lin('#0C1424'),
    bottom: lin('#03050A'),
    boxes: [
      { pos: [-2, 2.5, 1.5], size: [3, 0.6], color: lin('#FFFFFF'), k: 6 * 0.55 },
      { pos: [2.5, 1.2, -2], size: [0.4, 3], color: lin('#9FD8FF'), k: 3 * 0.55 },
    ],
    stripElevOffsetDeg: 3,
    stripHalfDeg: [34, 2.5],
    stripK: 2.2,
  },
  plinth: { color: lin('#8FD3FF'), opacity: 0.22, radius: 0.5, px: 1.5 }, // в токенах 0,62 диагонали; на постере 0,5 — кольцо не режется краем кадра
  shadowOpacity: 0.6,
  toneMapping: 'neutral',
  exposure: 1.0,
};

/** Khronos PBR Neutral (как NeutralToneMapping в three). */
export function neutral([r, g, b]) {
  const x = Math.min(r, g, b);
  const off = x < 0.08 ? x - 6.25 * x * x : 0.04;
  r -= off;
  g -= off;
  b -= off;
  const peak = Math.max(r, g, b);
  const sc = 0.76;
  if (peak < sc) return [r, g, b];
  const d = 1 - sc;
  const np = 1 - (d * d) / (peak + d - sc);
  const k = np / peak;
  const t = 1 - 1 / (0.15 * (peak - np) + 1);
  return [r, g, b].map((c) => c * k * (1 - t) + np * t);
}

function basisOf(eye, tgt) {
  const back = eye.clone().sub(tgt).normalize();
  const right = new Vector3(0, 1, 0).cross(back).normalize();
  const up = back.clone().cross(right).normalize();
  return { right, up, back };
}
const toWorld = (B, d) =>
  B.right.clone().multiplyScalar(d[0]).addScaledVector(B.up, d[1]).addScaledVector(B.back, d[2]).normalize();

/** Собрать треугольники видимых мешей (мировые координаты). */
function collect(scene) {
  const tris = [];
  scene.updateMatrixWorld(true);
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
      N.push(nor ? a.fromBufferAttribute(nor, k).applyMatrix4(nm).normalize().clone() : new Vector3(0, 1, 0));
    }
    const m = o.material;
    const em = m.emissive && m.emissiveIntensity ? m.emissive.clone().multiplyScalar(m.emissiveIntensity) : null;
    const t = {
      name: m.name,
      col: [m.color.r, m.color.g, m.color.b],
      em: em && em.r + em.g + em.b > 0.001 ? [em.r, em.g, em.b] : null,
      alpha: m.transparent ? m.opacity : 1,
      metal: m.metalness ?? 0,
      rough: Math.max(0.04, m.roughness ?? 0.5),
      cc: m.clearcoat ?? 0,
      ccr: Math.max(0.03, m.clearcoatRoughness ?? 0.1),
      fx: /^fx_/.test(m.name ?? ''),
    };
    const n = idx ? idx.count : pos.count;
    for (let k = 0; k < n; k += 3) {
      const ia = idx ? idx.getX(k) : k;
      const ib = idx ? idx.getX(k + 1) : k + 1;
      const ic = idx ? idx.getX(k + 2) : k + 2;
      tris.push({ m: t, p: [P[ia], P[ib], P[ic]], n: [N[ia], N[ib], N[ic]] });
    }
  });
  return tris;
}

/** Растеризация треугольника: cb(x, y, z, b0, b1, b2). Проекция proj(p) → [sx, sy, z]. */
function raster(sp, w, h, cb) {
  const [A, B, C] = sp;
  const area = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
  if (Math.abs(area) < 1e-12) return;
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
      cb(x, y, z, w0 * iz[0] * z, w1 * iz[1] * z, w2 * iz[2] * z);
    }
}

function blur(src, w, h, r) {
  if (r < 0.5) return src;
  const k = [];
  const R = Math.ceil(r * 2.5);
  let s = 0;
  for (let i = -R; i <= R; i++) {
    const v = Math.exp(-(i * i) / (2 * r * r));
    k.push(v);
    s += v;
  }
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -R; i <= R; i++) a += src[y * w + clamp(x + i, 0, w - 1)] * k[i + R];
      tmp[y * w + x] = a;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let a = 0;
      for (let i = -R; i <= R; i++) a += tmp[clamp(y + i, 0, h - 1) * w + x] * k[i + R];
      out[y * w + x] = a;
    }
  return out;
}

/**
 * cam = { azimuthDeg, elevationDeg, distance (в радиусах сферы), fovDeg, target? }
 * opts: W, H, ss, radius, center, light (STUDIO), transparent (без фона и пола),
 * floorY (мировая высота пола; по умолчанию — низ габарита), frame [dx, dy] — сдвиг
 * объекта в кадре (доли полукадра), glow — пятно света за объектом.
 */
export function renderPoster(scene, cam, opts = {}) {
  const { W = 1200, H = 800, ss = 2, radius = 1, center = new Vector3(), light = STUDIO, transparent = false } = opts;
  const w = W * ss;
  const h = H * ss;
  const D = Math.PI / 180;
  const az = cam.azimuthDeg * D;
  const el = cam.elevationDeg * D;
  const tgt = new Vector3(...(cam.target ?? [0, 0, 0])).add(center);
  const dirC = new Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el));
  const f = 1 / Math.tan((cam.fovDeg * D) / 2);
  const aspect = w / h;
  let eye;
  let view;
  let fx0 = 0;
  let fy0 = 0;
  const setup = (dist) => {
    eye = dirC.clone().multiplyScalar(dist * radius).add(tgt);
    view = new Matrix4().lookAt(eye, tgt, new Vector3(0, 1, 0)).setPosition(eye).invert();
  };
  const proj = (p) => {
    const q = p.clone().applyMatrix4(view);
    const zc = -q.z;
    return [w / 2 + (q.x * f * w) / 2 / aspect / zc + (fx0 * w) / 2, h / 2 - (q.y * f * h) / 2 / zc - (fy0 * h) / 2, zc];
  };
  const tris = collect(scene);
  // Кадрирование: объект занимает долю fit кадра (по большей стороне рамки), центр рамки — в центре кадра (+ сдвиг frame).
  let dist = cam.distance;
  setup(dist);
  if (opts.fit) {
    const pts = [];
    for (let k = 0; k < tris.length; k += Math.max(1, Math.floor(tris.length / 6000))) pts.push(...tris[k].p);
    for (let it = 0; it < 4; it++) {
      fx0 = 0;
      fy0 = 0;
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const p of pts) {
        const [sx, sy] = proj(p);
        x0 = Math.min(x0, sx);
        x1 = Math.max(x1, sx);
        y0 = Math.min(y0, sy);
        y1 = Math.max(y1, sy);
      }
      const k = Math.max((x1 - x0) / (w * opts.fit), (y1 - y0) / (h * opts.fit));
      if (it < 3) {
        dist *= 0.35 + 0.65 * k;
        setup(dist);
      } else {
        const [ox, oy] = opts.frame ?? [0, 0];
        fx0 = -(((x0 + x1) / 2 - w / 2) / (w / 2)) + ox;
        fy0 = (((y0 + y1) / 2 - h / 2) / (h / 2)) + oy;
      }
    }
  } else [fx0, fy0] = opts.frame ?? [0, 0];
  const B = basisOf(eye, tgt);
  const lights = light.lights.map((L) => ({ ...L, d: toWorld(B, L.dir) }));
  const key = lights.find((L) => L.shadow) ?? lights[0];
  // Габарит для пола и теней.
  let minY = Infinity;
  const bmin = new Vector3(Infinity, Infinity, Infinity);
  const bmax = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const t of tris)
    for (const p of t.p) {
      bmin.min(p);
      bmax.max(p);
      minY = Math.min(minY, p.y);
    }
  const floorY = opts.floorY ?? minY - radius * 0.015;
  const plc = opts.plinthCenter ?? bmin.clone().add(bmax).multiplyScalar(0.5);
  const plR = (opts.plinthDiag ?? bmax.distanceTo(bmin)) * (light.plinth?.radius ?? 0.62);

  // --- Карта теней ключевого света (ортографическая) ---
  const SM = 1400;
  const lz = key.d.clone();
  const lx = new Vector3(0, 1, 0).cross(lz);
  if (lx.lengthSq() < 1e-6) lx.set(1, 0, 0);
  lx.normalize();
  const ly = lz.clone().cross(lx).normalize();
  const span = radius * 2.6;
  const smProj = (p) => {
    const d = p.clone().sub(center);
    return [((d.dot(lx) / span) * 0.5 + 0.5) * SM, ((d.dot(ly) / span) * 0.5 + 0.5) * SM, radius * 4 - d.dot(lz)];
  };
  const smap = new Float32Array(SM * SM).fill(Infinity);
  for (const t of tris) {
    if (t.m.alpha < 0.5 || t.m.fx || t.m.em) continue;
    const sp = t.p.map(smProj);
    const A = sp[0];
    const Bp = sp[1];
    const C = sp[2];
    const area = (Bp[0] - A[0]) * (C[1] - A[1]) - (Bp[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(area) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor(Math.min(A[0], Bp[0], C[0])));
    const x1 = Math.min(SM - 1, Math.ceil(Math.max(A[0], Bp[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], Bp[1], C[1])));
    const y1 = Math.min(SM - 1, Math.ceil(Math.max(A[1], Bp[1], C[1])));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((Bp[0] - px) * (C[1] - py) - (Bp[1] - py) * (C[0] - px)) / area;
        const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const z = w0 * A[2] + w1 * Bp[2] + w2 * C[2];
        const i = y * SM + x;
        if (z < smap[i]) smap[i] = z;
      }
  }
  const bias = radius * 0.006;
  const shadowAt = (p, nrm) => {
    const q = p.clone().addScaledVector(nrm, radius * 0.004);
    const [sx, sy, sz] = smProj(q);
    let lit = 0;
    let n = 0;
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const xi = Math.floor(sx) + dx * 1;
        const yi = Math.floor(sy) + dy * 1;
        n++;
        if (xi < 0 || yi < 0 || xi >= SM || yi >= SM) {
          lit++;
          continue;
        }
        if (sz - bias <= smap[yi * SM + xi]) lit++;
      }
    return lit / n;
  };

  // --- Контактная тень: вид сверху, покрытие с весом по высоте над полом ---
  const CS = 420;
  const cspan = radius * 2.4;
  const cx0 = center.x;
  const cz0 = center.z;
  const near = new Float32Array(CS * CS);
  const far = new Float32Array(CS * CS);
  const top = (p) => [((p.x - cx0) / cspan + 0.5) * CS, ((p.z - cz0) / cspan + 0.5) * CS, p.y - floorY];
  for (const t of tris) {
    if (t.m.alpha < 0.3 || t.m.fx) continue;
    const sp = t.p.map(top);
    const A = sp[0];
    const Bp = sp[1];
    const C = sp[2];
    const area = (Bp[0] - A[0]) * (C[1] - A[1]) - (Bp[1] - A[1]) * (C[0] - A[0]);
    if (Math.abs(area) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(A[0], Bp[0], C[0])));
    const x1 = Math.min(CS - 1, Math.ceil(Math.max(A[0], Bp[0], C[0])));
    const y0 = Math.max(0, Math.floor(Math.min(A[1], Bp[1], C[1])));
    const y1 = Math.min(CS - 1, Math.ceil(Math.max(A[1], Bp[1], C[1])));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const px = x + 0.5;
        const py = y + 0.5;
        const w0 = ((Bp[0] - px) * (C[1] - py) - (Bp[1] - py) * (C[0] - px)) / area;
        const w1 = ((C[0] - px) * (A[1] - py) - (C[1] - py) * (A[0] - px)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const hh = Math.max(0, w0 * A[2] + w1 * Bp[2] + w2 * C[2]);
        const i = y * CS + x;
        near[i] = Math.max(near[i], Math.exp(-hh / (radius * 0.05)));
        far[i] = Math.max(far[i], Math.exp(-hh / (radius * 0.5)));
      }
  }
  const nearB = blur(near, CS, CS, CS * 0.006);
  const farB = blur(far, CS, CS, CS * 0.035);
  const contactAt = (x, z) => {
    const u = ((x - cx0) / cspan + 0.5) * CS;
    const v = ((z - cz0) / cspan + 0.5) * CS;
    if (u < 0 || v < 0 || u >= CS - 1 || v >= CS - 1) return 0;
    const i = Math.floor(v) * CS + Math.floor(u);
    return clamp(0.75 * nearB[i] + 0.45 * farB[i]);
  };

  // --- Окружение (для отражений) ---
  const E = light.env;
  const kb = toWorld(B, light.lights[0].dir);
  const rb = toWorld(B, light.lights[1].dir);
  // Софтбоксы-прямоугольники в системе камеры: центр, касательные, угловые полуразмеры.
  const boxes = (E.boxes ?? []).map((bx) => {
    const c = toWorld(B, bx.pos);
    const dist = Math.hypot(...bx.pos);
    const u = new Vector3(0, 1, 0).cross(c).normalize();
    const v = c.clone().cross(u).normalize();
    return { c, u, v, ha: Math.atan2(bx.size[0] / 2, dist), hb: Math.atan2(bx.size[1] / 2, dist), color: bx.color, k: bx.k };
  });
  const hb = new Vector3(-B.back.x, 0, -B.back.z).normalize();
  const stripAz = Math.atan2(hb.x, hb.z);
  const env = (r) => {
    const yy = r.y;
    const t = smooth(-0.3, 0.6, yy);
    const out = [0, 1, 2].map((j) => E.bottom[j] + (E.top[j] - E.bottom[j]) * t);
    const band = Math.exp(-((yy + 0.02) * (yy + 0.02)) / 0.004) * (E.bandK ?? 0);
    for (let j = 0; j < 3; j++) out[j] += band * E.band[j];
    for (const bx of boxes) {
      const z = r.dot(bx.c);
      if (z <= 0) continue;
      const a = Math.abs(Math.atan2(r.dot(bx.u), z));
      const b = Math.abs(Math.atan2(r.dot(bx.v), z));
      const soft = 0.03;
      const m = (1 - smooth(bx.ha - soft, bx.ha + soft, a)) * (1 - smooth(bx.hb - soft, bx.hb + soft, b));
      if (m > 0) for (let j = 0; j < 3; j++) out[j] += m * bx.k * bx.color[j];
    }
    if (E.softbox) {
      const sb = Math.pow(clamp(r.dot(kb)), 40) * E.softbox;
      const rs = Math.pow(clamp(r.dot(rb)), 30) * 2.2;
      for (let j = 0; j < 3; j++) out[j] += sb * light.lights[0].color[j] + rs * light.lights[1].color[j];
    }
    if (E.stripK) {
      // Полоса-софтбокс за объектом (по азимуту камеры + 180°): градиент-блик на плоском лаке.
      const elev = Math.asin(clamp(r.y, -1, 1)) / D;
      let daz = (Math.atan2(r.x, r.z) - stripAz) / D;
      daz = ((daz + 540) % 360) - 180;
      const [ha, he] = E.stripHalfDeg ?? [36, 7];
      const ov =
        (1 - smooth(he, he + 3.5, Math.abs(elev - (cam.elevationDeg + (E.stripElevOffsetDeg ?? 3))))) * (1 - smooth(ha, ha + 18, Math.abs(daz))) * E.stripK;
      for (let j = 0; j < 3; j++) out[j] += ov * light.lights[0].color[j];
    }
    return out.map((x) => x * E.k);
  };
  // Размытое окружение: среднее по конусу (детерминированные отсчёты).
  const CONE = [];
  for (let i = 0; i < 8; i++) {
    const a = i * 2.39996;
    const rr = Math.sqrt((i + 0.5) / 8);
    CONE.push([Math.cos(a) * rr, Math.sin(a) * rr]);
  }
  const envBlur = (R, rough) => {
    const spread = rough * rough * 1.2;
    if (spread < 0.01) return env(R);
    const t1 = Math.abs(R.y) < 0.9 ? new Vector3(0, 1, 0).cross(R).normalize() : new Vector3(1, 0, 0).cross(R).normalize();
    const t2 = R.clone().cross(t1);
    const acc = [0, 0, 0];
    for (const [u, v] of CONE) {
      const d = R.clone().addScaledVector(t1, u * spread).addScaledVector(t2, v * spread).normalize();
      const e = env(d);
      for (let j = 0; j < 3; j++) acc[j] += e[j] / CONE.length;
    }
    return acc;
  };

  const ggx = (nh, a) => {
    const a2 = a * a;
    const d = nh * nh * (a2 - 1) + 1;
    return a2 / (Math.PI * d * d);
  };
  const shade = (t, nrm, wp, withShadow = true) => {
    const V = eye.clone().sub(wp).normalize();
    let nn = nrm;
    if (nn.dot(V) < 0) nn = nn.clone().negate();
    const nv = clamp(nn.dot(V), 1e-3);
    const R = V.clone().negate().reflect(nn);
    const F0 = t.metal > 0.5 ? t.col : [0.04, 0.04, 0.04];
    const fres = Math.pow(1 - nv, 5);
    const F = F0.map((c) => c + (1 - c) * fres);
    const a = t.rough * t.rough;
    const out = [0, 0, 0];
    const hemiT = 0.5 + 0.5 * nn.y;
    const sh = withShadow ? shadowAt(wp, nn) : 1;
    const ccF = 0.04 + 0.96 * fres;
    for (let j = 0; j < 3; j++) {
      const amb = (light.hemi.ground[j] + (light.hemi.sky[j] - light.hemi.ground[j]) * hemiT) * light.hemi.k;
      out[j] += t.col[j] * amb * (1 - t.metal);
    }
    for (const L of lights) {
      const nl = nn.dot(L.d);
      if (nl <= 0) continue;
      const vis = L === key ? sh : 1;
      const Hh = L.d.clone().add(V).normalize();
      const nh = clamp(nn.dot(Hh));
      const spec = ggx(nh, Math.max(a, 0.02)) * 0.25 / Math.max(0.1, nv);
      const ccSpec = t.cc ? ggx(nh, Math.max(t.ccr * t.ccr, 0.01)) * 0.25 / Math.max(0.1, nv) * ccF * t.cc : 0;
      for (let j = 0; j < 3; j++) {
        const diff = (t.col[j] / Math.PI) * (1 - t.metal) * (1 - F[j]) * Math.PI * 0.9;
        out[j] += (diff + spec * F[j] + ccSpec) * nl * L.color[j] * L.k * vis;
      }
    }
    // Контровой «ободок» по силуэту (Френель) — читаемость тёмных деталей на тёмном фоне.
    const rimL = lights[1];
    const back = clamp(-V.dot(rimL.d) * 0.5 + 0.5);
    const rimTerm = Math.pow(1 - nv, 3) * back * 0.35;
    const e = envBlur(R, t.rough);
    const ec = t.cc ? envBlur(R, t.ccr) : null;
    for (let j = 0; j < 3; j++) {
      out[j] += e[j] * F[j] * (t.metal > 0.5 ? 1 : 1 - t.rough * 0.6);
      if (ec) out[j] += ec[j] * ccF * t.cc;
      out[j] += rimTerm * rimL.color[j] * (0.3 + t.col[j]);
      if (t.em) out[j] += t.em[j] * 0.55;
    }
    return out;
  };

  // --- Фон ---
  const [ocx, ocy] = proj(center);
  const bg = (x, y) => {
    const v = y / h;
    const hz = opts.horizon ?? 0.66;
    let c;
    if (v < hz) {
      const t = Math.pow(v / hz, 1.6);
      c = [0, 1, 2].map((j) => NIGHT.skyTop[j] + (NIGHT.dusk[j] - NIGHT.skyTop[j]) * t);
    } else {
      const t = smooth(0, 1, (v - hz) / (1 - hz));
      c = [0, 1, 2].map((j) => NIGHT.dusk[j] * 0.85 + (NIGHT.earth[j] - NIGHT.dusk[j] * 0.85) * t);
    }
    // Тонкая линия атмосферы на горизонте (как в Б).
    const dv = (v - hz) * h;
    const line = Math.exp(-(dv * dv) / (2 * (ss * 1.2) ** 2)) * 0.18 + Math.exp(-Math.abs(dv) / (h * 0.03)) * 0.05;
    // Пятно света за объектом.
    const dx = (x - ocx) / (w * 0.42);
    const dy = (y - ocy) / (h * 0.55);
    const glow = Math.exp(-(dx * dx + dy * dy) * 1.4) * (opts.glow ?? 0.22);
    // Виньетка.
    const vx = x / w - 0.5;
    const vy = y / h - 0.5;
    const vig = 1 - 0.55 * (vx * vx + vy * vy);
    return c.map((cc, j) => (cc + line * NIGHT.glow[j] + glow * lin('#2C4A7E')[j]) * vig);
  };

  // --- G-буфер ---
  const zb = new Float32Array(w * h).fill(Infinity);
  const tb = new Int32Array(w * h).fill(-1);
  const bb = new Float32Array(w * h * 2);
  const opaque = [];
  const glass = [];
  tris.forEach((t) => (t.m.alpha >= 0.999 ? opaque : glass).push(t));
  opaque.forEach((t, ti) => {
    const sp = t.p.map(proj);
    if (sp.some((s) => s[2] <= 0.01)) return;
    raster(sp, w, h, (x, y, z, b0, b1) => {
      const i = y * w + x;
      if (z >= zb[i]) return;
      zb[i] = z;
      tb[i] = ti;
      bb[i * 2] = b0;
      bb[i * 2 + 1] = b1;
    });
  });

  const img = new Float32Array(w * h * 3);
  const alpha = new Float32Array(w * h);
  const bloomSrc = new Float32Array(w * h * 3);
  const ray = new Vector3();
  const fl = Math.tan((cam.fovDeg * D) / 2);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const ti = tb[i];
      if (ti < 0) {
        if (transparent) continue;
        let c = bg(x, y);
        // Пол: луч камеры ∩ плоскость y = floorY → контактная тень и мягкое пятно.
        const ndx = ((x + 0.5 - (fx0 * w) / 2) / w) * 2 - 1;
        const ndy = 1 - ((y + 0.5 + (fy0 * h) / 2) / h) * 2;
        ray.copy(B.right).multiplyScalar(ndx * fl * aspect).addScaledVector(B.up, ndy * fl).addScaledVector(B.back, -1).normalize();
        if (ray.y < -1e-4) {
          const tt = (floorY - eye.y) / ray.y;
          if (tt > 0) {
            const px = eye.x + ray.x * tt;
            const pz = eye.z + ray.z * tt;
            const d2 = ((px - center.x) ** 2 + (pz - center.z) ** 2) / (radius * radius);
            const pool = Math.exp(-d2 * 0.9) * (opts.pool ?? 0.05);
            const sh = contactAt(px, pz);
            const fade = Math.exp(-d2 * 0.25);
            c = c.map((cc, j) => (cc + pool * NIGHT.glow[j] * 0.6) * (1 - (light.shadowOpacity ?? 0.8) * sh * fade));
            // Кольцо-подставка (студия, spec §10.2): радиус — доля диагонали габарита.
            if (light.plinth && !opts.noPlinth) {
              const pl = light.plinth;
              const d = Math.hypot(px - plc.x, pz - plc.z);
              const pixW = (tt * 2 * fl) / h; // мир на пиксель (поперёк луча)
              const lw = pl.px * ss * pixW * 0.5;
              const ring = Math.exp(-(((d - plR) / Math.max(lw, 1e-6)) ** 2)) * pl.opacity;
              c = c.map((cc, j) => cc * (1 - ring) + pl.color[j] * ring * 1.4);
            }
          }
        }
        img.set(c, i * 3);
        continue;
      }
      const t = opaque[ti];
      const b0 = bb[i * 2];
      const b1 = bb[i * 2 + 1];
      const b2 = 1 - b0 - b1;
      const nn = t.n[0].clone().multiplyScalar(b0).addScaledVector(t.n[1], b1).addScaledVector(t.n[2], b2).normalize();
      const wp = t.p[0].clone().multiplyScalar(b0).addScaledVector(t.p[1], b1).addScaledVector(t.p[2], b2);
      const col = shade(t.m, nn, wp);
      img.set(col, i * 3);
      alpha[i] = 1;
      if (t.m.em) for (let j = 0; j < 3; j++) bloomSrc[i * 3 + j] = t.m.em[j];
    }
  // Прозрачные: сортировка от дальних к ближним.
  const depth = (t) => proj(t.p[0].clone().add(t.p[1]).add(t.p[2]).multiplyScalar(1 / 3))[2];
  glass.sort((a, b) => depth(b) - depth(a));
  for (const t of glass) {
    const sp = t.p.map(proj);
    if (sp.some((s) => s[2] <= 0.01)) continue;
    raster(sp, w, h, (x, y, z, b0, b1, b2) => {
      const i = y * w + x;
      if (z >= zb[i]) return;
      const nn = t.n[0].clone().multiplyScalar(b0).addScaledVector(t.n[1], b1).addScaledVector(t.n[2], b2).normalize();
      const wp = t.p[0].clone().multiplyScalar(b0).addScaledVector(t.p[1], b1).addScaledVector(t.p[2], b2);
      const col = shade(t.m, nn, wp, false);
      const a = t.m.alpha;
      if (t.m.fx) {
        // Эффекты — аддитивно.
        for (let j = 0; j < 3; j++) img[i * 3 + j] += (t.m.em?.[j] ?? col[j]) * a * 0.45;
      } else {
        // Стекло: цвет по альфе, блик — поверх целиком.
        for (let j = 0; j < 3; j++) img[i * 3 + j] = img[i * 3 + j] * (1 - a) + col[j] * a + col[j] * 0.25 * (1 - a);
      }
      alpha[i] = Math.max(alpha[i], a);
      if (t.m.em) for (let j = 0; j < 3; j++) bloomSrc[i * 3 + j] += t.m.em[j] * a;
    });
  }

  // Свечение: уменьшить ×4, размыть, сложить.
  const bw = Math.ceil(w / 4);
  const bh = Math.ceil(h / 4);
  const ch = [0, 1, 2].map(() => new Float32Array(bw * bh));
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) for (let j = 0; j < 3; j++) ch[j][((y / 4) | 0) * bw + ((x / 4) | 0)] += bloomSrc[(y * w + x) * 3 + j] / 16;
  const bl = ch.map((c) => {
    const a = blur(c, bw, bh, bw * 0.006);
    const b = blur(c, bw, bh, bw * 0.02);
    return a.map((v, k) => v * 0.9 + b[k] * 0.9);
  });
  const glowA = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const k = ((y / 4) | 0) * bw + ((x / 4) | 0);
      let s = 0;
      for (let j = 0; j < 3; j++) {
        img[(y * w + x) * 3 + j] += bl[j][k] * 0.7;
        s += bl[j][k];
      }
      glowA[y * w + x] = clamp(s * 0.5);
    }

  // Даунсэмпл + тон + sRGB.
  const ch4 = transparent ? 4 : 3;
  const raw = Buffer.alloc((W * ch4 + 1) * H);
  const exp = light.exposure ?? 1;
  for (let y = 0; y < H; y++) {
    raw[y * (W * ch4 + 1)] = 0;
    for (let x = 0; x < W; x++) {
      let A = 0;
      const acc = [0, 0, 0];
      for (let dy = 0; dy < ss; dy++)
        for (let dx = 0; dx < ss; dx++) {
          const k = (y * ss + dy) * w + x * ss + dx;
          const a = transparent ? Math.max(alpha[k], glowA[k]) : 1;
          A += a;
          for (let j = 0; j < 3; j++) acc[j] += img[k * 3 + j] * (transparent ? a : 1);
        }
      A /= ss * ss;
      const o = y * (W * ch4 + 1) + 1 + x * ch4;
      const rgb = [0, 1, 2].map((j) => {
        const v = acc[j] / (ss * ss);
        return (transparent ? (A > 1e-4 ? v / A : 0) : v) * exp;
      });
      const tm = light.toneMapping === 'neutral' ? neutral(rgb) : rgb.map(aces);
      for (let j = 0; j < 3; j++) {
        const dither = ((x * 7 + y * 13) % 5) / 5 - 0.4;
        const lc = clamp(tm[j]);
        const srgb = lc <= 0.0031308 ? lc * 12.92 : 1.055 * Math.pow(lc, 1 / 2.4) - 0.055;
        raw[o + j] = clamp(Math.round(srgb * 255 + dither * 0.6), 0, 255);
      }
      if (transparent) raw[o + 3] = Math.round(clamp(A) * 255);
    }
  }
  return { png: pngEncode(raw, W, H, transparent), bounds: { min: bmin, max: bmax }, distance: dist };
}

/** PNG → WebP не больше maxKB (качество снижается шагами). Возвращает байты. */
export function saveWebp(png, webpPath, { maxKB = 60, q0 = 84, alpha = false } = {}) {
  const tmp = webpPath.replace(/\.webp$/, '.tmp.png');
  writeFileSync(tmp, png);
  let q = q0;
  let size = Infinity;
  for (; q >= 40; q -= 4) {
    const args = [tmp, '-quality', String(q), '-define', 'webp:method=6'];
    if (alpha) args.push('-define', 'webp:alpha-quality=90');
    execFileSync('convert', [...args, webpPath]);
    size = statSync(webpPath).size;
    if (size <= maxKB * 1024) break;
  }
  unlinkSync(tmp);
  return { bytes: size, quality: q };
}

function pngEncode(raw, W, H, rgba) {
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
  ihdr[9] = rgba ? 6 : 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
