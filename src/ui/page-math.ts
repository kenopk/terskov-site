/**
 * Чистая математика прокрутки главной (без DOM и без импортов — проверяется
 * tests/unit/page-math.test.ts в node). Здесь:
 *
 * - точка покоя главы-витрины и остановки клавиш PageDown/PageUp (QA-3 П2-1, QA-4 П3);
 * - «браузер довёл до якоря #project-…» с учётом scroll-padding/scroll-margin (QA-4 П2-2);
 * - якорь прокрутки при изменении размера окна: что было на экране — то и остаётся
 *   (QA-4 П2-3);
 * - витрина при WebGL (ТЗ v3): когда показывать метки узлов и постер-фолбэк главы.
 * v3: фазы неба по прокрутке и прячущаяся шапка убраны (тема — по времени, шапка
 * всегда на виду).
 */

/**
 * Точка покоя главы (= PHASES.rest в src/scene/showcase-math.ts): модель раскрыта и
 * видны все подписи. Snap, клавиши и вход по якорю ведут сюда.
 */
export const REST = 0.55;

/** Фаза поворота (= PHASES.turn): полный оборот модели — подписи узлов не показываются. */
export const TURN: readonly [number, number] = [0.15, 0.4];
export const inTurn = (p: number): boolean => p >= TURN[0] && p < TURN[1];

/** Глава длиннее окна в 1,2 раза — липкий кадр с прокруткой внутри (десктоп). */
export const isSticky = (height: number, vh: number): boolean => height > vh * 1.2;

/** Смещение точки покоя от верха главы, px (0 — не липкая глава). */
export function restOffsetOf(height: number, vh: number): number {
  return isSticky(height, vh) ? Math.round(REST * (height - vh)) : 0;
}

/** Прогресс главы 0…1 при верхе главы на `top` px от верха окна. */
export function chapterProgress(top: number, height: number, vh: number): number {
  const p = -top / Math.max(1, height - vh);
  return p < 0 ? 0 : p > 1 ? 1 : p;
}

/**
 * Следующая остановка PageDown (dir 1) / PageUp (dir −1) из списка y (px документа).
 * Остановки дальше `maxScreens` экранов не берутся — клавиша работает как обычно.
 */
export function nextStop(
  stops: readonly number[],
  now: number,
  dir: 1 | -1,
  vh: number,
  maxScreens = 2.6,
): number | undefined {
  const next =
    dir > 0
      ? stops.filter((y) => y > now + 4).sort((a, b) => a - b)[0]
      : stops.filter((y) => y < now - 4).sort((a, b) => b - a)[0];
  if (next === undefined || Math.abs(next - now) > maxScreens * vh) return undefined;
  return next;
}

/**
 * Остановка клавиши с учётом листов (QA-11 П2): если между текущим положением и
 * остановкой лежит верх листа (`sheets`, px документа), клавиша работает как обычная
 * прокрутка — иначе короткий лист («Опыт») пролетался целиком к первой витрине.
 * Остановки перехватываются только внутри листа проектов.
 */
export function keyStop(
  stops: readonly number[],
  sheets: readonly number[],
  now: number,
  dir: 1 | -1,
  vh: number,
  maxScreens = 2.6,
): number | undefined {
  const next = nextStop(stops, now, dir, vh, maxScreens);
  if (next === undefined) return undefined;
  const lo = Math.min(now, next) + 4;
  const hi = Math.max(now, next) - 4;
  return sheets.some((y) => y > lo && y < hi) ? undefined : next;
}

/**
 * Браузер поставил цель якоря туда, куда ставит переход по #id: верх цели на
 * scroll-padding-top корня + scroll-margin-top цели (шапка, 88 px), либо на 0 (без
 * отступов). Если пользователь или восстановление прокрутки увели страницу — false.
 */
export function landedAtAnchor(top: number, expected: number, tol = 4): boolean {
  return Math.abs(top - expected) < tol || Math.abs(top) < tol;
}

/** Блок страницы в координатах документа (для якоря прокрутки). */
export interface Block {
  id: string;
  /** Верх в px документа (scrollY + rect.top). */
  top: number;
  height: number;
  /** Глава-витрина (липкий кадр). */
  chapter: boolean;
}

/** Что было на экране до изменения размера окна. */
export type ScrollAnchor =
  | { id: string; kind: 'chapter'; p: number; atRest: boolean }
  | { id: string; kind: 'block'; frac: number }
  | { kind: 'top' };

/**
 * Якорь прокрутки: глава под серединой окна — её прогресс (и «в покое»); иначе
 * самый вложенный блок под серединой — доля его высоты на середине окна. Блоки
 * передаются в порядке «вложенные раньше внешних».
 */
