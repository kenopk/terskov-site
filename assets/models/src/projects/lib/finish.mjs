/* global console */
/**
 * «Отделка» витрин перед экспортом (общий модуль групп 3D-5А / 3D-5Б):
 *
 *   finishMaterials(scene)        — материалы под тёмную сцену и студийный свет;
 *   makeLite(scene, { target })   — облегчённая копия для телефона (≤ 15 тыс. треуг.).
 *
 * Материалы правятся по ИМЕНИ (общие имена из materials.mjs и kit-5b.mjs),
 * поэтому генераторы не меняются: маска — лак с зеркальным бликом поверх
 * сатиновой основы, ENIG — тёплое золото, медь, олово и сталь — металл с
 * узким бликом, стекло — физический материал (ior 1,5, лак), чёрные
 * пластики и эпоксид чуть светлее «чёрной дыры», чтобы контровой свет их
 * обводил. Альбедо неметаллов (линейное) не ниже 0,025 (иначе на тёмном фоне деталь
 * пропадает), не выше ≈ 0,72 (иначе белое пересвечено под ключом 2,4); металлов — не
 * ниже 0,12.
 *
 * makeLite — кластеризация вершин (сетка + корзина нормали, площадь < ε —
 * треугольник выпадает). Шаг сетки подбирается двоичным поиском под бюджет.
 * Узлы, имена, extras, клипы и материалы — те же, что у полной модели.
 */
import { BufferAttribute, BufferGeometry, Color, MeshPhysicalMaterial, Vector3 } from 'three';

/* ------------------------------------------------------------------ */
/* Материалы                                                             */

/**
 * Правила по имени (первое совпадение). c — цвет sRGB (null — оставить),
 * r/m — шероховатость/металличность, cc/ccr — лак, ior/spec — стекло,
 * em — множитель силы эмиссии (с ограничением ≤ 4), op — прозрачность.
 */
const RULES = [
  // Паяльная маска: сатиновая основа + толстый лак (зеркальный блик ключа и софтбокса).
  // Отчёт QA 3 (П2-5): на тёмной сцене маски и корпуса читались «чёрной дырой» —
  // альбедо тёмных неметаллов подняты до различимого графита (линейное ≥ 0,025…0,05).
  [/^pcb_mask_navy$/, { c: '#22417C', r: 0.5, cc: 1, ccr: 0.05 }],
  [/^pcb_mask_graphite$/, { c: '#353B45', r: 0.5, cc: 1, ccr: 0.05 }],
  [/^pcb_mask_black$/, { c: '#2A2E35', r: 0.48, cc: 1, ccr: 0.05 }],
  [/^pcb_mask_wine$/, { c: '#5E1A35', r: 0.5, cc: 1, ccr: 0.05 }],
  [/^pcb_mask_white$/, { c: '#D6DBE0', r: 0.45, cc: 1, ccr: 0.06 }],
  [/^pcb_mask_/, { r: 0.5, cc: 1, ccr: 0.05, minL: 0.03 }],
  // Дорожки под маской — тот же лак, медь чуть просвечивает (светлее маски).
  [/^pcb_trace_navy$/, { c: '#33599E', r: 0.4, cc: 1, ccr: 0.05 }],
  [/^pcb_trace_graphite$/, { c: '#464D59', r: 0.4, cc: 1, ccr: 0.05 }],
  [/^pcb_trace_wine$/, { c: '#80284A', r: 0.4, cc: 1, ccr: 0.05 }],
  [/^pcb_trace/, { r: 0.4, cc: 1, ccr: 0.05, minL: 0.04 }],
  [/^fr4_edge$/, { c: '#8C7E58', r: 0.62, m: 0 }],
  // Металлы: золото ENIG, медь, олово, сталь.
  [/^pad_enig$/, { c: '#F4C672', r: 0.2, m: 1 }],
  [/copper/, { c: '#E59A6A', r: 0.24, m: 1 }],
  [/^solder_tin$/, { c: '#E1E5EA', r: 0.14, m: 1 }],
  [/^metal_steel$/, { c: '#D3D8DE', r: 0.2, m: 1 }],
  // Тёмный металл — «оружейная сталь», а не чёрный: на тёмном фоне его видно по блику.
  [/^metal_dark$|^metal_graphite$/, { c: '#7A828C', r: 0.34, m: 0.6 }],
  [/^metal_.*graphite$/, { minL: 0.16 }],
  [/^metal_/, { r: 0.26 }],
  // Корпуса микросхем: тёмный эпоксид с лёгким лаком (не «дыра» на тёмном фоне).
  [/^ic_epoxy$/, { c: '#2A2D33', r: 0.55, cc: 0.35, ccr: 0.35 }],
  [/^ic_mark$/, { c: '#454A53', r: 0.75 }],
  [/^ic_ceramic|^ceramic_mlcc$/, { r: 0.5 }],
  // Пластики: чёрный — тёмно-серый, графит — различимый серо-синий графит под лаком.
  [/^plastic_black$/, { c: '#33373F', r: 0.46, cc: 0.3, ccr: 0.35 }],
  [/^plastic_graphite$/, { c: '#5B6371', r: 0.4, cc: 0.4, ccr: 0.3 }],
  [/^plastic_.*graphite$/, { minL: 0.09 }],
  [/^plastic_white$/, { c: '#D9DEE3', r: 0.38, cc: 0.6, ccr: 0.15 }],
  [/^plastic_accent$/, { r: 0.34, cc: 0.7, ccr: 0.12 }],
  [/^plastic_/, { minL: 0.035 }],
  [/graphite$/, { minL: 0.05 }],
  [/^sensor_face$/, { c: '#1C232E', r: 0.2, cc: 1, ccr: 0.04 }],
  [/^screen_black$/, { c: '#0B0E14', r: 0.05, cc: 1, ccr: 0.02 }],
  // Экран: панель окна светится сама (монитор читается и без ключевого света).
  [/^screen_panel$/, { c: '#1A2840', r: 0.4, e: ['#203C68', 1.35] }],
  [/^screen_bar$/, { c: '#26364F', r: 0.4, e: ['#2B4A7A', 1.3] }],
  // Стекло: физический материал, узкий блик, лак; дымчатое — светлее, чтобы крышка не была чёрной.
  [/^glass_smoke$/, { c: '#4C5A6E', r: 0.03, m: 0, cc: 1, ccr: 0.02, ior: 1.5, spec: 1 }],
  [/^glass_/, { r: 0.03, m: 0, cc: 1, ccr: 0.02, ior: 1.5, spec: 1 }],
  // Светящиеся: сила ×1,25 (≤ 4) — для bloom сцены и постера.
  [/^led_|^screen_glow|^nav_/, { em: 1.25 }],
];

