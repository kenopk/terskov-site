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

export interface HeroFillInput {
  rig: PoseRig;
  camera: PerspectiveCamera;
  view: View;
  /** Табличная поза героя (x, y — исходный центр; поза не меняется). */
  pose: Pose;
  /** Масштаб posNode при множителе 1. */
  baseScale: number;
  /** Зона дрона (px окна). */
  zone: ScreenRect;
  /** Поле от краёв окна, px (зона обрезается окном минус поле). */
  margin: number;
  /** Запас на движение в герое (покачивание, мышь), px с каждой стороны. */
  motionPad: number;
  /** Множитель не больше этого (heroMaxFraction / heroHeightFraction). */
  maxK: number;
  /** Зоны «не заходить» (имя): если силуэт задел — уменьшение к центру зоны. */
  avoid: readonly ScreenRect[];
  pad: number;
}

export interface HeroFill {
  /** Множитель размера героя. */
  k: number;
  /** Сдвиг центра позы героя, NDC (прибавить к x, y обоих ключевых кадров героя). */
  dx: number;
  dy: number;
  /** Прямоугольник силуэта после заполнения, px окна. */
  rect: ScreenRect | null;
  /** Силуэт поместился без нарушения зон avoid. */
  ok: boolean;
}

/**
 * Герой ЗАПОЛНЯЕТ зону дрона: реальный силуэт модели (точки hull, с дисками
 * винтов) вписывается в зону «по меньшей стороне» и центрируется в ней.
 * Это убирает обе беды КТ2/разбора №1: дрон не мелкий (растёт до зоны) и не
 * обрезан (несимметричный силуэт не упирается в край — центр сдвигается).
 * Нижней границы размера нет: окно и имя главнее (правило владельца №1).
 */
export function fillHeroZone(i: HeroFillInput): HeroFill {
  const { view, zone } = i;
  const m = i.margin;
  const mp = i.motionPad;
  // Допустимая область: зона ∩ окно минус поле, минус запас на движение.
  const b = {
    x0: Math.max(m, zone.x0) + mp,
    y0: Math.max(m, zone.y0) + mp,
    x1: Math.min(view.width - m, zone.x1) - mp,
    y1: Math.min(view.height - m, zone.y1) - mp,
  };
  if (b.x1 - b.x0 < 8 || b.y1 - b.y0 < 8)
    return { k: 1, dx: 0, dy: 0, rect: null, ok: false };
  const tx = (b.x0 + b.x1) / 2;
  const ty = (b.y0 + b.y1) / 2;
  const pose = { ...i.pose };
  let k = 1;
  let rect: ScreenRect | null = null;
  for (let iter = 0; iter < 6; iter++) {
    placePose(i.rig, pose, i.baseScale * k, view);
    rect = projectRect(i.rig, i.camera, view);
    if (!rect) break;
    const w = Math.max(1e-3, rect.x1 - rect.x0);
    const h = Math.max(1e-3, rect.y1 - rect.y0);
    const f = Math.min((b.x1 - b.x0) / w, (b.y1 - b.y0) / h);
    const nextK = Math.min(i.maxK, k * f);
    // Центр силуэта → центр области (пиксели → NDC).
    const cx = (rect.x0 + rect.x1) / 2;
    const cy = (rect.y0 + rect.y1) / 2;
    pose.x += ((tx - cx) / view.width) * 2;
    pose.y -= ((ty - cy) / view.height) * 2;
    const done = Math.abs(nextK - k) < 0.002 && Math.abs(tx - cx) < 0.5 && Math.abs(ty - cy) < 0.5;
    k = nextK;
    if (done) break;
  }
  // Имя и прочие зоны avoid: если силуэт задел — уменьшать к центру области
  // (fitScale: по стороне, где нужно меньше всего уменьшать; 3 итерации — перспектива).
  const hits = (q: ScreenRect | null) =>
    !!q &&
    i.avoid.some(
      (a) => q.x0 < a.x1 + i.pad && q.x1 > a.x0 - i.pad && q.y0 < a.y1 + i.pad && q.y1 > a.y0 - i.pad,
    );
  let ok = !hits(rect);
  for (let iter = 0; iter < 4 && rect && !ok; iter++) {
    const c = { x: tx, y: ty };
    const f = fitScale(
      c,
      { l: c.x - rect.x0, r: rect.x1 - c.x, t: c.y - rect.y0, b: rect.y1 - c.y },
      { w: view.width, h: view.height },
      0,
      i.avoid,
      i.pad,
      null,
    );
    if (f.blocked.length) break; // центр зоны внутри имени — масштабом не решается
    k *= Math.min(1, f.k) * 0.995;
    placePose(i.rig, pose, i.baseScale * k, view);
    rect = projectRect(i.rig, i.camera, view);
    ok = !hits(rect);
  }
  placePose(i.rig, pose, i.baseScale * k, view);
  rect = projectRect(i.rig, i.camera, view);
  return { k, dx: pose.x - i.pose.x, dy: pose.y - i.pose.y, rect, ok };
}
