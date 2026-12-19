/**
 * Витрина проектов в той же WebGL-сцене, что и дрон (один контекст):
 * showProject(id, progress) — модель главы прилетает, поворачивается,
 * раскрывается (взрыв-схема по manifest), подсвечивает якоря, собирается и
 * уходит; волна «лидар-скана» после прилёта. Модели грузятся лениво (≤ 3 в
 * памяти: текущая и соседние), следующая — с 50 % предыдущей главы.
 * Рисуется вторым проходом поверх дрона (своя сцена-студия и свой свет).
 * Контракт: src/scene-api.ts v5; подробности — docs/scene/README.md.
 */
import type { WebGLRenderer } from 'three';
import { Vector3 } from 'three';
import type { HotspotPoint, HotspotsFrame, ShowcaseProject } from '../scene-api';
import type { Lang } from '../content/schema';
import type { Quality } from './perf.ts';
import {
  Lru,
  SCAN,
  ScanTrigger,
  clamp01,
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
import { applyExplode, createStudio, prepareModel, type PreparedModel, type Studio } from './studio.ts';

type GLTFLoaderT = import('three/examples/jsm/loaders/GLTFLoader.js').GLTFLoader;

interface Entry {
  project: ShowcaseProject;
  spec: ProjectSpec | null;
  state: 'idle' | 'loading' | 'ready' | 'error';
  model: PreparedModel | null;
  promise: Promise<void> | null;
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
}

export interface ShowcaseState {
  /** Модель в кадре и рисуется. */
  visible: boolean;
  /** Нужны ещё кадры (ручной взрыв, проявление, покачивание в покое). */
  animating: boolean;
  /** Модель стоит в центре — фон под ней можно заморозить. */
  covers: boolean;
}

const MAX_MODELS = 3;

export class Showcase {
  readonly studio: Studio;
  private o: ShowcaseOptions;
  private entries = new Map<string, Entry>();
  private order: string[];
  private lru = new Lru(MAX_MODELS);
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
  private frameOut: HotspotsFrame = { project: null, ready: false, explode: 0, points: [], rect: null };
  private lang: Lang = 'ru';
  private destroyed = false;
  private readonly tmp = new Vector3();
  private readonly tmp2 = new Vector3();

  constructor(o: ShowcaseOptions) {
    this.o = o;
    this.order = o.projects.map((p) => p.id);
    for (const p of o.projects)
      this.entries.set(p.id, {
        project: p,
        spec: readProjectSpec(o.manifest, p.manifestKey),
        state: 'idle',
        model: null,
        promise: null,
        readyAt: 0,
      });
    this.studio = createStudio(30);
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
    if (next !== this.id) {
      this.id = next;
      this.manualTarget = next !== null && this.manual.has(next) ? (this.manual.get(next) ? 1 : 0) : null;
      this.manualE = this.manualTarget ?? 0;
    }
    this.progress = clamp01(Number.isFinite(progress) ? progress : 0);
    const fire = this.reduced ? null : this.scanTrigger.update(next, this.progress);
    if (fire) {
      this.scanT = 0;
      this.scanDur = fire === 'enter' ? SCAN.enter : SCAN.explode;
    }
    if (next === null) return;
    this.load(next);
    // Следующая глава — с 50 % текущей; предыдущая — держится в кэше (LRU).
    if (this.progress >= 0.5) {
      const [, after] = neighbours(this.order, next);
      if (after) this.load(after);
    }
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

  private load(id: string): void {
    const e = this.entries.get(id);
    if (!e || e.state !== 'idle' || !e.spec || this.destroyed) {
      if (e?.model) this.touch(id);
      return;
    }
    e.state = 'loading';
    const spec = e.spec;
    e.promise = this.getLoader()
      .then((loader) => loader.loadAsync(this.modelUrl(e.project)))
      .then((gltf) => {
        if (this.destroyed) return;
        e.model = prepareModel(gltf.scene, spec, this.studio.scan, e.project.hotspots);
        e.state = 'ready';
        e.readyAt = -1; // отметится в первом кадре показа
        // Компиляция шейдеров заранее, вне кадра прокрутки (на слабых GPU — сотни мс):
        // материалы модели против света и окружения студии, без показа модели.
        if (this.renderer) {
          this.studio.ensureEnv(this.renderer);
          // Тон-маппинг входит в ключ программы: компилировать с тем же, что у прохода витрины.
          const r = this.renderer;
          const tm = r.toneMapping;
          r.toneMapping = this.studio.toneMapping;
          const job = r.compileAsync(e.model.root, this.studio.camera, this.studio.scene);
          r.toneMapping = tm;
          void job
            .catch(() => undefined)
            .finally(() => this.o.requestFrame());
        }
        this.touch(id);
        this.o.requestFrame();
      })
      .catch((err: unknown) => {
        e.state = 'error';
        console.warn(`[scene] модель проекта «${id}» не загрузилась — остаётся постер`, err);
      });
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

  /** LRU: ≤ 3 модели; текущая и соседи защищены. */
  private touch(id: string): void {
    const protect = this.id ? [this.id, ...neighbours(this.order, this.id).filter((x): x is string => !!x)] : [];
    for (const victim of this.lru.touch(id, protect)) {
      const v = this.entries.get(victim);
      if (!v?.model) continue;
      if (this.studioModel === v.model) this.studio.setModel(null);
      v.model.dispose();
      v.model = null;
      v.state = 'idle';
      v.promise = null;
    }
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
    this.emit(e, true);
    return { visible: true, animating, covers: phase.settled };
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

  /** Кадр якорей (контракт v5): только видимые, экранные координаты, CSS px. */
  hotspots(): HotspotsFrame {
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
      };
      return;
    }
    const m = e.model;
    const cam = this.studio.camera;
    cam.updateMatrixWorld();
    const center = this.tmp2.setFromMatrixPosition(this.studio.turntable.matrixWorld);
    const n = m.hotspots.length;
    const points: HotspotPoint[] = [];
    const settle = smooth(0.9, 1, this.phase.arrive) * (1 - smooth(0, 0.3, this.phase.leave));
    m.hotspots.forEach((h, i) => {
      const w = this.tmp.setFromMatrixPosition(h.object.matrixWorld);
      // Якорь «смотрит» от центра модели: на обратной стороне — гаснет.
      const nx = w.x - center.x;
      const ny = w.y - center.y;
      const nz = w.z - center.z;
      const nl = Math.hypot(nx, ny, nz);
      const cl = Math.hypot(w.x, w.y, w.z);
      const facing = nl < 1e-4 || cl < 1e-4 ? 1 : -(nx * w.x + ny * w.y + nz * w.z) / (nl * cl);
      const face = nl < 1e-4 ? 1 : smooth(-0.45, 0.05, facing);
      w.project(cam);
      if (w.z > 1) return;
      const x = ((w.x + 1) / 2) * this.width;
      const y = ((1 - w.y) / 2) * this.height;
      const inView = x > -8 && x < this.width + 8 && y > -8 && y < this.height + 8;
      const op = hotspotOpacity(this.phase.explode, i, n, this.reduced) * face * settle;
      if (!inView || op < 0.01) return;
      points.push({ id: h.id, x, y, opacity: Math.round(op * 1000) / 1000 });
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
    };
  }

  /** Для HUD. */
  debug(): Record<string, string | number> {
    return {
      глава: this.id ?? '—',
      прогресс: this.progress.toFixed(2),
      взрыв: this.phase.explode.toFixed(2),
      моделей: `${this.loadedCount}/${MAX_MODELS}`,
    };
  }

  dispose(): void {
    this.destroyed = true;
    this.studio.setModel(null);
    for (const e of this.entries.values()) e.model?.dispose();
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
