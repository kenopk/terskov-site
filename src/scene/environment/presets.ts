/**
 * Пресеты фона «из будущего» и чтение `drone.config.json → environment`.
 * Без three и DOM: проверяется в node, страница может импортировать для
 * CSS-фолбэка (fallback.ts).
 *
 * Атмосфера — плоский набор чисел и цветов. Каждая секция страницы задаёт
 * свою атмосферу (частично, поверх базы пресета); между секциями — линейная
 * интерполяция по координате секций u (0 — первая секция, 1 — вторая…).
 */

export type PresetId = 'stratosphere' | 'relief' | 'blueprint' | 'flow' | 'echelon';
export const PRESET_IDS: readonly PresetId[] = [
  'stratosphere',
  'relief',
  'blueprint',
  'flow',
  'echelon',
];
export const DEFAULT_PRESET: PresetId = 'stratosphere';

/** Линейный RGB 0…1 (цвета в конфиге — sRGB hex, переводятся при чтении). */
export type RGB = [number, number, number];

/**
 * Атмосфера одной секции. Все поля есть у всех пресетов; поле, которое
 * пресет не рисует, ни на что не влияет (например, gridOpacity у stratosphere).
 */
export interface Atmosphere {
  /** Высота солнца над горизонтом, °; ниже 0 — сумерки, ниже −12 — ночь. */
  sunElevation: number;
  /** Азимут солнца от направления взгляда камеры фона, ° (+ вправо). */
  sunAzimuth: number;
  /** Яркость солнца (условные единицы модели рассеяния). */
  sunIntensity: number;
  /** Высота наблюдателя, км: 0 — у земли, 20 — стратосфера (тёмный зенит, яркая кромка). */
  altitudeKm: number;
  /** Множитель рэлеевского рассеяния (синева неба). */
  rayleigh: number;
  /** Множитель рассеяния Ми (белёсость у солнца и горизонта). */
  mie: number;
  /** Высотная дымка: добавочный слой Ми, не зависящий от высоты (км). */
  haze: number;
  /** Экспозиция перед тональной кривой. */
  exposure: number;
  /** Градиентное небо: зенит / горизонт / земля (sRGB в конфиге). */
  zenith: RGB;
  horizon: RGB;
  ground: RGB;
  /** 0 — физическое небо, 1 — только градиент; между — смесь. */
  gradientMix: number;
  /** Цвет земли под атмосферой (альбедо поверхности для физического неба). */
  albedo: RGB;
  /** Облачная палуба: покрытие 0…1, яркость, высота над землёй (км). */
  cloudCover: number;
  cloudBrightness: number;
  cloudAltitudeKm: number;
  /** Звёзды 0…1 (видны только там, где небо тёмное). */
  stars: number;
  /** Свечение кромки горизонта 0…1. */
  limbGlow: number;
  limbColor: RGB;
  /** Сетка: непрозрачность линий 0…1, цвет, шаг (м), высота камеры над плоскостью (м). */
  gridOpacity: number;
  gridColor: RGB;
  gridSize: number;
  /** Изолинии рельефа: непрозрачность, цвет, шаг по высоте (м). */
  lineOpacity: number;
  lineColor: RGB;
  lineSpacing: number;
  /** Акцент: бегущий импульс по сетке / изолиниям, интенсивность 0…1. */
  accent: RGB;
  pulse: number;
  /** Мягкие лучи от солнца 0…1. */
  rays: number;
  raysColor: RGB;
  /** Туман над рельефом: плотность (1/м) и подъём к горизонту. */
  fogDensity: number;
  /** Ночной фон неба (линейная добавка) — чтобы ночь не была чёрной. */
  night: RGB;
  /** Частицы (пыль, «светлячки») 0…1. */
  particles: number;
  /** Наклон камеры фона, ° (− вниз). */
  pitch: number;
  /** Поворот камеры фона, ° (панорама по секциям). */
  yaw: number;
  /** Скорость полёта над рельефом / сеткой, м/с (анимация). */
  travelSpeed: number;
  /** Свет дрона: луна (холодный ключ ночью) и контровая подсветка. */
  moon: number;
  rim: number;
  rimColor: RGB;
  /** Тонировка кадра (умножение в пространстве дисплея), #FFFFFF — без неё. */
  tint: RGB;
  /**
   * Высота горизонта на экране, доля высоты (0 — верх). Задана (> 0) —
   * наклон камеры pitch подбирается так, чтобы горизонт стоял на ней (контракт
   * motion C4: линия прелоадера становится горизонтом). 0 — по pitch.
   */
  horizonY: number;
  /** Линии тока вокруг дрона (пресет flow) 0…1. */
  flow: number;
  /** Рассвет (пресет flow): тёплое свечение у горизонта 0…1. */
  dawn: number;
  /** «Высота» пресета echelon 0…1: камера 1 → 3,2, наклон 3,2° → 11°, палитра (направление А). */
  alt: number;
}

