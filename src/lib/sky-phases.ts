/**
 * CSS-кадры неба по фазам (QA-4 П3: без WebGL главы шли на дневном небе, со сценой —
 * на ночном). Рейка ставит html[data-sky='day|night|dawn'] (src/ui/rail.ts); для
 * каждой фазы здесь считается тот же градиент, что у сцены в секции-образце фазы
 * (day → hero, night → projects, dawn → contacts; ./../ui/page-math phaseSections),
 * той же моделью неба (src/scene/environment/fallback.ts, без three).
 * Переменные --env-bg-night / --env-bg-dawn — слои .stage__env::before/::after
 * (hybrid.css), день — сам --env-bg. Считается в пререндере и при ?env= без сцены.
 */
import { fallbackCss } from '../scene/environment/fallback.ts';
import { atmosphereAt, sectionAtmospheres, type PresetDef } from '../scene/environment/presets.ts';
import { phaseSections } from '../ui/page-math.ts';

/** --env-bg-<фаза> для фаз, кроме дня (день — --env-bg из кадра героя). */
export function phaseBackgrounds(
  def: PresetDef,
  skyPhase: Readonly<Record<string, string>>,
): Record<string, string> {
  const sections = phaseSections(skyPhase);
  const out: Record<string, string> = {};
  for (const phase of ['night', 'dawn'] as const) {
    const id = sections[phase];
    const css = fallbackCss(def, atmosphereAt(sectionAtmospheres(def, [id]), 0));
    out[`--env-bg-${phase}`] = css.vars['--env-bg'] ?? '';
  }
  return out;
}
