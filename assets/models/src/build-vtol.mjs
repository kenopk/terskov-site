/* global console, process, Blob, URL */
/**
 * Генератор собственной модели VTOL-квадроплана → assets/models/drone.glb.
 *
 *   node assets/models/src/build-vtol.mjs            # собрать drone.glb
 *   node assets/models/src/build-vtol.mjs --out x.glb
 *   node assets/models/src/build-vtol.mjs --raw      # без упаковки (float32, matrix)
 *
 * По умолчанию результат упаковывается ./pack-glb.mjs (matrix → TRS +
 * KHR_mesh_quantization): ≈ 1027 → 706 КиБ, сцена читает без декодеров.
 *
 * Модель — собственная разработка команды сайта по заказу владельца
 * (без сторонних файлов, марок, надписей и логотипов). Размеры условные
 * (метры), это НЕ характеристики какого-либо изделия: на сайте сцена
 * нормализует модель по описанной сфере.
 *
 * Оси: нос +Z, верх +Y, левая консоль (по полёту) +X — та же система,
 * что у заглушки src/scene/stub-vtol.ts. Узлы, которые читает сцена:
 *   prop_lift_0..3 — подъёмные винты, ось вращения локальная +Y через
 *     центр втулки; при повороте 0 лопасти лежат вдоль балки (±Z);
 *     порядок: 0 передний +X, 1 передний −X, 2 задний −X, 3 задний +X;
 *     направления вращения совпадают с propellers.spinDirection [1,−1,1,−1]
 *     (передняя кромка лопасти — по ходу вращения);
 *   prop_cruise — толкающий маршевый винт, ось локальная +Z;
 *   nav_light_left / nav_light_right / nav_light_tail — навигационные огни
 *     (красный на левой по полёту консоли +X, зелёный на правой −X, белый
 *     хвостовой), материалы nav_red / nav_green / nav_white с эмиссией —
 *     сцена может мигать ими через emissiveIntensity.
 *
 * Только three (установлен) и node ≥ 22. Экспорт — GLTFExporter из
 * three/examples (полифил FileReader поверх Blob.arrayBuffer).
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { packGLB } from './pack-glb.mjs';
import {
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  Scene,
  SphereGeometry,
  Vector3,
  Color,
} from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

const here = dirname(fileURLToPath(import.meta.url));
const argOut = process.argv.indexOf('--out');
const OUT =
  argOut > 0 ? resolve(process.argv[argOut + 1]) : resolve(here, '..', 'drone.glb');

const DEG = Math.PI / 180;
const v = (x, y, z) => new Vector3(x, y, z);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (t) => Math.min(1, Math.max(0, t));
const smooth = (t) => {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
};

/* ------------------------------------------------------------------ */
/* Материалы (PBR, без текстур)                                          */

const MAT = {
  composite: new MeshPhysicalMaterial({
    name: 'composite_white',
    // Белый лак: альбедо ≈ 0,8 (линейн.) — самый светлый объект кадра и на тёмной сцене;
    // лак 0,8 / 0,1 — узкий блик от полосы горизонта и ключевого света.
    color: new Color('#ECEFF2'),
    roughness: 0.34,
    metalness: 0,
    clearcoat: 0.8,
    clearcoatRoughness: 0.1,
  }),
  carbon: new MeshPhysicalMaterial({
    name: 'carbon_graphite',
    // Карбон чуть светлее «чёрной дыры» — контровой свет обводит балки на тёмном фоне.
    color: new Color('#272B31'),
    roughness: 0.38,
    metalness: 0.1,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
  }),
  prop: new MeshPhysicalMaterial({
    name: 'prop_carbon',
    color: new Color('#16181B'),
    roughness: 0.32,
    metalness: 0.05,
    clearcoat: 0.8,
    clearcoatRoughness: 0.18,
  }),
  metal: new MeshStandardMaterial({
    name: 'motor_metal',
    color: new Color('#A7AEB5'),
    roughness: 0.28,
    metalness: 0.9,
  }),
  bell: new MeshStandardMaterial({
    name: 'motor_bell',
    color: new Color('#3A3F46'),
    roughness: 0.34,
    metalness: 0.75,
  }),
  glass: new MeshPhysicalMaterial({
    name: 'glass_tinted',
    color: new Color('#1C2833'),
    roughness: 0.04,
    metalness: 0.1,
    ior: 1.5,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  }),
  gimbal: new MeshStandardMaterial({
    name: 'gimbal_body',
    color: new Color('#2B2F35'),
    roughness: 0.45,
    metalness: 0.3,
  }),
  lens: new MeshStandardMaterial({
    name: 'lens_glass',
    color: new Color('#05070A'),
    roughness: 0.02,
    metalness: 0.6,
  }),
  sensor: new MeshStandardMaterial({
    name: 'sensor_grey',
    color: new Color('#C9CED3'),
    roughness: 0.5,
    metalness: 0.05,
  }),
  navRed: new MeshStandardMaterial({
    name: 'nav_red',
    color: new Color('#FF3B30'),
    emissive: new Color('#FF2414'),
    emissiveIntensity: 4,
    roughness: 0.2,
    metalness: 0,
  }),
  navGreen: new MeshStandardMaterial({
    name: 'nav_green',
    color: new Color('#34D07A'),
    emissive: new Color('#12FF6A'),
    emissiveIntensity: 4,
    roughness: 0.2,
    metalness: 0,
  }),
  navWhite: new MeshStandardMaterial({
    name: 'nav_white',
    color: new Color('#FFFFFF'),
    emissive: new Color('#FFFFFF'),
    emissiveIntensity: 3.5,
    roughness: 0.2,
    metalness: 0,
  }),
};