export type AtmosphereKey = keyof Atmosphere;
const COLOR_KEYS = new Set<AtmosphereKey>([
  'zenith',
  'horizon',
  'ground',
  'albedo',
  'limbColor',
  'gridColor',
  'lineColor',
  'accent',
  'raysColor',
  'night',
  'rimColor',
  'tint',
]);
export const isColorKey = (k: string): boolean => COLOR_KEYS.has(k as AtmosphereKey);

/** Что пресет рисует (#define в шейдере: выключенное не стоит ничего). */
export interface Features {
  physicalSky: boolean;
  clouds: boolean;
  stars: boolean;
  limb: boolean;
  grid: boolean;
  rays: boolean;
  terrain: boolean;
  particles: boolean;
  /** Экранный шейдер «обтекание» (направление Б): небо, край Земли, линии тока вокруг дрона. */
  flow?: boolean;
  /** Экранный шейдер «Эшелон» (направление А): небо над облачным морем, лидар. */
  echelon?: boolean;
}

export interface PresetDef {
  id: PresetId;
  label: { ru: string; en: string };
  features: Features;
  /** Доля разрешения фонового прохода от CSS-пикселей × DPR (≤ 1, апскейл браузером). */
  resolution: number;
  /** Частота кадров фоновой анимации в покое, к/с (при прокрутке и движении мыши — каждый кадр). */
  fps: number;
  /** Вертикальный угол камеры фона, °. */
  fovDeg: number;
  /** Радиус планеты, км (меньше — заметнее кривизна горизонта). */
  planetKm: number;
  /** Высота камеры над плоскостью сетки / дном долины рельефа, м. */
  cameraHeight: number;
  /** Параллакс от мыши: ± градусы по горизонтали / вертикали. */
  pointerDeg: { x: number; y: number };
  /** Параллакс от прокрутки: метры полёта вперёд на одну высоту окна. */
  scrollTravel: number;
  base: Atmosphere;
  /** Секции: частичные атмосферы по id секции страницы. */
  sections: Record<string, Partial<Atmosphere>>;
  /** Поправки секций для высоких окон (высота > ширины), поверх sections. */
  portrait?: Record<string, Partial<Atmosphere>>;
  /**
   * v13 (ТЗ v3, тема по местному времени): поля времени суток для светлой и тёмной
   * темы страницы. При заданной теме ложатся поверх секций — время суток одно на всю
   * страницу (html[data-theme]), а высота, горизонт и разворот остаются по секциям.
   */
  themes?: Partial<Record<SkyTheme, Partial<Atmosphere>>>;
}

/** Тема страницы (html[data-theme]): светлая 07:00–18:59, тёмная иначе. */
export type SkyTheme = 'light' | 'dark';

/* ---------- цвет ---------- */

