/* global console, URL, setTimeout */
/**
 * Тесты витрины и производительности (node, без браузера):
 * профиль машины, регулятор качества, ограничитель частоты, фазы главы,
 * раскрытие и подписи, LRU моделей, вписывание в зону, подготовка настоящих
 * GLB проектов (взрыв по manifest, нормализация, якоря, прозрачные).
 * Вызывается из run.mjs: await runShowcaseTests(test, near).
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, Object3D, PerspectiveCamera, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { Governor, QUALITY, classifyGpu, frameDue, median, percentile, qualityFor } from '../perf.ts';
import * as S from '../showcase-math.ts';
import { PRESETS, hexToLinear } from '../environment/presets.ts';
import * as W from '../schedule.ts';
import { damp, isOffscreen, screenRadius } from '../math.ts';
import {
  applyExplode,
  createStudio,
  hotspotVisibility,
  makeHotspotRaycaster,
  makeScanUniforms,
  prepareModel,
} from '../studio.ts';

const root = new URL('../../../', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('assets/models/projects/manifest.json', root), 'utf8'));
const keys = Object.keys(manifest.projects);

async function parseGlb(file) {
  const buf = readFileSync(new URL(`assets/models/projects/${file}`, root));
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  return new GLTFLoader().parseAsync(ab, '');
}

export async function runShowcaseTests(test, near) {
  /* ---------- производительность ---------- */
  test('класс машины: UHD 610 владельца → low; дискретные → high; Iris Xe → mid', () => {
    const uhd = 'ANGLE (Intel, Intel(R) UHD Graphics 610 (0x00003EA1) Direct3D11 vs_5_0 ps_5_0, D3D11)';
    assert.equal(classifyGpu(uhd, 4, 8), 'low');
    assert.equal(classifyGpu('ANGLE (Intel, Intel(R) HD Graphics 620 Direct3D11)', 4, 8), 'low');
    assert.equal(classifyGpu('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics Direct3D11)', 8, 16), 'mid');
    assert.equal(classifyGpu('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11)', 12, 16), 'high');
    assert.equal(classifyGpu('Apple M2', 8, 8), 'high');
    assert.equal(classifyGpu('Google SwiftShader', 8, 8), 'low');
    assert.equal(classifyGpu('Adreno (TM) 540', 8, 4, true), 'low');
    assert.equal(classifyGpu('', 2, 2), 'low');
    assert.equal(qualityFor('low', 'high').tier, 'high', '?quality= главнее');
    // Профиль low: всё дешёвое и нижние границы ниже 1.
    const q = QUALITY.low;
    assert.ok(q.droneDpr.min <= 0.5 && q.bgScale.min <= 0.25 && q.bgFps <= 30 && !q.shadows && !q.antialias);
  });

  test('регулятор качества: 13–20 к/с → вниз до пола; всплески не роняют; лёгкие кадры — медленно вверх', () => {
    const g = new Governor(1, { budgetMs: 22, downAfter: 45, upAfter: 360, downStep: 0.85, upStep: 1.1, min: 0.5, max: 1 });
    let steps = 0;
    for (let i = 0; i < 2000; i++) if (g.push(60) !== null) steps++;
    near(g.value, 0.5, 1e-9, 'до пола 0,5');
    assert.ok(steps >= 4, 'ступенями');
    // Одиночные всплески на фоне быстрых кадров (медиана) — без падения.
    const g2 = new Governor(1, { budgetMs: 22, downAfter: 45, upAfter: 360, downStep: 0.85, upStep: 1.1, min: 0.5, max: 1 });
    for (let i = 0; i < 1000; i++) g2.push(i % 15 === 0 ? 300 : 12);
    near(g2.value, 1, 1e-9, 'всплески игнорируются');
    // Пауза (> 250 мс) — не кадр.
    assert.equal(g2.push(900), null);
    // Вверх: только после upAfter лёгких кадров.
    const g3 = new Governor(0.5, { budgetMs: 22, downAfter: 45, upAfter: 360, downStep: 0.85, upStep: 1.1, min: 0.5, max: 1 });
    for (let i = 0; i < 359; i++) assert.equal(g3.push(8), null);
    assert.ok(g3.push(8) > 0.5);
    near(median([5, 1, 3]), 3, 1e-9);
    near(percentile([1, 2, 3, 4, 100], 95), 100, 1e-9);
  });

  test('ограничитель частоты фона: ≤ 30 к/с, первый кадр сразу, fps 0 — никогда', () => {
    assert.ok(frameDue(0, -1, 30));
    assert.ok(!frameDue(20, 0, 30));
    assert.ok(frameDue(32, 0, 30));
    assert.ok(!frameDue(1e6, 0, 0));
    // За секунду при rAF 75 Гц — не больше 30 отрисовок.
    let last = -1;
    let n = 0;
    for (let t = 0; t < 1000; t += 1000 / 75)
      if (frameDue(t, last, 30)) {
        last = t;
        n++;
      }
    assert.ok(n <= 30 && n >= 24, `отрисовок ${n}`);
  });

  test('атмосфера stratosphere = design-tokens.json → scene.atmosphere (печать расхождений)', () => {
    const tokens = JSON.parse(readFileSync(new URL('design-tokens.json', root), 'utf8'));
    const atm = tokens.scene?.atmosphere;
    assert.ok(atm, 'в токенах есть scene.atmosphere');
    const def = PRESETS.stratosphere;
    const diffs = [];
    const cmp = (where, want, got) => {
      for (const [k, v] of Object.entries(want ?? {})) {
        const g = got?.[k];
        const w = typeof v === 'string' && v.startsWith('#') ? hexToLinear(v) : v;
        const same = Array.isArray(w)
          ? Array.isArray(g) && w.every((x, i) => Math.abs(x - g[i]) < 1e-3)
          : typeof w === 'number' && Math.abs(w - g) < 1e-6;
        if (!same) diffs.push(`${where}.${k}: токены ${JSON.stringify(v)}, сцена ${JSON.stringify(g)}`);
      }
    };
    cmp('base', atm.base, def.base);
    for (const [id, v] of Object.entries(atm.sections ?? {})) cmp(`sections.${id}`, v, { ...def.base, ...def.sections[id] });
    for (const [id, v] of Object.entries(atm.portrait ?? {})) cmp(`portrait.${id}`, v, def.portrait?.[id]);
    console.log(diffs.length ? `    расхождения (обновить presets.ts):\n      ${diffs.join('\n      ')}` : '    совпадает с токенами');
  });

  /* ---------- манифест ---------- */
  test('manifest: все 11 записей читаются, ≤ 4 якоря, взрыв не пуст, ракурс задан', () => {
    assert.ok(keys.length >= 11);
    for (const k of keys) {
      const spec = S.readProjectSpec(manifest, k);
      assert.ok(spec, k);
      assert.ok(spec.explode.length > 0, `${k}: взрыв`);
      assert.ok(spec.hotspots.length > 0 && spec.hotspots.length <= 4, `${k}: якоря`);
      for (const h of spec.hotspots) assert.ok(!h.id.startsWith('hotspot_') && h.id.length > 0);
      assert.ok(Number.isFinite(spec.camera.azimuthDeg + spec.camera.elevationDeg + spec.camera.fovDeg));
    }
    assert.equal(S.readProjectSpec(manifest, 'нет-такого'), null);
    assert.equal(S.readProjectSpec(null, 'x'), null);
    // Порядок якорей со страницы главнее; неизвестные отбрасываются.
    const spec = S.readProjectSpec(manifest, keys[0]);
    const ids = spec.hotspots.map((h) => h.id).reverse();
    assert.deepEqual(S.orderHotspots(spec.hotspots, [...ids, 'нет']).map((h) => h.id), ids);
  });

  /* ---------- фазы ---------- */
  test('фазы главы: прилёт из-за кадра → поворот → взрыв (покой 0,55) → сборка в «паспорт» → уход', () => {
    const p0 = S.showcasePhase(0);
    assert.equal(p0.visible, false);
    const a = S.showcasePhase(0.003);
    assert.ok(a.visible && a.x > 0.9 && a.scale < 0.75, 'прилетает справа, мелкая');
    const t = S.showcasePhase(0.3);
    assert.ok(t.yawDeg > 100 && t.explode === 0, 'поворот без взрыва');
    const rest = S.showcasePhase(S.PHASES.rest);
    near(rest.explode, 1, 1e-6, 'точка покоя — раскрыта');
    assert.ok(rest.settled && Math.abs(rest.x) < 1e-6 && Math.abs(rest.scale - 1) < 1e-6);
    const asm = S.showcasePhase(0.85);
    near(asm.explode, 0, 1e-6, 'собрана');
    near(((asm.yawDeg % 360) + 360) % 360, 0, 1e-6, 'паспортный ракурс');
    near(asm.pitchDeg, 0, 1e-6);
    const lv = S.showcasePhase(0.99);
    assert.ok(lv.x < -1 && lv.leave > 0.75, "уходит влево");
    // Непрерывность: соседние значения без скачков.
    let prev = S.showcasePhase(0.002);
    for (let p = 0.004; p < 0.998; p += 0.002) {
      const c = S.showcasePhase(p);
      assert.ok(Math.abs(c.yawDeg - prev.yawDeg) < 6, `поворот p=${p.toFixed(3)}`);
      assert.ok(Math.abs(c.explode - prev.explode) < 0.06, `взрыв p=${p.toFixed(3)}`);
      assert.ok(Math.abs(c.x - prev.x) < 0.12, `сдвиг p=${p.toFixed(3)}`);
      prev = c;
    }
  });

  test('ориентация: подписи (взрыв 0,40–0,85) — лицом к зрителю, полный оборот на повороте', () => {
    for (let p = 0.4; p <= 0.85; p += 0.01)
      assert.ok(S.faceOffsetDeg(p) < 1, `p=${p.toFixed(2)}: отклонение ${S.faceOffsetDeg(p).toFixed(1)}°`);
    near(S.faceOffsetDeg(S.PHASES.rest), 0, 1e-6, 'точка покоя — анфас «паспорта»');
    // На повороте модель показывает и тыл (полный оборот), но не на подписях.
    let maxOff = 0;
    for (let p = 0.15; p <= 0.4; p += 0.005) maxOff = Math.max(maxOff, S.faceOffsetDeg(p));
    assert.ok(maxOff > 170, 'поворот проходит через тыл');
    near(S.faceOffsetDeg(0.3, true), 0, 1e-9, 'мягкий режим — анфас');
  });

  test('дрон-курьер в главах: виден только на стыке глав, уходит до прилёта модели', () => {
    near(S.courierAway(null), 0, 1e-9, 'вне глав — на позе секции');
    near(S.courierAway(0), 0, 1e-9, 'стык глав (кадр ещё не закреплён)');
    near(S.courierAway(1), 0, 1e-9, 'стык глав (кадр уже уехал)');
    for (let p = 0.04; p <= 0.985; p += 0.005) near(S.courierAway(p), 1, 1e-9, `p=${p.toFixed(3)} — ушёл`);
    // Пока модель хоть немного в зоне (прилёт > 30 % … уход < 95 %) — дрон ушёл полностью.
    for (let p = 0.001; p < 0.999; p += 0.001) {
      const ph = S.showcasePhase(p);
      if (ph.visible && ph.arrive > 0.9 && ph.leave < 0.6)
        assert.ok(S.courierAway(p) > 0.9, `p=${p.toFixed(3)}: модель в зоне, дрон ${S.courierAway(p).toFixed(2)}`);
    }
  });

  test('мягкий режим: без движения, «паспорт», взрыв только кнопкой; ручной взрыв главнее прокрутки', () => {
    const r = S.showcasePhase(0.3, true);
    assert.ok(r.visible && r.x === 0 && r.yawDeg === 0 && r.explode === 0);
    near(S.showcasePhase(0.3, true, 1).explode, 1, 1e-9);
    near(S.showcasePhase(0.2, false, 1).explode, 1, 1e-9);
    near(S.showcasePhase(0.55, false, 0).explode, 0, 1e-9);
  });

  test('лидар-скан: снизу вверх 1,4 с по cubic-bezier(.3,0,.1,1), гаснет за 0,9 с; запуск на 0,15 и 0,40', () => {
    near(S.cubicBezier(0.3, 0, 0.1, 1, 0), 0, 1e-6);
    near(S.cubicBezier(0.3, 0, 0.1, 1, 1), 1, 1e-6);
    near(S.cubicBezier(0, 0, 1, 1, 0.37), 0.37, 1e-4, 'линейная кривая');
    const a = S.scanSweep(0.7, 1.4);
    assert.ok(a.pos > 0.5 && a.amount === 1 && !a.done);
    const b = S.scanSweep(1.4 + 0.45, 1.4);
    near(b.pos, 1, 1e-6);
    near(b.amount, 0.5, 1e-6);
    assert.ok(S.scanSweep(1.4 + 0.95, 1.4).done);
    const t = new S.ScanTrigger();
    assert.equal(t.update('a', 0.05), null);
    assert.equal(t.update('a', 0.14), null);
    assert.equal(t.update('a', 0.16), 'enter');
    assert.equal(t.update('a', 0.3), null);
    assert.equal(t.update('a', 0.41), 'explode');
    assert.equal(t.update('a', 0.6), null);
    assert.equal(t.update('a', 0.05), null, 'назад к началу — сброс');
    assert.equal(t.update('a', 0.2), 'enter', 'снова вход');
    assert.equal(t.update('b', 0.25), 'enter', 'новая глава посередине — проход входа');
    assert.equal(t.update('c', 0.6), null, 'глава уже раскрыта — без прохода');
  });

  test('раскрытие по очереди и подписи по одной', () => {
    for (const n of [1, 4, 12]) {
      for (let i = 0; i < n; i++) {
        near(S.explodeStagger(0, i, n), 0, 1e-9);
        near(S.explodeStagger(1, i, n), 1, 1e-9);
        let prev = 0;
        for (let e = 0; e <= 1; e += 0.01) {
          const v = S.explodeStagger(e, i, n);
          assert.ok(v >= prev - 1e-12);
          prev = v;
        }
      }
    }
    assert.ok(S.explodeStagger(0.3, 0, 8) > S.explodeStagger(0.3, 7, 8), 'первая раньше последней');
    for (let i = 0; i < 4; i++) {
      near(S.hotspotOpacity(1, i, 4), 1, 1e-9);
      near(S.hotspotOpacity(0.5, i, 4), 0, 1e-9);
    }
    assert.ok(S.hotspotOpacity(0.7, 0, 4) > S.hotspotOpacity(0.7, 3, 4));
    assert.deepEqual(S.staggerOrder([[0, 0.05, 0], [0, 0.2, 0], [0.1, 0, 0]]), [1, 0, 2]);
  });

  test('кэш моделей: не больше 3, текущая и соседи защищены', () => {
    const l = new S.Lru(3);
    assert.deepEqual(l.touch('a'), []);
    assert.deepEqual(l.touch('b'), []);
    assert.deepEqual(l.touch('c'), []);
    assert.deepEqual(l.touch('d', ['d', 'c']), ['a']);
    assert.deepEqual(l.touch('e', ['e', 'b']), ['c']);
    assert.deepEqual(l.keys().length, 3);
    // Поздняя «чужая» модель, когда все 3 места — у текущей главы и соседей: выгружается сама.
    const l2 = new S.Lru(3);
    l2.touch('c5');
    l2.touch('c6');
    l2.touch('c7');
    assert.deepEqual(l2.touch('c4', ['c6', 'c5', 'c7']), ['c4']);
    assert.equal(l2.keys().length, 3);
    // Смена главы: защита сменилась — trim выгружает лишнее.
    const l3 = new S.Lru(2);
    l3.touch('a');
    l3.touch('b', ['a', 'b']);
    l3.touch('c', ['a', 'b', 'c']); // всё защищено, c — новая и защищена: временно 3
    assert.equal(l3.keys().length, 3);
    assert.deepEqual(l3.trim(['c']), ['a']);
    assert.equal(l3.keys().length, 2);
    const order = ['p1', 'p2', 'p3'];
    assert.deepEqual(S.neighbours(order, 'p1'), [null, 'p2']);
    assert.deepEqual(S.neighbours(order, 'p2'), ['p1', 'p3']);
    assert.deepEqual(S.neighbours(order, 'x'), [null, null]);
  });

  test('кэш моделей: прокрутка 7 глав вперёд/назад с поздними загрузками — в памяти ≤ 3', () => {
    const chapters = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7'];
    const lru = new S.Lru(3);
    const loaded = new Set();
    const pending = [];
    let id = null;
    const protect = () => (id ? [id, ...S.neighbours(chapters, id).filter(Boolean)] : []);
    const evict = (v) => v.forEach((k) => loaded.delete(k));
    const done = (k) => {
      loaded.add(k);
      evict(lru.touch(k, protect()));
    };
    const show = (next, p) => {
      if (next !== id) {
        id = next;
        evict(lru.trim(protect()));
      }
      if (!loaded.has(id) && !pending.includes(id)) pending.push(id);
      const [, after] = S.neighbours(chapters, id);
      if (p >= 0.5 && after && !loaded.has(after) && !pending.includes(after)) pending.push(after);
    };
    let max = 0;
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const path = [...chapters, ...chapters.slice().reverse(), ...chapters];
    for (const c of path)
      for (const p of [0.1, 0.6, 0.95]) {
        show(c, p);
        // Загрузки завершаются с опозданием и не по порядку.
        while (pending.length && rnd() < 0.6) done(pending.splice(Math.floor(rnd() * pending.length), 1)[0]);
        max = Math.max(max, loaded.size);
      }
    while (pending.length) {
      done(pending.shift());
      max = Math.max(max, loaded.size);
    }
    assert.ok(max <= 3, `в памяти было ${max}`);
  });

  test('видимость якорей: задняя сторона → hidden, за деталью → occluded, лицом → виден', () => {
    const cam = new PerspectiveCamera(30, 16 / 9, 0.05, 100);
    cam.position.set(0, 0, 5);
    cam.updateMatrixWorld();
    const root = new Group();
    const box = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    root.add(box);
    const mk = (name, x, y, z) => {
      const o = new Object3D();
      o.name = name;
      o.position.set(x, y, z);
      root.add(o);
      return { node: name, id: name, label: null, object: o };
    };
    const hotspots = [mk('front', 0.2, 0.1, 0.5), mk('back', 0, 0, -0.5), mk('top', 0.3, 0.5, -0.45)];
    const m = { root, hotspots };
    root.updateMatrixWorld(true);
    const vis = hotspotVisibility(m, cam, makeHotspotRaycaster(), true);
    assert.ok(vis[0].facing > 0.8 && !vis[0].occluded, 'лицом — виден');
    assert.ok(vis[1].facing < -0.9 && vis[1].occluded, 'задняя сторона закрыта кубом');
    // Верхняя грань у дальнего края: «от центра» смотрит назад, но камера сверху её видит.
    cam.position.set(0, 4, 3);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    const top = hotspotVisibility(m, cam, makeHotspotRaycaster(), true);
    assert.ok(!top[2].occluded, 'верхняя грань у дальнего края видна сверху');
    cam.position.set(0, 0, 5);
    cam.lookAt(0, 0, 0);
    cam.updateMatrixWorld();
    // Невидимая деталь не закрывает.
    box.visible = false;
    const vis2 = hotspotVisibility(m, cam, makeHotspotRaycaster(), true);
    assert.ok(!vis2[1].occluded, 'скрытая деталь не загораживает');
  });

  test('вписывание модели в зону: сфера = доля меньшей стороны, центр — в центре зоны', () => {
    const view = { width: 1920, height: 897 };
    const zone = S.defaultShowcaseZone(view.width, view.height);
    const fov = 30;
    const pl = S.placeInZone(zone, view, fov, 1, 0.92);
    const cam = new PerspectiveCamera(fov, view.width / view.height, 0.05, 200);
    cam.updateMatrixWorld();
    const c = new Vector3(pl.x, pl.y, -pl.distance).project(cam);
    near(((c.x + 1) / 2) * view.width, (zone.x0 + zone.x1) / 2, 0.5);
    near(((1 - c.y) / 2) * view.height, (zone.y0 + zone.y1) / 2, 0.5);
    const rPx = (1 / (pl.distance * Math.tan((fov * Math.PI) / 360))) * (view.height / 2);
    near(rPx, (Math.min(zone.x1 - zone.x0, zone.y1 - zone.y0) / 2) * 0.92, 0.5);
    const phone = S.defaultShowcaseZone(390, 844);
    assert.ok(phone.x1 - phone.x0 > 300 && phone.y1 < 844 * 0.6, 'телефон: сверху, текст снизу');
  });

  /* ---------- настоящие GLB ---------- */
  const loaded = [];
  for (const k of keys) {
    try {
      const spec = S.readProjectSpec(manifest, k);
      const gltf = await parseGlb(spec.file);
      loaded.push({ k, spec, gltf });
    } catch (err) {
      loaded.push({ k, error: err });
    }
  }

  test('GLB проектов: части взрыва и якоря найдены, нормализация ≤ 1 (собран и разобран), прозрачные после непрозрачных', () => {
    const scan = makeScanUniforms();
    for (const L of loaded) {
      assert.ok(!L.error, `${L.k}: ${L.error && L.error.message}`);
      const m = prepareModel(L.gltf.scene, L.spec, scan);
      assert.equal(m.parts.length, L.spec.explode.length, `${L.k}: все узлы взрыва найдены`);
      assert.equal(m.hotspots.length, L.spec.hotspots.length, `${L.k}: все якоря найдены`);
      const radius = () => {
        m.root.updateMatrixWorld(true);
        const pts = [];
        m.root.traverse((o) => {
          if (!o.isMesh) return;
          const pos = o.geometry.getAttribute('position');
          const v = new Vector3();
          for (let i = 0; i < pos.count; i += 7) pts.push(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).length());
        });
        return Math.max(...pts);
      };
      applyExplode(m, 0);
      const rA = radius();
      applyExplode(m, 1);
      const rE = radius();
      assert.ok(rA <= 1.0001 && rE <= 1.0001, `${L.k}: радиус ${rA.toFixed(3)} / ${rE.toFixed(3)}`);
      assert.ok(rA <= m.radiusAssembled + 1e-3, `${L.k}: радиус собранной`);
      for (const h of m.hide) assert.equal(h.visible, false, `${L.k}: ${h.name} скрыт при взрыве`);
      // Детали вернулись на место.
      applyExplode(m, 0);
      for (const p of m.parts) near(p.node.position.distanceTo(p.base), 0, 1e-9);
      m.root.traverse((o) => {
        if (!o.isMesh) return;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        if (mats.some((x) => x.transparent)) {
          assert.ok(o.renderOrder >= 2, `${L.k}: ${o.name} прозрачный — после непрозрачных`);
          for (const x of mats) if (x.transparent) assert.equal(x.depthWrite, false);
        }
        for (const x of mats) if (x.emissive) assert.ok(x.userData.scanPatched, `${L.k}: скан на ${x.name}`);
      });
      m.dispose();
    }
  });

  test('все модели: в точке покоя лицевая сторона (+Z GLB) к зрителю, подписи не на тыльной стороне', () => {
    const W = 1920;
    const H = 953;
    const zone = S.defaultShowcaseZone(W, H);
    const place = S.placeInZone(zone, { width: W, height: H }, 30, 1, 1.0);
    const ray = makeHotspotRaycaster();
    for (const L of loaded) {
      if (L.error) continue;
      const studio = createStudio(30);
      studio.camera.aspect = W / H;
      studio.camera.updateProjectionMatrix();
      const m = prepareModel(L.gltf.scene.clone(true), L.spec, studio.scan);
      studio.setModel(m);
      const ph = S.showcasePhase(S.PHASES.rest);
      applyExplode(m, ph.explode);
      studio.pose(m, ph, place, { width: zone.x1 - zone.x0, height: zone.y1 - zone.y0, viewHeight: H });
      studio.scene.updateMatrixWorld(true);
      studio.camera.updateMatrixWorld();
      const front = new Vector3(0, 0, 1).transformDirection(m.root.children[0].matrixWorld);
      const c = new Vector3().setFromMatrixPosition(m.root.matrixWorld);
      const toCam = new Vector3().sub(c).normalize();
      const ang = (Math.acos(Math.min(1, front.dot(toCam))) * 180) / Math.PI;
      const vis = hotspotVisibility(m, studio.camera, ray, true);
      const shown = vis.filter((v) => !v.occluded).length;
      console.log(`    ${L.k}: лицо к зрителю ${ang.toFixed(0)}°, подписей видно ${shown}/${vis.length}`);
      assert.ok(ang < 65, `${L.k}: лицевая сторона отвёрнута на ${ang.toFixed(0)}°`);
      assert.ok(shown >= Math.min(2, vis.length), `${L.k}: видно ${shown} подписей из ${vis.length}`);
      m.dispose();
      studio.dispose();
    }
  });

  test('студия: в точке покоя раскрытая модель и якоря внутри зоны, якоря на экране', () => {
    const W = 1920;
    const H = 897;
    const L = loaded.find((x) => x.k === 'flight-controller-pixhawk') ?? loaded[0];
    const gltf = L.gltf;
    const studio = createStudio(30);
    studio.camera.aspect = W / H;
    studio.camera.updateProjectionMatrix();
    const m = prepareModel(gltf.scene.clone(true), L.spec, studio.scan);
    studio.setModel(m);
    const zone = S.defaultShowcaseZone(W, H);
    const place = S.placeInZone(zone, { width: W, height: H }, 30, 1, 1.0);
    for (const p of [0.55, 0.85]) {
      const ph = S.showcasePhase(p);
      applyExplode(m, ph.explode);
      studio.pose(m, ph, place, { width: zone.x1 - zone.x0, height: zone.y1 - zone.y0, viewHeight: H });
      studio.scene.updateMatrixWorld(true);
      studio.camera.updateMatrixWorld();
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      m.root.traverse((o) => {
        if (!o.isMesh || !o.visible) return;
        const pos = o.geometry.getAttribute('position');
        const v = new Vector3();
        for (let i = 0; i < pos.count; i += 5) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).project(studio.camera);
          const sx = ((v.x + 1) / 2) * W;
          const sy = ((1 - v.y) / 2) * H;
          x0 = Math.min(x0, sx);
          x1 = Math.max(x1, sx);
          y0 = Math.min(y0, sy);
          y1 = Math.max(y1, sy);
        }
      });
      console.log(`    ${L.k} p=${p}: модель x ${x0.toFixed(0)}–${x1.toFixed(0)}, y ${y0.toFixed(0)}–${y1.toFixed(0)}; зона x ${zone.x0.toFixed(0)}–${zone.x1.toFixed(0)}, y ${zone.y0.toFixed(0)}–${zone.y1.toFixed(0)}`);
      assert.ok(x0 >= zone.x0 - 2 && x1 <= zone.x1 + 2 && y0 >= zone.y0 - 2 && y1 <= zone.y1 + 2, `p=${p}: в зоне`);
      if (p === 0.55)
        for (const h of m.hotspots) {
          const v = new Vector3().setFromMatrixPosition(h.object.matrixWorld).project(studio.camera);
          assert.ok(Math.abs(v.x) < 1 && Math.abs(v.y) < 1 && v.z < 1, `якорь ${h.id} на экране`);
        }
    }
    // Скан: ось — «верх» модели, ширина положительна.
    assert.ok(studio.scan.uScanAxis.value.length() > 0.99 && studio.scan.uScanWidth.value > 0);
    m.dispose();
    studio.dispose();
  });

  /* ---------- v7: QA-4 П2-1 (дрон в кадре первой главы) и П2-6 (прогрев) ---------- */

  test('П2-1: дрон ушёл из кадра, пока модель главы грузится — последний кадр холста без дрона', () => {
    // Вход в первую главу из ru70 (поза x 0,5, y 0,22, глубина 9): модель ещё не
    // готова (витрина не рисуется), дрон-курьер уходит вверх-вдаль. Холст держит
    // последний нарисованный кадр — в нём дрона быть не должно (при 60 и при 1 к/с).
    for (const fps of [60, 24, 1]) {
      const dt = 1 / fps;
      let courier = 0;
      let wasOn = true;
      let lastDrawnOn = true;
      let oldLastDrawnOn = true; // правило до v7 (без кадра «ушёл»)
      for (let t = 0; t < 30; t += dt) {
        const target = S.courierAway(0.55);
        courier = damp(courier, target, 0.35, Math.min(0.1, dt));
        if (Math.abs(courier - target) <= 0.002) courier = target;
        const k = courier * courier * (3 - 2 * courier);
        const hidden = courier >= W.COURIER_HIDDEN;
        const x = 0.5 + 0.35 * k;
        const y = 0.22 + 2.2 * k;
        const depth = 9 * (1 + 0.9 * k);
        const r = screenRadius(0.62, depth, 35, 1920 / 897);
        const onScreen = !hidden && !isOffscreen(x, y, r.rx, r.ry);
        const transient = courier !== target;
        const plan = W.drawPlan({
          onScreen,
          wasOnScreen: wasOn,
          transient,
          continuous: false,
          needsRender: false,
          scVisible: false,
          scWasVisible: false,
          scDirty: false,
          scAnimating: false,
        });
        if (plan.render) lastDrawnOn = onScreen;
        if (plan.drone) oldLastDrawnOn = onScreen; // до v7 кадр рисовался только с дроном на экране
        wasOn = onScreen;
      }
      assert.equal(courier, 1, `${fps} к/с: дрон ушёл`);
      assert.equal(lastDrawnOn, false, `${fps} к/с: последний кадр холста — без дрона`);
      assert.equal(oldLastDrawnOn, true, `${fps} к/с: до v7 на холсте оставался дрон (воспроизведение)`);
    }
    // В точке покоя любой главы курьер «ушёл» полностью → не рисуется вовсе.
    assert.ok(S.courierAway(0.55) >= W.COURIER_HIDDEN);
    // Модель ушла — тоже один чистый кадр; в покое без изменений — кадров нет.
    const base = {
      onScreen: false,
      wasOnScreen: false,
      transient: false,
      continuous: false,
      needsRender: false,
      scVisible: false,
      scWasVisible: true,
      scDirty: false,
      scAnimating: false,
    };
    assert.equal(W.drawPlan(base).render, true, 'модель ушла — кадр');
    assert.equal(W.drawPlan({ ...base, scWasVisible: false }).render, false, 'покой — без кадра');
  });

  test('П2-6: какие модели греть — текущая, следующая после прилёта, предыдущая при прокрутке вверх', () => {
    const order = ['a', 'b', 'c'];
    assert.deepEqual(W.warmTargets(order, null, 0.5, 0.5), []);
    assert.deepEqual(W.warmTargets(order, 'a', 0.05, 0), ['a'], 'прилёт — только текущая');
    assert.deepEqual(W.warmTargets(order, 'a', 0.15, 0.1), ['a', 'b'], 'после прилёта — и следующая');
    assert.deepEqual(W.warmTargets(order, 'b', 0.9, 1), ['b', 'c'], 'вверх, ещё до сборки — без предыдущей');
    assert.deepEqual(W.warmTargets(order, 'b', 0.8, 0.85), ['b', 'c', 'a'], 'вверх после сборки — и предыдущая');
    assert.deepEqual(W.warmTargets(order, 'c', 0.6, 0.5), ['c'], 'последняя глава');
    // Все цели — из «защищённых» LRU: в памяти по-прежнему ≤ 3.
    for (const id of order)
      for (const p of [0, 0.2, 0.6, 1])
        for (const t of W.warmTargets(order, id, p, p + 0.1)) {
          const [b, a] = S.neighbours(order, id);
          assert.ok([id, b, a].includes(t));
        }
    assert.equal(W.isQuiet(1000, 900), false);
    assert.equal(W.isQuiet(1000, 1000 - W.QUIET_MS), true);
  });

  test('П2-6: очередь прогрева — по шагу за слот, срочная глава сразу, остальное только в тишине', async () => {
    const slots = [];
    let quiet = false;
    let current = null;
    const wanted = new Set(['a', 'b', 'c']);
    const q = new W.WarmQueue({
      schedule: (pump, urgent) => slots.push({ pump, urgent }),
      quiet: () => quiet,
      urgent: (id) => id === current,
      wanted: (id) => wanted.has(id),
    });
    const log = [];
    const dropped = [];
    const job = (id, stage) => ({
      id,
      stage,
      run: () => new Promise((r) => setTimeout(() => (log.push(`${id}:${stage}`), r()), 1)),
      drop: () => dropped.push(id),
    });
    const flush = async () => {
      while (slots.length) {
        slots.shift().pump();
        await new Promise((r) => setTimeout(r, 5));
      }
    };
    q.push(job('b', 'parse'));
    q.push(job('c', 'parse'));
    assert.equal(slots.length, 1, 'один запланированный слот, не по слоту на задачу');
    assert.equal(slots[0].urgent, false);
    // Идёт прокрутка: несрочное не выполняется, а переносится.
    slots.shift().pump();
    assert.deepEqual(log, []);
    assert.equal(slots.length, 1);
    // Посетитель пришёл в главу c — её шаг срочный, выполняется и при прокрутке.
    current = 'c';
    q.kick();
    assert.ok(slots.some((x) => x.urgent), 'перепланировано срочно');
    slots.splice(0, slots.length - 1);
    slots[0].pump();
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(log, ['c:parse']);
    // b больше не нужна (ушли далеко) — снимается без выполнения.
    wanted.delete('b');
    quiet = true;
    q.push(job('a', 'compile'));
    await flush();
    assert.deepEqual(log, ['c:parse', 'a:compile']);
    assert.deepEqual(dropped, ['b']);
    assert.equal(q.size, 0);
    assert.equal(q.done, 2);
  });

  test('v10 (QA-6 №3, №1): кадр холста — предел крейсера пропускает только кадры дрона; солнце, уход, resize — всегда', () => {
    const base = {
      onScreen: true,
      wasOnScreen: true,
      transient: false,
      continuous: true,
      needsRender: false,
      scVisible: false,
      scWasVisible: false,
      scDirty: false,
      scAnimating: false,
    };
    assert.equal(W.drawPlan(base).render, true, 'винты — кадр');
    assert.equal(W.drawPlan({ ...base, droneCapped: true }).render, false, 'крейсер не по графику — пропуск');
    assert.equal(W.drawPlan({ ...base, droneCapped: true, transient: true }).render, true, 'перелёт на mid/high — не режется');
    assert.equal(W.drawPlan({ ...base, droneCapped: true, transient: true, droneCapAll: true }).render, false, 'на low режется и перелёт');
    assert.equal(W.drawPlan({ ...base, droneCapped: true, needsRender: true }).render, true, 'resize/смена режима — всегда');
    assert.equal(W.drawPlan({ ...base, droneCapped: true, sunDirty: true }).render, true, 'кадр солнца — всегда');
    assert.equal(W.drawPlan({ ...base, onScreen: false, continuous: false, droneCapped: true }).render, true, 'дрон ушёл — чистый кадр');
    assert.equal(W.drawPlan({ ...base, onScreen: false, wasOnScreen: false, continuous: false, sunDirty: true }).render, true, 'только солнце');
    assert.equal(W.drawPlan({ ...base, onScreen: false, wasOnScreen: false, continuous: false }).render, false, 'покой — без кадра');
  });

  test('v10 (QA-6 №2): очередь прогрева strictQuiet — и срочная глава ждёт тишины, без setTimeout 0 по кругу', async () => {
    const slots = [];
    let quiet = false;
    const q = new W.WarmQueue({
      schedule: (pump, urgent) => slots.push({ pump, urgent }),
      quiet: () => quiet,
      urgent: (id) => id === 'c',
      wanted: () => true,
      strictQuiet: true,
    });
    const log = [];
    q.push({ id: 'c', stage: 'parse', run: () => void log.push('c') });
    assert.equal(slots.length, 1);
    assert.equal(slots[0].urgent, false, 'при прокрутке срочное не планируется «сразу»');
    for (let i = 0; i < 5; i++) slots.shift().pump();
    assert.deepEqual(log, [], 'при прокрутке — ни одного шага');
    assert.equal(slots.length, 1, 'ровно один повтор в простое');
    assert.equal(slots[0].urgent, false);
    quiet = true;
    slots.shift().pump();
    assert.deepEqual(log, ['c']);
  });

  test('v10 (QA-6 №2): 7 моделей — после первой подготовки остаются в памяти; обратная и повторная прокрутка без загрузок', async () => {
    const { Showcase } = await import('../showcase.ts');
    const keys = Object.keys(manifest.projects).slice(0, 7);
    const projects = keys.map((k) => ({
      id: k,
      model: `assets/models/projects/${k}.glb`,
      manifestKey: k,
      hotspots: [],
      poster: { assembled: '', exploded: null },
      temporary: true,
    }));
    const realFetch = globalThis.fetch;
    const fetched = [];
    globalThis.fetch = async (url) => {
      fetched.push(String(url));
      const buf = readFileSync(new URL(String(url), root));
      return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    };
    let quiet = false;
    const sc = new Showcase({
      projects,
      manifest,
      quality: QUALITY.mid,
      requestFrame: () => {},
      onReady: () => {},
      quiet: () => quiet,
    });
    const tick = () => new Promise((r) => setTimeout(r, 2));
    const settle = async () => {
      for (let i = 0; i < 3000 && sc.loadedCount < keys.length; i++) await tick();
      for (let i = 0; i < 20; i++) await tick();
    };
    try {
      // Прокрутка без остановок: файлы качаются, но ни разбора, ни компиляции.
      for (const k of keys)
        for (const p of [0.1, 0.4, 0.7, 0.95]) {
          sc.show(k, p);
          await tick();
        }
      sc.show(null, 0);
      for (let i = 0; i < 30; i++) await tick();
      assert.equal(sc.loadedCount, 0, 'во время прокрутки ничего не подготовлено');
      // Остановка: остальное догревается в простое по одной.
      quiet = true;
      await settle();
      assert.equal(sc.loadedCount, 7, `в памяти все 7 (${sc.loadedCount})`);
      const first = fetched.length;
      assert.equal(first, 7, `каждый файл — один раз (${first})`);
      // Назад и снова вперёд, с остановками и без: ни одной новой загрузки, всё в памяти.
      for (const pass of [[...keys].reverse(), keys])
        for (const k of pass)
          for (const p of [0.95, 0.6, 0.3, 0.05]) {
            quiet = !quiet;
            sc.show(k, p);
            await tick();
          }
      await settle();
      assert.equal(fetched.length, 7, `повторная прокрутка не качает файлы (${fetched.length})`);
      assert.equal(sc.loadedCount, 7, 'лимит «≤ 3» больше не выгружает');
      assert.equal(sc.fetches, 7);
      console.log(`    7 глав: загрузок ${fetched.length}, в памяти ${sc.loadedCount}`);
    } finally {
      sc.dispose();
      globalThis.fetch = realFetch;
    }
  });

  /* ---------- v11: только 3D в главах (облако точек → проявление сканом) ---------- */
  test('v11: облако точек габарита — нормировано как сфера модели, ≤ предела точек, уголки рамки', async () => {
    const { proxyGeometry, PROXY_MAX_POINTS } = await import('../proxy.ts');
    for (const k of keys) {
      const spec = S.readProjectSpec(manifest, k);
      assert.ok(spec.size && spec.size.every((x) => x > 0), `${k}: size из manifest`);
      const g = proxyGeometry(spec.size);
      const n = g.points.length / 3;
      assert.ok(n > 100 && n <= PROXY_MAX_POINTS, `${k}: точек ${n}`);
      assert.equal(g.lines.length / 3, 48, 'уголки: 8 вершин × 3 отрезка');
      near(Math.hypot(...g.half), 1, 1e-9, 'полудиагональ = 1');
      for (let i = 0; i < g.points.length; i += 3)
        for (let a = 0; a < 3; a++) assert.ok(Math.abs(g.points[i + a]) <= g.half[a] + 1e-6, 'точки на габарите (float32)');
    }
    assert.ok(proxyGeometry(null).points.length > 0, 'без size — габарит по умолчанию');
  });

  test('v11: состояние главы и круговой скан — scan до готовности и во время проявления, ready после', () => {
    const st = (o) => S.chapterVisualState({ id: 'a', failed: false, ready: true, revealT: -1, reduced: false, ...o });
    assert.equal(st({ id: null }), 'ready');
    assert.equal(st({ ready: false }), 'scan', 'модель не готова — облако, не постер');
    assert.equal(st({ failed: true }), 'error');
    assert.equal(st({ revealT: -1 }), 'scan', 'готова заранее — всё равно через проявление');
    assert.equal(st({ revealT: S.SCAN.reveal * 0.5 }), 'scan');
    assert.equal(st({ revealT: S.SCAN.reveal }), 'ready');
    assert.equal(st({ reduced: true }), 'ready', 'мягкий режим — без анимации');
    assert.equal(S.scanLoop(0), 0);
    assert.ok(S.scanLoop(S.SCAN.loopSweep * 0.5) > 0.3 && S.scanLoop(S.SCAN.loopSweep * 0.5) < 1);
    near(S.scanLoop(S.SCAN.loopSweep + 0.1), 1, 1e-9, 'пауза наверху');
    near(S.scanLoop(S.SCAN.loop + 1e-6), 0, 1e-3, 'новый проход снизу');
  });

  test('v11: очередь прогрева — несрочные шаги по rank (ближняя глава первой)', async () => {
    const slots = [];
    const log = [];
    const q = new W.WarmQueue({
      schedule: (pump) => slots.push(pump),
      quiet: () => true,
      urgent: () => false,
      wanted: () => true,
      rank: (id) => ({ c: 0, a: 2, b: 1 })[id],
    });
    for (const id of ['a', 'b', 'c']) q.push({ id, stage: 'parse', run: () => void log.push(id) });
    while (slots.length) slots.shift()();
    assert.deepEqual(log, ['c', 'b', 'a']);
  });

  test('v11: глава без готовой модели — в сцене облако точек (state scan, без постера); готовая — проявление сканом снизу вверх', async () => {
    const { Showcase } = await import('../showcase.ts');
    const ks = ['flight-controller-pixhawk', 'fingerprint-login'];
    const projects = ks.map((k) => ({
      id: k,
      model: `assets/models/projects/${k}.glb`,
      manifestKey: k,
      hotspots: [],
      poster: { assembled: '', exploded: null },
      temporary: true,
    }));
    const realFetch = globalThis.fetch;
    let release = null;
    const gate = new Promise((r) => (release = r));
    globalThis.fetch = async (url) => {
      await gate; // сеть «медленная»: пока не отпустим — модели нет
      const buf = readFileSync(new URL(String(url), root));
      return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    };
    let quiet = false;
    const readyIds = [];
    const sc = new Showcase({
      projects,
      manifest,
      quality: QUALITY.low,
      requestFrame: () => {},
      onReady: (id) => readyIds.push(id),
      quiet: () => quiet,
    });
    const tick = () => new Promise((r) => setTimeout(r, 2));
    const studioRoots = () => sc.studio.turntable.children.map((o) => o.name);
    try {
      // Пролистали быстрее загрузки: глава в кадре, модели нет.
      sc.show(ks[0], 0.3);
      let st = sc.update(1 / 60);
      assert.equal(st.visible, true, 'кадр главы не пустой');
      assert.deepEqual(sc.visual(), { id: ks[0], state: 'scan' });
      assert.deepEqual(studioRoots(), [`proxy:${ks[0]}`], 'в студии облако точек, а не модель');
      assert.equal(sc.hotspots().ready, false);
      assert.equal(sc.hotspots().points.length, 0, 'подписей у облака нет');
      const pos = [];
      for (let i = 0; i < 40; i++) {
        st = sc.update(1 / 30);
        pos.push(sc.studio.scan.uScanPos.value);
      }
      assert.ok(st.animating, 'лидар по облаку идёт — кадры нужны');
      assert.ok(new Set(pos.map((x) => x.toFixed(4))).size > 10, 'плоскость скана движется');
      assert.equal(sc.studio.scan.uReveal.value, 0);
      // Сеть отпустили, прокрутка затихла — разбор и шейдеры в простое.
      release();
      quiet = true;
      for (let i = 0; i < 2000 && sc.loadedCount < 1; i++) await tick();
      assert.ok(sc.loadedCount >= 1, 'модель первой главы готова');
      // Первый кадр с готовой моделью: проявление, облако над плоскостью, модель под ней.
      sc.update(1 / 60);
      assert.equal(sc.studio.scan.uReveal.value, 1, 'материалы проявляются сканом');
      assert.deepEqual(sc.visual(), { id: ks[0], state: 'scan' }, 'пока идёт проявление — scan');
      assert.ok(studioRoots().includes(`showcase:${ks[0]}`) && studioRoots().includes(`proxy:${ks[0]}`));
      assert.deepEqual(readyIds, [ks[0]]);
      // Скан идёт снизу вверх, без скачков.
      let prev = -Infinity;
      let maxStep = 0;
      for (let t = 0; t < S.SCAN.reveal; t += 1 / 60) {
        sc.update(1 / 60);
        const p = sc.studio.scan.uScanPos.value;
        if (sc.studio.scan.uReveal.value > 0.5) {
          assert.ok(p >= prev - 1e-9, 'плоскость только вверх');
          if (prev > -Infinity) maxStep = Math.max(maxStep, p - prev);
          prev = p;
        }
      }
      sc.update(1 / 60);
      assert.equal(sc.studio.scan.uReveal.value, 0, 'проявление закончено — модель целиком');
      assert.deepEqual(sc.visual(), { id: ks[0], state: 'ready' });
      assert.deepEqual(studioRoots(), [`showcase:${ks[0]}`], 'облако ушло');
      console.log(`    проявление: шаг плоскости ≤ ${maxStep.toFixed(4)} за кадр 60 Гц`);
      // Повторный заход в главу — модель уже в памяти, но снова через проявление (единый язык).
      for (let i = 0; i < 2000 && sc.loadedCount < 2; i++) await tick();
      sc.show(ks[1], 0.55);
      sc.update(1 / 60);
      sc.show(ks[0], 0.55);
      sc.update(1 / 60);
      assert.equal(sc.studio.scan.uReveal.value, 1, 'готовая заранее — тоже проявление');
      assert.deepEqual(sc.visual(), { id: ks[0], state: 'scan' });
      const hidden = sc.hotspots().points.every((p) => p.hidden);
      assert.ok(hidden, 'подписи ждут конца проявления');
    } finally {
      sc.dispose();
      globalThis.fetch = realFetch;
    }
  });
}
