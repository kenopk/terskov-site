/**
 * Фон «из будущего» на WebGL: отдельный холст за текстом страницы (слой
 * неба, z sky). Пресет выбирается `drone.config.json → environment.preset`.
 * Атмосфера меняется по секциям, лёгкий параллакс от мыши и прокрутки,
 * низкое разрешение прохода с апскейлом браузером, пауза в скрытой вкладке.
 * Без WebGL — CSS-градиент того же пресета (fallback.ts).
 *
 * Своя прокрутка: окружение само меряет секции страницы (как сцена дрона),
 * поэтому работает и без дрона (телефоны, reduced-motion) — см. README.
 */
import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  PlaneGeometry,
  Vector2,
  Vector4,
  Mesh,
  PerspectiveCamera,
  Points,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  WebGLRenderer,
  type IUniform,
} from 'three';
import {
  atmosphereAt,
  readEnvironmentConfig,
  sectionAtmospheres,
  type Atmosphere,
  type PresetDef,
  type PresetId,
  type SkyTheme,
} from './presets.ts';
import { encodeSrgb, skyUniforms } from './sky-model.ts';
import { featureDefines, makeSkyUniforms, writeSky, type U } from './uniforms.ts';
import { MOON_DIR } from './terrain-model.ts';
import { droneLighting, type DroneLighting } from './lighting.ts';
import { applyEnvFallback } from './fallback.ts';
import { placeSun, sameSunFrame, sunDiscLook, sunFrame, type SunFrame } from './sun-sprite.ts';

/** Флаг замера ?nosun (ставит каркас в html[data-perf], src/lib/debug-flags.ts). */
const noSunFlag = (): boolean =>
  typeof document !== 'undefined' &&
  (document.documentElement.dataset.perf ?? '').split(' ').includes('nosun');
import { Governor, frameDue, QUALITY, type Quality } from '../perf.ts';
import {
  DOME_FRAG,
  DOME_VERT,
  ECHELON_FRAG,
  FLOW_FRAG,
  SCREEN_VERT,
  PARTICLE_FRAG,
  PARTICLE_VERT,
  TERRAIN_FRAG,
  TERRAIN_VERT,
} from './glsl.ts';

export * from './presets.ts';
export { droneLighting, type DroneLighting } from './lighting.ts';
export { applyEnvFallback, fallbackCss } from './fallback.ts';
export { createSkyEnvMap, SkyEnvBaker } from './envmap.ts';
export { featureDefines, makeSkyUniforms, writeSky } from './uniforms.ts';

export const ENV_LOST_EVENT = 'scene:env-lost';
export const ENV_READY_EVENT = 'scene:env-ready';

export interface EnvSection {
  id: string;
  element: HTMLElement;
}

export interface EnvironmentOptions {
  /** Блок environment из drone.config.json (или undefined → пресет по умолчанию). */
  rawEnv: unknown;
  /** Подменить пресет (демо, ?env=). */
  forcePreset?: string;
  /** Секции страницы по порядку; без них — атмосфера первой секции пресета. */
  sections?: readonly EnvSection[];
  signal?: AbortSignal;
  /** Прятать DOM-фото фона (.stage__layer) после первого кадра. По умолчанию true. */
  hidePhotoLayers?: boolean;
  /** Кривая перехода атмосферы между секциями (motion: glide). По умолчанию линейно. */
  ease?: (t: number) => number;
  /** Профиль качества машины (src/scene/perf.ts); по умолчанию mid. */
  quality?: Quality;
  /**
   * v13: тема страницы (html[data-theme]) — время суток неба одно на всю страницу
   * (presets.ts → themes). null — время суток по секциям (как до ТЗ v3).
   */
  theme?: SkyTheme | null;
}

/** Дрон на экране для пресета flow: центр и радиус силуэта, CSS px; скорость, ширин экрана/с. */
export interface DroneOnScreen {
  x: number;
  y: number;
  radius: number;
  speed: number;
}

