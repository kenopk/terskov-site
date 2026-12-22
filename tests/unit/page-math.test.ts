/**
 * Чистая математика прокрутки главной (src/ui/page-math.ts): QA-4 П2-2, П2-3, П3.
 * Запуск: npm run test:ui (node --experimental-strip-types).
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  REST,
  captureAnchor,
  chapterLabelsOn,
  chapterPosterShown,
  chapterProgress,
  keyStop,
  landedAtAnchor,
  nextStop,
  restOffsetOf,
  restoreY,
  type Block,
} from '../../src/ui/page-math.ts';

const VH = 897;
const CH = Math.round(1.7 * VH); // глава 170svh (v3)

test('точка покоя: 0,55 закреплённого пути; нелипкая глава — 0', () => {
  assert.equal(restOffsetOf(CH, VH), Math.round(REST * (CH - VH)));
  assert.equal(restOffsetOf(VH, VH), 0);
  // В точке покоя прогресс ровно REST.
  assert.ok(Math.abs(chapterProgress(-restOffsetOf(CH, VH), CH, VH) - REST) < 0.001);
});

test('якорь #project-…: верх под шапкой (88 px) — браузер довёл, ведём к покою', () => {
  assert.ok(landedAtAnchor(88, 88)); // QA-4 П2-2: раньше ждали |top| < 4
  assert.ok(landedAtAnchor(0.5, 88)); // без scroll-padding
  assert.ok(!landedAtAnchor(-600, 88)); // восстановление прокрутки увело — не трогаем
  assert.ok(!landedAtAnchor(40, 88));
});

test('PageDown: от покоя к покою, после последней главы — индекс проектов', () => {
  const top0 = 3000;
  const rests = [0, 1, 2].map((i) => top0 + i * CH + restOffsetOf(CH, VH));
  const index = top0 + 3 * CH;
  const stops = [...rests, index];
  assert.equal(nextStop(stops, rests[0]!, 1, VH), rests[1]);
  // С последней главы — не конец главы (пустой кадр), а индекс.
  assert.equal(nextStop(stops, rests[2]!, 1, VH), index);
  assert.equal(nextStop(stops, index, -1, VH), rests[2]);
  // Дальше индекса остановок нет — клавиша работает как обычно.
  assert.equal(nextStop(stops, index, 1, VH), undefined);
  // Слишком далеко (> 2,6 экрана) — не перехватываем.
  assert.equal(nextStop(stops, 0, 1, VH), undefined);
});

test('QA-11 П2: с конца листа 2 PageDown не перескакивает короткий лист 3', () => {
  // Лист 2 «Образование», лист 3 «Опыт» (короче 2,6 экрана), лист 4 — проекты.
  const education = 1000;
  const experience = education + 2 * VH;
  const projects = experience + VH;
  const rests = [0, 1, 2].map((i) => projects + 120 + i * CH + restOffsetOf(CH, VH));
  const index = projects + 120 + 3 * CH;
  const stops = [...rests, index];
  const sheets = [0, education, experience, projects, index + 2 * VH];
  // Конец «Образования»: внизу окна уже заголовок «Опыт».
  const now = experience - VH + 60;
  // Старое поведение: ближайшая остановка в 2,6 экрана — первая витрина, лист 3 пропущен.
  assert.equal(nextStop(stops, now, 1, VH), rests[0]);
  // Теперь между ними верх листа «Опыт» (и «Проекты») — обычная прокрутка.
  assert.equal(keyStop(stops, sheets, now, 1, VH), undefined);
  // Из «Опыта» к витрине — тоже обычная прокрутка (верх листа проектов между ними).
  assert.equal(keyStop(stops, sheets, experience + 200, 1, VH), undefined);
  // Внутри листа проектов — по-прежнему от покоя к покою и к индексу.
  assert.equal(keyStop(stops, sheets, projects + 10, 1, VH), rests[0]);
  assert.equal(keyStop(stops, sheets, rests[0]!, 1, VH), rests[1]);
  assert.equal(keyStop(stops, sheets, rests[2]!, 1, VH), index);
  assert.equal(keyStop(stops, sheets, index, -1, VH), rests[2]);
  // PageUp с первой витрины вверх не уводит через верх листа.
  assert.equal(keyStop(stops, sheets, rests[0]!, -1, VH), undefined);
  // Ни один шаг PageDown (обычный шаг ≈ 0,875 экрана) от «Образования» не минует лист 3.
  let y = education;
  let sawExperience = false;
  while (y < rests[0]!) {
    const stop = keyStop(stops, sheets, y, 1, VH);
    const nextY = stop ?? y + Math.round(0.875 * VH);
    if (nextY + VH > experience && y < projects) sawExperience = true;
    assert.ok(!(y < experience && nextY > projects), 'лист «Опыт» пролетели');
    y = nextY;
  }
  assert.ok(sawExperience);
});

function page(vh: number, chapterH: number): Block[] {
  // герой, 3 главы, индекс, контакты; вложенные (главы) — раньше секций.
  const hero = { id: 'hero', top: 0, height: vh, chapter: false };
  const chapters = [0, 1, 2].map((i) => ({
    id: `project-${i}`,
    top: vh * 2 + i * chapterH,
    height: chapterH,
    chapter: true,
  }));
  const idx = { id: 'projects-index', top: vh * 2 + 3 * chapterH, height: 900, chapter: false };
  const projects = { id: 'projects', top: vh, height: vh + 3 * chapterH + 900, chapter: false };
  const contacts = { id: 'contacts', top: projects.top + projects.height, height: 800, chapter: false };
  return [...chapters, idx, hero, projects, contacts];
}

test('resize: глава в покое остаётся в покое при новой высоте окна', () => {
  const a = page(VH, CH);
  const ch1 = a.find((b) => b.id === 'project-1')!;
  const y = ch1.top + restOffsetOf(CH, VH);
  const anchor = captureAnchor(a, y, VH);
  assert.deepEqual(anchor.kind, 'chapter');
  const vh2 = 1080;
  const ch2 = Math.round(1.7 * vh2);
  const b = page(vh2, ch2);
  const y2 = restoreY(anchor, b, vh2, 1e9)!;
  const top = b.find((x) => x.id === 'project-1')!.top;
  assert.equal(y2, top + restOffsetOf(ch2, vh2));
});

test('resize: прогресс главы вне покоя сохраняется', () => {
  const a = page(VH, CH);
  const ch0 = a.find((b) => b.id === 'project-0')!;
  const y = ch0.top + Math.round(0.9 * (CH - VH));
  const anchor = captureAnchor(a, y, VH);
  assert.ok(anchor.kind === 'chapter' && !anchor.atRest && Math.abs(anchor.p - 0.9) < 0.01);
  const vh2 = 700;
  const b = page(vh2, Math.round(1.7 * vh2));
  const ch = b.find((x) => x.id === 'project-0')!;
  const y2 = restoreY(anchor, b, vh2, 1e9)!;
  assert.ok(Math.abs(chapterProgress(ch.top - y2, ch.height, vh2) - 0.9) < 0.01);
});

test('resize: «Контакты» остаются «Контактами» (QA-4 c06: уходило на ter-1)', () => {
  // Короткий телефон: главы без закрепления (в экран); десктоп: 170svh.
  const phone = page(VH, VH);
  const c = phone.find((b) => b.id === 'contacts')!;
  const y = c.top + 200 - VH / 2;
  const anchor = captureAnchor(phone, y, VH);
  assert.deepEqual(anchor.kind === 'block' && anchor.id, 'contacts');
  const desk = page(VH, CH);
  const y2 = restoreY(anchor, desk, VH, 1e9)!;
  const c2 = desk.find((b) => b.id === 'contacts')!;
  assert.ok(y2 + VH / 2 >= c2.top && y2 + VH / 2 < c2.top + c2.height);
  // У верха страницы — верх и остаётся.
  assert.equal(restoreY(captureAnchor(phone, 0, VH), desk, VH, 1e9), 0);
  // Ограничение концом страницы.
  assert.equal(restoreY(anchor, desk, VH, 100), 100);
});

test('витрина v7: постер — только запасной вариант', () => {
  assert.equal(chapterPosterShown({ scene: 'webgl', failed: false }), false, 'WebGL работает — постера нет');
  assert.equal(chapterPosterShown({ scene: 'webgl', failed: true }), true, 'GLB главы не загрузился');
  assert.equal(chapterPosterShown({ scene: 'static', failed: false }), true, 'без WebGL / после scene:lost');
});

test('витрина v7: метки узлов — после проявления модели этой главы', () => {
  const base = { id: 'a', frameProject: 'a', ready: true, inFrame: true };
  assert.equal(chapterLabelsOn({ ...base, visual: { id: 'a', state: 'ready' } }), true);
  assert.equal(chapterLabelsOn({ ...base, visual: { id: 'a', state: 'scan' } }), false, 'облако / проявление');
  assert.equal(chapterLabelsOn({ ...base, visual: { id: 'a', state: 'error' } }), false);
  assert.equal(chapterLabelsOn({ ...base, visual: { id: 'b', state: 'ready' } }), false, 'чужая глава');
  assert.equal(chapterLabelsOn({ ...base, inFrame: false, visual: { id: 'a', state: 'ready' } }), false, 'улетает');
  assert.equal(chapterLabelsOn({ ...base, frameProject: 'b', visual: null }), false);
  assert.equal(chapterLabelsOn({ ...base, visual: null }), true, 'сцена без события v11');
});

test('высотомер (QA-8 П2-1): засечки через 1/n, маркер кусочно по листам', async () => {
  const { altimeterMarkAt, altimeterTickAt } = await import('../../src/ui/page-math.ts');
  assert.deepEqual([0, 1, 2, 3, 4].map((i) => altimeterTickAt(i, 5)), [0, 0.2, 0.4, 0.6, 0.8]);
  // Листы 1–3 короткие, пет-проекты длинные, контакты не доезжают до верха окна.
  const tops = [0, 900, 2400, 4000, 16500];
  const max = 16000;
  assert.equal(altimeterMarkAt(0, tops, max), 0);
  assert.equal(altimeterMarkAt(450, tops, max), 0.1);
  assert.equal(altimeterMarkAt(2400, tops, max), 0.4);
  assert.ok(Math.abs(altimeterMarkAt(10000, tops, max) - 0.7) < 1e-9);
  assert.equal(altimeterMarkAt(max, tops, max), 0.8);
  assert.equal(altimeterMarkAt(max + 50, tops, max), 0.8);
  assert.equal(altimeterMarkAt(0, [], max), 0);
});
