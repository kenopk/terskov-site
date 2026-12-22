/**
 * Студия витрины (three, без DOM): тёмная сцена со студийным светом
 * (ключ / заполняющий / контровой), мягкая тень-подставка, отражения
 * окружения PMREM (RoomEnvironment), волна «лидар-скана» по модели
 * (патч материалов onBeforeCompile) и подготовка GLB проекта: нормализация,
 * взрыв-схема по manifest (двигаются ГРУППЫ-узлы, не меши — у квантованных
 * мешей сдвиг лежит в TRS листа), якоря hotspot_*, прозрачные материалы.
 * Используется сценой (showcase.ts) и рендером постеров (poster.ts).
 */
import {
  AdditiveBlending,
  Box3,
  Color,
  DataTexture,
  DirectionalLight,
  DoubleSide,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  NeutralToneMapping,
  PMREMGenerator,
  PerspectiveCamera,
  PlaneGeometry,
  RGBAFormat,
  Raycaster,
  RingGeometry,
  Scene,
  Vector3,
  type Camera,
  type Intersection,
  type Material,
  type Object3D,
  type Texture,
  type ToneMapping,
  type WebGLRenderer,
  type WebGLProgramParametersWithUniforms,
} from 'three';
import {
  explodeStagger,
  orderHotspots,
  staggerOrder,
  type HotspotSpec,
  type Phase,
  type ProjectSpec,
} from './showcase-math.ts';

const DEG = Math.PI / 180;

/* ---------- волна скана: общие uniform-ы студии ---------- */

export interface ScanUniforms {
  uScanPos: { value: number };
  uScanWidth: { value: number };
  uScanAmount: { value: number };
  uScanAxis: { value: Vector3 };
  uScanColor: { value: Color };
  uScanCore: { value: Color };
  uScanGrid: { value: number };
  /**
   * Контровой «rim» по силуэту (Френель): тёмные материалы (считыватель,
   * монитор, эпоксид) не сливаются с ночным фоном (QA отчёт 3, П2-5).
   * Сила ×(0,35 + 0,65 · «темнота» альбедо) — светлые детали почти не меняются.
   */
  uRimColor: { value: Color };
  uRimStrength: { value: number };
  /**
   * v11: «проявление» — 1, пока плоскость скана идёт по модели: выше плоскости
   * фрагменты модели отбрасываются (там облако точек proxy.ts), ниже — полные
   * материалы. 0 — модель целиком (ветка по uniform, без перекомпиляции).
   */
  uReveal: { value: number };
}

/** design-tokens.json → lidar: цвет #8FD3FF × 1,6, ядро #EAF2FA. */
export function makeScanUniforms(color = '#8FD3FF', core = '#EAF2FA'): ScanUniforms {
  return {
    uScanPos: { value: 0 },
    uScanWidth: { value: 0.04 },
    uScanAmount: { value: 0 },
    uScanAxis: { value: new Vector3(0, 1, 0) },
    uScanColor: { value: new Color(color).multiplyScalar(1.6) },
    uScanCore: { value: new Color(core) },
    uScanGrid: { value: 40 },
    uRimColor: { value: new Color('#9FD8FF') },
    uRimStrength: { value: 0.55 },
    uReveal: { value: 0 },
  };
}

const SCAN_VERT_DECL = 'varying vec3 vScanW;\n';
const SCAN_FRAG_DECL = `varying vec3 vScanW;
uniform float uScanPos;
uniform float uScanWidth;
uniform float uScanAmount;
uniform vec3 uScanAxis;
uniform vec3 uScanColor;
uniform vec3 uScanCore;
uniform float uScanGrid;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform float uReveal;
`;
const SCAN_FRAG = `
  // Проявление (v11): над плоскостью скана модели ещё нет — там облако точек.
  if (uReveal > 0.5 && dot(vScanW, uScanAxis) > uScanPos) discard;
  {
    // Rim по силуэту: 1 − |N·V|, степень 3; сильнее у тёмных материалов.
    vec3 rimV = normalize(vViewPosition);
    float rimF = 1.0 - clamp(abs(dot(normal, rimV)), 0.0, 1.0);
    float rimDark = 1.0 - smoothstep(0.04, 0.30, dot(diffuseColor.rgb, vec3(0.3333)));
    totalEmissiveRadiance += uRimColor * (uRimStrength * rimF * rimF * rimF * (0.35 + 0.65 * rimDark) * diffuseColor.a);
  }
  if (uScanAmount > 0.001) {
    // Плоскость скана идёт снизу вверх по «верху» модели; мягкий край ×(1 + 0,12/0,018).
    float sd = dot(vScanW, uScanAxis) - uScanPos;
    float band = exp(-(sd * sd) / (uScanWidth * uScanWidth));
    float core = exp(-(sd * sd) / (0.12 * uScanWidth * uScanWidth));
    // Под плоскостью (уже пройдено) — точки сетки лидара, гаснут с удалением и со временем.
    vec3 q = abs(fract(vScanW * uScanGrid) - 0.5) * 2.0;
    vec3 e = smoothstep(0.66, 0.86, q);
    float dots = max(max(e.x * e.y, e.y * e.z), e.x * e.z);
    float trail = (1.0 - smoothstep(0.0, uScanWidth * 14.0, -sd)) * step(sd, 0.0);
    totalEmissiveRadiance += uScanAmount * (uScanColor * (band + dots * trail * 0.9) + uScanCore * core);
  }
`;