export interface EnvironmentHandle {
  readonly preset: PresetId;
  readonly def: PresetDef;
  readonly canvas: HTMLCanvasElement;
  /** Текущая (сглаженная) координата секций. */
  readonly u: number;
  /** Атмосфера в координате u (по умолчанию — текущей). */
  atmosphereAt(u?: number): Atmosphere;
  /** Свет дрона из пресета в координате u (по умолчанию — текущей). */
  lightingAt(u?: number): DroneLighting;
  /** Сменить пресет без пересоздания холста (кроссфейд 0,5 с). */
  setPreset(id: string): void;
  /** v13: тема страницы — дневное или ночное небо при той же высоте; null — по секциям. */
  setTheme(theme: SkyTheme | null): void;
  /** Ведущая координата секций снаружи (null — своя, по прокрутке). */
  setSectionCoordinate(u: number | null): void;
  /** Положение дрона для линий тока (пресет flow); null — дрона нет (поток без тела). */
  setDrone(d: DroneOnScreen | null): void;
  setReduced(reduced: boolean): void;
  setVisible(visible: boolean): void;
  /** Подписка на смену атмосферы (сцена дрона перестраивает отражения). */
  onChange(cb: () => void): () => void;
  /**
   * Заморозить фон: кадры не рисуются (холст держит последний), пока витрина
   * закрывает фон или он не меняется. Resize всё равно перерисует один кадр.
   */
  setFrozen(frozen: boolean): void;
  /**
   * Предел частоты фона в движении, к/с (null — по профилю): пока модель витрины
   * в кадре, видеокарта нужнее ей (QA-4 П2-6).
   */
  setMovingCap(fps: number | null): void;
  /**
   * v10: кадр диска солнца для холста дрона (CSS px окна); null — рисовать нечего
   * (ночь, за кромкой, пресет без физического неба, холст фона скрыт, ?nosun).
   */
  sunFrame(): SunFrame | null;
  /** Подписка на смену кадра солнца (холсту дрона нужен кадр). */
  onSun(cb: () => void): () => void;
  /** Холст дрона рисует диск (true) — купол его не рисует; false — диск в куполе (низкое разрешение). */
  setSunHost(drawing: boolean): void;
  /** Отладка (HUD ?debug=fps): CPU кадра, мс; масштаб прохода; к/с отрисовки; заморозка. */
  stats(): EnvStats;
  destroy(): void;
}

export interface EnvStats {
  cpuMs: number;
  /** Доля разрешения прохода (× DPR). */
  scale: number;
  /** Средняя частота кадров страницы по интервалам rAF фона. */
  fps: number;
  /** Сколько кадров фона нарисовано за последнюю секунду. */
  renders: number;
  /** Предел частоты фона, к/с (в движении / в покое). */
  cap: string;
  frozen: boolean;
  preset: string;
}

function terrainGeometry(): BufferGeometry {
  const nx = 200;
  const nz = 140;
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  let o = 0;
  for (let j = 0; j <= nz; j++) {
    // Вершины гуще у камеры: z = 3 − 95·(j/nz)^1,7.
    const z = 3 - 95 * Math.pow(j / nz, 1.7);
    const half = Math.abs(z) * 1.25 + 10;
    for (let i = 0; i <= nx; i++) {
      pos[o++] = (i / nx) * 2 * half - half;
      pos[o++] = 0;
      pos[o++] = z;
    }
  }
  const idx = new Uint32Array(nx * nz * 6);
  o = 0;
  for (let j = 0; j < nz; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      const b = a + 1;
      const c = a + nx + 1;
      const d = c + 1;
      idx.set([a, c, b, b, c, d], o);
      o += 6;
    }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

function particleGeometry(count: number): BufferGeometry {
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  let s = 1234567;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (rnd() * 2 - 1) * 14;
    pos[i * 3 + 1] = 0.8 + rnd() * 6;
    pos[i * 3 + 2] = -34 + rnd() * 36;
    seed[i] = rnd();
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new BufferAttribute(seed, 1));
  return g;
}

const DEG = Math.PI / 180;
/**
 * Под текстом: множители звёзд и лучей (design-tokens.json → scene.textMask).
 * Лучи ×0,6 (было ×0,25): по замечанию владельца 21.12 лучи проходят за именем,
 * а не обрываются; маска мягкая (glsl.ts → shadeSky) и гаснет вместе с именем.
 */
const TEXT_MASK = { stars: 0, rays: 0.6 };
const damp = (a: number, b: number, tau: number, dt: number) =>
  tau <= 0 ? b : b + (a - b) * Math.exp(-dt / tau);

/**
 * Запустить фон в элементе mount (холст займёт его целиком). Возвращает null,
 * если окружение выключено (`preset: "none"`). Бросает, если нет WebGL —
 * тогда остаётся CSS-фолбэк, который ставится сразу при вызове.
 */
