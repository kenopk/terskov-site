/**
 * Запасное небо по теме (QA-8 П1-1). CSS-кадр пресета (fallback.ts) считается
 * моделью сцены и для дня может выйти тёмным (стратосфера), а текст дня — тёмный
 * (--ink). Правило макета §6: небо под именем днём не темнее theme.sky.light,
 * ночью не светлее theme.sky.dark. Здесь опорные цвета кадра доводятся до этого
 * предела: днём — подмешиванием белого, ночью — чёрного; оттенок сохраняется.
 * Без зависимостей: импортируют пререндер (src/prerender/env.ts) и браузер
 * (src/lib/scene-bridge.ts).
 */
export type SkyTheme = 'light' | 'dark';
export interface SkyStop {
  /** Позиция по высоте окна, % (0 — верх). */
  at: number;
  hex: string;
}

const lin = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

function rgbOf(hex: string): [number, number, number] {
  const h = hex.trim().replace('#', '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
  const n = parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const hexOf = (c: readonly number[]) =>
  '#' +
  c
    .map((v) =>
      Math.round(Math.min(255, Math.max(0, v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')
    .toUpperCase();

/** Относительная яркость WCAG. */
export function luminance(hex: string): number {
  const [r, g, b] = rgbOf(hex).map((v) => lin(v / 255)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** Контраст WCAG двух цветов. */
export function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Запас к порогу 4,5:1 — на округление hex и сглаживание шрифта. */
const MIN_CONTRAST = 4.6;

/** Предельная яркость неба: limit и (если даны) контраст ≥ 4,5:1 каждого цвета текста. */
export function skyTarget(limit: string, theme: SkyTheme, inks: readonly string[] = []): number {
  let t = luminance(limit);
  for (const ink of inks) {
    const li = luminance(ink);
    t =
      theme === 'light'
        ? Math.max(t, MIN_CONTRAST * (li + 0.05) - 0.05)
        : Math.min(t, (li + 0.05) / MIN_CONTRAST - 0.05);
  }
  return Math.min(1, Math.max(0, t));
}

/**
 * Цвет неба в пределе темы: днём не темнее limit, ночью не светлее limit
 * (и с контрастом ≥ 4,5:1 к цветам inks). Уже в пределе — без изменений.
 */
export function clampSky(
  hex: string,
  limit: string,
  theme: SkyTheme,
  inks: readonly string[] = [],
): string {
  const target = skyTarget(limit, theme, inks);
  const L = luminance(hex);
  if (theme === 'light' ? L >= target : L <= target) return hex.toUpperCase();
  const c = rgbOf(hex);
  const to = theme === 'light' ? 255 : 0;
  const mix = (t: number) => hexOf(c.map((v) => v + (to - v) * t));
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    const ok = theme === 'light' ? luminance(mix(mid)) >= target : luminance(mix(mid)) <= target;
    if (ok) hi = mid;
    else lo = mid;
  }
  return mix(hi);
}

export const themedSkyStops = (
  stops: readonly SkyStop[],
  limit: string,
  theme: SkyTheme,
  inks: readonly string[] = [],
): SkyStop[] => stops.map((s) => ({ at: s.at, hex: clampSky(s.hex, limit, theme, inks) }));

/**
 * Дневной кадр ближе к ватману (QA-10, арт-директор п. 5): опорные цвета
 * подмешиваются к холодному оттенку tint (theme.sky.tint) на долю mix
 * (theme.sky.tintMix) — серо-сиреневое небо стратосферы становится холодным
 * серо-голубым, перепад по высоте сохраняется. Предел яркости и контраст —
 * в daySkyStops.
 */
export function tintSky(hex: string, tint: string, mix: number): string {
  const k = Math.min(1, Math.max(0, mix));
  const a = rgbOf(hex);
  const b = rgbOf(tint);
  return hexOf(a.map((v, i) => v + ((b[i] as number) - v) * k));
}

/**
 * Небо дня: сначала предел темы (тёмная стратосфера осветляется белым), затем
 * подмес к ватману, затем снова предел и контраст текста ≥ 4,5:1 (подмес мог
 * чуть притемнить светлый цвет).
 */
export const daySkyStops = (
  stops: readonly SkyStop[],
  tint: string,
  mix: number,
  limit: string,
  inks: readonly string[] = [],
): SkyStop[] =>
  themedSkyStops(
    themedSkyStops(stops, limit, 'light', inks).map((s) => ({
      at: s.at,
      hex: tintSky(s.hex, tint, mix),
    })),
    limit,
    'light',
    inks,
  );

export const skyGradient = (stops: readonly SkyStop[]): string =>
  `linear-gradient(180deg, ${stops.map((s) => `${s.hex} ${s.at}%`).join(', ')})`;

/** Разобрать linear-gradient(180deg, #hex N%, …) обратно в опорные цвета. */
export function parseSkyGradient(css: string): SkyStop[] {
  const out: SkyStop[] = [];
  for (const m of css.matchAll(/(#[0-9a-fA-F]{3,6})\s+([\d.]+)%/g)) {
    out.push({ hex: m[1] as string, at: Number(m[2]) });
  }
  return out;
}
