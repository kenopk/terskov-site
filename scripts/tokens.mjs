// @ts-check
/**
 * design-tokens.json + motion-tokens.json → CSS-переменные v3 «Чертёж»
 * (docs/design/v3/spec.md §2). Подключается Vite-плагином как виртуальный модуль
 * `virtual:tokens.css`: правка токенов не требует правки CSS.
 *
 *   theme.light.* / theme.dark.*   → --paper, --paper-2, --ink, --ink-muted, --line-thin,
 *                                    --grid, --signal, --on-signal, --scrim (две темы:
 *                                    :root = ватман, html[data-theme='dark'] = синька;
 *                                    без JS — prefers-color-scheme)
 *   theme.sky.*                    → --sky-light, --sky-dark (небо под именем без WebGL),
 *                                    --sky-tint, --sky-tint-mix (холодный ватман дневного кадра)
 *   drawing.grid.alpha.*           → --grid-alpha
 *   fontV3.draft / fontV3.text     → --font-draft, --font-text
 *   typeV3.<роль>                  → --t-<роль>-size, -weight, -lh, -tracking, -style
 *   spaceV3.scale.N                → --s-N
 *   drawing.line.s / s2            → --line-s, --line-s2
 *   motionV3.easing                → --ease-draw
 * Группы v0.5 («гибрид»: стекло, рейка, фазы неба) в CSS больше не выводятся.
 */
import { readFileSync } from 'node:fs';

const VIRTUAL_ID = 'virtual:tokens.css';
const RESOLVED_ID = '\0virtual:tokens.css';

/** @param {string} file */
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** @param {string} s */
const slug = (s) =>
  s
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

/**
 * Цвета темы → строки «--имя: значение».
 * @param {any} theme
 * @param {number} gridAlpha
 * @returns {[string, string][]}
 */
function themeVars(theme, gridAlpha) {
  /** @type {[string, string][]} */
  const out = [];
  for (const [k, v] of Object.entries(theme ?? {})) {
    const value = /** @type {any} */ (v)?.value;
    if (typeof value === 'string') out.push([`--${slug(k)}`, value]);
  }
  out.push(['--grid-alpha', String(gridAlpha)]);
  return out;
}

/** @param {[string, string | number][]} list */
const block = (list, indent = '  ') => list.map(([n, v]) => `${indent}${n}: ${v};`).join('\n');

/**
 * @param {any} design
 * @returns {string}
 */
export function tokensToCss(design) {
  /** @type {[string, string | number][]} */
  const vars = [];
  const add = (/** @type {string} */ name, /** @type {unknown} */ value) => {
    if (value === undefined || value === null || typeof value === 'object') return;
    vars.push([name, /** @type {string | number} */ (value)]);
  };

  const fam = { draft: design.fontV3?.draft?.family, text: design.fontV3?.text?.family };
  add('--font-draft', fam.draft);
  add('--font-text', fam.text);
  for (const [k, v] of Object.entries(design.typeV3 ?? {})) {
    if (typeof v !== 'object' || v === null) continue;
    const t = /** @type {any} */ (v);
    const n = slug(k);
    add(`--t-${n}-size`, t.size);
    add(`--t-${n}-weight`, t.weight ?? 400);
    add(`--t-${n}-lh`, t.lineHeight ?? 1.3);
    add(`--t-${n}-tracking`, t.tracking ?? '0em');
    add(`--t-${n}-style`, t.style ?? 'normal');
    add(`--t-${n}-family`, t.family === 'draft' ? 'var(--font-draft)' : 'var(--font-text)');
  }
  for (const [k, v] of Object.entries(design.spaceV3?.scale ?? {})) add(`--s-${slug(k)}`, v);
  const line = design.drawing?.line ?? {};
  add('--line-s', /^\S+/.exec(String(line.s ?? '2px'))?.[0]);
  add('--line-s2', /^\S+/.exec(String(line.s2 ?? '1px'))?.[0]);
  add('--line-dash', /^[\d.]+px [\d.]+px/.exec(String(line.dash ?? ''))?.[0]);
  add('--ease-draw', design.motionV3?.easing);
  add('--sky-light', design.theme?.sky?.light);
  add('--sky-dark', design.theme?.sky?.dark);
  add('--sky-tint', design.theme?.sky?.tint);
  add('--sky-tint-mix', design.theme?.sky?.tintMix);

  const alpha = design.drawing?.grid?.alpha ?? {};
  const light = themeVars(design.theme?.light, alpha.light ?? 0.55);
  const dark = themeVars(design.theme?.dark, alpha.dark ?? 0.6);

  return [
    '/* Сгенерировано из design-tokens.json (scripts/tokens.mjs). Не править вручную. */',
    `:root {\n${block(vars)}\n${block(light)}\n}`,
    `html[data-theme='dark'] {\n${block(dark)}\n}`,
    `@media (prefers-color-scheme: dark) {\n  html:not([data-theme]) {\n${block(dark, '    ')}\n  }\n}`,
    '',
  ].join('\n');
}

/** @returns {import('vite').Plugin} */
export function tokensPlugin() {
  const files = ['design-tokens.json', 'motion-tokens.json'];
  return {
    name: 'site:tokens',
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : undefined;
    },
    load(id) {
      if (id !== RESOLVED_ID) return undefined;
      for (const f of files) this.addWatchFile(f);
      return tokensToCss(readJson(files[0]));
    },
  };
}
