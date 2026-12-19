// @ts-check
/**
 * Общие помощники статических проверок (QA, роль 10). Без npm-пакетов:
 * только node:fs/path/zlib и регулярные выражения по готовому HTML из dist/.
 * HTML генерирует наш пререндер (src/prerender/), поэтому разметка предсказуема;
 * регулярки рассчитаны на неё, а не на произвольный HTML.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/** Все файлы под dir (пути относительно dir, через «/»). */
export function walk(dir) {
  /** @type {string[]} */
  const out = [];
  const rec = (/** @type {string} */ d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) rec(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  if (existsSync(dir)) rec(dir);
  return out.sort();
}

export const read = (/** @type {string} */ p) => readFileSync(p, 'utf8');
export const size = (/** @type {string} */ p) => statSync(p).size;

/** Сбор результатов: error роняет прогон (код 1), warn — только печатается. */
export function createReport(title) {
  /** @type {{level: 'error'|'warn'|'ok', check: string, msg: string}[]} */
  const items = [];
  return {
    title,
    items,
    error: (check, msg) => items.push({ level: 'error', check, msg }),
    warn: (check, msg) => items.push({ level: 'warn', check, msg }),
    ok: (check, msg) => items.push({ level: 'ok', check, msg }),
    print() {
      const icon = { error: '✗', warn: '!', ok: '✓' };
      console.log(`\n== ${title} ==`);
      for (const it of items) console.log(`${icon[it.level]} [${it.check}] ${it.msg}`);
      const e = items.filter((i) => i.level === 'error').length;
      const w = items.filter((i) => i.level === 'warn').length;
      console.log(`\nИтог: ошибок ${e}, предупреждений ${w}, пройдено ${items.length - e - w}`);
      return e;
    },
  };
}

/** Значения атрибута attr во всех тегах строки html. */
export function attrValues(html, attr) {
  const re = new RegExp(`\\s${attr}\\s*=\\s*"([^"]*)"`, 'g');
  return [...html.matchAll(re)].map((m) => m[1]);
}

/** Теги с именем name: [{raw, attrs}] */
export function tags(html, name) {
  const re = new RegExp(`<${name}(\\s[^>]*)?>`, 'gi');
  return [...html.matchAll(re)].map((m) => ({ raw: m[0], attrs: parseAttrs(m[1] ?? '') }));
}

/** @returns {Record<string, string>} */
export function parseAttrs(s) {
  /** @type {Record<string, string>} */
  const a = {};
  for (const m of s.matchAll(/([:\w-]+)(?:\s*=\s*"([^"]*)")?/g)) a[m[1].toLowerCase()] = m[2] ?? '';
  return a;
}

export const decode = (/** @type {string} */ s) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_m, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

/** Видимый текст: без <script>, <style>, тегов. */
export function visibleText(html) {
  return decode(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' '),
  );
}

/** JSON из <script type="application/json" id="…">. */
export function jsonScript(html, id) {
  const m = new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)</script>`).exec(html);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return undefined;
  }
}

/** Все строки внутри значения JSON (рекурсивно). */
export function jsonStrings(v) {
  /** @type {string[]} */
  const out = [];
  const rec = (/** @type {unknown} */ x) => {
    if (typeof x === 'string') out.push(x);
    else if (Array.isArray(x)) x.forEach(rec);
    else if (x && typeof x === 'object') Object.values(x).forEach(rec);
  };
  rec(v);
  return out;
}

export const KB = 1024;
export const MB = 1024 * 1024;
export const fmtKB = (/** @type {number} */ n) => `${(n / KB).toFixed(1)} КБ`;