/** Нижние пределы линейного альбедо (отчёт QA 3, П2-5). */
export const MIN_DIELECTRIC = 0.025;
export const MIN_METAL = 0.12;

const lum = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/** Обновить материалы всех мешей сцены (один раз на материал). */
export function finishMaterials(scene) {
  const done = new Map();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const src = o.material;
    if (done.has(src)) {
      o.material = done.get(src);
      return;
    }
    const rule = RULES.find(([re]) => re.test(src.name ?? ''))?.[1];
    let m = src;
    if (rule && (rule.cc !== undefined || rule.ior !== undefined) && !src.isMeshPhysicalMaterial) {
      m = new MeshPhysicalMaterial();
      // Перенести общие поля MeshStandardMaterial.
      for (const k of ['name', 'color', 'roughness', 'metalness', 'emissive', 'emissiveIntensity', 'transparent', 'opacity', 'depthWrite', 'side', 'userData'])
        if (src[k] !== undefined) m[k] = src[k]?.clone ? src[k].clone() : src[k];
    }
    if (rule) {
      if (rule.c) m.color = new Color(rule.c);
      if (rule.r !== undefined) m.roughness = rule.r;
      if (rule.m !== undefined) m.metalness = rule.m;
      if (rule.cc !== undefined) {
        m.clearcoat = rule.cc;
        m.clearcoatRoughness = rule.ccr ?? 0.1;
      }
      if (rule.ior !== undefined) {
        m.ior = rule.ior;
        m.specularIntensity = rule.spec ?? 1;
      }
      if (rule.em && m.emissiveIntensity) m.emissiveIntensity = Math.min(4, m.emissiveIntensity * rule.em);
      if (rule.e) {
        m.emissive = new Color(rule.e[0]);
        m.emissiveIntensity = rule.e[1];
      }
      if (rule.minL && lum(m.color) < rule.minL) m.color.multiplyScalar(rule.minL / Math.max(1e-4, lum(m.color)));
    }
    // Общие пределы альбедо (линейные): неметаллы ≥ 0,025 и ≤ 0,72, металлы ≥ 0,12
    // (тёмный металл на тёмной сцене без яркого окружения выглядит чёрным).
    const L = lum(m.color);
    if ((m.metalness ?? 0) < 0.5 && !/^fx_|^glass_|^screen_black$/.test(m.name ?? '')) {
      if (L < MIN_DIELECTRIC) m.color.multiplyScalar(MIN_DIELECTRIC / Math.max(1e-4, L)).addScalar(L < 1e-4 ? MIN_DIELECTRIC : 0);
      if (L > 0.72) m.color.multiplyScalar(0.72 / L);
    } else if ((m.metalness ?? 0) >= 0.5 && L < MIN_METAL) m.color.multiplyScalar(MIN_METAL / Math.max(1e-4, L));
    done.set(src, m);
    o.material = m;
  });
  return done.size;
}

/* ------------------------------------------------------------------ */
/* Облегчённая копия                                                     */

export function countTris(obj) {
  let t = 0;
  obj.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry;
    t += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return t;
}

/**
 * Кластеризация вершин одной геометрии с шагом cell (в единицах геометрии).
 * Ключ кластера — ячейка сетки + корзина нормали (≈ 30°): острые рёбра не
 * сглаживаются. Позиция кластера — среднее, нормаль — нормированное среднее.
 */
