// @ts-check
/**
 * design-tokens.json + motion-tokens.json → CSS-переменные (:root).
 * Подключается Vite-плагином как виртуальный модуль `virtual:tokens.css`:
 * правка токенов не требует правки CSS, имена переменных стабильны.
 *
 *   color.paper                → --color-paper
 *   color.derived.ink-muted    → --color-ink-muted
 *   font.family.sans           → --font-sans
 *   type.h2.{size,weight,…}    → --type-h2-size, --type-h2-weight, --type-h2-lh, --type-h2-tracking
 *   space.5 / space.fluid.*    → --space-5 / --space-section-y
 *   grid.{margin,gutter,maxWidth} → --grid-margin, --grid-gutter, --grid-max
 *   radius.* / z.* / size.* / optical.* → --radius-*, --z-*, --size-*, --optical-*
 *   motion easing.*.css        → --ease-*;  duration.* → --dur-* (секунды)
 */
import { readFileSync } from 'node:fs';

const VIRTUAL_ID = 'virtual:tokens.css';
const RESOLVED_ID = '\0virtual:tokens.css';

/** @param {string} file */
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

/** Кириллица и символы в ключах optical.* → латиница (имена переменных CSS). */
const TRANSLIT = /** @type {Record<string, string>} */ ({
  А: 'a',
  Т: 't',
  П: 'p',
  Н: 'n',
  Р: 'r',
  О: 'o',
  С: 's',
  '«': 'quote',
  '↗': 'arrow',
});

