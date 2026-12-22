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
 * - Постер главы — только запасной вариант (ТЗ v3, scene-api v7): при работающем
 *   WebGL (html[data-scene='webgl']) постеры не показываются вообще (display: none,
 *   ленивые картинки не качаются) — ни до загрузки модели (сцена рисует облако
 *   точек габарита со сканом), ни в мягком режиме (сцена показывает модель
 *   статично в точке покоя). Постер виден без WebGL, после scene:lost (каркас
 *   ставит data-scene='static') и в главе, для которой сцена прислала
 *   scene:chapter-visual { state: 'error' } (GLB не загрузится) — класс is-fallback.
 * - Подписи узлов: со сценой стоят у экранных координат якорей (только transform),
 *   раскладка без наложений (src/ui/place.ts): справа/слева от кольца, строкой
 *   выше/ниже, не на плашке, шапке и рейке; видимых ≥ 2, не поместившиеся — в
 *   списке узлов под заголовком (.chapter__parts). Без сцены (нет WebGL, мягкий
 *   режим, модель не в кадре) подписей поверх постера нет — только этот список.
 * - Метки узлов: только когда модель главы в кадре (inFrame v6) и проявлена
 *   целиком (scene:chapter-visual 'ready', v7); не показываются, если сцена
 *   пометила якорь hidden (задняя сторона, закрыт деталью, ещё не раскрыт — v6) и
 *   в фазе поворота модели (TURN, полный оборот).
 * - Длина главы 250 svh (hybrid.css): прогресс 0…1 = 1,5 экрана прокрутки.
 *   После остановки прокрутки рядом с точкой покоя — мягкий snap на неё;
 *   PageDown/PageUp/Пробел в витрине ведут от точки покоя к точке покоя.
 * - Кнопки «Разобрать/Собрать» нет (ТЗ v3 §7): модель раскрывается и собирается
 *   только прокруткой (фазы сцены), без ручного состояния.
 * - Клавиши: после последней главы следующая остановка — индекс проектов, а не
 *   пустой конец главы (QA-4 П3).
 * - Вход по #project-…: браузер ставит верх главы под шапку (scroll-padding-top),
 *   отсюда — к точке покоя (QA-4 П2-2); то же при hashchange.
 * - Мягкий режим: сцене уходит текущая глава с прогрессом точки покоя (REST) —
 *   модель стоит раскрытой анфас, без прилёта, поворота и разбора по прокрутке
 *   (сцена в режиме reduced переставляет без движения).
 */
import {
  SCENE_EVENTS,
  type ChapterVisualDetail,
  type HotspotsFrame,
  type SceneHandle,
} from '../scene-api';
import { motion } from '../motion/env';
import { getLenis } from '../motion/smooth';
import { layoutLabels, type LabelPlace, type Rect } from './place';
import { REST, anchorOffset, inTurn, isStickyChapter, restOffset } from './chapter-rest';
import { chapterLabelsOn, chapterPosterShown, landedAtAnchor, nextStop } from './page-math';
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
  hotspots: Map<string, HTMLElement>;
  /** Список узлов под заголовком: id → li. */
  parts: Map<string, HTMLElement>;
  /** Прошлые решения раскладки подписей. */
  prev: Map<string, LabelPlace>;
  /** Счётчики «не поместилась» (+) / «на месте» (−) по id. */
  miss: Map<string, number>;
  /** Последний прогресс главы. */
  p: number;
}

