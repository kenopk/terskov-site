/**
 * Раскладка чипов дрона и подписей узлов (src/ui/place.ts): QA-3 П1-2, П2-3.
 * Запуск: npm run test:ui (node --experimental-strip-types).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chipsArrived,
  inside,
  labelRect,
  layoutLabels,
  overlaps,
  placeChips,
  placeChipsSide,
  type Rect,
} from '../../src/ui/place.ts';

const CHIPS = [
  { w: 230, h: 30 },
  { w: 210, h: 30 },
  { w: 250, h: 30 },
  { w: 150, h: 26 }, // «Модель временная»
];

function check(layout: ReturnType<typeof placeChips>, obstacles: Rect[], bounds: Rect, clear = 16) {
  layout.forEach((p, i) => {
    if (!p) return;
    const r = { x: p.x, y: p.y, ...CHIPS[i]! };
    assert.ok(inside(r, bounds), `чип ${i} за краем: ${JSON.stringify(r)}`);
    for (const o of obstacles) assert.ok(!overlaps(r, o, clear), `чип ${i} на препятствии ${JSON.stringify(o)}`);
  });
  // Чипы не налезают друг на друга.
  const rs = layout.flatMap((p, i) => (p ? [{ x: p.x, y: p.y, ...CHIPS[i]! }] : []));
  for (let a = 0; a < rs.length; a++)
    for (let b = a + 1; b < rs.length; b++) assert.ok(!overlaps(rs[a]!, rs[b]!), 'чипы налезают');
}

test('1920: случай из QA-3 (чипы стояли на «Александр»)', () => {
  const name = { x: 90, y: 115, w: 781, h: 292 }; // h1 по getBoundingClientRect из отчёта
  const plate = { x: 90, y: 430, w: 560, h: 300 };
  const bounds = { x: 24, y: 105, w: 1872, h: 824 };
  const layout = placeChips({
    drone: { x: 793, y: 100, w: 980, h: 260 },
    sizes: CHIPS,
    hasNote: true,
    obstacles: [name, plate],
    bounds,
    mode: 'column',
  });
  check(layout, [name, plate], bounds);
  assert.ok(layout[3], 'пометка «модель временная» видна');
  assert.ok(layout.filter(Boolean).length >= 2, 'хотя бы один чип и пометка');
});

test('нет места нигде — всё скрыто, а не поверх имени', () => {
  const bounds = { x: 0, y: 0, w: 400, h: 300 };
  const wall = { x: 0, y: 0, w: 400, h: 300 };
  const layout = placeChips({
    drone: { x: 100, y: 100, w: 100, h: 100 },
    sizes: CHIPS,
    hasNote: true,
    obstacles: [wall],
    bounds,
    mode: 'column',
  });
  assert.deepEqual(layout, [null, null, null, null]);
});

test('все ширины 360…2560: чипы никогда не пересекают имя и плашку', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  let shownTotal = 0;
  for (let k = 0; k < 3000; k++) {
    const vw = 360 + Math.round(rnd() * 2200);
    const vh = 560 + Math.round(rnd() * 900);
    const top = 64 + rnd() * 40;
    const bounds = { x: 16, y: top, w: vw - 32, h: vh - top - 16 };
    const nameH = vh * (0.15 + rnd() * 0.25);
    const name = { x: 16 + rnd() * 80, y: top + rnd() * 40, w: vw * (0.3 + rnd() * 0.5), h: nameH };
    const plate = { x: name.x, y: name.y + nameH + 20, w: vw * 0.35, h: vh * 0.3 };
    const dw = vw * (0.3 + rnd() * 0.5);
    const drone = { x: vw * rnd() * 0.6, y: top + rnd() * vh * 0.6, w: dw, h: dw * 0.4 };
    const mode = vw < 768 ? 'row' : 'column';
    const layout = placeChips({ drone, sizes: CHIPS, hasNote: true, obstacles: [name, plate], bounds, mode });
    check(layout, [name, plate], bounds);
    shownTotal += layout.filter(Boolean).length;
  }
  assert.ok(shownTotal > 3000, `в большинстве случаев что-то показано (${shownTotal})`);
});

test('подписи узлов: тесная группа раздвигается, минимум 2 видимых, лишние — в список', () => {
  const bounds = { x: 0, y: 80, w: 1920, h: 873 };
  const plate = { x: 72, y: 600, w: 760, h: 300 };
  const labels = ['a', 'b', 'c', 'd'].map((id, i) => ({ id, x: 1200 + i * 4, y: 400 + i * 3, w: 160, h: 34 }));
  const { placed, overflow } = layoutLabels(labels, { obstacles: [plate], bounds });
  assert.ok(placed.size >= 2);
  assert.equal(placed.size + overflow.length, 4);
  const rects = [...placed].map(([id, p]) => labelRect(labels.find((l) => l.id === id)!, p));
  for (let a = 0; a < rects.length; a++)
    for (let b = a + 1; b < rects.length; b++) assert.ok(!overlaps(rects[a]!, rects[b]!), 'подписи налезают');
  for (const r of rects) assert.ok(!overlaps(r, plate), 'подпись на плашке текста');
});

test('подписи узлов: якорь под шапкой — подпись не уходит за верх', () => {
  const bounds = { x: 0, y: 80, w: 1920, h: 873 };
  const labels = [
    { id: 'a', x: 1300, y: 70, w: 150, h: 34 },
    { id: 'b', x: 1500, y: 500, w: 150, h: 34 },
  ];
  const { placed } = layoutLabels(labels, { obstacles: [], bounds });
  for (const [id, p] of placed) assert.ok(inside(labelRect(labels.find((l) => l.id === id)!, p), bounds));
  assert.equal(placed.size, 2);
});

test('подписи узлов: прошлое решение сохраняется (без дрожания)', () => {
  const bounds = { x: 0, y: 0, w: 1920, h: 1080 };
  const labels = [{ id: 'a', x: 800, y: 500, w: 150, h: 34 }];
  const prev = new Map([['a', { right: false, dy: 0 }]]);
  const { placed } = layoutLabels(labels, { obstacles: [], bounds, prev });
  assert.deepEqual(placed.get('a'), { right: false, dy: 0 });
});

/* ---------- v7: чипы после прилёта, одна сторона (замечание владельца «прыгают») ---------- */

