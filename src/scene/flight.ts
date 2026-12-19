/**
 * «Полётный контроллер» сцены — чистая логика движения дрона без three и DOM:
 * координата секций → сглаживание (масса) → поза с дугой → крен/наклон от
 * скорости → торможение → висение → реакция на указатель → влёт.
 * index.ts только передаёт входы (прокрутка, время, указатель) и применяет
 * выход к объектам three. Проверяется в node (src/scene/test/run.mjs).
 */
import type { FlightSpec, MotionSpec } from './config.ts';
import {
  bankFromVelocity,
  bankFromYawRate,
  loiterOffset,
  brakePitch,
  clamp01,
  damp,
  halfSine,
  idleOffset,
  interpolatePose,
  lerp,
  keyToSection,
  nearestSection,
  perFrameToTau,
  poseAtKeys,
  scrubToTau,
  valueAt,
  type LoiterParams,
  type Pose,
} from './math.ts';

export interface FlightInput {
  /** Цель по прокрутке: ключевая координата v (keyCoordinate), 2 кадра на секцию. */
  targetV: number;
  /** Время с прошлого шага, с (ограничивается 0,1 с). */
  dt: number;
  /** Соотношение сторон окна (ширина / высота). */
  aspect: number;
  /** Указатель в NDC окна (x вправо, y вниз), null — нет или pointer: coarse. */
  pointer: { x: number; y: number } | null;
}

export interface FlightOutput {
  pose: Pose;
  /** Крен в плоскости экрана от скорости, градусы (+ правый борт вниз). Только висение (коптерная динамика). */
  bankRoll: number;
  /**
   * Крен самолёта вокруг СОБСТВЕННОЙ продольной оси, градусы (+ правое крыло
   * пилота вниз): виражи и развороты в марше. Не зависит от ракурса.
   */
  bank: number;
  /** 1 — висение на подъёмных винтах, 0 — маршевый полёт; между — переход. */
  hover: number;
  /** Координата для света (своё, более медленное сглаживание). */
  lightU: number;
  /** Координата секций для выносок и веса героя (из сглаженной v). */
  u: number;
  /** Сглаженная ключевая координата. */
  v: number;
  /** Сглаживание, крен, торможение, указатель и влёт пришли в покой (висение не в счёт). */
  settled: boolean;
  /** Есть непрерывное движение (висение) — в обычном режиме кадры нужны всегда. */
  idle: boolean;
  /** Влёт закончился на этом шаге. */
  introFinished: boolean;
  /** Время влёта, с (−1 — влёта нет или закончен). */
  introTime: number;
}

const SPEED_MOVING = 0.02; // доли ширины экрана в секунду
const SPEED_STOPPED = 0.008;

/** Самолётные параметры по умолчанию: без них Flight ведёт себя как прежде (всё висение). */
export interface FlightOptions {
  /** Вес висения по секциям: 1 — hover, 0 — cruise. По умолчанию все 1. */
  hover?: readonly number[];
  loiter?: LoiterParams;
  bankGain?: number;
  bankMax?: number;
}

export function flightOptions(hover: readonly number[], f: FlightSpec): FlightOptions {
  return { hover, loiter: f.loiter, bankGain: f.bankGain, bankMax: f.bankMax };
}

/**
 * Висение во время влёта: дрон подходит в марше и в конце «зависает»
 * (переход начинается на середине attitudeDelay и заканчивается вместе с углами).
 */
export function introHover(t: number, m: MotionSpec['flyIn']): number {
  const start = 0.5 * m.attitudeDelay;
  const end = m.attitudeDelay + 0.5 * m.attitudeDuration;
  const k = clamp01((t - start) / Math.max(0.01, end - start));
  return k * k * (3 - 2 * k);
}

/** Поза влёта на момент t (storyboard §2): позиция по arrive с дугой, углы — в две фазы. */
export function introPose(t: number, from: Pose, to: Pose, m: MotionSpec['flyIn']): Pose {
  const D = Math.max(0.01, m.duration);
  const tp = clamp01(t / D);
  const pe = m.position(tp);
  const base = interpolatePose(from, to, pe, 0);
  base.y += m.arcLift * halfSine(tp);
  base.scale = lerp(from.scale, to.scale, pe);

  // Углы: до attitudeDelay проходят 85 % пути по arrive, затем «садятся» по settle.
  const delay = Math.max(0.01, m.attitudeDelay);
  const mid = 0.85;
  let k: number;
  if (t < delay) k = mid * m.position(clamp01(t / delay));
  else k = lerp(mid, 1, m.attitude(clamp01((t - delay) / Math.max(0.01, m.attitudeDuration))));
  base.yaw = lerp(from.yaw, to.yaw, k);
  base.roll = lerp(from.roll, to.roll, k);
  base.pitch =
    lerp(from.pitch, to.pitch, k) + brakePitch(t - delay, m.brakePitch, m.attitudeDuration);
  return base;
}

