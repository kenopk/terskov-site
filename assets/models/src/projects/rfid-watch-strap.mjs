/* global process */
/**
 * Временная 3D-витрина «RFID-чип в ремешке часов» → assets/models/projects/rfid-watch-strap.glb
 *   node assets/models/src/projects/rfid-watch-strap.mjs
 *
 * Стилизованные часы на полупрозрачном ремешке, охватывающем условное
 * запястье; в ремешке у корпуса видны катушка-антенна (медный провод,
 * повторяет изгиб ремешка) и чип. Циферблат без цифр и надписей.
 * Размеры условные, мм. Ось запястья — X, циферблат смотрит в +Y,
 * «12 часов» — к −Z, заводная головка — к +X.
 */
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnimationClip, CatmullRomCurve3, MeshPhysicalMaterial, MeshStandardMaterial, Vector3, TubeGeometry, Group } from 'three';
import {
  baseMaterials,
  place,
  box,
  rbox,
  cyl,
  lathe,
  sweep,
  roundedProfile,
  mesh,
  part,
  hotspot,
  rotTrack,
  posTrack,
  scaleTrack,
  exportShowcase,
  merge,
  Color,
  DEG,
} from './kit-5b.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUT = resolve(here, '../../projects/rfid-watch-strap.glb');

const M = baseMaterials();
const caseMat = new MeshStandardMaterial({ name: 'metal_case_satin', color: new Color('#C9CED6'), roughness: 0.3, metalness: 1 });
const bezelMat = new MeshStandardMaterial({ name: 'metal_bezel_graphite', color: new Color('#3B414B'), roughness: 0.26, metalness: 1 });
const dialMat = new MeshPhysicalMaterial({ name: 'dial_graphite', color: new Color('#161A21'), roughness: 0.48, metalness: 0.2, clearcoat: 0.4, clearcoatRoughness: 0.4 });
const indexMat = new MeshStandardMaterial({ name: 'dial_index', color: new Color('#EEF1F3'), roughness: 0.35, metalness: 0.6 });
const accent = new MeshStandardMaterial({ name: 'hand_accent', color: new Color('#CC1F5A'), emissive: new Color('#CC1F5A'), emissiveIntensity: 0.6, roughness: 0.35, metalness: 0 });
const glass = new MeshPhysicalMaterial({ name: 'glass_crystal', color: new Color('#EAF2FA'), roughness: 0.03, metalness: 0, transparent: true, opacity: 0.22, ior: 1.5 });
const strapMat = new MeshPhysicalMaterial({
  name: 'plastic_strap_clear',
  color: new Color('#D6E3F0'),
  roughness: 0.3,
  metalness: 0,
  transparent: true,
  opacity: 0.4,
  ior: 1.45,
  clearcoat: 0.6,
  clearcoatRoughness: 0.2,
});
const copper = new MeshStandardMaterial({ name: 'metal_copper_coil', color: new Color('#D9895A'), roughness: 0.28, metalness: 1 });

/* ---------------- путь ремешка (плоскость YZ) ---------------- */
const BAR_Y = -0.8;
const BAR_Z = 24.2;
const half = [
  [BAR_Z, BAR_Y],
  [28.5, -2.6],
  [32.6, -7.4],
  [35.2, -15.5],
  [35.4, -26],
  [32.6, -36.5],
  [26.5, -44.8],
  [17.5, -50.2],
  [7.5, -52.4],
  [2.2, -52.6],
];
function strapPath(sign) {
  const pts = half.map(([z, y]) => new Vector3(0, y, sign * z));
  const c = new CatmullRomCurve3(pts, false, 'centripetal');
  return c.getSpacedPoints(80);
}
/** Кадр в точке s (мм дуги) на пути: позиция, касательная, наружная нормаль. */
function frameAt(path, s) {
  let acc = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const L = path[i].distanceTo(path[i + 1]);
    if (acc + L >= s || i === path.length - 2) {
      const k = Math.min(1, (s - acc) / L);
      const p = path[i].clone().lerp(path[i + 1], k);
      const t = path[i + 1].clone().sub(path[i]).normalize();
      // наружная нормаль ремешка: от оси запястья (y = −27, z = 0)
      let n = new Vector3().crossVectors(new Vector3(1, 0, 0), t).normalize();
      if (n.dot(p.clone().sub(new Vector3(0, -27, 0))) < 0) n.negate();
      return { p, t, n };
    }
    acc += L;
  }
  throw new Error('frameAt');
}

