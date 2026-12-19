/**
 * Витрина проектов в той же WebGL-сцене, что и дрон (один контекст):
 * showProject(id, progress) — модель главы прилетает, поворачивается,
 * раскрывается (взрыв-схема по manifest), подсвечивает якоря, собирается и
 * уходит; волна «лидар-скана» после прилёта. Модели грузятся лениво и
 * ОСТАЮТСЯ в памяти (v10, QA-6 №2: их 7 по 7–15 тыс. треуг. — выгрузка ≤ 3
 * заставляла при обратной/повторной прокрутке заново качать, разбирать и
 * компилировать по 1–1,6 с); остальные догреваются по одной в простое.
 * Рисуется вторым проходом поверх дрона (своя сцена-студия и свой свет).
 * Контракт: src/scene-api.ts v5; подробности — docs/scene/README.md.
 */
import type { WebGLRenderer } from 'three';
import { Vector3, type Raycaster } from 'three';
import type { HotspotPoint, HotspotsFrame, ShowcaseProject } from '../scene-api';
import type { Lang } from '../content/schema';
import type { Quality } from './perf.ts';
import {
  Lru,
  SCAN,
  ScanTrigger,
  clamp01,
  courierAway,
  defaultShowcaseZone,
  hotspotOpacity,
  neighbours,
  placeInZone,
  readProjectSpec,
  scanSweep,
  showcasePhase,
  smooth,
  type Phase,
  type ProjectSpec,
  type Rect,
} from './showcase-math.ts';
import {
  applyExplode,
  createStudio,
  hotspotVisibility,
  makeHotspotRaycaster,
  prepareModel,
  type HotspotVis,
  type PreparedModel,
  type Studio,
} from './studio.ts';
import { WarmQueue, warmTargets } from './schedule.ts';

type GLTFLoaderT = import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader;

/**
 * Состояния модели (v7, прогрев): fetching — файл качается (сеть, главный поток
 * свободен) · queued — файл есть, ждёт слота разбора · parsing — разбор GLB и
 * подготовка · compiling — шейдеры компилируются (KHR_parallel_shader_compile) ·
 * ready — можно показывать без задержек первого кадра.
 */
interface Entry {
  project: ShowcaseProject;
  spec: ProjectSpec | null;
  state: 'idle' | 'fetching' | 'queued' | 'parsing' | 'compiling' | 'ready' | 'error';
  model: PreparedModel | null;
  /** Подготовленная, но ещё не скомпилированная модель. */
  pending: PreparedModel | null;
  buffer: ArrayBuffer | null;
  /** Номер «поколения»: задачу сняли — результаты старых шагов не применяются. */
  gen: number;
  readyAt: number;
}

export interface ShowcaseOptions {
  projects: readonly ShowcaseProject[];
  manifest: unknown;
  quality: Quality;
  /** Сцене нужен кадр (модель загрузилась, ручной взрыв и т. п.). */
  requestFrame(): void;
  /** Модель главы загружена и стоит в кадре. */
  onReady(id: string): void;
  /** Прокрутка затихла — можно делать необязательную тяжёлую работу (прогрев). */
  quiet?(): boolean;
}

/**
 * v6 (дополнение к scene-api v5, заявка full-stack на доске): каждый якорь в
 * кадре — с признаком hidden (задняя сторона, закрыт деталью, ещё не раскрыт);
 * у скрытого opacity = 0 — DOM не показывает метку.
 */
export interface HotspotPointV6 extends HotspotPoint {
  hidden: boolean;
  /** Почему: front — виден; back — на задней стороне; occluded — за деталью; faded — фаза/край. */
  reason: 'front' | 'back' | 'occluded' | 'faded';
}

/** v6: кадр якорей + «модель в кадре главы» (прилетела и не улетает) — гасить постер. */
export interface HotspotsFrameV6 extends HotspotsFrame {
  points: HotspotPointV6[];
  inFrame: boolean;
}

