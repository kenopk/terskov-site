/**
 * Клиент: кадры фаз неба для пресета из ?env= без сцены (чанк вместе с fallback.ts).
 * Пресет из конфига ставит пререндер (src/prerender/env.ts).
 */
import { readEnvironmentConfig } from '../scene/environment/presets.ts';
import { scene } from '../../design-tokens.json';
import { phaseBackgrounds } from './sky-phases.ts';

const SKY_PHASE = ((scene as { skyPhase?: Record<string, string> }).skyPhase ?? {}) as Record<
  string,
  string
>;

export function phaseVarsFor(rawEnv: unknown, preset?: string): Record<string, string> {
  const cfg = readEnvironmentConfig(rawEnv, preset);
  return cfg.def ? phaseBackgrounds(cfg.def, SKY_PHASE) : {};
}