export const introLength = (m: MotionSpec['flyIn']): number =>
  Math.max(m.duration, m.attitudeDelay + m.attitudeDuration);

export class Flight {
  private v: number;
  private lightV: number;
  private prev: Pose | null = null;
  private bankRoll = 0;
  private bankPitch = 0;
  private isMoving = false;
  private brakeT = Infinity;
  private time = 0;
  private ptrYaw = 0;
  private ptrPitch = 0;
  private introT = -1;
  private bank = 0;
  private prevYaw: number | null = null;
  private readonly hoverW: readonly number[];
  private readonly loiter: LoiterParams | null;
  private readonly bankGain: number;
  private readonly bankMax: number;
  /** Без движения: без сглаживания, висения, крена и указателя (reduced-motion / «Пауза»). */
  reduced = false;

  private keys: readonly Pose[];
  private readonly motion: MotionSpec;
  private readonly introFrom: Pose;

  /** keys — ключевые кадры keyPoses(): по два на секцию. */
  constructor(
    keys: readonly Pose[],
    motion: MotionSpec,
    introFrom: Pose,
    startV = 0,
    opts: FlightOptions = {},
  ) {
    if (keys.length === 0) throw new Error('Flight: нет поз секций');
    this.keys = keys;
    this.motion = motion;
    this.introFrom = introFrom;
    this.v = startV;
    this.lightV = startV;
    const n = Math.max(1, Math.floor(keys.length / 2));
    this.hoverW = Array.from({ length: n }, (_, i) => clamp01(opts.hover?.[i] ?? 1));
    this.loiter = opts.loiter ?? null;
    this.bankGain = opts.bankGain ?? 0.25;
    this.bankMax = opts.bankMax ?? 22;
  }

  /** Вес висения для координаты секций u. */
  hoverAt(u: number): number {
    return valueAt(u, this.hoverW);
  }

  /** Сменить набор поз (например, мобильные позиции после resize) без скачка координаты. */
  setKeys(keys: readonly Pose[]): void {
    if (keys.length === this.keys.length) this.keys = keys;
  }

  private get sections(): number {
    return Math.max(1, Math.floor(this.keys.length / 2));
  }

  startIntro(): void {
    this.introT = 0;
  }

  /** Довести влёт до конца (вкладка была скрыта, включили «Паузу»). */
  finishIntro(): void {
    if (this.introT >= 0) this.introT = introLength(this.motion.flyIn);
  }

  get introActive(): boolean {
    return this.introT >= 0;
  }

  /** Мгновенно поставить дрон в позицию v (поздняя загрузка, перестановка без движения). */
  snap(v: number): void {
    this.v = v;
    this.lightV = v;
    this.prev = null;
    this.bankRoll = 0;
    this.bankPitch = 0;
    this.isMoving = false;
    this.brakeT = Infinity;
    this.bank = 0;
    this.prevYaw = null;
  }

