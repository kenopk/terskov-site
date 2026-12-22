/**
 * WebGL-сцена главной: дрон и витрина проектов на одном прозрачном холсте
 * (два прохода: дрон, затем студия витрины), фон — свой холст
 * (./environment). Текст, подписи и якоря — DOM страницы. Контракт:
 * src/scene-api.ts, расширения: ./types.ts. Подробно: docs/scene/README.md.
 * Производительность (UHD 610 ≥ 45 к/с): ./perf.ts, HUD — ?debug=fps.
 */
import {
  ACESFilmicToneMapping,
  AgXToneMapping,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  NeutralToneMapping,
  NoToneMapping,
  PCFShadowMap,
  PMREMGenerator,
  PerspectiveCamera,
  SRGBColorSpace,
  Scene,
  Vector3,
  WebGLRenderer,
  type ToneMapping,
} from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import motionTokens from '../../motion-tokens.json';
import type { Lang } from '../content/schema';
import type { HotspotsFrame, InitScene, SceneSection } from '../scene-api';
import { readSceneConfig, resolveSections, type SceneConfig } from './config.ts';
import { fillHeroZone, fitHero, projectRect as projectRectOf, type PoseRig, type View } from './fit.ts';
import { Flight, flightOptions } from './flight.ts';
import {
  apparentSize,
  aspectFit,
  calloutRetract,
  capCruiseDepth,
  clamp01,
  damp,
  departHold,
  lerp,
  parkAngle,
  proximity as proximityOf,
  proximityOpacity,
  isOffscreen,
  kelvinTint,
  keyCoordinate,
  keyPoses,
  keyToSection,
  ndcToView,
  screenRadius,
  sectionIndexAt,
  sizeForHeroFraction,
  valueAt,
  type Hold,
  type Pose,
  type Range,
  type ScreenRect,
} from './math.ts';
import { loadDroneModel, type DroneModel } from './model.ts';
import { SkyEnvBaker, initEnvironment, type EnvironmentHandle } from './environment/index.ts';
import { Governor, detectGpu, frameDue, machineQuality } from './perf.ts';
import { SunDiscLayer } from './sun-layer.ts';
import { createDebugHud } from './debug-hud.ts';
import { COURIER_HIDDEN, drawPlan, isQuiet } from './schedule.ts';

/** Фон при прокрутке, пока модель витрины в кадре (к/с): видеокарта — витрине (QA-4 П2-6). */
const SHOWCASE_BG_FPS = { low: 15, mid: 24, high: 30 } as const;
/** Дрон вне героя и без витрины (крейсер в ru70/навыках/опыте/контактах): кадров холста не чаще. */
const DRONE_CRUISE_FPS = 30;
/** Отражения неба (PMREM) пересобираются не раньше, чем через столько мс после прокрутки. */
const PMREM_QUIET_MS = 600;
import {
  CHAPTER_VISUAL_EVENT,
  MODEL_READY_EVENT,
  Showcase,
  measureShowcaseZone,
  type ChapterVisualDetail,
  type HotspotsFrameV6,
  type ModelReadyDetail,
} from './showcase.ts';
import {
  ALTITUDE_EVENT,
  CALLOUTS_EVENT,
  HOTSPOTS_EVENT,
  INTRO_DONE_EVENT,
  LOST_EVENT,
  PROJECT_READY_EVENT,
  type AltitudeDetail,
  type AvoidRect,
  type CalloutPoint,
  type CalloutsFrame,
  type DroneRect,
  type SceneHandleExt,
} from './types.ts';

export type { SceneHandleExt, CalloutsFrame, CalloutPoint, DroneRect, AvoidRect } from './types.ts';
export {
  ALTITUDE_EVENT,
  CALLOUTS_EVENT,
  HOTSPOTS_EVENT,
  INTRO_DONE_EVENT,
  LOST_EVENT,
  PROJECT_READY_EVENT,
} from './types.ts';
export { ENV_LOST_EVENT, ENV_READY_EVENT } from './environment/index.ts';
export { CHAPTER_VISUAL_EVENT, MODEL_READY_EVENT } from './showcase.ts';
export type { ChapterVisualDetail, HotspotsFrameV6, HotspotPointV6, ModelReadyDetail } from './showcase.ts';

const DEG = Math.PI / 180;

const TONE: Record<SceneConfig['lighting']['toneMapping'], ToneMapping> = {
  ACESFilmic: ACESFilmicToneMapping,
  AgX: AgXToneMapping,
  Neutral: NeutralToneMapping,
  None: NoToneMapping,
};

/**
 * Куда положить холст фона: элемент [data-scene-env-root] страницы или свой
 * слой position: fixed на z неба — первым ребёнком родителя контейнера сцены
 * (фото-слои пока лежат поверх и прячутся после первого кадра фона).
 */
function envMount(container: HTMLElement): { el: HTMLElement; own: boolean } {
  const page = document.querySelector<HTMLElement>('[data-scene-env-root]');
  if (page) return { el: page, own: false };
  const el = document.createElement('div');
  el.className = 'scene-env';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed',
    inset: '0',
    zIndex: 'var(--z-sky, 0)',
    pointerEvents: 'none',
  } satisfies Partial<CSSStyleDeclaration>);
  const parent = container.parentElement ?? document.body;
  parent.insertBefore(el, parent.firstChild);
  return { el, own: true };
}

/** Пресет фона из адреса (?env=relief) или data-env у контейнера — для демо и показа. */
function envOverride(container: HTMLElement): string | undefined {
  const q = new URLSearchParams(location.search).get('env');
  return container.dataset.env ?? q ?? undefined;
}

function abortError(): DOMException {
  return new DOMException('Сцена остановлена до готовности', 'AbortError');
}

