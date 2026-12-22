/**
 * «Облако точек» модели главы (v11, отзыв владельца: «сначала картинка,
 * потом резко 3D-модель — некрасиво; только 3D-модель»). Пока GLB главы не
 * разобран и не скомпилирован, вместо постера в самой сцене стоит дешёвый
 * силуэт габарита (manifest → size): уголки рамки (LineSegments, 48 вершин)
 * и сетка точек по граням (Points, ≤ ~1800) — лидар сканирует его по кругу.
 * Готовая модель проявляется плоскостью скана снизу вверх: ниже плоскости —
 * полные материалы (studio.ts → uReveal), выше — это облако. Тот же язык и
 * тогда, когда модель была готова заранее.
 *
 * Два маленьких ShaderMaterial на все главы (uniform-ы скана — общие со
 * студией, по ссылке), аддитивно, без записи глубины: программа компилируется
 * один раз (прогрев в простое), геометрия — десятки КБ, без текстур.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  LineSegments,
  Points,
  ShaderMaterial,
  type Color,
  type Vector3,
} from 'three';
import type { ProjectSpec, Vec3 } from './showcase-math.ts';
import type { PreparedModel, ScanUniforms } from './studio.ts';

/** Габарит по умолчанию (плата), если в manifest нет size. */
const DEFAULT_SIZE: Vec3 = [1, 0.2, 0.6];
/** Не больше точек на модель (дешёвый проход на UHD 610). */
export const PROXY_MAX_POINTS = 1800;

export interface ProxyUniforms {
  uScanPos: { value: number };
  uScanWidth: { value: number };
  uScanAxis: { value: Vector3 };
  uScanColor: { value: Color };
  uScanCore: { value: Color };
  uReveal: { value: number };
  /** Прозрачность облака 0…1 (появление и уход без скачков). */
  uOpacity: { value: number };
  /** Размер точки, px буфера (× pixelRatio). */
  uPointSize: { value: number };
}

export interface ProxyMaterials {
  lines: ShaderMaterial;
  points: ShaderMaterial;
  uniforms: ProxyUniforms;
  dispose(): void;
}

const VERT = /* glsl */ `
uniform float uPointSize;
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
#ifdef PROXY_POINTS
  gl_PointSize = uPointSize;
#endif
}
`;

const FRAG = /* glsl */ `
uniform float uScanPos;
uniform float uScanWidth;
uniform vec3 uScanAxis;
uniform vec3 uScanColor;
uniform vec3 uScanCore;
uniform float uReveal;
uniform float uOpacity;
varying vec3 vW;
void main() {
  float sd = dot(vW, uScanAxis) - uScanPos;
  // При проявлении облако остаётся только над плоскостью (ниже — сама модель).
  if (uReveal > 0.5 && sd < 0.0) discard;
  float soft = 1.0;
#ifdef PROXY_POINTS
  vec2 pc = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(pc, pc);
  if (r2 > 1.0) discard;
  soft = 1.0 - r2 * r2;
#endif
  // Полоса скана ярче, под ней — короткий след (точки «уже отсканированы»).
  float w2 = uScanWidth * uScanWidth * 4.0;
  float band = exp(-(sd * sd) / w2);
  float trail = (1.0 - smoothstep(0.0, uScanWidth * 10.0, -sd)) * step(sd, 0.0);
  float a = uOpacity * soft * (PROXY_BASE + 0.9 * band + 0.35 * trail);
  gl_FragColor = vec4(uScanColor * (0.55 + band) + uScanCore * (0.5 * band), clamp(a, 0.0, 1.0));
  #include <colorspace_fragment>
}
`;

/** Материалы облака: uniform-ы скана — те же объекты, что у студии (по ссылке). */
export function createProxyMaterials(scan: ScanUniforms): ProxyMaterials {
  const uniforms: ProxyUniforms = {
    uScanPos: scan.uScanPos,
    uScanWidth: scan.uScanWidth,
    uScanAxis: scan.uScanAxis,
    uScanColor: scan.uScanColor,
    uScanCore: scan.uScanCore,
    uReveal: scan.uReveal,
    uOpacity: { value: 0 },
    uPointSize: { value: 2 },
  };
  const make = (points: boolean, base: number) =>
    new ShaderMaterial({
      name: points ? 'proxy-points' : 'proxy-lines',
      uniforms: uniforms as unknown as ShaderMaterial['uniforms'],
      vertexShader: VERT,
      fragmentShader: FRAG,
      defines: { PROXY_BASE: base.toFixed(3), ...(points ? { PROXY_POINTS: '' } : {}) },
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      toneMapped: false,
    });
  const lines = make(false, 0.5);
  const points = make(true, 0.32);
  return {
    lines,
    points,
    uniforms,
    dispose() {
      lines.dispose();
      points.dispose();
    },
  };
}