/**
 * Патч материала: мировая позиция фрагмента и свечение волны. Материалы
 * без блока emissivemap_fragment (Basic, Shader) не трогаются.
 */
export function patchScan(material: Material, u: ScanUniforms): boolean {
  const m = material as Material & { emissive?: Color };
  if (!m.emissive || (m.userData as { scanPatched?: boolean }).scanPatched) return false;
  (m.userData as { scanPatched?: boolean }).scanPatched = true;
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    if (!shader.fragmentShader.includes('#include <emissivemap_fragment>')) return;
    Object.assign(shader.uniforms, u);
    shader.vertexShader = SCAN_VERT_DECL + shader.vertexShader.replace(
      '#include <project_vertex>',
      '#include <project_vertex>\n  vScanW = (modelMatrix * vec4(transformed, 1.0)).xyz;',
    );
    shader.fragmentShader = SCAN_FRAG_DECL + shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      '#include <emissivemap_fragment>\n' + SCAN_FRAG,
    );
  };
  m.customProgramCacheKey = () => 'scan-v3';
  m.needsUpdate = true;
  return true;
}

/* ---------- подготовленная модель ---------- */

export interface Part {
  node: Object3D;
  base: Vector3;
  offset: Vector3;
}

export interface Hotspot extends HotspotSpec {
  object: Object3D;
}

export interface PreparedModel {
  spec: ProjectSpec;
  /** Корень: центр собранной модели в 0, радиус сферы, охватывающей и разобранную, = 1. */
  root: Group;
  parts: Part[];
  hide: Object3D[];
  fx: Object3D[];
  hotspots: Hotspot[];
  /** Радиус собранной модели (в нормализованных единицах, ≤ 1). */
  radiusAssembled: number;
  /** Полувысота собранной модели (для тени-подставки), нормализованные единицы. */
  halfHeight: number;
  /** Диагональ габарита собранной модели, нормализованные единицы (кольцо, сетка скана). */
  diag: number;
  /** Высота габарита собранной модели, нормализованные единицы (ширина плоскости скана). */
  height: number;
  /** Текущее раскрытие (для повторного применения без работы). */
  explode: number;
  dispose(): void;
}

/** Найти узел по имени (GLTFLoader чистит имена: пробелы → «_»). */
function byName(root: Object3D, name: string): Object3D | null {
  return root.getObjectByName(name) ?? root.getObjectByName(name.replace(/\s+/g, '_')) ?? null;
}

/**
 * Подготовить сцену GLB: части взрыва, скрываемые при взрыве узлы, эффекты,
 * якоря, нормализация (radius 1 по объединению собранной и разобранной
 * габаритов), патч скана, порядок отрисовки прозрачных материалов.
 */
