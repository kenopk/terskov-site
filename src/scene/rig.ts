/**
 * Подготовка модели к сцене (без Vite, проверяется в node): ориентация,
 * нормализация по описанной сфере, опорная точка, винты, маркеры выносок.
 * Замена модели — подмена файла и блока model в drone.config.json, без кода:
 * - масштаб: описанная сфера вокруг опорной точки → радиус normalize.radius;
 * - опорная точка: центр габаритного ящика + pivot.offset (доли радиуса);
 * - оси: rotationOffsetDeg;
 * - винты: propellers.mode = names | auto (по шаблонам имён) | none;
 * - выноски: anchor.node (имя узла) или anchor.bbox (доли габаритного ящика).
 */
import {
  Box3,
  Group,
  Object3D,
  Vector3,
  type Material,
  type Mesh,
  type MeshStandardMaterial,
} from 'three';
import type { CalloutSpec, SceneConfig } from './config.ts';

const DEG = Math.PI / 180;

export interface Propeller {
  node: Object3D;
  direction: number;
  /** lift — подъёмный (висение), cruise — маршевый (толкающий). */
  kind: 'lift' | 'cruise';
  axis: 'x' | 'y' | 'z';
  axisSign: 1 | -1;
  /** Полные визуальные обороты, рад/с. */
  radPerSec: number;
  /** Угол парковки при остановке (рад) или null. */
  park: number | null;
  parkPeriod: number;
  /** Диски размытия этого винта. */
  blur: Object3D[];
}

export interface DroneModel {
  kind: 'glb' | 'stub';
  /** Узел, который двигает и вращает сцена (поза). Внутри — нормализованная модель. */
  root: Group;
  propellers: Propeller[];
  /** Диски размытия заглушки — показываются при вращении винтов. */
  blurDiscs: Object3D[];
  /** Маркеры выносок (дочерние узлы модели), по id выноски. */
  anchors: Map<string, Object3D>;
  /**
   * Опорные точки силуэта в системе root (x, y, z подряд): выборка вершин и
   * крайние точки каждого меша, включая диски винтов. По ним сцена считает
   * экранный прямоугольник дрона (подписи, вписывание в кадр).
   */
  hull: Float32Array;
  dispose(): void;
}

/** Радиус описанной сферы вокруг center по вершинам всех мешей (в системе root). */
function boundingRadius(root: Object3D, center: Vector3): number {
  root.updateMatrixWorld(true);
  const v = new Vector3();
  let r2 = 0;
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      r2 = Math.max(r2, v.distanceToSquared(center));
    }
  });
  return Math.sqrt(r2);
}

/** Маршевый ли винт (имя по propellers.cruisePatterns). */
export function isCruiseProp(node: Object3D, cfg: SceneConfig): boolean {
  const n = node.name.toLowerCase();
  return cfg.propellers.cruisePatterns.some((p) => n.includes(p.toLowerCase()));
}

/** Винты: по именам (mode=names) или по шаблонам (auto); берутся верхние совпадения. */
export function findPropellers(model: Object3D, cfg: SceneConfig): Object3D[] {
  const p = cfg.propellers;
  if (p.mode === 'none') return [];
  const found: Object3D[] = [];
  const names = new Set(p.nodeNames);
  const patterns = p.namePatterns.map((s) => s.toLowerCase());
  const matches = (o: Object3D) => {
    if (!o.name) return false;
    if (p.mode === 'names') return names.has(o.name);
    const n = o.name.toLowerCase();
    return patterns.some((s) => n.includes(s));
  };
  const walk = (o: Object3D) => {
    if (o !== model && matches(o)) {
      found.push(o); // потомков совпавшего узла не берём: лопасть внутри винта
      return;
    }
    o.children.forEach(walk);
  };
  walk(model);
  return found;
}

/**
 * Узел винта крутится вокруг своей оси. Если его начало координат не в центре
 * (частая ситуация в GLB), вставляем промежуточный узел в центре габарита.
 */
