/**
 * Геометрия подписей поверх сцены (src/ui/place.ts): прилёт дрона, выноски и
 * размерная линия листа 1 (spec v3 §6), подписи узлов в главах (QA-3 П2-3).
 * Запуск: npm run test:ui (node --experimental-strip-types).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  arrived,
  dimensionGeometry,
  inside,
  labelRect,
  leaderDir,
  leaderGeometry,
  layoutLabels,
  overlaps,
} from '../../src/ui/place.ts';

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

test('лист 1: характеристики не показываются, пока влёт не закончен; гистерезис по hover', () => {
  assert.equal(arrived(false, false, 1), false, 'влёт идёт — нет');
  assert.equal(arrived(true, false, 1), false, 'влёт идёт — нет, даже если были');
  assert.equal(arrived(false, true, 0.9), false, 'ещё не завис');
  assert.equal(arrived(false, true, 0.95), true, 'завис — да');
  assert.equal(arrived(true, true, 0.9), true, 'между порогами — прежнее решение');
  assert.equal(arrived(true, true, 0.84), false, 'ушёл в маршевый полёт — нет');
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
    const next = arrived(on, done, h);
    if (next !== on) flips++;
    on = next;
  }
  assert.equal(on, true);
  assert.equal(flips, 1, 'одно появление, без мигания на пороге');
});

test('выноска: точка → наклон 30–60° → полка; номер над полкой', () => {
  const pt = { x: 600, y: 300 };
  for (const dir of ['left', 'right'] as const) {
    const g = leaderGeometry(pt, dir, { len: 56, angle: 50, shelf: 28 });
    const dx = g.knee.x - pt.x;
    const dy = pt.y - g.knee.y;
    const angle = (Math.atan2(dy, Math.abs(dx)) * 180) / Math.PI;
    assert.ok(angle >= 30 && angle <= 60, `угол ${angle}`);
    assert.equal(g.knee.y, g.end.y, 'полка горизонтальна');
    assert.equal(Math.abs(g.end.x - g.knee.x), 28);
    assert.ok(dir === 'right' ? g.end.x > g.knee.x : g.end.x < g.knee.x, 'полка в сторону выноски');
    assert.ok(g.text.y < g.knee.y, 'номер над полкой');
  }
  // Угол вне 30–60 приводится к границе (выноска не горизонтальна и не вертикальна).
  const flat = leaderGeometry(pt, 'right', { angle: 5 });
  assert.ok(pt.y - flat.knee.y > 0);
});

test('выноска: сторона — от центра дрона, одна на раскладку (не прыгает при покачивании)', () => {
  const drone = { x: 500, y: 200, w: 600, h: 200 };
  assert.equal(leaderDir({ x: 560, y: 260 }, drone), 'left');
  assert.equal(leaderDir({ x: 1000, y: 260 }, drone), 'right');
  // callouts.ts закрепляет сторону: точка у центра при сдвиге дрона ±40 px дала бы
  // разные стороны — поэтому сторона выбирается один раз.
  const near = { x: 801, y: 260 };
  const sides = [-40, 0, 40].map((d) => leaderDir(near, { ...drone, x: drone.x + d }));
  assert.ok(new Set(sides).size > 1, 'без закрепления сторона менялась бы');
});

test('размер размаха: по краям силуэта, ниже дрона, выносные за линию на 6 px', () => {
  const drone = { x: 500, y: 200, w: 600, h: 200 };
  const d = dimensionGeometry(drone, 260, 28);
  assert.equal(d.a.x, 500);
  assert.equal(d.b.x, 1100);
  assert.equal(d.a.y, 428);
  assert.equal(d.a.y, d.b.y, 'линия горизонтальна');
  assert.equal(d.extA[0].y, 260, 'выносная от уровня крыла');
  assert.equal(d.extA[1].y, d.a.y + 6);
  assert.equal(d.text.x, 800);
  assert.ok(d.text.y < d.a.y, 'подпись над линией');
});
