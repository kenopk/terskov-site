/**
 * Чистая математика прокрутки главной (без DOM и без импортов — проверяется
 * tests/unit/page-math.test.ts в node). Здесь:
 *
 * - точка покоя главы-витрины и остановки клавиш PageDown/PageUp (QA-3 П2-1, QA-4 П3);
 * - «браузер довёл до якоря #project-…» с учётом scroll-padding/scroll-margin (QA-4 П2-2);
 * - якорь прокрутки при изменении размера окна: что было на экране — то и остаётся
 *   (QA-4 П2-3);
 * - витрина при WebGL (ТЗ v3): когда показывать метки узлов и постер-фолбэк главы;
 * - фазы неба: цель рейки → day/night/dawn и секция-образец каждой фазы для
 *   CSS-фолбэка неба без WebGL (QA-4 П3).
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

/* ---------- фазы неба ---------- */

export type SkyPhase = 'day' | 'night' | 'dawn';
export const SKY_PHASES: readonly SkyPhase[] = ['day', 'night', 'dawn'];

/** Фаза по цели рейки (токены scene.skyPhase); главы project-… — как «projects». */
export function phaseOf(target: string, map: Readonly<Record<string, string>>): SkyPhase {
  const raw = map[target] ?? (target.startsWith('project') ? (map.projects ?? 'night') : 'day');
  return (SKY_PHASES as readonly string[]).includes(raw) ? (raw as SkyPhase) : 'day';
}

/**
 * Секция-образец каждой фазы (первая по порядку токенов): из неё считается CSS-кадр
 * неба этой фазы — тот же, что у сцены в этих секциях (day → hero, night → projects,
 * dawn → contacts). Фаза без секции — hero.
 */
export function phaseSections(map: Readonly<Record<string, string>>): Record<SkyPhase, string> {
  const out: Record<SkyPhase, string> = { day: 'hero', night: 'hero', dawn: 'hero' };
  const seen = new Set<SkyPhase>();
  for (const [section, phase] of Object.entries(map)) {
    const ph = phaseOf(section, { [section]: phase });
    if (seen.has(ph) || ph !== phase) continue;
    seen.add(ph);
    out[ph] = section;
  }
  return out;
}

/* ---------- шапка над крупными заголовками (review-2 №3) ---------- */

export interface Span {
  top: number;
  bottom: number;
}

/**
 * Крупный заголовок под шапкой в покое → на сколько сдвинуть прокрутку (px; «+» —
 * вниз по странице, заголовок уходит вверх за край окна; «−» — вверх, заголовок
 * опускается под шапку с зазором `gap`). Выбирается меньший сдвиг не длиннее `max`.
 * 0 — ни один заголовок не пересекает полосу шапки; null — пересекает, но сдвиг
 * длиннее `max` (тогда шапка прячется, а прокрутка не трогается).
 */
export function headingNudge(
  headings: readonly Span[],
  band: Span,
  max: number,
  gap = 16,
): number | null {
  for (const h of headings) {
    if (h.bottom - h.top <= 0) continue;
    if (!(h.top < band.bottom + gap && h.bottom > band.top)) continue;
    const down = h.top - (band.bottom + gap); // ≤ 0: заголовок вниз, под шапку
    const up = h.bottom; // > 0: заголовок целиком выше окна
    const best = Math.abs(down) <= up ? down : up;
    return Math.abs(best) <= max ? Math.round(best) : null;
  }
  return 0;
}

/**
 * Шапка прячется при прокрутке вниз и возвращается при прокрутке вверх. `from` —
 * где сменилось направление, `y` — сейчас. Порог `step` гасит дрожь колеса и
 * тачпада; выше `top` шапка видна всегда.
 */
export function headerHidden(
  was: boolean,
  from: number,
  y: number,
  opts: { top: number; step: number },
): boolean {
  if (y <= opts.top) return false;
  if (y - from >= opts.step) return true;
  if (from - y >= opts.step) return false;
  return was;
}
