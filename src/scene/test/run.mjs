/* global console, process, URL, structuredClone */
/**
 * Проверка логики сцены без браузера и без новых пакетов:
 *   node --experimental-strip-types src/scene/test/run.mjs
 * Модули .ts импортируются напрямую (Node ≥ 22.6 снимает типы).
 * Результаты — docs/scene/tests.md.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Box3, Group, Mesh, PerspectiveCamera, Vector3 } from 'three';
import * as M from '../math.ts';
import { parallaxOffsets, parseVh } from '../parallax.ts';
import { readSceneConfig, resolveSections, readMotion } from '../config.ts';
import { Flight, introPose, introLength, introHover, flightOptions } from '../flight.ts';
import { buildStub } from '../stub.ts';
import { signedVolume } from '../stub-vtol.ts';
import { rigModel, findPropellers, hullPoints } from '../rig.ts';
import { fillHeroZone, fitHero, placePose, projectRect } from '../fit.ts';
import { readAirframe, readMode, HERO_FRACTION_KT2 } from '../config.ts';
import { runEnvTests } from './env.mjs';
import { runShowcaseTests } from './showcase.mjs';

const root = new URL('../../../', import.meta.url);
const droneConfig = JSON.parse(readFileSync(new URL('content/drone.config.json', root), 'utf8'));
const motionTokens = JSON.parse(readFileSync(new URL('motion-tokens.json', root), 'utf8'));

let passed = 0;
const failed = [];
/**
 * Тест: синхронный — сразу; асинхронный (async) — по очереди (await перед итогом), чтобы
 * провал не ронял процесс без строки «✗» и тесты с подменой fetch не пересекались.
 */
