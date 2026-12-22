/* global console */
/**
 * Тесты фона (src/scene/environment): без браузера и GL — эталонная модель
 * неба на TypeScript, чтение конфига, свет дрона, CSS-фолбэк, согласованность
 * uniform-ов шейдера с моделью. Вызываются из run.mjs.
 */
import assert from 'node:assert/strict';
import * as P from '../environment/presets.ts';
import * as S from '../environment/sky-model.ts';
import { terrainHeight, marchTerrain } from '../environment/terrain-model.ts';
import { droneLighting } from '../environment/lighting.ts';
import { fallbackCss, contrast, flowColor } from '../environment/fallback.ts';
import { makeSkyUniforms } from '../environment/uniforms.ts';
import * as G from '../environment/glsl.ts';
import { placeSun, sunDiscLook, sunFrame, sameSunFrame, haloAlpha, HALO_RADII, SUN_DISC_RADIUS } from '../environment/sun-sprite.ts';

const IDS = ['hero', 'ru70', 'projects', 'skills', 'experience', 'contacts'];

function hue(rgb) {
  const [r, g, b] = rgb;
  const mx = Math.max(r, g, b);
  const mn = Math.min(r, g, b);
  if (mx - mn < 1e-6) return null;
  let h;
  if (mx === r) h = ((g - b) / (mx - mn)) % 6;
  else if (mx === g) h = (b - r) / (mx - mn) + 2;
  else h = (r - g) / (mx - mn) + 4;
  return (h * 60 + 360) % 360;
}
const sat = (c) => {
  const mx = Math.max(...c);
  return mx > 0 ? (mx - Math.min(...c)) / mx : 0;
};