/** v6: событие «модель в кадре» на #scene-root; detail: ModelReadyDetail (при изменении). */
export const MODEL_READY_EVENT = 'scene:model-ready';
export interface ModelReadyDetail {
  /** Глава, к которой относится состояние (null — вне глав). */
  id: string | null;
  /** Модель загружена (есть что рисовать). */
  ready: boolean;
  /** Модель долетела до зоны главы (прилёт ≥ 90 %) и ещё не улетает — постер можно гасить. */
  inFrame: boolean;
}

export interface ShowcaseState {
  /** Модель в кадре и рисуется. */
  visible: boolean;
  /** Нужны ещё кадры (ручной взрыв, проявление, покачивание в покое). */
  animating: boolean;
  /** Модель стоит в центре — фон под ней можно заморозить. */
  covers: boolean;
}

/**
 * Предел LRU (v10): не меньше числа проектов — подготовленные модели не
 * выгружаются (повторная прокрутка без загрузок, разбора и компиляции).
 * Прежнее «≤ 3» — только как нижняя граница для тестов LRU.
 */
const MIN_MODELS = 3;

export class Showcase {
  readonly studio: Studio;
  private o: ShowcaseOptions;
  private entries = new Map<string, Entry>();
  private order: string[];
  private lru: Lru;
  /** Сколько раз качался файл модели (тест и HUD: повторная прокрутка не должна качать). */
  fetches = 0;
  private idleTimer: ReturnType<typeof setTimeout> | 0 = 0;
  /** Тяжёлые шаги загрузки — по одному, в простое (текущая глава — сразу). */
  private warm: WarmQueue;
  private prevProgress = 0;
  private loader: Promise<GLTFLoaderT> | null = null;
  private renderer: WebGLRenderer | null = null;
  private id: string | null = null;
  private progress = 0;
  private reduced = false;
  private manual = new Map<string, boolean>();
  private manualE = 0;
  private manualTarget: number | null = null;
  private width = 1;
  private height = 1;
  private zone: Rect | null = null;
  private phase: Phase = showcasePhase(0);
  private time = 0;
  private scanTrigger = new ScanTrigger();
  /** Текущий проход скана: время от старта (с) и длительность; t < 0 — нет. */
  private scanT = -1;
  private scanDur: number = SCAN.enter;
  private frameOut: HotspotsFrameV6 = {
    project: null,
    ready: false,
    explode: 0,
    points: [],
    rect: null,
    inFrame: false,
  };
  private readonly ray: Raycaster = makeHotspotRaycaster();
  private vis: HotspotVis[] = [];
  /** Сглаженная «загороженность» якорей 0…1 (без мигания на кромках деталей). */
  private occl: number[] = [];
  private visModel: PreparedModel | null = null;
  private rayT = 0;
  private rayKey = '';
  private lang: Lang = 'ru';
  private destroyed = false;
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();

  constructor(o: ShowcaseOptions) {
    this.o = o;
    this.order = o.projects.map((p) => p.id);
    this.lru = new Lru(Math.max(MIN_MODELS, o.projects.length));
    for (const p of o.projects)
      this.entries.set(p.id, {
        project: p,
        spec: readProjectSpec(o.manifest, p.manifestKey),
        state: 'idle',
        model: null,
        pending: null,
        buffer: null,
        gen: 0,
        readyAt: 0,
      });
    this.studio = createStudio(30);
    this.warm = new WarmQueue({
      schedule: (pump, urgent) => scheduleSlot(pump, urgent),
      quiet: () => (this.o.quiet ? this.o.quiet() : true),
      urgent: (id) => id === this.id,
      wanted: (id) => this.wanted(id),
      strictQuiet: true,
    });
  }

  get current(): string | null {
    return this.id;
  }

