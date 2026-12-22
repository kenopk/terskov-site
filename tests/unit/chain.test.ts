/**
 * Размерная цепь опыта (src/lib/chain.ts, spec v3 §9): ось времени, длительности,
 * подписи. Запуск: npm run test:ui (node --experimental-strip-types).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chainGeometry, formatDuration, pluralIndex, tickLabel } from '../../src/lib/chain.ts';

const RU = { years: ['год', 'года', 'лет'] as [string, string, string], months: 'мес.' };
const EN = { years: ['yr', 'yr', 'yr'] as [string, string, string], months: 'mo' };
const ITEMS = [
  { start: '2026-03', end: null },
  { start: '2024-01', end: '2026-03' },
];

test('цепь на декабрь 2026: техник 2 года 2 мес., заведующий 9 мес.', () => {
  const g = chainGeometry(ITEMS, '2026-12');
  assert.equal(g.start, '2024-01');
  assert.equal(g.end, '2026-12');
  assert.equal(g.spans.length, 2);
  const [tech, head] = g.spans;
  assert.equal(tech!.months, 26);
  assert.equal(head!.months, 9);
  assert.equal(formatDuration(tech!.months, RU), '2 года 2 мес.');
  assert.equal(formatDuration(head!.months, RU), '9 мес.');
  assert.equal(formatDuration(tech!.months, EN), '2 yr 2 mo');
  assert.equal(head!.open, true);
  assert.equal(tech!.open, false);
  // Шкала честная: доли оси пропорциональны месяцам, промежутки стыкуются.
  assert.equal(tech!.a, 0);
  assert.equal(head!.b, 1);
  assert.ok(Math.abs(tech!.b - head!.a) < 1e-9);
  assert.ok(Math.abs(tech!.b - 26 / 35) < 1e-9);
});

test('засечки: начало, январи, смена должности, конец — по порядку', () => {
  const g = chainGeometry(ITEMS, '2026-12');
  assert.deepEqual(
    g.ticks.map((t) => `${t.month}:${t.kind}`),
    ['2024-01:major', '2025-01:year', '2026-01:year', '2026-03:split', '2026-12:major'],
  );
  const names = 'январь,февраль,март,апрель,май,июнь,июль,август,сентябрь,октябрь,ноябрь,декабрь'.split(',');
  assert.equal(tickLabel(g.ticks[0]!, names), 'январь 2024');
  assert.equal(tickLabel(g.ticks[1]!, names), '2025');
  assert.equal(tickLabel(g.ticks[3]!, names), 'март 2026');
  assert.equal(tickLabel(g.ticks.at(-1)!, names), 'декабрь 2026');
});

test('«сейчас» у посетителя позже сборки — открытый размер растёт', () => {
  const g = chainGeometry(ITEMS, '2027-05');
  assert.equal(g.spans[1]!.months, 14);
  assert.equal(formatDuration(14, RU), '1 год 2 мес.');
});

test('русские формы: 1 год, 2 года, 5 лет, 11 лет, 21 год, 0 мес.', () => {
  assert.deepEqual([1, 2, 4, 5, 11, 12, 14, 21, 22, 25].map(pluralIndex), [0, 1, 1, 2, 2, 2, 2, 0, 1, 2]);
  assert.equal(formatDuration(0, RU), '0 мес.');
  assert.equal(formatDuration(12, RU), '1 год');
  assert.equal(formatDuration(60, RU), '5 лет');
});