/* ------------------------------------------------------------------ */
/* Сетка по кольцам                                                     */

/** Подписанный объём замкнутой сетки: > 0 — нормали наружу. */
function signedVolume(geo) {
  const p = geo.getAttribute('position');
  const idx = geo.getIndex();
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  let vol = 0;
  for (let i = 0; i < idx.count; i += 3) {
    a.fromBufferAttribute(p, idx.getX(i));
    b.fromBufferAttribute(p, idx.getX(i + 1));
    c.fromBufferAttribute(p, idx.getX(i + 2));
    vol += a.dot(b.clone().cross(c)) / 6;
  }
  return vol;
}

/**
 * Поверхность по кольцам одинаковой длины (кольцо — замкнутый контур).
 * Торцы закрываются веером к центру кольца. Нормали гладкие, наружу.
 */
function loft(rings, { capStart = true, capEnd = true } = {}) {
  const m = rings[0].length;
  for (const r of rings) if (r.length !== m) throw new Error('loft: кольца разной длины');
  const pos = [];
  const index = [];
  for (const ring of rings) for (const p of ring) pos.push(p.x, p.y, p.z);
  for (let j = 0; j < rings.length - 1; j++) {
    for (let k = 0; k < m; k++) {
      const a = j * m + k;
      const b = j * m + ((k + 1) % m);
      const c = (j + 1) * m + k;
      const d = (j + 1) * m + ((k + 1) % m);
      index.push(a, c, b, b, c, d);
    }
  }
  const cap = (ring, base, flip) => {
    const center = ring.reduce((s, p) => s.add(p), new Vector3()).multiplyScalar(1 / ring.length);
    const ci = pos.length / 3;
    pos.push(center.x, center.y, center.z);
    for (let k = 0; k < m; k++) {
      const a = base + k;
      const b = base + ((k + 1) % m);
      if (flip) index.push(ci, b, a);
      else index.push(ci, a, b);
    }
  };
  if (capStart) cap(rings[0], 0, false);
  if (capEnd) cap(rings[rings.length - 1], (rings.length - 1) * m, true);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  if (signedVolume(geo) < 0) {
    for (let i = 0; i < index.length; i += 3) {
      const t = index[i + 1];
      index[i + 1] = index[i + 2];
      index[i + 2] = t;
    }
    geo.setIndex(index);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Тело вращения вокруг оси Z: профиль [{z, r}], сегментов seg. */
function latheZ(profile, seg, { capStart = true, capEnd = true, cx = 0, cy = 0 } = {}) {
  const rings = profile.map(({ z, r, ry }) => {
    const ring = [];
    for (let k = 0; k < seg; k++) {
      const a = (k / seg) * Math.PI * 2;
      ring.push(v(cx + Math.cos(a) * r, cy + Math.sin(a) * (ry ?? r), z));
    }
    return ring;
  });
  return loft(rings, { capStart, capEnd });
}

/** Тело вращения вокруг оси Y: профиль [{y, r}]. */
function latheY(profile, seg, opts) {
  const g = latheZ(
    profile.map(({ y, r }) => ({ z: y, r })),
    seg,
    opts,
  );
  g.rotateX(-Math.PI / 2); // ось Z → ось Y
  g.computeVertexNormals();
  return g;
}

/** Профиль с фаской: перечень (z, r), где каждая кромка заменена двумя точками. */
function chamferedCylinder(z0, z1, r, ch) {
  return [
    { z: z0, r: r - ch },
    { z: z0 + ch * 0.3, r: r - ch * 0.3 },
    { z: z0 + ch, r },
    { z: z1 - ch, r },
    { z: z1 - ch * 0.3, r: r - ch * 0.3 },
    { z: z1, r: r - ch },
  ];
}

/* ------------------------------------------------------------------ */
/* Профиль крыла: NACA 4-digit с бороздками швов                         */

/** Абсциссы по косинусу + дополнительные (для швов). */
function chordSamples(n, extra = []) {
  const xs = new Set();
  for (let k = 0; k < n; k++) xs.add(+(0.5 * (1 - Math.cos((Math.PI * k) / (n - 1)))).toFixed(6));
  for (const e of extra) xs.add(+e.toFixed(6));
  return [...xs].sort((a, b) => a - b);
}

/**
 * Кольцо профиля в координатах (u — доля хорды от передней кромки,
 * w — доля хорды по толщине). Обход: задняя кромка сверху → передняя →
 * снизу → задняя. dip(x) — заглубление шва в долях хорды (0 — нет).
 */
function airfoilRing(xs, { m = 0, p = 0.4, t = 0.12 }, dip = () => 0) {
  const yt = (x) =>
    5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const camber = (x) =>
    m === 0
      ? [0, 0]
      : x < p
        ? [(m / (p * p)) * (2 * p * x - x * x), ((2 * m) / (p * p)) * (p - x)]
        : [
            (m / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * x - x * x),
            ((2 * m) / ((1 - p) * (1 - p))) * (p - x),
          ];
  const pt = (x, upper) => {
    const [yc, dy] = camber(x);
    const th = Math.atan(dy);
    const h = Math.max(yt(x) - dip(x), yt(x) * 0.25);
    const s = upper ? 1 : -1;
    return [x - s * h * Math.sin(th), yc + s * h * Math.cos(th)];
  };
  const ring = [];
  for (let k = xs.length - 1; k >= 0; k--) ring.push(pt(xs[k], true));
  for (let k = 1; k < xs.length; k++) ring.push(pt(xs[k], false));
  return ring;
}

/* ------------------------------------------------------------------ */
/* Общие размеры (условные метры)                                        */

const FUS = { zTail: -0.6, zNose: 0.6, w: 0.078, top: 0.085, bottom: 0.09, tailW: 0.026 };
const WING = {
  y0: 0.093, // хорда у корня
  zLE: 0.2,
  rootChord: 0.27,
  tipChord: 0.15,
  halfPlanar: 1.0,
  sweepLE: 4 * DEG,
  dihedral: 1.5 * DEG,
  hinge: 0.74, // доля хорды: ось элерона / закрылка
};
const BOOM = { x: 0.4, r: 0.0185, zFront: 0.575, zRear: -0.885 };
const LIFT = { zFront: 0.5, zRear: -0.4, R: 0.205 };
const SEAM = 0.0013; // глубина шва, м

/* ------------------------------------------------------------------ */
/* Фюзеляж: сечения — суперэллипс, гладкий нос, швы панелей             */

function fusShape(t) {
  // t: 0 — хвост, 1 — нос.
  const a = 0.42;
  const b = 0.78;
  const tailR = FUS.tailW / FUS.w;
  if (t <= a) return tailR + (1 - tailR) * (0.5 - 0.5 * Math.cos((Math.PI * t) / a));
  if (t <= b) return 1;
  const k = (t - b) / (1 - b);
  return Math.max(0, 1 - k ** 2.15) ** (1 / 2.2);
}

function fuselage() {
  const L = FUS.zNose - FUS.zTail;
  const zOf = (t) => FUS.zTail + t * L;
  const tOf = (z) => (z - FUS.zTail) / L;
  // Швы: носовой обтекатель, хвостовой конус — кольцом; люк сверху перед крылом.
  const ringSeams = [tOf(0.44), tOf(-0.27)];
  const hatch = { t0: tOf(0.225), t1: tOf(0.39), half: 34 * DEG };
  const eps = 0.0028 / L;
  const ts = new Set();
  const N = 64;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    // гуще у носа и хвоста
    ts.add(+(0.5 - 0.5 * Math.cos(Math.PI * u)).toFixed(6));
  }
  for (let i = 1; i < 12; i++) ts.add(+(0.9 + 0.1 * (i / 12) ** 0.7).toFixed(6));
  for (const g of [...ringSeams, hatch.t0, hatch.t1]) {
    ts.add(+(g - eps).toFixed(6));
    ts.add(+g.toFixed(6));
    ts.add(+(g + eps).toFixed(6));
  }
  const tList = [...ts].filter((t) => t >= 0 && t < 0.9995).sort((x, y) => x - y);

  // Углы: равномерно + столбцы для боковых швов люка (вокруг верха, 90°).
  const angles = new Set();
  const M = 72;
  for (let k = 0; k < M; k++) angles.add(+((k / M) * Math.PI * 2).toFixed(6));
  const top = Math.PI / 2;
  const dA = 1.6 * DEG;
  for (const s of [-1, 1]) {
    const a = top + s * hatch.half;
    angles.add(+(a - dA).toFixed(6));
    angles.add(+a.toFixed(6));
    angles.add(+(a + dA).toFixed(6));
  }
  const aList = [...angles].sort((x, y) => x - y);
  const near = (x, y) => Math.abs(x - y) < 1e-5;
  const isRingSeam = (t) => ringSeams.some((g) => near(t, +g.toFixed(6)));
  const isHatchEdgeT = (t) => near(t, +hatch.t0.toFixed(6)) || near(t, +hatch.t1.toFixed(6));
  const hatchSideA = aList.filter((a) =>
    [-1, 1].some((s) => near(a, +(top + s * hatch.half).toFixed(6))),
  );

  const rings = tList.map((t) => {
    const f = fusShape(t);
    const w = FUS.w * f;
    // Верх у крыла плоский (n больше) — крыло ложится на фюзеляж без щели.
    const wingZone = smooth((t - 0.38) / 0.06) * (1 - smooth((t - 0.7) / 0.06));
    const nTop = lerp(2.5, 3.6, wingZone);
    const nBot = 2.3;
    const hTop = FUS.top * f;
    const hBot = FUS.bottom * (t > 0.8 ? f ** 0.9 : f);
    // Линия центров: нос слегка опущен, хвост приподнят к оси маршевого мотора.
    const yc = -0.006 * smooth((t - 0.78) / 0.22) + 0.004 * (1 - smooth(t / 0.35));
    const ring = aList.map((a) => {
      const c = Math.cos(a);
      const s = Math.sin(a);
      const n = s >= 0 ? nTop : nBot;
      let x = w * Math.sign(c) * Math.abs(c) ** (2 / n);
      let y = (s >= 0 ? hTop : hBot) * Math.sign(s) * Math.abs(s) ** (2 / n);
      // швы
      let d = 0;
      if (isRingSeam(t)) d = SEAM;
      const inHatchA = Math.abs(a - top) <= hatch.half + 1e-6;
      if (isHatchEdgeT(t) && inHatchA) d = SEAM;
      if (hatchSideA.some((h) => near(h, a)) && t >= hatch.t0 - 1e-6 && t <= hatch.t1 + 1e-6)
        d = SEAM;
      if (d > 0) {
        const r = Math.hypot(x, y) || 1;
        const k = Math.max(0.5, 1 - d / r);
        x *= k;
        y *= k;
      }
      return v(x, y + yc, zOf(t));
    });
    return ring;
  });
  return loft(rings);
}

/* ------------------------------------------------------------------ */
/* Крыло: суженное, NACA 2412→2410, плавные винглеты, швы элеронов       */

/** Станции полукрыла: { x, y, zLE, chord, t, T (касательная), dipSpan, dipEnd }. */
function wingStations() {
  const W = WING;
  const st = [];
  const ctrl = [
    [0.12, 0.5], // закрылок
    [0.55, 0.93], // элерон
  ];
  const eps = 0.004;
  const xs = new Set();
  const NP = 30;
  for (let i = 0; i <= NP; i++) xs.add(+(W.halfPlanar * (i / NP)).toFixed(6));
  for (const [a, b] of ctrl)
    for (const e of [a, b]) for (const d of [-eps, 0, eps]) xs.add(+(e + d).toFixed(6));
  const planar = [...xs].sort((a, b) => a - b);
  const chordAt = (x) => lerp(W.rootChord, W.tipChord, x / W.halfPlanar);
  const tAt = (x) => lerp(0.13, 0.105, x / W.halfPlanar);
  const near = (a, b) => Math.abs(a - b) < 1e-5;
  for (const x of planar) {
    const onSpan = ctrl.some(([a, b]) => x >= a - 1e-6 && x <= b + 1e-6);
    const atEnd = ctrl.some(([a, b]) => near(x, a) || near(x, b));
    st.push({
      x,
      y: W.y0 + Math.tan(W.dihedral) * x,
      zLE: W.zLE - Math.tan(W.sweepLE) * x,
      chord: chordAt(x),
      t: tAt(x),
      T: v(1, Math.tan(W.dihedral), 0).normalize(),
      dipSpan: onSpan,
      dipEnd: atEnd,
    });
  }
  // Сопряжение с винглетом: дуга радиуса Rb до угла phiMax.
  const last = st[st.length - 1];
  const Rb = 0.055;
  const phiMax = 72 * DEG;
  const nArc = 10;
  const phi0 = W.dihedral;
  for (let i = 1; i <= nArc; i++) {
    const phi = lerp(phi0, phiMax, i / nArc);
    // центр дуги над концом плоской части
    const cx = last.x - Rb * Math.sin(phi0);
    const cy = last.y + Rb * Math.cos(phi0);
    const k = i / nArc;
    st.push({
      x: cx + Rb * Math.sin(phi),
      y: cy - Rb * Math.cos(phi),
      zLE: last.zLE - 0.03 * k,
      chord: lerp(last.chord, 0.13, k),
      t: lerp(last.t, 0.095, k),
      T: v(Math.cos(phi), Math.sin(phi), 0),
      dipSpan: false,
      dipEnd: false,
    });
  }
  // Винглет: прямой участок с сильной стреловидностью, скруглённая законцовка.
  const base = st[st.length - 1];
  const Tw = v(Math.cos(phiMax), Math.sin(phiMax), 0);
  const H = 0.17;
  const nW = 14;
  for (let i = 1; i <= nW; i++) {
    const k = i / nW;
    const edge = 0.82;
    let chord = lerp(0.13, 0.06, k);
    let zShift = 0.1 * k;
    if (k > edge) {
      const q = (k - edge) / (1 - edge);
      const c2 = chord * Math.sqrt(Math.max(0.0004, 1 - q * q));
      zShift += (chord - c2) * 0.7;
      chord = c2;
    }
    st.push({
      x: base.x + Tw.x * H * k,
      y: base.y + Tw.y * H * k,
      zLE: base.zLE - zShift,
      chord,
      t: lerp(0.095, 0.08, k),
      T: Tw.clone(),
      dipSpan: false,
      dipEnd: false,
    });
  }
  return st;
}

function wingRing(s, xs, mirror) {
  const C = v(0, 0, -1);
  const N = s.T.clone().cross(C).normalize(); // «верх» профиля
  const hingeIdx = WING.hinge;
  const dip = (x) => {
    const dChord = SEAM / s.chord;
    if (s.dipEnd && x >= hingeIdx - 1e-6) return dChord;
    if (s.dipSpan && Math.abs(x - hingeIdx) < 1e-6) return dChord;
    return 0;
  };
  const prof = airfoilRing(xs, { m: 0.02, p: 0.4, t: s.t }, dip);
  const le = v(s.x, s.y, s.zLE);
  return prof.map(([u, w]) => {
    const p = le
      .clone()
      .addScaledVector(C, u * s.chord)
      .addScaledVector(N, w * s.chord);
    if (mirror) p.x = -p.x;
    return p;
  });
}

function wing() {
  const xs = chordSamples(24, [WING.hinge - 0.008, WING.hinge, WING.hinge + 0.008]);
  const half = wingStations();
  const right = half.map((s) => wingRing(s, xs, false));
  const left = half
    .slice(1)
    .reverse()
    .map((s) => wingRing(s, xs, true));
  return { geo: loft([...left, ...right]), half, xs };
}

/** Точка передней кромки крыла на полуразмахе x (плоская часть). */
function wingLEAt(x) {
  return v(x, WING.y0 + Math.tan(WING.dihedral) * x, WING.zLE - Math.tan(WING.sweepLE) * x);
}
/** Нижняя поверхность крыла под точкой (x, z) — приближённо по профилю. */
function wingBottomAt(x, zFrac = 0.3) {
  const chord = lerp(WING.rootChord, WING.tipChord, x / WING.halfPlanar);
  const t = lerp(0.13, 0.105, x / WING.halfPlanar);
  const ring = airfoilRing([0, zFrac], { m: 0.02, p: 0.4, t });
  const lower = ring[ring.length - 1]; // единственная нижняя точка
  return wingLEAt(x).y + (lower?.[1] ?? -0.04) * chord;
}

/* ------------------------------------------------------------------ */
/* Балки, пилоны, оперение                                               */

function boomY() {
  return wingBottomAt(BOOM.x, 0.3) - 0.036;
}

function boomGeometry() {
  const r = BOOM.r;
  const z0 = BOOM.zRear;
  const z1 = BOOM.zFront;
  const prof = [];
  // хвостовой торец: скругление
  for (let i = 0; i <= 5; i++) {
    const a = (i / 5) * (Math.PI / 2);
    prof.push({ z: z0 + r * 0.8 * (1 - Math.sin(a)), r: Math.max(0.002, r * 0.85 * Math.sin(a)) });
  }
  const body = 18;
  for (let i = 1; i < body; i++) {
    const k = i / body;
    const z = lerp(z0 + r * 0.8, z1 - 0.06, k);
    prof.push({ z, r: lerp(r * 0.85, r, smooth(k * 3)) });
  }
  // носовой обтекатель балки: огива
  for (let i = 0; i <= 8; i++) {
    const k = i / 8;
    prof.push({ z: z1 - 0.06 + 0.06 * k, r: Math.max(0.0015, r * Math.sqrt(1 - k ** 2.4)) });
  }
  return latheZ(prof, 28);
}

/** Пилон «балка — крыло»: обтекаемое тело с суперэллиптическим сечением. */
function pylonGeometry(x, yBottom, yTop, zFront, zRear) {
  const rings = [];
  const n = 14;
  const seg = 20;
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const z = lerp(zRear, zFront, k);
    const f = Math.sqrt(Math.max(0.0025, 1 - (2 * k - 1) ** 4)); // плоская середина, скруглённые концы
    const hw = 0.0105 * f;
    const ring = [];
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const yMid = (yBottom + yTop) / 2;
      const hh = ((yTop - yBottom) / 2) * lerp(0.5, 1, f);
      ring.push(
        v(
          x + hw * Math.sign(c) * Math.abs(c) ** 0.8,
          yMid + hh * Math.sign(s) * Math.abs(s) ** 0.8,
          z,
        ),
      );
    }
    rings.push(ring);
  }
  return loft(rings);
}

