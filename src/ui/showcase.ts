/**
 * Главы-витрины на главной (docs/ux/showcase.md §1.2, §1.6; scene-api v5).
 *
 * - Прокрутка: активная глава — та, что содержит середину окна; прогресс 0…1 —
 *   доля пройденного закреплённого кадра. Каркас передаёт сцене
 *   showProject(id, progress) не чаще кадра и только при изменении; CSS получает
 *   только класс is-active. Пользовательские свойства (--p, --explode) на элемент
 *   главы каждый кадр больше не пишутся: CSS их не читал, а наследуемое свойство
 *   заставляло пересчитывать стили всего поддерева главы (заявка сцены 01:00).
 * - Прокрутка в главах: класс is-scrolling на АКТИВНОЙ главе и на шапке (не на
 *   корне: переключение класса html пересчитывало стили всего документа), пока идёт
 *   прокрутка (+150 мс) и сцена работает, — стекло без backdrop-filter, плотной
 *   заливкой той же плашки: размытие над холстами пересчитывалось каждый кадр холста.
 * - Геометрия глав (верх и высота в координатах документа) кэшируется: в кадре
 *   прокрутки — только scrollY, без getBoundingClientRect (сброс — resize, высота
 *   страницы, page:relayout, прокрутка ленты глав на телефоне).
 * - Модель или постер: глава получает is-live, когда сцена прислала кадр якорей
 *   с ready=true для неё (scene:hotspots); иначе видны постеры «собрано / в
 *   разборе» — без WebGL, до загрузки модели, в мягком режиме, при потере контекста.
 * - Подписи узлов: со сценой стоят у экранных координат якорей (только transform),
 *   раскладка без наложений (src/ui/place.ts): справа/слева от кольца, строкой
 *   выше/ниже, не на плашке, шапке и рейке; видимых ≥ 2, не поместившиеся — в
 *   списке узлов под заголовком (.chapter__parts). Без сцены (нет WebGL, мягкий
 *   режим, модель не в кадре) подписей поверх постера нет — только этот список.
 * - Постер гаснет, когда модель действительно в кадре — по inFrame сцены v6
 *   (scene:model-ready и кадр scene:hotspots: прилёт ≥ 90 %, уход < 50 %);
 *   у сцены v5 — по центру её прямоугольника внутри кадра главы (QA-3 П2-2).
 *   При уходе модели постер не возвращается — до следующего входа в главу сверху.
 * - Метки узлов: не показываются, если сцена пометила якорь hidden (задняя
 *   сторона, закрыт деталью, ещё не раскрыт — v6) и в фазе поворота модели
 *   (TURN, полный оборот).
 * - Длина главы 250 svh (hybrid.css): прогресс 0…1 = 1,5 экрана прокрутки.
 *   После остановки прокрутки рядом с точкой покоя — мягкий snap на неё;
 *   PageDown/PageUp/Пробел в витрине ведут от точки покоя к точке покоя.
 * - «Разобрать/Собрать»: кнопка показывает ФАКТИЧЕСКОЕ состояние модели (QA-4 П3):
 *   ручной выбор, иначе раскрытие из кадра сцены, иначе окно раскрытия постеров по
 *   прокрутке. Нажатие переключает от фактического состояния (раскрыта прокруткой —
 *   «Собрать» собирает). Ручной выбор живёт, пока глава активна; при уходе — снова
 *   по прокрутке (сцене setExploded(id, null)).
 * - Клавиши: после последней главы следующая остановка — индекс проектов, а не
 *   пустой конец главы (QA-4 П3).
 * - Вход по #project-…: браузер ставит верх главы под шапку (scroll-padding-top),
 *   отсюда — к точке покоя (QA-4 П2-2); то же при hashchange.
 * - Мягкий режим: сцена не показывает модели (showProject(null)); если у сцены
 *   есть renderPoster, постер заменяется её кадром (тот же ракурс, студийный свет).
 */
