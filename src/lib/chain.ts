/**
 * Размерная цепь опыта (spec §9): честная шкала длительностей по оси времени.
 * Чистые функции без DOM — их зовут и пререндер (src/prerender/pages/chain.ts), и
 * клиент (src/ui/experience.ts: «сейчас» — текущий месяц посетителя); тест —
 * tests/unit/chain.test.ts.
 */

/** Месяц «ГГГГ-ММ». */
export type MonthKey = string;

export const monthIndex = (k: MonthKey): number => {
  const [y, m] = k.split('-').map(Number);
  return (y ?? 0) * 12 + ((m ?? 1) - 1);
};

export const monthKey = (d: Date): MonthKey =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

const keyOf = (i: number): MonthKey =>
  `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;

export interface ChainInput {
  start: MonthKey;
  /** null — по настоящее время. */
  end: MonthKey | null;
}

export interface ChainSpan {
  /** Доли оси 0…1. */
  a: number;
  b: number;
  months: number;
  /** Открытый конец («по настоящее время»): штриховая, без правой стрелки. */
  open: boolean;
  from: MonthKey;
  to: MonthKey;
}

export interface ChainTick {
  month: MonthKey;
  x: number;
  /** major — начало и конец оси (месяц и год), split — смена должности, year — январь. */
  kind: 'major' | 'split' | 'year';
}

export interface ChainGeometry {
  start: MonthKey;
  end: MonthKey;
  spans: ChainSpan[];
  ticks: ChainTick[];
}

/**
 * Геометрия цепи: ось от самого раннего начала до `now` (не раньше последнего конца).
 * Промежутки — в порядке входа (по времени), засечки — начало, январи, смены, конец.
 */
export function chainGeometry(items: readonly ChainInput[], now: MonthKey): ChainGeometry {
  const sorted = [...items].sort((p, q) => monthIndex(p.start) - monthIndex(q.start));
  const s0 = monthIndex(sorted[0]?.start ?? now);
  const ends = sorted.map((it) => (it.end ? monthIndex(it.end) : monthIndex(now)));
  const e0 = Math.max(monthIndex(now), ...ends, s0 + 1);
  const len = e0 - s0;
  const x = (i: number) => (i - s0) / len;
  const spans: ChainSpan[] = sorted.map((it, k) => {
    const a = monthIndex(it.start);
    const b = ends[k] ?? e0;
    return {
      a: x(a),
      b: x(b),
      months: Math.max(0, b - a),
      open: it.end === null,
      from: it.start,
      to: it.end ?? keyOf(e0),
    };
  });
  const splits = new Set(sorted.slice(1).map((it) => monthIndex(it.start)));
  const ticks: ChainTick[] = [{ month: keyOf(s0), x: 0, kind: 'major' }];
  for (let i = s0 + 1; i < e0; i++) {
    if (splits.has(i)) ticks.push({ month: keyOf(i), x: x(i), kind: 'split' });
    else if (i % 12 === 0) ticks.push({ month: keyOf(i), x: x(i), kind: 'year' });
  }
  ticks.push({ month: keyOf(e0), x: 1, kind: 'major' });
  return { start: keyOf(s0), end: keyOf(e0), spans, ticks };
}

export interface DurationWords {
  /** Формы слова «год»: 1, 2–4, 5+ (по-английски все три — «yr»). */
  years: [string, string, string];
  months: string;
}

/** Русская форма числительного: 1 год, 2 года, 5 лет, 11 лет, 21 год. */
export function pluralIndex(n: number): 0 | 1 | 2 {
  const d = n % 10;
  const h = n % 100;
  if (d === 1 && h !== 11) return 0;
  if (d >= 2 && d <= 4 && (h < 12 || h > 14)) return 1;
  return 2;
}

/** «2 года 2 мес.», «9 мес.», «1 год» / «2 yr 2 mo». */
export function formatDuration(months: number, w: DurationWords): string {
  const y = Math.floor(months / 12);
  const m = months % 12;
  const parts: string[] = [];
  if (y) parts.push(`${y} ${w.years[pluralIndex(y)]}`);
  if (m || !y) parts.push(`${m} ${w.months}`);
  return parts.join(' ');
}

/** Подпись засечки: «январь 2024» (major, split), «2025» (year). */
export function tickLabel(t: ChainTick, monthNames: readonly string[]): string {
  const [y, mm] = t.month.split('-');
  if (t.kind === 'year') return y ?? '';
  return `${monthNames[Number(mm) - 1] ?? mm} ${y}`;
}
