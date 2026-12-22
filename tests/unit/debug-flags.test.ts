/**
 * Флаги замера производительности (src/lib/debug-flags.ts): ?nosun и ?perf=a,b.
 * Запуск: npm run test:ui.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePerfFlags } from '../../src/lib/debug-flags.ts';

test('пусто без флагов', () => {
  assert.deepEqual(parsePerfFlags(''), []);
  assert.deepEqual(parsePerfFlags('?debug=fps&scene=off'), []);
});

test('голый флаг и со значением', () => {
  assert.deepEqual(parsePerfFlags('?nosun'), ['nosun']);
  assert.deepEqual(parsePerfFlags('?nosun=1'), ['nosun']);
});

test('выключенные значения не считаются', () => {
  assert.deepEqual(parsePerfFlags('?nosun=0'), []);
  assert.deepEqual(parsePerfFlags('?nosun=off'), []);
});

test('список через perf=', () => {
  assert.deepEqual(parsePerfFlags('?perf=nosun&debug=fps'), ['nosun']);
});

test('неизвестные и убранные в v3 флаги отбрасываются', () => {
  assert.deepEqual(parsePerfFlags('?perf=foo&nofoo&noglass&nobgfx'), []);
});