export interface ShowcaseController {
  /** Сцена готова: связать главы с моделями. */
  attachScene(handle: SceneHandle, root: HTMLElement): void;
  /** Сцена потеряна: вернуть постеры (каркас уже поставил data-scene='static'). */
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
    return {
      id: el.dataset.chapter!,
      el,
      hotspots,
      parts: new Map(
        Array.from(el.querySelectorAll<HTMLElement>('[data-part]')).map((li) => [
          li.dataset.part!,
          li,
        ]),
      ),
      prev: new Map(),
      miss: new Map(),
      p: 0,
    };
  });
  const byId = new Map(chapters.map((c) => [c.id, c]));

  let handle: SceneHandle | null = null;
  let unsub: (() => void) | null = null;
  let active: Chapter | null = null;
  let sent: { id: string | null; p: number } = { id: null, p: -1 };
  /** Последнее scene:chapter-visual (null — сцена его не шлёт или ещё не прислала). */
  let visual: ChapterVisualDetail | null = null;
  /** Главы, чья модель не загрузится (state 'error') — им постер как запасной вариант. */
  const failed = new Set<string>();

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
      // Телефон: главы — горизонтальная лента, активна та, что в середине и по ширине.
      if (!next && r.top <= mid && r.bottom > mid && r.left <= midX && r.right > midX) {
        next = c;
        progress = p;
      }
    }
    if (next !== active) {
      active?.el.classList.remove('is-active');
      next?.el.classList.add('is-active');
      active = next;
    }
    send(next?.id ?? null, progress);
  };

  const send = (id: string | null, p: number) => {
    if (!handle?.showProject) return;
    // Мягкий режим: та же глава, но всегда точка покоя — модель стоит, не летает.
    const tid = id;
    const tp = motion.reduced ? REST : Math.round(p * 1000) / 1000;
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

  /* ---------- якоря модели и постер-фолбэк ---------- */
  /** v7: scene:chapter-visual — метки узлов после проявления, постер только при 'error'. */
  const onVisual = (d: ChapterVisualDetail) => {
    visual = d;
    // Метки могли ждать проявления: применить последний кадр якорей заново.
    if (lastFrame) onFrame(lastFrame);
    if (!d.id) return;
    if (d.state === 'error') failed.add(d.id);
    else failed.delete(d.id);
    const c = byId.get(d.id);
    if (c)
      setClass(
        c.el,
        'is-fallback',
        chapterPosterShown({ scene: 'webgl', failed: failed.has(d.id) }),
      );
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
    // Скрытые сценой якоря (hidden, v6) и фаза поворота — без меток (в мягком режиме
    // модель стоит в точке покоя — поворота нет).
    const shown = inTurn(motion.reduced ? REST : c.p)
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

  let lastFrame: HotspotsFrame | null = null;
  const onFrame = (f: HotspotsFrame) => {
    lastFrame = f;
    for (const ch of chapters) {
      // Подписи у якорей — только когда модель главы в кадре и проявлена целиком.
      const on = chapterLabelsOn({
        id: ch.id,
        frameProject: f.project,
        ready: f.ready,
        ...(typeof f.inFrame === 'boolean' ? { inFrame: f.inFrame } : {}),
        visual,
      });
      if (!on) {
        if (ch.el.classList.contains('has-anchors')) clearAnchors(ch);
        continue;
      }
      ch.el.classList.add('has-anchors');
      placeLabels(ch, f);
    }
  };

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
    sent = { id: null, p: -1 };
    measure();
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
      const vis = (e: Event) => onVisual((e as CustomEvent<ChapterVisualDetail>).detail);
      root.addEventListener(SCENE_EVENTS.chapterVisual, vis);
      unsub = () => {
        off();
        root.removeEventListener(SCENE_EVENTS.chapterVisual, vis);
      };
      sent = { id: null, p: -1 };
      measure();
    },
    detachScene() {
      unsub?.();
      unsub = null;
      handle = null;
      visual = null;
      lastFrame = null;
      failed.clear();
      document.documentElement.classList.remove('has-showcase-scene', SCROLL_CLASS);
      chapters.forEach((c) => {
        clearAnchors(c);
        c.el.classList.remove('is-fallback');
        c.hotspots.forEach(hideLabel);
      });
    },
  };
}

/** Записать свойство стиля, только если значение изменилось. */
function setStyle(el: HTMLElement, prop: string, value: string): void {
  if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
}

function setClass(el: HTMLElement, name: string, on: boolean): void {
  if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}
