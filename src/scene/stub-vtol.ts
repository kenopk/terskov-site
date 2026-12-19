/**
 * Процедурная заглушка БПЛА самолётного типа — VTOL-квадроплан (пока нет
 * assets/models/drone.glb): фюзеляж, прямое сужающееся крыло (размах условно
 * 2 м), две продольные балки с четырьмя подъёмными винтами, V-оперение на
 * концах балок (двухбалочная схема), толкающий маршевый винт в хвосте.
 * Гражданский вид: светлый корпус, без маркировок и логотипов.
 *
 * Размеры условные (метры), НЕ характеристики; после построения модель
 * проходит ту же нормализацию, что и GLB. Нос по +Z, верх по +Y, размах по X.
 * Узлы винтов: prop_lift_0..3 (подъёмные) и prop_cruise (маршевый) — их
 * находит propellers.mode = auto (шаблон «prop», маршевый — по «cruise»).
 * Переопределение размеров: drone.config.json → fallback.procedural.vtol.
 */
import {
  BufferGeometry,
  CapsuleGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  LatheGeometry,
  Mesh,
  MeshStandardMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  BoxGeometry,
  type Material,
} from 'three';
import { num } from './config.ts';

type Obj = Record<string, unknown>;
const o = (v: unknown): Obj => (typeof v === 'object' && v !== null ? (v as Obj) : {});
const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ */
/* Геометрия                                                            */

/** Подвешенный объём замкнутой сетки (знак — направление нормалей). */
export function signedVolume(geo: BufferGeometry): number {
  const pos = geo.getAttribute('position');
  const idx = geo.getIndex();
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  let vol = 0;
  const count = idx ? idx.count : pos.count;
  for (let i = 0; i < count; i += 3) {
    const ia = idx ? idx.getX(i) : i;
    const ib = idx ? idx.getX(i + 1) : i + 1;
    const ic = idx ? idx.getX(i + 2) : i + 2;
    a.fromBufferAttribute(pos, ia);
    b.fromBufferAttribute(pos, ib);
    c.fromBufferAttribute(pos, ic);
    vol += a.dot(b.clone().cross(c)) / 6;
  }
  return vol;
}

/** Нормали наружу: если объём отрицательный — обходы треугольников разворачиваются. */
export function orientOutward(geo: BufferGeometry): BufferGeometry {
  if (signedVolume(geo) >= 0) return geo;
  const idx = geo.getIndex();
  if (idx) {
    const arr = idx.array as Uint16Array | Uint32Array;
    for (let i = 0; i < arr.length; i += 3) {
      const t = arr[i + 1] as number;
      arr[i + 1] = arr[i + 2] as number;
      arr[i + 2] = t;
    }
    idx.needsUpdate = true;
  }
  geo.computeVertexNormals();
  return geo;
}