export function captureAnchor(blocks: readonly Block[], scrollY: number, vh: number): ScrollAnchor {
  if (scrollY < 2) return { kind: 'top' };
  const mid = scrollY + vh / 2;
  const hit = blocks.find((b) => b.top <= mid && b.top + b.height > mid);
  if (!hit) return { kind: 'top' };
  if (hit.chapter && isSticky(hit.height, vh)) {
    const p = chapterProgress(hit.top - scrollY, hit.height, vh);
    return { id: hit.id, kind: 'chapter', p, atRest: Math.abs(p - REST) < 0.02 };
  }
  return { id: hit.id, kind: 'block', frac: (mid - hit.top) / Math.max(1, hit.height) };
}

/**
 * Где окажется окно после изменения размера: та же глава в том же прогрессе (в
 * покое — ровно в точке покоя), тот же блок той же долей на середине окна.
 * Глава, ставшая нелипкой (телефон), — её середина на середине окна.
 * null — блока больше нет, прокрутку не трогаем.
 */
export function restoreY(
  anchor: ScrollAnchor,
  blocks: readonly Block[],
  vh: number,
  maxY: number,
): number | null {
  if (anchor.kind === 'top') return 0;
  const b = blocks.find((x) => x.id === anchor.id);
  if (!b) return null;
  let y: number;
  if (anchor.kind === 'chapter' && isSticky(b.height, vh)) {
    const p = anchor.atRest ? REST : anchor.p;
    y = b.top + Math.round(p * (b.height - vh));
  } else {
    const frac = anchor.kind === 'block' ? anchor.frac : 0.5;
    y = b.top + frac * b.height - vh / 2;
  }
  return Math.round(Math.min(Math.max(0, y), Math.max(0, maxY)));
}

/* ---------- витрина при WebGL (ТЗ v3, scene-api v7) ---------- */

/** Состояние главы по scene:chapter-visual (тип — scene-api.ts; здесь без импортов). */
export type VisualState = 'scan' | 'ready' | 'error';

/**
 * Метки узлов модели главы: модель этой главы загружена и в кадре (inFrame сцены v6)
 * и проявлена целиком — scene:chapter-visual 'ready' для этой главы (облако точек и
 * проявление идут без меток). visual = null — сцена без события v11: по готовности.
 */
export function chapterLabelsOn(o: {
  id: string;
  frameProject: string | null;
  ready: boolean;
  inFrame?: boolean;
  visual: { id: string | null; state: VisualState } | null;
}): boolean {
  if (o.frameProject !== o.id || !o.ready || o.inFrame === false) return false;
  if (!o.visual) return true;
  return o.visual.id === o.id && o.visual.state === 'ready';
}

/**
 * Постер главы — только запасной вариант: без WebGL (html[data-scene='static'],
 * в т. ч. после scene:lost) или когда сцена сообщила 'error' для этой главы (GLB не
 * загрузится). При работающей сцене — никогда, ни до загрузки модели, ни в мягком режиме.
 */
export function chapterPosterShown(o: { scene: 'webgl' | 'static'; failed: boolean }): boolean {
  return o.scene !== 'webgl' || o.failed;
}

/**
 * Высотомер (QA-8 П2-1): засечки листов стоят равномерно (доля i / n, последний
 * отрезок — под подпись «Контакты»), маркер идёт кусочно-линейно: между началом
 * листа i и листа i + 1 — по отрезку между их засечками. `tops` — начала листов
 * в координатах прокрутки, `max` — предельная прокрутка. Дальше последнего
 * начала (или конца страницы) маркер стоит на засечке последнего листа.
 */
export const altimeterTickAt = (i: number, count: number): number =>
  count > 0 ? Math.min(1, Math.max(0, i / count)) : 0;

export function altimeterMarkAt(scrollY: number, tops: readonly number[], max: number): number {
  const n = tops.length;
  if (n === 0) return 0;
  const knots = tops.map((t) => Math.min(Math.max(0, t), max));
  // Последний лист обычно не доезжает до верха окна: конец страницы = его засечка.
  for (let i = 1; i < n; i++) knots[i] = Math.max(knots[i] as number, knots[i - 1] as number);
  if (scrollY <= (knots[0] as number)) return altimeterTickAt(0, n);
  for (let i = 0; i < n - 1; i++) {
    const a = knots[i] as number;
    const b = knots[i + 1] as number;
    if (scrollY < b) {
      const f = b > a ? (scrollY - a) / (b - a) : 1;
      return altimeterTickAt(i, n) + f * (altimeterTickAt(i + 1, n) - altimeterTickAt(i, n));
    }
  }
  return altimeterTickAt(n - 1, n);
}