export function runEnvTests(test, near, droneConfig) {
  console.log('environment/ (фон WebGL: эталон модели, конфиг, свет, фолбэк)');

  test('конфиг: нет блока → пресет по умолчанию; none → выключено; чужое имя → по умолчанию', () => {
    assert.equal(P.readEnvironmentConfig(undefined).preset, P.DEFAULT_PRESET);
    assert.equal(P.readEnvironmentConfig({ preset: 'none' }).def, null);
    assert.equal(P.readEnvironmentConfig({ preset: 'Relief' }).preset, 'relief');
    assert.equal(P.readEnvironmentConfig({ preset: 'mars' }).preset, P.DEFAULT_PRESET);
    assert.equal(P.readEnvironmentConfig({ preset: 'relief' }, 'flow').preset, 'flow');
    const cur = P.readEnvironmentConfig(droneConfig.environment);
    console.log(`    drone.config.json → environment: ${droneConfig.environment ? JSON.stringify(droneConfig.environment.preset) : 'нет блока'} → ${cur.preset}`);
  });

  test('конфиг: переопределения base/sections, hex → линейный, синонимы motion (fog, grid), границы', () => {
    const c = P.readEnvironmentConfig({
      preset: 'blueprint',
      resolution: 7,
      base: { gridColor: '#FF0000', fog: 0.07, exposure: 'x' },
      sections: { hero: { grid: 0.5, tint: '#808080', horizonY: 0.6 } },
    });
    assert.equal(c.def.resolution, 1);
    near(c.def.base.gridColor[0], 1, 1e-9);
    near(c.def.base.fogDensity, 0.07, 1e-12);
    assert.equal(c.def.base.exposure, P.PRESETS.blueprint.base.exposure);
    assert.equal(c.def.sections.hero.gridOpacity, 0.5);
    near(c.def.sections.hero.tint[0], P.srgbToLinear(128 / 255), 1e-9);
    // Чужой пресет через forcePreset не получает переопределений blueprint.
    const f = P.readEnvironmentConfig({ preset: 'blueprint', base: { exposure: 9 } }, 'relief');
    assert.equal(f.def.base.exposure, P.PRESETS.relief.base.exposure);
  });

  test('секции: порядок страницы, псевдонимы, интерполяция (концы, монотонность, кривая), без NaN', () => {
    for (const def of Object.values(P.PRESETS)) {
      const list = P.sectionAtmospheres(def, IDS);
      assert.equal(list.length, 6);
      const a0 = P.atmosphereAt(list, 0);
      const a5 = P.atmosphereAt(list, 5);
      near(a0.sunElevation, list[0].sunElevation, 1e-12);
      near(a5.sunElevation, list[5].sunElevation, 1e-12);
      near(P.atmosphereAt(list, -3).pitch, list[0].pitch, 1e-12);
      near(P.atmosphereAt(list, 99).pitch, list[5].pitch, 1e-12);
      for (let i = 0; i < 5; i++) {
        const lo = Math.min(list[i].sunElevation, list[i + 1].sunElevation);
        const hi = Math.max(list[i].sunElevation, list[i + 1].sunElevation);
        for (let k = 0; k <= 10; k++) {
          const a = P.atmosphereAt(list, i + k / 10, (t) => t * t * (3 - 2 * t));
          assert.ok(a.sunElevation >= lo - 1e-9 && a.sunElevation <= hi + 1e-9);
          for (const [key, v] of Object.entries(a))
            for (const x of [v].flat()) assert.ok(Number.isFinite(x), `${def.id}.${key} NaN`);
        }
      }
    }
    const def = P.PRESETS.stratosphere;
    const al = P.sectionAtmospheres(def, ['about', 'work']);
    near(al[0].sunElevation, P.atmosphereAt(P.sectionAtmospheres(def, ['ru70']), 0).sunElevation, 1e-12);
    near(al[1].sunElevation, P.atmosphereAt(P.sectionAtmospheres(def, ['experience']), 0).sunElevation, 1e-12);
  });

  test('v13 тема страницы: время суток одно на всю страницу, высота — по секциям', () => {
    const def = P.PRESETS.stratosphere;
    const order = droneConfig?.sections?.order ?? IDS;
    const plain = P.sectionAtmospheres(def, order);
    for (const theme of ['light', 'dark']) {
      const list = P.sectionAtmospheres(def, order, false, theme);
      const sun = new Set(list.map((a) => a.sunElevation));
      assert.equal(sun.size, 1, `${theme}: одно солнце на все секции`);
      list.forEach((a, i) => assert.equal(a.altitudeKm, plain[i].altitudeKm));
    }
    const day = P.sectionAtmospheres(def, ['hero'], false, 'light')[0];
    const night = P.sectionAtmospheres(def, ['hero'], false, 'dark')[0];
    assert.ok(day.sunElevation > 0 && night.sunElevation < -12, 'день — солнце над горизонтом, ночь — ниже −12°');
  });

  test('ТЗ v3 «взлёт»: высота камеры фона не убывает по всей странице (секции и переходы)', () => {
    const def = P.PRESETS.stratosphere;
    const order = droneConfig?.sections?.order ?? IDS;
    const glide = (t) => t * t * (3 - 2 * t);
    for (const portrait of [false, true]) {
      const list = P.sectionAtmospheres(def, order, portrait);
      for (const ease of [undefined, glide]) {
        let prev = -Infinity;
        for (let u = 0; u <= list.length - 1 + 1e-9; u += 0.05) {
          const h = P.atmosphereAt(list, u, ease).altitudeKm;
          assert.ok(h >= prev - 1e-9, `высота убывает в u=${u.toFixed(2)}: ${prev} → ${h}`);
          prev = h;
        }
      }
      for (let i = 0; i + 1 < list.length; i++)
        assert.ok(list[i + 1].altitudeKm >= list[i].altitudeKm, `${order[i]} → ${order[i + 1]}`);
      assert.ok(list.at(-1).altitudeKm > list[0].altitudeKm + 10, 'к концу заметно выше героя');
    }
    console.log(`    высота по секциям: ${P.sectionAtmospheres(def, order).map((a) => a.altitudeKm).join(' → ')} км`);
  });

  test('horizonY (контракт motion C4): горизонт ложится на заданную долю высоты', () => {
    for (const id of ['stratosphere', 'relief', 'blueprint']) {
      const base = P.PRESETS[id];
      const def = { ...base, sections: { hero: { horizonY: 0.62 } } };
      const a = P.sectionAtmospheres(def, ['hero'])[0];
      const U = S.skyUniforms(def, a);
      const dir = S.cameraRay(0, 1 - 2 * 0.62, def.fovDeg, 16 / 9, a.pitch, a.yaw);
      near(dir[1], U.muH, 2e-3, `${id}: dir.y на горизонте`);
    }
  });

  test('echelon (порт А): горизонт на 0,58 в герое и 0,78 в контактах, как в README А', () => {
    const def = P.PRESETS.echelon;
    const list = P.sectionAtmospheres(def, IDS);
    const horizonAt = (a) => {
      let lo = 0;
      let hi = 1;
      for (let k = 0; k < 40; k++) {
        const m = (lo + hi) / 2;
        const c = S.cameraRay(0, 1 - 2 * m, 38, 16 / 10, a.pitch, 0);
        if (c[1] > 0) lo = m;
        else hi = m;
      }
      return (lo + hi) / 2;
    };
    near(horizonAt(list[0]), 0.58, 0.01, 'hero');
    near(horizonAt(list[5]), 0.78, 0.01, 'contacts');
  });

  test('небо: синий зенит, светлый горизонт днём; закат краснее; стратосфера темнее у зенита', () => {
    const def = { ...P.PRESETS.stratosphere, planetKm: 6371 };
    const day = { ...def.base, altitudeKm: 0, sunElevation: 55, sunAzimuth: 0, haze: 0 };
    const U = S.skyUniforms(def, day);
    const o = { time: 0, travel: 0, pixelAngle: 0.002, plain: true };
    const zen = S.physicalRadiance([0, 1, 0], U, o);
    const hor = S.physicalRadiance(norm([0, 0.02, 1]), U, o);
    assert.ok(zen[2] > zen[1] && zen[1] > zen[0], `зенит синий ${zen}`);
    assert.ok(S.luminance(hor) > S.luminance(zen), 'горизонт светлее зенита');
    assert.ok(hor[2] / hor[0] < zen[2] / zen[0], 'горизонт белее зенита');
    const sunset = S.skyUniforms(def, { ...day, sunElevation: 1.5 });
    const toward = S.physicalRadiance(norm([0, 0.03, -1]), sunset, o);
    assert.ok(toward[0] / toward[2] > hor[0] / hor[2] * 2, 'у солнца на закате краснее');
    const high = S.skyUniforms(def, { ...day, altitudeKm: 20 });
    assert.ok(S.luminance(S.physicalRadiance([0, 1, 0], high, o)) < S.luminance(zen) * 0.3, 'зенит в стратосфере тёмный');
  });

  test('горизонт: опускание и кривизна (луч чуть выше — небо, чуть ниже — земля)', () => {
    const def = P.PRESETS.stratosphere;
    const a = def.base;
    const U = S.skyUniforms(def, a);
    const dip = Math.acos(def.planetKm / (def.planetKm + a.altitudeKm));
    near(U.muH, -Math.sin(dip), 1e-9);
    const above = Math.sqrt(1 - (U.muH + 0.003) ** 2);
    const below = Math.sqrt(1 - (U.muH - 0.003) ** 2);
    assert.ok(S.sphereHit(U.muH + 0.003, def.planetKm, a.altitudeKm, 0) < 0 && above > 0);
    assert.ok(S.sphereHit(U.muH - 0.003, def.planetKm, a.altitudeKm, 0) > 0 && below > 0);
    console.log(`    стратосфера: горизонт опущен на ${(dip * 57.3).toFixed(1)}° (R ${def.planetKm} км, высота ${a.altitudeKm} км)`);
  });

  test('все пресеты и секции: цвет кадра конечен, в [0; 1]; верх кадра не фиолетовый (ТЗ §4)', () => {
    for (const def of Object.values(P.PRESETS)) {
      P.sectionAtmospheres(def, IDS).forEach((a, i) => {
        const U = S.skyUniforms(def, a);
        for (let y = 0; y <= 8; y++)
          for (let x = -1; x <= 1; x += 0.5) {
            const dir = S.cameraRay(x, 1 - y / 4, def.fovDeg, 16 / 9, a.pitch, a.yaw);
            const c = S.shadeDirection(dir, U, { time: 3, travel: 2, pixelAngle: 0.002 });
            for (const v of c) assert.ok(Number.isFinite(v) && v >= 0 && v <= 1, `${def.id}/${IDS[i]}`);
          }
        const top = def.features.flow ? flowColor(a, 0.05) : S.columnColor(def, a, 0.05);
        const h = hue(top);
        if (h !== null && sat(top) > 0.25)
          assert.ok(!(h > 250 && h < 320), `${def.id}/${IDS[i]}: верх кадра фиолетовый (тон ${h.toFixed(0)}°)`);
      });
    }
  });

  test('шум: hash в [0; 1), value noise непрерывен, fbm в (0; 1)', () => {
    for (let i = 0; i < 2000; i++) {
      const h = S.hash12(i * 1.37 - 500, i * 0.71 + 3);
      assert.ok(h >= 0 && h < 1);
    }
    let maxJump = 0;
    for (let i = 0; i < 2000; i++) {
      const x = i * 0.001;
      maxJump = Math.max(maxJump, Math.abs(S.vnoise(x + 0.001, 3.3) - S.vnoise(x, 3.3)));
      const f = S.fbm(x * 37, x * 11, 5);
      assert.ok(f > 0 && f < 1);
    }
    assert.ok(maxJump < 0.01, `скачок ${maxJump}`);
  });

  test('рельеф: долина под камерой свободна при любом сдвиге полёта; луч вниз находит землю', () => {
    const camH = P.PRESETS.relief.cameraHeight;
    let maxH = -Infinity;
    for (let z = -95; z <= 3; z += 0.5)
      for (let tr = 0; tr < 400; tr += 37)
        for (const x of [-1.2, 0, 1.2]) maxH = Math.max(maxH, terrainHeight(x, z - tr));
    assert.ok(maxH < camH - 0.8, `дно долины ${maxH.toFixed(2)} м, камера ${camH} м`);
    const t = marchTerrain([0, camH, 0], norm([0, -0.3, -1]), 0);
    assert.ok(t > 0 && t < 40);
    console.log(`    дно долины ≤ ${maxH.toFixed(2)} м; камера ${camH} м`);
  });

  test('свет дрона: ключ сверху и единичный, день ярче сумерек, ночью — холодная луна, без скачков', () => {
    for (const def of Object.values(P.PRESETS)) {
      const list = P.sectionAtmospheres(def, IDS);
      let prev = null;
      for (let u = 0; u <= 5; u += 0.02) {
        const l = droneLighting(def, P.atmosphereAt(list, u));
        near(Math.hypot(...l.keyDir), 1, 1e-6);
        assert.ok(l.keyDir[1] > 0.1, `${def.id}: ключ снизу`);
        for (const v of [...l.keyColor, ...l.hemiSky, ...l.hemiGround]) assert.ok(v >= 0 && v <= 1 + 1e-9);
        if (prev) {
          const d = Math.hypot(...l.keyDir.map((v, i) => v - prev.keyDir[i]));
          assert.ok(d < 0.2, `${def.id} u=${u.toFixed(2)}: ключ прыгнул на ${d.toFixed(3)}`);
          assert.ok(Math.abs(l.keyIntensity - prev.keyIntensity) < 0.15, `${def.id}: скачок яркости`);
        }
        prev = l;
      }
    }
    const s = P.sectionAtmospheres(P.PRESETS.stratosphere, IDS);
    // Гибрид: день в герое ярче ночи у витрин; ночью ключ — холодная луна.
    const day = droneLighting(P.PRESETS.stratosphere, s[0]);
    const nightS = droneLighting(P.PRESETS.stratosphere, s[2]);
    assert.ok(day.keyIntensity > nightS.keyIntensity, 'день ярче ночи');
    assert.ok(nightS.keyColor[2] >= nightS.keyColor[0], 'ночью у витрин ключ холодный');
    const night = droneLighting(P.PRESETS.relief, P.sectionAtmospheres(P.PRESETS.relief, IDS)[0]);
    assert.ok(night.keyColor[2] > night.keyColor[0], 'ночью ключ холодный');
  });

  test('свет дрона (review-2 №4): ключ со стороны камеры и сверху, контровой сзади, полусфера не насыщенно-синяя', () => {
    const def = P.PRESETS.stratosphere;
    const s = P.sectionAtmospheres(def, IDS);
    for (const [i, a] of s.entries()) {
      const l = droneLighting(def, a);
      assert.ok(l.keyDir[2] > 0.2, `${IDS[i]}: ключ со стороны камеры (z ${l.keyDir[2].toFixed(2)})`);
      assert.ok(l.keyDir[1] > 0.4, `${IDS[i]}: ключ сверху`);
      assert.ok(l.rimDir[2] < -0.5, `${IDS[i]}: контровой сзади`);
      assert.ok(Math.min(...l.hemiSky) > 0.4, `${IDS[i]}: полусфера неба ближе к белому`);
    }
    const hero = droneLighting(def, s[0]);
    assert.ok(hero.keyDir[0] > 0.2, 'в герое ключ справа — со стороны солнца');
    assert.ok(hero.keyIntensity >= 1, 'днём ключ не слабее конфига');
    assert.ok(hero.rimColor[2] >= hero.rimColor[0], 'контровой холодный');
  });

  test('диск солнца (review-2 №2, v10): холст дрона в полном разрешении, купол — только запасной (uSunDisc), гаснет ночью и за кромкой', () => {
    assert.ok(/#if defined\(SUN_DISC_UNIFORM\)[\s\S]*\* 40\.0 \* uSunDisc;[\s\S]*#elif !defined\(NO_SUN_DISK\)[\s\S]*\* 40\.0;\s*#endif/.test(G.DOME_FRAG), 'диск в куполе под uSunDisc');
    assert.ok(/#ifdef SUN_DISC_UNIFORM\s*uniform float uSunDisc;/.test(G.DOME_FRAG), 'uniform объявлен');
    const def = P.PRESETS.stratosphere;
    const s = P.sectionAtmospheres(def, IDS);
    const day = sunDiscLook(S.skyUniforms(def, s[0]));
    assert.ok(day.alpha > 0.95 && Math.min(...day.rgb) > 0.85, `днём диск белый и непрозрачный (${day.alpha})`);
    for (const id of ['projects', 'skills']) {
      assert.equal(sunDiscLook(S.skyUniforms(def, s[IDS.indexOf(id)])).alpha, 0, `${id}: ночью диска нет`);
    }
    // Плавно на переходе день → ночь (без вспышек): прозрачность не растёт к ночи.
    const list = s;
    let prev = 1;
    for (let u = 1; u <= 2; u += 0.01) {
      const al = sunDiscLook(S.skyUniforms(def, P.atmosphereAt(list, u))).alpha;
      assert.ok(al <= prev + 0.02, `u=${u.toFixed(2)}: диск вспыхнул`);
      prev = al;
    }
    // Положение: солнце героя (азимут +30°, высота 16°) — справа сверху; радиус ~14 px на 1080.
    const a = s[0];
    const U = S.skyUniforms(def, a);
    const v = S.worldToCamera(U.sunDir, a.pitch, a.yaw);
    const f = 1 / Math.tan((def.fovDeg * Math.PI) / 360);
    const at = placeSun(v, f / (1920 / 1080), f, 1920, 1080);
    assert.ok(at && at.x > 1920 * 0.6 && at.y < 1080 * 0.35, `солнце героя справа сверху: ${at && at.x.toFixed(0)},${at && at.y.toFixed(0)}`);
    near(at.r, (SUN_DISC_RADIUS * f * 1080) / 2, 1e-9);
    assert.ok(at.r > 9 && at.r < 16, `радиус ${at.r.toFixed(1)} px`);
    assert.equal(placeSun([0, 0, 1], 1, 1, 100, 100), null, 'за камерой — нет');
    // Кадр для холста дрона: квантован, без NaN; тот же кадр — «без изменений» (холст не будится).
    const fr = sunFrame(day, at);
    assert.ok(fr && Number.isFinite(fr.x + fr.y + fr.r + fr.alpha));
    assert.ok(sameSunFrame(fr, sunFrame(day, { ...at, x: at.x + 0.01 })), 'сдвиг < 0,05 px — тот же кадр');
    assert.ok(!sameSunFrame(fr, sunFrame(day, { ...at, x: at.x + 1 })), 'сдвиг 1 px — новый кадр');
    assert.equal(sunFrame({ ...day, alpha: 0 }, at), null, 'прозрачный — нет кадра');
    assert.equal(sunFrame(day, null), null);
    // Профиль (тот же, что в шейдере sun-layer.ts): диск непрозрачен, край ±0,75 px, ореол спадает к 7 r.
    assert.equal(haloAlpha(0, at.r), 1);
    assert.ok(Math.abs(haloAlpha(at.r, at.r) - (0.5 + 0.5 * 0.55)) < 0.05, 'край — половина диска поверх ореола');
    let prevA = 1;
    for (let d = 0; d <= at.r * HALO_RADII; d += 0.5) {
      const a = haloAlpha(d, at.r);
      assert.ok(a <= prevA + 1e-9, `ореол не растёт наружу (d=${d})`);
      prevA = a;
    }
    assert.equal(haloAlpha(at.r * HALO_RADII + 1, at.r), 0);
    console.log(`    солнце героя: ${at.x.toFixed(0)}×${at.y.toFixed(0)} px из 1920×1080, r ${at.r.toFixed(1)} px`);
  });

  test('CSS-фолбэк: 9 опорных цветов, цвет текста по контрасту; печать для дизайнеров', () => {
    for (const def of Object.values(P.PRESETS)) {
      const list = P.sectionAtmospheres(def, IDS);
      const css = fallbackCss(def, list[0]);
      assert.equal(css.stops.length, 9);
      for (const st of css.stops) assert.match(st.hex, /^#[0-9A-F]{6}$/);
      assert.ok(css.vars['--env-bg'].startsWith('linear-gradient(180deg'));
      const ink = css.vars['--env-ink'];
      const mid = css.stops[4].hex;
      console.log(
        `    ${def.id.padEnd(12)} ${css.stops.map((s) => s.hex).join(' ')}  текст ${ink} (мин. контраст в полосе текста ${css.inkContrast}, к центру ${contrast(ink, mid).toFixed(1)})`,
      );
    }
    assert.equal(fallbackCss(P.PRESETS.blueprint, P.sectionAtmospheres(P.PRESETS.blueprint, IDS)[0]).vars['--env-ink'], '#15203A');
    assert.equal(fallbackCss(P.PRESETS.relief, P.sectionAtmospheres(P.PRESETS.relief, IDS)[0]).vars['--env-ink'], '#F4F6F8');
  });

  test('шейдеры ↔ модель: uniform-ы неба есть в GLSL и в makeSkyUniforms; скобки; нет зарезервированных имён', () => {
    const u = makeSkyUniforms();
    const declared = [...G.SKY.matchAll(/uniform\s+\w+\s+(u\w+);/g)].map((m) => m[1]);
    for (const name of declared) assert.ok(name in u, `${name} нет в makeSkyUniforms`);
    for (const k of Object.keys(S.skyUniforms(P.PRESETS.relief, P.PRESETS.relief.base))) {
      if (k === 'physical') continue;
      const name = 'u' + k[0].toUpperCase() + k.slice(1);
      const alias = { uLimb: 'uLimb', uCloud: 'uCloud', uGradMix: 'uGradMix', uCamH: 'uCamH' }[name] ?? name;
      assert.ok(declared.includes(alias), `${alias} не объявлен в SKY`);
    }
    const all = [G.DOME_FRAG, G.DOME_VERT, G.TERRAIN_FRAG, G.TERRAIN_VERT, G.FLOW_FRAG, G.ECHELON_FRAG, G.PARTICLE_VERT, G.PARTICLE_FRAG, G.SCREEN_VERT];
    // Зарезервированные слова GLSL ES 3.0 как имена переменных — частая причина «шейдер не собрался».
    const reserved = new Set('half fixed input output filter sample common partition active cast namespace using class union enum typedef template this packed goto inline noinline volatile public static extern external interface long short double unsigned superp resource'.split(' '));
    for (const src of all) {
      assert.equal((src.match(/\{/g) || []).length, (src.match(/\}/g) || []).length, 'скобки {}');
      assert.equal((src.match(/\(/g) || []).length, (src.match(/\)/g) || []).length, 'скобки ()');
      for (const m of src.matchAll(/\b(?:float|int|bool|vec[234]|mat[234])\s+([A-Za-z_]\w*)/g))
        assert.ok(!reserved.has(m[1]) && !m[1].startsWith('gl_'), `имя «${m[1]}» зарезервировано в GLSL`);
    }
    assert.ok(G.TERRAIN_HEIGHT.includes('pow(r, 1.7) * (7.0 + 15.0 * big)'), 'высоты = terrain-model.ts');
  });
}

function norm(a) {
  const l = Math.hypot(...a);
  return a.map((v) => v / l);
}
