/**
 * «Черчение» (src/ui/draw-plan.ts, spec v3 §13): мягкий режим и отсутствие
 * наблюдателя дают конечный вид сразу; уже видимое при загрузке не перерисовывается;
 * ступенька ≤ 40 мс; длительности в рамках 300–700 мс на одно движение.
 * Запуск: npm run test:ui (node --experimental-strip-types).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DONE,
  DRAWN,
  DUR,
  STEP_MS,
  firstPass,
  stepDelay,
  totalMs,
} from '../../src/ui/draw-plan.ts';

interface Fake {
  top: number;
  bottom: number;
  cls: Set<string>;
  classList: { add(...t: string[]): void; contains(t: string): boolean };
}
function fake(top: number, bottom: number): Fake {
  const cls = new Set<string>();
  return {
    top,
    bottom,
    cls,
    classList: {
      add: (...t: string[]) => t.forEach((x) => cls.add(x)),
      contains: (t: string) => cls.has(t),
    },
  };
}
const rect = (el: Fake) => ({ top: el.top, bottom: el.bottom });
const page = () => [fake(100, 400), fake(1200, 1600), fake(3000, 3400)];

test('reduced-motion: конечный вид ставится сразу всем, наблюдать нечего', () => {
  const els = page();
  const rest = firstPass(els, { reduced: true, hasObserver: true, vh: 900 }, rect);
  assert.equal(rest.length, 0);
  for (const el of els) {
    assert.ok(el.cls.has(DRAWN), 'is-drawn');
    assert.ok(el.cls.has(DONE), 'is-done — анимация и will-change сняты');
  }
});

test('без IntersectionObserver — тоже сразу конечный вид', () => {
  const els = page();
  const rest = firstPass(els, { reduced: false, hasObserver: false, vh: 900 }, rect);
  assert.equal(rest.length, 0);
  assert.ok(els.every((el) => el.cls.has(DRAWN) && el.cls.has(DONE)));
});

test('полный режим: первый экран не перерисовывается, остальное ждёт входа в кадр', () => {
  const els = page();
  const rest = firstPass(els, { reduced: false, hasObserver: true, vh: 900 }, rect);
  assert.deepEqual(rest, [els[1], els[2]]);
  assert.ok(els[0]!.cls.has(DONE));
  assert.ok(!els[1]!.cls.has(DRAWN) && !els[2]!.cls.has(DRAWN));
});

test('ступенька ≤ 40 мс и не растёт бесконечно', () => {
  assert.ok(STEP_MS <= 40);
  assert.equal(stepDelay(0), 0);
  assert.equal(stepDelay(1), STEP_MS);
  assert.equal(stepDelay(-3), 0);
  assert.equal(stepDelay(100), stepDelay(10));
});

test('длительности одного движения — 300–700 мс, окно — 200 мс', () => {
  for (const k of ['frame', 'sweep', 'dim', 'leader'] as const) {
    assert.ok(DUR[k] >= 300 && DUR[k] <= 700, `${k}: ${DUR[k]}`);
  }
  assert.equal(DUR.dialog, 200);
  // Весь сценарий таблицы из 12 строк укладывается примерно в секунду.
  assert.ok(totalMs('table', 12) <= 1000, String(totalMs('table', 12)));
  assert.ok(totalMs('dim', 1) <= 1100, String(totalMs('dim', 1)));
});