import {
  SCENE_EVENTS,
  type HotspotsFrame,
  type ModelReadyDetail,
  type SceneHandle,
} from '../scene-api';
import { motion } from '../motion/env';
import { getLenis } from '../motion/smooth';
import { layoutLabels, type LabelPlace, type Rect } from './place';
import { REST, anchorOffset, inTurn, isStickyChapter, restOffset } from './chapter-rest';
import { isExplodedNow, landedAtAnchor, nextStop } from './page-math';
/** Окно притяжения к точке покоя после остановки прокрутки (|p − REST| меньше — snap). */
const SNAP_WINDOW = 0.17;
const SNAP_IDLE_MS = 220;
/** Подпись «лишняя» столько кадров подряд — уходит в список под заголовком (и обратно). */
const LIST_AFTER = 10;
/** Класс активной главы и шапки на время прокрутки в главах и задержка его снятия. */
const SCROLL_CLASS = 'is-scrolling';
const SCROLL_GLASS_MS = 150;

interface Chapter {
  id: string;
  el: HTMLElement;
  visual: HTMLElement | null;
  hotspots: Map<string, HTMLElement>;
  button: HTMLButtonElement | null;
  posters: Map<'assembled' | 'exploded', HTMLImageElement>;
  rendered: boolean;
  /** Список узлов под заголовком: id → li. */
  parts: Map<string, HTMLElement>;
  /** Прошлые решения раскладки подписей. */
  prev: Map<string, LabelPlace>;
  /** Счётчики «не поместилась» (+) / «на месте» (−) по id. */
  miss: Map<string, number>;
  /** Последний прогресс главы. */
  p: number;
  /** Ручной выбор «Разобрать/Собрать» (нет — по прокрутке). */
  manual?: boolean;
  /** Раскрытие из последнего кадра сцены для этой главы (null — кадров нет). */
  sceneExplode: number | null;
}