let chain = Promise.resolve();
function report(name, err) {
  if (!err) {
    passed++;
    console.log(`  ✓ ${name}`);
    return;
  }
  failed.push(name);
  console.log(
    `  ✗ ${name}\n    ${String(err && err.message)
      .split('\n')
      .join('\n    ')}`,
  );
}
function test(name, fn) {
  if (fn.constructor.name !== 'AsyncFunction') {
    try {
      fn();
      report(name, null);
    } catch (err) {
      report(name, err);
    }
    return;
  }
  chain = chain.then(async () => {
    try {
      await fn();
      report(name, null);
    } catch (err) {
      report(name, err);
    }
  });
}
const near = (a, b, eps, msg) =>
  assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ожидалось ${b} ± ${eps}, получено ${a}`);

/* Страница по docs/ux/structure.md §3 и решению руководителя. */
// Главная v3 (вёрстка 2026-12-22): О себе → Образование → Опыт → Пет-проекты → Контакты.
const PAGE = [
  { id: 'hero', textSide: 'center' },
  { id: 'education', textSide: 'left' },
  { id: 'experience', textSide: 'right' },
  { id: 'projects', textSide: 'right' },
  { id: 'contacts', textSide: 'left' },
];

console.log('math.ts');
test('cubicBezier: края, линейная, CSS ease(0.5) ≈ 0.8024', () => {
  const lin = M.cubicBezier(0, 0, 1, 1);
  near(lin(0.3), 0.3, 1e-5);
  const ease = M.cubicBezier(0.25, 0.1, 0.25, 1);
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  near(ease(0.5), 0.8024034, 1e-4);
});
test('cubicBezier: glide монотонна; settle перелетает ~3 %', () => {
  const glide = M.cubicBezier(0.52, 0.02, 0.18, 1);
  let prev = 0;
  for (let i = 1; i <= 200; i++) {
    const v = glide(i / 200);
    assert.ok(v >= prev - 1e-9, `немонотонно в ${i / 200}`);
    prev = v;
  }
  const settle = M.cubicBezier(0.3, 1.32, 0.44, 1);
  let max = 0;
  for (let i = 0; i <= 400; i++) max = Math.max(max, settle(i / 400));
  assert.ok(max > 1.01 && max < 1.08, `перелёт ${max}`);
});
test('damp: не зависит от частоты кадров', () => {
  let a = 0;
  let b = 0;
  for (let i = 0; i < 60; i++) a = M.damp(a, 1, 0.3, 1 / 60);
  for (let i = 0; i < 30; i++) b = M.damp(b, 1, 0.3, 1 / 30);
  near(a, b, 1e-9);
  near(a, 1 - Math.exp(-1 / 0.3), 1e-9);
});
test('perFrameToTau: 0,12 на кадр при 60 к/с', () => {
  const v = M.damp(0, 1, M.perFrameToTau(0.12), 1 / 60);
  near(v, 0.12, 1e-9);
});
test('sectionCoordinate: удержание, переход, края', () => {
  const R = [
    { top: 0, height: 1000 },
    { top: 1000, height: 1000 },
    { top: 2000, height: 1000 },
  ];
  assert.equal(M.sectionCoordinate(500, R), 0);
  near(M.sectionCoordinate(900, R), 1 / 6, 1e-9, 'c=900');
  near(M.sectionCoordinate(1000, R), 0.5, 1e-9, 'граница');
  near(M.sectionCoordinate(1150, R), 1, 1e-9, 'начало удержания');
  assert.equal(M.sectionCoordinate(1500, R), 1);
  assert.equal(M.sectionCoordinate(2950, R), 2);
  assert.equal(M.sectionCoordinate(-100, R), 0);
  assert.equal(M.sectionCoordinate(9999, R), 2);
});
test('sectionCoordinate: монотонно и без скачков (шаг 1 px, glide)', () => {
  const R = [
    { top: 0, height: 900 },
    { top: 900, height: 1400 },
    { top: 2300, height: 700 },
    { top: 3100, height: 900 }, // зазор 100 px между секциями
  ];
  const glide = M.cubicBezier(0.52, 0.02, 0.18, 1);
  let prev = M.sectionCoordinate(0, R, [0.15, 0.85], glide);
  for (let c = 1; c <= 4200; c++) {
    const u = M.sectionCoordinate(c, R, [0.15, 0.85], glide);
    assert.ok(u >= prev - 1e-12, `назад в c=${c}`);
    assert.ok(u - prev < 0.02, `скачок ${u - prev} в c=${c}`);
    prev = u;
  }
  assert.equal(prev, 3);
});
test('poseAt: концы и дуга посередине', () => {
  const a = { x: 0, y: 0, depth: 4, yaw: 0, pitch: 0, roll: 0, scale: 1 };
  const b = { x: 0.5, y: 0.2, depth: 6, yaw: -60, pitch: 4, roll: 2, scale: 0.8 };
  assert.deepEqual(M.poseAt(0, [a, b], 0.07), a);
  assert.deepEqual(M.poseAt(1, [a, b], 0.07), b);
  const mid = M.poseAt(0.5, [a, b], 0.07);
  near(mid.y, 0.1 + 0.07, 1e-9, 'дуга');
  near(mid.yaw, -30, 1e-9);
});
test('bankFromVelocity: знак, ограничения', () => {
  const p = { rollGain: 18, rollMax: 14, pitchGain: 12, pitchMax: 10 };
  assert.ok(M.bankFromVelocity(0.3, 0, p).roll > 0, 'вправо → правый борт вниз');
  assert.ok(M.bankFromVelocity(-0.3, 0, p).roll < 0);
  assert.equal(M.bankFromVelocity(5, 0, p).roll, 14);
  assert.equal(M.bankFromVelocity(-5, 0, p).roll, -14);
  assert.equal(M.bankFromVelocity(5, 5, p).pitch, 10);
  assert.equal(M.bankFromVelocity(0, 0, p).pitch, 0);
});
test('brakePitch: полусинус −3°, без скачков на краях', () => {
  near(M.brakePitch(0), 0, 1e-12);
  near(M.brakePitch(0.45), -3, 1e-9);
  near(M.brakePitch(0.9), 0, 1e-12);
  for (let t = 0; t <= 1; t += 0.01) assert.ok(M.brakePitch(t) <= 0);
  near(M.brakePitch(0.001), 0, 0.02, 'плавный старт');
});
test('idleOffset: в пределах амплитуды, период 3,6 с', () => {
  for (let t = 0; t < 10; t += 0.05) {
    const o = M.idleOffset(t, 0.008, 0.6, 3.6);
    assert.ok(Math.abs(o.y) <= 0.008 + 1e-12 && Math.abs(o.roll) <= 0.6 + 1e-12);
    const o2 = M.idleOffset(t + 3.6, 0.008, 0.6, 3.6);
    near(o.y, o2.y, 1e-9);
  }
});
test('ndcToView → проекция возвращает те же NDC', () => {
  const fov = 35;
  const aspect = 1440 / 900;
  const v = M.ndcToView(0.5, -0.2, 5, fov, aspect);
  const t = Math.tan((fov * Math.PI) / 360);
  near(v.x / (-v.z * t * aspect), 0.5, 1e-12);
  near(v.y / (-v.z * t), -0.2, 1e-12);
});
test('aspectFit и isOffscreen', () => {
  assert.equal(M.aspectFit(16 / 9), 1);
  assert.ok(M.aspectFit(0.5) < 1 && M.aspectFit(0.5) >= 0.6);
  const r = M.screenRadius(1, 9, 35, 16 / 9);
  assert.ok(M.isOffscreen(1.5, 0.65, r.rx, r.ry), 'старт влёта за кадром');
  assert.ok(!M.isOffscreen(0, 0.18, r.rx, r.ry));
});
test('calloutRetract: 1 → 0 за 8 % героя', () => {
  assert.equal(M.calloutRetract(0, 0, 1000), 1);
  near(M.calloutRetract(40, 0, 1000), 0.5, 1e-9);
  assert.equal(M.calloutRetract(80, 0, 1000), 0);
  assert.equal(M.calloutRetract(500, 0, 1000), 0);
});
test('nextPixelRatio: вниз при долгом кадре, не ниже min', () => {
  assert.equal(M.nextPixelRatio(30, 2, 1, 2), 1.75);
  assert.equal(M.nextPixelRatio(30, 1, 1, 2), 1);
  assert.equal(M.nextPixelRatio(16.7, 1.5, 1, 2), 1.5);
  assert.equal(M.nextPixelRatio(8, 1.5, 1, 2), 1.75);
});
test('mirrorPose / droneSideOk', () => {
  const p = { x: 0.62, y: 0.3, depth: 6, yaw: -95, pitch: 6, roll: 4, scale: 0.75 };
  const m = M.mirrorPose(p);
  assert.deepEqual([m.x, m.yaw, m.roll, m.y, m.pitch], [-0.62, 95, -4, 0.3, 6]);
  assert.ok(!M.droneSideOk('right', 0.62));
  assert.ok(M.droneSideOk('right', -0.62));
  assert.ok(M.droneSideOk('center', 0.9));
});

test('keyCoordinate: дрейф в удержании линейно, перелёт по кривой, края', () => {
  const R = [
    { top: 0, height: 1000 },
    { top: 1000, height: 1000 },
  ];
  assert.equal(M.keyCoordinate(100, R), 0, 'до удержания первой');
  near(M.keyCoordinate(500, R), 0.5, 1e-9, 'середина удержания 0');
  near(M.keyCoordinate(850, R), 1, 1e-9, 'конец удержания 0');
  near(M.keyCoordinate(1000, R), 1.5, 1e-9, 'середина перелёта');
  near(M.keyCoordinate(1150, R), 2, 1e-9, 'начало удержания 1');
  near(M.keyCoordinate(1850, R), 3, 1e-9, 'конец удержания 1');
  assert.equal(M.keyCoordinate(5000, R), 3, 'после последней');
});
test('keyCoordinate: монотонно и без скачков; keyToSection совпадает с sectionCoordinate', () => {
  const R = [
    { top: 0, height: 900 },
    { top: 900, height: 1400 },
    { top: 2300, height: 700 },
    { top: 3100, height: 900 },
  ];
  const glide = M.cubicBezier(0.52, 0.02, 0.18, 1);
  let prev = M.keyCoordinate(0, R, [0.15, 0.85], glide);
  for (let c = 1; c <= 4200; c++) {
    const v = M.keyCoordinate(c, R, [0.15, 0.85], glide);
    assert.ok(v >= prev - 1e-12 && v - prev < 0.02, `c=${c}: ${prev} → ${v}`);
    near(M.keyToSection(v), M.sectionCoordinate(c, R, [0.15, 0.85], glide), 1e-9, `c=${c}`);
    prev = v;
  }
  assert.equal(prev, 7);
});
test('poseAtKeys: дуга только на перелётах, дрейф без дуги', () => {
  const a = { x: 0, y: 0, depth: 4, yaw: 0, pitch: 0, roll: 0, scale: 1 };
  const b = { x: 0.5, y: 0, depth: 4, yaw: 0, pitch: 0, roll: 0, scale: 1 };
  const k = M.keyPoses(
    [a, b],
    [
      { x: 0, y: 0.1 },
      { x: 0, y: 0 },
    ],
  );
  assert.equal(k.length, 4);
  near(M.poseAtKeys(0.5, k, 0.07).y, 0.05, 1e-12, 'дрейф: без дуги');
  near(M.poseAtKeys(1.5, k, 0.07).y, 0.05 + 0.07, 1e-12, 'перелёт: дуга');
});
test('kelvinTint: база → (1,1,1); ниже — теплее; яркость 1', () => {
  const same = M.kelvinTint(5600, 5600);
  near(same.r, 1, 1e-9);
  near(same.b, 1, 1e-9);
  const warm = M.kelvinTint(4300, 5600);
  assert.ok(warm.r > 1 && warm.b < 1, JSON.stringify(warm));
  near(0.2126 * warm.r + 0.7152 * warm.g + 0.0722 * warm.b, 1, 1e-9, 'яркость');
});

console.log('parallax.ts');
test('холм только вверх относительно неба, при любых токенах', () => {
  for (const tok of [
    { sky: -0.03, hill: -0.09 },
    { sky: -0.05, hill: 0.02 }, // ошибочные токены: холм вниз
    { sky: 0.04, hill: 0.01 },
  ]) {
    for (let p = 0; p <= 1; p += 0.05) {
      const o = parallaxOffsets(p, 900, tok);
      assert.ok(o.hill <= o.sky + 1e-9, `hill ${o.hill} > sky ${o.sky} (p=${p})`);
    }
  }
  const end = parallaxOffsets(1, 1000);
  near(end.sky, -30, 1e-9);
  near(end.hill, -90, 1e-9);
  assert.deepEqual(parallaxOffsets(0.5, 900, undefined, true), { sky: 0, hill: 0 });
  assert.deepEqual(parallaxOffsets(0, 900), { sky: 0, hill: 0 });
});
test('parseVh', () => {
  assert.equal(parseVh('-3vh', 0), -0.03);
  assert.equal(parseVh('12px', 7), 7);
  assert.equal(parseVh(-0.05, 0), -0.05);
});

console.log('config.ts (реальные drone.config.json и motion-tokens.json)');
const cfg = readSceneConfig(droneConfig, motionTokens);
test('секции в порядке конфига, позы и свет прочитаны', () => {
  assert.deepEqual(
    cfg.sections.map((s) => s.id),
    ['hero', 'education', 'experience', 'projects', 'contacts'],
  );
  const hero = cfg.sections[0];
  assert.equal(hero.pose.depth, droneConfig.sections.items.hero.depth);
  assert.equal(hero.pose.yaw, droneConfig.sections.items.hero.rotationDeg.yaw);
  assert.equal(hero.showCallouts, true);
  assert.equal(
    cfg.sections.find((x) => x.id === 'contacts').light.sun,
    droneConfig.lighting.perSection.contacts.sunIntensityMul,
  );
  assert.equal(cfg.intro.x, droneConfig.sections.intro.from.x);
  assert.equal(cfg.callouts.length, droneConfig.callouts.items.length);
  assert.equal(cfg.propellers.axis, 'y');
});
test('motion: дуги переведены в NDC (вверх +), удержание 15–85 %', () => {
  near(cfg.motion.transfer.arcLift, 0.07, 1e-12);
  near(cfg.motion.flyIn.arcLift, 0.12, 1e-12);
  assert.deepEqual(cfg.motion.transfer.hold, [0.15, 0.85]);
  near(cfg.motion.idle.bobY, 0.008, 1e-12);
  assert.equal(cfg.motion.reducedFade, 0.2);
});
test('пустой конфиг и пустые токены → значения по умолчанию, без исключений', () => {
  const c = readSceneConfig(null, null);
  assert.equal(c.sections.length, 0);
  assert.equal(c.modelSrc, 'assets/models/drone.glb');
  assert.equal(readMotion(undefined).flyIn.duration, 2.4);
});
const resolved = resolveSections(PAGE, cfg.sections);
test('сторона дрона — напротив текста страницы во всех секциях', () => {
  for (const r of resolved) {
    assert.ok(M.droneSideOk(r.textSide, r.pose.x), `${r.id}: x=${r.pose.x}, текст ${r.textSide}`);
  }
  const by = Object.fromEntries(resolved.map((r) => [r.id, r]));
  assert.ok(by.projects.pose.x < 0, 'проекты: дрон слева');
  assert.ok(by.education.pose.x > 0, 'образование: дрон справа');
  assert.ok(by.experience.pose.x < 0, 'опыт: дрон слева');
});
test('устаревшие стороны конфига отзеркалены и помечены', () => {
  const mirrored = resolved.filter((r) => r.mirrored).map((r) => r.id);
  console.log(`    отзеркалено по текущему конфигу: ${mirrored.join(', ') || 'нет'}`);
  for (const r of resolved) {
    const src = cfg.sections.find((s) => s.id === r.id);
    if (r.mirrored) assert.equal(r.pose.yaw, -src.pose.yaw, 'нос снова к тексту');
    else assert.equal(r.pose.x, src.pose.x);
  }
});
test('устаревший конфиг (дрон на стороне текста) — зеркалится', () => {
  const stale = structuredClone(droneConfig);
  stale.sections.items.projects.textSide = 'left';
  stale.sections.items.projects.screen.x = 0.62;
  stale.sections.items.projects.rotationDeg.yaw = -95;
  const r = resolveSections(PAGE, readSceneConfig(stale, motionTokens).sections);
  const pr = r.find((x) => x.id === 'projects');
  assert.equal(pr.mirrored, true);
  assert.equal(pr.pose.x, -0.62);
  assert.equal(pr.pose.yaw, 95);
});
test('мобильные позы, holdDrift, keyKelvin, slot/showOn, reducedMode', () => {
  const ex = cfg.sections.find((x) => x.id === 'experience');
  const raw = droneConfig.sections.items.experience;
  assert.deepEqual(ex.drift, { x: raw.holdDrift?.x ?? 0, y: raw.holdDrift?.y ?? 0 });
  if (raw.mobile) assert.equal(ex.mobilePose.x, raw.mobile.screen.x);
  assert.equal(ex.light.kelvin, droneConfig.lighting.perSection.experience.keyKelvin ?? null);
  const first = droneConfig.callouts.items[0];
  assert.equal(cfg.callouts[0].slot, first.slot ?? null);
  assert.equal(cfg.reducedMode, 'swap');
  assert.equal(
    readSceneConfig(droneConfig, { reducedMotion: { droneMode: 'hero' } }).reducedMode,
    'hero',
  );
});
test('псевдонимы и секции без позы', () => {
  const r = resolveSections(
    [
      { id: 'hero', textSide: 'center' },
      { id: 'work', textSide: 'right' },
      { id: 'teaching', textSide: 'right' },
    ],
    cfg.sections,
  );
  assert.equal(r[1].origin, 'alias');
  assert.equal(r[1].pose.depth, cfg.sections.find((x) => x.id === 'experience').pose.depth);
  assert.equal(r[2].origin, 'side');
  assert.ok(r[2].pose.x < 0);
});

const modes = resolved.map((r) => r.mode);
const capped = M.capCruiseDepth(
  resolved.map((r) => r.pose),
  modes,
  cfg.camera.cruiseMaxRelative,
);
test('габарит дрона на 1440×900 (справка для 3D-дизайнера и UX; до вписывания в кадр)', () => {
  const W = 1440;
  const H = 900;
  const aspect = W / H;
  const fov = cfg.camera.fovDeg;
  const rows = [];
  const h0 = capped[0];
  const size = M.sizeForHeroFraction(
    cfg.camera.heroHeightFraction,
    h0.depth,
    h0.scale,
    cfg.normalizeRadius,
    fov,
  );
  const heroR = M.screenRadius(cfg.normalizeRadius * h0.scale * size, h0.depth, fov, 16 / 9);
  near(heroR.ry, cfg.camera.heroHeightFraction, 1e-9, 'герой: доля высоты');
  for (const [i, r] of resolved.entries()) {
    const p = capped[i];
    const rad = M.screenRadius(
      cfg.normalizeRadius * p.scale * size * M.aspectFit(aspect),
      p.depth,
      fov,
      aspect,
    );
    const cx = ((p.x + 1) / 2) * W;
    const cy = ((1 - p.y) / 2) * H;
    const rpx = rad.ry * (H / 2);
    rows.push(
      `${r.id.padEnd(10)} ${r.mode.padEnd(6)} текст ${r.textSide.padEnd(6)} глуб ${p.depth.toFixed(1).padStart(4)} центр ${String(Math.round(cx)).padStart(4)},${String(Math.round(cy)).padStart(4)} px  радиус ${String(Math.round(rpx)).padStart(3)} px  по X ${Math.round(((cx - rpx) / W) * 100)}–${Math.round(((cx + rpx) / W) * 100)} %`,
    );
    assert.ok(cy - rpx > -rpx && cy + rpx < H + rpx, `${r.id}: дрон за кадром`);
  }
  console.log('    ' + rows.join('\n    '));
});

console.log('flight.ts');
const poses = resolved.map((r) => r.pose); // прежние тесты: Flight без самолётных опций = всё висение
const keys = M.keyPoses(
  poses,
  resolved.map((r) => r.drift),
);
/** targetV для «середины удержания секции u» без дрейфа: начало удержания = 2u. */
const K = (u) => 2 * u;
function run(flight, targetV, seconds, fps, onStep) {
  let out;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    out = flight.step({ targetV, dt: 1 / fps, aspect: 16 / 9, pointer: null });
    onStep?.(out, i);
  }
  return out;
}
test('перелёт hero → ru70: доходит до позы, крен по ходу, ≤ rollMax', () => {
  const f = new Flight(keys, cfg.motion, cfg.intro, 0);
  let maxRoll = 0;
  let minRoll = 0;
  const out = run(f, K(1), 4, 60, (o) => {
    maxRoll = Math.max(maxRoll, o.bankRoll);
    minRoll = Math.min(minRoll, o.bankRoll);
  });
  near(out.u, 1, 1e-3, 'u');
  near(out.pose.x, poses[1].x, 1e-3, 'x');
  assert.ok(maxRoll > 1, `крен ${maxRoll}`);
  const rollMax = cfg.motion.transfer.rollMax;
  assert.ok(
    maxRoll <= rollMax + 1e-9 && minRoll > -0.5,
    `крен ${minRoll}…${maxRoll}, предел ${rollMax}`,
  );
  assert.equal(out.settled, true);
});
test('торможение: после остановки нос задирается (pitch ниже табличного)', () => {
  const f = new Flight(keys, cfg.motion, cfg.intro, 0);
  let minDelta = 0;
  run(f, K(1), 5, 60, (o) => {
    if (o.u > 0.99) minDelta = Math.min(minDelta, o.pose.pitch - poses[1].pitch);
  });
  assert.ok(minDelta < -0.5, `минимум ${minDelta}`);
});
test('дрейф в удержании: к концу удержания поза сдвинута на holdDrift', () => {
  const i = resolved.findIndex((r) => r.drift.y !== 0);
  if (i < 0) return; // в конфиге нет дрейфа
  const f = new Flight(keys, cfg.motion, cfg.intro, 2 * i);
  const out = run(f, 2 * i + 1, 6, 60);
  near(out.pose.y, poses[i].y + resolved[i].drift.y, 0.009, 'y (с висением)');
});
test('частота кадров не меняет траекторию (30 vs 120 к/с)', () => {
  const a = new Flight(keys, cfg.motion, cfg.intro, 0);
  const b = new Flight(keys, cfg.motion, cfg.intro, 0);
  const oa = run(a, K(2), 0.5, 30);
  const ob = run(b, K(2), 0.5, 120);
  near(oa.v, ob.v, 1e-6);
});
test('влёт: старт за кадром, финиш в позе героя, событие один раз', () => {
  const f = new Flight(keys, cfg.motion, cfg.intro, 0);
  f.startIntro();
  const first = f.step({ targetV: 0, dt: 0, aspect: 16 / 9, pointer: null });
  near(first.pose.x, cfg.intro.x, 1e-6, 'старт x');
  let finished = 0;
  const out = run(f, 0, introLength(cfg.motion.flyIn) + 0.5, 60, (o) => {
    if (o.introFinished) finished++;
  });
  assert.equal(finished, 1);
  near(out.pose.x, poses[0].x, 1e-6, 'x');
  near(out.pose.yaw, poses[0].yaw, 1e-6, 'yaw');
  near(out.pose.y, poses[0].y, 0.009, 'y (с висением)');
});
test('introPose: дуга вверх, торможение носом вверх после attitudeDelay', () => {
  const m = cfg.motion.flyIn;
  const hero = poses[0];
  const mid = introPose(m.duration / 2, cfg.intro, hero, m);
  const straight = M.lerp(cfg.intro.y, hero.y, m.position(0.5));
  assert.ok(mid.y > straight, 'путь выгнут вверх');
  const brakeMid = introPose(m.attitudeDelay + m.attitudeDuration / 2, cfg.intro, hero, m);
  assert.ok(brakeMid.pitch < hero.pitch + 1, `pitch ${brakeMid.pitch}`);
});
test('без движения (reduced / «Пауза»): ровно табличная поза, без крена', () => {
  const f = new Flight(keys, cfg.motion, cfg.intro, 0);
  f.reduced = true;
  const out = f.step({ targetV: K(1.2), dt: 1 / 60, aspect: 16 / 9, pointer: { x: 1, y: 1 } });
  assert.deepEqual(out.pose, poses[1]);
  assert.equal(out.bankRoll, 0);
  assert.equal(out.idle, false);
});
test('указатель: yaw ±6° только в герое', () => {
  const f = new Flight(keys, cfg.motion, cfg.intro, 0);
  let out;
  for (let i = 0; i < 300; i++)
    out = f.step({ targetV: 0, dt: 1 / 60, aspect: 16 / 9, pointer: { x: 1, y: 0 } });
  near(out.pose.yaw - poses[0].yaw, 6, 0.05);
  const g = new Flight(keys, cfg.motion, cfg.intro, K(2));
  for (let i = 0; i < 300; i++)
    out = g.step({ targetV: K(2), dt: 1 / 60, aspect: 16 / 9, pointer: { x: 1, y: 0 } });
  near(out.pose.yaw, poses[2].yaw, 1e-6);
});

console.log('самолётный режим: масштаб, отлёт, марш, близость');
test('схема: vtol по умолчанию и по словам конфига; quad — всё висение', () => {
  assert.equal(readAirframe(null), 'vtol');
  assert.equal(readAirframe(droneConfig), 'vtol');
  assert.equal(readAirframe({ fallback: { procedural: { type: 'quadcopter' } } }), 'quad');
  assert.equal(readAirframe({ type: 'fixed-wing-vtol' }), 'vtol');
  assert.equal(readMode(undefined, 0, 'vtol'), 'hover');
  assert.equal(readMode(undefined, 3, 'vtol'), 'cruise');
  assert.equal(readMode('cruise', 3, 'quad'), 'hover');
  const q = readSceneConfig({ type: 'quad', sections: droneConfig.sections }, motionTokens);
  assert.ok(q.sections.every((x) => x.mode === 'hover'));
  assert.equal(cfg.sections[0].mode, 'hover');
});
test('масштаб: по умолчанию втрое больше КТ2 (0,38 → 1,14), поля конфига читаются', () => {
  const d = readSceneConfig({}, motionTokens).camera;
  near(d.heroHeightFraction, 3 * HERO_FRACTION_KT2, 1e-12);
  near(d.heroMinFraction, HERO_FRACTION_KT2, 1e-12);
  const raw = droneConfig.camera ?? {};
  if (raw.heroHeightFraction !== undefined)
    assert.equal(cfg.camera.heroHeightFraction, raw.heroHeightFraction);
  assert.ok(cfg.camera.heroHeightFraction >= 2.5 * HERO_FRACTION_KT2, 'крупный план');
  // Размер героя на экране пропорционален доле: втрое больше доля — втрое больше радиус.
  const a = M.sizeForHeroFraction(0.38, 4.2, 1, 1, 35);
  const b = M.sizeForHeroFraction(1.14, 4.2, 1, 1, 35);
  near(b / a, 3, 1e-9);
});
test('fitScale: окно с полем, зона имени выше дрона, центр внутри зоны', () => {
  const view = { w: 1440, h: 900 };
  const ext = { l: 400, r: 400, t: 200, b: 200 };
  // Центр 1000,500: справа 440 − 36 поля = 404 → k ≈ 1,01; снизу 400 − 36 = 364 / 200 → 1,82.
  let f = M.fitScale({ x: 1000, y: 500 }, ext, view, 36);
  near(f.k, 404 / 400, 1e-9);
  // Имя: полоса до y = 380 над центром → сверху остаётся 120 px (минус отступ 20) → k = 0,5.
  f = M.fitScale({ x: 1000, y: 500 }, ext, view, 36, [{ x0: 0, y0: 300, x1: 1300, y1: 380 }], 20);
  near(f.k, 100 / 200, 1e-9);
  assert.deepEqual(f.blocked, []);
  // Зона сбоку: отделяет её любая ось, берётся лучшая (по Y — 2,0; по X — 0,5) → решает окно.
  f = M.fitScale({ x: 1000, y: 500 }, ext, view, 36, [{ x0: 0, y0: 100, x1: 400, y1: 200 }]);
  near(f.k, 404 / 400, 1e-9);
  f = M.fitScale({ x: 1000, y: 500 }, ext, view, 0, [{ x0: 900, y0: 450, x1: 1100, y1: 550 }]);
  assert.deepEqual(f.blocked, [0]);
  // Зона дрона: силуэт остаётся внутри неё (сверху 500 − 300 = 200 → k = 1; снизу 600 − 500 → 0,5).
  f = M.fitScale({ x: 1000, y: 500 }, ext, view, 0, [], 0, { x0: 500, y0: 300, x1: 1400, y1: 600 });
  near(f.k, 0.5, 1e-9);
});
test('маршевые секции: не крупнее cruiseMaxRelative героя, глубина растёт, герой не тронут', () => {
  const hero = capped[0];
  assert.deepEqual(hero, resolved[0].pose);
  for (let i = 1; i < capped.length; i++) {
    if (modes[i] !== 'cruise') continue;
    const rel = M.apparentSize(capped[i]) / M.apparentSize(hero);
    assert.ok(rel <= cfg.camera.cruiseMaxRelative + 1e-9, `${resolved[i].id}: ${rel}`);
    assert.ok(capped[i].depth >= resolved[i].pose.depth, 'только дальше');
    assert.ok(capped[i].depth > hero.depth * 1.5, `${resolved[i].id}: глубина ${capped[i].depth}`);
  }
  const big = [hero, { ...hero, depth: hero.depth, x: 0.5 }];
  const c2 = M.capCruiseDepth(big, ['hover', 'cruise'], 0.25);
  near(M.apparentSize(c2[1]) / M.apparentSize(hero), 0.25, 1e-9);
});
test('departHold: отлёт начинается после прокрутки на departAfter окна', () => {
  const ranges = [
    { top: 0, height: 900 },
    { top: 900, height: 1400 },
    { top: 2300, height: 1200 },
  ];
  const holds = ranges.map(() => [0.15, 0.85]);
  holds[0] = M.departHold(900, ranges[0], 0.03, [0.15, 0.85]);
  near(holds[0][1], (450 + 27) / 900, 1e-9);
  const v = (sy) => M.keyCoordinate(sy + 450, ranges, holds);
  near(v(0), 2 * 0 + (0.5 - 0.15) / (holds[0][1] - 0.15), 1e-9);
  assert.ok(v(20) < 1, 'до порога — ещё висит');
  assert.ok(v(60) > 1, 'после 3 % окна — уже перелёт');
  // Без своей зоны (общая 15–85 %) перелёт начался бы только после 315 px.
  assert.ok(M.keyCoordinate(60 + 450, ranges, [0.15, 0.85]) < 1);
  // Монотонно, без скачков.
  let prev = -1;
  for (let sy = 0; sy <= 3000; sy += 1) {
    const x = v(sy);
    assert.ok(x >= prev - 1e-9, `немонотонно на ${sy}`);
    assert.ok(prev < 0 || x - prev < 0.05, `скачок на ${sy}`);
    prev = x;
  }
});
const vtolKeys = M.keyPoses(
  capped,
  resolved.map((r) => r.drift),
);
const hoverW = modes.map((m) => (m === 'hover' ? 1 : 0));
const plane = () =>
  new Flight(vtolKeys, cfg.motion, cfg.intro, 0, flightOptions(hoverW, cfg.flight));
test('отлёт hero → ru70: уменьшается, вглубь, в сторону от текста, висение → марш', () => {
  const f = plane();
  const sizes = [];
  const hovers = [];
  let maxBank = 0;
  const out = run(f, 2, 5, 60, (o) => {
    sizes.push(M.apparentSize(o.pose));
    hovers.push(o.hover);
    maxBank = Math.max(maxBank, Math.abs(o.bank));
  });
  const hero = capped[0];
  assert.ok(sizes[sizes.length - 1] < 0.5 * M.apparentSize(hero), 'дрон заметно меньше');
  assert.ok(out.pose.depth > hero.depth * 1.5, `глубина ${out.pose.depth}`);
  const ru70 = resolved[1];
  assert.ok(M.droneSideOk(ru70.textSide, out.pose.x), `сторона: x=${out.pose.x}`);
  near(out.hover, 0, 1e-6, 'марш');
  near(hovers[0], 1, 0.02, 'старт — висение');
  // Размер убывает почти монотонно (допуск — виражи и дуга).
  for (let i = 1; i < sizes.length; i++)
    assert.ok(sizes[i] <= sizes[i - 1] * 1.03, `рост размера на шаге ${i}`);
  assert.ok(maxBank > 2, `крен в развороте ${maxBank}`);
  assert.ok(maxBank <= cfg.flight.bankMax + cfg.flight.loiter.bank + 1e-6);
  assert.ok(Math.abs(out.bankRoll) < 0.05, 'коптерного крена в марше нет');
});
test('прокрутка вверх: возвращается в позу героя и снова висит', () => {
  const f = plane();
  run(f, 2, 4, 60);
  const out = run(f, 0, 5, 60);
  near(out.pose.x, capped[0].x, 1e-3, 'x');
  near(out.pose.depth, capped[0].depth, 1e-3, 'depth');
  near(out.hover, 1, 1e-6, 'висение');
  near(out.bank, 0, 0.05, 'крыло ровно');
});
test('марш: без коптерного наклона носа от скорости и торможения', () => {
  const f = plane();
  run(f, 4, 6, 60);
  let maxDev = 0;
  run(f, 6, 4, 60, (o) => {
    const ref = M.poseAtKeys(o.v, vtolKeys, cfg.motion.transfer.arcLift);
    maxDev = Math.max(maxDev, Math.abs(o.pose.pitch - ref.pitch));
  });
  assert.ok(maxDev < 0.05, `pitch отклоняется на ${maxDev}°`);
});
test('виражи в марше: рыскание ±yaw, крен в сторону поворота, без висения с наклоном', () => {
  const f = plane();
  run(f, 4, 8, 60);
  let prevYaw = null;
  let agree = 0;
  let total = 0;
  let minYaw = Infinity;
  let maxYaw = -Infinity;
  run(f, 4, cfg.flight.loiter.period, 60, (o) => {
    if (prevYaw !== null) {
      const rate = o.pose.yaw - prevYaw;
      if (Math.abs(rate) > 1e-3) {
        total++;
        if (Math.sign(o.bank) === -Math.sign(rate)) agree++;
      }
    }
    prevYaw = o.pose.yaw;
    minYaw = Math.min(minYaw, o.pose.yaw);
    maxYaw = Math.max(maxYaw, o.pose.yaw);
  });
  const amp = (maxYaw - minYaw) / 2;
  near(amp, cfg.flight.loiter.yaw, 0.2, 'амплитуда рыскания');
  assert.ok(agree / total > 0.95, `крен по повороту ${agree}/${total}`);
  const lo = M.loiterOffset(cfg.flight.loiter.period / 4, 90, cfg.flight.loiter);
  near(lo.x, 0, 1e-9, 'нос вбок: поперёк курса — это глубина, не x');
  assert.ok(lo.depthMul !== 1);
});
test('влёт в марше, зависание к концу; reduced — табличная поза без виражей', () => {
  const m = cfg.motion.flyIn;
  near(introHover(0, m), 0, 1e-9);
  near(introHover(introLength(m), m), 1, 1e-9);
  const f = plane();
  f.startIntro();
  const first = f.step({ targetV: 0, dt: 0, aspect: 16 / 9, pointer: null });
  near(first.hover, 0, 1e-9);
  const g = plane();
  g.reduced = true;
  const o = g.step({ targetV: 2.4, dt: 1 / 60, aspect: 16 / 9, pointer: null });
  assert.deepEqual(o.pose, capped[1]);
  assert.equal(o.bank, 0);
  assert.equal(o.hover, hoverW[1]);
});
test('близость: герой 1, марш 0, порог с плавным проявлением', () => {
  const heroSize = M.apparentSize(capped[0]);
  near(M.proximity(heroSize, heroSize, cfg.calloutsMode.farRatio), 1, 1e-12);
  for (let i = 1; i < capped.length; i++)
    near(M.proximity(M.apparentSize(capped[i]), heroSize, cfg.calloutsMode.farRatio), 0, 1e-9);
  const { threshold, fade } = cfg.calloutsMode;
  assert.equal(M.proximityOpacity(1, threshold, fade), 1);
  assert.equal(M.proximityOpacity(threshold - fade - 0.01, threshold, fade), 0);
  const mid = M.proximityOpacity(threshold - fade / 2, threshold, fade);
  assert.ok(mid > 0.3 && mid < 0.7, `${mid}`);
  assert.equal(cfg.calloutsMode.mode, droneConfig.callouts.mode ?? 'proximity');
  // При отлёте подписи гаснут: близость убывает вместе с размером.
  const f = plane();
  let prev = 2;
  run(f, 2, 4, 60, (o) => {
    const p = M.proximity(M.apparentSize(o.pose), heroSize, cfg.calloutsMode.farRatio);
    assert.ok(p <= prev + 0.03, 'близость растёт при отлёте');
    prev = p;
  });
  near(prev, 0, 1e-6);
});

console.log('stub.ts + stub-vtol.ts + rig.ts (three в node, без WebGL)');
const countTris = (root, skip) => {
  let tris = 0;
  root.traverse((o) => {
    if (o instanceof Mesh && !skip.includes(o)) {
      const g = o.geometry;
      tris += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    }
  });
  return tris;
};
const stub = buildStub(cfg.stub, cfg.airframe);
const rig = rigModel(stub.root, cfg, 'stub', stub.blurDiscs);
test('VTOL-заглушка: < 6000 треугольников, prop_lift_0..3 + prop_cruise', () => {
  const tris = countTris(stub.root, stub.blurDiscs);
  console.log(`    треугольников: ${tris}, мешей: ${stub.root.children.length}+`);
  assert.ok(tris < 6000, `${tris}`);
  const names = findPropellers(stub.root, cfg).map((n) => n.name);
  for (const n of ['prop_lift_0', 'prop_lift_1', 'prop_lift_2', 'prop_lift_3', 'prop_cruise'])
    assert.ok(names.includes(n), `нет ${n}: ${names}`);
  assert.equal(rig.propellers.filter((p) => p.kind === 'lift').length, 4);
  const cr = rig.propellers.filter((p) => p.kind === 'cruise');
  assert.equal(cr.length, 1);
  assert.equal(cr[0].axis, 'z');
  assert.ok(
    rig.propellers.every((p) => p.blur.length === 1),
    'у каждого винта свой диск',
  );
});
test('VTOL-заглушка: замкнутые поверхности с нормалями наружу, размах ≈ 2 м', () => {
  for (const name of ['fuselage', 'wing', 'tail_0', 'tail_1']) {
    const mesh = stub.root.getObjectByName(name);
    assert.ok(mesh, name);
    assert.ok(signedVolume(mesh.geometry) > 0, `${name}: объём ${signedVolume(mesh.geometry)}`);
  }
  const raw = buildStub(cfg.stub, 'vtol').root;
  const box = new Box3().setFromObject(raw, true);
  const size = box.getSize(new Vector3());
  near(size.x, cfg.stub.wing?.span ?? 2, 0.05, 'размах');
  assert.ok(size.z > 1 && size.z < 1.8, `длина ${size.z}`);
  // Нос по +Z: купол камеры впереди центра, маршевый винт позади.
  assert.ok(raw.getObjectByName('gimbal').position.z > 0.2);
  assert.ok(raw.getObjectByName('prop_cruise').position.z < -0.4);
});
test('квадрокоптер как вариант: 4 винта prop_0..3, все подъёмные', () => {
  const q = buildStub(cfg.stub, 'quad');
  const qcfg = readSceneConfig({ ...droneConfig, type: 'quad' }, motionTokens);
  const r = rigModel(q.root, qcfg, 'stub', q.blurDiscs);
  assert.equal(r.propellers.length, 4);
  assert.ok(r.propellers.every((p) => p.kind === 'lift'));
});
test('нормализация: описанная сфера радиуса 1 вокруг центра габарита', () => {
  rig.root.updateMatrixWorld(true);
  const v = new Vector3();
  let r = 0;
  rig.root.traverse((o) => {
    if (!(o instanceof Mesh) || !o.visible) return;
    const pos = o.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++)
      r = Math.max(r, v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).length());
  });
  near(r, cfg.normalizeRadius, 1e-6, 'радиус');
  const c = new Box3().setFromObject(rig.root, true).getCenter(new Vector3());
  near(c.length(), 0, 1e-6, 'центр');
});
test('силуэт (hull): ≤ ~700 точек, крайние точки совпадают с габаритом', () => {
  const h = rig.hull;
  assert.ok(h.length / 3 < 1000, `${h.length / 3}`);
  const box = new Box3().setFromObject(rig.root, true);
  let minX = Infinity;
  let maxX = -Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < h.length; i += 3) {
    minX = Math.min(minX, h[i]);
    maxX = Math.max(maxX, h[i]);
    maxZ = Math.max(maxZ, h[i + 2]);
  }
  near(minX, box.min.x, 1e-5, 'левая законцовка');
  near(maxX, box.max.x, 1e-5, 'правая законцовка');
  near(maxZ, box.max.z, 1e-5, 'нос/винт');
  assert.equal(hullPoints(rig.root).length, h.length);
});
test('выноски: маркер на каждую подпись, в пределах модели', () => {
  assert.equal(rig.anchors.size, cfg.callouts.length);
  for (const [id, a] of rig.anchors) {
    const w = a.getWorldPosition(new Vector3());
    assert.ok(w.length() <= cfg.normalizeRadius * 1.05, `${id}: ${w.length()}`);
  }
});

console.log('fit.ts: герой в кадре и мимо имени (1440×900 и 1280×800, без WebGL)');
function heroFitAt(W, H, extraAvoid = [], zoneFrac = null) {
  const st = buildStub(cfg.stub, cfg.airframe);
  const r = rigModel(st.root, cfg, 'stub', st.blurDiscs);
  const posNode = new Group();
  const bankNode = new Group();
  const attNode = new Group();
  const wingBankNode = new Group();
  attNode.rotation.order = 'ZXY';
  posNode.add(bankNode);
  bankNode.add(attNode);
  attNode.add(wingBankNode);
  wingBankNode.add(r.root);
  const rig = { posNode, bankNode, attNode, wingBankNode, model: r.root, hull: r.hull };
  const camera = new PerspectiveCamera(cfg.camera.fovDeg, W / H, 0.1, 100);
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
  const view = { width: W, height: H, fovDeg: cfg.camera.fovDeg };
  // Зона в долях окна (как в концепте) → px; поза героя — в центр зоны, как делает сцена.
  const bounds = zoneFrac
    ? { x0: zoneFrac.x0 * W, x1: zoneFrac.x1 * W, y0: zoneFrac.y0 * H, y1: zoneFrac.y1 * H }
    : null;
  const p = bounds
    ? {
        ...capped[0],
        x: (bounds.x0 + bounds.x1) / W - 1,
        y: 1 - (bounds.y0 + bounds.y1) / H,
      }
    : capped[0];
  const sizeMul = M.sizeForHeroFraction(
    cfg.camera.heroHeightFraction,
    p.depth,
    p.scale,
    cfg.normalizeRadius,
    cfg.camera.fovDeg,
  );
  const base = p.scale * sizeMul * M.aspectFit(W / H);
  const avoid = cfg.camera.avoid.map((a) => ({
    x0: ((a.x0 + 1) / 2) * W,
    x1: ((a.x1 + 1) / 2) * W,
    y0: ((1 - a.y1) / 2) * H,
    y1: ((1 - a.y0) / 2) * H,
  }));
  avoid.push(...extraAvoid);
  placePose(rig, p, base, view);
  const before = projectRect(rig, camera, view);
  const fit = fitHero({
    rig,
    camera,
    view,
    pose: p,
    baseScale: base,
    margin: cfg.camera.safeMargin * Math.min(W, H),
    avoid,
    pad: cfg.camera.avoidPadding,
    minFit: cfg.camera.heroMinFraction / cfg.camera.heroHeightFraction,
    bounds,
  });
  return { fit, before, avoid, bounds };
}
const fmt = (r) =>
  `x ${Math.round(r.x0)}–${Math.round(r.x1)}, y ${Math.round(r.y0)}–${Math.round(r.y1)} (${Math.round(r.x1 - r.x0)}×${Math.round(r.y1 - r.y0)})`;
for (const [W, H] of [
  [1440, 900],
  [1280, 800],
  [1920, 1080],
]) {
  test(`вписывание героя ${W}×${H}: в окне с полем, мимо зон camera.avoid`, () => {
    const { fit, before, avoid } = heroFitAt(W, H);
    const pad = cfg.camera.avoidPadding;
    const margin = cfg.camera.safeMargin * Math.min(W, H);
    const r = fit.rect;
    console.log(
      `    до: ${fmt(before)}; после: ${fmt(r)}; множитель ${fit.k.toFixed(3)} → доля ${(fit.k * cfg.camera.heroHeightFraction).toFixed(2)} (КТ2: 0,38)`,
    );
    assert.deepEqual(fit.blocked, []);
    const atFloor = fit.k <= cfg.camera.heroMinFraction / cfg.camera.heroHeightFraction + 1e-9;
    if (!atFloor) {
      assert.ok(r.x0 >= margin - 2 && r.x1 <= W - margin + 2, 'по ширине в окне');
      assert.ok(r.y0 >= margin - 2 && r.y1 <= H - margin + 2, 'по высоте в окне');
      for (const a of avoid) {
        const hit =
          r.x0 < a.x1 + pad - 2 &&
          r.x1 > a.x0 - pad + 2 &&
          r.y0 < a.y1 + pad - 2 &&
          r.y1 > a.y0 - pad + 2;
        assert.ok(!hit, `задевает зону ${fmt(a)}`);
      }
    } else console.log('    упёрлось в heroMinFraction — проверить композицию на КТ3');
    // Крупнее прежнего: видимая высота силуэта больше, чем у КТ2 (доля 0,38 при той же позе).
    assert.ok(fit.k * cfg.camera.heroHeightFraction >= HERO_FRACTION_KT2 - 1e-9);
  });
}
test('зона data-scene-avoid над дроном уменьшает его, но не ниже heroMinFraction', () => {
  const W = 1440;
  const H = 900;
  const free = heroFitAt(W, H).fit;
  const c = { x: ((capped[0].x + 1) / 2) * W, y: ((1 - capped[0].y) / 2) * H };
  const name = { x0: 80, y0: c.y - 140, x1: W - 80, y1: c.y - 100 };
  const t = heroFitAt(W, H, [name]).fit;
  assert.ok(t.k <= free.k + 1e-9);
  assert.ok(t.k >= cfg.camera.heroMinFraction / cfg.camera.heroHeightFraction - 1e-9);
  if (t.k > cfg.camera.heroMinFraction / cfg.camera.heroHeightFraction + 1e-6)
    assert.ok(t.rect.y0 >= name.y1 + cfg.camera.avoidPadding - 2, 'под именем');
});

test('зона дрона из концепта (x 0,42–0,955, y 0,09–0,43 окна): силуэт внутри, справка', () => {
  const W = 1440;
  const H = 900;
  const { fit, bounds } = heroFitAt(W, H, [], { x0: 0.42, x1: 0.955, y0: 0.09, y1: 0.43 });
  const r = fit.rect;
  const floor = cfg.camera.heroMinFraction / cfg.camera.heroHeightFraction;
  console.log(
    `    силуэт ${fmt(r)} = ${((r.x1 - r.x0) / W).toFixed(2)} ширины окна; доля ${(fit.k * cfg.camera.heroHeightFraction).toFixed(2)}${fit.k <= floor + 1e-9 ? ' (упёрлось в heroMinFraction)' : ''}`,
  );
  if (fit.k > floor + 1e-9) {
    assert.ok(r.x0 >= bounds.x0 - 2 && r.x1 <= bounds.x1 + 2, 'по ширине в зоне');
    assert.ok(r.y0 >= bounds.y0 - 2 && r.y1 <= bounds.y1 + 2, 'по высоте в зоне');
  }
});

test('герой ЗАПОЛНЯЕТ зону дрона: целиком в кадре и в зоне, крупно (десктоп ≈ ½ ширины, телефон)', () => {
  const cases = [
    [1920, 897, { x0: 0.42, x1: 0.955, y0: 0.09, y1: 0.43 }],
    [1440, 900, { x0: 0.42, x1: 0.955, y0: 0.09, y1: 0.43 }],
    [1280, 800, { x0: 0.42, x1: 0.955, y0: 0.09, y1: 0.43 }],
    [1440, 900, { x0: 0.4, x1: 0.97, y0: 0.08, y1: 0.62 }],
    [390, 844, { x0: 0.05, x1: 0.95, y0: 0.09, y1: 0.37 }],
    [820, 1180, { x0: 0.05, x1: 0.95, y0: 0.09, y1: 0.4 }],
  ];
  for (const [W, H, zf] of cases) {
    const st = buildStub(cfg.stub, cfg.airframe);
    const r = rigModel(st.root, cfg, 'stub', st.blurDiscs);
    const rig = { posNode: new Group(), bankNode: new Group(), attNode: new Group(), wingBankNode: new Group(), model: r.root, hull: r.hull };
    rig.attNode.rotation.order = 'ZXY';
    rig.posNode.add(rig.bankNode);
    rig.bankNode.add(rig.attNode);
    rig.attNode.add(rig.wingBankNode);
    rig.wingBankNode.add(r.root);
    const camera = new PerspectiveCamera(cfg.camera.fovDeg, W / H, 0.1, 100);
    camera.updateMatrixWorld();
    const view = { width: W, height: H, fovDeg: cfg.camera.fovDeg };
    const p = capped[0];
    const sizeMul = M.sizeForHeroFraction(cfg.camera.heroHeightFraction, p.depth, p.scale, cfg.normalizeRadius, cfg.camera.fovDeg);
    const zone = { x0: zf.x0 * W, x1: zf.x1 * W, y0: zf.y0 * H, y1: zf.y1 * H };
    const margin = cfg.camera.safeMargin * Math.min(W, H);
    const pad = cfg.camera.motionPad * Math.min(W, H);
    const f = fillHeroZone({
      rig, camera, view, pose: p,
      baseScale: p.scale * sizeMul * M.aspectFit(W / H),
      zone, margin, motionPad: pad,
      maxK: cfg.camera.heroMaxFraction / cfg.camera.heroHeightFraction,
      avoid: [], pad: 0,
    });
    const q = f.rect;
    assert.ok(q, 'есть силуэт');
    const wFrac = (q.x1 - q.x0) / W;
    console.log(`    ${W}×${H}: силуэт ${fmt(q)} = ${wFrac.toFixed(2)} ширины, ${((q.y1 - q.y0) / H).toFixed(2)} высоты; k ${f.k.toFixed(2)}`);
    // В окне с полем и в зоне (допуск 2 px — перспектива), с запасом на движение.
    assert.ok(q.x0 >= margin - 2 && q.x1 <= W - margin + 2 && q.y0 >= margin - 2 && q.y1 <= H - margin + 2, 'целиком в кадре');
    assert.ok(q.x0 >= zone.x0 + pad - 2 && q.x1 <= zone.x1 - pad + 2, 'по ширине в зоне');
    assert.ok(q.y0 >= zone.y0 + pad - 2 && q.y1 <= zone.y1 - pad + 2, 'по высоте в зоне');
    // Заполняет зону по одной из сторон (не мелкий).
    const fillW = (q.x1 - q.x0) / (zone.x1 - zone.x0 - 2 * pad);
    const fillH = (q.y1 - q.y0) / (Math.min(H - margin, zone.y1) - Math.max(margin, zone.y0) - 2 * pad);
    assert.ok(Math.max(fillW, fillH) > 0.97, `заполняет зону (${fillW.toFixed(2)} / ${fillH.toFixed(2)})`);
    if (W >= 1280 && zf.y1 - zf.y0 > 0.3) assert.ok(wFrac >= 0.42, 'на десктопе ≈ половина ширины');
  }
});

test('герой обходит имя: зона задевает data-scene-avoid → уменьшение, имя свободно', () => {
  const W = 1440;
  const H = 900;
  const st = buildStub(cfg.stub, cfg.airframe);
  const r = rigModel(st.root, cfg, 'stub', st.blurDiscs);
  const rig = { posNode: new Group(), bankNode: new Group(), attNode: new Group(), wingBankNode: new Group(), model: r.root, hull: r.hull };
  rig.attNode.rotation.order = 'ZXY';
  rig.posNode.add(rig.bankNode);
  rig.bankNode.add(rig.attNode);
  rig.attNode.add(rig.wingBankNode);
  rig.wingBankNode.add(r.root);
  const camera = new PerspectiveCamera(cfg.camera.fovDeg, W / H, 0.1, 100);
  const p = capped[0];
  const sizeMul = M.sizeForHeroFraction(cfg.camera.heroHeightFraction, p.depth, p.scale, cfg.normalizeRadius, cfg.camera.fovDeg);
  const name = { x0: 60, y0: 380, x1: 700, y1: 470 };
  const f = fillHeroZone({
    rig, camera, view: { width: W, height: H, fovDeg: cfg.camera.fovDeg }, pose: p,
    baseScale: p.scale * sizeMul, zone: { x0: 500, x1: 1400, y0: 60, y1: 500 },
    margin: 36, motionPad: 0, maxK: 3, avoid: [name], pad: 16,
  });
  assert.ok(f.ok, `имя не задето: ${fmt(f.rect)} k ${f.k.toFixed(2)}`);
  assert.ok(f.rect.y1 <= name.y0 - 16 + 1 || f.rect.x0 >= name.x1 + 16 - 1 || f.rect.y0 >= name.y1 + 16 - 1);
});

runEnvTests(test, near, droneConfig);
await runShowcaseTests(test, near);
await chain;

console.log(`\nИтого: ${passed} пройдено, ${failed.length} не пройдено`);
if (failed.length) {
  console.log(failed.map((f) => `  - ${f}`).join('\n'));
  process.exit(1);
}
