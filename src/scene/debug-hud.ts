/**
 * Отладочный HUD частоты кадров: только при ?debug=fps в адресе (в
 * продакшен-интерфейс не входит, разметки страницы не касается). Свой rAF
 * меряет частоту страницы целиком (оба холста + DOM), раз в 0,5 с выводит
 * к/с, среднее за последние 5 с, медиану и 95-й перцентиль кадра, кадры
 * > 50 и > 100 мс, long tasks главного потока (PerformanceObserver 'longtask':
 * число и суммарная длительность за 5 с и всего), флаги замера (html[data-perf])
 * и состояние ручек качества сцены (провайдеры добавляют строки).
 * Без сцены (?scene=off) HUD создаёт каркас (src/main.ts) — тот же модуль.
 */
import { median, percentile } from './perf.ts';

export type HudProvider = () => Record<string, string | number | boolean | null>;

export interface DebugHud {
  add(name: string, provider: HudProvider): void;
  destroy(): void;
}

export function debugEnabled(): boolean {
  try {
    return new URLSearchParams(location.search).get('debug')?.split(',').includes('fps') ?? false;
  } catch {
    return false;
  }
}

let shared: DebugHud | null = null;

/** HUD или null, если ?debug=fps нет. Один на страницу (каркас и сцена делят его). */
export function createDebugHud(): DebugHud | null {
  if (!debugEnabled()) return null;
  if (shared) return shared;
  const el = document.createElement('pre');
  el.setAttribute('aria-hidden', 'true');
  el.dataset.sceneDebug = '';
  Object.assign(el.style, {
    position: 'fixed',
    right: '8px',
    bottom: '8px',
    zIndex: '2147483647',
    margin: '0',
    padding: '8px 10px',
    font: '11px/1.35 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
    color: '#E8F3FF',
    background: 'rgba(8, 12, 24, 0.78)',
    border: '1px solid rgba(160, 210, 255, 0.35)',
    borderRadius: '6px',
    pointerEvents: 'none',
    whiteSpace: 'pre',
    minWidth: '210px',
  } satisfies Partial<CSSStyleDeclaration>);
  document.body.appendChild(el);

  const providers = new Map<string, HudProvider>();
  const frames: number[] = [];
  /** Отметки кадров за последние 5 с (среднее к/с). */
  const stamps: number[] = [];
  const WINDOW_MS = 5000;
  let long = 0;
  let long100 = 0;
  /** Long tasks: [время начала, длительность] за последние 5 с + итог. */
  const tasks: Array<[number, number]> = [];
  let tasksTotal = 0;
  let tasksMs = 0;
  let observer: PerformanceObserver | null = null;
  try {
    if (PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      observer = new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          tasks.push([e.startTime, e.duration]);
          tasksTotal++;
          tasksMs += e.duration;
        }
      });
      observer.observe({ type: 'longtask', buffered: true });
    }
  } catch {
    observer = null;
  }
  const flags = document.documentElement.dataset.perf ?? '';
  let last = 0;
  let lastPrint = 0;
  let raf = 0;
  let count = 0;
  let destroyed = false;

  const tick = (t: number) => {
    if (destroyed) return;
    if (last) {
      const ms = t - last;
      frames.push(ms);
      if (frames.length > 240) frames.shift();
      if (ms > 50) long++;
      if (ms > 100) long100++;
      count++;
    }
    last = t;
    stamps.push(t);
    while (stamps.length && t - (stamps[0] as number) > WINDOW_MS) stamps.shift();
    if (t - lastPrint >= 500) {
      const span = (t - lastPrint) / 1000;
      const fps = lastPrint ? count / span : 0;
      lastPrint = t;
      count = 0;
      const span5 = stamps.length > 1 ? (t - (stamps[0] as number)) / 1000 : 0;
      const fps5 = span5 > 0 ? (stamps.length - 1) / span5 : 0;
      const cut = performance.now() - WINDOW_MS;
      while (tasks.length && (tasks[0] as [number, number])[0] < cut) tasks.shift();
      const ms5 = tasks.reduce((a, [, d]) => a + d, 0);
      const lines = [
        `к/с      ${fps.toFixed(0).padStart(4)}`,
        `к/с 5 с  ${fps5.toFixed(1).padStart(6)}`,
        `кадр p50 ${median(frames).toFixed(1).padStart(5)} мс`,
        `кадр p95 ${percentile(frames, 95).toFixed(1).padStart(5)} мс`,
        `> 50 мс  ${String(long).padStart(4)}`,
        `> 100 мс ${String(long100).padStart(4)}`,
        observer
          ? `long 5 с ${String(tasks.length).padStart(4)} · ${ms5.toFixed(0)} мс`
          : 'long     (нет API)',
        observer ? `long все ${String(tasksTotal).padStart(4)} · ${tasksMs.toFixed(0)} мс` : '',
        `флаги    ${flags || '—'}`,
      ].filter(Boolean);
      for (const [name, p] of providers) {
        lines.push(`— ${name}`);
        try {
          for (const [k, v] of Object.entries(p())) lines.push(`${k.padEnd(9)}${String(v)}`);
        } catch {
          lines.push('  (ошибка)');
        }
      }
      el.textContent = lines.join('\n');
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);

  shared = {
    add(name, provider) {
      providers.set(name, provider);
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      observer?.disconnect();
      el.remove();
      providers.clear();
      shared = null;
    },
  };
  return shared;
}
