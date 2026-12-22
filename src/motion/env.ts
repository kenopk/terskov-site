/**
 * Режим движения страницы (docs/motion/system-v2.md §3): `full` | `soft`.
 * Порядок выбора: ?motion=full|soft (для показов, не запоминается) →
 * выбор пользователя кнопкой «Анимации» (localStorage site.motion; старое
 * 'paused' → soft) → системная prefers-reduced-motion (reduce → soft) → full.
 * Тот же порядок повторяет встроенный скрипт в <head> (layout.ts), он ставит
 * html[data-motion] и html[data-motion-source] до первой отрисовки.
 * Таблица движения — motion-tokens.json (импорт по ключам).
 */
import { easing, langSwitch, scroll, mobile } from '../../motion-tokens.json';

/** Таблица движения страницы (v3: только прокрутка, смена языка, кривые). */
export const T = { easing, langSwitch, scroll, mobile };

export type MotionMode = 'full' | 'soft';
/** Откуда взят режим: параметр адреса, выбор пользователя, система, по умолчанию. */
export type MotionSource = 'url' | 'user' | 'system' | 'default';

export const MOTION_KEY = 'site.motion';
const reducedMq = matchMedia('(prefers-reduced-motion: reduce)');
const mobileMq = matchMedia(mobile.breakpoint);

const asMode = (v: string | null | undefined): MotionMode | null =>
  v === 'full' || v === 'soft' ? v : v === 'paused' ? 'soft' : null;

function readUrlMode(): MotionMode | null {
  try {
    const v = new URLSearchParams(location.search).get('motion');
    return v === 'full' || v === 'soft' ? v : null;
  } catch {
    return null;
  }
}

function readStoredMode(): MotionMode | null {
  try {
    return asMode(localStorage.getItem(MOTION_KEY));
  } catch {
    return null; // песочница без storage
  }
}

let urlMode = readUrlMode();
let userMode = readStoredMode();
const listeners = new Set<() => void>();

function resolve(): { mode: MotionMode; source: MotionSource } {
  if (urlMode) return { mode: urlMode, source: 'url' };
  if (userMode) return { mode: userMode, source: 'user' };
  if (reducedMq.matches) return { mode: 'soft', source: 'system' };
  return { mode: 'full', source: 'default' };
}

let state = resolve();

function publish(): void {
  const prev = state;
  state = resolve();
  const html = document.documentElement;
  html.dataset.motion = state.mode;
  html.dataset.motionSource = state.source;
  if (prev.mode !== state.mode || prev.source !== state.source) listeners.forEach((fn) => fn());
}

export const motion = {
  /** Текущий режим: полный или мягкий. */
  get mode(): MotionMode {
    return state.mode;
  },
  /** Откуда взят режим (url, user, system, default). */
  get source(): MotionSource {
    return state.source;
  },
  /** Системная настройка «уменьшить движение». */
  get system(): boolean {
    return reducedMq.matches;
  },
  /** Мягкий режим: без крупных перемещений, параллакса, Lenis и петель. */
  get reduced(): boolean {
    return state.mode === 'soft';
  },
  get mobile(): boolean {
    return mobileMq.matches;
  },
  /** Выбор пользователя (кнопка «Движение»): запоминается и главнее системы и ?motion. */
  setMode(mode: MotionMode): void {
    userMode = mode;
    urlMode = null;
    try {
      localStorage.setItem(MOTION_KEY, mode);
    } catch {
      /* песочница / приватный режим: выбор живёт до перезагрузки */
    }
    publish();
  },
  toggle(): void {
    motion.setMode(state.mode === 'full' ? 'soft' : 'full');
  },
  /** Вызывается при смене режима или его источника. Возвращает отписку. */
  onChange(fn: () => void): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};

// Атрибуты могли быть поставлены встроенным скриптом; выровнять с этим модулем.
publish();
// Смена системной настройки на лету меняет режим, только если пользователь не выбирал.
reducedMq.addEventListener('change', publish);