  get loadedCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.model) n++;
    return n;
  }

  attach(renderer: WebGLRenderer): void {
    this.renderer = renderer;
  }

  setLang(lang: Lang): void {
    this.lang = lang;
  }

  setReduced(r: boolean): void {
    this.reduced = r;
  }

  resize(width: number, height: number, zone: Rect | null): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.zone = zone;
    this.studio.camera.aspect = this.width / this.height;
    this.studio.camera.updateProjectionMatrix();
  }

  /** Глава id и прогресс прокрутки внутри неё (0…1); null — модели нет. */
  show(id: string | null, progress: number): void {
    const known = id !== null && this.entries.has(id);
    const next = known ? id : null;
    this.prevProgress = next === this.id ? this.progress : next !== null ? clamp01(progress) : 0;
    if (next !== this.id) {
      this.id = next;
      this.manualTarget = next !== null && this.manual.has(next) ? (this.manual.get(next) ? 1 : 0) : null;
      this.manualE = this.manualTarget ?? 0;
      // Защита сменилась (новая глава и её соседи) — лишние модели выгрузить сразу.
      this.evict(this.lru.trim(this.protected()));
    }
    this.progress = clamp01(Number.isFinite(progress) ? progress : 0);
    const fire = this.reduced ? null : this.scanTrigger.update(next, this.progress);
    if (fire) {
      this.scanT = 0;
      this.scanDur = fire === 'enter' ? SCAN.enter : SCAN.explode;
    }
    if (next === null) return;
    // Текущая — сразу; следующая — после прилёта текущей (0,15), предыдущая — при
    // прокрутке вверх: файл качается заранее, разбор и шейдеры — в простое.
    for (const id of warmTargets(this.order, next, this.progress, this.prevProgress)) this.load(id);
    this.warm.kick();
  }

  /** Ручной взрыв: true — раскрыть, false — собрать, null — по прокрутке. */
  setExploded(id: string, exploded: boolean | null): void {
    if (exploded === null) this.manual.delete(id);
    else this.manual.set(id, exploded);
    if (id === this.id) {
      this.manualTarget = exploded === null ? null : exploded ? 1 : 0;
      if (this.manualTarget !== null && this.manualE === 0 && exploded) this.manualE = this.phase.explode;
    }
    this.o.requestFrame();
  }

  /** Загрузить модель заранее (первая глава — после старта сцены). */
  prefetch(id: string): void {
    if (this.entries.has(id)) this.load(id);
  }

  private getLoader(): Promise<GLTFLoaderT> {
    this.loader ??= import('three/examples/jsm/loaders/GLTFLoader.js').then(
      ({ GLTFLoader }) => new GLTFLoader(),
    );
    return this.loader;
  }

  /** Модель нужна всегда (v10: все остаются в памяти); снимаются только после dispose. */
  private wanted(id: string): boolean {
    return !this.destroyed && this.entries.has(id);
  }

  /**
   * Догрев в простое (v10): когда ничего не грузится и прокрутка затихла —
   * следующая неготовая модель (от текущей главы вперёд, по кругу). По одной:
   * следующую запускает готовность предыдущей.
   */
  private warmIdle(): void {
    if (this.destroyed || this.idleTimer) return;
    for (const e of this.entries.values())
      if (e.state === 'fetching' || e.state === 'queued' || e.state === 'parsing' || e.state === 'compiling')
        return;
    const start = this.id ? Math.max(0, this.order.indexOf(this.id)) : 0;
    let next: string | null = null;
    for (let k = 0; k < this.order.length; k++) {
      const id = this.order[(start + k) % this.order.length] as string;
      const e = this.entries.get(id);
      if (e && e.spec && e.state === 'idle') {
        next = id;
        break;
      }
    }
    if (!next) return;
    if (this.o.quiet && !this.o.quiet()) {
      this.idleTimer = globalThis.setTimeout(() => {
        this.idleTimer = 0;
        this.warmIdle();
      }, 400);
      return;
    }
    this.load(next);
  }

  /**
   * Загрузка в три шага (QA-4 П2-6: при прокрутке через главы разбор GLB и
   * компиляция шейдеров попадали в кадры прокрутки):
   * 1) файл — сразу (сеть, главный поток свободен);
   * 2) разбор GLB + prepareModel — в слоте простоя, не во время прокрутки;
   * 3) compileAsync против света и окружения студии — в следующем слоте;
   * модель показывается только после 3 (до этого страница держит постер).
   * Текущая глава — без ожидания простоя.
   */
  private load(id: string): void {
    const e = this.entries.get(id);
    if (!e || !e.spec || this.destroyed) return;
    if (e.model) {
      this.touch(id);
      return;
    }
    if (e.state !== 'idle') return;
    e.state = 'fetching';
    const gen = ++e.gen;
    void this.getLoader(); // чанк загрузчика — заранее, параллельно с файлом
    this.fetches++;
    fetchBuffer(this.modelUrl(e.project))
      .then((buf) => {
        if (this.destroyed || e.gen !== gen) return;
        e.buffer = buf;
        e.state = 'queued';
        this.warm.push({
          id,
          stage: 'parse',
          run: () => this.parse(e, gen),
          drop: () => this.reset(e),
        });
      })
      .catch((err: unknown) => this.fail(e, gen, err));
  }

  /** Задачу сняли (глава далеко) — вернуть запись в исходное состояние. */
  private reset(e: Entry): void {
    e.gen++;
    e.buffer = null;
    e.pending?.dispose();
    e.pending = null;
    if (!e.model) e.state = 'idle';
  }

  private fail(e: Entry, gen: number, err: unknown): void {
    if (e.gen !== gen) return;
    e.state = 'error';
    e.buffer = null;
    e.pending?.dispose();
    e.pending = null;
    console.warn(`[scene] модель проекта «${e.project.id}» не загрузилась — остаётся постер`, err);
    this.warmIdle();
  }

  private async parse(e: Entry, gen: number): Promise<void> {
    if (this.destroyed || e.gen !== gen || !e.buffer || !e.spec) return;
    e.state = 'parsing';
    const id = e.project.id;
    try {
      const loader = await this.getLoader();
      const buf = e.buffer;
      e.buffer = null;
      const gltf = await loader.parseAsync(buf, '');
      if (this.destroyed || e.gen !== gen) return;
      e.pending = prepareModel(gltf.scene, e.spec, this.studio.scan, e.project.hotspots);
      e.state = 'compiling';
      this.warm.push({
        id,
        stage: 'compile',
        run: () => this.compile(e, gen),
        drop: () => this.reset(e),
      });
    } catch (err) {
      this.fail(e, gen, err);
    }
  }

  /**
   * Компиляция шейдеров заранее, вне кадров прокрутки (на UHD 610 программа
   * MeshPhysical с clearcoat — сотни мс): материалы модели против света и
   * окружения студии с тем же тон-маппингом, что у прохода витрины.
   */
  private async compile(e: Entry, gen: number): Promise<void> {
    if (this.destroyed || e.gen !== gen || !e.pending) return;
    const r = this.renderer;
    if (r) {
      this.studio.ensureEnv(r);
      const tm = r.toneMapping;
      r.toneMapping = this.studio.toneMapping;
      let job: Promise<unknown>;
      try {
        job = r.compileAsync(e.pending.root, this.studio.camera, this.studio.scene);
      } finally {
        r.toneMapping = tm;
      }
      await job.catch(() => undefined);
    }
    if (this.destroyed || e.gen !== gen || !e.pending) return;
    e.model = e.pending;
    e.pending = null;
    e.state = 'ready';
    e.readyAt = -1; // отметится в первом кадре показа
    this.touch(e.project.id);
    this.o.requestFrame();
    this.warmIdle();
  }

  /**
   * Лёгкая версия модели (manifest → lite, ~60 % треугольников) — на слабых
   * машинах и узких экранах, если страница её передала (ShowcaseProject.modelLite).
   */
  private modelUrl(p: ShowcaseProject): string {
    const lite = (p as ShowcaseProject & { modelLite?: string }).modelLite;
    const weak = this.o.quality.tier === 'low' || this.width < 700;
    return lite && weak ? lite : p.model;
  }

  /** Текущая глава и соседи — их модели не выгружаются. */
  private protected(): string[] {
    return this.id ? [this.id, ...neighbours(this.order, this.id).filter((x): x is string => !!x)] : [];
  }

  /** LRU: ≤ 3 модели; текущая и соседи защищены; поздняя «чужая» выгружается сама. */
  private touch(id: string): void {
    this.evict(this.lru.touch(id, this.protected()));
  }

  private evict(victims: readonly string[]): void {
    for (const victim of victims) {
      const v = this.entries.get(victim);
      if (!v?.model) continue;
      if (this.studioModel === v.model) {
        this.studio.setModel(null);
        this.studioModel = null;
      }
      v.model.dispose();
      v.model = null;
      v.state = 'idle';
    }
  }

  /** Дрон в главе: 0 — на позе секции (стык глав), 1 — ушёл из кадра модели. */
  get courier(): number {
    return this.id === null || this.reduced ? 0 : courierAway(this.progress);
  }

  private studioModel: PreparedModel | null = null;

  /** Кадр витрины: фаза, поза, якоря. dt — с. */
  update(dt: number): ShowcaseState {
    const e = this.id ? this.entries.get(this.id) : undefined;
    const model = e?.model ?? null;
    if (model !== this.studioModel) {
      this.studio.setModel(model);
      this.studioModel = model;
    }
    let animating = false;
    // Ручной взрыв — плавно (τ 0,18 с).
    if (this.manualTarget !== null) {
      const k = 1 - Math.exp(-Math.max(0, dt) / 0.18);
      this.manualE += (this.manualTarget - this.manualE) * k;
      if (Math.abs(this.manualTarget - this.manualE) > 0.002) animating = true;
      else this.manualE = this.manualTarget;
    }
    const phase = showcasePhase(
      this.progress,
      this.reduced,
      this.manualTarget === null ? null : this.manualE,
    );
    this.phase = phase;
    const visible = !!(model && this.id && phase.visible);
    if (!visible || !model || !e) {
      this.emit(e ?? null, false);
      return { visible: false, animating: false, covers: false };
    }
    if (this.renderer) this.studio.ensureEnv(this.renderer);
    // Поздняя модель: «проявление» масштабом 0,85 → 1 за 0,3 с.
    if (e.readyAt < 0) {
      e.readyAt = this.time;
      this.o.onReady(e.project.id);
    }
    this.time += dt;
    const pop = this.reduced ? 1 : smooth(0, 0.3, this.time - e.readyAt);
    if (pop < 1) animating = true;
    const p: Phase = { ...phase, scale: phase.scale * (0.85 + 0.15 * pop) };
    // Покачивание в покое (не на слабых машинах и не в мягком режиме).
    let extraYaw = 0;
    if (this.o.quality.showcaseIdle && !this.reduced && phase.settled) {
      extraYaw = Math.sin(this.time * 0.45) * 5;
      animating = true;
    }
    applyExplode(model, p.explode, !this.reduced);
    // Лидар-скан по времени (1,4 с при входе, 0,9 с при взрыве); в мягком режиме — нет.
    let scan = { pos: 0, amount: 0 };
    if (this.scanT >= 0 && !this.reduced) {
      this.scanT += dt;
      const sw = scanSweep(this.scanT, this.scanDur);
      scan = { pos: sw.pos, amount: sw.amount };
      if (sw.done) this.scanT = -1;
      else animating = true;
    }
    const zone = this.zone ?? defaultShowcaseZone(this.width, this.height);
    const cam = this.studio.camera;
    const place = placeInZone(zone, { width: this.width, height: this.height }, cam.fov, 1, 1.0);
    this.studio.pose(
      model,
      p,
      place,
      { width: zone.x1 - zone.x0, height: zone.y1 - zone.y0, viewHeight: this.height },
      extraYaw,
      scan,
    );
    if (this.updateVisibility(model, dt, animating)) animating = true;
    this.emit(e, true);
    return { visible: true, animating, covers: phase.settled };
  }

  /**
   * Видимость якорей: «лицом» — каждый кадр; лучи на загороженность — не чаще
   * 10 раз в секунду (при прокрутке — 5) и только пока подписи раскрываются (взрыв > 0,4), плюс
   * один раз в покое после движения. Возвращает true, пока сглаживание идёт.
   */
  private updateVisibility(m: PreparedModel, dt: number, moving: boolean): boolean {
    if (m !== this.visModel) {
      this.visModel = m;
      this.vis = [];
      this.occl = [];
      this.rayT = 1;
      this.rayKey = '';
    }
    this.rayT += dt;
    const want = this.phase.explode > 0.4 || this.reduced;
    const key = `${this.progress.toFixed(3)}:${this.phase.explode.toFixed(3)}`;
    // Во время прокрутки — 5 раз в секунду (≈ 1–3 мс на слабом CPU за проверку), в тишине — 10.
    const interval = this.o.quiet && !this.o.quiet() ? 0.2 : 0.1;
    const check = want && key !== this.rayKey && (this.rayT >= interval || !moving);
    this.studio.scene.updateMatrixWorld();
    this.studio.camera.updateMatrixWorld();
    hotspotVisibility(m, this.studio.camera, this.ray, check, this.vis);
    if (check) {
      this.rayT = 0;
      this.rayKey = key;
    }
    let busy = false;
    const k = 1 - Math.exp(-Math.max(0, dt) / 0.12);
    this.vis.forEach((v, i) => {
      const target = want && v.occluded ? 1 : 0;
      const cur = this.occl[i] ?? target;
      const next = this.reduced ? target : cur + (target - cur) * k;
      this.occl[i] = Math.abs(next - target) < 0.01 ? target : next;
      if (this.occl[i] !== target) busy = true;
    });
    return busy;
  }

  /** Второй проход поверх дрона: свой тон-маппинг (Neutral) и экспозиция студии. */
  render(renderer: WebGLRenderer): void {
    const tm = renderer.toneMapping;
    const ex = renderer.toneMappingExposure;
    renderer.toneMapping = this.studio.toneMapping;
    renderer.toneMappingExposure = this.studio.exposure;
    renderer.render(this.studio.scene, this.studio.camera);
    renderer.toneMapping = tm;
    renderer.toneMappingExposure = ex;
  }

  /** Кадр якорей (контракт v5 + v6): якоря в кадре с hidden/reason, экранные координаты, CSS px. */
  hotspots(): HotspotsFrameV6 {
    return this.frameOut;
  }

  private emit(e: Entry | null, visible: boolean): void {
    const project = this.id;
    if (!visible || !e?.model) {
      this.frameOut = {
        project,
        ready: !!e?.model,
        explode: this.phase.explode,
        points: [],
        rect: null,
        inFrame: false,
      };
      return;
    }
    const m = e.model;
    const cam = this.studio.camera;
    const center = this.tmp2.setFromMatrixPosition(this.studio.turntable.matrixWorld);
    const n = m.hotspots.length;
    const points: HotspotPointV6[] = [];
    const settle = smooth(0.9, 1, this.phase.arrive) * (1 - smooth(0, 0.3, this.phase.leave));
    m.hotspots.forEach((h, i) => {
      const w = this.tmp.setFromMatrixPosition(h.object.matrixWorld);
      w.project(cam);
      if (w.z > 1) return;
      const x = ((w.x + 1) / 2) * this.width;
      const y = ((1 - w.y) / 2) * this.height;
      const inView = x > -8 && x < this.width + 8 && y > -8 && y < this.height + 8;
      if (!inView) return;
      const facing = this.vis[i]?.facing ?? 1;
      const occl = this.occl[i] ?? 0;
      const phaseOp = hotspotOpacity(this.phase.explode, i, n, this.reduced) * settle;
      const op = phaseOp * (1 - occl);
      const reason: HotspotPointV6['reason'] =
        occl > 0.5 ? (facing < 0 ? 'back' : 'occluded') : phaseOp < 0.01 ? 'faded' : 'front';
      const hidden = reason !== 'front' || op < 0.01;
      points.push({
        id: h.id,
        x,
        y,
        opacity: hidden ? 0 : Math.round(op * 1000) / 1000,
        hidden,
        reason,
      });
    });
    // Прямоугольник модели: проекция сферы (радиус с учётом раскрытия).
    const r =
      (m.radiusAssembled + (1 - m.radiusAssembled) * this.phase.explode) *
      this.studio.anchor.scale.x;
    const c = this.tmp.copy(center);
    const depth = -c.z;
    c.project(cam);
    const t = Math.tan((cam.fov * Math.PI) / 360);
    const rPx = depth > 0 ? (r / (depth * t)) * (this.height / 2) : 0;
    const cx = ((c.x + 1) / 2) * this.width;
    const cy = ((1 - c.y) / 2) * this.height;
    this.frameOut = {
      project,
      ready: true,
      explode: Math.round(this.phase.explode * 1000) / 1000,
      points,
      rect: { x: cx - rPx, y: cy - rPx, width: 2 * rPx, height: 2 * rPx },
      // Долетела до зоны главы и ещё не улетает — постер можно гасить.
      inFrame: this.phase.arrive >= 0.9 && this.phase.leave < 0.5,
    };
  }

  /** Для HUD. */
  debug(): Record<string, string | number> {
    return {
      глава: this.id ?? '—',
      прогресс: this.progress.toFixed(2),
      взрыв: this.phase.explode.toFixed(2),
      моделей: `${this.loadedCount}/${this.order.length} · файлов ${this.fetches}`,
      'дрон ушёл': this.courier.toFixed(2),
      прогрев: this.warmInfo(),
    };
  }

  /** Для HUD: шаги в очереди и состояние следующей главы. */
  private warmInfo(): string {
    const [, after] = this.id ? neighbours(this.order, this.id) : [null, this.order[0] ?? null];
    const next = after ? this.entries.get(after)?.state ?? '—' : '—';
    return `${this.warm.size} · след. ${next}`;
  }

  dispose(): void {
    this.destroyed = true;
    globalThis.clearTimeout(this.idleTimer);
    this.studio.setModel(null);
    for (const e of this.entries.values()) {
      e.gen++;
      e.model?.dispose();
      e.pending?.dispose();
    }
    this.entries.clear();
    this.studio.dispose();
  }
}

