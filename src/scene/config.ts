/**
 * Чтение content/drone.config.json и motion-tokens.json в типизированные
 * параметры сцены. Без three и DOM (проверяется в node).
 *
 * Принцип: конфиг — источник истины; код не падает на отсутствующем поле,
 * а берёт значение по умолчанию (как в assets/models/README.md и
 * docs/motion/storyboard.md). Отсутствие обязательного по смыслу блока
 * (позиции секций) — тоже не ошибка: секция получает позу по стороне текста.
 */
import {
  cubicBezier,
  mirrorPose,
  droneSideOk,
  type Ease,
  type LoiterParams,
  type Pose,
} from './math.ts';

export type Side = 'left' | 'right' | 'center';
/** Схема дрона: 'vtol' — самолётный квадроплан (по умолчанию), 'quad' — квадрокоптер. */
export type Airframe = 'vtol' | 'quad';
/** Режим полёта в секции: 'hover' — висит на подъёмных винтах, 'cruise' — маршевый полёт. */
export type FlightMode = 'hover' | 'cruise';
export type LocalText = { ru: string; en: string };
export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SectionLight {
  sun: number;
  hemi: number;
  /** Цветовая температура солнца, K (keyKelvin) или null — цвет из lighting.sun.color. */
  kelvin: number | null;
  /** Множитель экспозиции рендера дрона (влияет только на холст, не на фото). */
  exposure: number;
}

export interface SectionSpec {
  id: string;
  textSide: Side;
  pose: Pose;
  /** Сдвиг в NDC за зону удержания секции (holdDrift). */
  drift: { x: number; y: number };
  /** Поза для экранов уже mobile.appliesBelowPx (items[*].mobile) или null. */
  mobilePose: Pose | null;
  light: SectionLight;
  showCallouts: boolean;
  /** hover — висение (герой), cruise — маршевый полёт: меньше, дальше, виражи. */
  mode: FlightMode;
}

export interface CalloutSpec {
  id: string;
  label: LocalText;
  value: LocalText;
  source: string | null;
  anchorNode: string | null;
  anchorBox: Vec3;
  side: 'left' | 'right';
  /** Место подписи относительно дрона (slot) — для раскладки «Т» на странице. */
  slot: string | null;
  /** На каких экранах показывать: phone, tablet, desktop. */
  showOn: string[];
}

export interface PropellerSpec {
  mode: 'auto' | 'names' | 'none';
  nodeNames: string[];
  namePatterns: string[];
  axis: 'x' | 'y' | 'z';
  axisSign: 1 | -1;
  directions: number[];
  radPerSec: number;
  /** Узел-винт с именем по одному из шаблонов — маршевый (толкающий), остальные — подъёмные. */
  cruisePatterns: string[];
  cruise: { axis: 'x' | 'y' | 'z'; axisSign: 1 | -1; direction: number; radPerSec: number };
  /** Угол «парковки» остановленных подъёмных винтов, градусы (null — где остановились). */
  parkDeg: number | null;
  /** Период парковки, градусы (180 для двух лопастей). */
  parkPeriodDeg: number;
}

/** Поведение самолётного дрона (drone.config.json → flight). */
export interface FlightSpec {
  /** Отлёт из героя начинается после прокрутки на эту долю высоты окна. */
  departAfter: number;
  /** Постоянная раскрутки/остановки винтов, с. */
  spoolTau: number;
  /** Обороты в долях visualSpinRadPerSec: подъёмные (lift) и маршевый (cruise) — при висении и в марше. */
  spin: { hoverLift: number; hoverCruise: number; cruiseLift: number; cruiseCruise: number };
  /** Плавные виражи в маршевых секциях. */
  loiter: LoiterParams;
  /** Крен от скорости рыскания: градусов крена на 1 °/с, предел. */
  bankGain: number;
  bankMax: number;
}

