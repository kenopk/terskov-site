/**
 * Флаги изоляции производительности (только адресная строка, в интерфейс не входят):
 *
 *   ?nosun        — диск солнца рисует шейдер фона (без DOM-спрайта [data-scene-sun])
 *   ?noglass      — стекло без backdrop-filter везде (плотная заливка той же плашки)
 *   ?noheaderfx   — шапка неподвижна: без авто-прятания, докрутки и перехода translate
 *   ?nobgfx       — без слоёв неба по фазам (.stage__env::before/::after), растушёвок
 *                   mask-image (листы, постеры, кадр дрона) и градиента-шторки подвала
 *   ?scene=off    — без WebGL (было раньше, src/lib/capabilities.ts)
 *   ?debug=fps    — HUD: к/с, среднее за 5 с, кадры > 50/100 мс, long tasks
 *
 * Флаги можно сочетать: ?nosun&noglass&debug=fps. Ставятся один раз при загрузке в
 * html[data-perf~='…'] (CSS) — во время прокрутки корень не меняется.
 */
export const PERF_FLAGS = ['nosun', 'noglass', 'noheaderfx', 'nobgfx'] as const;
export type PerfFlag = (typeof PERF_FLAGS)[number];

/** Флаги из строки запроса (`?nosun`, `?nosun=1`, `?perf=nosun,noglass`). */
export function parsePerfFlags(search: string): PerfFlag[] {
  let q: URLSearchParams;
  try {
    q = new URLSearchParams(search);
  } catch {
    return [];
  }
  const list = (q.get('perf') ?? '').split(',').map((s) => s.trim());
  return PERF_FLAGS.filter((f) => {
    if (list.includes(f)) return true;
    if (!q.has(f)) return false;
    const v = q.get(f);
    return v !== '0' && v !== 'false' && v !== 'off';
  });
}

/** Записать флаги в html[data-perf] (один раз при загрузке). */
export function applyPerfFlags(
  html = document.documentElement,
  search = location.search,
): PerfFlag[] {
  const flags = parsePerfFlags(search);
  if (flags.length) html.dataset.perf = flags.join(' ');
  return flags;
}

/** Флаг включён (читает html[data-perf], поставленный applyPerfFlags). */
export function perfFlag(flag: PerfFlag, html = document.documentElement): boolean {
  return (html.dataset.perf ?? '').split(' ').includes(flag);
}