function build(asm) {
  /* ---------------- корпус ---------------- */
  const cs = part(asm, 'case', [0, 0, 0]);
  mesh(cs, 'case_body', caseMat, lathe([[0, -5.6], [14.5, -5.6], [17.4, -5.0], [19.3, -3.4], [20.1, -0.8], [20.0, 2.2], [19.5, 3.7], [18.6, 4.4], [16.6, 4.4], [16.6, 3.4], [0, 3.4]], 64));
  mesh(cs, 'case_back_ring', bezelMat, lathe([[12.6, -5.62], [14.4, -5.62], [14.4, -5.7], [12.6, -5.7], [12.6, -5.62]], 48));
  // ушки и пружинные шпильки
  const lugs = [];
  const bars = [];
  for (const sz of [1, -1]) {
    for (const x of [-11.9, 11.9]) lugs.push(place(rbox(3.2, 3.6, 10, 1.1, 2), [x, 0.6, sz * 21.2], [sz * -14, 0, 0]));
    bars.push(place(cyl(0.6, 0.6, 20, 10), [0, BAR_Y, sz * BAR_Z], [0, 0, 90]));
  }
  mesh(cs, 'case_lugs', caseMat, lugs);
  mesh(cs, 'case_spring_bars', M.steel, bars);
  // заводная головка (+X)
  mesh(cs, 'case_crown', caseMat, [place(cyl(2.4, 2.4, 3.2, 24), [21.6, 0.3, 0], [0, 0, 90]), place(cyl(1.2, 1.2, 1.6, 12), [20.2, 0.3, 0], [0, 0, 90])]);
  // циферблат
  mesh(cs, 'dial_plate', dialMat, place(cyl(16.6, 16.6, 0.5, 64), [0, 3.65, 0]));
  const idx = [];
  for (let h = 0; h < 12; h++) {
    const a = h * 30 * DEG;
    const big = h % 3 === 0;
    const r = 13.4;
    idx.push(place(rbox(big ? 1.3 : 0.8, 0.35, big ? 3.2 : 2.2, 0.2, 1), [r * Math.sin(a), 4.05, -r * Math.cos(a)], [0, -h * 30, 0]));
  }
  // минутная шкала — точки
  for (let k = 0; k < 60; k++) {
    if (k % 5 === 0) continue;
    const a = k * 6 * DEG;
    idx.push(place(cyl(0.22, 0.22, 0.2, 6), [15.4 * Math.sin(a), 4.0, -15.4 * Math.cos(a)]));
  }
  mesh(cs, 'dial_indices', indexMat, idx);
  // стрелки: отдельные узлы (вращаются в клипе idle)
  const hand = (name, mat, len, w, y, tail = 2) => {
    const g = new Group();
    g.name = name;
    g.position.set(0, y, 0);
    cs.add(g);
    mesh(g, `${name}_mesh`, mat, [place(rbox(w, 0.25, len + tail, Math.min(w, 0.6) / 2.2, 1), [0, 0, -(len - tail) / 2])]);
    return g;
  };
  const hH = hand('hand_hour', indexMat, 8.5, 1.5, 4.35);
  const hM = hand('hand_minute', indexMat, 12.8, 1.0, 4.65);
  const hS = hand('hand_second', accent, 14.2, 0.35, 4.95, 3.6);
  hH.rotation.y = -300 * DEG; // 10 часов
  hM.rotation.y = -60 * DEG; // 10 минут
  hS.rotation.y = -205 * DEG;
  mesh(cs, 'hand_cap', bezelMat, place(cyl(0.9, 0.9, 1.3, 16), [0, 4.75, 0]));
  hotspot(cs, 'watch_case', [20.5, 3, -8], 'Корпус часов', 'Watch case');

  /* ---------------- безель и стекло ---------------- */
  const bz = part(asm, 'bezel', [0, 9, 0]);
  mesh(bz, 'bezel_ring', bezelMat, lathe([[16.4, 4.4], [19.3, 4.4], [19.7, 4.9], [19.5, 5.8], [18.6, 6.35], [17.1, 6.45], [16.4, 6.0], [16.4, 4.4]], 64));
  const gl = part(asm, 'glass', [0, 16, 0]);
  mesh(gl, 'glass_crystal', glass, lathe([[0, 4.4], [16.8, 4.4], [16.8, 6.1], [14.5, 6.6], [9, 7.0], [0, 7.15]], 48));

  /* ---------------- ремешок ---------------- */
  const prof = roundedProfile(20, 3, 1.3, 3);
  const pathA = strapPath(1); // к «6 часам» (+Z) — в нём метка
  const pathB = strapPath(-1);
  const sa = part(asm, 'strap_a', [0, -2, 8]);
  mesh(sa, 'strap_a_band', strapMat, sweep(pathA, prof));
  const sb = part(asm, 'strap_b', [0, -2, -8]);
  mesh(sb, 'strap_b_band', strapMat, sweep(pathB, prof));
  // шлёвка-рамка внизу
  const bk = part(asm, 'keeper', [0, -9, 0]);
  const by = -52.6;
  mesh(bk, 'strap_keeper', M.steel, [
    place(rbox(24, 1.3, 5, 0.5, 2), [0, by - 2.3, 0]),
    place(rbox(24, 1.3, 5, 0.5, 2), [0, by + 2.3, 0]),
    place(rbox(1.4, 5.9, 5, 0.5, 2), [-11.3, by, 0]),
    place(rbox(1.4, 5.9, 5, 0.5, 2), [11.3, by, 0]),
  ]);
  hotspot(sa, 'strap', [10.5, -30, 36], 'Полупрозрачный ремешок', 'Translucent strap');

  /* ---------------- метка: катушка-антенна + чип ---------------- */
  // поверхность ремешка: (s вдоль дуги, w поперёк) → точка в мм
  const S0 = 5.5;
  const LEN = 19;
  const WID = 15;
  const centre = frameAt(pathA, S0 + LEN / 2);
  const at = (s, w, v = 0) => {
    const f = frameAt(pathA, s);
    return f.p.clone().add(new Vector3(w, 0, 0)).addScaledVector(f.n, v);
  };
  // прямоугольная спираль: 5 витков, шаг 0,75 мм, сгущённые точки вдоль s
  const pts = [];
  const turns = 5;
  const step = 0.75;
  for (let k = 0; k < turns; k++) {
    const i = k * step;
    const s0 = S0 + i;
    const s1 = S0 + LEN - i;
    const w0 = -WID / 2 + i;
    const w1 = WID / 2 - i;
    const seg = (a, b, n) => {
      for (let j = 0; j < n; j++) {
        const t = j / n;
        pts.push(at(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t));
      }
    };
    seg([s0, w0], [s1, w0], 14);
    seg([s1, w0], [s1, w1], 8);
    seg([s1, w1], [s0, w1], 14);
    seg([s0, w1], [s0, w0 + step], 8);
  }
  const innerEnd = pts[pts.length - 1];
  const coilCurve = new CatmullRomCurve3(pts, false, 'catmullrom', 0.08);
  const coilGeo = new TubeGeometry(coilCurve, pts.length * 2, 0.24, 5, false);
  // чип: в центре катушки, по нормали ремешка
  const chipC = at(S0 + LEN / 2, 0);
  const f = frameAt(pathA, S0 + LEN / 2);
  const chipQ = new Group();
  chipQ.lookAt(f.t); // ориентир: локальная +Z вдоль ремешка
  const chipGeo = rbox(2.6, 0.6, 3.2, 0.2, 1);
  const subGeo = box(4.2, 0.12, 4.8);
  const orient = (g, dy = 0) => {
    // локальные оси: X = ширина ремешка, Y = нормаль, Z = касательная
    const m = new (chipQ.matrix.constructor)().makeBasis(new Vector3(1, 0, 0), f.n, new Vector3().crossVectors(new Vector3(1, 0, 0), f.n));
    g.translate(0, dy, 0);
    g.applyMatrix4(m);
    g.translate(chipC.x, chipC.y, chipC.z);
    return g;
  };
  // перемычка от внешнего конца катушки к чипу (поверх витков) и от внутреннего
  const outerStart = pts[0];
  const bridge = new TubeGeometry(
    new CatmullRomCurve3([outerStart, at(S0 - 0.6, -WID / 2 + 0.2, 0.6), at(S0 + LEN / 2 - 2.4, -1.2, 0.9), at(S0 + LEN / 2 - 1.4, -0.7, 0.3)]),
    24,
    0.18,
    5,
    false,
  );
  const lead2 = new TubeGeometry(new CatmullRomCurve3([innerEnd, at(S0 + LEN / 2 + 1.6, 0.8, 0.25), at(S0 + LEN / 2 + 1.2, 0.5, 0.3)]), 12, 0.18, 5, false);
  // всё в локальные координаты группы метки (опора — центр катушки)
  const inlay = part(asm, 'inlay', centre.n.clone().multiplyScalar(14).add(new Vector3(0, 6, 0)).toArray(), centre.p.toArray());
  const toLocal = (g) => g.translate(-centre.p.x, -centre.p.y, -centre.p.z);
  mesh(inlay, 'inlay_coil', copper, [toLocal(coilGeo), toLocal(bridge), toLocal(lead2)]);
  mesh(inlay, 'inlay_chip', M.epoxy, toLocal(orient(chipGeo, 0.05)));
  mesh(inlay, 'inlay_chip_carrier', M.enig, toLocal(orient(subGeo, -0.3)));
  hotspot(inlay, 'coil', at(S0 + 1.2, WID / 2 - 1, 1.6).sub(centre.p).toArray(), 'Катушка-антенна', 'Antenna coil');
  hotspot(inlay, 'chip', at(S0 + LEN / 2, 0, 1.4).sub(centre.p).toArray(), 'Чип метки', 'Tag chip');
  void merge;

  return (assembly) => {
    const node = assembly.getObjectByName('part_inlay');
    const out = node.userData.explode; // уже в ед. модели
    const k = (t) => [out[0] * t, out[1] * t, out[2] * t];
    const reveal = new AnimationClip('reveal', 4.6, [
      posTrack(node, [
        [0, [0, 0, 0]],
        [0.4, [0, 0, 0]],
        [1.4, k(0.85)],
        [3.2, k(0.85)],
        [4.2, [0, 0, 0]],
        [4.6, [0, 0, 0]],
      ]),
      scaleTrack(node, [
        [0, 1],
        [0.4, 1],
        [1.4, 1.9],
        [3.2, 1.9],
        [4.2, 1],
        [4.6, 1],
      ]),
    ]);
    const sec = assembly.getObjectByName('hand_second');
    const keys = [];
    for (let q = 0; q <= 4; q++) keys.push([q * 15, [0, -90 * q, 0]]);
    const idle = new AnimationClip('idle', 60, [rotTrack(sec, keys)]);
    return [reveal, idle];
  };
}

await exportShowcase({
  slug: 'rfid-watch-strap',
  out: process.argv.includes('--out') ? resolve(process.argv[process.argv.indexOf('--out') + 1]) : OUT,
  meta: {
    title: { ru: 'RFID-чип в ремешке часов — временная витрина', en: 'RFID chip in a watch strap — temporary showcase' },
    clips: { explode: 'взрыв-схема 0→1 с', reveal: 'метка выходит из ремешка и увеличивается, цикл 4,6 с', idle: 'секундная стрелка, 60 с' },
  },
  build,
});
