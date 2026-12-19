/**
 * Решение «запускать ли WebGL-сцену». Порядок: явное переопределение
 * (?scene=on|off) → нет WebGL2 → слабое устройство.
 * prefers-reduced-motion сцену не выключает (решение руководителя после КТ2):
 * сцена сама слушает настройку и переставляет дрон сменой прозрачности
 * ≤ 200 мс, без влёта, висения и винтов (docs/scene/README.md).
 */
export type SceneDecision =
  | { run: true; reason: 'ok' | 'forced' }
  | { run: false; reason: 'forced-off' | 'reduced-motion' | 'no-webgl' | 'weak-device' };

interface NavigatorExtras {
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

export function hasWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { failIfMajorPerformanceCaveat: true });
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(gl);
  } catch {
    return false;
  }
}

/** Эвристика слабого устройства: мало ядер/памяти, экономия трафика, телефон. */
export function isWeakDevice(): boolean {
  const nav = navigator as Navigator & NavigatorExtras;
  if (nav.connection?.saveData) return true;
  if (nav.deviceMemory !== undefined && nav.deviceMemory < 4) return true;
  if (nav.hardwareConcurrency !== undefined && nav.hardwareConcurrency < 4) return true;
  const phone =
    matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 768;
  return phone;
}

export function decideScene(search = location.search): SceneDecision {
  const forced = new URLSearchParams(search).get('scene');
  if (forced === 'off') return { run: false, reason: 'forced-off' };
  if (forced === 'on')
    return hasWebGL2() ? { run: true, reason: 'forced' } : { run: false, reason: 'no-webgl' };
  if (!hasWebGL2()) return { run: false, reason: 'no-webgl' };
  if (isWeakDevice()) return { run: false, reason: 'weak-device' };
  return { run: true, reason: 'ok' };
}