/**
 * Λ-оперение: одна поверхность от левой балки через скруглённую вершину к
 * правой, профиль NACA 0010, шов рулей-«ruddervator».
 */
function tailGeometry() {
  const yb = boomY();
  const apex = v(0, 0.26, 0);
  const A = v(-BOOM.x, yb + 0.004, 0);
  const B = v(BOOM.x, yb + 0.004, 0);
  // Путь: прямая A→вершина, скругление квадратичной Безье, прямая → B.
  const fillet = 0.065;
  const dA = apex.clone().sub(A).normalize();
  const dB = B.clone().sub(apex).normalize();
  const pA = apex.clone().addScaledVector(dA, -fillet);
  const pB = apex.clone().addScaledVector(dB, fillet);
  const path = [];
  const nLine = 16;
  for (let i = 0; i <= nLine; i++) path.push(A.clone().lerp(pA, i / nLine));
  const nF = 10;
  for (let i = 1; i < nF; i++) {
    const t = i / nF;
    const p = pA
      .clone()
      .multiplyScalar((1 - t) ** 2)
      .addScaledVector(apex, 2 * (1 - t) * t)
      .addScaledVector(pB, t * t);
    path.push(p);
  }
  for (let i = 0; i <= nLine; i++) path.push(pB.clone().lerp(B, i / nLine));
  // Швы: поперечные — на 12 % и 42 % длины каждой половины, продольный — по оси руля.
  const total = path.length - 1;
  const hinge = 0.66;
  const xs = chordSamples(18, [hinge - 0.01, hinge, hinge + 0.01]);
  const zLE = -0.695;
  const chordRoot = 0.165;
  const C = v(0, 0, -1);
  // Отметки швов по индексам пути: дублируем станции рядом с ними.
  const segOf = (i) => i / total;
  const ctrl = [
    [0.1, 0.4],
    [0.6, 0.9],
  ];
  const stations = [];
  const len = [0];
  for (let i = 1; i < path.length; i++) len.push(len[i - 1] + path[i].distanceTo(path[i - 1]));
  const L = len[len.length - 1];
  const at = (u) => {
    const d = u * L;
    let i = 1;
    while (i < len.length - 1 && len[i] < d) i++;
    const k = (d - len[i - 1]) / (len[i] - len[i - 1] || 1);
    const p = path[i - 1].clone().lerp(path[i], k);
    const T = path[i].clone().sub(path[i - 1]).normalize();
    return { p, T };
  };
  const us = new Set(path.map((_, i) => +segOf(i).toFixed(6)));
  const eps = 0.004 / L;
  for (const [a, b] of ctrl) for (const e of [a, b]) for (const d of [-eps, 0, eps]) us.add(+(e + d).toFixed(6));
  const uList = [...us].sort((a, b) => a - b);
  const near = (a, b) => Math.abs(a - b) < 1e-5;
  for (const u of uList) {
    const { p, T } = at(u);
    const N = T.clone().cross(C).normalize();
    const onSpan = ctrl.some(([a, b]) => u >= a - 1e-6 && u <= b + 1e-6);
    const atEnd = ctrl.some(([a, b]) => near(u, a) || near(u, b));
    const chord = chordRoot * lerp(1, 0.86, Math.sin(Math.PI * u));
    const zLe = zLE - 0.03 * Math.sin(Math.PI * u);
    const dip = (x) => {
      const dc = (SEAM * 0.8) / chord;
      if (atEnd && x >= hinge - 1e-6) return dc;
      if (onSpan && Math.abs(x - hinge) < 1e-6) return dc;
      return 0;
    };
    const prof = airfoilRing(xs, { t: 0.1 }, dip);
    stations.push(
      prof.map(([cu, w]) => v(p.x, p.y, zLe).addScaledVector(C, cu * chord).addScaledVector(N, w * chord)),
    );
  }
  return { geo: loft(stations), apex, zLE, chordRoot };
}