  step(input: FlightInput): FlightOutput {
    const m = this.motion;
    const dt = Math.min(0.1, Math.max(0, input.dt));
    this.time += dt;

    if (this.reduced) {
      // Ровно табличная поза секции (начало удержания, без дрейфа).
      const sec = nearestSection(keyToSection(input.targetV), this.sections);
      if (this.v !== 2 * sec) this.snap(2 * sec);
      const pose = poseAtKeys(this.v, this.keys, 0);
      const finished = this.introT >= 0;
      this.introT = -1;
      return {
        pose,
        bankRoll: 0,
        bank: 0,
        hover: this.hoverAt(sec),
        lightU: sec,
        u: sec,
        v: this.v,
        settled: true,
        idle: false,
        introFinished: finished,
        introTime: -1,
      };
    }

    // Масса: координата догоняет цель с запаздыванием scrub.
    this.v = damp(this.v, input.targetV, scrubToTau(m.transfer.scrub), dt);
    this.lightV = damp(this.lightV, input.targetV, scrubToTau(m.light.scrub), dt);
    const pose = poseAtKeys(this.v, this.keys, m.transfer.arcLift);
    const u = keyToSection(this.v);
    // Висение ↔ марш. Во время влёта дрон подходит в марше и зависает в конце.
    let hover = this.hoverAt(u);
    if (this.introT >= 0) hover *= introHover(this.introT, m.flyIn);
    const cruise = 1 - hover;

    // Скорость по экрану в долях ширины в секунду.
    let vx = 0;
    let vy = 0;
    if (this.prev && dt > 0) {
      vx = (pose.x - this.prev.x) / 2 / dt;
      vy = (pose.y - this.prev.y) / 2 / dt / Math.max(0.1, input.aspect);
    }
    this.prev = { ...pose };
    const speed = Math.hypot(vx, vy);
    const bank = bankFromVelocity(vx, vy, m.transfer);
    const tauBank = perFrameToTau(m.transfer.smoothing);
    // Коптерная динамика (крен в плоскости экрана, нос вниз от скорости,
    // торможение) — только при висении. В марше крен — самолётный, от разворота.
    this.bankRoll = damp(this.bankRoll, bank.roll * hover, tauBank, dt);
    this.bankPitch = damp(this.bankPitch, bank.pitch * hover, tauBank, dt);
    const yawRate = this.prevYaw !== null && dt > 0 ? (pose.yaw - this.prevYaw) / dt : 0;
    this.prevYaw = pose.yaw;
    const turnBank = bankFromYawRate(yawRate, this.bankGain, this.bankMax) * cruise;
    this.bank = damp(this.bank, turnBank, tauBank, dt);

    // Торможение: после движения нос задирается по полусинусу.
    if (speed > SPEED_MOVING) this.isMoving = true;
    else if (this.isMoving && speed < SPEED_STOPPED) {
      this.isMoving = false;
      this.brakeT = 0;
    }
    let brake = 0;
    if (Number.isFinite(this.brakeT)) {
      brake = hover * brakePitch(this.brakeT, m.transfer.brakePitch, m.transfer.brakeDuration);
      this.brakeT += dt;
      if (this.brakeT > m.transfer.brakeDuration) this.brakeT = Infinity;
    }

    // Висение (качание) и виражи (марш) — смешиваются по весу висения.
    const idle = idleOffset(this.time, m.idle.bobY, m.idle.bobRoll, m.idle.period, m.idle.ease);
    const lo = this.loiter
      ? loiterOffset(this.time, pose.yaw, this.loiter)
      : { x: 0, y: 0, depthMul: 1, yaw: 0, bank: 0 };

    // Указатель: только в герое, вес падает при уходе из него.
    const heroW = clamp01(1 - u);
    const tauPtr = perFrameToTau(m.pointer.lerp);
    const pYaw = input.pointer ? input.pointer.x * m.pointer.yawMax * heroW : 0;
    const pPitch = input.pointer ? input.pointer.y * m.pointer.pitchMax * heroW : 0;
    this.ptrYaw = damp(this.ptrYaw, pYaw, tauPtr, dt);
    this.ptrPitch = damp(this.ptrPitch, pPitch, tauPtr, dt);

    const out: Pose = {
      ...pose,
      x: pose.x + lo.x * cruise,
      y: pose.y + idle.y * hover + lo.y * cruise,
      depth: pose.depth * (1 + (lo.depthMul - 1) * cruise),
      yaw: pose.yaw + this.ptrYaw + lo.yaw * cruise,
      pitch: pose.pitch + this.bankPitch + brake + this.ptrPitch,
      roll: pose.roll + idle.roll * hover,
    };
    const bankOut = this.bank + lo.bank * cruise;

    // Влёт: смещение от позы героя, которое затухает к нулю. Если посетитель
    // начал прокручивать во время влёта, дрон летит к позе прокрутки, а не в центр.
    let introFinished = false;
    const introTime = this.introT;
    if (this.introT >= 0) {
      const hero = this.keys[0] as Pose;
      const ip = introPose(this.introT, this.introFrom, hero, m.flyIn);
      out.x += ip.x - hero.x;
      out.y += ip.y - hero.y;
      out.depth += ip.depth - hero.depth;
      out.yaw += ip.yaw - hero.yaw;
      out.pitch += ip.pitch - hero.pitch;
      out.roll += ip.roll - hero.roll;
      out.scale *= ip.scale / Math.max(1e-6, hero.scale);
      this.introT += dt;
      if (this.introT > introLength(m.flyIn)) {
        this.introT = -1;
        introFinished = true;
      }
    }

    const settled =
      Math.abs(this.v - input.targetV) < 1e-4 &&
      Math.abs(this.lightV - input.targetV) < 1e-4 &&
      Math.abs(this.bankRoll) < 0.01 &&
      Math.abs(this.bankPitch) < 0.01 &&
      Math.abs(this.bank) < 0.01 &&
      !Number.isFinite(this.brakeT) &&
      Math.abs(this.ptrYaw - pYaw) < 0.01 &&
      Math.abs(this.ptrPitch - pPitch) < 0.01 &&
      this.introT < 0;

    const loiterOn = this.loiter !== null && this.loiter.period > 0 && cruise > 0;
    return {
      pose: out,
      bankRoll: this.bankRoll,
      bank: bankOut,
      hover,
      lightU: keyToSection(this.lightV),
      u,
      v: this.v,
      settled,
      idle: m.idle.bobY !== 0 || m.idle.bobRoll !== 0 || loiterOn,
      introFinished,
      introTime,
    };
  }

  /** Значение по секциям с текущей сглаженной координатой (свет, выноски). */
  sample(values: readonly number[], which: 'u' | 'light' = 'u'): number {
    return valueAt(keyToSection(which === 'u' ? this.v : this.lightV), values);
  }

  /** Текущая секция (ближайшая). */
  get section(): number {
    return nearestSection(keyToSection(this.v), this.sections);
  }
}