export function prepareModel(
  gltfScene: Object3D,
  spec: ProjectSpec,
  scan: ScanUniforms | null,
  wantedHotspots?: readonly string[],
): PreparedModel {
  const inner = gltfScene;
  inner.updateMatrixWorld(true);

  // Части взрыва: manifest; запасной путь — extras.explode у узлов (userData).
  const list = spec.explode.length
    ? spec.explode
    : (() => {
        const out: ProjectSpec['explode'] = [];
        inner.traverse((o) => {
          const e = (o.userData as { explode?: unknown }).explode;
          if (Array.isArray(e) && e.length === 3 && e.every((x) => typeof x === 'number'))
            out.push({ node: o.name, offset: e as [number, number, number] });
        });
        return out;
      })();
  const found = list
    .map((e) => ({ node: byName(inner, e.node), offset: e.offset }))
    .filter((e): e is { node: Object3D; offset: [number, number, number] } => e.node !== null);
  const order = staggerOrder(found.map((f) => f.offset));
  const parts: Part[] = order.map((i) => {
    const f = found[i] as (typeof found)[number];
    return {
      node: f.node,
      base: f.node.position.clone(),
      offset: new Vector3(f.offset[0], f.offset[1], f.offset[2]),
    };
  });

  // Габарит собранной модели (центр) и радиусы описанных сфер по вершинам
  // (плотнее, чем углы коробки): собранной и разобранной.
  const boxA = new Box3().setFromObject(inner);
  const center = boxA.getCenter(new Vector3());
  const vtx = new Vector3();
  const sphereR = () => {
    inner.updateMatrixWorld(true);
    let r = 0;
    inner.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh || !mesh.visible) return;
      const pos = mesh.geometry.getAttribute('position');
      if (!pos) return;
      const stride = Math.max(1, Math.floor(pos.count / 4000));
      for (let k = 0; k < pos.count; k += stride) {
        vtx.fromBufferAttribute(pos, k).applyMatrix4(mesh.matrixWorld);
        r = Math.max(r, vtx.distanceTo(center));
      }
    });
    return r;
  };
  const rA = Math.max(1e-4, sphereR());
  for (const p of parts) p.node.position.copy(p.base).add(p.offset);
  const rU = Math.max(rA, sphereR());
  for (const p of parts) p.node.position.copy(p.base);
  inner.updateMatrixWorld(true);
  const halfHeight = (boxA.max.y - boxA.min.y) / 2 / rU;
  const diag = boxA.getSize(new Vector3()).length() / rU;

  const root = new Group();
  root.name = `showcase:${spec.key}`;
  const holder = new Group();
  holder.scale.setScalar(1 / rU);
  holder.position.copy(center).multiplyScalar(-1 / rU);
  holder.add(inner);
  root.add(holder);

  const hide = spec.hideOnExplode.map((n) => byName(inner, n)).filter((o): o is Object3D => !!o);
  const fx = spec.fx.map((n) => byName(inner, n)).filter((o): o is Object3D => !!o);
  const hotspots: Hotspot[] = [];
  for (const h of orderHotspots(spec.hotspots, wantedHotspots)) {
    const object = byName(inner, h.node);
    if (object) hotspots.push({ ...h, object });
  }

  // Материалы: скан; прозрачные — без записи глубины и после непрозрачных.
  const materials = new Set<Material>();
  inner.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    let transparent = false;
    for (const m of mats) {
      materials.add(m);
      if (m.transparent) {
        m.depthWrite = false;
        transparent = true;
      }
      if (scan) patchScan(m, scan);
    }
    if (transparent) mesh.renderOrder = 2;
    // Эффекты fx_* (кольца, импульсы) — поверх стекла.
    if (/^fx_/.test(mesh.name) || /^fx_/.test(mesh.parent?.name ?? '')) mesh.renderOrder = 3;
  });

  return {
    spec,
    root,
    parts,
    hide,
    fx,
    hotspots,
    radiusAssembled: rA / rU,
    halfHeight,
    diag,
    height: halfHeight * 2,
    explode: -1,
    dispose() {
      root.removeFromParent();
      const textures = new Set<Texture>();
      inner.traverse((o) => {
        const mesh = o as Mesh;
        if (!mesh.isMesh) return;
        mesh.geometry.dispose();
      });
      for (const m of materials) {
        for (const v of Object.values(m)) if (v && (v as Texture).isTexture) textures.add(v as Texture);
        m.dispose();
      }
      for (const t of textures) t.dispose();
    },
  };
}

/** Применить раскрытие e (0…1): группы-узлы сдвигаются по своим offset по очереди. */
export function applyExplode(m: PreparedModel, e: number, showFx = true): void {
  const ee = Math.round(e * 1000) / 1000;
  if (ee === m.explode) return;
  m.explode = ee;
  const n = m.parts.length;
  m.parts.forEach((p, i) => {
    const k = explodeStagger(ee, i, n);
    p.node.position.copy(p.base).addScaledVector(p.offset, k);
  });
  for (const o of m.hide) o.visible = ee < 0.08;
  for (const o of m.fx) o.visible = showFx && ee < 0.5;
}

/* ---------- видимость якорей ---------- */

