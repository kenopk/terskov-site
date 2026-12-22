/**
 * Запасное небо по теме (src/lib/theme-sky.ts): QA-8 П1-1.
 * Днём текст тёмный (--ink) — небо не темнее theme.sky.light; ночью наоборот.
 * Запуск: npm run test:ui.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  clampSky,
  contrastRatio,
  luminance,
  parseSkyGradient,
  skyGradient,
  themedSkyStops,
} from '../../src/lib/theme-sky.ts';

const tokens = JSON.parse(readFileSync(new URL('../../design-tokens.json', import.meta.url), 'utf8'));
const SKY = tokens.theme.sky as { light: string; dark: string };
const INK = { light: tokens.theme.light.ink.value as string, dark: tokens.theme.dark.ink.value as string };
const SIGNAL = {
  light: tokens.theme.light.signal.value as string,
  dark: tokens.theme.dark.signal.value as string,
};
const MUTED = {
  light: tokens.theme.light['ink-muted'].value as string,
  dark: tokens.theme.dark['ink-muted'].value as string,
};

// Кадр стратосферы дня с живого сайта (QA-8, снимок 15): тёмный — имя не читалось.
const STRATO_DAY =
  'linear-gradient(180deg, #25334E 0%, #2E3C58 12.5%, #334360 25%, #344667 37.5%, #34496F 50%, #38537F 62.5%, #456897 75%, #6C94BB 87.5%, #A6B5B6 100%)';
const STRATO_NIGHT_BRIGHT = 'linear-gradient(180deg, #6C94BB 0%, #A6B5B6 100%)';

test('день: каждый опорный цвет не темнее theme.sky.light, текст ≥ 4,5:1', () => {
  const inks = [INK.light, MUTED.light, SIGNAL.light];
  const stops = themedSkyStops(parseSkyGradient(STRATO_DAY), SKY.light, 'light', inks);
  assert.equal(stops.length, 9);
  for (const s of stops) {
    assert.ok(contrastRatio(SIGNAL.light, s.hex) >= 4.5, `signal/${s.hex}`);
    assert.ok(luminance(s.hex) >= luminance(SKY.light) - 1e-4, `${s.hex} темнее предела`);
    assert.ok(contrastRatio(INK.light, s.hex) >= 4.5, `ink/${s.hex}`);
    assert.ok(contrastRatio(MUTED.light, s.hex) >= 4.5, `ink-muted/${s.hex}`);
  }
  // Оттенок сохраняется: небо остаётся голубоватым (B > R).
  const top = parseInt(stops[0]!.hex.slice(1), 16);
  assert.ok((top & 255) > (top >> 16));
});

test('ночь: светлый кадр притемняется до theme.sky.dark, светлый текст ≥ 4,5:1', () => {
  const inks = [INK.dark, MUTED.dark, SIGNAL.dark];
  const stops = themedSkyStops(parseSkyGradient(STRATO_NIGHT_BRIGHT), SKY.dark, 'dark', inks);
  for (const s of stops) {
    assert.ok(contrastRatio(SIGNAL.dark, s.hex) >= 4.5);
    assert.ok(luminance(s.hex) <= luminance(SKY.dark) + 1e-4);
    assert.ok(contrastRatio(INK.dark, s.hex) >= 4.5);
    assert.ok(contrastRatio(MUTED.dark, s.hex) >= 4.5);
  }
});

test('цвет уже в пределе темы не меняется; градиент собирается обратно', () => {
  assert.equal(clampSky('#E5EAEE', SKY.light, 'light'), '#E5EAEE');
  assert.equal(clampSky('#0C1627', SKY.dark, 'dark'), '#0C1627');
  const stops = parseSkyGradient(STRATO_DAY);
  assert.equal(skyGradient(stops), STRATO_DAY);
});

test('запасной цвет без кадра (--sky-light / --sky-dark) держит контраст текста темы', () => {
  assert.ok(contrastRatio(INK.light, SKY.light) >= 4.5);
  assert.ok(contrastRatio(MUTED.light, SKY.light) >= 4.5);
  assert.ok(contrastRatio(INK.dark, SKY.dark) >= 4.5);
  assert.ok(contrastRatio(MUTED.dark, SKY.dark) >= 4.5);
});