/** Подписи характеристик (drone.config.json → callouts.mode / proximity). */
export interface CalloutsModeSpec {
  /** 'proximity' — полупрозрачные подписи рядом с дроном по близости; 'leaders' — прежние выноски-линии. */
  mode: 'proximity' | 'leaders';
  /** Порог близости (0…1), с которого подписи видны полностью. */
  threshold: number;
  /** Ширина плавного проявления ниже порога. */
  fade: number;
  /** Видимый размер (доля героя), при котором близость = 0. */
  farRatio: number;
}

export interface MotionSpec {
  flyIn: {
    duration: number;
    attitudeDelay: number;
    attitudeDuration: number;
    brakePitch: number;
    /** NDC, + вверх. */
    arcLift: number;
    position: Ease;
    attitude: Ease;
  };
  idle: { bobY: number; bobRoll: number; period: number; ease: Ease };
  pointer: { yawMax: number; pitchMax: number; lerp: number };
  transfer: {
    hold: [number, number];
    scrub: number;
    /** NDC, + вверх. */
    arcLift: number;
    rollGain: number;
    rollMax: number;
    pitchGain: number;
    pitchMax: number;
    smoothing: number;
    brakePitch: number;
    brakeDuration: number;
    ease: Ease;
  };
  light: { scrub: number };
  callouts: { retract: number; leadBeforeIntroEnd: number };
  lateLoad: { duration: number; fromScale: number; ease: Ease };
  reducedFade: number;
}

export interface SceneConfig {
  modelSrc: string;
  normalizeRadius: number;
  rotationOffsetDeg: Vec3;
  pivotOffset: Vec3;
  propellers: PropellerSpec;
  materials: { envMapIntensity: number; castShadow: boolean; receiveShadow: boolean };
  lighting: {
    sunDir: Vec3;
    sunColor: string;
    sunIntensity: number;
    hemiSky: string;
    hemiGround: string;
    hemiIntensity: number;
    envIntensity: number;
    shadow: {
      enabled: boolean;
      mapSize: number;
      radius: number;
      bias: number;
      normalBias: number;
    };
    toneMapping: 'ACESFilmic' | 'AgX' | 'Neutral' | 'None';
    exposure: number;
  };
  /**
   * fovDeg — угол камеры по вертикали; heroHeightFraction — какую долю высоты окна
   * занимает описанная сфера дрона в герое (по умолчанию 0,38 — docs/ux/structure.md §7).
   */
  camera: {
    fovDeg: number;
    heroHeightFraction: number;
    /** Нижняя граница после вписывания в кадр (доля высоты, как heroHeightFraction). */
    heroMinFraction: number;
    /** Поле от краёв окна для дрона в герое, доля меньшей стороны окна. */
    safeMargin: number;
    /** Отступ от зон «не заходить» (имя), CSS px. */
    avoidPadding: number;
    /** Зоны «не заходить» в герое из конфига: NDC-прямоугольники (x0,y0 — левый низ). */
    avoid: { x0: number; y0: number; x1: number; y1: number }[];
    /** Маршевые секции не крупнее этой доли видимого размера героя. */
    cruiseMaxRelative: number;
    /**
     * Зона дрона в герое (NDC, как avoid) или null. Силуэт вписывается в неё;
     * если центр позы героя вне зоны — герой переносится в центр зоны.
     * Элемент страницы с data-scene-zone главнее.
     */
    zone: { x0: number; y0: number; x1: number; y1: number } | null;
    /**
     * Есть зона дрона → силуэт (реальный bbox модели) ЗАПОЛНЯЕТ её целиком
     * и центрируется в ней (герой крупно и целиком в кадре на любом экране).
     * false — прежнее поведение (только уменьшение до зоны).
     */
    heroFill: boolean;
    /** Верхняя граница доли героя при заполнении зоны (как heroHeightFraction). */
    heroMaxFraction: number;
    /** Запас на покачивание, мышь и крен в герое, доля меньшей стороны окна. */
    motionPad: number;
  };
  airframe: Airframe;
  flight: FlightSpec;
  calloutsMode: CalloutsModeSpec;
  sections: SectionSpec[];
  mobile: { appliesBelowPx: number };
  /**
   * Без движения (reduced-motion, «Пауза»): 'swap' — дрон в каждой секции,
   * перестановка сменой прозрачности ≤ 200 мс; 'hero' — поза героя, дрон уходит
   * вверх вместе с первым экраном и в других секциях не показывается.
   * Берётся из motion-tokens.json → reducedMotion.droneMode, по умолчанию 'swap'.
   */
  reducedMode: 'swap' | 'hero';
  intro: Pose;
  callouts: CalloutSpec[];
  temporary: boolean;
  temporaryLabel: LocalText;
  stub: Record<string, unknown>;
  motion: MotionSpec;
}