function centerPivot(node: Object3D): Object3D {
  const parent = node.parent;
  if (!parent) return node;
  parent.updateMatrixWorld(true);
  const box = new Box3().setFromObject(node, true);
  if (box.isEmpty()) return node;
  const centerWorld = box.getCenter(new Vector3());
  const originWorld = node.getWorldPosition(new Vector3());
  const size = box.getSize(new Vector3()).length();
  if (centerWorld.distanceTo(originWorld) < size * 0.02) return node;
  const pivot = new Object3D();
  pivot.name = `${node.name}__pivot`;
  pivot.position.copy(parent.worldToLocal(centerWorld.clone()));
  parent.add(pivot);
  pivot.attach(node);
  return pivot;
}

function isDescendant(node: Object3D, ancestor: Object3D): boolean {
  for (let p: Object3D | null = node; p; p = p.parent) if (p === ancestor) return true;
  return false;
}

/**
 * Опорные точки силуэта в системе root: у каждого меша — 6 крайних вершин по
 * осям и равномерная выборка, всего не больше ~maxPoints. Диски винтов
 * (невидимые в покое) тоже входят: вращаясь, винт заметает весь диск.
 */
export function hullPoints(root: Object3D, maxPoints = 600): Float32Array {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const meshes: Mesh[] = [];
  let total = 0;
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const pos = mesh.geometry.getAttribute('position');
    if (!pos) return;
    meshes.push(mesh);
    total += pos.count;
  });
  const stride = Math.max(1, Math.ceil(total / maxPoints));
  const out: number[] = [];
  const v = new Vector3();
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    const toRoot = inv.clone().multiply(mesh.matrixWorld);
    const ext: number[] = [0, 0, 0, 0, 0, 0];
    const extV: number[] = [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toRoot);
      if (i % stride === 0) out.push(v.x, v.y, v.z);
      const c = [v.x, v.x, v.y, v.y, v.z, v.z];
      for (let k = 0; k < 6; k++) {
        const val = c[k] as number;
        const better = k % 2 === 0 ? val < (extV[k] as number) : val > (extV[k] as number);
        if (better) {
          extV[k] = val;
          ext[k] = i;
        }
      }
    }
    for (const i of new Set(ext)) {
      v.fromBufferAttribute(pos, i).applyMatrix4(toRoot);
      out.push(v.x, v.y, v.z);
    }
  }
  return new Float32Array(out);
}

function makeAnchor(spec: CalloutSpec, model: Object3D, norm: Object3D, box: Box3): Object3D {
  const marker = new Object3D();
  marker.name = `callout_${spec.id}`;
  const node = spec.anchorNode ? model.getObjectByName(spec.anchorNode) : undefined;
  const world = new Vector3();
  if (node) {
    const nb = new Box3().setFromObject(node, true);
    if (nb.isEmpty()) node.getWorldPosition(world);
    else nb.getCenter(world);
  } else {
    const size = box.getSize(new Vector3());
    const c = box.getCenter(new Vector3());
    world.set(
      c.x + spec.anchorBox.x * size.x,
      c.y + spec.anchorBox.y * size.y,
      c.z + spec.anchorBox.z * size.z,
    );
  }
  norm.add(marker);
  norm.updateMatrixWorld(true);
  marker.position.copy(norm.worldToLocal(world));
  return marker;
}