export const initScene: InitScene = async (container, rawConfig, sections, context) => {
  const { signal } = context;
  if (signal.aborted) throw abortError();

  const cfg = readSceneConfig(rawConfig, motionTokens);
  const motion = cfg.motion;
  let lang: Lang = context.lang;
  /** Профиль качества машины (UHD 610 → low): ?quality=low|mid|high для проверки. */
  const Q = machineQuality();
  const hud = createDebugHud();

  /* ---------- секции страницы ↔ конфиг ---------- */
  // Без секций страницы (не должно случаться) сцена покажет дрон в позах конфига.
  const pageSections: readonly SceneSection[] = sections;
  const resolved = resolveSections(
    pageSections.map((s) => ({ id: s.id, textSide: s.textSide })),
    cfg.sections,
    cfg.airframe,
  );
  if (resolved.length === 0) {
    resolved.push(
      ...cfg.sections.map((s) => ({
        ...s,
        origin: 'config' as const,
        mirrored: false,
      })),
    );
  }
  if (resolved.length === 0) throw new Error('[scene] нет ни секций страницы, ни секций в конфиге');
  if (import.meta.env.DEV) {
    for (const r of resolved) {
      if (r.mirrored)
        console.warn(
          `[scene] секция «${r.id}»: в конфиге дрон на стороне текста (${r.textSide}) — отзеркалено. Поправьте drone.config.json.`,
        );
      if (r.origin === 'side')
        console.info(`[scene] секции «${r.id}» нет в drone.config.json — поза по стороне текста`);
    }
  }
  // Маршевые секции «меньше и дальше»: не крупнее cruiseMaxRelative от героя.
  const modes = resolved.map((r) => r.mode);
  const hoverW = modes.map((m) => (m === 'hover' ? 1 : 0));
  const cap = (list: Pose[]) => capCruiseDepth(list, modes, cfg.camera.cruiseMaxRelative);
  const poses = cap(resolved.map((r) => r.pose));
  const drifts = resolved.map((r) => r.drift);
  const desktopKeys = keyPoses(poses, drifts);
  const mobileKeys = keyPoses(cap(resolved.map((r) => r.mobilePose ?? r.pose)), drifts);
  // Исходные позы героя: зона дрона может перенести героя, исходник нужен для отката.
  const baseHero = {
    desktop: desktopKeys.slice(0, 2).map((p) => ({ ...p })),
    mobile: mobileKeys.slice(0, 2).map((p) => ({ ...p })),
  };
  // Герой висит, следующая секция в марше → отлёт начинается сразу с прокруткой.
  const departs = modes[0] === 'hover' && modes[1] === 'cruise';
  const hasMobile = resolved.some((r) => r.mobilePose !== null);
  // Цветовая температура: оттенок относительно первой секции с keyKelvin.
  const baseKelvin = resolved.find((r) => r.light.kelvin !== null)?.light.kelvin ?? null;
  const kelvins = resolved.map((r) => r.light.kelvin ?? baseKelvin ?? 0);
  const hero0 = resolved[0]?.pose ?? poses[0];
  const sizeMul = hero0
    ? sizeForHeroFraction(
        cfg.camera.heroHeightFraction,
        hero0.depth,
        hero0.scale,
        cfg.normalizeRadius,
        cfg.camera.fovDeg,
      )
    : 1;
  const sunMul = resolved.map((r) => r.light.sun);
  const hemiMul = resolved.map((r) => r.light.hemi);
  const expoMul = resolved.map((r) => r.light.exposure);
  const calloutMask = resolved.map((r) => (r.showCallouts ? 1 : 0));
  /** Вес героя: заполнение зоны дрона действует только в герое и плавно сходит на нет. */
  const heroMask = resolved.map((_, i) => (i === 0 ? 1 : 0));
  const indexById = new Map(resolved.map((r, i) => [r.id as string, i]));

  /* ---------- рендерер ---------- */
  const renderer = new WebGLRenderer({
    antialias: Q.antialias,
    alpha: true,
    premultipliedAlpha: true,
    powerPreference: 'high-performance',
    failIfMajorPerformanceCaveat: true,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = TONE[cfg.lighting.toneMapping];
  renderer.toneMappingExposure = cfg.lighting.exposure;
  // Тени — только на сильных машинах и только по запросу (при перерисовке дрона).
  const shadows = cfg.lighting.shadow.enabled && Q.shadows;
  renderer.shadowMap.enabled = shadows;
  renderer.shadowMap.type = PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  // Разрешение холста: абсолютный pixelRatio в пределах профиля и DPR экрана;
  // регулятор опускает до Q.droneDpr.min (ниже 1 — апскейл браузером).
  const dpr = window.devicePixelRatio || 1;
  const prGov = new Governor(Math.min(dpr, Q.droneDpr.start), {
    budgetMs: 1000 / 45,
    downAfter: 45,
    upAfter: 360,
    downStep: 0.85,
    upStep: 1.1,
    min: Math.min(dpr, Q.droneDpr.min),
    max: Math.min(dpr, Q.droneDpr.max),
  });
  let pixelRatio = prGov.value;
  renderer.setPixelRatio(pixelRatio);

  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, {
    position: 'absolute',
    inset: '0',
    width: '100%',
    height: '100%',
    display: 'block',
    pointerEvents: 'none',
    opacity: '0',
  } satisfies Partial<CSSStyleDeclaration>);

  const scene = new Scene();
  const camera = new PerspectiveCamera(cfg.camera.fovDeg, 16 / 9, 0.1, 100);

  /* ---------- свет (в системе камеры; камера неподвижна) ---------- */
  const L = cfg.lighting;
  const sunBase = new Color(L.sunColor);
  const tintColor = new Color();
  const sun = new DirectionalLight(sunBase.clone(), L.sunIntensity);
  const sunDir = new Vector3(L.sunDir.x, L.sunDir.y, L.sunDir.z).normalize();
  sun.castShadow = L.shadow.enabled;
  sun.shadow.mapSize.set(L.shadow.mapSize, L.shadow.mapSize);
  sun.shadow.radius = L.shadow.radius;
  sun.shadow.bias = L.shadow.bias;
  sun.shadow.normalBias = L.shadow.normalBias;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 20;
  scene.add(sun, sun.target);
  const hemi = new HemisphereLight(new Color(L.hemiSky), new Color(L.hemiGround), L.hemiIntensity);
  scene.add(hemi);
  // Контровой свет — только с фоном WebGL (подсветка из пресета).
  const rim = new DirectionalLight(0xffffff, 0);
  const rimDir = new Vector3(0.3, 0.55, -1).normalize();
  scene.add(rim, rim.target);

  /* ---------- фон WebGL (окружение) ---------- */
  let env: EnvironmentHandle | null = null;
  let envRoot: { el: HTMLElement; own: boolean } | null = null;
  try {
    envRoot = envMount(container);
    env = initEnvironment(envRoot.el, {
      rawEnv: (rawConfig as { environment?: unknown } | null)?.environment,
      forcePreset: envOverride(container),
      sections: sections.map((s) => ({ id: s.id, element: s.element })),
      signal,
      ease: motion.transfer.ease,
      quality: Q,
      theme: pageTheme(),
    });
  } catch (err) {
    console.warn('[scene] фон WebGL не запущен — остаётся фото / CSS-градиент', err);
    env = null;
  }
  if (!env && envRoot?.own) envRoot.el.remove();

  // Отражения: небо пресета (PMREM) или RoomEnvironment без фона.
  function roomEnv() {
    const pmrem = new PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const tex = pmrem.fromScene(room, 0.04).texture;
    room.traverse((o) => {
      const m = o as unknown as { geometry?: { dispose(): void }; material?: { dispose(): void } };
      m.geometry?.dispose();
      m.material?.dispose();
    });
    pmrem.dispose();
    return tex;
  }
  const baker = env ? new SkyEnvBaker(renderer) : null;
  const bake = (u: number) =>
    env && baker
      ? baker.bake(env.def, env.atmosphereAt(u), { size: Q.pmremSize, clouds: Q })
      : roomEnv();
  let envTex = bake(0);
  let envMapU = 0;
  let envMapPreset = env?.preset ?? null;
  let envMapAt = 0;
  scene.environment = envTex;
  scene.environmentIntensity = L.envIntensity;
  const disposeEnv = () => {
    baker?.dispose();
    env?.destroy();
    if (envRoot?.own) envRoot.el.remove();
  };

  /* ---------- модель ---------- */
  let model: DroneModel;
  try {
    model = await loadDroneModel(cfg, signal);
  } catch (err) {
    renderer.dispose();
    envTex.dispose();
    disposeEnv();
    throw err;
  }
  if (signal.aborted) {
    model.dispose();
    renderer.dispose();
    envTex.dispose();
    disposeEnv();
    throw abortError();
  }

  // Иерархия: позиция → крен в плоскости экрана (висение) → ориентация
  // (yaw/pitch/roll) → крен вокруг продольной оси (самолёт) → модель.
  const posNode = new Group();
  const bankNode = new Group();
  const attNode = new Group();
  const wingBankNode = new Group();
  attNode.rotation.order = 'ZXY';
  posNode.add(bankNode);
  bankNode.add(attNode);
  attNode.add(wingBankNode);
  wingBankNode.add(model.root);
  scene.add(posNode);
  // Диск солнца (v10, QA-6 №1): квад в начале прохода дрона вместо DOM-слоя над фоном.
  const sunLayer = env ? new SunDiscLayer() : null;
  if (sunLayer) scene.add(sunLayer.mesh);
  let sunDirty = false;
  let lastDroneDraw = -1e9;
  // Кадр солнца сменился (фон ≤ 12–30 к/с) — холсту нужен кадр, даже если дрон стоит.
  env?.onSun(() => {
    sunDirty = true;
    requestFrame();
  });

  container.appendChild(canvas);

  /* ---------- состояние ---------- */
  const finePointer = matchMedia('(pointer: fine)').matches;
  // Режим движения задаёт страница (setMotionPaused сразу после старта; системная
  // настройка уже учтена каркасом). До вызова — системная prefers-reduced-motion.
  let motionPaused = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let destroyed = false;
  let docVisible = document.visibilityState === 'visible';
  let apiVisible = true;
  let contextLost = false;
  let width = 1;
  let height = 1;
  let ranges: Range[] = [];
  let maxScroll = 0;
  let progress: number | null = null;
  let activeId: string | null = null;
  let pointer: { x: number; y: number } | null = null;
  let raf = 0;
  let last = 0;
  let needsRender = true;
  let opacity = 0;
  let lateFade = -1; // время поздней проявки, с; −1 — нет
  let swap: { t: number; to: number } | null = null; // перестановка без движения
  let introRequested = container.dataset.intro !== 'manual';
  let introStarted = false;
  let introDone = false;
  let lastCallouts: CalloutsFrame | null = null;
  let holds: Hold[] = [motion.transfer.hold];
  /** Вписывание (заполнение зоны) героя: множитель к heroHeightFraction. */
  let heroFit = 1;
  let lastScrollAt = 0;
  let sized = false;
  let showcaseDirty = false;
  let lastHotspots: HotspotsFrameV6 | null = null;
  /** Дрон в главах-витринах: 0 — на позе секции, 1 — ушёл из кадра модели (сглажено). */
  let courier = 0;
  let lastModelReady: ModelReadyDetail | null = null;
  let lastVisual: ChapterVisualDetail | null = null;
  /** Влёт героя идёт (прогрев моделей в герое ждёт его конца — к/с героя). */
  let introBusy = (): boolean => false;
  /** v11: первая глава греется сразу после первого кадра героя. */
  let prefetchArmed = true;
  const hotspotListeners = new Set<(f: HotspotsFrame) => void>();
  let apiAvoid: AvoidRect[] = [];
  let apiZone: AvoidRect | null = null;
  let lastHover = 1;
  let spinLift = 0;
  let spinCruise = 0;
  const F = cfg.flight;
  const minFit = cfg.camera.heroMinFraction / Math.max(1e-6, cfg.camera.heroHeightFraction);
  const calloutListeners = new Set<(f: CalloutsFrame) => void>();

  const isReduced = () => motionPaused;

  const scrollY = (): number => (progress === null ? window.scrollY : progress * maxScroll);
  const targetV = (): number =>
    keyCoordinate(scrollY() + height / 2, ranges, holds, motion.transfer.ease);
  const isMobile = () => hasMobile && width < cfg.mobile.appliesBelowPx;
  const currentKeys = () => (isMobile() ? mobileKeys : desktopKeys);

  function measure(): void {
    const w = Math.max(1, container.clientWidth || window.innerWidth);
    const h = Math.max(1, container.clientHeight || window.innerHeight);
    // ResizeObserver на body срабатывает и без смены окна (высота страницы): холст
    // не пересоздавать зря — присвоение canvas.width стирает и переразмечает буфер.
    if (w !== width || h !== height || !sized) {
      width = w;
      height = h;
      sized = true;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    const sy = window.scrollY;
    ranges = pageSections.map((s) => {
      const r = s.element.getBoundingClientRect();
      return { top: r.top + sy, height: Math.max(1, r.height) };
    });
    if (ranges.length === 0) ranges = [{ top: 0, height: height }];
    maxScroll = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
    const base = motion.transfer.hold;
    holds = ranges.map(() => base);
    if (departs && ranges[0]) holds[0] = departHold(height, ranges[0], F.departAfter, base);
    refit();
    showcase?.resize(width, height, measureShowcaseZone(showcase.current));
    needsRender = true;
  }

  /* ---------- экранный прямоугольник и вписывание героя ---------- */
  const poseRig: PoseRig = {
    posNode,
    bankNode,
    attNode,
    wingBankNode,
    model: model.root,
    hull: model.hull,
  };
  const view = (): View => ({ width, height, fovDeg: cfg.camera.fovDeg });
  const projectRect = (): ScreenRect | null => projectRectOf(poseRig, camera, view());

  /**
   * Зоны «не заходить» в позе героя (верх героя у верха окна), CSS px окна:
   * элементы страницы с атрибутом data-scene-avoid (имя), прямоугольники
   * setAvoidRects() и camera.avoid из конфига (NDC).
   */
  function avoidRects(): ScreenRect[] {
    const out: ScreenRect[] = [];
    const dy = window.scrollY - (ranges[0]?.top ?? 0);
    document.querySelectorAll<HTMLElement>('[data-scene-avoid]').forEach((el) => {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0)
        out.push({ x0: r.left, y0: r.top + dy, x1: r.right, y1: r.bottom + dy });
    });
    for (const a of apiAvoid) out.push({ x0: a.x, y0: a.y, x1: a.x + a.width, y1: a.y + a.height });
    for (const a of cfg.camera.avoid)
      out.push({
        x0: ((a.x0 + 1) / 2) * width,
        x1: ((a.x1 + 1) / 2) * width,
        y0: ((1 - a.y1) / 2) * height,
        y1: ((1 - a.y0) / 2) * height,
      });
    return out;
  }

  /**
   * Зона дрона в герое (px окна, верх героя у верха окна): элемент
   * data-scene-zone, setHeroZone() или camera.zone из конфига. null — нет.
   */
  function heroZone(): ScreenRect | null {
    const el = document.querySelector<HTMLElement>('[data-scene-zone]');
    if (el) {
      const r = el.getBoundingClientRect();
      const dy = window.scrollY - (ranges[0]?.top ?? 0);
      if (r.width > 0 && r.height > 0)
        return { x0: r.left, y0: r.top + dy, x1: r.right, y1: r.bottom + dy };
    }
    if (apiZone)
      return {
        x0: apiZone.x,
        y0: apiZone.y,
        x1: apiZone.x + apiZone.width,
        y1: apiZone.y + apiZone.height,
      };
    const z = cfg.camera.zone;
    if (!z) return null;
    return {
      x0: ((z.x0 + 1) / 2) * width,
      x1: ((z.x1 + 1) / 2) * width,
      y0: ((1 - z.y1) / 2) * height,
      y1: ((1 - z.y0) / 2) * height,
    };
  }

  /** Центр героя вне зоны дрона → герой (оба ключевых кадра) переносится в центр зоны. */
  function placeHeroInZone(zone: ScreenRect | null): void {
    const keys = currentKeys();
    const base = isMobile() ? baseHero.mobile : baseHero.desktop;
    base.forEach((b, i) => Object.assign(keys[i] as Pose, { x: b.x, y: b.y }));
    const b0 = base[0];
    if (!zone || !b0) return;
    const cx = ((b0.x + 1) / 2) * width;
    const cy = ((1 - b0.y) / 2) * height;
    if (cx >= zone.x0 && cx <= zone.x1 && cy >= zone.y0 && cy <= zone.y1) return;
    const dx = (zone.x0 + zone.x1) / width - 1 - b0.x;
    const dy = 1 - (zone.y0 + zone.y1) / height - b0.y;
    base.forEach((b, i) => Object.assign(keys[i] as Pose, { x: b.x + dx, y: b.y + dy }));
    if (import.meta.env.DEV)
      console.info('[scene] центр героя вне зоны дрона — герой перенесён в центр зоны');
  }

  /**
   * Дрон в герое — heroHeightFraction (по умолчанию втрое больше КТ2), но
   * уменьшается, чтобы силуэт оставался в окне с полем safeMargin и не
   * заходил в зоны avoid (имя). Не меньше heroMinFraction.
   */
  function refit(): void {
    const zone = heroZone();
    if (zone && cfg.camera.heroFill) {
      // Заполнить зону: силуэт целиком в зоне, по центру, крупно (обе ключевые позы героя).
      const keys = currentKeys();
      const base = isMobile() ? baseHero.mobile : baseHero.desktop;
      base.forEach((b, i) => Object.assign(keys[i] as Pose, { x: b.x, y: b.y }));
      const p0 = keys[0] as Pose;
      const fill = fillHeroZone({
        rig: poseRig,
        camera,
        view: view(),
        pose: p0,
        baseScale: p0.scale * sizeMul * aspectFit(width / height),
        zone,
        margin: cfg.camera.safeMargin * Math.min(width, height),
        motionPad: cfg.camera.motionPad * Math.min(width, height),
        maxK: cfg.camera.heroMaxFraction / Math.max(1e-6, cfg.camera.heroHeightFraction),
        avoid: avoidRects(),
        pad: cfg.camera.avoidPadding,
      });
      if (fill.rect) {
        base.forEach((b, i) => Object.assign(keys[i] as Pose, { x: b.x + fill.dx, y: b.y + fill.dy }));
        heroFit = fill.k;
        if (import.meta.env.DEV && !fill.ok)
          console.warn('[scene] герой задевает зону «не заходить» даже уменьшенным — поправьте data-scene-zone');
        return;
      }
    }
    placeHeroInZone(zone);
    const p = currentKeys()[0] as Pose;
    const fit = fitHero({
      rig: poseRig,
      camera,
      view: view(),
      pose: p,
      baseScale: p.scale * sizeMul * aspectFit(width / height),
      margin: cfg.camera.safeMargin * Math.min(width, height),
      avoid: avoidRects(),
      pad: cfg.camera.avoidPadding,
      minFit,
      bounds: zone,
    });
    heroFit = fit.k;
    if (import.meta.env.DEV && fit.blocked.length)
      console.warn(
        `[scene] центр дрона в герое внутри зоны «не заходить» (${fit.blocked.length} шт.) — масштабом не решается, поправьте позу героя в drone.config.json`,
      );
  }
  /* ---------- витрина проектов (v5) ---------- */
  const showcase: Showcase | null =
    context.showcase && context.showcase.length > 0
      ? new Showcase({
          projects: context.showcase,
          manifest: context.showcaseManifest,
          quality: Q,
          requestFrame: () => {
            showcaseDirty = true;
            requestFrame();
          },
          onReady: (id) =>
            container.dispatchEvent(new CustomEvent(PROJECT_READY_EVENT, { detail: { id }, bubbles: true })),
          // Прогрев следующей модели (разбор GLB, шейдеры) — только когда прокрутка затихла
          // и (в герое) влёт закончился: тяжёлые шаги не попадают в кадры влёта.
          quiet: () =>
            isQuiet(performance.now(), lastScrollAt) && !(introBusy() && showcase?.current == null),
        })
      : null;
  showcase?.attach(renderer);
  showcase?.setLang(lang);
  showcase?.setReduced(motionPaused);

  measure();

  const flight = new Flight(currentKeys(), motion, cfg.intro, targetV(), flightOptions(hoverW, F));
  flight.reduced = isReduced();
  introBusy = () => flight.introActive;
  let mobileMode = isMobile();

  /* ---------- выноски / подписи по близости ---------- */
  const tmp = new Vector3();
  const CM = cfg.calloutsMode;
  let lastProximity = 0;
  function computeCallouts(visibleOnScreen: boolean): CalloutsFrame {
    const heroRange = ranges[0] ?? { top: 0, height };
    const weight = clamp01(flight.sample(calloutMask));
    const ready = introDone;
    let rect: DroneRect | null = null;
    let active: boolean;
    let op: number;
    if (CM.mode === 'proximity') {
      // Подписи видны, пока дрон крупно: по «близости», без линий и без ожидания конца влёта.
      op =
        proximityOpacity(lastProximity, CM.threshold, CM.fade) *
        weight *
        clamp01(opacity) *
        (visibleOnScreen ? 1 : 0);
      active = op > 0.01;
      if (active) {
        const r = projectRect();
        if (r) rect = { x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0 };
      }
    } else {
      // Выноски начинают прочерчиваться чуть раньше конца влёта (delay.flyInToCallouts).
      const introLead =
        flight.introActive &&
        lastIntroTime >= motion.flyIn.duration - motion.callouts.leadBeforeIntroEnd;
      const retract = calloutRetract(
        scrollY(),
        heroRange.top,
        heroRange.height,
        motion.callouts.retract,
      );
      op = clamp01(weight * retract) * (opacity > 0 ? 1 : 0);
      active = (ready || introLead) && visibleOnScreen && weight > 0.5 && op > 0.01;
    }
    const points: CalloutPoint[] = [];
    for (const spec of cfg.callouts) {
      const anchor = model.anchors.get(spec.id);
      if (!anchor) continue;
      tmp.setFromMatrixPosition(anchor.matrixWorld).project(camera);
      points.push({
        id: spec.id,
        x: ((tmp.x + 1) / 2) * width,
        y: ((1 - tmp.y) / 2) * height,
        side: spec.side,
        slot: spec.slot,
        showOn: spec.showOn,
        label: spec.label[lang],
        value: spec.value[lang],
        source: spec.source,
      });
    }
    return {
      active,
      opacity: active ? op : 0,
      points,
      temporaryLabel: cfg.temporary ? cfg.temporaryLabel[lang] : null,
      lang,
      mode: CM.mode,
      proximity: lastProximity,
      threshold: CM.threshold,
      rect,
      hover: lastHover,
      introDone: ready,
    };
  }

  function emitCallouts(frame: CalloutsFrame): void {
    const prev = lastCallouts;
    let changed =
      !prev ||
      prev.active !== frame.active ||
      prev.lang !== frame.lang ||
      prev.introDone !== frame.introDone ||
      Math.abs(prev.hover - frame.hover) > 0.01 ||
      Math.abs(prev.opacity - frame.opacity) > 0.01 ||
      prev.points.length !== frame.points.length;
    if (!changed && prev && frame.active && frame.rect) {
      const a = frame.rect;
      const b = prev.rect;
      changed =
        !b ||
        Math.abs(a.x - b.x) > 0.5 ||
        Math.abs(a.y - b.y) > 0.5 ||
        Math.abs(a.width - b.width) > 0.5 ||
        Math.abs(a.height - b.height) > 0.5 ||
        Math.abs((prev.proximity ?? 0) - (frame.proximity ?? 0)) > 0.005;
    }
    if (!changed && prev && frame.active) {
      for (let i = 0; i < frame.points.length; i++) {
        const a = frame.points[i] as CalloutPoint;
        const b = prev.points[i] as CalloutPoint;
        if (Math.abs(a.x - b.x) > 0.5 || Math.abs(a.y - b.y) > 0.5) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) return;
    lastCallouts = frame;
    container.dispatchEvent(new CustomEvent(CALLOUTS_EVENT, { detail: frame, bubbles: true }));
    for (const cb of calloutListeners) cb(frame);
  }

  /* ---------- кадр ---------- */
  let lastIntroTime = -1;
  let lastOnScreen = true;
  let showcaseWasVisible = false;
  const running = () => !destroyed && docVisible && apiVisible && !contextLost;

  function requestFrame(): void {
    if (raf || !running()) return;
    raf = requestAnimationFrame(frame);
  }

  function maybeStartIntro(): void {
    if (introStarted || !introRequested || !running()) return;
    introStarted = true;
    const v = targetV();
    if (isReduced()) {
      // Без влёта: проявление прозрачностью ≤ 200 мс.
      flight.snap(v);
      lateFade = 0;
      introDone = true;
      container.dispatchEvent(new CustomEvent(INTRO_DONE_EVENT, { detail: { skipped: true } }));
    } else if (keyToSection(v) > 0.5) {
      // Поздняя модель: посетитель уже ушёл из героя — проявление на месте, без влёта.
      flight.snap(v);
      lateFade = 0;
      introDone = true;
      container.dispatchEvent(new CustomEvent(INTRO_DONE_EVENT, { detail: { skipped: true } }));
    } else {
      flight.startIntro();
      opacity = 1; // дрон влетает из-за края кадра
    }
  }

  function frame(now: number): void {
    raf = 0;
    if (!running()) return;
    const dt = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    maybeStartIntro();

    const reduced = isReduced();
    const heroOnly = reduced && cfg.reducedMode === 'hero';
    flight.reduced = reduced;
    const tv = targetV();

    // Перестановка без движения: гаснет → переставляется → проявляется.
    let animating = false;
    let stepV = tv;
    if (reduced && introStarted) {
      const idx = activeId !== null ? indexById.get(activeId) : undefined;
      const want = heroOnly ? 0 : (idx ?? Math.round(keyToSection(tv)));
      const shown = flight.section;
      stepV = 2 * shown; // без движения поза меняется только через перестановку
      if (!swap && want !== shown) swap = { t: 0, to: want };
    }
    if (swap) {
      const half = motion.reducedFade / 2;
      swap.t += Math.min(0.1, dt);
      if (swap.t < half) {
        opacity = 1 - swap.t / half;
      } else {
        stepV = 2 * swap.to;
        opacity = Math.min(1, (swap.t - half) / half);
        if (swap.t >= 2 * half) {
          swap = null;
          opacity = 1;
        }
      }
      animating = true;
    }

    const out = flight.step({
      targetV: stepV,
      dt,
      aspect: width / height,
      pointer: reduced ? null : pointer,
    });
    if (out.introTime >= 0) lastIntroTime = out.introTime;
    if (out.introFinished) {
      introDone = true;
      lastIntroTime = -1;
      container.dispatchEvent(new CustomEvent(INTRO_DONE_EVENT, { detail: { skipped: false } }));
    }

    // Поздняя проявка / проявка без движения.
    let lateScale = 1;
    if (lateFade >= 0) {
      lateFade += Math.min(0.1, dt);
      const dur = reduced ? motion.reducedFade : motion.lateLoad.duration;
      const k = clamp01(lateFade / dur);
      opacity = reduced ? k : motion.lateLoad.ease(k);
      if (!reduced)
        lateScale =
          motion.lateLoad.fromScale + (1 - motion.lateLoad.fromScale) * motion.lateLoad.ease(k);
      if (k >= 1) lateFade = -1;
      animating = true;
    }

    // Поза → объекты three.
    const aspect = width / height;
    const p = out.pose;
    if (heroOnly) {
      // Вариант «а»: поза героя уходит вверх вместе с первым экраном (как обычный блок).
      const heroRange = ranges[0] ?? { top: 0, height };
      p.y += (2 * Math.max(0, scrollY() - heroRange.top)) / height;
    }
    // Главы-витрины: дрон не летает в кадре модели — уходит вверх-вдаль за кадр
    // главы и возвращается «курьером» только на стыке глав (QA отчёт 3, П2-4).
    const courierT = showcase && !heroOnly ? showcase.courier : 0;
    courier = reduced ? courierT : damp(courier, courierT, 0.35, Math.min(0.1, dt));
    if (Math.abs(courier - courierT) > 0.002) animating = true;
    else courier = courierT;
    // Ушёл совсем — не рисуется (и не попадает в кадр витрины даже краем).
    const droneHidden = courier >= COURIER_HIDDEN;
    if (courier > 0) {
      const k = courier * courier * (3 - 2 * courier);
      p.y += 2.2 * k; // выше верхней кромки окна (NDC +1) с запасом на размер силуэта
      p.x += (p.x <= 0 ? -0.35 : 0.35) * k; // от зоны модели, к своему краю
      p.depth *= 1 + 0.9 * k; // и вдаль — мельче
    }
    const fit = aspectFit(aspect);
    const pos = ndcToView(p.x, p.y, p.depth, cfg.camera.fovDeg, aspect);
    posNode.position.set(pos.x, pos.y, pos.z);
    const heroW = flight.sample(heroMask);
    const s = Math.max(1e-4, p.scale * sizeMul * lerp(1, heroFit, heroW) * fit * lateScale);
    posNode.scale.setScalar(s);
    bankNode.rotation.z = -out.bankRoll * DEG;
    wingBankNode.rotation.z = out.bank * DEG;
    lastHover = out.hover;
    // «Близость»: видимый размер относительно табличного героя (вписывание общее и сокращается).
    const hero = currentKeys()[0] as Pose;
    lastProximity = proximityOf(
      apparentSize({ scale: p.scale * lateScale, depth: p.depth }),
      apparentSize(hero),
      CM.farRatio,
    );
    // Порядок ZXY (drone.config.json): yaw вокруг вертикали модели, затем pitch вокруг
    // горизонтали камеры (+ нос вниз / «вид сверху»), затем roll вокруг оси взгляда.
    attNode.rotation.set(p.pitch * DEG, p.yaw * DEG, -p.roll * DEG, 'ZXY');

    // Свет по секциям: множители и цветовая температура; направление солнца
    // постоянно — совпадает с фото. Фото (DOM) сцена не трогает вообще.
    sun.intensity = L.sunIntensity * flight.sample(sunMul, 'light');
    if (baseKelvin !== null) {
      const tint = kelvinTint(valueAt(out.lightU, kelvins), baseKelvin);
      sun.color.copy(sunBase).multiply(tintColor.setRGB(tint.r, tint.g, tint.b));
    }
    hemi.intensity = L.hemiIntensity * flight.sample(hemiMul, 'light');
    renderer.toneMappingExposure = L.exposure * flight.sample(expoMul, 'light');
    if (env) applyEnvLight(out.lightU, now);
    sun.position.copy(posNode.position).addScaledVector(sunDir, 6);
    sun.target.position.copy(posNode.position);
    rim.position.copy(posNode.position).addScaledVector(rimDir, 6);
    rim.target.position.copy(posNode.position);
    const ext = cfg.normalizeRadius * s * 1.3;
    const shCam = sun.shadow.camera;
    if (shCam.right !== ext) {
      shCam.left = -ext;
      shCam.right = ext;
      shCam.top = ext;
      shCam.bottom = -ext;
      shCam.updateProjectionMatrix();
    }

    // Винты: только в обычном режиме. Подъёмные крутятся при висении и
    // останавливаются (паркуются вдоль балки) в марше; маршевый — наоборот.
    const sdt = Math.min(0.1, dt);
    const h = out.hover;
    const liftT = reduced ? 0 : lerp(F.spin.cruiseLift, F.spin.hoverLift, h);
    const cruiseT = reduced ? 0 : lerp(F.spin.cruiseCruise, F.spin.hoverCruise, h);
    if (reduced) {
      spinLift = 0;
      spinCruise = 0;
    } else if (!introStarted || out.introTime === 0) {
      spinLift = liftT; // первый кадр — без раскрутки с нуля
      spinCruise = cruiseT;
    } else {
      spinLift = damp(spinLift, liftT, F.spoolTau, sdt);
      spinCruise = damp(spinCruise, cruiseT, F.spoolTau, sdt);
    }
    const spooling = Math.abs(spinLift - liftT) > 0.01 || Math.abs(spinCruise - cruiseT) > 0.01;
    let spin = false;
    let parking = false;
    for (const pr of model.propellers) {
      const mul = pr.kind === 'lift' ? spinLift : spinCruise;
      const rot = pr.node.rotation;
      if (mul > 0.03 && pr.radPerSec !== 0) {
        spin = true;
        const a = rot[pr.axis] + pr.direction * pr.axisSign * pr.radPerSec * mul * sdt;
        rot[pr.axis] = a % (2 * Math.PI);
      } else if (!reduced && pr.park !== null) {
        const target = parkAngle(rot[pr.axis], pr.park, pr.parkPeriod);
        const a = damp(rot[pr.axis], target, 0.25, sdt);
        if (Math.abs(a - target) > 1e-3) parking = true;
        rot[pr.axis] = a;
      }
      for (const d of pr.blur) d.visible = mul > 0.35;
    }

    // Видимость на экране.
    const r = screenRadius(cfg.normalizeRadius * s, p.depth, cfg.camera.fovDeg, aspect);
    const onScreen = !droneHidden && !isOffscreen(p.x, p.y, r.rx, r.ry);
    if (env) feedEnvDrone(p.x, p.y, r.ry, onScreen && opacity > 0.05, dt);

    // Витрина: фаза главы, поза модели, якоря. Холст общий — пока модель в
    // кадре, прозрачность холста 1, а дрон при проявлениях просто скрыт/показан.
    const sc = showcase ? showcase.update(dt) : null;
    const scVisible = !!sc?.visible;
    posNode.visible = !droneHidden && (scVisible ? opacity > 0.5 : true);
    const opNum = scVisible ? 1 : Math.round(opacity * 1000) / 1000;
    const op = String(opNum);
    if (canvas.style.opacity !== op) canvas.style.opacity = op;
    // Солнце рисует этот холст, когда он непрозрачен; иначе (проявка дрона, перестановка
    // без движения) — купол фона в своём разрешении, чтобы диск не мигал вместе с дроном.
    if (sunLayer && env) {
      const host = opNum >= 0.99 && !contextLost;
      env.setSunHost(host);
      const was = sunLayer.mesh.visible;
      sunLayer.set(host ? env.sunFrame() : null, width, height, opNum);
      if (was !== sunLayer.mesh.visible) sunDirty = true;
      else if (!was) sunDirty = false; // диска на холсте нет и не было — кадр не нужен
    }
    // Фон под стоящей моделью не меняется на глаз — заморозить (экономия GPU);
    // пока модель в кадре и движется — фон реже (видеокарта отдана витрине).
    env?.setFrozen(!!sc?.covers && !reduced);
    // QA-6 №3: вне героя (крейсер, главы) фон — тоже по пределу витрины (low 15 к/с).
    env?.setMovingCap(scVisible || heroW < 0.02 ? SHOWCASE_BG_FPS[Q.tier] : null);

    // Переходные процессы требуют кадров всегда (даже за краем кадра),
    // непрерывные (висение, винты) — только пока дрон на экране.
    const transient =
      !out.settled ||
      flight.introActive ||
      lateFade >= 0 ||
      swap !== null ||
      animating ||
      spooling ||
      parking;
    const continuous = onScreen && (spin || (out.idle && !reduced));
    // Дрон или модель ушли из кадра — один чистый кадр, чтобы на холсте не остался
    // их след (QA-4 П2-1: в первой главе модель ещё грузилась, дрон улетел за край,
    // а холст держал его последний кадр).
    const plan = drawPlan({
      onScreen,
      wasOnScreen: lastOnScreen,
      transient,
      continuous,
      needsRender,
      scVisible,
      scWasVisible: showcaseWasVisible,
      scDirty: showcaseDirty,
      scAnimating: !!sc?.animating,
      sunDirty,
      // QA-6 №3: маленький дрон в крейсерских секциях (не герой, не витрина) — ≤ 30 к/с.
      droneCapped: heroW < 0.02 && !scVisible && !frameDue(now, lastDroneDraw, DRONE_CRUISE_FPS),
      droneCapAll: Q.tier === 'low',
    });
    if (plan.render) {
      lastDroneDraw = now;
      sunDirty = false;
      if (shadows && plan.drone) renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
      if (scVisible && showcase) {
        renderer.autoClear = false;
        renderer.clearDepth();
        showcase.render(renderer);
        renderer.autoClear = true;
      }
      needsRender = false;
      showcaseDirty = false;
      adaptResolution(dt, transient || continuous || scVisible);
      // v11: первая глава — сразу после первого кадра (файл по сети; разбор и шейдеры —
      // очередь в простое после влёта), дальше по одной все остальные.
      if (prefetchArmed && showcase) {
        prefetchArmed = false;
        const first = context.showcase?.[0]?.id;
        if (first) window.setTimeout(() => !destroyed && showcase.prefetch(first), 0);
      }
    }
    showcaseWasVisible = scVisible;
    lastOnScreen = onScreen;
    emitCallouts(computeCallouts(onScreen));
    if (showcase) {
      emitHotspots(showcase.hotspots());
      emitVisual(showcase.visual());
    }

    if (transient || continuous || !!sc?.animating) requestFrame();
    else last = 0; // покой: следующий кадр запросят прокрутка, указатель, resize
  }

  /** Кадр якорей витрины: событие scene:hotspots и подписчики — только при изменении. */
  function emitHotspots(f: HotspotsFrameV6): void {
    emitModelReady(f);
    const prev = lastHotspots;
    let changed =
      !prev ||
      prev.project !== f.project ||
      prev.ready !== f.ready ||
      prev.inFrame !== f.inFrame ||
      Math.abs(prev.explode - f.explode) > 0.004 ||
      prev.points.length !== f.points.length;
    if (!changed && prev) {
      for (let i = 0; i < f.points.length; i++) {
        const a = f.points[i];
        const b = prev.points[i];
        if (
          !a ||
          !b ||
          a.id !== b.id ||
          Math.abs(a.x - b.x) > 0.5 ||
          Math.abs(a.y - b.y) > 0.5 ||
          Math.abs(a.opacity - b.opacity) > 0.01 ||
          a.hidden !== b.hidden
        ) {
          changed = true;
          break;
        }
      }
    }
    if (!changed) return;
    lastHotspots = f;
    container.dispatchEvent(new CustomEvent(HOTSPOTS_EVENT, { detail: f, bubbles: true }));
    for (const cb of hotspotListeners) cb(f);
  }

  /** v11: scene:chapter-visual {id, state} — при WebGL в главе всегда 3D (облако → проявление → модель). */
  function emitVisual(d: ChapterVisualDetail): void {
    if (lastVisual && lastVisual.id === d.id && lastVisual.state === d.state) return;
    lastVisual = d;
    container.dispatchEvent(new CustomEvent(CHAPTER_VISUAL_EVENT, { detail: d, bubbles: true }));
  }

  /**
   * «Модель в кадре главы» (v6): событие scene:model-ready при смене главы,
   * готовности или прилёта — страница гасит постер только после прилёта модели.
   */
  function emitModelReady(f: HotspotsFrameV6): void {
    const d: ModelReadyDetail = { id: f.project, ready: f.ready, inFrame: f.ready && f.inFrame };
    const p = lastModelReady;
    if (p && p.id === d.id && p.ready === d.ready && p.inFrame === d.inFrame) return;
    lastModelReady = d;
    container.dispatchEvent(new CustomEvent(MODEL_READY_EVENT, { detail: d, bubbles: true }));
  }

  /**
   * Свет дрона из пресета фона: ключ (солнце/луна), полусфера, контровой;
   * множители секций из drone.config.json сохраняются. Отражения (PMREM)
   * пересобираются при смене пресета или сдвиге на треть секции (≥ 0,4 с).
   */
  function applyEnvLight(u: number, now: number): void {
    if (!env) return;
    const l = env.lightingAt(u);
    sunDir.set(l.keyDir[0], l.keyDir[1], l.keyDir[2]);
    sun.color.setRGB(l.keyColor[0], l.keyColor[1], l.keyColor[2]);
    sun.intensity = L.sunIntensity * l.keyIntensity * flight.sample(sunMul, 'light');
    hemi.color.setRGB(l.hemiSky[0], l.hemiSky[1], l.hemiSky[2]);
    hemi.groundColor.setRGB(l.hemiGround[0], l.hemiGround[1], l.hemiGround[2]);
    hemi.intensity = L.hemiIntensity * l.hemiIntensity * flight.sample(hemiMul, 'light');
    rimDir.set(l.rimDir[0], l.rimDir[1], l.rimDir[2]);
    rim.color.setRGB(l.rimColor[0], l.rimColor[1], l.rimColor[2]);
    rim.intensity = l.rimIntensity;
    // Пересборка отражений — только в покое (не во время прокрутки) и не чаще 0,4 с;
    // на слабых машинах — при сдвиге на полсекции. Материал и PMREM живут всё время (SkyEnvBaker).
    const step = Q.tier === 'low' ? 0.5 : 0.33;
    const stale = envMapPreset !== env.preset || Math.abs(u - envMapU) > step;
    // Дрон ушёл из кадра главы или за край — отражать нечего, PMREM не пересобирать;
    // пересборка — только после остановки прокрутки ≥ 0,6 с (QA-6 №3: не в кадрах прокрутки).
    if (
      stale &&
      courier < 0.5 &&
      lastOnScreen &&
      now - envMapAt > 400 &&
      now - lastScrollAt > PMREM_QUIET_MS
    ) {
      const next = bake(u);
      envTex.dispose();
      envTex = next;
      scene.environment = envTex;
      envMapU = u;
      envMapPreset = env.preset;
      envMapAt = now;
    }
  }

  /** Пресет flow: центр, радиус и скорость дрона на экране — для линий тока. */
  let envDronePrev: { x: number; y: number } | null = null;
  let envDroneSpeed = 0;
  function feedEnvDrone(nx: number, ny: number, ry: number, visible: boolean, dt: number): void {
    if (!env || env.def.features.flow !== true) return;
    if (!visible) {
      env.setDrone(null);
      envDronePrev = null;
      return;
    }
    const x = ((nx + 1) / 2) * width;
    const y = ((1 - ny) / 2) * height;
    if (envDronePrev && dt > 0) {
      const v = Math.hypot(x - envDronePrev.x, y - envDronePrev.y) / dt / width;
      envDroneSpeed = damp(envDroneSpeed, v, 0.25, Math.min(0.1, dt));
    }
    envDronePrev = { x, y };
    env.setDrone({ x, y, radius: (ry * height) / 2, speed: envDroneSpeed });
  }

  /** Регулятор разрешения холста: медиана кадров при анимации → pixelRatio в пределах профиля. */
  function adaptResolution(dt: number, animating: boolean): void {
    if (!animating) {
      prGov.reset();
      return;
    }
    const next = prGov.push(dt * 1000);
    if (next !== null && next !== pixelRatio) {
      pixelRatio = next;
      renderer.setPixelRatio(pixelRatio);
      renderer.setSize(width, height, false);
      needsRender = true;
    }
  }

  /* ---------- слушатели ---------- */
  const ac = new AbortController();
  const opts = { signal: ac.signal, passive: true } as const;

  const onResize = () => {
    measure();
    const m = isMobile();
    if (m !== mobileMode) {
      mobileMode = m;
      flight.setKeys(m ? mobileKeys : desktopKeys);
    }
    requestFrame();
  };
  // Шрифт имени догрузился — его прямоугольник изменился: вписать героя заново.
  document.fonts?.ready.then(() => {
    if (!destroyed) onResize();
  });
  window.addEventListener('resize', onResize, opts);
  const ro = new ResizeObserver(() => onResize());
  ro.observe(container);
  ro.observe(document.body);

  const onScroll = () => {
    lastScrollAt = performance.now();
    requestFrame();
  };
  window.addEventListener('scroll', onScroll, opts);

  if (finePointer) {
    window.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        pointer = { x: (e.clientX / width) * 2 - 1, y: (e.clientY / height) * 2 - 1 };
        if (flight.section === 0) requestFrame(); // реакция только в герое
      },
      opts,
    );
  }

  document.addEventListener(
    'visibilitychange',
    () => {
      docVisible = document.visibilityState === 'visible';
      if (!docVisible) {
        // Влёт не продолжается после возвращения — доводится до конечной позы.
        flight.finishIntro();
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        last = 0;
      } else requestFrame();
    },
    { signal: ac.signal },
  );

  canvas.addEventListener(
    'webglcontextlost',
    () => {
      contextLost = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      canvas.style.opacity = '0';
      container.dispatchEvent(new CustomEvent(LOST_EVENT, { bubbles: true }));
    },
    { signal: ac.signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      contextLost = false;
      needsRender = true;
      last = 0;
      requestFrame();
    },
    { signal: ac.signal },
  );

  signal.addEventListener('abort', () => handle.destroy(), { once: true, signal: ac.signal });

  /* ---------- handle ---------- */
  const handle: SceneHandleExt = {
    get modelKind() {
      return model.kind;
    },
    get environment() {
      return env?.preset ?? null;
    },
    setEnvironment(preset) {
      env?.setPreset(preset);
      // Новый пресет применяется через ~0,3 с (кроссфейд) — свет и отражения догонят.
      window.setTimeout(() => {
        needsRender = true;
        requestFrame();
      }, 320);
    },
    setTheme(theme) {
      env?.setTheme(theme);
      // Свет дрона и отражения догоняют новую атмосферу (onChange фона) — кадр сразу.
      needsRender = true;
      requestFrame();
    },
    setSection(id) {
      activeId = id;
      requestFrame();
    },
    setProgress(p) {
      progress = Number.isFinite(p) ? clamp01(p) : null;
      requestFrame();
    },
    setLanguage(next) {
      if (next === lang) return;
      lang = next;
      showcase?.setLang(next);
      lastCallouts = null; // перевыпустить кадр выносок с новыми подписями
      emitCallouts(computeCallouts(lastOnScreen));
      requestFrame();
    },
    setVisible(visible) {
      apiVisible = visible;
      env?.setVisible(visible);
      if (!visible) {
        flight.finishIntro();
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
        last = 0;
      } else requestFrame();
    },
    setMotionPaused(paused) {
      motionPaused = paused;
      env?.setReduced(paused);
      showcase?.setReduced(paused);
      showcaseDirty = true;
      flight.reduced = isReduced();
      if (isReduced()) flight.finishIntro();
      needsRender = true;
      requestFrame();
    },
    playIntro() {
      introRequested = true;
      requestFrame();
    },
    onCallouts(cb) {
      calloutListeners.add(cb);
      if (lastCallouts) cb(lastCallouts);
      return () => calloutListeners.delete(cb);
    },
    getCallouts() {
      return lastCallouts;
    },
    setHeroZone(rect) {
      apiZone =
        rect && Number.isFinite(rect.x + rect.y + rect.width + rect.height) && rect.width > 0
          ? rect
          : null;
      refit();
      needsRender = true;
      requestFrame();
    },
    setAvoidRects(rects) {
      apiAvoid = (rects ?? []).filter(
        (r) => Number.isFinite(r.x + r.y + r.width + r.height) && r.width > 0 && r.height > 0,
      );
      refit();
      needsRender = true;
      requestFrame();
    },
    get quality() {
      return Q.tier;
    },
    getAltitude() {
      return altitude();
    },
    showProject(id, p) {
      if (!showcase) return;
      const prev = showcase.current;
      showcase.show(id, p);
      if (showcase.current !== prev) showcase.resize(width, height, measureShowcaseZone(showcase.current));
      showcaseDirty = true;
      requestFrame();
    },
    setExploded(id, exploded) {
      showcase?.setExploded(id, exploded);
    },
    onHotspots(cb) {
      hotspotListeners.add(cb);
      if (lastHotspots) cb(lastHotspots);
      return () => hotspotListeners.delete(cb);
    },
    prefetchProject(id) {
      showcase?.prefetch(id);
    },
    async renderPoster(id, state) {
      const p = context.showcase?.find((x) => x.id === id);
      if (!p) return null;
      try {
        // Постеры — отдельный чанк: нужен только в мягком режиме и без модели.
        const { renderProjectPoster } = await import('./poster.ts');
        return await renderProjectPoster({
          url: p.model,
          manifest: context.showcaseManifest,
          manifestKey: p.manifestKey,
          state,
          as: 'blob',
        });
      } catch (err) {
        console.warn(`[scene] постер «${id}» не нарисован`, err);
        return null;
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ac.abort();
      ro.disconnect();
      calloutListeners.clear();
      hotspotListeners.clear();
      offAlt?.();
      showcase?.dispose();
      hud?.destroy();
      model.dispose();
      sunLayer?.dispose();
      envTex.dispose();
      disposeEnv();
      sun.shadow.map?.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
    },
  };

  // Высота «полёта» и фаза неба для HUD страницы (рейка): по изменению атмосферы фона.
  let lastAlt: AltitudeDetail | null = null;
  /** Последняя «ночная» секция (солнце ≤ −35°): после неё сумерки — рассвет, до неё — закат. */
  const nightEnd = (() => {
    if (!env) return -1;
    let last = -1;
    for (let i = 0; i < pageSections.length; i++) if (env.atmosphereAt(i).sunElevation <= -35) last = i;
    return last;
  })();
  function altitude(): AltitudeDetail | null {
    if (!env) return null;
    const a = env.atmosphereAt();
    const phase: AltitudeDetail['phase'] =
      a.sunElevation > -4
        ? 'day'
        : a.sunElevation <= -35
          ? 'night'
          : nightEnd >= 0 && env.u > nightEnd
            ? 'dawn'
            : 'dusk';
    return { altitudeKm: Math.round(a.altitudeKm * 10) / 10, sunElevation: a.sunElevation, phase };
  }
  const emitAltitude = () => {
    const d = altitude();
    if (!d) return;
    if (lastAlt && Math.abs(lastAlt.altitudeKm - d.altitudeKm) < 0.05 && lastAlt.phase === d.phase) return;
    lastAlt = d;
    container.dispatchEvent(new CustomEvent(ALTITUDE_EVENT, { detail: d, bubbles: true }));
  };
  const offAlt = env?.onChange(emitAltitude);
  emitAltitude();

  // Первая глава витрины — после первого кадра героя (frame → prefetchArmed), v11.

  // Отладка: ?debug=fps — HUD частоты и ручек качества (в продакшен-интерфейс не входит).
  if (hud) {
    const gpu = detectGpu();
    hud.add('сцена', () => ({
      класс: `${Q.tier}${new URLSearchParams(location.search).has('quality') ? ' (?quality)' : ''}`,
      gpu: gpu.renderer.replace(/^ANGLE \(|\)$/g, '').slice(0, 34) || '—',
      dpr: `${pixelRatio.toFixed(2)} (${Q.droneDpr.min}…${Q.droneDpr.max})`,
      'вызовов': renderer.info.render.calls,
      'треуг.': renderer.info.render.triangles,
      'тени': shadows ? 'да' : 'нет',
      'движение': motionPaused ? 'soft' : 'full',
    }));
    if (env) hud.add('фон', () => ({ ...env.stats() }));
    if (showcase) hud.add('витрина', () => showcase.debug());
  }

  // Активная секция на старте — ближайшая к линии чтения.
  activeId = resolved[sectionIndexAt(scrollY() + height / 2, ranges)]?.id ?? null;
  requestFrame();
  return handle;
};

/** v13: тема страницы из html[data-theme] (ставит скрипт в <head>); нет — по секциям. */
function pageTheme(): 'light' | 'dark' | null {
  const t = typeof document === 'undefined' ? null : document.documentElement.dataset.theme;
  return t === 'light' || t === 'dark' ? t : null;
}
