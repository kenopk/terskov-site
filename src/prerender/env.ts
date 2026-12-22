/**
 * Фон-окружение в пререндере (заявка сцены «Фон» п. 3, docs/scene/README.md).
 * Пресет — content/drone.config.json → environment.preset (нет блока —
 * пресет по умолчанию сцены; "none" — фото страницы, как в КТ2).
 * CSS-кадр пресета считается в node той же моделью, что шейдер
 * (src/scene/environment/fallback.ts, без three), и встаёт в <html> как
 * --env-* и data-scene-env: фон виден до загрузки JS, без WebGL, на
 * телефоне и на внутренних страницах.
 *
 * v3 (тема по местному времени): два кадра неба героя — дневной (--env-bg-light)
 * и ночной (--env-bg-dark), той же моделью, что сцена при setTheme (presets.ts →
 * themes). Какой виден — решает html[data-theme] (src/styles/v3.css).
 */
import { fallbackCss, type FallbackCss } from '../scene/environment/fallback.ts';
import {
  atmosphereAt,
  readEnvironmentConfig,
  sectionAtmospheres,
  type PresetDef,
  type SkyTheme,
} from '../scene/environment/presets.ts';
import type { Content } from '../content/load';
import { theme as themeTokens } from '../../design-tokens.json';
import { daySkyStops, skyGradient, themedSkyStops } from '../lib/theme-sky.ts';

export interface EnvFrame {
  preset: string;
  css: FallbackCss;
  /** style="…" для <html>: --env-bg-light, --env-bg-dark (и --env-* дневного кадра). */
  style: string;
  /** Высота камеры фона по листам главной, км (высотомер в поле подшивки). */
  altitudes: (ids: readonly string[]) => number[];
}

const cache = new WeakMap<Content, EnvFrame | null>();

/** Цвета текста темы, который стоит прямо на небе (имя, роль, подсказка, выноски). */
const inksOf = (t: 'light' | 'dark') => [
  themeTokens[t].ink.value,
  themeTokens[t]['ink-muted'].value,
  themeTokens[t].signal.value,
];

const frameOf = (def: PresetDef, theme: SkyTheme) =>
  fallbackCss(def, atmosphereAt(sectionAtmospheres(def, ['hero'], false, theme), 0));

/** null — окружение выключено (preset "none"): фон даёт фото страницы. */
export function envFrame(content: Content): EnvFrame | null {
  if (cache.has(content)) return cache.get(content) ?? null;
  const cfg = readEnvironmentConfig(content.drone?.environment);
  let frame: EnvFrame | null = null;
  const def = cfg.def;
  if (def) {
    const light = frameOf(def, 'light');
    const dark = frameOf(def, 'dark');
    // QA-8 П1-1: кадр дня не темнее theme.sky.light, ночи — не светлее theme.sky.dark
    // (текст листа тёмный днём и светлый ночью, имя стоит прямо на небе).
    const vars = {
      ...light.vars,
      // QA-10 АД п. 5: день — подмес к холодному ватману (theme.sky.tint), меньше сиреневого.
      '--env-bg-light': skyGradient(
        daySkyStops(
          light.stops,
          themeTokens.sky.tint,
          themeTokens.sky.tintMix,
          themeTokens.sky.light,
          inksOf('light'),
        ),
      ),
      '--env-bg-dark': skyGradient(
        themedSkyStops(dark.stops, themeTokens.sky.dark, 'dark', inksOf('dark')),
      ),
    };
    const style = Object.entries(vars)
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
    frame = {
      preset: def.id,
      css: light,
      style,
      altitudes: (ids) =>
        sectionAtmospheres(def, ids).map((a) => Math.round(a.altitudeKm * 10) / 10),
    };
  }
  cache.set(content, frame);
  return frame;
}