export function rigModel(
  model: Object3D,
  cfg: SceneConfig,
  kind: DroneModel['kind'],
  blurDiscs: Object3D[] = [],
): DroneModel {
  // Ориентация → измерение → центрирование → масштаб.
  const root = new Group();
  root.name = 'drone';
  const norm = new Group();
  norm.name = 'drone-normalized';
  const orient = new Group();
  orient.name = 'drone-orient';
  orient.rotation.set(
    cfg.rotationOffsetDeg.x * DEG,
    cfg.rotationOffsetDeg.y * DEG,
    cfg.rotationOffsetDeg.z * DEG,
  );
  orient.add(model);
  orient.updateMatrixWorld(true);
  const box = new Box3().setFromObject(orient, true);
  const center = box.getCenter(new Vector3());
  const radius = boundingRadius(orient, center) || 1;
  center.add(
    new Vector3(cfg.pivotOffset.x, cfg.pivotOffset.y, cfg.pivotOffset.z).multiplyScalar(radius),
  );
  orient.position.copy(center).negate();
  norm.add(orient);
  norm.scale.setScalar(cfg.normalizeRadius / radius);
  root.add(norm);
  root.updateMatrixWorld(true);

  // Материалы и тени.
  const materials = new Set<Material>();
  model.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    const isBlur = blurDiscs.includes(mesh);
    mesh.castShadow = cfg.materials.castShadow && !isBlur;
    mesh.receiveShadow = cfg.materials.receiveShadow && !isBlur;
    const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of list) {
      materials.add(m);
      const std = m as MeshStandardMaterial;
      if ('envMapIntensity' in std) std.envMapIntensity = cfg.materials.envMapIntensity;
    }
  });

  // Винты: подъёмные и маршевый. В режиме auto крутим только правдоподобный
  // набор (3–8 подъёмных, 1–2 маршевых): иначе шаблон мог поймать отдельные лопасти.
  const P = cfg.propellers;
  const propNodes = findPropellers(model, cfg);
  const liftNodes = propNodes.filter((n) => !isCruiseProp(n, cfg));
  const cruiseNodes = propNodes.filter((n) => isCruiseProp(n, cfg));
  const byNames = P.mode === 'names';
  const liftOk = byNames || (liftNodes.length >= 3 && liftNodes.length <= 8);
  const cruiseOk = byNames || (cruiseNodes.length >= 1 && cruiseNodes.length <= 2);
  const park = P.parkDeg !== null ? P.parkDeg * DEG : kind === 'stub' ? 0 : null;
  const blurOf = (n: Object3D) => blurDiscs.filter((d) => isDescendant(d, n));
  const propellers: Propeller[] = [];
  if (liftOk)
    liftNodes.forEach((n, i) =>
      propellers.push({
        node: kind === 'glb' ? centerPivot(n) : n,
        direction: P.directions[i % Math.max(1, P.directions.length)] ?? 1,
        kind: 'lift',
        axis: P.axis,
        axisSign: P.axisSign,
        radPerSec: P.radPerSec,
        park,
        parkPeriod: P.parkPeriodDeg * DEG,
        blur: blurOf(n),
      }),
    );
  if (cruiseOk)
    cruiseNodes.forEach((n) =>
      propellers.push({
        node: kind === 'glb' ? centerPivot(n) : n,
        direction: P.cruise.direction,
        kind: 'cruise',
        axis: P.cruise.axis,
        axisSign: P.cruise.axisSign,
        radPerSec: P.cruise.radPerSec,
        park: null,
        parkPeriod: 0,
        blur: blurOf(n),
      }),
    );
  if ((liftNodes.length > 0 && !liftOk) || (cruiseNodes.length > 0 && !cruiseOk))
    console.info(
      `[scene] узлов-винтов: подъёмных ${liftNodes.length}, маршевых ${cruiseNodes.length} — ` +
        'неправдоподобный набор не вращаю (укажите propellers.nodeNames и mode = names)',
    );

  // Маркеры выносок: габарит в мировых координатах уже нормализованной модели (root в начале координат).
  const boxWorld = new Box3().setFromObject(orient, true);
  const anchors = new Map<string, Object3D>();
  for (const spec of cfg.callouts) anchors.set(spec.id, makeAnchor(spec, model, norm, boxWorld));

  return {
    kind,
    root,
    propellers,
    blurDiscs,
    anchors,
    hull: hullPoints(root),
    dispose() {
      root.traverse((obj) => {
        const mesh = obj as Mesh;
        if (mesh.isMesh) mesh.geometry.dispose();
      });
      for (const m of materials) {
        for (const value of Object.values(m)) {
          if (value && typeof value === 'object' && 'isTexture' in value) {
            (value as { dispose(): void }).dispose();
          }
        }
        m.dispose();
      }
    },
  };
}
