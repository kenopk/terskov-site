/**
 * Отладочный HUD частоты кадров: только при ?debug=fps в адресе (в
 * продакшен-интерфейс не входит, разметки страницы не касается). Свой rAF
 * меряет частоту страницы целиком (оба холста + DOM), раз в 0,5 с выводит
 * к/с, медиану и 95-й перцентиль кадра, длинные кадры и состояние ручек
 * качества сцены (провайдеры добавляют строки).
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

/** HUD или null, если ?debug=fps нет. */
export function createDebugHud(): DebugHud | null {
  if (!debugEnabled()) return null;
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
  let long = 0;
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
      count++;
    }
    last = t;
    if (t - lastPrint >= 500) {
      const span = (t - lastPrint) / 1000;
      const fps = lastPrint ? count / span : 0;
      lastPrint = t;
      count = 0;
      const lines = [
        `к/с      ${fps.toFixed(0).padStart(4)}`,
        `кадр p50 ${median(frames).toFixed(1).padStart(5)} мс`,
        `кадр p95 ${percentile(frames, 95).toFixed(1).padStart(5)} мс`,
        `> 50 мс  ${String(long).padStart(4)}`,
      ];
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

  return {
    add(name, provider) {
      providers.set(name, provider);
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(raf);
      el.remove();
      providers.clear();
    },
  };
}