/* ------------------------------------------------------------------ */
/* Винты                                                                 */

/**
 * Лопасть: сечения тонкого профиля (NACA 4408→4406) по радиусу, крутка по
 * шагу, хорда растёт до 30 % радиуса и сужается к скруглённой законцовке.
 * axis — ось тяги, radial — направление лопасти, dir — направление вращения
 * (+1 — положительное вокруг axis): передняя кромка — по ходу вращения.
 */
function bladeGeometry({ r0, R, chordMax, pitch, axis, radial, dir }) {
  const V = axis.clone().cross(radial).multiplyScalar(dir).normalize(); // скорость лопасти
  const xs = chordSamples(11);
  const n = 18;
  const rings = [];
  for (let i = 0; i <= n; i++) {
    const k = i / n;
    const kk = 1 - (1 - k) ** 1.4; // гуще к законцовке
    const r = lerp(r0, R, kk);
    const rr = (r - r0) / (R - r0);
    let chord =
      rr < 0.3
        ? lerp(chordMax * 0.55, chordMax, smooth(rr / 0.3))
        : lerp(chordMax, chordMax * 0.42, (rr - 0.3) / 0.62);
    if (rr > 0.92) chord *= Math.sqrt(Math.max(0.02, 1 - ((rr - 0.92) / 0.08) ** 2));
    const beta = Math.atan(pitch / (2 * Math.PI * Math.max(r, 0.01)));
    const chordDir = V.clone()
      .multiplyScalar(-Math.cos(beta))
      .addScaledVector(axis, -Math.sin(beta));
    const N = V.clone()
      .multiplyScalar(-Math.sin(beta))
      .addScaledVector(axis, Math.cos(beta));
    const t = lerp(0.14, 0.06, smooth(rr * 1.3));
    const prof = airfoilRing(xs, { m: 0.04, p: 0.4, t });
    const c = radial.clone().multiplyScalar(r);
    rings.push(
      prof.map(([u, w]) =>
        c
          .clone()
          .addScaledVector(chordDir, (u - 0.35) * chord)
          .addScaledVector(N, w * chord),
      ),
    );
  }
  return loft(rings);
}

