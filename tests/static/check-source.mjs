// @ts-check
/**
 * Проверка клиентского кода на ловушки песочницы и движения (QA, роль 10).
 *
 *   cd /home/user/site-v2 && node tests/static/check-source.mjs
 *
 * Зачем: прототип владелец смотрит в iframe хостинга артефактов claude.ai
 * (песочница, возможно с «непрозрачным» origin) и, позже, на GitHub Pages.
 * В песочнице без allow-same-origin любое обращение к localStorage/sessionStorage
 * бросает SecurityError, а history.replaceState со сменой пути тоже может бросить.
 * Необработанное исключение посреди init обрывает всю цепочку анимаций.
 *
 * Правила (ошибка → код 1):
 *  storage      — localStorage / sessionStorage только внутри try { … }
 *  history      — history.replaceState / pushState только внутри try { … }
 *  io-margin    — IntersectionObserver с rootMargin: в cross-origin iframe поля
 *                 игнорируются (W3C Intersection Observer, §2.2 rootMargin) — предупреждение
 *  reduced      — перечисляет места, где reduced-motion выключает анимацию целиком
 *                 (справка для политики движения, не ошибка)
 */
import { join } from 'node:path';
import { createReport, read, walk } from './lib.mjs';

const SRC = process.argv[2] ?? 'src';
const R = createReport(`Проверка кода ${SRC}/ (песочница, движение)`);

/** Убрать комментарии, сохранив позиции (заменой на пробелы). */
function stripComments(s) {
  return s
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/(^|[^:\\])\/\/[^\n]*/g, (m, p) => p + ' '.repeat(m.length - p.length));
}

/** Внутри ли позиция pos блока try { … } (по балансу фигурных скобок). */
function insideTry(code, pos) {
  let depth = 0;
  for (let i = pos - 1; i >= 0; i--) {
    const c = code[i];
    if (c === '}') depth++;
    else if (c === '{') {
      if (depth === 0) {
        if (/\btry\s*$/.test(code.slice(Math.max(0, i - 12), i))) return true;
      } else depth--;
    }
  }
  return false;
}

const lineOf = (code, pos) => code.slice(0, pos).split('\n').length;

const files = walk(SRC)
  .filter((f) => /\.(ts|mjs|js)$/.test(f) && !f.endsWith('.d.ts') && !f.includes('/test/'))
  .map((f) => join(SRC, f));

let storageHits = 0;
let historyHits = 0;
for (const file of files) {
  const raw = read(file);
  const code = stripComments(raw);
  for (const m of code.matchAll(/\b(localStorage|sessionStorage)\b/g)) {
    // строки в типах/константах ключей не считаем: нужен доступ .getItem/.setItem/.removeItem
    const after = code.slice(m.index + m[0].length, m.index + m[0].length + 14);
    if (!/^\s*\.\s*(getItem|setItem|removeItem|clear|key|length)/.test(after)) continue;
    storageHits++;
    if (!insideTry(code, m.index))
      R.error('storage', `${file}:${lineOf(code, m.index)} ${m[0]}${after.split('(')[0]} вне try — в песочнице бросит SecurityError`);
  }
  for (const m of code.matchAll(/\bhistory\s*\.\s*(replaceState|pushState)\s*\(/g)) {
    historyHits++;
    if (!insideTry(code, m.index))
      R.error('history', `${file}:${lineOf(code, m.index)} history.${m[1]} вне try — в iframe с непрозрачным origin смена пути бросает SecurityError и обрывает обработчик`);
  }
  for (const m of code.matchAll(/new\s+IntersectionObserver\s*\(/g)) {
    const win = code.slice(m.index, m.index + 600);
    const rm = /rootMargin\s*:\s*['"`]([^'"`]+)['"`]/.exec(win);
    if (rm && /-?\d/.test(rm[1]) && rm[1].trim() !== '0px')
      R.warn('io-margin', `${file}:${lineOf(code, m.index)} rootMargin '${rm[1]}' — в cross-origin iframe игнорируется (W3C IO §2.2): срабатывание по краю окна, а не по середине`);
  }
  // справка: где reduced выключает анимацию полностью (return / if (!reduced))
  for (const m of code.matchAll(/if\s*\(([^)]*motion\.reduced[^)]*)\)\s*(return|\{)/g)) {
    R.ok('reduced', `${file}:${lineOf(code, m.index)} if (${m[1].trim()}) ${m[2] === 'return' ? 'return — анимация пропускается' : '{ … } — упрощённый путь'}`);
  }
}
R.ok('scan', `файлов: ${files.length}; обращений к storage: ${storageHits}; к history: ${historyHits}`);
process.exit(R.print() ? 1 : 0);
