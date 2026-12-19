/**
 * Разводка «веером» под 45°: каждая дорожка — вертикаль, диагональ 45°,
 * вертикаль; все диагонали заканчиваются на уровне z1 → дорожки не пересекаются.
 * from/to — массивы [[x,z]…] одинаковой длины (порядок по x совпадает).
 * axis 'z' — вертикали вдоль Z (по умолчанию), 'x' — вдоль X.
 */
export function fan(ctx, from, to, z1, { wd = 0.22, axis = 'z' } = {}) {
  for (let i = 0; i < from.length; i++) {
    let [ax, az] = from[i];
    let [bx, bz] = to[i];
    let Z1 = z1;
    if (axis === 'x') {
      [ax, az] = [az, ax];
      [bx, bz] = [bz, bx];
    }
    const s = Math.sign(bz - az) || 1;
    const dx = Math.abs(bx - ax);
    const k = Math.max(0, Math.abs(Z1 - az) - dx);
    let pts = [
      [ax, az],
      [ax, az + s * k],
      [bx, az + s * (k + dx)],
      [bx, bz],
    ];
    if (axis === 'x') pts = pts.map(([x, z]) => [z, x]);
    ctx.trace(pts, wd);
  }
}

/** Ряд точек: n штук от x0 с шагом step при z. */
export const row = (n, x0, step, z) => Array.from({ length: n }, (_, i) => [x0 + i * step, z]);
export const col = (n, z0, step, x) => Array.from({ length: n }, (_, i) => [x, z0 + i * step]);

/**
 * Разводка «полками» с фасками 45°: от выводов from (ряд у микросхемы)
 * к выводам to (дальний ряд). Каждая дорожка: отвод → горизонтальная полка
 * на своей дорожке-«полосе» → отвод к цели. Полосы назначаются так, чтобы
 * дорожки не пересекались. Ряды вдоль X (axis 'z': отводы вдоль Z) или
 * вдоль Z (axis 'x').
 */
export function shelf(ctx, from, to, lane0, laneStep = 0.6, { wd = 0.22, axis = 'z', c0 = 0.5 } = {}) {
  const sw = (p) => (axis === 'x' ? [p[1], p[0]] : p);
  const A = from.map(sw);
  const B = to.map(sw);
  const idx = A.map((_, i) => i);
  const left = idx.filter((i) => B[i][0] < A[i][0] - 1e-6).sort((i, j) => A[i][0] - A[j][0]);
  const right = idx.filter((i) => B[i][0] > A[i][0] + 1e-6).sort((i, j) => A[j][0] - A[i][0]);
  const straight = idx.filter((i) => Math.abs(B[i][0] - A[i][0]) <= 1e-6);
  const lane = new Map();
  left.forEach((i, k) => lane.set(i, k));
  right.forEach((i, k) => lane.set(i, k));
  for (const i of straight) ctx.trace([A[i], B[i]].map(sw), wd);
  for (const i of [...left, ...right]) {
    const [ax, az] = A[i];
    const [bx, bz] = B[i];
    const s = Math.sign(bz - az) || 1;
    const L = lane0 + s * lane.get(i) * laneStep;
    const hdir = Math.sign(bx - ax);
    const c = Math.min(c0, Math.abs(bx - ax) / 2, Math.abs(L - az) * 0.9, Math.abs(bz - L) * 0.9);
    const pts = [
      [ax, az],
      [ax, L - s * c],
      [ax + hdir * c, L],
      [bx - hdir * c, L],
      [bx, L + s * c],
      [bx, bz],
    ];
    ctx.trace(pts.map(sw), wd);
  }
}