/** Подъёмный винт: узел с осью +Y; лопасти при повороте 0 вдоль ±Z. */
function liftProp(i, dir) {
  const g = new Group();
  g.name = `prop_lift_${i}`;
  const axis = v(0, 1, 0);
  for (const [b, radial] of [v(0, 0, 1), v(0, 0, -1)].entries()) {
    const blade = new Mesh(
      bladeGeometry({ r0: 0.012, R: LIFT.R, chordMax: 0.036, pitch: 0.13, axis, radial, dir }),
      MAT.prop,
    );
    blade.name = `prop_lift_${i}_blade_${b}`;
    g.add(blade);
  }
  // Втулка и обтекатель-пуля.
  const hub = new Mesh(
    latheY(
      [
        { y: -0.006, r: 0.012 },
        { y: -0.004, r: 0.0145 },
        { y: 0.005, r: 0.0145 },
        { y: 0.008, r: 0.012 },
        { y: 0.014, r: 0.0095 },
        { y: 0.019, r: 0.0055 },
        { y: 0.022, r: 0.0015 },
      ],
      24,
    ),
    MAT.carbon,
  );
  hub.name = `prop_lift_${i}_hub`;
  g.add(hub);
  return g;
}

/** Маршевый толкающий винт: ось +Z (тяга вперёд), обтекатель назад. */
function cruiseProp() {
  const g = new Group();
  g.name = 'prop_cruise';
  const axis = v(0, 0, 1);
  for (const [b, radial] of [v(0, 1, 0), v(0, -1, 0)].entries()) {
    const blade = new Mesh(
      bladeGeometry({ r0: 0.014, R: 0.17, chordMax: 0.034, pitch: 0.2, axis, radial, dir: 1 }),
      MAT.prop,
    );
    blade.name = `prop_cruise_blade_${b}`;
    g.add(blade);
  }
  const spinner = new Mesh(
    latheZ(
      [
        { z: 0.008, r: 0.012 },
        { z: 0.006, r: 0.017 },
        { z: -0.004, r: 0.0175 },
        { z: -0.016, r: 0.015 },
        { z: -0.028, r: 0.0105 },
        { z: -0.038, r: 0.0055 },
        { z: -0.043, r: 0.0015 },
      ],
      28,
    ),
    MAT.composite,
  );
  spinner.name = 'prop_cruise_spinner';
  g.add(spinner);
  return g;
}