export function initEnvironment(
  mount: HTMLElement,
  opts: EnvironmentOptions,
): EnvironmentHandle | null {
  const html = document.documentElement;
  const sections = opts.sections ?? [];
  const firstId = sections[0]?.id ?? 'hero';
  let cfg = readEnvironmentConfig(opts.rawEnv, opts.forcePreset);
  // CSS-фолбэк сразу: виден, пока WebGL не нарисовал первый кадр, и если не нарисует.
  applyEnvFallback(html, opts.rawEnv, firstId, opts.forcePreset);
  if (!cfg.def) return null;
  let def: PresetDef = cfg.def;
  /** Высокое окно (высота > ширины): поправки portrait пресета (горизонт ниже). */
  let portrait = window.innerHeight > window.innerWidth;
  const ids = sections.map((s) => s.id);
  let theme: SkyTheme | null = opts.theme ?? null;
  let list = sectionAtmospheres(def, ids, portrait, theme);

  const renderer = new WebGLRenderer({
    antialias: false,
    alpha: false,
    depth: true,
    stencil: false,
    powerPreference: 'default',
    failIfMajorPerformanceCaveat: true,
  });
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
    transition: 'opacity 0.6s ease-out',
  } satisfies Partial<CSSStyleDeclaration>);
  mount.appendChild(canvas);

  const Q = opts.quality ?? QUALITY.mid;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  // Масштаб прохода: не выше разрешения пресета; регулятор опускает до Q.bgScale.min.
  const makeGov = () =>
    new Governor(Math.min(def.resolution, Q.bgScale.start), {
      budgetMs: 1000 / 45,
      downAfter: 20,
      upAfter: 300,
      downStep: 0.8,
      upStep: 1.12,
      min: Math.min(def.resolution, Q.bgScale.min),
      max: Math.min(def.resolution, Q.bgScale.max),
    });
  let gov = makeGov();
  let scale = gov.value;
  const applyScale = () => renderer.setPixelRatio(dpr * scale);
  applyScale();
  /** Предел частоты фона: в движении и в покое (не чаще 30 к/с). */
  let capOverride: number | null = null;
  const capMoving = () => Math.min(def.fps, Q.bgFps, 30, capOverride ?? 30);
  const capIdle = () => Math.min(def.fps, Q.bgIdleFps);

  const scene = new Scene();
  const camera = new PerspectiveCamera(def.fovDeg, 16 / 9, 0.05, 400);
  camera.rotation.order = 'YXZ';
  const uniforms = makeSkyUniforms();

  let dome: Mesh | null = null;
  let flowMesh: Mesh | null = null;
  let echelonMesh: Mesh | null = null;
  const echelonU: U = {
    uRes: { value: new Vector2(1, 1) },
    uTime: uniforms.uTime as IUniform,
    uAlt: { value: 0 },
    uScan: { value: 0.35 },
    uGrid: { value: 1 },
    uExposure: uniforms.uExposure as IUniform,
    uSun: { value: new Vector2() },
    uSunDir: uniforms.uSunDir as IUniform,
    uTint: uniforms.uTint as IUniform,
  };
  let terrain: Mesh | null = null;
  let drone: DroneOnScreen | null = null;
  const v3 = () => ({ value: new Vector3() });
  const flowU: U = {
    uRes: { value: new Vector2(1, 1) },
    uDpr: { value: 1 },
    uTime: uniforms.uTime as IUniform,
    uVel: { value: 0 },
    uLines: { value: 1 },
    uStars: { value: 1 },
    uBoot: { value: 1 },
    uDawn: { value: 0 },
    uHorizonY: { value: 0 },
    uSunX: { value: 0 },
    uDrone: { value: new Vector3() },
    uText: { value: new Vector4(-1e4, -1e4, -1e4, -1e4) },
    uPlate: { value: new Vector4(-1e4, -1e4, -1e4, -1e4) },
    uInk: v3(),
    uDusk: v3(),
    uEarth: v3(),
    uGlow: v3(),
    uFlow: v3(),
    uDawnCol: v3(),
    uTint: uniforms.uTint as IUniform,
  };
  let particles: Points | null = null;
  /**
   * Диск солнца (v10): купол с физическим небом публикует кадр, рисует его холст
   * дрона в полном разрешении (sun-layer.ts); пока тот не может — сам купол.
   */
  let sunOn = false;
  let sunHost = false;
  let sunCur: SunFrame | null = null;
  const sunListeners = new Set<() => void>();
  const sunView = new Vector3();
  function publishSun(f: SunFrame | null): void {
    if (sameSunFrame(f, sunCur)) return;
    sunCur = f;
    for (const cb of sunListeners) cb();
  }
  const terrainU: U = {
    uCamPos: { value: new Vector3() },
    uMoonDir: { value: new Vector3(MOON_DIR[0], MOON_DIR[1], MOON_DIR[2]) },
    uMoon: { value: 0 },
    uFog: { value: 0.04 },
    uLineColor: { value: new Vector3() },
    uLineOpacity: { value: 0 },
    uLineSpacing: { value: 0.5 },
    uTerrainGrid: { value: 0 },
  };
  const particleU: U = {
    uTime: uniforms.uTime as IUniform,
    uTravel: uniforms.uTravel as IUniform,
    uSize: { value: 40 },
    uColor: { value: new Vector3(0.7, 0.9, 1) },
    uAmount: { value: 0 },
  };

  function build(): void {
    for (const o of [dome, flowMesh, echelonMesh, terrain, particles]) {
      if (!o) continue;
      scene.remove(o);
      o.geometry.dispose();
      (o.material as ShaderMaterial).dispose();
    }
    dome = flowMesh = echelonMesh = terrain = particles = null;
    const defines = featureDefines(def, Q);
    // ?nosun (html[data-perf~='nosun']): диск только в шейдере купола, холст дрона его не рисует — для замера.
    sunOn = !noSunFlag() && !def.features.flow && !def.features.echelon && def.features.physicalSky;
    if (!sunOn) publishSun(null);
    camera.fov = def.fovDeg;
    camera.updateProjectionMatrix();
    if (def.features.flow) {
      flowMesh = new Mesh(
        new PlaneGeometry(2, 2),
        new ShaderMaterial({
          vertexShader: SCREEN_VERT,
          fragmentShader: FLOW_FRAG,
          uniforms: flowU,
          depthTest: false,
          depthWrite: false,
        }),
      );
      flowMesh.frustumCulled = false;
      scene.add(flowMesh);
      return;
    }
    if (def.features.echelon) {
      echelonMesh = new Mesh(
        new PlaneGeometry(2, 2),
        new ShaderMaterial({
          vertexShader: SCREEN_VERT,
          fragmentShader: ECHELON_FRAG,
          uniforms: echelonU,
          depthTest: false,
          depthWrite: false,
        }),
      );
      echelonMesh.frustumCulled = false;
      scene.add(echelonMesh);
      return;
    }
    dome = new Mesh(
      new SphereGeometry(1, 48, 24),
      new ShaderMaterial({
        vertexShader: DOME_VERT,
        fragmentShader: DOME_FRAG,
        uniforms,
        // Диск солнца рисует холст дрона в полном разрешении (uSunDisc = 0), не проход 0,35.
        defines: sunOn ? { ...defines, SUN_DISC_UNIFORM: '' } : defines,
        side: BackSide,
        depthTest: false,
        depthWrite: false,
      }),
    );
    dome.frustumCulled = false;
    dome.renderOrder = -1;
    scene.add(dome);
    if (def.features.terrain) {
      terrain = new Mesh(
        terrainGeometry(),
        new ShaderMaterial({
          vertexShader: TERRAIN_VERT,
          fragmentShader: TERRAIN_FRAG,
          uniforms: { ...uniforms, ...terrainU },
          defines,
        }),
      );
      terrain.frustumCulled = false;
      scene.add(terrain);
    }
    if (def.features.particles) {
      particles = new Points(
        particleGeometry(360),
        new ShaderMaterial({
          vertexShader: PARTICLE_VERT,
          fragmentShader: PARTICLE_FRAG,
          uniforms: particleU,
          transparent: true,
          depthWrite: false,
          blending: AdditiveBlending,
        }),
      );
      particles.frustumCulled = false;
      scene.add(particles);
    }
  }
  build();

  /* ---------- состояние ---------- */
  const reducedMq = matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = matchMedia('(pointer: fine)').matches;
  let reduced = reducedMq.matches;
  /** Режим страницы (setReduced): главнее системной настройки — посетитель мог выбрать «полные». */
  let reducedApi: boolean | null = null;
  let docVisible = document.visibilityState === 'visible';
  let apiVisible = true;
  let destroyed = false;
  let lost = false;
  let raf = 0;
  let last = 0;
  let time = 0;
  let travelTime = 0;
  let lastRender = -1;
  let needsRender = true;
  let shown = false;
  let centers: number[] = [];
  let external: number | null = null;
  let uSmooth = 0;
  let ptr = { x: 0, y: 0 };
  let ptrT = { x: 0, y: 0 };
  let width = 1;
  let height = 1;
  let sized = false;
  let cpuAvg = 0;
  let frameAvg = 1000 / 60;
  let frozen = false;
  let renderStamps: number[] = [];
  const listeners = new Set<() => void>();
  let lastNotifyU = -1;
  const hidden: HTMLElement[] = [];

  const isReduced = () => reducedApi ?? reduced;

  function measure(): void {
    const w = Math.max(1, mount.clientWidth || window.innerWidth);
    const h = Math.max(1, mount.clientHeight || window.innerHeight);
    // Холст — только при смене размера (присвоение canvas.width стирает буфер).
    if (w !== width || h !== height || !sized) {
      width = w;
      height = h;
      sized = true;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    textDoc = null;
    if (height > width !== portrait) {
      portrait = height > width;
      list = sectionAtmospheres(def, ids, portrait, theme);
    }
    const sy = window.scrollY;
    centers = sections.map((s) => {
      const r = s.element.getBoundingClientRect();
      return r.top + sy + r.height / 2;
    });
    needsRender = true;
  }

  /** Координата секций по прокрутке: линейно между центрами секций. */
  function scrollU(): number {
    if (centers.length < 2) return 0;
    const line = window.scrollY + window.innerHeight / 2;
    if (line <= (centers[0] as number)) return 0;
    for (let i = 0; i < centers.length - 1; i++) {
      const a = centers[i] as number;
      const b = centers[i + 1] as number;
      if (line <= b) return i + (line - a) / Math.max(1, b - a);
    }
    return centers.length - 1;
  }

  function hidePhotos(): void {
    if (opts.hidePhotoLayers === false || hidden.length) return;
    document.querySelectorAll<HTMLElement>('.stage__layer').forEach((el) => {
      if (el.style.visibility === 'hidden') return;
      el.style.visibility = 'hidden';
      hidden.push(el);
    });
  }
  function restorePhotos(): void {
    for (const el of hidden) el.style.visibility = '';
    hidden.length = 0;
  }

  function frame(now: number): void {
    raf = 0;
    if (destroyed || lost || !docVisible || !apiVisible) return;
    const t0 = performance.now();
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60;
    last = now;
    const red = isReduced();
    if (!red) {
      time += dt;
      travelTime += dt;
    }
    const target = external ?? scrollU();
    const prevU = uSmooth;
    uSmooth = red ? target : damp(uSmooth, target, 0.25, dt);
    ptr = {
      x: red ? 0 : damp(ptr.x, ptrT.x, 0.6, dt),
      y: red ? 0 : damp(ptr.y, ptrT.y, 0.6, dt),
    };
    const moving =
      Math.abs(uSmooth - target) > 1e-4 ||
      Math.abs(uSmooth - prevU) > 1e-5 ||
      Math.abs(ptr.x - ptrT.x) > 1e-3 ||
      Math.abs(ptr.y - ptrT.y) > 1e-3;

    // Частота: при движении не чаще capMoving (≤ 30 к/с), в покое — capIdle; без движения
    // (reduced) — только по изменению; заморожен — только после resize (needsRender).
    const due = frozen
      ? needsRender
      : red
        ? needsRender || (moving && frameDue(now, lastRender, capMoving()))
        : needsRender || frameDue(now, lastRender, moving ? capMoving() : capIdle());
    if (due) {
      const a = atmosphereAt(list, uSmooth, opts.ease);
      const sky = skyUniforms(def, a);
      writeSky(uniforms, sky);
      (uniforms.uTime as IUniform).value = time;
      const scrollTravel = red ? 0 : (window.scrollY / Math.max(1, window.innerHeight)) * def.scrollTravel;
      const travel = a.travelSpeed * travelTime + scrollTravel;
      (uniforms.uTravel as IUniform).value = travel;
      const sway = red ? 0 : Math.sin(time * 0.11) * 0.35;
      const pitch = a.pitch + ptr.y * def.pointerDeg.y + (red ? 0 : Math.sin(time * 0.07) * 0.15);
      const yaw = a.yaw + ptr.x * def.pointerDeg.x + sway;
      camera.position.set(0, def.features.terrain || def.features.grid ? def.cameraHeight : 0, 0);
      camera.rotation.set(pitch * DEG, -yaw * DEG, 0, 'YXZ');
      camera.updateMatrixWorld();
      dome?.position.copy(camera.position);
      if (terrain) {
        (terrainU.uCamPos?.value as Vector3).copy(camera.position);
        (terrainU.uMoon as IUniform).value = a.moon;
        (terrainU.uFog as IUniform).value = a.fogDensity;
        (terrainU.uLineColor?.value as Vector3).set(...a.lineColor);
        (terrainU.uLineOpacity as IUniform).value = a.lineOpacity;
        (terrainU.uLineSpacing as IUniform).value = a.lineSpacing;
        (terrainU.uTerrainGrid as IUniform).value = a.gridOpacity;
      }
      if (particles) {
        (particleU.uAmount as IUniform).value = a.particles;
        (particleU.uColor?.value as Vector3).set(...a.lineColor);
        (particleU.uSize as IUniform).value = 34 * dpr * scale;
      }
      if (flowMesh) writeFlow(a, yaw);
      if (dome) writeTextMask();
      if (sunOn && dome) {
        // Кадр солнца для холста дрона: без записи в DOM (QA-6: DOM-слой стоил ~10 к/с).
        sunView.set(sky.sunDir[0], sky.sunDir[1], sky.sunDir[2]).transformDirection(camera.matrixWorldInverse);
        const P = camera.projectionMatrix.elements;
        publishSun(
          canvas.style.opacity !== '0'
            ? sunFrame(
                sunDiscLook(sky),
                placeSun([sunView.x, sunView.y, sunView.z], P[0] as number, P[5] as number, width, height),
              )
            : null,
        );
        (uniforms.uSunDisc as IUniform).value = sunHost ? 0 : 1;
      }
      if (echelonMesh) {
        const buf = renderer.getDrawingBufferSize(new Vector2());
        (echelonU.uRes?.value as Vector2).copy(buf);
        (echelonU.uAlt as IUniform).value = a.alt;
        (echelonU.uGrid as IUniform).value = a.gridOpacity;
        // Волна лидара: пробег 0 → 1 за 2,8 с, затем пауза до 7 с (в покое — стоит на 0,35).
        (echelonU.uScan as IUniform).value = red ? 0.35 : Math.min(1, (time % 7) / 2.8);
        (echelonU.uSun?.value as Vector2).set(ptr.x * def.pointerDeg.x, ptr.y * def.pointerDeg.y);
      }
      renderer.render(scene, camera);
      lastRender = now;
      needsRender = false;
      renderStamps.push(now);
      if (renderStamps.length > 90) renderStamps = renderStamps.slice(-60);
      if (!shown) {
        shown = true;
        canvas.style.opacity = '1';
        needsRender = true;
        // Фото уходит, когда холст уже непрозрачен.
        window.setTimeout(() => {
          if (!destroyed && !lost) hidePhotos();
        }, 650);
        html.dataset.sceneEnvState = 'webgl';
        mount.dispatchEvent(new CustomEvent(ENV_READY_EVENT, { bubbles: true, detail: { preset: def.id } }));
      }
      if (Math.abs(uSmooth - lastNotifyU) > 0.02) {
        lastNotifyU = uSmooth;
        for (const cb of listeners) cb();
      }
      const cpu = performance.now() - t0;
      cpuAvg = cpuAvg * 0.95 + cpu * 0.05;
    }
    adapt(dt, moving);
    // Кадры нужны, пока что-то меняется; в покое без анимации (reduced, заморозка) — нет.
    const idleAnim = !red && !frozen && capIdle() > 0;
    if (idleAnim || moving || needsRender) raf = requestAnimationFrame(frame);
    else last = 0;
  }

  const rectOf = (sel: string, out: Vector4) => {
    const el = document.querySelector<HTMLElement>(sel);
    const r = el?.getBoundingClientRect();
    if (r && r.width > 0) out.set(r.left, r.top, r.right, r.bottom);
    else out.set(-1e4, -1e4, -1e4, -1e4);
  };
  const enc3 = (u: IUniform, c: readonly number[]) =>
    (u.value as Vector3).set(
      encodeSrgb(c[0] as number),
      encodeSrgb(c[1] as number),
      encodeSrgb(c[2] as number),
    );

  /**
   * Маска текста для купола: прямоугольник имени ([data-env-text]) в px буфера —
   * под ним звёзды гаснут, лучи ×0,25 (дизайнер Б: textMask, контраст имени).
   */
  const textRect = new Vector4();
  /**
   * Прямоугольник имени в координатах документа (по последнему чтению; сброс при
   * resize). DOM читается не чаще раза в TEXT_READ_MS: между чтениями прямоугольник
   * в окне = документный − scrollY (без getBoundingClientRect в кадре фона).
   */
  let textDoc: { left: number; right: number; top: number; bottom: number; at: number } | null =
    null;
  let textMissAt = -1e9;
  const TEXT_READ_MS = 400;
  const bufSize = new Vector2();
  const nameEl =
    typeof document === 'undefined' ? null : document.querySelector<HTMLElement>('.hero__name');
  function writeTextMask(): void {
    const u = uniforms.uTextRect?.value as Vector4 | undefined;
    if (!u) return;
    const top = window.scrollY;
    const now = performance.now();
    // Имя далеко от окна (главы, контакты) — не читать DOM: getBoundingClientRect
    // в кадре прокрутки заставляет браузер пересчитать раскладку (QA-4 П2-6).
    if (textDoc && (textDoc.bottom - top < -height || textDoc.top - top > 2 * height)) {
      u.set(-1e4, -1e4, -1e4, -1e4);
      return;
    }
    if (!textDoc && now - textMissAt < TEXT_READ_MS) {
      u.set(-1e4, -1e4, -1e4, -1e4);
      return;
    }
    if (!textDoc || now - textDoc.at > TEXT_READ_MS) {
      rectOf('[data-env-text]', textRect);
      if (textRect.x < -9e3) {
        textDoc = null;
        textMissAt = now;
        u.set(-1e4, -1e4, -1e4, -1e4);
        return;
      }
      textDoc = { left: textRect.x, right: textRect.z, top: textRect.y + top, bottom: textRect.w + top, at: now };
    }
    textRect.set(textDoc.left, textDoc.top - top, textDoc.right, textDoc.bottom - top);
    renderer.getDrawingBufferSize(bufSize);
    const sx = bufSize.x / width;
    const sy = bufSize.y / height;
    // DOM: верх = y0; буфер: y снизу.
    u.set(textRect.x * sx, (height - textRect.w) * sy, textRect.z * sx, (height - textRect.y) * sy);
    // Имя уходит вверх и гаснет при прокрутке героя (src/motion/parallax.ts), а коробка
    // [data-env-text] стоит на месте: маска ослабевает вместе с именем, иначе на небе
    // остаётся «пустой» прямоугольник без лучей. Чтение inline-стиля — без раскладки.
    const op = nameEl?.style.opacity ? parseFloat(nameEl.style.opacity) : 1;
    const a = Number.isFinite(op) ? Math.min(1, Math.max(0, op)) : 1;
    (uniforms.uTextMask?.value as Vector2 | undefined)?.set(
      1 - (1 - TEXT_MASK.stars) * a,
      1 - (1 - TEXT_MASK.rays) * a,
    );
  }

  /** Uniform-ы пресета flow: цвета атмосферы (в sRGB, как в эталоне Б), дрон, маски текста. */
  function writeFlow(a: Atmosphere, yaw: number): void {
    (flowU.uRes?.value as Vector2).set(width, height);
    (flowU.uDpr as IUniform).value = dpr * scale;
    (flowU.uLines as IUniform).value = a.flow;
    (flowU.uStars as IUniform).value = a.stars;
    (flowU.uDawn as IUniform).value = a.dawn;
    (flowU.uHorizonY as IUniform).value = (a.horizonY > 0 ? a.horizonY : 0.88) * height;
    const hfov = 2 * Math.atan(Math.tan((def.fovDeg * DEG) / 2) * (width / height));
    (flowU.uSunX as IUniform).value = width * (0.5 + ((a.sunAzimuth - yaw) * DEG) / hfov);
    const d = drone ?? { x: width * 0.72, y: height * 0.52, radius: 0, speed: 0 };
    (flowU.uDrone?.value as Vector3).set(d.x, d.y, 0.62 * d.radius);
    (flowU.uVel as IUniform).value = isReduced() ? 0 : Math.min(1.5, d.speed);
    rectOf('[data-env-text], [data-scene-avoid]', flowU.uText?.value as Vector4);
    rectOf('[data-env-plate]', flowU.uPlate?.value as Vector4);
    enc3(flowU.uInk as IUniform, a.zenith);
    enc3(flowU.uDusk as IUniform, a.horizon);
    enc3(flowU.uEarth as IUniform, a.ground);
    enc3(flowU.uGlow as IUniform, a.limbColor.map((c) => c * a.limbGlow));
    enc3(flowU.uFlow as IUniform, a.lineColor);
    enc3(flowU.uDawnCol as IUniform, a.raysColor);
  }

  /**
   * Тяжёлые кадры (интервал rAF страницы, при движении) → разрешение прохода
   * ниже, до Q.bgScale.min; лёгкие долго — выше, до разрешения пресета.
   */
  function adapt(dt: number, moving: boolean): void {
    frameAvg = frameAvg * 0.9 + dt * 1000 * 0.1;
    if (!moving || frozen) return;
    const next = gov.push(dt * 1000);
    if (next !== null) {
      scale = next;
      applyScale();
      renderer.setSize(width, height, false);
      needsRender = true;
    }
  }

  function request(): void {
    needsRender = true;
    if (!raf && !destroyed && !lost && docVisible && apiVisible) raf = requestAnimationFrame(frame);
  }

  /* ---------- слушатели ---------- */
  const ac = new AbortController();
  const lo = { signal: ac.signal, passive: true } as const;
  measure();
  uSmooth = external ?? scrollU();
  const ro = new ResizeObserver(() => {
    measure();
    request();
  });
  ro.observe(mount);
  ro.observe(document.body);
  window.addEventListener('scroll', () => request(), lo);
  window.addEventListener('resize', () => {
    measure();
    request();
  }, lo);
  if (finePointer)
    window.addEventListener(
      'pointermove',
      (e: PointerEvent) => {
        ptrT = { x: (e.clientX / width) * 2 - 1, y: -((e.clientY / height) * 2 - 1) };
        if (isReduced()) return;
        if (!raf) request();
      },
      lo,
    );
  document.addEventListener(
    'visibilitychange',
    () => {
      docVisible = document.visibilityState === 'visible';
      if (docVisible) {
        last = 0;
        request();
      } else if (raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    },
    { signal: ac.signal },
  );
  reducedMq.addEventListener(
    'change',
    () => {
      reduced = reducedMq.matches;
      request();
    },
    { signal: ac.signal },
  );
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault();
      lost = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      canvas.style.opacity = '0';
      publishSun(null);
      restorePhotos();
      html.dataset.sceneEnvState = 'fallback';
      mount.dispatchEvent(new CustomEvent(ENV_LOST_EVENT, { bubbles: true }));
    },
    { signal: ac.signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      lost = false;
      shown = false;
      last = 0;
      request();
    },
    { signal: ac.signal },
  );
  opts.signal?.addEventListener('abort', () => handle.destroy(), { once: true });

  const handle: EnvironmentHandle = {
    get preset() {
      return def.id;
    },
    get def() {
      return def;
    },
    canvas,
    get u() {
      return uSmooth;
    },
    atmosphereAt(u) {
      return atmosphereAt(list, u ?? uSmooth);
    },
    lightingAt(u) {
      return droneLighting(def, atmosphereAt(list, u ?? uSmooth));
    },
    setTheme(next) {
      if (next === theme) return;
      theme = next;
      list = sectionAtmospheres(def, ids, portrait, theme);
      lastNotifyU = -1;
      needsRender = true;
      request();
    },
    setPreset(id) {
      const next = readEnvironmentConfig(opts.rawEnv, id);
      if (!next.def || next.def.id === def.id) return;
      cfg = next;
      // Кроссфейд через CSS-фолбэк нового пресета под холстом.
      applyEnvFallback(html, opts.rawEnv, firstId, id);
      canvas.style.transition = 'opacity 0.25s ease-in';
      canvas.style.opacity = '0';
      publishSun(null);
      window.setTimeout(() => {
        if (destroyed || !cfg.def) return;
        def = cfg.def;
        list = sectionAtmospheres(def, ids, portrait, theme);
        gov = makeGov();
        scale = gov.value;
        applyScale();
        renderer.setSize(width, height, false);
        build();
        canvas.style.transition = 'opacity 0.5s ease-out';
        shown = false;
        lastNotifyU = -1;
        request();
      }, 260);
    },
    setSectionCoordinate(u) {
      external = u === null || !Number.isFinite(u) ? null : u;
      request();
    },
    setDrone(d) {
      drone = d && Number.isFinite(d.x + d.y + d.radius + d.speed) ? d : null;
      if (def.features.flow) request();
    },
    setReduced(r) {
      reducedApi = r;
      request();
    },
    setVisible(v) {
      apiVisible = v;
      if (v) {
        last = 0;
        needsRender = true;
        request();
      } else {
        publishSun(null);
        if (raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      }
    },
    sunFrame() {
      return sunCur;
    },
    onSun(cb) {
      sunListeners.add(cb);
      return () => sunListeners.delete(cb);
    },
    setSunHost(drawing) {
      if (drawing === sunHost) return;
      sunHost = drawing;
      // Купол перерисовать с диском или без (иначе на кадр-два диска нет вовсе / два диска).
      if (sunOn) {
        needsRender = true;
        request();
      }
    },
    onChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    setMovingCap(fps) {
      capOverride = fps !== null && Number.isFinite(fps) && fps > 0 ? fps : null;
    },
    setFrozen(f) {
      if (f === frozen) return;
      frozen = f;
      gov.reset();
      if (!f) request();
    },
    stats() {
      const now = performance.now();
      return {
        cpuMs: Math.round(cpuAvg * 100) / 100,
        scale,
        fps: Math.round(1000 / Math.max(1, frameAvg)),
        renders: renderStamps.filter((t) => now - t <= 1000).length,
        cap: `${capMoving()}/${capIdle()}`,
        frozen,
        preset: def.id,
      };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      ac.abort();
      ro.disconnect();
      listeners.clear();
      restorePhotos();
      for (const o of [dome, flowMesh, echelonMesh, terrain, particles]) {
        if (!o) continue;
        o.geometry.dispose();
        (o.material as ShaderMaterial).dispose();
      }
      publishSun(null);
      sunListeners.clear();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      delete html.dataset.sceneEnvState;
    },
  };
  request();
  return handle;
}
