/**
 * «Черчение» (src/ui/draw-plan.ts, spec v3 §13): мягкий режим и отсутствие
 * наблюдателя дают конечный вид сразу; уже видимое при загрузке не перерисовывается;
 * прокрученное мимо (якорь, End, высотомер) — сразу конечный вид (QA-10 П1);
 * ступенька ≤ 40 мс; линии 600–900 мс, строки ждут ≤ 1 с; CSS совпадает с DUR и
 * прячет только под html.draw-ready.
 * Запуск: npm run test:ui (node --experimental-strip-types).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  DONE,
  DRAWN,
  DUR,
  ENTER,
  STEP_MS,
  firstPass,
  rowDelay,
  sortByView,
  stepDelay,
  totalMs,
  verdict,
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

test('загрузка с #якорем: всё в окне и выше — сразу конечный вид, ниже — ждёт', () => {
  // Окно прокручено к листу 3: лист 1–2 выше окна, лист 3 в окне, лист 4 ниже.
  const els = [fake(-2400, -2000), fake(-900, -300), fake(120, 700), fake(1300, 1800)];
  const rest = firstPass(els, { reduced: false, hasObserver: true, vh: 900 }, rect);
  assert.deepEqual(rest, [els[3]]);
  assert.ok(els.slice(0, 3).every((el) => el.cls.has(DONE)));
});

test('verdict: выше окна — settle, в окне — play, у нижнего края и ниже — wait', () => {
  const vh = 900;
  assert.equal(verdict({ top: -800, bottom: -10 }, vh), 'settle', 'прокручено мимо');
  assert.equal(verdict({ top: -200, bottom: 50 }, vh), 'play', 'хвост ещё в окне');
  assert.equal(verdict({ top: 300, bottom: 600 }, vh), 'play');
  assert.equal(verdict({ top: vh * (1 - ENTER) - 1, bottom: 2000 }, vh), 'play');
  assert.equal(verdict({ top: vh * (1 - ENTER) + 1, bottom: 2000 }, vh), 'wait');
  assert.equal(verdict({ top: 1400, bottom: 1800 }, vh), 'wait');
  // Скрыт на этой ширине (display: none): прямоугольник нулевой — не ждать вечно.
  assert.equal(verdict({ top: 0, bottom: 0 }, vh), 'settle');
  // Высокий элемент (таблица выше окна) начинает рисоваться, как только верх вошёл.
  assert.equal(verdict({ top: 700, bottom: 4000 }, vh), 'play');
});

test('прыжок по высотомеру / End / #education: пройденные листы не остаются пустыми', () => {
  // После прыжка к листу 5: листы 2–4 над окном, штамп листа 5 в окне.
  const sheets = {
    s2: { top: -3200, bottom: -2600 },
    s3: { top: -2100, bottom: -1500 },
    s4: { top: -1200, bottom: -150 },
    s5: { top: 160, bottom: 640 },
    after: { top: 1200, bottom: 1500 },
  };
  const v = sortByView(Object.keys(sheets), 900, (k) => sheets[k as keyof typeof sheets]);
  assert.deepEqual(v.settle, ['s2', 's3', 's4']);
  assert.deepEqual(v.play, ['s5']);
  assert.deepEqual(v.wait, ['after']);
});

test('PageDown на 500×844: лист, который занял окно, рисуется, следующий ждёт', () => {
  const v = sortByView(
    [
      { id: 'head', top: 40, bottom: 120 },
      { id: 'table', top: 140, bottom: 1400 },
      { id: 'next', top: 1500, bottom: 1900 },
    ],
    844,
    (r) => r,
  );
  assert.deepEqual(
    v.play.map((r) => r.id),
    ['head', 'table'],
  );
  assert.deepEqual(
    v.wait.map((r) => r.id),
    ['next'],
  );
});

test('длительности: линии 600–900 мс, строки ждут ≤ 1 с, выноски и окно — как было', () => {
  for (const k of ['sweep', 'dim'] as const) {
    assert.ok(DUR[k] >= 600 && DUR[k] <= 900, `${k}: ${DUR[k]}`);
  }
  assert.ok(DUR.frame >= 300 && DUR.frame <= 700);
  assert.ok(DUR.leader >= 300 && DUR.leader <= 700);
  assert.equal(DUR.dialog, 200);
  // Последняя строка длинной таблицы (ступенька упирается в STEP_CAP) начинает ≤ 1 с.
  assert.ok(rowDelay(100) <= 1000, String(rowDelay(100)));
  assert.ok(DUR.dimText + 40 <= 1000, 'подписи цепи');
  // Весь сценарий — около секунды, не дольше 1,1 с.
  assert.ok(totalMs('table', 12) <= 1100, String(totalMs('table', 12)));
  assert.ok(totalMs('dim', 1) <= 1100, String(totalMs('dim', 1)));
  assert.ok(totalMs('table', 1) >= DUR.sweep);
});

const css = readFileSync(new URL('../../src/styles/v3.css', import.meta.url), 'utf8');
const block = css.slice(css.indexOf('@keyframes draw-clip'), css.indexOf('.leaders.is-drawing'));

test('v3.css «черчение»: длительности совпадают с DUR', () => {
  assert.ok(block.length > 0, 'блок «черчение» найден');
  const s = (ms: number) => `${ms / 1000}s`;
  assert.match(block, new RegExp(`\\.is-done\\) \\{\\s*animation: draw-clip ${s(DUR.sweep)} `));
  assert.match(block, new RegExp(`draw-in ${s(DUR.text)} [^;]+;\\s*animation-delay: calc\\(${DUR.textDelay}ms \\+ var\\(--i, 0\\) \\* ${STEP_MS}ms\\)`));
  assert.match(block, new RegExp(`\\.chain__line \\{[^}]*draw-clip ${s(DUR.dim)} `));
  assert.match(block, new RegExp(`calc\\(${DUR.dimText}ms \\+ var\\(--k, 0\\) \\* 40ms\\)`));
});

test('v3.css: непрорисованное прячется только под html.draw-ready (скрипт не запустился — всё видно)', () => {
  // Каждое правило, где есть :not(.is-drawn), начинается с html.draw-ready.
  const rules = css.split('}').filter((r) => r.includes(':not(.is-drawn)'));
  assert.ok(rules.length >= 2, 'правила скрытия найдены');
  for (const r of rules) {
    const sel = r.slice(0, r.indexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    for (const part of sel.split(/,(?![^(]*\))/)) {
      assert.ok(part.trim().startsWith("html.draw-ready[data-motion='full']"), part.trim());
    }
  }
});
