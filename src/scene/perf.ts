/**
 * Производительность сцены: класс машины (по видеокарте и ядрам), профили
 * качества и регулятор качества по замеру кадров. Чистые функции — без DOM
 * (проверяются в node); detectGpu() — единственное место, где трогается WebGL.
 *
 * Цель (docs/plan.md, решение после живого разбора): ≥ 45 к/с на Intel UHD 610
 * (машина владельца, 1920×897, DPR 1). Бюджет кадра — 1000 / 45 ≈ 22 мс на всё.
 */

export type Tier = 'low' | 'mid' | 'high';

export interface GpuInfo {
  /** Строка WEBGL_debug_renderer_info (или '' — браузер не отдал). */
  renderer: string;
  tier: Tier;
}

/** Профиль качества: стартовые значения и границы регуляторов. */
export interface Quality {
  tier: Tier;
  /** Холст дрона и витрины: доля DPR. */
  droneDpr: { start: number; min: number; max: number };
  /** Сглаживание MSAA холста дрона (задаётся при создании контекста). */
  antialias: boolean;
  /** Фон: доля разрешения прохода (× DPR): старт, пол, потолок (не выше разрешения пресета). */
  bgScale: { start: number; min: number; max: number };
  bgFps: number;
  /** Фон в покое (нет прокрутки и мыши), к/с; 0 — не обновлять, пока ничего не меняется. */
  bgIdleFps: number;
  /** Облака: октавы шума и второй (теневой) проход шума. */
  cloudOctaves: number;
  cloudShade: boolean;
  /** Тени дрона (карта теней), обновление по запросу. */
  shadows: boolean;
  /** Размер PMREM отражений неба; пересборка только в покое. */
  pmremSize: number;
  /** Лёгкое покачивание модели витрины в покое (требует кадров). */
  showcaseIdle: boolean;
}

export const QUALITY: Record<Tier, Quality> = {
  low: {
    tier: 'low',
    droneDpr: { start: 0.85, min: 0.5, max: 1 },
    antialias: false,
    bgScale: { start: 0.35, min: 0.22, max: 0.45 },
    bgFps: 24,
    bgIdleFps: 12,
    cloudOctaves: 3,
    cloudShade: false,
    shadows: false,
    pmremSize: 128,
    showcaseIdle: false,
  },
  mid: {
    tier: 'mid',
    droneDpr: { start: 1, min: 0.6, max: 1.5 },
    antialias: true,
    bgScale: { start: 0.45, min: 0.3, max: 0.6 },
    bgFps: 30,
    bgIdleFps: 20,
    cloudOctaves: 4,
    cloudShade: true,
    shadows: false,
    pmremSize: 256,
    showcaseIdle: true,
  },
  high: {
    tier: 'high',
    droneDpr: { start: 1.5, min: 0.75, max: 1.5 },
    antialias: true,
    bgScale: { start: 0.6, min: 0.35, max: 0.6 },
    bgFps: 30,
    bgIdleFps: 30,
    cloudOctaves: 5,
    cloudShade: true,
    shadows: true,
    pmremSize: 256,
    showcaseIdle: true,
  },
};

/**
 * Класс машины по строке видеокарты, числу ядер, памяти и типу устройства.
 * Встроенная графика Intel (HD/UHD/Iris до Xe), Mali/Adreno ≤ 6xx, программный
 * рендер, ≤ 4 ядра — low; Apple M*, дискретные NVIDIA/AMD — high; прочее — mid.
 */
export function classifyGpu(
  renderer: string,
  cores = 8,
  memoryGb = 8,
  mobile = false,
): Tier {
  const r = renderer.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(r)) return 'low';
  if (/intel/.test(r) && !/arc|xe\b|iris\(r\) xe|iris xe/.test(r)) return 'low';
  if (/mali-[gt]?[1-5]\d\b|mali-4|adreno \(tm\) [1-5]\d\d|adreno [1-5]\d\d|powervr/.test(r)) return 'low';
  if (cores <= 2 || memoryGb <= 2) return 'low';
  if (/apple m\d|apple gpu/.test(r) && !mobile) return 'high';
  if (/nvidia|geforce|rtx|gtx|quadro|radeon(?! graphics)|\brx ?\d{3,4}/.test(r) && !mobile) return 'high';
  if (cores <= 4) return mobile ? 'low' : 'mid';
  return 'mid';
}

