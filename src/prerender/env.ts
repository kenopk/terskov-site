/**
 * Фон-окружение в пререндере (заявка сцены «Фон» п. 3, docs/scene/README.md).
 * Пресет — content/drone.config.json → environment.preset (нет блока —
 * пресет по умолчанию сцены; "none" — фото страницы, как в КТ2).
 * CSS-кадр пресета считается в node той же моделью, что шейдер
 * (src/scene/environment/fallback.ts, без three), и встаёт в <html> как
 * --env-* и data-scene-env: фон виден до загрузки JS, без WebGL, на
 * телефоне и на внутренних страницах; фото Bliss тогда не грузится.
 */
import { fallbackCss, type FallbackCss } from '../scene/environment/fallback.ts';
import {
  atmosphereAt,
  readEnvironmentConfig,
  sectionAtmospheres,
} from '../scene/environment/presets.ts';
import type { Content } from '../content/load';
import { phaseBackgrounds } from '../lib/sky-phases.ts';
import { scene as sceneTokens } from '../../design-tokens.json';

/** Фазы неба по секциям (design-tokens.json → scene.skyPhase). */
const SKY_PHASE = ((sceneTokens as { skyPhase?: Record<string, string> }).skyPhase ?? {}) as Record<
  string,
  string
>;

export interface EnvFrame {
  preset: string;
  css: FallbackCss;
  /**
   * style="…" для <html>: --env-bg, --env-top, --env-horizon, --env-bottom, --env-ink,
   * --env-plate и --env-bg-night / --env-bg-dawn (фазы неба, src/lib/sky-phases.ts).
   */
  style: string;
}

const cache = new WeakMap<Content, EnvFrame | null>();

/** null — окружение выключено (preset "none"): фон даёт фото страницы. */
export function envFrame(content: Content): EnvFrame | null {
  if (cache.has(content)) return cache.get(content) ?? null;
  const cfg = readEnvironmentConfig(content.drone?.environment);
  let frame: EnvFrame | null = null;
  if (cfg.def) {
    const css = fallbackCss(cfg.def, atmosphereAt(sectionAtmospheres(cfg.def, ['hero']), 0));
    // + кадры ночи и рассвета: без WebGL фаза неба совпадает со сценой (QA-4 П3).
    const vars = { ...css.vars, ...phaseBackgrounds(cfg.def, SKY_PHASE) };
    const style = Object.entries(vars)
      .map(([k, v]) => `${k}: ${v}`)
      .join('; ');
    frame = { preset: cfg.def.id, css, style };
  }
  cache.set(content, frame);
  return frame;
}