/** Подъёмный мотор на балке: площадка, статор (металл), колокол с фаской. */
function liftMotor(i, x, z, yb) {
  const g = new Group();
  g.name = `lift_motor_${i}`;
  g.position.set(x, yb, z);
  const r = BOOM.r;
  // Седло-обтекатель вокруг балки.
  const saddle = new Mesh(
    latheZ(
      [
        { z: -0.045, r: r * 1.02 },
        { z: -0.035, r: r * 1.28 },
        { z: 0.035, r: r * 1.28 },
        { z: 0.045, r: r * 1.02 },
      ],
      28,
      { capStart: true, capEnd: true },
    ),
    MAT.carbon,
  );
  saddle.name = `lift_motor_${i}_saddle`;
  g.add(saddle);
  const top = r * 1.2;
  const stator = new Mesh(
    latheY(
      [
        { y: top - 0.004, r: 0.02 },
        { y: top, r: 0.024 },
        { y: top + 0.008, r: 0.024 },
        { y: top + 0.01, r: 0.0215 },
      ],
      32,
    ),
    MAT.metal,
  );
  stator.name = `lift_motor_${i}_stator`;
  g.add(stator);
  const bell = new Mesh(
    latheY(
      [
        { y: top + 0.01, r: 0.025 },
        { y: top + 0.0115, r: 0.0262 },
        { y: top + 0.03, r: 0.0262 },
        { y: top + 0.033, r: 0.024 },
        { y: top + 0.0345, r: 0.016 },
        { y: top + 0.037, r: 0.008 },
      ],
      32,
    ),
    MAT.bell,
  );
  bell.name = `lift_motor_${i}_bell`;
  g.add(bell);
  return { group: g, propY: yb + top + 0.037 + 0.006 };
}