/**
 * Видимость якоря. facing — косинус между «от центра модели к якорю» и
 * направлением на камеру (−1…1; < 0 — якорь на дальней стороне); occluded —
 * луч камера → якорь упирается в видимую непрозрачную деталь. Решает луч:
 * у плоских плат якорь сбоку-сзади сверху виден, хотя facing < 0.
 */
export interface HotspotVis {
  facing: number;
  occluded: boolean;
}

const _c = new Vector3();
const _w = new Vector3();
const _cam = new Vector3();
const _n = new Vector3();
const _v = new Vector3();

/** Узел и все его родители видимы (Raycaster видимость не проверяет). */
function shown(o: Object3D | null): boolean {
  for (let x = o; x; x = x.parent) if (!x.visible) return false;
  return true;
}

/**
 * Видимость якорей модели для камеры (мировые координаты уже обновлены):
 * occluded — луч камера → якорь упирается в видимую непрозрачную деталь
 * раньше якоря (допуск 8 % радиуса: якоря стоят у поверхности, иногда чуть
 * под ней); facing — для причины «задняя сторона». checkOcclusion = false —
 * лучи не пускать, оставить прежнее occluded (лучи — не чаще 10 Гц, showcase.ts).
 */
export function hotspotVisibility(
  m: PreparedModel,
  camera: Camera,
  raycaster: Raycaster,
  checkOcclusion: boolean,
  out: HotspotVis[] = [],
): HotspotVis[] {
  camera.getWorldPosition(_cam);
  m.root.getWorldPosition(_c);
  const worldR = m.root.matrixWorld.getMaxScaleOnAxis();
  const hits: Intersection[] = [];
  m.hotspots.forEach((h, i) => {
    const prev = out[i];
    h.object.getWorldPosition(_w);
    _n.subVectors(_w, _c);
    _v.subVectors(_cam, _w);
    const nl = _n.length();
    const dist = _v.length();
    // Якорь почти в центре модели — направление «от центра» ненадёжно.
    const facing = nl < 0.08 * worldR || dist < 1e-6 ? 1 : _n.dot(_v) / (nl * dist);
    let occluded = prev?.occluded ?? false;
    if (checkOcclusion && dist > 1e-6) {
      hits.length = 0;
      raycaster.set(_cam, _v.multiplyScalar(-1 / dist));
      raycaster.near = 0;
      raycaster.far = Math.max(0, dist - 0.08 * worldR);
      raycaster.intersectObject(m.root, true, hits);
      occluded = hits.some((hit) => {
        const mesh = hit.object as Mesh;
        if (!mesh.isMesh || !shown(mesh)) return false;
        if (/^fx_/.test(mesh.name) || /^fx_/.test(mesh.parent?.name ?? '')) return false;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        // Стекло и дымчатые крышки якорь не закрывают (сквозь них видно).
        return mats.some((x) => !x.transparent || x.opacity > 0.6);
      });
    }
    out[i] = { facing, occluded };
  });
  out.length = m.hotspots.length;
  return out;
}

/** Общий Raycaster витрины (лучи только по видимым деталям — см. shown()). */
export function makeHotspotRaycaster(): Raycaster {
  return new Raycaster();
}

/* ---------- студия ---------- */

/** Мягкая круглая тень (альфа-градиент), без DOM: DataTexture 64×64. */
function shadowTexture(): DataTexture {
  const n = 64;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const dx = (x + 0.5) / n - 0.5;
      const dy = (y + 0.5) / n - 0.5;
      const r = Math.min(1, Math.hypot(dx, dy) * 2);
      const a = Math.pow(1 - r * r, 2.2);
      const o = (y * n + x) * 4;
      data[o] = data[o + 1] = data[o + 2] = 0;
      data[o + 3] = Math.round(a * 255);
    }
  const t = new DataTexture(data, n, n, RGBAFormat);
  t.needsUpdate = true;
  return t;
}

/** Состояние волны скана для кадра: положение плоскости 0…1 (снизу вверх) и сила 0…1. */
export interface ScanFrame {
  pos: number;
  amount: number;
}