/** Зона модели главы из DOM: [data-scene-showcase] внутри главы (или общий); null — по умолчанию. */
export function measureShowcaseZone(id: string | null): Rect | null {
  const scoped =
    id !== null
      ? document.querySelector<HTMLElement>(`[data-chapter="${CSS.escape(id)}"] [data-scene-showcase]`)
      : null;
  const el = scoped ?? document.querySelector<HTMLElement>('[data-scene-showcase]');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  if (r.width < 8 || r.height < 8) return null;
  // Кадр главы — sticky 100vh: координаты по вертикали считаем от верха кадра.
  const frame = el.closest<HTMLElement>('[data-chapter-frame]');
  const top = frame ? frame.getBoundingClientRect().top : 0;
  return { x0: r.left, x1: r.right, y0: r.top - top, y1: r.bottom - top };
}

/** Файл модели целиком (без разбора): сеть идёт вне главного потока. */
function fetchBuffer(url: string): Promise<ArrayBuffer> {
  return fetch(url).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
    return r.arrayBuffer();
  });
}

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number;
};

/** Слот для шага прогрева: срочно — следующей задачей, иначе — в простое браузера. */
function scheduleSlot(pump: () => void, urgent: boolean): void {
  if (urgent || typeof window === 'undefined') {
    setTimeout(pump, 0);
    return;
  }
  const w = window as IdleWindow;
  if (w.requestIdleCallback) w.requestIdleCallback(pump, { timeout: 1200 });
  else setTimeout(pump, 120);
}