/* ------------------------------------------------------------------ */
/* Сборка                                                                */

function build() {
  const root = new Group();
  root.name = 'vtol';
  const add = (parent, geo, mat, name) => {
    const m = new Mesh(geo, mat);
    m.name = name;
    parent.add(m);
    return m;
  };

  add(root, fuselage(), MAT.composite, 'fuselage');
  const { geo: wingGeo, half } = wing();
  add(root, wingGeo, MAT.composite, 'wing');

  // Балки и пилоны.
  const yb = boomY();
  [1, -1].forEach((side, i) => {
    const boom = add(root, boomGeometry(), MAT.carbon, `boom_${i}`);
    boom.position.set(side * BOOM.x, yb, 0);
    const le = wingLEAt(BOOM.x);
    const chord = lerp(WING.rootChord, WING.tipChord, BOOM.x / WING.halfPlanar);
    const pylon = pylonGeometry(
      side * BOOM.x,
      yb + BOOM.r * 0.4,
      wingBottomAt(BOOM.x, 0.3) + 0.006,
      le.z + 0.01,
      le.z - chord + 0.025,
    );
    add(root, pylon, MAT.composite, `boom_pylon_${i}`);
  });

  // Подъёмные моторы и винты: 0 передний +X, 1 передний −X, 2 задний −X, 3 задний +X.
  const liftPos = [
    [BOOM.x, LIFT.zFront],
    [-BOOM.x, LIFT.zFront],
    [-BOOM.x, LIFT.zRear],
    [BOOM.x, LIFT.zRear],
  ];
  const dirs = [1, -1, 1, -1];
  const motors = new Group();
  motors.name = 'lift_motors';
  root.add(motors);
  liftPos.forEach(([x, z], i) => {
    const { group, propY } = liftMotor(i, x, z, yb);
    motors.add(group);
    const prop = liftProp(i, dirs[i]);
    prop.position.set(x, propY, z);
    root.add(prop);
  });

  // Оперение.
  const tail = tailGeometry();
  add(root, tail.geo, MAT.composite, 'tail');

  // Маршевый мотор и толкающий винт за хвостом фюзеляжа.
  const tailY = 0.004;
  const cm = add(
    root,
    latheZ(
      [
        { z: FUS.zTail + 0.006, r: 0.021 },
        { z: FUS.zTail - 0.002, r: 0.0225 },
        ...chamferedCylinder(FUS.zTail - 0.034, FUS.zTail - 0.004, 0.0235, 0.002).reverse(),
        { z: FUS.zTail - 0.038, r: 0.012 },
      ].sort((a, b) => a.z - b.z),
      32,
      { cy: tailY },
    ),
    MAT.bell,
    'cruise_motor',
  );
  void cm;
  const cp = cruiseProp();
  cp.position.set(0, tailY, FUS.zTail - 0.047);
  root.add(cp);

  // Оптика под носом: графитовое кольцо, тонированный купол, шар подвеса с объективом.
  const gz = 0.355;
  const tg = (gz - FUS.zTail) / (FUS.zNose - FUS.zTail);
  const fusBottom = -FUS.bottom * fusShape(tg) ** 0.9 - 0.006 * smooth((tg - 0.78) / 0.22);
  const gimbal = new Group();
  gimbal.name = 'gimbal';
  gimbal.position.set(0, fusBottom + 0.006, gz);
  root.add(gimbal);
  add(
    gimbal,
    latheY(
      [
        { y: 0.006, r: 0.05 },
        { y: 0.0, r: 0.051 },
        { y: -0.006, r: 0.049 },
        { y: -0.008, r: 0.046 },
      ],
      40,
    ),
    MAT.carbon,
    'gimbal_collar',
  );
  const ball = add(gimbal, new SphereGeometry(0.031, 28, 18), MAT.gimbal, 'gimbal_ball');
  ball.position.set(0, -0.03, 0);
  const lensBarrel = add(
    gimbal,
    latheZ(
      [
        { z: 0.0, r: 0.013 },
        { z: 0.012, r: 0.013 },
        { z: 0.014, r: 0.011 },
      ],
      24,
    ),
    MAT.gimbal,
    'gimbal_lens_barrel',
  );
  lensBarrel.position.set(0, -0.036, 0.021);
  lensBarrel.rotation.x = 28 * DEG;
  const lens = add(gimbal, new SphereGeometry(0.0105, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), MAT.lens, 'gimbal_lens');
  lens.rotation.x = Math.PI / 2 + 28 * DEG;
  lens.position.set(0, -0.036 - 0.0135 * Math.sin(28 * DEG), 0.021 + 0.0135 * Math.cos(28 * DEG));
  const dome = add(
    gimbal,
    new SphereGeometry(0.046, 40, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    MAT.glass,
    'gimbal_dome',
  );
  dome.position.set(0, -0.008, 0);

  // Навигационные огни: каплевидные колпачки на передней кромке у винглетов и в хвосте.
  const navGeo = new SphereGeometry(0.0085, 16, 10);
  navGeo.scale(1, 0.8, 1.6);
  const tipLE = wingLEAt(WING.halfPlanar - 0.01);
  const tipChord = lerp(WING.rootChord, WING.tipChord, (WING.halfPlanar - 0.01) / WING.halfPlanar);
  const navY = tipLE.y + 0.02 * tipChord;
  const navLeft = new Group();
  navLeft.name = 'nav_light_left';
  navLeft.position.set(tipLE.x, navY, tipLE.z - 0.004);
  add(navLeft, navGeo, MAT.navRed, 'nav_light_left_lens');
  root.add(navLeft);
  const navRight = new Group();
  navRight.name = 'nav_light_right';
  navRight.position.set(-tipLE.x, navY, tipLE.z - 0.004);
  add(navRight, navGeo, MAT.navGreen, 'nav_light_right_lens');
  root.add(navRight);
  const navTail = new Group();
  navTail.name = 'nav_light_tail';
  navTail.position.set(0, tail.apex.y - 0.003, tail.zLE - tail.chordRoot * 0.86 - 0.003);
  add(navTail, navGeo, MAT.navWhite, 'nav_light_tail_lens');
  root.add(navTail);

  // Мелкие детали: антенна-таблетка спутниковой навигации сверху, лопаточная антенна снизу, ПВД.
  const puckZ = -0.15;
  const tp = (puckZ - FUS.zTail) / (FUS.zNose - FUS.zTail);
  const puck = add(
    root,
    latheY(
      [
        { y: -0.004, r: 0.028 },
        { y: 0.002, r: 0.028 },
        { y: 0.006, r: 0.024 },
        { y: 0.009, r: 0.014 },
        { y: 0.0105, r: 0.002 },
      ],
      36,
    ),
    MAT.sensor,
    'gnss_puck',
  );
  puck.position.set(0, FUS.top * fusShape(tp) - 0.001, puckZ);

  const antZ = -0.22;
  const ta = (antZ - FUS.zTail) / (FUS.zNose - FUS.zTail);
  const antRoot = v(0, -FUS.bottom * fusShape(ta) + 0.004, antZ + 0.03);
  const ant = add(
    root,
    loft(
      [0, 0.35, 0.7, 1].map((k) => {
        const chord = lerp(0.05, 0.022, k);
        const p = antRoot.clone().add(v(0, -0.055 * k, -0.035 * k));
        return airfoilRing(chordSamples(8), { t: 0.12 }).map(([u, w]) =>
          p.clone().add(v(w * chord, 0, -u * chord)),
        );
      }),
    ),
    MAT.carbon,
    'antenna_fin',
  );
  void ant;

  const pitotX = -0.62;
  const pLE = wingLEAt(-pitotX);
  const pitot = add(
    root,
    latheZ(
      [
        { z: -0.02, r: 0.0035 },
        { z: 0.05, r: 0.0035 },
        { z: 0.056, r: 0.0025 },
        { z: 0.058, r: 0.0012 },
      ],
      12,
    ),
    MAT.metal,
    'pitot_tube',
  );
  pitot.position.set(pitotX, pLE.y - 0.008, pLE.z);

  return { root, half };
}

/* ------------------------------------------------------------------ */
/* Экспорт                                                               */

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

function countTriangles(obj) {
  let tris = 0;
  const per = [];
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    const n = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    tris += n;
    per.push([o.name, n]);
  });
  return { tris, per };
}

const { root } = build();
const scene = new Scene();
scene.name = 'drone';
scene.add(root);
scene.updateMatrixWorld(true);

const { tris, per } = countTriangles(scene);
const exporter = new GLTFExporter();
const raw = await exporter.parseAsync(scene, { binary: true, onlyVisible: true });
const glb = process.argv.includes('--raw') ? Buffer.from(raw) : packGLB(Buffer.from(raw)).glb;
mkdirSync(dirname(OUT), { recursive: true });
writeFileSync(OUT, glb);

if (!process.argv.includes('--quiet')) {
  const top = per.sort((a, b) => b[1] - a[1]).slice(0, 8);
  console.log(`drone.glb: ${OUT}`);
  console.log(`  треугольников: ${tris}`);
  console.log(`  размер: ${(glb.byteLength / 1024).toFixed(1)} КиБ`);
  console.log('  крупнейшие меши: ' + top.map(([n, t]) => `${n} ${t}`).join(', '));
}
void Blob;
void URL;