export interface Studio {
  scene: Scene;
  camera: PerspectiveCamera;
  /** Положение в кадре (в системе камеры). */
  anchor: Group;
  /** Наклон «паспорта» + тангаж фазы (X). */
  tilt: Group;
  /** Вертушка (Y) — внутри неё модель. */
  turntable: Group;
  /** Подставка: тень и кольцо (в системе tilt — пол не вращается с моделью). */
  floor: Group;
  shadow: Mesh;
  ring: Mesh;
  scan: ScanUniforms;
  /** Тон-маппинг и экспозиция прохода витрины (design-tokens.json → studio). */
  toneMapping: ToneMapping;
  exposure: number;
  /** Отражения: «тёмная студия» с двумя софтбоксами → PMREM (лениво, при первом показе). */
  ensureEnv(renderer: WebGLRenderer): void;
  setModel(m: PreparedModel | null): void;
  /** v11: второй объект на вертушке поверх модели (облако точек при проявлении); null — нет. */
  setOverlay(o: Object3D | null): void;
  /** Поставить модель по фазе: центр зоны в системе камеры и дистанция для радиуса 1. */
  pose(
    m: PreparedModel,
    phase: Phase,
    place: { x: number; y: number; distance: number },
    zone: { width: number; height: number; viewHeight: number },
    extraYawDeg?: number,
    scan?: ScanFrame,
  ): void;
  dispose(): void;
}

/** Свет студии в системе камеры: направление НА источник (design-tokens.json → studio). */
const STUDIO_LIGHTS = [
  { color: '#F4F7FF', intensity: 2.6, dir: [-0.55, 0.75, 0.55] },
  { color: '#9FD8FF', intensity: 3.2, dir: [0.6, 0.35, -0.75] },
  { color: '#8FD3FF', intensity: 1.6, dir: [-0.7, 0.2, -0.65] },
] as const;
const SOFTBOXES = [
  { color: '#FFFFFF', intensity: 6, pos: [-2, 2.5, 1.5], size: [3, 0.6] },
  { color: '#9FD8FF', intensity: 3, pos: [2.5, 1.2, -2], size: [0.4, 3] },
  // Фронтальный заполняющий софтбокс (низко, со стороны зрителя): блик на тёмных
  // глянцевых лицевых панелях (экран монитора, окно считывателя) — QA П2-5.
  { color: '#DCE8FF', intensity: 1.6, pos: [0.6, 0.2, 3], size: [2.4, 1.1] },
] as const;
/** Заполняющий свет студии (полусфера) и сила отражений: подняты для тёмных материалов. */
export const STUDIO_FILL = { sky: '#7F9CCB', ground: '#141B29', hemi: 0.75, env: 0.8 } as const;

/** «Тёмная студия» для PMREM: чёрный фон и два софтбокса-полосы (блики на ENIG, олове, стекле). */
function softboxScene(): { scene: Scene; dispose(): void } {
  const scene = new Scene();
  scene.background = new Color(0x000000);
  const geos: PlaneGeometry[] = [];
  const mats: MeshBasicMaterial[] = [];
  for (const b of SOFTBOXES) {
    const g = new PlaneGeometry(b.size[0], b.size[1]);
    const m = new MeshBasicMaterial({ color: new Color(b.color).multiplyScalar(b.intensity), side: DoubleSide });
    const mesh = new Mesh(g, m);
    mesh.position.set(b.pos[0], b.pos[1], b.pos[2]);
    mesh.lookAt(0, 0, 0);
    scene.add(mesh);
    geos.push(g);
    mats.push(m);
  }
  return {
    scene,
    dispose() {
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    },
  };
}