/** Детерминированный «шум» 0…1 (лёгкий разброс точек, как у лидара). */
function hash(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Геометрия облака в нормализованных единицах: центр габарита в 0, полудиагональ
 * габарита = 1 (как сфера собранной модели у prepareModel). Чистая функция —
 * проверяется в node.
 */
export function proxyGeometry(sizeIn: Vec3 | null): {
  lines: Float32Array;
  points: Float32Array;
  half: Vec3;
} {
  const size = sizeIn ?? DEFAULT_SIZE;
  const r = Math.hypot(size[0], size[1], size[2]) / 2 || 1;
  const h: Vec3 = [size[0] / 2 / r, size[1] / 2 / r, size[2] / 2 / r];
  // Уголки рамки: из каждой из 8 вершин — по три «усика» вдоль рёбер.
  const lines: number[] = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        const c: Vec3 = [sx * h[0], sy * h[1], sz * h[2]];
        const s = [sx, sy, sz];
        for (let ax = 0; ax < 3; ax++) {
          const edge = 2 * (h[ax] as number);
          const arm = Math.min(edge, Math.max(0.22 * edge, 0.08));
          const end: Vec3 = [c[0], c[1], c[2]];
          end[ax] = (end[ax] as number) - (s[ax] as number) * arm;
          lines.push(c[0], c[1], c[2], end[0], end[1], end[2]);
        }
      }
  // Точки по 6 граням с шагом от площади (не больше PROXY_MAX_POINTS).
  const area = 2 * (4 * h[0] * h[1] + 4 * h[1] * h[2] + 4 * h[0] * h[2]);
  let step = Math.max(0.035, Math.sqrt(area / PROXY_MAX_POINTS));
  const pts: number[] = [];
  const face = (a: number, b: number, c: number, sign: number) => {
    const na = Math.max(1, Math.round((2 * (h[a] as number)) / step));
    const nb = Math.max(1, Math.round((2 * (h[b] as number)) / step));
    for (let i = 0; i <= na; i++)
      for (let j = 0; j <= nb; j++) {
        const k = pts.length / 3;
        const p: Vec3 = [0, 0, 0];
        const ja = (hash(k) - 0.5) * 0.35;
        const jb = (hash(k + 7) - 0.5) * 0.35;
        p[a] = (-1 + (2 * Math.min(na, Math.max(0, i + (i > 0 && i < na ? ja : 0)))) / na) * (h[a] as number);
        p[b] = (-1 + (2 * Math.min(nb, Math.max(0, j + (j > 0 && j < nb ? jb : 0)))) / nb) * (h[b] as number);
        p[c] = sign * (h[c] as number);
        pts.push(p[0], p[1], p[2]);
      }
  };
  for (let attempt = 0; attempt < 6; attempt++) {
    pts.length = 0;
    face(0, 2, 1, 1); // верх
    face(0, 2, 1, -1); // низ
    face(0, 1, 2, 1);
    face(0, 1, 2, -1);
    face(2, 1, 0, 1);
    face(2, 1, 0, -1);
    if (pts.length / 3 <= PROXY_MAX_POINTS) break;
    step *= 1.2;
  }
  return { lines: new Float32Array(lines), points: new Float32Array(pts), half: h };
}

/**
 * Облако главы как PreparedModel (без деталей, якорей и эффектов): его можно
 * ставить в студию той же позой, что и модель (pose, вертушка, подставка).
 */
export function buildProxy(spec: ProjectSpec, mats: ProxyMaterials): PreparedModel {
  const g = proxyGeometry(spec.size);
  const lg = new BufferGeometry();
  lg.setAttribute('position', new Float32BufferAttribute(g.lines, 3));
  const pg = new BufferGeometry();
  pg.setAttribute('position', new Float32BufferAttribute(g.points, 3));
  const lines = new LineSegments(lg, mats.lines);
  const points = new Points(pg, mats.points);
  lines.renderOrder = 4;
  points.renderOrder = 4;
  lines.frustumCulled = false;
  points.frustumCulled = false;
  const root = new Group();
  root.name = `proxy:${spec.key}`;
  root.add(lines, points);
  const [hx, hy, hz] = g.half;
  return {
    spec,
    root,
    parts: [],
    hide: [],
    fx: [],
    hotspots: [],
    radiusAssembled: 1,
    halfHeight: hy,
    diag: 2 * Math.hypot(hx, hy, hz),
    height: 2 * hy,
    explode: -1,
    dispose() {
      root.removeFromParent();
      lg.dispose();
      pg.dispose();
    },
  };
}