test('чипы: не показываются, пока влёт не закончен; гистерезис по hover', () => {
  assert.equal(chipsArrived(false, false, 1), false, 'влёт идёт — нет');
  assert.equal(chipsArrived(true, false, 1), false, 'влёт идёт — нет, даже если были');
  assert.equal(chipsArrived(false, true, 0.9), false, 'ещё не завис');
  assert.equal(chipsArrived(false, true, 0.95), true, 'завис — да');
  assert.equal(chipsArrived(true, true, 0.9), true, 'между порогами — прежнее решение');
  assert.equal(chipsArrived(true, true, 0.84), false, 'ушёл в маршевый полёт — нет');
  // Последовательность влёта: hover растёт, introDone приходит в конце — показ один раз, без мигания.
  let on = false;
  let flips = 0;
  const seq: [boolean, number][] = [
    [false, 0.2],
    [false, 0.7],
    [false, 0.97],
    [true, 0.96],
    [true, 0.94],
    [true, 0.96],
    [true, 0.93],
  ];
  for (const [done, h] of seq) {
    const next = chipsArrived(on, done, h);
    if (next !== on) flips++;
    on = next;
  }
  assert.equal(on, true);
  assert.equal(flips, 1, 'одно появление, без мигания на пороге');
});

test('чипы: закреплённая сторона не меняется при сдвиге дрона ±40 px', () => {
  const name = { x: 90, y: 115, w: 700, h: 200 };
  const bounds = { x: 24, y: 80, w: 1392, h: 796 };
  const base = { x: 760, y: 260, w: 420, h: 200 };
  const input = (dx: number, dy: number) => ({
    drone: { x: base.x + dx, y: base.y + dy, w: base.w, h: base.h },
    sizes: CHIPS,
    hasNote: true,
    obstacles: [name],
    bounds,
    mode: 'column' as const,
  });
  const first = placeChipsSide(input(0, 0));
  assert.ok(first.side, 'сторона выбрана');
  for (let dx = -40; dx <= 40; dx += 8)
    for (let dy = -40; dy <= 40; dy += 8) {
      const r = placeChipsSide({ ...input(dx, dy), side: first.side! });
      assert.ok(r.side === first.side || r.side === null, `сторона сменилась: ${r.side}`);
      check(r.layout, [name], bounds);
    }
});

test('чипы: закреплённая сторона без места — скрыты, а не на другой стороне', () => {
  const bounds = { x: 0, y: 0, w: 1400, h: 900 };
  const wallLeft = { x: 0, y: 0, w: 700, h: 900 };
  const drone = { x: 720, y: 300, w: 300, h: 150 };
  const free = placeChipsSide({ drone, sizes: CHIPS, hasNote: true, obstacles: [wallLeft], bounds, mode: 'column' });
  assert.equal(free.side, 'right', 'слева стена — справа');
  const lockedLeft = placeChipsSide({
    drone,
    sizes: CHIPS,
    hasNote: true,
    obstacles: [wallLeft],
    bounds,
    mode: 'column',
    side: 'left',
  });
  assert.equal(lockedLeft.side, null);
  assert.deepEqual(lockedLeft.layout, [null, null, null, null]);
});

test('чипы, телефон: ряд под дроном, если помещается', () => {
  const bounds = { x: 16, y: 64, w: 358, h: 760 };
  const r = placeChipsSide({
    drone: { x: 40, y: 200, w: 300, h: 140 },
    sizes: [
      { w: 150, h: 28 },
      { w: 150, h: 28 },
      { w: 140, h: 24 },
    ],
    hasNote: true,
    obstacles: [],
    bounds,
    mode: 'row',
  });
  assert.equal(r.side, 'under');
});