export function createStudio(fovDeg = 30): Studio {
  const scene = new Scene();
  const camera = new PerspectiveCamera(fovDeg, 16 / 9, 0.05, 200);
  const anchor = new Group();
  const tilt = new Group();
  const turntable = new Group();
  const floor = new Group();
  anchor.add(tilt);
  tilt.add(turntable, floor);
  scene.add(anchor);

  // Ключ (слева-сверху-спереди), два контровых (холодные кромки на ночи), заполнение-полусфера.
  const lights = STUDIO_LIGHTS.map((l) => {
    const d = new DirectionalLight(new Color(l.color), l.intensity);
    scene.add(d, d.target);
    return { light: d, dir: new Vector3(l.dir[0], l.dir[1], l.dir[2]).normalize() };
  });
  const hemi = new HemisphereLight(new Color(STUDIO_FILL.sky), new Color(STUDIO_FILL.ground), STUDIO_FILL.hemi);
  scene.add(hemi);

  const shadowTex = shadowTexture();
  const shadow = new Mesh(
    new PlaneGeometry(1, 1),
    new MeshBasicMaterial({
      map: shadowTex,
      color: 0x000000,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.renderOrder = 1;
  // Кольцо-подставка: радиус 0,62 диагонали габарита, #8FD3FF, прозрачность 0,22.
  const ring = new Mesh(
    new RingGeometry(0.985, 1, 128),
    new MeshBasicMaterial({
      color: new Color('#8FD3FF'),
      transparent: true,
      opacity: 0.22,
      blending: AdditiveBlending,
      depthWrite: false,
      side: DoubleSide,
    }),
  );
  ring.rotation.x = -Math.PI / 2;
  ring.renderOrder = 1;
  floor.add(shadow, ring);

  const scan = makeScanUniforms();
  let envTex: Texture | null = null;
  let current: PreparedModel | null = null;
  let overlay: Object3D | null = null;
  const tmp = new Vector3();
  const axis = new Vector3();

  return {
    scene,
    camera,
    anchor,
    tilt,
    turntable,
    floor,
    shadow,
    ring,
    scan,
    toneMapping: NeutralToneMapping,
    exposure: 1.0,
    ensureEnv(renderer) {
      if (envTex) return;
      const pmrem = new PMREMGenerator(renderer);
      const box = softboxScene();
      envTex = pmrem.fromScene(box.scene, 0.035).texture;
      box.dispose();
      pmrem.dispose();
      scene.environment = envTex;
      scene.environmentIntensity = STUDIO_FILL.env;
    },
    setModel(m) {
      if (current === m) return;
      if (current) turntable.remove(current.root);
      current = m;
      if (m) turntable.add(m.root);
    },
    setOverlay(o) {
      if (overlay === o) return;
      if (overlay) turntable.remove(overlay);
      overlay = o;
      if (o) turntable.add(o);
    },
    pose(m, phase, place, zone, extraYawDeg = 0, scanFrame) {
      // Масштаб «камеры»: собранная модель крупнее, при раскрытии кадр отъезжает.
      const r = m.radiusAssembled + (1 - m.radiusAssembled) * phase.explode;
      const d = place.distance * r;
      const t = Math.tan((camera.fov * DEG) / 2);
      // Сдвиг фазы — в долях зоны (зона в px → система камеры на глубине d).
      const pxToView = (2 * d * t) / Math.max(1, zone.viewHeight);
      anchor.position.set(
        place.x * r + phase.x * zone.width * pxToView,
        place.y * r + phase.y * zone.height * pxToView,
        -d,
      );
      anchor.scale.setScalar(phase.scale);
      tilt.rotation.set((m.spec.camera.elevationDeg + phase.pitchDeg) * DEG, 0, 0);
      turntable.rotation.set(0, (-m.spec.camera.azimuthDeg + phase.yawDeg + extraYawDeg) * DEG, 0);
      floor.position.set(0, -m.halfHeight - 0.02, 0);
      ring.scale.setScalar(0.62 * m.diag);
      shadow.scale.setScalar(1.25 * m.diag);
      const settle = phase.arrive * (1 - phase.leave);
      (shadow.material as MeshBasicMaterial).opacity = 0.55 * settle * (1 - 0.45 * phase.explode);
      (ring.material as MeshBasicMaterial).opacity = 0.22 * settle;
      // Свет следует за моделью (направления постоянны в системе камеры).
      for (const l of lights) {
        l.light.target.position.copy(anchor.position);
        l.light.position.copy(anchor.position).addScaledVector(l.dir, 6);
      }
      // Скан: ось — «верх» модели в мире; плоскость снизу вверх по габариту.
      anchor.updateMatrixWorld(true);
      axis.setFromMatrixColumn(tilt.matrixWorld, 1).normalize();
      const k = anchor.scale.x;
      const c = tmp.setFromMatrixPosition(turntable.matrixWorld).dot(axis);
      const h = m.height * k;
      const sf = scanFrame ?? { pos: 0, amount: 0 };
      scan.uScanAxis.value.copy(axis);
      // Плоскость проходит от низа (с запасом на мягкий край) до верха габарита.
      scan.uScanPos.value = c - h * 0.6 + h * 1.2 * sf.pos;
      scan.uScanWidth.value = Math.max(1e-4, 0.018 * h * 1.6);
      scan.uScanGrid.value = 1 / Math.max(1e-4, 0.012 * m.diag * k);
      scan.uScanAmount.value = sf.amount;
    },
    dispose() {
      if (current) turntable.remove(current.root);
      current = null;
      if (overlay) turntable.remove(overlay);
      overlay = null;
      envTex?.dispose();
      shadowTex.dispose();
      shadow.geometry.dispose();
      (shadow.material as Material).dispose();
      ring.geometry.dispose();
      (ring.material as Material).dispose();
    },
  };
}