export interface ShowcaseController {
  /** Сцена готова: связать главы с моделями. */
  attachScene(handle: SceneHandle, root: HTMLElement): void;
  /** Сцена потеряна: вернуть постеры. */
  detachScene(): void;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function initShowcase(): ShowcaseController | null {
  const els = Array.from(document.querySelectorAll<HTMLElement>('[data-chapter]'));
  if (!els.length) return null;
  const chapters: Chapter[] = els.map((el) => {
    const hotspots = new Map<string, HTMLElement>();
    el.querySelectorAll<HTMLElement>('[data-hotspot]').forEach((h) =>
      hotspots.set(h.dataset.hotspot!, h),
    );
    const posters = new Map<'assembled' | 'exploded', HTMLImageElement>();
    const a = el.querySelector<HTMLImageElement>('.chapter__poster--assembled');
    const x = el.querySelector<HTMLImageElement>('.chapter__poster--exploded');
    if (a) posters.set('assembled', a);
    if (x) posters.set('exploded', x);
    return {
      id: el.dataset.chapter!,
      el,
      visual: el.querySelector<HTMLElement>('[data-chapter-visual]'),
      hotspots,
      button: el.querySelector<HTMLButtonElement>('[data-explode]'),
      posters,
      rendered: false,
      parts: new Map(
        Array.from(el.querySelectorAll<HTMLElement>('[data-part]')).map((li) => [
          li.dataset.part!,
          li,
        ]),
      ),
      prev: new Map(),
      miss: new Map(),
      p: 0,
      sceneExplode: null,
    };
  });
  const byId = new Map(chapters.map((c) => [c.id, c]));

  let handle: SceneHandle | null = null;
  let unsub: (() => void) | null = null;
  let active: Chapter | null = null;
  let sent: { id: string | null; p: number } = { id: null, p: -1 };
  let live: string | null = null;

  /* ---------- «Разобрать / Собрать» ---------- */
  /** Постеры без сцены раскрываются прокруткой (CSS animation-timeline, полный режим). */
  const cssTimeline = typeof CSS !== 'undefined' && CSS.supports('animation-timeline: view()');
  const scrollDriven = () => !motion.reduced && cssTimeline;
  const exploded = (c: Chapter) =>
    isExplodedNow({
      manual: c.manual,
      sceneExplode: live === c.id ? c.sceneExplode : null,
      p: c.p,
      scrollDriven: scrollDriven(),
    });
  /** Кнопка отражает фактическое состояние (aria-pressed → подпись «Собрать»). */
  const syncButton = (c: Chapter) => {
    const v = String(exploded(c));
    if (c.button && c.button.getAttribute('aria-pressed') !== v)
      c.button.setAttribute('aria-pressed', v);
  };
  /** Ручной выбор: классы постеров и сцена; undefined — снова по прокрутке. */
  const setManual = (c: Chapter, on: boolean | undefined) => {
    c.manual = on;
    c.el.classList.toggle('is-exploded', on === true);
    c.el.classList.toggle('is-assembled', on === false);
    if (c.visual) c.visual.dataset.state = on ? 'exploded' : 'assembled';
    handle?.setExploded?.(c.id, on ?? null);
    syncButton(c);
  };
  for (const c of chapters) {
    c.button?.addEventListener('click', () => setManual(c, !exploded(c)));
  }

  /* ---------- прокрутка ---------- */
  /** Геометрия глав в координатах документа (null — перечитать при следующем кадре). */
  let geo: Array<{ top: number; height: number; left: number; right: number }> | null = null;
  const readGeo = () => {
    const sy = window.scrollY;
    geo = chapters.map((c) => {
      const r = c.el.getBoundingClientRect();
      return { top: r.top + sy, height: r.height, left: r.left, right: r.right };
    });
    return geo;
  };
  const dropGeo = () => (geo = null);
  const measure = () => {
    const vh = window.innerHeight;
    const mid = vh / 2;
    const midX = window.innerWidth / 2;
    const sy = window.scrollY;
    const g = geo ?? readGeo();
    let next: Chapter | null = null;
    let progress = 0;
    for (let i = 0; i < chapters.length; i++) {
      const c = chapters[i]!;
      const gi = g[i]!;
      const r = {
        top: gi.top - sy,
        height: gi.height,
        bottom: gi.top - sy + gi.height,
        left: gi.left,
        right: gi.right,
      };
      // Прогресс главы: 0 — верх главы у верха окна, 1 — низ главы у низа окна.
      const span = Math.max(1, r.height - vh);
      const p = clamp01(-r.top / span);
      c.p = p;
      syncButton(c);
      // Телефон: главы — горизонтальная лента, активна та, что в середине и по ширине.
      if (!next && r.top <= mid && r.bottom > mid && r.left <= midX && r.right > midX) {
        next = c;
        progress = p;
      }
    }
    if (next !== active) {
      // Ручной «Разобрать/Собрать» — только пока глава на экране.
      if (active && active.manual !== undefined) setManual(active, undefined);
      active?.el.classList.remove('is-active');
      next?.el.classList.add('is-active');
      active = next;
      if (next && !next.rendered) void renderPosters(next);
    }
    send(next?.id ?? null, progress);
  };

  const send = (id: string | null, p: number) => {
    if (!handle?.showProject) return;
    const useScene = !motion.reduced;
    const tid = useScene ? id : null;
    const tp = useScene ? Math.round(p * 1000) / 1000 : 0;
    if (tid === sent.id && tp === sent.p) return;
    sent = { id: tid, p: tp };
    handle.showProject(tid, tp);
  };

  /* ---------- точка покоя: snap и клавиши ---------- */
  const sticky = (c: Chapter) => isStickyChapter(c.el);
  const restY = (c: Chapter) =>
    Math.round(window.scrollY + c.el.getBoundingClientRect().top) + restOffset(c.el);
  let snapping = false;
  let pointerDown = false;
  const glideTo = (y: number) => {
    const lenis = getLenis();
    snapping = true;
    // Сброс по таймеру: колесо посреди прокрутки Lenis отменяет её без onComplete.
    setTimeout(() => (snapping = false), 800);
    if (lenis) lenis.scrollTo(y, { duration: 0.7 });
    else window.scrollTo({ top: y, behavior: motion.reduced ? 'auto' : 'smooth' });
  };
  let idle = 0;
  const snapToRest = () => {
    if (snapping || pointerDown || motion.reduced || !active || !sticky(active)) return;
    const d = active.p - REST;
    if (Math.abs(d) > 0.01 && Math.abs(d) < SNAP_WINDOW) glideTo(restY(active));
  };
  addEventListener('pointerdown', () => (pointerDown = true), { passive: true });
  addEventListener('pointerup', () => (pointerDown = false), { passive: true });
  addEventListener('pointercancel', () => (pointerDown = false), { passive: true });

  // PageDown / PageUp / Пробел: в витрине — к соседней точке покоя (не через главу).
  const KEYS: Record<string, 1 | -1> = { PageDown: 1, PageUp: -1, ' ': 1 };
  document.addEventListener('keydown', (e) => {
    let dir = KEYS[e.key];
    if (!dir || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === ' ' && e.shiftKey) dir = -1;
    else if (e.shiftKey) return;
    const t = e.target as HTMLElement | null;
    if (
      t?.closest('input, textarea, select, button, summary, [contenteditable], [data-menu], dialog')
    )
      return;
    const stops = chapters.filter(sticky).map(restY);
    if (!stops.length) return;
    // После последней главы — индекс проектов, а не пустой конец главы (QA-4 П3).
    const after = document.getElementById('projects-index');
    if (after) stops.push(Math.round(window.scrollY + after.getBoundingClientRect().top));
    const next = nextStop(stops, window.scrollY, dir, window.innerHeight);
    if (next === undefined) return;
    e.preventDefault();
    glideTo(next);
  });

  // Стекло без размытия на время прокрутки в главах (над холстами сцены): класс —
  // на активной главе и шапке (узкие поддеревья), не на корне документа.
  const headerEl = document.querySelector<HTMLElement>('.site-header');
  let scrollGlass = 0;
  let marked: HTMLElement[] = [];
  const unmark = () => {
    for (const el of marked) el.classList.remove(SCROLL_CLASS);
    marked = [];
  };
  const markScrolling = () => {
    if (!handle || !active || motion.reduced) return;
    if (marked[0] !== active.el) {
      unmark();
      marked = headerEl ? [active.el, headerEl] : [active.el];
      for (const el of marked) el.classList.add(SCROLL_CLASS);
    }
    clearTimeout(scrollGlass);
    scrollGlass = window.setTimeout(() => {
      scrollGlass = 0;
      unmark();
    }, SCROLL_GLASS_MS);
  };

  let queued = false;
  const onScroll = () => {
    clearTimeout(idle);
    idle = window.setTimeout(snapToRest, SNAP_IDLE_MS);
    markScrolling();
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      measure();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener(
    'resize',
    () => {
      labelSize.clear(); // размер шрифта подписей зависит от окна
      dropGeo();
      dropObstacles();
      onScroll();
    },
    { passive: true },
  );
  // Лента глав на телефоне: левый/правый край глав меняются её прокруткой.
  document.querySelector('[data-chapters]')?.addEventListener(
    'scroll',
    () => {
      dropGeo();
      onScroll();
    },
    { passive: true },
  );
  // Высота страницы (постеры, шрифты, индекс) и перекладка после resize.
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(dropGeo).observe(document.body);
  addEventListener('page:relayout', dropGeo);
  addEventListener('load', dropGeo, { once: true });
  measure();

  /* ---------- якоря модели ---------- */
  const setLive = (id: string | null) => {
    if (id === live) return;
    if (live) byId.get(live)?.el.classList.remove('is-live');
    live = id;
    if (id) byId.get(id)?.el.classList.add('is-live');
  };

  /**
   * Модель в кадре: v6 — флаг сцены inFrame (долетела и не улетает); v5 — центр
   * её экранного прямоугольника внутри кадра главы.
   */
  const inFrame = (c: Chapter, f: HotspotsFrame): boolean => {
    if (typeof f.inFrame === 'boolean') return f.inFrame;
    const r = f.rect;
    const box = (c.visual ?? c.el).getBoundingClientRect();
    if (!r || box.width <= 0) return false;
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    return cx >= box.left && cx <= box.right && cy >= box.top && cy <= box.bottom;
  };

  /** Постер: гаснет, когда модель прилетела; держится погашенным, пока она в главе. */
  const updateLive = (c: Chapter | null, f: HotspotsFrame) => {
    if (!c || !f.ready || motion.reduced) return setLive(null);
    if (live === c.id) {
      // Модель ушла назад вверх (прокрутка к началу главы) — постер возвращается;
      // уход вперёд (p > 0,5) постер не возвращает: глава уезжает.
      const gone = typeof f.inFrame === 'boolean' ? !f.inFrame : !f.rect;
      if (gone && c.p < 0.5) setLive(null);
      return;
    }
    setLive(inFrame(c, f) ? c.id : null);
  };

  /** v6: scene:model-ready — то же решение о постере, без ожидания кадра якорей. */
  const onModelReady = (d: ModelReadyDetail) => {
    const c = d.id ? (byId.get(d.id) ?? null) : null;
    updateLive(c, { project: d.id, ready: d.ready, explode: 0, points: [], inFrame: d.inFrame });
  };

  const labelSize = new Map<HTMLElement, { w: number; h: number; t: string }>();
  const sizeOf = (el: HTMLElement) => {
    const label = el.querySelector<HTMLElement>('.hotspot__label') ?? el;
    const t = label.textContent ?? '';
    let s = labelSize.get(el);
    if (!s || s.t !== t) {
      s = { w: label.offsetWidth, h: label.offsetHeight, t };
      labelSize.set(el, s);
    }
    return s;
  };
  const header = document.querySelector<HTMLElement>('.site-header');
  const rail = document.querySelector<HTMLElement>('[data-rail]');
  const toRect = (r: DOMRect): Rect => ({ x: r.left, y: r.top, w: r.width, h: r.height });

  const hideLabel = (el: HTMLElement) => {
    setStyle(el, 'opacity', '0');
    if (el.classList.contains('is-on')) el.classList.remove('is-on');
  };

  const setListed = (c: Chapter, id: string, on: boolean) =>
    c.parts.get(id)?.classList.toggle('is-listed', on);

  /**
   * Препятствия подписей (шапка, плашка главы, рейка) в координатах окна: читаются
   * из DOM, только когда сменились прокрутка, глава или окно — кадры якорей в покое
   * (поворот модели) не заставляют пересчитывать раскладку.
   */
  let obst: { key: string; top: number; list: Rect[] } | null = null;
  const dropObstacles = () => (obst = null);
  const obstaclesOf = (c: Chapter) => {
    const key = `${c.id}|${window.scrollY}|${window.innerWidth}|${window.innerHeight}|${headerEl?.className ?? ''}`;
    if (obst && obst.key === key) return obst;
    const top = (header?.getBoundingClientRect().bottom ?? 0) + 8;
    const list: Rect[] = [];
    const text = c.el.querySelector<HTMLElement>('.chapter__text');
    if (text) list.push(toRect(text.getBoundingClientRect()));
    const rr = rail?.getBoundingClientRect();
    if (rr && rr.width > 0) list.push(toRect(rr));
    obst = { key, top, list };
    return obst;
  };

  const placeLabels = (c: Chapter, f: HotspotsFrame) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const { top, list: obstacles } = obstaclesOf(c);
    const bounds = { x: 8, y: top, w: vw - 16, h: vh - top - 8 };
    // Скрытые сценой якоря (hidden, v6) и фаза поворота — без меток.
    const shown = inTurn(c.p)
      ? []
      : f.points.filter((pt) => !pt.hidden && pt.opacity > 0.05 && c.hotspots.has(pt.id));
    const labels = shown.map((pt) => ({
      id: pt.id,
      x: pt.x,
      y: pt.y,
      ...sizeOf(c.hotspots.get(pt.id)!),
    }));
    const { placed } = layoutLabels(labels, { obstacles, bounds, prev: c.prev, min: 2 });
    c.prev = new Map(placed);
    const seen = new Set<string>();
    for (const pt of shown) {
      const el = c.hotspots.get(pt.id)!;
      seen.add(pt.id);
      const at = placed.get(pt.id);
      // Счётчик: подряд не помещается → в список; подряд на месте → из списка.
      const m = c.miss.get(pt.id) ?? 0;
      const next = at ? Math.min(0, m) - 1 : Math.max(0, m) + 1;
      c.miss.set(pt.id, next);
      if (next >= LIST_AFTER) setListed(c, pt.id, true);
      else if (next <= -LIST_AFTER) setListed(c, pt.id, false);
      if (!at) {
        hideLabel(el);
        continue;
      }
      // Только изменившиеся значения: запись того же стиля тоже инвалидирует стиль.
      setStyle(el, 'transform', `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`);
      setStyle(el, '--dy', `${at.dy.toFixed(0)}px`);
      if (el.classList.contains('is-left') !== !at.right) el.classList.toggle('is-left', !at.right);
      setStyle(el, 'opacity', pt.opacity.toFixed(2));
      if (el.classList.contains('is-on') !== pt.opacity > 0.05)
        el.classList.toggle('is-on', pt.opacity > 0.05);
    }
    c.hotspots.forEach((el, id) => {
      if (!seen.has(id)) hideLabel(el);
    });
  };

  const clearAnchors = (c: Chapter) => {
    c.el.classList.remove('has-anchors');
    c.prev.clear();
    c.miss.clear();
    c.parts.forEach((li) => li.classList.remove('is-listed'));
  };

  const onFrame = (f: HotspotsFrame) => {
    const c = f.project ? (byId.get(f.project) ?? null) : null;
    updateLive(c, f);
    for (const ch of chapters) {
      const e = ch === c && f.ready ? f.explode : null;
      if (ch.sceneExplode === e) continue;
      ch.sceneExplode = e;
      syncButton(ch);
    }
    for (const ch of chapters) {
      // Подписи у якорей — только когда модель на экране вместо постера.
      if (ch !== c || !f.ready || live !== ch.id) {
        if (ch.el.classList.contains('has-anchors')) clearAnchors(ch);
        continue;
      }
      ch.el.classList.add('has-anchors');
      placeLabels(ch, f);
    }
  };

  /** Мягкий режим со сценой: постер = кадр сцены (если она умеет). */
  async function renderPosters(c: Chapter): Promise<void> {
    if (!handle?.renderPoster || !motion.reduced) return;
    c.rendered = true;
    for (const [state, img] of c.posters) {
      try {
        const url = await handle.renderPoster(c.id, state);
        if (url) {
          img.srcset = '';
          img.src = url;
        }
      } catch {
        /* остаётся превью */
      }
    }
  }

  // Вход по адресу с #project-…: браузер ставит верх главы под шапку (scroll-padding-top
  // корня + scroll-margin-top, 88 px; модели там ещё нет) — переносим к точке покоя,
  // когда раскладка готова (QA-4 П2-2). Ушли сами (восстановление прокрутки) — не трогаем.
  const chapterOfHash = () =>
    location.hash.startsWith('#project-')
      ? byId.get(decodeURIComponent(location.hash.slice('#project-'.length)))
      : undefined;
  const toRestFromHash = () =>
    requestAnimationFrame(() => {
      const c = chapterOfHash();
      if (!c || !sticky(c)) return;
      if (!landedAtAnchor(c.el.getBoundingClientRect().top, anchorOffset(c.el))) return;
      const y = restY(c);
      const lenis = getLenis();
      if (lenis) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo(0, y);
    });
  if (chapterOfHash()) {
    if (document.readyState === 'complete') toRestFromHash();
    else addEventListener('load', toRestFromHash, { once: true });
  }
  addEventListener('hashchange', toRestFromHash);

  motion.onChange(() => {
    if (motion.reduced) setLive(null);
    chapters.forEach(syncButton);
    sent = { id: null, p: -1 };
    measure();
    if (active) void renderPosters(active);
  });

  return {
    attachScene(h, root) {
      handle = h;
      document.documentElement.classList.add('has-showcase-scene');
      let off: () => void;
      if (h.onHotspots) off = h.onHotspots(onFrame);
      else {
        const listener = (e: Event) => onFrame((e as CustomEvent<HotspotsFrame>).detail);
        root.addEventListener(SCENE_EVENTS.hotspots, listener);
        off = () => root.removeEventListener(SCENE_EVENTS.hotspots, listener);
      }
      const ready = (e: Event) => onModelReady((e as CustomEvent<ModelReadyDetail>).detail);
      root.addEventListener(SCENE_EVENTS.modelReady, ready);
      unsub = () => {
        off();
        root.removeEventListener(SCENE_EVENTS.modelReady, ready);
      };
      sent = { id: null, p: -1 };
      measure();
    },
    detachScene() {
      unsub?.();
      unsub = null;
      handle = null;
      setLive(null);
      document.documentElement.classList.remove('has-showcase-scene', SCROLL_CLASS);
      chapters.forEach((c) => {
        c.el.classList.remove('has-anchors');
        c.sceneExplode = null;
        syncButton(c);
      });
    },
  };
}

/** Записать свойство стиля, только если значение изменилось. */
function setStyle(el: HTMLElement, prop: string, value: string): void {
  if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
}