/** Профиль: ?quality=low|mid|high в адресе главнее определения. */
export function qualityFor(tier: Tier, override?: string | null): Quality {
  const t = override === 'low' || override === 'mid' || override === 'high' ? override : tier;
  return QUALITY[t];
}

/* ---------- регулятор качества ---------- */

export interface GovernorOptions {
  /** Бюджет кадра, мс (1000 / целевые к/с). */
  budgetMs: number;
  /** Сколько кадров подряд копить перед решением «вниз». */
  downAfter: number;
  /** Сколько кадров копить перед решением «вверх» (медленнее, чтобы не качаться). */
  upAfter: number;
  /** Шаг вниз (множитель < 1) и вверх (множитель > 1). */
  downStep: number;
  upStep: number;
  min: number;
  max: number;
}

/**
 * Регулятор одной ручки качества (разрешение холста). Кормится длительностью
 * кадра (интервал rAF, мс) только пока идёт анимация. Вниз — быстро, когда
 * медиана окна выше бюджета; вверх — медленно, когда медиана < 0,6 бюджета.
 * Медиана, а не среднее: одиночные всплески (GC, загрузка модели) не роняют
 * качество.
 */
export class Governor {
  value: number;
  private o: GovernorOptions;
  private win: number[] = [];

  constructor(start: number, o: GovernorOptions) {
    this.o = o;
    this.value = clamp(start, o.min, o.max);
  }

  /** Кадр длительностью ms. Возвращает новое значение, если оно изменилось, иначе null. */
  push(ms: number): number | null {
    if (!Number.isFinite(ms) || ms <= 0) return null;
    // Интервал > 250 мс — пауза (вкладка, покой), а не медленный кадр.
    if (ms > 250) return null;
    this.win.push(ms);
    const { budgetMs, downAfter, upAfter } = this.o;
    if (this.win.length >= downAfter) {
      const med = median(this.win.slice(-downAfter));
      if (med > budgetMs && this.value > this.o.min) {
        this.win = [];
        return this.set(this.value * this.o.downStep);
      }
    }
    if (this.win.length >= upAfter) {
      const med = median(this.win);
      this.win = [];
      if (med < budgetMs * 0.6 && this.value < this.o.max) return this.set(this.value * this.o.upStep);
    }
    return null;
  }

  /** Сбросить окно (покой, смена режима). */
  reset(): void {
    this.win = [];
  }

  private set(v: number): number | null {
    const next = Math.round(clamp(v, this.o.min, this.o.max) * 1000) / 1000;
    if (Math.abs(next - this.value) < 1e-3) return null;
    this.value = next;
    return next;
  }
}

/** Ограничитель частоты: пора ли рисовать (fps ≤ 0 — никогда по таймеру). */
export function frameDue(now: number, last: number, fps: number, slackMs = 2): boolean {
  if (fps <= 0) return false;
  if (last < 0) return true;
  return now - last >= 1000 / fps - slackMs;
}

export function median(a: readonly number[]): number {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? (s[m] as number) : ((s[m - 1] as number) + (s[m] as number)) / 2;
}

export function percentile(a: readonly number[], p: number): number {
  if (a.length === 0) return 0;
  const s = [...a].sort((x, y) => x - y);
  const i = Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))));
  return s[i] as number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/* ---------- определение машины (браузер) ---------- */

interface NavigatorExtras {
  deviceMemory?: number;
  userAgentData?: { mobile?: boolean };
}

let cached: GpuInfo | null = null;

/**
 * Строка видеокарты из временного контекста WebGL (сразу освобождается) и
 * класс машины. Без WebGL — renderer '' и класс по ядрам/памяти.
 */
export function detectGpu(): GpuInfo {
  if (cached) return cached;
  let renderer = '';
  try {
    const c = document.createElement('canvas');
    const gl = (c.getContext('webgl2') ?? c.getContext('webgl')) as WebGLRenderingContext | null;
    if (gl) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      renderer = String(
        ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      );
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  } catch {
    renderer = '';
  }
  const nav = navigator as Navigator & NavigatorExtras;
  const mobile =
    nav.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent);
  cached = {
    renderer,
    tier: classifyGpu(renderer, nav.hardwareConcurrency ?? 8, nav.deviceMemory ?? 8, mobile),
  };
  return cached;
}

/** Профиль качества этой машины (с учётом ?quality=). */
export function machineQuality(): Quality {
  const q = new URLSearchParams(location.search).get('quality');
  return qualityFor(detectGpu().tier, q);
}
