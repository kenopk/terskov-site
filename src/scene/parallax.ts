/**
 * Параллакс фото-слоёв (небо и холм). Слои — DOM-<picture> страницы (зона
 * full-stack), не WebGL: см. docs/scene/README.md §«Фон». Здесь только чистая
 * функция без three и DOM — её можно импортировать в основной бандл, не таща сцену.
 *
 * Правило концептолога (docs/design/concept.md, слой sky залит под линией
 * горизонта): холм движется только ВВЕРХ относительно неба, иначе под гребнем
 * откроется заливка. Функция это гарантирует при любых входных значениях.
 */

export interface ParallaxTokens {
  /** Сдвиг неба за всю страницу, доля высоты окна (motion-tokens: −3vh → −0.03). */
  sky: number;
  /** Сдвиг холма за всю страницу, доля высоты окна (−9vh → −0.09). */
  hill: number;
}

export const DEFAULT_PARALLAX: ParallaxTokens = { sky: -0.03, hill: -0.09 };

/** "−3vh" → −0.03; число возвращается как есть; мусор → fallback. */
export function parseVh(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const m = /^\s*(-?\d+(?:\.\d+)?)\s*vh\s*$/.exec(value);
    if (m && m[1]) return Number(m[1]) / 100;
  }
  return fallback;
}

/**
 * Смещения слоёв по Y в пикселях (отрицательное — вверх) для прогресса
 * страницы 0…1. hill ≤ sky всегда (холм не опускается относительно неба).
 * reduced=true — параллакс выключен (ТЗ §7, prefers-reduced-motion / «Пауза»).
 */
export function parallaxOffsets(
  progress: number,
  viewportHeight: number,
  tokens: ParallaxTokens = DEFAULT_PARALLAX,
  reduced = false,
): { sky: number; hill: number } {
  if (reduced || !(viewportHeight > 0)) return { sky: 0, hill: 0 };
  const p = Math.min(1, Math.max(0, Number.isFinite(progress) ? progress : 0));
  const sky = tokens.sky * viewportHeight * p;
  let hill = tokens.hill * viewportHeight * p;
  if (hill > sky) hill = sky; // холм только вверх относительно неба
  // −0 → 0, чтобы в CSS не попадало «-0px».
  return { sky: sky || 0, hill: hill || 0 };
}
