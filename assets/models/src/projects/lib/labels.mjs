/**
 * Запасные подписи якорей (extras.label) — только из текстов копирайтера
 * (docs/copy/showcase.json → projects.<slug>.hotspots[{id, label, _check?}]).
 *
 *   copyLabel(slug, id)            — {ru,en} или null (подписи нет / не подтверждена);
 *   applyCopyLabels(scene, slug)   — переписать userData.label у всех hotspot_*:
 *                                    подтверждённая подпись копирайтера или ничего.
 *
 * «Не подтверждена» = у подписи есть служебный ключ `_check` (копирайтер просит
 * сверить с владельцем или скрыть). Такой якорь остаётся в GLB (сцене нужны
 * координаты), но без extras.label: сайт не покажет придуманную деталь.
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
export const COPY_PATH = resolve(here, '../../../../../docs/copy/showcase.json');

let copy = null;
function load() {
  if (copy) return copy;
  if (!existsSync(COPY_PATH)) throw new Error(`labels: нет ${COPY_PATH}`);
  copy = JSON.parse(readFileSync(COPY_PATH, 'utf8')).projects ?? {};
  return copy;
}

/** Подтверждённая подпись копирайтера {ru,en} или null. */
export function copyLabel(slug, id) {
  const h = (load()[slug]?.hotspots ?? []).find((x) => x.id === id);
  if (!h || h._check !== undefined) return null;
  if (!h.label?.ru || !h.label?.en) return null;
  return { ru: h.label.ru, en: h.label.en };
}

/** Есть ли у копирайтера запись якоря (подтверждённая или нет). */
export function copyHas(slug, id) {
  return (load()[slug]?.hotspots ?? []).some((x) => x.id === id);
}

/** Переписать extras.label всех якорей сцены по текстам копирайтера. */
export function applyCopyLabels(scene, slug) {
  const out = { set: [], cleared: [] };
  scene.traverse((o) => {
    if (!o.name?.startsWith('hotspot_')) return;
    const id = o.name.slice('hotspot_'.length);
    const label = copyLabel(slug, id);
    if (label) {
      o.userData.label = label;
      out.set.push(id);
    } else {
      delete o.userData.label;
      out.cleared.push(id);
    }
  });
  return out;
}