export function clusterGeometry(geo, cell) {
  const pos = geo.getAttribute('position');
  const nor = geo.getAttribute('normal');
  const idx = geo.index;
  const n = idx ? idx.count : pos.count;
  const keyOf = new Map();
  const acc = []; // [px,py,pz,nx,ny,nz,count]
  const map = new Int32Array(pos.count).fill(-1);
  const p = new Vector3();
  const q = new Vector3();
  for (let v = 0; v < pos.count; v++) {
    p.fromBufferAttribute(pos, v);
    if (nor) q.fromBufferAttribute(nor, v).normalize();
    else q.set(0, 1, 0);
    const k = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)},${Math.floor(p.z / cell)},${Math.round(q.x * 2)},${Math.round(q.y * 2)},${Math.round(q.z * 2)}`;
    let id = keyOf.get(k);
    if (id === undefined) {
      id = acc.length;
      keyOf.set(k, id);
      acc.push([0, 0, 0, 0, 0, 0, 0]);
    }
    const a = acc[id];
    a[0] += p.x;
    a[1] += p.y;
    a[2] += p.z;
    a[3] += q.x;
    a[4] += q.y;
    a[5] += q.z;
    a[6]++;
    map[v] = id;
  }
  const P = new Float32Array(acc.length * 3);
  const N = new Float32Array(acc.length * 3);
  acc.forEach((a, i) => {
    P.set([a[0] / a[6], a[1] / a[6], a[2] / a[6]], i * 3);
    const l = Math.hypot(a[3], a[4], a[5]) || 1;
    N.set([a[3] / l, a[4] / l, a[5] / l], i * 3);
  });
  const eps = (cell * 0.08) ** 2;
  const out = [];
  const seen = new Set();
  const A = new Vector3();
  const B = new Vector3();
  const C = new Vector3();
  for (let t = 0; t < n; t += 3) {
    const v0 = idx ? idx.getX(t) : t;
    const v1 = idx ? idx.getX(t + 1) : t + 1;
    const v2 = idx ? idx.getX(t + 2) : t + 2;
    const a = map[v0];
    const b = map[v1];
    const c = map[v2];
    if (a === b || b === c || a === c) continue;
    A.fromArray(P, a * 3);
    B.fromArray(P, b * 3);
    C.fromArray(P, c * 3);
    const area2 = B.sub(A).cross(C.sub(A)).lengthSq() / 4;
    if (area2 < eps * eps) continue;
    const key = [a, b, c].sort((x, y) => x - y).join(',');
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(a, b, c);
  }
  // Оставить только используемые вершины.
  const used = new Map();
  const ip = [];
  const ipn = [];
  const index = out.map((v) => {
    if (!used.has(v)) {
      used.set(v, used.size);
      ip.push(P[v * 3], P[v * 3 + 1], P[v * 3 + 2]);
      ipn.push(N[v * 3], N[v * 3 + 1], N[v * 3 + 2]);
    }
    return used.get(v);
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(ip), 3));
  g.setAttribute('normal', new BufferAttribute(new Float32Array(ipn), 3));
  g.setIndex(index);
  return g;
}

/**
 * Облегчённая копия сцены: те же узлы и материалы, геометрия кластеризована.
 * target — бюджет треугольников; шаг сетки — двоичный поиск по доле радиуса.
 */
export function makeLite(scene, { target = 14000, quiet = false } = {}) {
  const lite = scene.clone(true);
  lite.updateMatrixWorld(true);
  const meshes = [];
  lite.traverse((o) => o.isMesh && meshes.push(o));
  const full = countTris(lite);
  // Радиус по всем мешам (в системе листа геометрия ≈ мировая: листья без масштаба).
  let r = 0;
  for (const m of meshes) {
    m.geometry.computeBoundingSphere();
    r = Math.max(r, m.geometry.boundingSphere.center.length() + m.geometry.boundingSphere.radius);
  }
  const orig = new Map(meshes.map((m) => [m, m.geometry]));
  const apply = (frac) => {
    let t = 0;
    for (const m of meshes) {
      let g = clusterGeometry(orig.get(m), r * frac);
      // Мелкая деталь схлопнулась целиком — оставить её (узел нужен сцене и клипам).
      if (g.index.count === 0) g = clusterGeometry(orig.get(m), (r * frac) / 8);
      if (g.index.count === 0) g = orig.get(m);
      m.geometry = g;
      t += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    }
    return t;
  };
  if (full <= target) {
    // Всё равно чистим «пыль» мельче пикселя телефона.
    const t = apply(1 / 600);
    if (!quiet) console.log(`  lite: ${full} → ${t} треуг. (шаг ${(1 / 600).toFixed(4)} R)`);
    return { scene: lite, tris: t, cellFrac: 1 / 600 };
  }
  let lo = 1 / 2000;
  let hi = 1 / 40;
  let best = hi;
  for (let i = 0; i < 14; i++) {
    const mid = Math.sqrt(lo * hi);
    const t = apply(mid);
    if (t <= target) {
      best = mid;
      hi = mid;
    } else lo = mid;
  }
  const t = apply(best);
  if (!quiet) console.log(`  lite: ${full} → ${t} треуг. (шаг ${best.toFixed(4)} R)`);
  return { scene: lite, tris: t, cellFrac: best };
}