/** @param {string} s */
const slug = (s) =>
  s
    .replace(/[АТПНРОС«↗]/g, (ch) => TRANSLIT[ch] ?? '')
    .replace(/[^A-Za-z0-9-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();

/**
 * @param {any} design
 * @param {any} motion
 * @returns {string}
 */
export function tokensToCss(design, motion) {
  /** @type {[string, string | number][]} */
  const vars = [];
  const add = (/** @type {string} */ name, /** @type {unknown} */ value) => {
    if (value === undefined || value === null || typeof value === 'object') return;
    vars.push([name, /** @type {string | number} */ (value)]);
  };

  for (const [k, v] of Object.entries(design.color ?? {})) {
    if (k === 'derived') {
      for (const [dk, dv] of Object.entries(/** @type {any} */ (v)))
        add(`--color-${slug(dk)}`, dv?.value);
    } else if (k !== 'contrast') add(`--color-${slug(k)}`, /** @type {any} */ (v)?.value);
  }
  for (const [k, v] of Object.entries(design.font?.family ?? {}))
    add(`--font-${slug(k)}`, /** @type {any} */ (v).value);
  for (const [k, v] of Object.entries(design.type ?? {})) {
    if (typeof v !== 'object' || v === null) continue;
    const t = /** @type {any} */ (v);
    add(`--type-${slug(k)}-size`, t.size);
    add(`--type-${slug(k)}-weight`, t.weight);
    add(`--type-${slug(k)}-lh`, t.lineHeight);
    add(`--type-${slug(k)}-tracking`, t.tracking === '0' ? '0em' : t.tracking);
    add(`--type-${slug(k)}-measure`, t.measure);
  }
  for (const [k, v] of Object.entries(design.space ?? {})) {
    if (k === 'fluid')
      for (const [fk, fv] of Object.entries(/** @type {any} */ (v))) add(`--space-${slug(fk)}`, fv);
    else if (k !== 'note') add(`--space-${slug(k)}`, v);
  }
  add('--grid-margin', design.grid?.margin);
  add('--grid-gutter', design.grid?.gutter);
  add('--grid-max', design.grid?.maxWidth);
  for (const group of ['radius', 'z', 'size', 'optical']) {
    for (const [k, v] of Object.entries(design[group] ?? {})) {
      if (k === 'note') continue;
      add(`--${group}-${slug(k)}`, v);
    }
  }
  // v0.5: варианты для телефона (type.*.size-phone, weight-phone, lineHeight-phone).
  for (const [k, v] of Object.entries(design.type ?? {})) {
    if (typeof v !== 'object' || v === null) continue;
    const t = /** @type {any} */ (v);
    add(`--type-${slug(k)}-size-phone`, t['size-phone']);
    add(`--type-${slug(k)}-weight-phone`, t['weight-phone']);
    add(`--type-${slug(k)}-lh-phone`, t['lineHeight-phone']);
  }

  // v0.5 «гибрид»: стекло — имена переменных заданы в самих токенах (поле css).
  // Альфа плашки зависит от фазы неба: по умолчанию день, фазы — правилами ниже.
  /** @type {Record<string, Record<string, string | number>>} */
  const phases = {};
  const glass = /** @type {any} */ (design.glass ?? {});
  for (const [k, v] of Object.entries(glass)) {
    if (k === 'alpha') {
      for (const [ak, av] of Object.entries(/** @type {any} */ (v))) {
        const css = /** @type {any} */ (av)?.css;
        const value = /** @type {any} */ (av)?.value;
        const phase = /^plate-(day|night|dawn)$/.exec(ak)?.[1];
        if (phase) {
          (phases[phase] ??= {})[css] = value;
          if (phase === 'day') add(css, value);
        } else if (css) add(css, value);
      }
    } else if (v && typeof v === 'object' && /** @type {any} */ (v).css)
      add(/** @type {any} */ (v).css, /** @type {any} */ (v).value);
  }
  if (glass.blur?.phone) add('--glass-blur-phone', glass.blur.phone);

  // Рейка, подписи узлов, линии, HUD — плоско: --rail-*, --hotspot-*, --line-*.
  // Описания словами («auto (justify-content…)», «scale 1 → 1.8, …») — не значения CSS, пропускаем.
  const prose = (/** @type {unknown} */ v) =>
    typeof v === 'string' && /[А-Яа-яЁё→]|, offset |^auto \(/.test(v);
  const addCss = (/** @type {string} */ n, /** @type {unknown} */ v) => {
    if (!prose(v)) add(n, v);
  };
  const rail = /** @type {any} */ (design.rail ?? {});
  for (const k of ['width', 'height', 'right']) addCss(`--rail-${k}`, rail[k]);
  for (const [k, v] of Object.entries(rail.tick ?? {})) addCss(`--rail-tick-${slug(k)}`, v);
  for (const [k, v] of Object.entries(rail.color ?? {})) addCss(`--rail-color-${slug(k)}`, v);
  const hotspot = /** @type {any} */ (design.hotspot ?? {});
  for (const part of ['dot', 'ring'])
    for (const [k, v] of Object.entries(hotspot[part] ?? {}))
      addCss(`--hotspot-${part}-${slug(k)}`, v);
  if (hotspot.label?.offset) addCss('--hotspot-offset', hotspot.label.offset);
  for (const [k, v] of Object.entries(design.line ?? {}))
    if (k !== 'note') addCss(`--line-${slug(k)}`, v);
  const bracket = /** @type {any} */ (design.lidar ?? {}).bracket;
  if (bracket)
    for (const k of ['size', 'stroke', 'color', 'pad']) addCss(`--bracket-${k}`, bracket[k]);

  for (const [k, v] of Object.entries(motion.easing ?? {}))
    add(`--ease-${slug(k)}`, /** @type {any} */ (v).css);
  for (const [k, v] of Object.entries(motion.duration ?? {})) add(`--dur-${slug(k)}`, `${v}s`);

  const phaseCss = Object.entries(phases)
    .filter(([ph]) => ph !== 'day')
    .map(
      ([ph, map]) =>
        `html[data-sky='${ph}'] {\n${Object.entries(map)
          .map(([n, v]) => `  ${n}: ${v};`)
          .join('\n')}\n}\n`,
    )
    .join('');
  return `/* Сгенерировано из design-tokens.json и motion-tokens.json (scripts/tokens.mjs). Не править вручную. */\n:root {\n${vars
    .map(([n, v]) => `  ${n}: ${v};`)
    .join('\n')}\n}\n${phaseCss}`;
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
      return tokensToCss(readJson(files[0]), readJson(files[1]));
    },
  };
}