export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
export function linearToSrgb(c: number): number {
  const v = Math.max(0, Math.min(1, c));
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}
/** '#RRGGBB' / '#RGB' → линейный RGB; неверная строка → null. */
export function hexToLinear(hex: string): RGB | null {
  const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex.trim());
  if (!m || !m[1]) return null;
  let h = m[1];
  if (h.length === 3) h = h.replace(/./g, (ch) => ch + ch);
  const n = parseInt(h, 16);
  return [
    srgbToLinear(((n >> 16) & 255) / 255),
    srgbToLinear(((n >> 8) & 255) / 255),
    srgbToLinear((n & 255) / 255),
  ];
}
export function linearToHex(c: RGB): string {
  const b = (v: number) =>
    Math.round(linearToSrgb(v) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${b(c[0])}${b(c[1])}${b(c[2])}`.toUpperCase();
}
const hx = (s: string): RGB => hexToLinear(s) as RGB;

/* ---------- пресеты ---------- */

const NEUTRAL: Atmosphere = {
  sunElevation: 20,
  sunAzimuth: -30,
  sunIntensity: 22,
  altitudeKm: 0,
  rayleigh: 1,
  mie: 1,
  haze: 0,
  exposure: 1,
  zenith: hx('#3B6FB6'),
  horizon: hx('#DCE6F0'),
  ground: hx('#C9D2DA'),
  gradientMix: 0,
  albedo: hx('#7A8590'),
  cloudCover: 0,
  cloudBrightness: 1,
  cloudAltitudeKm: 2,
  stars: 0,
  limbGlow: 0,
  limbColor: hx('#FFFFFF'),
  gridOpacity: 0,
  gridColor: hx('#15203A'),
  gridSize: 4,
  lineOpacity: 0,
  lineColor: hx('#9FE3FF'),
  lineSpacing: 0.6,
  accent: hx('#CC1F5A'),
  pulse: 0,
  rays: 0,
  raysColor: hx('#FFFFFF'),
  fogDensity: 0.03,
  night: [0.0006, 0.0011, 0.0024],
  particles: 0,
  pitch: 0,
  yaw: 0,
  travelSpeed: 0,
  moon: 0,
  rim: 0,
  rimColor: hx('#9FE3FF'),
  tint: [1, 1, 1],
  horizonY: 0,
  flow: 0,
  dawn: 0,
  alt: 0,
};

/**
 * (а) Стратосфера: наблюдатель на ~20 км. Тёмно-синий зенит, яркая
 * кромка атмосферы, кривизна горизонта, облачная палуба внизу. По секциям —
 * день → ночь → рассвет (гибрид, см. sections).
 */
const STRATOSPHERE: PresetDef = {
  id: 'stratosphere',
  label: { ru: 'Стратосфера', en: 'Stratosphere' },
  features: {
    physicalSky: true,
    clouds: true,
    stars: true,
    limb: true,
    grid: false,
    rays: true,
    terrain: false,
    particles: false,
  },
  resolution: 0.6,
  fps: 30,
  fovDeg: 50,
  planetKm: 420,
  cameraHeight: 2,
  pointerDeg: { x: 1.6, y: 0.9 },
  scrollTravel: 0,
  base: {
    ...NEUTRAL,
    sunElevation: 16,
    sunAzimuth: -38,
    sunIntensity: 24,
    altitudeKm: 24,
    rayleigh: 1,
    mie: 1,
    haze: 0.04,
    exposure: 1.0,
    albedo: hx('#3A4A60'),
    zenith: hx('#0A1426'),
    horizon: hx('#1B2C4A'),
    ground: hx('#070F1E'),
    gradientMix: 0,
    cloudCover: 0.42,
    cloudBrightness: 1,
    cloudAltitudeKm: 3,
    stars: 0.35,
    limbGlow: 0.45,
    limbColor: hx('#CFE6FF'),
    rays: 0.12,
    raysColor: hx('#FFF3E2'),
    pitch: -9,
    yaw: 0,
    travelSpeed: 0.004,
    rim: 0.6,
    rimColor: hx('#9FD8FF'),
    horizonY: 0.8,
  },
  /*
   * Гибрид (решение руководителя после живого разбора): «подъём в стратосферу»
   * — день в герое → закат на ru70 → ночь у витрин проектов и навыков →
   * предрассветные сумерки в опыте → рассвет у контактов. Чем выше по
   * прокрутке, тем больше altitudeKm (темнее зенит). ТЗ v3 «взлёт» (2026-12-22):
   * высота монотонно растёт по всей странице, без снижения к концу —
   * 24 → 27 → 31 → 34 → 37 → 40 км (было 24 → 27 → 32 → 32 → 28 → 24; тест env.mjs).
   * v13 (вёрстка v3, порядок листов «О себе → Образование → Опыт → Пет-проекты →
   * Контакты»): education 27, experience 31, projects 34, contacts 40 (ru70 и skills
   * оставлены для старого порядка и лаборатории). Время суток по секциям действует
   * только без темы; с темой страницы (setTheme) его задаёт themes ниже. Значения — дизайнер Б,
   * design-tokens.json → scene.atmosphere (источник истины; тест сцены
   * сверяет и предупреждает о расхождении). Свет дрона ночью — луна (moon).
   */
  sections: {
    hero: { sunElevation: 16, sunAzimuth: 30, horizonY: 0.9 },
    ru70: { sunElevation: 11, sunAzimuth: 26, altitudeKm: 27, horizonY: 0.83, yaw: 6, gradientMix: 0.15 },
    education: { sunElevation: 11, sunAzimuth: 26, altitudeKm: 27, horizonY: 0.83, yaw: 6, gradientMix: 0.15 },
    projects: {
      sunElevation: -45,
      sunAzimuth: 0,
      sunIntensity: 10,
      altitudeKm: 34,
      stars: 0.8,
      exposure: 1.5,
      limbGlow: 0.35,
      horizonY: 0.92,
      yaw: 14,
      cloudCover: 0.3,
      rays: 0,
      gradientMix: 0.75,
      moon: 0.55,
    },
    skills: {
      sunElevation: -45,
      sunAzimuth: 0,
      sunIntensity: 10,
      altitudeKm: 34,
      stars: 0.9,
      exposure: 1.5,
      limbGlow: 0.35,
      horizonY: 0.88,
      yaw: 22,
      rays: 0,
      gradientMix: 0.75,
      moon: 0.55,
    },
    experience: {
      sunElevation: -30,
      sunAzimuth: 20,
      altitudeKm: 31,
      stars: 0.7,
      exposure: 1.5,
      horizonY: 0.84,
      yaw: 30,
      limbColor: hx('#FFD9B8'),
      rays: 0,
      gradientMix: 0.6,
      moon: 0.45,
    },
    contacts: {
      sunElevation: -20.5,
      sunAzimuth: 54,
      altitudeKm: 40,
      stars: 0.4,
      exposure: 1.2,
      limbGlow: 0.8,
      limbColor: hx('#FFC9A3'),
      raysColor: hx('#FFD2B0'),
      rays: 0.1,
      horizonY: 0.8,
      yaw: 36,
      cloudCover: 0.3,
      gradientMix: 0.25,
      moon: 0.35,
    },
  },
  portrait: {
    hero: { horizonY: 0.94 },
    ru70: { horizonY: 0.9 },
    education: { horizonY: 0.9 },
    projects: { horizonY: 0.95 },
    skills: { horizonY: 0.95 },
    experience: { horizonY: 0.92 },
    contacts: { horizonY: 0.84 },
  },
  /*
   * v13: день — свет героя (солнце 16° над горизонтом), ночь — свет витрин
   * (солнце −45°, луна, звёзды). Небо под именем днём не темнее theme.sky.light,
   * ночью не светлее theme.sky.dark (design-tokens.json → theme.sky) — QA глазами.
   */
  themes: {
    light: {
      sunElevation: 16,
      sunAzimuth: 30,
      sunIntensity: 24,
      stars: 0.35,
      exposure: 1,
      limbGlow: 0.45,
      rays: 0.12,
      gradientMix: 0.15,
      moon: 0,
    },
    dark: {
      sunElevation: -45,
      sunAzimuth: 0,
      sunIntensity: 10,
      stars: 0.8,
      exposure: 1.5,
      limbGlow: 0.35,
      rays: 0,
      gradientMix: 0.75,
      moon: 0.55,
    },
  },
};

/**
 * (б) Ночь → рассвет над рельефом: процедурные горы с тонкими светящимися
 * изолиниями и сеткой, туман, звёзды, пыль в воздухе. Камера летит вперёд;
 * по секциям ночь сменяется рассветом.
 */
const RELIEF: PresetDef = {
  id: 'relief',
  label: { ru: 'Ночь над рельефом', en: 'Night over terrain' },
  features: {
    physicalSky: true,
    clouds: false,
    stars: true,
    limb: false,
    grid: true,
    rays: false,
    terrain: true,
    particles: true,
  },
  resolution: 0.75,
  fps: 30,
  fovDeg: 48,
  planetKm: 6371,
  cameraHeight: 3.4,
  pointerDeg: { x: 1.4, y: 0.8 },
  scrollTravel: 6,
  base: {
    ...NEUTRAL,
    sunElevation: -14,
    sunAzimuth: -20,
    sunIntensity: 22,
    altitudeKm: 0.3,
    rayleigh: 1,
    mie: 1.4,
    exposure: 1.4,
    zenith: hx('#050A16'),
    horizon: hx('#16294A'),
    ground: hx('#0A1222'),
    gradientMix: 0.65,
    albedo: hx('#2A3442'),
    stars: 1,
    gridOpacity: 0.1,
    gridColor: hx('#7FCBFF'),
    gridSize: 2,
    lineOpacity: 0.7,
    lineColor: hx('#8FDCFF'),
    lineSpacing: 0.55,
    accent: hx('#FF5A8A'),
    pulse: 0.6,
    fogDensity: 0.045,
    night: [0.0012, 0.0022, 0.005],
    particles: 0.7,
    pitch: -7,
    travelSpeed: 0.8,
    moon: 0.8,
    rim: 0.9,
    rimColor: hx('#8FDCFF'),
  },
  sections: {
    hero: {},
    ru70: { sunElevation: -12, pitch: -6.5 },
    projects: { sunElevation: -9, pitch: -6, stars: 0.85 },
    skills: { sunElevation: -7, pitch: -5.5, stars: 0.6, horizon: hx('#2A3E66') },
    experience: {
      sunElevation: -4.5,
      pitch: -5,
      stars: 0.35,
      horizon: hx('#5A4E6A'),
      gradientMix: 0.45,
      lineOpacity: 0.55,
    },
    contacts: {
      sunElevation: 0.5,
      pitch: -4.5,
      stars: 0.1,
      exposure: 0.8,
      mie: 1,
      gradientMix: 0.55,
      horizon: hx('#E8A47C'),
      zenith: hx('#1B3560'),
      lineOpacity: 0.45,
      moon: 0.2,
      rimColor: hx('#FFC9A8'),
    },
  },
};

/**
 * (в) Инженерный минимализм: светлое градиентное небо в палитре сайта,
 * тонкая перспективная сетка до горизонта, мягкие лучи, медленный акцентный
 * импульс по сетке. По секциям — от утреннего светлого к вечернему тёмному.
 */
const BLUEPRINT: PresetDef = {
  id: 'blueprint',
  label: { ru: 'Инженерный минимализм', en: 'Engineering minimal' },
  features: {
    physicalSky: false,
    clouds: false,
    stars: true,
    limb: true,
    grid: true,
    rays: true,
    terrain: false,
    particles: false,
  },
  resolution: 0.75,
  fps: 30,
  fovDeg: 46,
  planetKm: 6371,
  cameraHeight: 2.2,
  pointerDeg: { x: 1.2, y: 0.7 },
  scrollTravel: 4,
  base: {
    ...NEUTRAL,
    sunElevation: 9,
    sunAzimuth: -27,
    exposure: 1,
    zenith: hx('#A9B8C9'),
    horizon: hx('#F2F4F6'),
    ground: hx('#E4E9EE'),
    gradientMix: 1,
    limbGlow: 0.25,
    limbColor: hx('#FFFFFF'),
    gridOpacity: 0.22,
    gridColor: hx('#15203A'),
    gridSize: 3,
    accent: hx('#CC1F5A'),
    pulse: 0.5,
    rays: 0.35,
    raysColor: hx('#FFFFFF'),
    pitch: -11,
    travelSpeed: 0.35,
    rim: 0.25,
    rimColor: hx('#FFFFFF'),
  },
  sections: {
    hero: {},
    ru70: { pitch: -10.5 },
    projects: { pitch: -10, sunAzimuth: -22, zenith: hx('#9FB0C4') },
    skills: { pitch: -9.5, sunAzimuth: -18, zenith: hx('#93A6BD'), rays: 0.3 },
    experience: {
      pitch: -9,
      zenith: hx('#4A5A78'),
      horizon: hx('#C9D0D9'),
      ground: hx('#AAB4C0'),
      gridOpacity: 0.26,
      rays: 0.18,
    },
    contacts: {
      pitch: -8,
      zenith: hx('#0B1326'),
      horizon: hx('#2A3956'),
      ground: hx('#131D33'),
      gridColor: hx('#9FB8D8'),
      gridOpacity: 0.3,
      stars: 0.6,
      rays: 0,
      limbGlow: 0.5,
      limbColor: hx('#6F8FBF'),
      rim: 0.7,
      rimColor: hx('#9FB8D8'),
    },
  },
};

/**
 * (г) «Обтекание» — направление Б (docs/design/direction-b/README.md §2):
 * тёмное небо над краем Земли, свечение атмосферы, звёзды и линии тока
 * потенциального обтекания вокруг дрона, кометы по линиям ∝ скорости.
 * Экранный шейдер — порт BG_FRAG дизайнера Б (board/board.js) в общий модуль:
 * цвета и параметры секций — из атмосферы (zenith = INK, horizon = DUSK,
 * ground = EARTH, limbColor = GLOW, lineColor = FLOW, raysColor = DAWN).
 */
const FLOW: PresetDef = {
  id: 'flow',
  label: { ru: 'Обтекание', en: 'Airflow' },
  features: {
    physicalSky: false,
    clouds: false,
    stars: true,
    limb: true,
    grid: false,
    rays: false,
    terrain: false,
    particles: false,
    flow: true,
  },
  resolution: 0.75,
  fps: 30,
  fovDeg: 46,
  planetKm: 6371,
  cameraHeight: 2,
  pointerDeg: { x: 0, y: 0 },
  scrollTravel: 0,
  base: {
    ...NEUTRAL,
    sunElevation: 25,
    sunAzimuth: 30,
    zenith: hx('#0A1426'),
    horizon: hx('#1B2C4A'),
    ground: hx('#070F1E'),
    gradientMix: 1,
    limbGlow: 1,
    limbColor: hx('#9FD8FF'),
    lineColor: hx('#8FD3FF'),
    raysColor: hx('#FFC9A3'),
    stars: 1,
    flow: 1,
    dawn: 0,
    horizonY: 0.88,
    rim: 1,
    rimColor: hx('#9FD8FF'),
  },
  sections: {
    hero: { horizonY: 0.88 },
    ru70: { horizonY: 0.86 },
    projects: { horizonY: 0.86, dawn: 0.22, stars: 0.8 },
    skills: { horizonY: 0.855, dawn: 0.15, stars: 0.85 },
    experience: { horizonY: 0.85, dawn: 0.22, stars: 0.8 },
    contacts: { horizonY: 0.78, dawn: 0.9, stars: 0.5, sunAzimuth: 12, rimColor: hx('#FFC9A3') },
  },
};

/**
 * (д) «Эшелон» — направление А (docs/design/direction-a/README.md §2):
 * светлое небо над процедурным облачным морем, перистые, волна лидара по
 * сетке точек в герое; прокрутка = высота (alt). Экранный шейдер — порт
 * board/sky.js дизайнера А; палитра — в шейдере (константы А), секции задают
 * alt, сетку (gridOpacity), тонировку и экспозицию.
 */
const ECHELON: PresetDef = {
  id: 'echelon',
  label: { ru: 'Эшелон', en: 'Echelon' },
  features: {
    physicalSky: false,
    clouds: false,
    stars: false,
    limb: false,
    grid: false,
    rays: false,
    terrain: false,
    particles: false,
    echelon: true,
  },
  resolution: 0.6,
  fps: 30,
  fovDeg: 38,
  planetKm: 6371,
  cameraHeight: 1,
  pointerDeg: { x: 1, y: 1 },
  scrollTravel: 0,
  base: {
    ...NEUTRAL,
    sunElevation: 24,
    sunAzimuth: -32,
    zenith: hx('#2C5DB8'),
    horizon: hx('#EAF1F8'),
    ground: hx('#DCE5F0'),
    gradientMix: 1,
    gridOpacity: 1,
    gridColor: hx('#2C5DB8'),
    raysColor: hx('#FFF1D6'),
    alt: 0,
    rim: 0.3,
    rimColor: hx('#FFFFFF'),
  },
  sections: {
    hero: { alt: 0, gridOpacity: 1 },
    ru70: { alt: 0.2, gridOpacity: 0.3 },
    projects: { alt: 0.45, gridOpacity: 0, zenith: hx('#2550A8') },
    skills: { alt: 0.65, gridOpacity: 0, exposure: 1.03 },
    experience: { alt: 0.82, gridOpacity: 0 },
    contacts: { alt: 1, gridOpacity: 0, zenith: hx('#183C8C'), exposure: 0.97 },
  },
};

export const PRESETS: Record<PresetId, PresetDef> = {
  stratosphere: STRATOSPHERE,
  relief: RELIEF,
  blueprint: BLUEPRINT,
  flow: FLOW,
  echelon: ECHELON,
};

/* ---------- чтение конфига ---------- */

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Частичная атмосфера из JSON: числа — как есть, цвета — sRGB hex → линейный. Неверное — пропуск. */
/**
 * Синонимы полей из контракта motion `atmosphere.sections` (system-v2.md §6, C1):
 * fog → fogDensity, grid → gridOpacity, sunElev → sunElevation.
 * tint, exposure, flow, horizonY совпадают с полями атмосферы.
 */
export const ATMOSPHERE_ALIASES: Record<string, AtmosphereKey> = {
  fog: 'fogDensity',
  grid: 'gridOpacity',
  sunElev: 'sunElevation',
};

export function readAtmosphere(raw: unknown): Partial<Atmosphere> {
  const out: Partial<Record<AtmosphereKey, number | RGB>> = {};
  if (!isObj(raw)) return out as Partial<Atmosphere>;
  const src: Obj = { ...raw };
  for (const [alias, key] of Object.entries(ATMOSPHERE_ALIASES))
    if (src[alias] !== undefined && src[key] === undefined) src[key] = src[alias];
  for (const key of Object.keys(NEUTRAL) as AtmosphereKey[]) {
    const v = src[key];
    if (v === undefined) continue;
    if (COLOR_KEYS.has(key)) {
      if (typeof v === 'string') {
        const c = hexToLinear(v);
        if (c) out[key] = c;
      }
    } else if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
  }
  return out as Partial<Atmosphere>;
}

export interface EnvironmentConfig {
  /** null — окружение выключено (`preset: "none"`): фон даёт страница (фото). */
  preset: PresetId | null;
  def: PresetDef | null;
}

const clampNum = (v: unknown, d: number, lo: number, hi: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

/**
 * `environment` из drone.config.json:
 * `{ preset, resolution?, fps?, fovDeg?, planetKm?, cameraHeight?, pointerDeg?, scrollTravel?, base?, sections? }`.
 * Нет блока или неизвестный пресет → DEFAULT_PRESET; `preset: "none"` → выключено.
 * `base` и `sections.<id>` — частичные атмосферы поверх пресета.
 */
export function readEnvironmentConfig(rawEnv: unknown, forcePreset?: string): EnvironmentConfig {
  const env = isObj(rawEnv) ? rawEnv : {};
  const name = String(forcePreset ?? env.preset ?? DEFAULT_PRESET).toLowerCase();
  if (name === 'none' || name === 'off' || name === 'photo') return { preset: null, def: null };
  const id: PresetId = (PRESET_IDS as readonly string[]).includes(name)
    ? (name as PresetId)
    : DEFAULT_PRESET;
  const src = PRESETS[id];
  // Переопределения из конфига применяются, только если пресет совпадает с выбранным в конфиге
  // (демо и ?env= могут подменить пресет — чужие оверрайды тогда не мешают).
  const own = String(env.preset ?? DEFAULT_PRESET).toLowerCase() === id;
  const o = own ? env : {};
  const sections: Record<string, Partial<Atmosphere>> = {};
  for (const [k, v] of Object.entries(src.sections)) sections[k] = { ...v };
  if (isObj(o.sections))
    for (const [k, v] of Object.entries(o.sections))
      sections[k] = { ...(sections[k] ?? {}), ...readAtmosphere(v) };
  const portrait: Record<string, Partial<Atmosphere>> = {};
  for (const [k, v] of Object.entries(src.portrait ?? {})) portrait[k] = { ...v };
  if (isObj(o.portrait))
    for (const [k, v] of Object.entries(o.portrait))
      portrait[k] = { ...(portrait[k] ?? {}), ...readAtmosphere(v) };
  const pd = isObj(o.pointerDeg) ? o.pointerDeg : {};
  const def: PresetDef = {
    ...src,
    features: { ...src.features },
    resolution: clampNum(o.resolution, src.resolution, 0.25, 1),
    fps: clampNum(o.fps, src.fps, 10, 120),
    fovDeg: clampNum(o.fovDeg, src.fovDeg, 20, 90),
    planetKm: clampNum(o.planetKm, src.planetKm, 50, 100000),
    cameraHeight: clampNum(o.cameraHeight, src.cameraHeight, 0.3, 50),
    pointerDeg: {
      x: clampNum(pd.x, src.pointerDeg.x, 0, 10),
      y: clampNum(pd.y, src.pointerDeg.y, 0, 10),
    },
    scrollTravel: clampNum(o.scrollTravel, src.scrollTravel, 0, 100),
    base: { ...src.base, ...readAtmosphere(o.base) },
    sections,
    portrait,
  };
  return { preset: id, def };
}

/**
 * Атмосферы по порядку секций страницы (нет секции в пресете → база).
 * portrait — высокое окно: поверх секций ложатся поправки def.portrait.
 */
export function sectionAtmospheres(
  def: PresetDef,
  ids: readonly string[],
  portrait = false,
  theme: SkyTheme | null = null,
): Atmosphere[] {
  const day = theme ? (def.themes?.[theme] ?? {}) : {};
  const list = ids.map((id) => ({
    ...def.base,
    ...(def.sections[id] ?? aliasOf(def, id)),
    ...(portrait ? (def.portrait?.[id] ?? {}) : {}),
    ...day,
  }));
  const out = list.length ? list : [{ ...def.base }];
  // horizonY задан → наклон камеры из него (дальше все читают только pitch).
  for (const a of out)
    // echelon: камера А смотрит ВВЕРХ на 3,2° → 11° (горизонт ниже центра: horizonY 0,58 → 0,78).
    a.pitch = def.features.echelon ? 3.2 + (11 - 3.2) * a.alt : pitchForHorizon(def, a);
  return out;
}
const ALIASES: Record<string, string> = {
  about: 'ru70',
  work: 'experience',
  ru70: 'about',
  education: 'ru70',
};
function aliasOf(def: PresetDef, id: string): Partial<Atmosphere> {
  const a = ALIASES[id];
  return (a && def.sections[a]) || {};
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/**
 * Атмосфера в точке u (координата секций, дробная). ease — кривая перехода
 * внутри отрезка между секциями (motion: glide); по умолчанию линейно.
 */
export function atmosphereAt(
  list: readonly Atmosphere[],
  u: number,
  ease?: (t: number) => number,
): Atmosphere {
  const n = list.length;
  const first = list[0] as Atmosphere;
  if (n <= 1) return { ...first };
  const uu = Math.min(n - 1, Math.max(0, Number.isFinite(u) ? u : 0));
  const i = Math.min(Math.floor(uu), n - 2);
  const t = ease ? ease(uu - i) : uu - i;
  const a = list[i] as Atmosphere;
  const b = list[i + 1] as Atmosphere;
  const out = { ...a } as Record<AtmosphereKey, number | RGB>;
  for (const key of Object.keys(a) as AtmosphereKey[]) {
    const va = a[key];
    const vb = b[key];
    if (Array.isArray(va) && Array.isArray(vb))
      out[key] = [lerp(va[0], vb[0], t), lerp(va[1], vb[1], t), lerp(va[2], vb[2], t)];
    else out[key] = lerp(va as number, vb as number, t);
  }
  return out as unknown as Atmosphere;
}

/** Направление на солнце в мире фона (+Y вверх, взгляд камеры без поворота — −Z). */
export function sunDirection(elevationDeg: number, azimuthDeg: number): RGB {
  const e = (elevationDeg * Math.PI) / 180;
  const a = (azimuthDeg * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), -Math.cos(a) * Math.cos(e)];
}

/**
 * Наклон камеры фона, при котором горизонт (с учётом опускания на высоте)
 * стоит на доле экрана horizonY (0 — верх). Для пресетов с перспективной камерой.
 */
export function pitchForHorizon(def: PresetDef, a: Atmosphere): number {
  if (!(a.horizonY > 0 && a.horizonY < 1)) return a.pitch;
  const R = def.planetKm;
  const h = Math.max(0, a.altitudeKm);
  const dip = Math.acos(Math.min(1, R / (R + h)));
  const ndcY = 1 - 2 * a.horizonY;
  const alpha = Math.atan(ndcY * Math.tan((def.fovDeg * Math.PI) / 360));
  return ((-dip - alpha) * 180) / Math.PI;
}
