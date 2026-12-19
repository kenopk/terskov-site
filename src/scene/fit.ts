/**
 * Поза → узлы three, экранный прямоугольник силуэта и вписывание героя в кадр.
 * Без DOM (проверяется в node): index.ts передаёт размеры окна и зоны avoid.
 */
import { Vector3, type Group, type Object3D, type PerspectiveCamera } from 'three';
import { boundsOf, fitScale, ndcToView, type Pose, type ScreenRect } from './math.ts';

const DEG = Math.PI / 180;

/** Узлы позы: позиция → крен в плоскости экрана → ориентация → крен крыла → модель. */
export interface PoseRig {
  posNode: Group;
  bankNode: Group;
  attNode: Group;
  wingBankNode: Group;
  /** Корень модели (DroneModel.root). */
  model: Object3D;
  /** Опорные точки силуэта в системе model (DroneModel.hull). */
  hull: Float32Array;
}

export interface View {
  width: number;
  height: number;
  fovDeg: number;
}

/** Ставит узлы в позу (без крена). scale — итоговый масштаб posNode. */
export function placePose(rig: PoseRig, p: Pose, scale: number, view: View): void {
  const aspect = view.width / view.height;
  const pos = ndcToView(p.x, p.y, p.depth, view.fovDeg, aspect);
  rig.posNode.position.set(pos.x, pos.y, pos.z);
  rig.posNode.scale.setScalar(Math.max(1e-4, scale));
  rig.bankNode.rotation.z = 0;
  rig.wingBankNode.rotation.z = 0;
  rig.attNode.rotation.set(p.pitch * DEG, p.yaw * DEG, -p.roll * DEG, 'ZXY');
}

const hp = new Vector3();
const pts: { x: number; y: number }[] = [];

/** Прямоугольник силуэта в CSS px окна по текущим матрицам узлов. */
export function projectRect(
  rig: PoseRig,
  camera: PerspectiveCamera,
  view: View,
): ScreenRect | null {
  rig.posNode.updateMatrixWorld(true);
  const mw = rig.model.matrixWorld;
  const h = rig.hull;
  pts.length = 0;
  for (let i = 0; i < h.length; i += 3) {
    hp.set(h[i] as number, h[i + 1] as number, h[i + 2] as number)
      .applyMatrix4(mw)
      .project(camera);
    pts.push({ x: ((hp.x + 1) / 2) * view.width, y: ((1 - hp.y) / 2) * view.height });
  }
  return boundsOf(pts);
}

export interface HeroFitInput {
  rig: PoseRig;
  camera: PerspectiveCamera;
  view: View;
  /** Табличная поза героя. */
  pose: Pose;
  /** Масштаб posNode при множителе 1 (heroHeightFraction, aspectFit). */
  baseScale: number;
  /** Поле от краёв окна, px. */
  margin: number;
  avoid: readonly ScreenRect[];
  pad: number;
  /** Зона дрона (px окна): силуэт должен остаться внутри. null — всё окно. */
  bounds?: ScreenRect | null;
  /** Нижняя граница множителя (heroMinFraction / heroHeightFraction). */
  minFit: number;
}

export interface HeroFit {
  /** Множитель размера героя, minFit…1. */
  k: number;
  /** Прямоугольник силуэта героя после вписывания. */
  rect: ScreenRect | null;
  /** Индексы зон avoid, внутри которых центр дрона (масштабом не решается). */
  blocked: number[];
}

/**
 * Дрон в герое уменьшается, пока силуэт не войдёт в окно с полем margin и не
 * выйдет из зон avoid (с отступом pad). Перспектива нелинейна — 3 итерации.
 */
export function fitHero(i: HeroFitInput): HeroFit {
  const { view, pose } = i;
  const c = { x: ((pose.x + 1) / 2) * view.width, y: ((1 - pose.y) / 2) * view.height };
  let k = 1;
  let blocked: number[] = [];
  for (let iter = 0; iter < 4; iter++) {
    placePose(i.rig, pose, i.baseScale * k, view);
    const rect = projectRect(i.rig, i.camera, view);
    if (!rect) break;
    const f = fitScale(
      c,
      { l: c.x - rect.x0, r: rect.x1 - c.x, t: c.y - rect.y0, b: rect.y1 - c.y },
      { w: view.width, h: view.height },
      i.margin,
      i.avoid,
      i.pad,
      i.bounds ?? null,
    );
    blocked = f.blocked;
    const next = Math.min(1, k * f.k);
    const done = Math.abs(next - k) < 0.003;
    k = next;
    if (done) break;
  }
  k = Math.max(i.minFit, Math.min(1, k));
  placePose(i.rig, pose, i.baseScale * k, view);
  return { k, rect: projectRect(i.rig, i.camera, view), blocked };
}