/** Поверхность по кольцам одинаковой длины; торцы — веером (cap) или вырождены в точку. */
function loft(rings: Vector3[][], capStart: boolean, capEnd: boolean): BufferGeometry {
  const m = rings[0]?.length ?? 0;
  const pos: number[] = [];
  const index: number[] = [];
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
  const cap = (ring: Vector3[], base: number, flip: boolean) => {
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
  if (capStart && rings[0]) cap(rings[0], 0, false);
  if (capEnd && rings.length > 1)
    cap(rings[rings.length - 1] as Vector3[], (rings.length - 1) * m, true);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return orientOutward(geo);
}

/** Симметричный профиль NACA 00xx (замкнутая задняя кромка): точки (доля хорды, толщина/хорду). */
function airfoil(thickness: number, n = 9): Vector2[] {
  const yt = (x: number) =>
    5 *
    thickness *
    (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
  const xs = Array.from({ length: n }, (_, k) => 0.5 * (1 - Math.cos((Math.PI * k) / (n - 1))));
  const ring: Vector2[] = [];
  for (let k = n - 1; k >= 0; k--) ring.push(new Vector2(xs[k] as number, yt(xs[k] as number)));
  for (let k = 1; k < n - 1; k++) ring.push(new Vector2(xs[k] as number, -yt(xs[k] as number)));
  return ring;
}

interface SurfaceSpec {
  /** Передняя кромка в корне (s = 0). */
  root: Vector3;
  /** Направление размаха (единичный). */
  spanDir: Vector3;
  /** Направление толщины (единичный, ⟂ размаху и хорде). */
  thickDir: Vector3;
  /** Направление хорды от передней кромки к задней (единичный). */
  chordDir: Vector3;
  /** Длина от корня до законцовки (полуразмах). */
  span: number;
  rootChord: number;
  tipChord: number;
  /** Смещение передней кромки назад на законцовке. */
  sweep: number;
  /** Относительная толщина профиля. */
  thickness: number;
  /** Подъём законцовки вдоль thickDir, на единицу размаха (тангенс поперечного V). */
  dihedral: number;
  /** Доля размаха со скруглённой законцовкой. */
  tipRound: number;
}

/** Станции по размаху: равномерно, а на законцовке — гуще (скругление). */
function stations(core: number, tip: number, round: number): number[] {
  const out: number[] = [];
  const edge = 1 - round;
  for (let i = 0; i <= core; i++) out.push((edge * i) / core);
  for (let i = 1; i <= tip; i++) out.push(edge + round * Math.sin(((Math.PI / 2) * i) / tip));
  return out;
}

function surfaceRing(sp: SurfaceSpec, s: number, profile: Vector2[]): Vector3[] {
  const a = Math.abs(s);
  const edge = 1 - sp.tipRound;
  let chord = sp.rootChord + (sp.tipChord - sp.rootChord) * Math.min(1, a);
  const le = sp.sweep * a;
  let leShift = le;
  if (a > edge && sp.tipRound > 0) {
    // Скруглённая законцовка: хорда сжимается по эллипсу вокруг своей середины.
    const k = Math.min(1, (a - edge) / sp.tipRound);
    const c2 = chord * Math.sqrt(Math.max(0, 1 - k * k));
    leShift = le + (chord - c2) / 2;
    chord = c2;
  }
  const base = sp.root
    .clone()
    .addScaledVector(sp.spanDir, s * sp.span)
    .addScaledVector(sp.thickDir, a * sp.span * sp.dihedral)
    .addScaledVector(sp.chordDir, leShift);
  return profile.map((p) =>
    base
      .clone()
      .addScaledVector(sp.chordDir, p.x * chord)
      .addScaledVector(sp.thickDir, p.y * chord),
  );
}

/** Крыло через фюзеляж: s от −1 до 1 (законцовки сходятся в точку). */
function wingGeometry(sp: SurfaceSpec): BufferGeometry {
  const prof = airfoil(sp.thickness);
  const half = stations(8, 4, sp.tipRound);
  const ss = [
    ...half
      .slice(1)
      .reverse()
      .map((v) => -v),
    ...half,
  ];
  return loft(
    ss.map((s) => surfaceRing(sp, s, prof)),
    false,
    false,
  );
}

/** Плоскость оперения: s от 0 (корень, торец закрыт) до 1; capEnd — закрыть и конец (Λ-оперение). */
function finGeometry(sp: SurfaceSpec, capEnd: boolean): BufferGeometry {
  const prof = airfoil(sp.thickness);
  const ss = sp.tipRound > 0 ? stations(4, 3, sp.tipRound) : [0, 0.25, 0.5, 0.75, 1];
  return loft(
    ss.map((s) => surfaceRing(sp, s, prof)),
    true,
    capEnd,
  );
}

/** Профиль фюзеляжа: доля радиуса в точке t (0 — хвост, 1 — нос). */
function fuselageShape(t: number, tailRatio: number): number {
  const mid = 0.55;
  if (t >= mid) return Math.sqrt(Math.max(0, 1 - ((t - mid) / (1 - mid)) ** 2.2));
  return tailRatio + (1 - tailRatio) * (0.5 - 0.5 * Math.cos((Math.PI * Math.max(0, t)) / mid));
}

/** Фюзеляж: тело вращения, нос эллипсом, хвост сужается к маршевому мотору. */
function fuselageGeometry(length: number, radius: number, tailRatio: number, squash: number) {
  const pts: Vector2[] = [];
  const n = 26;
  pts.push(new Vector2(0, -length / 2));
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const f = fuselageShape(t, tailRatio);
    pts.push(new Vector2(Math.max(0, radius * f), -length / 2 + t * length));
  }
  const geo = new LatheGeometry(pts, 24);
  geo.rotateX(Math.PI / 2); // ось вращения +Y → +Z (нос вперёд)
  geo.scale(1, squash, 1);
  geo.computeVertexNormals();
  return orientOutward(geo);
}

/** Лопасть: брусок, сужающийся к концу (законцовка 55 % хорды). */
function bladeGeometry(len: number, chord: number, thick: number): BufferGeometry {
  const g = new BoxGeometry(len, thick, chord, 2, 1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const k = 1 - 0.45 * ((x + len / 2) / len);
    p.setZ(i, p.getZ(i) * k);
  }
  g.translate(len / 2, 0, 0);
  g.computeVertexNormals();
  return g;
}

/* ------------------------------------------------------------------ */
/* Материалы                                                            */

function material(spec: unknown, d: { color: string; roughness: number; metalness: number }) {
  const s = o(spec);
  return new MeshStandardMaterial({
    color: typeof s.color === 'string' ? s.color : d.color,
    roughness: num(s.roughness, d.roughness),
    metalness: num(s.metalness, d.metalness),
  });
}

export interface VtolStubResult {
  root: Group;
  blurDiscs: Mesh[];
}

type V3 = { x: number; y: number; z: number };
const v3 = (v: unknown, d: V3): V3 => {
  const q = o(v);
  return { x: num(q.x, d.x), y: num(q.y, d.y), z: num(q.z, d.z) };
};

/**
 * Относительная толщина: thicknessRatio — доля хорды; thickness — метры
 * (units: "m" в конфиге), переводится в долю хорды корня.
 */
const ratio = (q: Obj, chord: number, d: number): number =>
  typeof q.thicknessRatio === 'number'
    ? num(q.thicknessRatio, d)
    : typeof q.thickness === 'number' && chord > 0
      ? num(q.thickness, d * chord) / chord
      : d;

/**
 * Читает поля fallback.procedural (или procedural.vtol). Понимает схему
 * 3D-дизайнера (fuselage, wing, booms, tail, liftRotors, cruiseRotor, gimbal,
 * materials.airframe) и свои синонимы (liftProps, cruiseProp, materials.body).
 * Высоты балок и моторов сцена считает сама от крыла, чтобы балки не
 * «висели» под крылом: booms.y и liftRotors.y не используются.
 */
export function buildVtolStub(specRaw: Record<string, unknown>): VtolStubResult {
  const spec = { ...specRaw, ...o(specRaw.vtol) };
  const fus = o(spec.fuselage);
  const wing = o(spec.wing);
  const booms = o(spec.booms);
  const lift = o(spec.liftRotors ?? spec.liftProps);
  const cruise = o(spec.cruiseRotor ?? spec.cruiseProp);
  const tail = o(spec.tail);
  const gimbal = o(spec.gimbal);
  const m = o(spec.materials);
  const airframeMat = m.airframe ?? m.body;

  const mat = {
    body: material(airframeMat, { color: '#ECEEF0', roughness: 0.42, metalness: 0.05 }),
    wing: material(m.wing ?? airframeMat, { color: '#ECEEF0', roughness: 0.42, metalness: 0.05 }),
    booms: material(m.booms, { color: '#2A2E33', roughness: 0.5, metalness: 0.2 }),
    motors: material(m.motors, { color: '#8A9096', roughness: 0.35, metalness: 0.75 }),
    props: material(m.propellers, { color: '#1D2024', roughness: 0.45, metalness: 0 }),
    gimbal: material(m.gimbal, { color: '#2E3136', roughness: 0.4, metalness: 0.2 }),
    lens: material(m.lens, { color: '#0B0C0E', roughness: 0.05, metalness: 0 }),
    spinner: material(m.spinner, { color: '#C9CDD1', roughness: 0.3, metalness: 0.4 }),
  };
  const blurMat = material(m.propBlur, { color: '#1D2024', roughness: 1, metalness: 0 });
  blurMat.transparent = true;
  blurMat.opacity = num(o(spec.blurDisc).opacity, 0.09);
  blurMat.depthWrite = false;
  blurMat.side = DoubleSide;

  const root = new Group();
  root.name = 'drone-stub-vtol';
  const add = (parent: Group, geo: BufferGeometry, mt: Material, name: string) => {
    const mesh = new Mesh(geo, mt);
    mesh.name = name;
    parent.add(mesh);
    return mesh;
  };

  // Фюзеляж.
  const fl = num(fus.length, 1.15);
  const fr = num(fus.radius, 0.085);
  const squash = num(fus.squash, 0.92);
  const tailRatio =
    typeof fus.tailRadius === 'number' ? num(fus.tailRadius, 0.024) / fr : num(fus.tailRatio, 0.28);
  const fz = num(fus.centerZ, 0);
  const fy = num(fus.y, 0);
  const fuselage = add(
    root,
    fuselageGeometry(fl, fr, Math.min(0.9, Math.max(0.05, tailRatio)), squash),
    mat.body,
    'fuselage',
  );
  fuselage.position.set(0, fy, fz);
  const fusTop = fy + fr * squash;

  // Крыло: верхнеплан, сужение, лёгкая стреловидность и поперечное V.
  const span = num(wing.span, 2.0);
  const rootChord = num(wing.rootChord, 0.27);
  const tipChord = num(wing.tipChord, 0.16);
  const wt = ratio(wing, rootChord, 0.12);
  const wingY = typeof wing.y === 'number' ? num(wing.y, 0) : fusTop + rootChord * wt * 0.3;
  const wingLE =
    typeof wing.centerZ === 'number'
      ? num(wing.centerZ, 0) + rootChord / 2
      : num(wing.leadingEdgeZ, 0.14);
  const sweep =
    typeof wing.sweepDeg === 'number'
      ? Math.tan(num(wing.sweepDeg, 0) * DEG) * (span / 2)
      : num(wing.sweep, 0.03);
  const wingSpec: SurfaceSpec = {
    root: new Vector3(0, wingY, wingLE),
    spanDir: new Vector3(1, 0, 0),
    thickDir: new Vector3(0, 1, 0),
    chordDir: new Vector3(0, 0, -1),
    span: span / 2,
    rootChord,
    tipChord,
    sweep,
    thickness: wt,
    dihedral: Math.tan(num(wing.dihedralDeg, 2) * DEG),
    tipRound: num(wing.tipRound, 0.06),
  };
  add(root, wingGeometry(wingSpec), mat.wing, 'wing');

  // Балки под крылом: верх балки входит в нижнюю поверхность крыла на месте крепления.
  const bx = num(booms.offsetX, 0.36);
  const br = num(booms.radius, 0.017);
  const bFront = num(booms.zFront ?? booms.front, 0.5);
  const bRear = num(booms.zRear ?? booms.rear, -0.8);
  const sAt = Math.min(1, bx / wingSpec.span);
  const chordAt = rootChord + (tipChord - rootChord) * sAt;
  const wingBottomAt = wingY + bx * wingSpec.dihedral - (chordAt * wt) / 2;
  const by = wingBottomAt - br * 0.5;
  const boomTop = by + br;
  const boomLen = bFront - bRear;
  const boomGeo = new CapsuleGeometry(br, boomLen - 2 * br, 4, 12);
  boomGeo.rotateX(Math.PI / 2);
  [-1, 1].forEach((side, si) => {
    const boom = add(root, boomGeo, mat.booms, `boom_${si}`);
    boom.position.set(side * bx, by, (bFront + bRear) / 2);
  });

  // Подъёмные винты на балках. При повороте 0 лопасти лежат вдоль балки (+Z):
  // остановленные винты паркуются так (propellers.parkDeg = 0).
  const motor = o(lift.motor);
  const ld = num(lift.diameter, 0.4);
  const blades = Math.max(2, Math.round(num(lift.blades, 2)));
  const motorR = num(motor.radius ?? lift.motorRadius, 0.024);
  const motorH = num(motor.height ?? lift.motorHeight, 0.035);
  const motorGeo = new CylinderGeometry(motorR, motorR * 1.05, motorH, 20);
  const bellGeo = new CylinderGeometry(motorR * 0.75, motorR, motorH * 0.3, 20);
  const hubR = num(lift.hubRadius, motorR * 0.45);
  const hubGeo = new CylinderGeometry(hubR, hubR, 0.012, 12);
  const liftBlade = bladeGeometry(
    ld / 2 - hubR,
    num(lift.chord, 0.036),
    num(lift.thickness, 0.004),
  );
  const liftDisc = new CircleGeometry(ld / 2, 48);
  const pitch = num(lift.pitchDeg, 11) * DEG;
  const zf = num(lift.frontZ, bFront - 0.04);
  const zr = num(lift.rearZ, bRear + 0.42);
  const given = Array.isArray(lift.positions)
    ? lift.positions.map((q) => v3(q, { x: 0, y: 0, z: 0 }))
    : [];
  // Порядок как у 3D-дизайнера: правый передний, левый передний, левый задний, правый задний
  // (с spinDirection [1, −1, 1, −1] диагональные винты крутятся в одну сторону).
  const liftPos =
    given.length >= 3
      ? given
      : [
          { x: bx, y: 0, z: zf },
          { x: -bx, y: 0, z: zf },
          { x: -bx, y: 0, z: zr },
          { x: bx, y: 0, z: zr },
        ];
  const blurDiscs: Mesh[] = [];
  liftPos.forEach((lp, i) => {
    const mtr = add(root, motorGeo, mat.motors, `lift_motor_${i}`);
    mtr.position.set(lp.x, boomTop + motorH / 2, lp.z);
    const bell = add(root, bellGeo, mat.motors, `lift_motor_bell_${i}`);
    bell.position.set(lp.x, boomTop + motorH * 1.15, lp.z);
    const prop = new Group();
    prop.name = `prop_lift_${i}`;
    prop.position.set(lp.x, boomTop + motorH * 1.3 + 0.006, lp.z);
    root.add(prop);
    add(prop, hubGeo, mat.props, `prop_lift_hub_${i}`);
    for (let b = 0; b < blades; b++) {
      const holder = new Group();
      holder.rotation.y = (b / blades) * Math.PI * 2 - Math.PI / 2; // лопасть 0 — вдоль +Z
      prop.add(holder);
      const blade = add(holder, liftBlade, mat.props, `prop_lift_blade_${i}_${b}`);
      blade.position.x = hubR;
      blade.rotation.x = pitch;
    }
    const disc = add(prop, liftDisc, blurMat, `prop_lift_blur_${i}`);
    disc.rotation.x = -Math.PI / 2;
    disc.visible = false;
    blurDiscs.push(disc);
  });

  // Оперение на концах балок (двухбалочная схема).
  const tailType = String(tail.type ?? 'a-tail').toLowerCase();
  const finRoot = num(tail.rootChord ?? tail.chord, 0.16);
  const finT = ratio(tail, finRoot, 0.1);
  if (/a-tail|inverted|lambda|λ|^a$/.test(tailType)) {
    // Λ-оперение: две плоскости от балок сходятся над осью фюзеляжа.
    const apexY = num(tail.apexY, boomTop + 0.25);
    const zc = num(tail.zCenter, bRear + br + finRoot / 2);
    [-1, 1].forEach((side, i) => {
      const from = new Vector3(side * bx, boomTop - br * 0.3, zc + finRoot / 2);
      const to = new Vector3(0, apexY, zc + finRoot / 2);
      const dir = to.clone().sub(from);
      const len = dir.length();
      dir.normalize();
      const thick = new Vector3(0, 0, -1).cross(dir).normalize();
      const sp: SurfaceSpec = {
        root: from,
        spanDir: dir,
        thickDir: thick,
        chordDir: new Vector3(0, 0, -1),
        span: len,
        rootChord: finRoot,
        tipChord: num(tail.tipChord, finRoot),
        sweep: 0,
        thickness: finT,
        dihedral: 0,
        tipRound: 0,
      };
      add(root, finGeometry(sp, true), mat.wing, `tail_${i}`);
    });
  } else {
    // V-оперение: кили на каждой балке развалены наружу.
    const cant = num(tail.cantDeg, 35) * DEG;
    [-1, 1].forEach((side, i) => {
      const sp: SurfaceSpec = {
        root: new Vector3(side * bx, by + br * 0.5, bRear + br + finRoot),
        spanDir: new Vector3(side * Math.sin(cant), Math.cos(cant), 0),
        thickDir: new Vector3(Math.cos(cant), -side * Math.sin(cant), 0),
        chordDir: new Vector3(0, 0, -1),
        span: num(tail.height, 0.22),
        rootChord: finRoot,
        tipChord: num(tail.tipChord, finRoot * 0.55),
        sweep: num(tail.sweep, 0.07),
        thickness: finT,
        dihedral: 0,
        tipRound: 0.12,
      };
      add(root, finGeometry(sp, false), mat.wing, `tail_${i}`);
    });
  }

  // Маршевый толкающий винт за хвостом фюзеляжа.
  const tailZ = fz - fl / 2;
  const cpos = v3(cruise.position, { x: 0, y: fy, z: tailZ - 0.058 });
  const cr = num(cruise.motorRadius, Math.max(0.018, fr * tailRatio * 1.05));
  const cl = Math.max(0.02, tailZ - cpos.z - 0.008);
  const cMotorGeo = new CylinderGeometry(cr, cr * 0.9, cl, 20);
  cMotorGeo.rotateX(Math.PI / 2);
  const cMotor = add(root, cMotorGeo, mat.motors, 'cruise_motor');
  cMotor.position.set(cpos.x, cpos.y, tailZ - cl / 2 + 0.004);
  const cd = num(cruise.diameter, 0.32);
  const cProp = new Group();
  cProp.name = 'prop_cruise';
  cProp.position.set(cpos.x, cpos.y, cpos.z);
  root.add(cProp);
  const spinL = num(cruise.spinnerLength, 0.04);
  const spinGeo = new ConeGeometry(num(cruise.hubRadius, cr * 0.8), spinL, 16);
  spinGeo.rotateX(-Math.PI / 2); // остриё назад (−Z)
  const spinner = add(cProp, spinGeo, mat.spinner, 'prop_cruise_spinner');
  spinner.position.z = -spinL / 2;
  const cBlade = bladeGeometry(
    cd / 2 - cr * 0.3,
    num(cruise.chord, 0.032),
    num(cruise.thickness, 0.004),
  );
  cBlade.rotateX(Math.PI / 2); // хорда по Y, толщина по Z
  const cBlades = Math.max(2, Math.round(num(cruise.blades, 2)));
  const cPitch = num(cruise.pitchDeg, 14) * DEG;
  for (let b = 0; b < cBlades; b++) {
    const holder = new Group();
    holder.rotation.z = (b / cBlades) * Math.PI * 2 + Math.PI / 2;
    cProp.add(holder);
    const blade = add(holder, cBlade, mat.props, `prop_cruise_blade_${b}`);
    blade.position.x = cr * 0.3;
    blade.rotation.x = cPitch;
  }
  const cDisc = add(cProp, new CircleGeometry(cd / 2, 48), blurMat, 'prop_cruise_blur');
  cDisc.visible = false;
  blurDiscs.push(cDisc);

  // Гиростабилизированная камера под носом (картография): купол и объектив.
  const gR = num(gimbal.radius, 0.036);
  const gp = v3(gimbal.position, { x: 0, y: 0, z: fz + fl * 0.3 });
  // Купол висит под фюзеляжем: верх купола на 25 % радиуса внутри обшивки (y из конфига не берём).
  const tg = Math.min(1, Math.max(0, (gp.z - fz + fl / 2) / fl));
  gp.y = fy - fr * squash * fuselageShape(tg, tailRatio) + gR * 0.25;
  const dome = add(
    root,
    new SphereGeometry(gR, 20, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2),
    mat.gimbal,
    'gimbal',
  );
  dome.position.set(gp.x, gp.y, gp.z);
  const lensR = num(gimbal.lensRadius, gR * 0.32);
  const lensGeo = new CylinderGeometry(lensR, lensR, gR * 0.25, 16);
  lensGeo.rotateX(Math.PI / 2);
  const lens = add(root, lensGeo, mat.lens, 'gimbal_lens');
  lens.position.set(gp.x, gp.y - gR * 0.45, gp.z + gR * 0.82);

  for (const d of blurDiscs) {
    d.castShadow = false;
    d.receiveShadow = false;
  }
  return { root, blurDiscs };
}