/* ------------------------------------------------------------------ */
/* Безопасное чтение произвольного JSON                                 */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const obj = (v: unknown): Obj => (isObj(v) ? v : {});
export const num = (v: unknown, d: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : d;
const str = (v: unknown, d: string): string => (typeof v === 'string' && v.length > 0 ? v : d);
const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
const strArr = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
const vec3 = (v: unknown, d: Vec3): Vec3 => {
  const o = obj(v);
  return { x: num(o.x, d.x), y: num(o.y, d.y), z: num(o.z, d.z) };
};
const local = (v: unknown, d: string): LocalText => {
  if (typeof v === 'string') return { ru: v, en: v };
  const o = obj(v);
  return { ru: str(o.ru, d), en: str(o.en, str(o.ru, d)) };
};

export function parseSide(v: unknown): Side {
  if (typeof v !== 'string') return 'center';
  if (v.startsWith('left')) return 'left';
  if (v.startsWith('right')) return 'right';
  return 'center';
}

/** Кривая из motion-tokens: { cubicBezier: [x1,y1,x2,y2] } или массив. */
export function easeFrom(v: unknown, fallback: [number, number, number, number]): Ease {
  const arr = Array.isArray(v) ? v : Array.isArray(obj(v).cubicBezier) ? obj(v).cubicBezier : null;
  const a = Array.isArray(arr) && arr.length === 4 && arr.every((n) => typeof n === 'number');
  const [x1, y1, x2, y2] = (a ? arr : fallback) as [number, number, number, number];
  return cubicBezier(x1, y1, x2, y2);
}

/* ------------------------------------------------------------------ */
/* Значения по умолчанию                                               */

/**
 * Поза по стороне текста, если секции нет в конфиге (дрон напротив текста).
 * В марше (cruise) нос — вдаль и в сторону от текста, без наклона носа;
 * глубину потом ограничивает capCruiseDepth («меньше и дальше»).
 */
export function defaultPose(side: Side, mode: FlightMode = 'hover'): Pose {
  if (mode === 'cruise') {
    if (side === 'left') return { x: 0.5, y: 0.2, depth: 9, yaw: 135, pitch: 4, roll: 0, scale: 1 };
    if (side === 'right')
      return { x: -0.5, y: 0.2, depth: 9, yaw: -135, pitch: 4, roll: 0, scale: 1 };
    return { x: 0.3, y: 0.25, depth: 9, yaw: 150, pitch: 4, roll: 0, scale: 1 };
  }
  if (side === 'left')
    return { x: 0.5, y: 0.15, depth: 5, yaw: -55, pitch: 4, roll: 0, scale: 0.9 };
  if (side === 'right')
    return { x: -0.5, y: 0.15, depth: 5, yaw: 55, pitch: 4, roll: 0, scale: 0.9 };
  return { x: 0, y: 0.18, depth: 4.2, yaw: -25, pitch: 8, roll: 0, scale: 1 };
}

/** Прежняя доля высоты для дрона в герое (UX §7, КТ2); новая по умолчанию — втрое больше (замечание владельца). */
export const HERO_FRACTION_KT2 = 0.38;

/**
 * Схема дрона. Ищется по порядку: fallback.procedural.type, model.airframe,
 * model.type, airframe (строка или { type }), type. Слова vtol / plane /
 * fixed-wing / самолёт → 'vtol'; quad / copter / коптер → 'quad'. Нет поля — 'vtol'
 * (решение владельца КТ2: дрон самолётного типа).
 */
export function readAirframe(raw: unknown): Airframe {
  const c = obj(raw);
  const model = obj(c.model);
  const af = c.airframe;
  const candidates = [
    obj(obj(c.fallback).procedural).type,
    model.airframe,
    model.type,
    typeof af === 'string' ? af : obj(af).type,
    c.type,
  ];
  for (const v of candidates) {
    if (typeof v !== 'string') continue;
    const t = v.toLowerCase();
    if (/quad|copter|коптер|мульти/.test(t)) return 'quad';
    if (/vtol|plane|fixed|wing|самол|квадроплан/.test(t)) return 'vtol';
  }
  return 'vtol';
}

function readCamera(cam: Obj): SceneConfig['camera'] {
  const hero = num(cam.heroHeightFraction, 3 * HERO_FRACTION_KT2);
  const avoid = Array.isArray(cam.avoid) ? cam.avoid.filter(isObj) : [];
  const rect = (a: Obj) => ({
    x0: Math.min(num(a.x0, 0), num(a.x1, 0)),
    x1: Math.max(num(a.x0, 0), num(a.x1, 0)),
    y0: Math.min(num(a.y0, 0), num(a.y1, 0)),
    y1: Math.max(num(a.y0, 0), num(a.y1, 0)),
  });
  const zone = isObj(cam.zone) ? rect(cam.zone) : null;
  return {
    fovDeg: num(cam.fovDeg, 35),
    heroHeightFraction: hero,
    heroMinFraction: Math.min(hero, num(cam.heroMinFraction, HERO_FRACTION_KT2)),
    safeMargin: num(cam.safeMargin, 0.04),
    avoidPadding: num(cam.avoidPadding, 16),
    avoid: avoid.map(rect),
    cruiseMaxRelative: num(cam.cruiseMaxRelative, 0.3),
    zone: zone && zone.x1 > zone.x0 && zone.y1 > zone.y0 ? zone : null,
    heroFill: cam.heroFill !== false,
    heroMaxFraction: Math.max(hero, num(cam.heroMaxFraction, 2.4)),
    motionPad: Math.max(0, Math.min(0.2, num(cam.motionPad, 0.025))),
  };
}

function readFlight(f: Obj): FlightSpec {
  const spin = obj(f.spin);
  const hover = obj(f.hover);
  const cruise = obj(f.cruise);
  const loiter = obj(f.loiter ?? cruise.loiter);
  return {
    departAfter: num(f.departAfter, 0.03),
    spoolTau: num(f.spoolTau, 0.45),
    spin: {
      hoverLift: num(spin.hoverLift ?? hover.liftSpin, 1),
      hoverCruise: num(spin.hoverCruise ?? hover.cruiseSpin, 0.12),
      cruiseLift: num(spin.cruiseLift ?? cruise.liftSpin, 0),
      cruiseCruise: num(spin.cruiseCruise ?? cruise.cruiseSpin, 1),
    },
    loiter: {
      period: num(loiter.period, 9),
      x: num(loiter.x, 0.03),
      depth: num(loiter.depth, 0.04),
      yaw: num(loiter.yawDeg, 9),
      bank: num(loiter.bankDeg, 12),
      bobY: num(loiter.bobY, 0.006),
    },
    bankGain: num(f.bankGain, 0.25),
    bankMax: num(f.bankMax, 22),
  };
}

function readCalloutsMode(c: Obj): CalloutsModeSpec {
  const p = obj(c.proximity);
  const mode = c.mode === 'leaders' ? 'leaders' : 'proximity';
  return {
    mode,
    threshold: num(p.threshold ?? c.threshold, 0.7),
    fade: num(p.fade ?? c.fade, 0.15),
    farRatio: num(p.farRatio ?? c.farRatio, 0.3),
  };
}

const EASE = {
  lift: [0.2, 0.86, 0.26, 1],
  glide: [0.52, 0.02, 0.18, 1],
  arrive: [0.12, 0.72, 0.18, 1],
  settle: [0.3, 1.32, 0.44, 1],
  drift: [0.42, 0.04, 0.58, 0.96],
} as const satisfies Record<string, [number, number, number, number]>;

/** Доли высоты экрана (y вниз, токены) → NDC (y вверх): ×(−2). */
const screenFracToNdcUp = (v: number) => -2 * v;

export function readMotion(tokensRaw: unknown): MotionSpec {
  const t = obj(tokensRaw);
  const easing = obj(t.easing);
  const drone = obj(t.drone);
  const flyIn = obj(drone.flyIn);
  const brake = obj(flyIn.brake);
  const idle = obj(drone.idle);
  const pointer = obj(drone.pointerFollow);
  const transfer = obj(drone.transfer);
  const bank = obj(transfer.bankFromVelocity);
  const hold = Array.isArray(transfer.holdZone) ? transfer.holdZone : [];
  const scene = obj(t.scene);
  const callouts = obj(t.callouts);
  const retract = obj(callouts.retract);
  const lateLoad = obj(drone.lateLoad);
  const delay = obj(t.delay);
  const duration = obj(t.duration);
  const retractRange = Array.isArray(retract.scrollRange) ? retract.scrollRange : [];

  const h0 = num(hold[0], 0.15);
  const h1 = num(hold[1], 0.85);
  return {
    flyIn: {
      duration: num(flyIn.duration, 2.4),
      attitudeDelay: num(flyIn.attitudeDelay, 1.5),
      attitudeDuration: num(flyIn.attitudeDuration, 0.9),
      brakePitch: num(brake.pitch, -3),
      arcLift: screenFracToNdcUp(num(flyIn.arcLift, -0.06)),
      position: easeFrom(easing.arrive, [...EASE.arrive]),
      attitude: easeFrom(easing.settle, [...EASE.settle]),
    },
    idle: {
      bobY: 2 * num(idle.bobY, 0.004),
      bobRoll: num(idle.bobRoll, 0.6),
      period: num(idle.duration, 3.6),
      ease: easeFrom(easing.drift, [...EASE.drift]),
    },
    pointer: {
      yawMax: num(pointer.yawMax, 6),
      pitchMax: num(pointer.pitchMax, 3),
      lerp: num(pointer.lerp, 0.06),
    },
    transfer: {
      hold: h0 < h1 ? [h0, h1] : [0.15, 0.85],
      scrub: num(transfer.scrub, 0.8),
      arcLift: screenFracToNdcUp(num(transfer.arcLift, -0.035)),
      rollGain: num(bank.rollGain, 18),
      rollMax: num(bank.rollMax, 14),
      pitchGain: num(bank.pitchGain, 12),
      pitchMax: num(bank.pitchMax, 10),
      smoothing: num(bank.smoothing, 0.12),
      brakePitch: num(transfer.brakePitchBack, 3),
      brakeDuration: num(transfer.brakeDuration, 0.9),
      ease: easeFrom(easing.glide, [...EASE.glide]),
    },
    light: { scrub: num(obj(scene.light).scrub, 1.2) },
    callouts: {
      retract: num(retractRange[1], 0.08),
      leadBeforeIntroEnd: -num(delay.flyInToCallouts, -0.25),
    },
    lateLoad: {
      duration: num(lateLoad.duration, 0.8),
      fromScale: num(lateLoad.fromScale, 0.92),
      ease: easeFrom(easing.lift, [...EASE.lift]),
    },
    reducedFade: num(duration.reducedFade, 0.2),
  };
}

function axisOf(raw: string): { axis: 'x' | 'y' | 'z'; axisSign: 1 | -1 } {
  const letter = raw.replace(/[+-]/g, '').toLowerCase();
  return {
    axis: letter === 'x' || letter === 'y' ? letter : 'z',
    axisSign: raw.trim().startsWith('-') ? -1 : 1,
  };
}

function readCruiseProp(c: Obj): PropellerSpec['cruise'] {
  return {
    ...axisOf(str(c.spinAxis, '+Z')),
    direction: num(c.spinDirection, 1),
    radPerSec: num(c.visualSpinRadPerSec, 60),
  };
}

/** flightMode секции; без поля — первая секция висит, остальные в марше. Квадрокоптер всегда висит. */
export function readMode(v: unknown, index: number, airframe: Airframe): FlightMode {
  if (airframe === 'quad') return 'hover';
  if (v === 'hover' || v === 'cruise') return v;
  return index === 0 ? 'hover' : 'cruise';
}

function readPose(item: Obj, fallback: Pose): Pose {
  const screen = obj(item.screen);
  const rot = obj(item.rotationDeg);
  return {
    x: num(screen.x, fallback.x),
    y: num(screen.y, fallback.y),
    depth: num(item.depth, fallback.depth),
    yaw: num(rot.yaw, fallback.yaw),
    pitch: num(rot.pitch, fallback.pitch),
    roll: num(rot.roll, fallback.roll),
    scale: num(item.scaleMul, fallback.scale),
  };
}

export function readSceneConfig(raw: unknown, tokensRaw: unknown): SceneConfig {
  const c = obj(raw);
  const model = obj(c.model);
  const normalize = obj(model.normalize);
  const pivot = obj(model.pivot);
  const props = obj(model.propellers);
  const mats = obj(model.materials);
  const lighting = obj(c.lighting);
  const sun = obj(lighting.sun);
  const hemi = obj(lighting.hemisphere);
  const env = obj(lighting.environment);
  const shadow = obj(lighting.shadow);
  const perSection = obj(lighting.perSection);
  const sections = obj(c.sections);
  const items = obj(sections.items);
  const order = strArr(sections.order);
  const intro = obj(sections.intro);
  const introFrom = obj(intro.from);
  const introRot = obj(intro.rotationFromDeg);

  const spinAxisRaw = str(props.spinAxis, '+Y');
  const axisLetter = spinAxisRaw.replace(/[+-]/g, '').toLowerCase();
  const modeRaw = str(props.mode, 'auto');

  const airframe = readAirframe(raw);
  const sectionIds =
    order.length > 0 ? order : Object.keys(items).filter((k) => !k.startsWith('$'));
  const specs: SectionSpec[] = sectionIds.map((id, index) => {
    const it = obj(items[id]);
    const side = parseSide(it.textSide);
    const l = obj(perSection[id]);
    const mode = readMode(it.flightMode ?? it.mode, index, airframe);
    const pose = readPose(it, defaultPose(side, mode));
    const drift = obj(it.holdDrift);
    const mob = it.mobile;
    return {
      id,
      textSide: side,
      pose,
      drift: { x: num(drift.x, 0), y: num(drift.y, 0) },
      mobilePose: isObj(mob) ? readPose(mob, pose) : null,
      light: {
        sun: num(l.sunIntensityMul, 1),
        hemi: num(l.hemisphereIntensityMul, 1),
        exposure: num(l.exposureMul, 1),
        kelvin:
          typeof l.keyKelvin === 'number' && Number.isFinite(l.keyKelvin) ? l.keyKelvin : null,
      },
      showCallouts: bool(it.showCallouts, false),
      mode,
    };
  });

  const hero = specs[0]?.pose ?? defaultPose('center');
  const toneRaw = str(lighting.toneMapping, 'ACESFilmic');
  const tone: SceneConfig['lighting']['toneMapping'] =
    toneRaw === 'AgX' || toneRaw === 'Neutral' || toneRaw === 'None' ? toneRaw : 'ACESFilmic';

  const calloutItems = Array.isArray(obj(c.callouts).items)
    ? (obj(c.callouts).items as unknown[])
    : [];

  return {
    modelSrc: str(model.src, 'assets/models/drone.glb'),
    normalizeRadius: num(normalize.radius, 1),
    rotationOffsetDeg: vec3(model.rotationOffsetDeg, { x: 0, y: 0, z: 0 }),
    pivotOffset: vec3(pivot.offset, { x: 0, y: 0, z: 0 }),
    propellers: {
      mode: modeRaw === 'names' ? 'names' : modeRaw === 'none' ? 'none' : 'auto',
      nodeNames: strArr(props.nodeNames),
      namePatterns: strArr(props.namePatterns).length
        ? strArr(props.namePatterns)
        : ['prop', 'propeller', 'blade', 'rotor'],
      axis: axisLetter === 'x' || axisLetter === 'z' ? axisLetter : 'y',
      axisSign: spinAxisRaw.trim().startsWith('-') ? -1 : 1,
      directions: Array.isArray(props.spinDirection)
        ? props.spinDirection.map((v) => num(v, 1))
        : [1, -1, 1, -1],
      radPerSec: num(props.visualSpinRadPerSec, 45),
      cruisePatterns: strArr(props.cruisePatterns).length
        ? strArr(props.cruisePatterns)
        : ['cruise', 'pusher', 'push', 'thrust', 'tail_prop'],
      cruise: readCruiseProp(obj(props.cruise)),
      parkDeg:
        typeof props.parkDeg === 'number' && Number.isFinite(props.parkDeg) ? props.parkDeg : null,
      parkPeriodDeg: num(props.parkPeriodDeg, 180),
    },
    materials: {
      envMapIntensity: num(mats.envMapIntensity, 0.6),
      castShadow: bool(mats.castShadow, true),
      receiveShadow: bool(mats.receiveShadow, true),
    },
    lighting: {
      sunDir: vec3(sun.directionToSun, { x: -0.77, y: 0.47, z: 0.44 }),
      sunColor: str(sun.color, '#FFF4E6'),
      sunIntensity: num(sun.intensity, 3),
      hemiSky: str(hemi.skyColor, '#8CAEF0'),
      hemiGround: str(hemi.groundColor, '#54701C'),
      hemiIntensity: num(hemi.intensity, 1.1),
      envIntensity: num(env.intensity, 0.35),
      shadow: {
        enabled: bool(shadow.enabled, true),
        mapSize: num(shadow.mapSize, 1024),
        radius: num(shadow.radius, 2.5),
        bias: num(shadow.bias, -0.0004),
        normalBias: num(shadow.normalBias, 0.02),
      },
      toneMapping: tone,
      exposure: num(lighting.exposure, 1),
    },
    camera: readCamera(obj(c.camera)),
    airframe,
    flight: readFlight(obj(c.flight)),
    calloutsMode: readCalloutsMode(obj(c.callouts)),
    sections: specs,
    mobile: { appliesBelowPx: num(obj(sections.mobile).appliesBelowPx, 768) },
    reducedMode: obj(obj(tokensRaw).reducedMotion).droneMode === 'hero' ? 'hero' : 'swap',
    intro: {
      x: num(introFrom.x, 1.5),
      y: num(introFrom.y, 0.65),
      depth: num(introFrom.depth, 9),
      yaw: num(introRot.yaw, -80),
      pitch: num(introRot.pitch, 18),
      roll: num(introRot.roll, 14),
      scale: hero.scale,
    },
    callouts: calloutItems.filter(isObj).map((it, i) => {
      const anchor = obj(it.anchor);
      return {
        id: str(it.id, `callout-${i}`),
        label: local(it.label, ''),
        value: local(it.value, ''),
        source: typeof it.source === 'string' ? it.source : null,
        anchorNode: typeof anchor.node === 'string' && anchor.node ? anchor.node : null,
        anchorBox: vec3(anchor.bbox, { x: 0, y: 0, z: 0 }),
        side: it.side === 'left' ? 'left' : 'right',
        slot: typeof it.slot === 'string' ? it.slot : null,
        showOn: strArr(it.showOn),
      };
    }),
    temporary: bool(c.temporary, true),
    temporaryLabel: local(c.temporaryLabel, 'модель временная'),
    stub: obj(obj(c.fallback).procedural),
    motion: readMotion(tokensRaw),
  };
}

/* ------------------------------------------------------------------ */
/* Сопоставление секций страницы и конфига                              */

/** Прежние/альтернативные id секций страницы → id в конфиге. */
export const SECTION_ALIASES: Record<string, string[]> = {
  about: ['ru70', 'components'],
  ru70: ['about'],
  components: ['ru70', 'about'],
  work: ['experience'],
  experience: ['work'],
  education: ['ru70'],
};

export interface PageSection {
  id: string;
  textSide: Side;
}

export interface ResolvedSection extends SectionSpec {
  /** Откуда взята поза: из конфига, по псевдониму, по стороне текста; mirrored — отзеркалена. */
  origin: 'config' | 'alias' | 'side';
  mirrored: boolean;
}

/**
 * Позы для секций страницы в её порядке.
 * 1) секция есть в конфиге — берём её; 2) есть по псевдониму — тоже;
 * 3) нет — поза по стороне текста (defaultPose), свет — как у предыдущей секции.
 * Сторону текста задаёт СТРАНИЦА (data-text-side): там текст на самом деле.
 * Если поза из конфига ставит дрон на сторону текста — зеркалим (x, yaw, roll)
 * и отмечаем mirrored, чтобы сцена предупредила в консоли разработчика.
 */
export function resolveSections(
  page: readonly PageSection[],
  cfg: readonly SectionSpec[],
  airframe: Airframe = 'vtol',
): ResolvedSection[] {
  const byId = new Map(cfg.map((s) => [s.id, s]));
  const out: ResolvedSection[] = [];
  for (const ps of page) {
    let spec = byId.get(ps.id);
    let origin: ResolvedSection['origin'] = 'config';
    if (!spec) {
      const alias = (SECTION_ALIASES[ps.id] ?? []).find((a) => byId.has(a));
      spec = alias ? byId.get(alias) : undefined;
      origin = 'alias';
    }
    if (!spec) {
      const prev = out[out.length - 1];
      const mode = readMode(undefined, out.length, airframe);
      out.push({
        id: ps.id,
        textSide: ps.textSide,
        mode,
        pose: defaultPose(ps.textSide, mode),
        drift: { x: 0, y: 0 },
        mobilePose: null,
        light: prev ? { ...prev.light } : { sun: 1, hemi: 1, exposure: 1, kelvin: null },
        showCallouts: false,
        origin: 'side',
        mirrored: false,
      });
      continue;
    }
    const mirrored = !droneSideOk(ps.textSide, spec.pose.x);
    const flip = (p: Pose): Pose => (mirrored ? mirrorPose(p) : { ...p });
    out.push({
      ...spec,
      id: ps.id,
      textSide: ps.textSide,
      pose: flip(spec.pose),
      drift: { x: mirrored ? -spec.drift.x : spec.drift.x, y: spec.drift.y },
      mobilePose: spec.mobilePose ? flip(spec.mobilePose) : null,
      light: { ...spec.light },
      origin,
      mirrored,
    });
  }
  return out;
}
