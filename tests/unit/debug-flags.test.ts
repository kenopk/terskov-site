/**
 * Флаги замера производительности (src/lib/debug-flags.ts): ?nosun ?noglass
 * ?noheaderfx ?nobgfx и ?perf=a,b. Запуск: npm run test:ui.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePerfFlags } from '../../src/lib/debug-flags.ts';

test('пусто без флагов', () => {
  assert.deepEqual(parsePerfFlags(''), []);
  assert.deepEqual(parsePerfFlags('?debug=fps&scene=off'), []);
});

test('голые флаги и со значением', () => {
  assert.deepEqual(parsePerfFlags('?nosun&noglass'), ['nosun', 'noglass']);
  assert.deepEqual(parsePerfFlags('?nobgfx=1&noheaderfx=true'), ['noheaderfx', 'nobgfx']);
});

test('выключенные значения не считаются', () => {
  assert.deepEqual(parsePerfFlags('?nosun=0&noglass=off&nobgfx=false'), []);
});

test('список через perf=', () => {
  assert.deepEqual(parsePerfFlags('?perf=nobgfx,nosun&debug=fps'), ['nosun', 'nobgfx']);
});

test('неизвестные флаги отбрасываются', () => {
  assert.deepEqual(parsePerfFlags('?perf=foo&nofoo'), []);
});
