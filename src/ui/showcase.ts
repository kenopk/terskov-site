/**
 * Главы-витрины на главной (docs/ux/showcase.md §1.2, §1.6; scene-api v5).
 *
 * - Прокрутка: активная глава — та, что содержит середину окна; прогресс 0…1 —
 *   доля пройденного закреплённого кадра. Каркас передаёт сцене
 *   showProject(id, progress) не чаще кадра и только при изменении; CSS получает
 *   --p (запасной путь, где нет animation-timeline) и класс is-active.
 * - Модель или постер: глава получает is-live, когда сцена прислала кадр якорей
 *   с ready=true для неё (scene:hotspots); иначе видны постеры «собрано / в
 *   разборе» — без WebGL, до загрузки модели, в мягком режиме, при потере контекста.
 * - Подписи узлов: со сценой стоят у экранных координат якорей (только transform),
 *   без сцены — по углам кадра (CSS).
 * - «Разобрать»: aria-pressed; постеры переключаются, сцене — setExploded.
 * - Мягкий режим: сцена не показывает модели (showProject(null)); если у сцены
 *   есть renderPoster, постер заменяется её кадром (тот же ракурс, студийный свет).
 */
import { SCENE_EVENTS, type HotspotsFrame, type SceneHandle } from '../scene-api';
import { motion } from '../motion/env';

interface Chapter {
  id: string;
  el: HTMLElement;
  visual: HTMLElement | null;
  hotspots: Map<string, HTMLElement>;
  button: HTMLButtonElement | null;
  posters: Map<'assembled' | 'exploded', HTMLImageElement>;
  rendered: boolean;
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
    };
  });
  const byId = new Map(chapters.map((c) => [c.id, c]));

  let handle: SceneHandle | null = null;
  let unsub: (() => void) | null = null;
  let active: Chapter | null = null;
  let sent: { id: string | null; p: number } = { id: null, p: -1 };
  let live: string | null = null;

  /* ---------- «Разобрать» ---------- */
  for (const c of chapters) {
    c.button?.addEventListener('click', () => {
      const on = c.button!.getAttribute('aria-pressed') !== 'true';
      c.button!.setAttribute('aria-pressed', String(on));
      c.el.classList.toggle('is-exploded', on);
      if (c.visual) c.visual.dataset.state = on ? 'exploded' : 'assembled';
      handle?.setExploded?.(c.id, on);
    });
  }

  /* ---------- прокрутка ---------- */
  const measure = () => {
    const vh = window.innerHeight;
    const mid = vh / 2;
    const midX = window.innerWidth / 2;
    let next: Chapter | null = null;
    let progress = 0;
    for (const c of chapters) {
      const r = c.el.getBoundingClientRect();
      // Прогресс главы: 0 — верх главы у верха окна, 1 — низ главы у низа окна.
      const span = Math.max(1, r.height - vh);
      const p = clamp01(-r.top / span);
      c.el.style.setProperty('--p', p.toFixed(3));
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

  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      measure();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  document
    .querySelector('[data-chapters]')
    ?.addEventListener('scroll', onScroll, { passive: true });
  measure();

  /* ---------- якоря модели ---------- */
  const setLive = (id: string | null) => {
    if (id === live) return;
    if (live) byId.get(live)?.el.classList.remove('is-live');
    live = id;
    if (id) byId.get(id)?.el.classList.add('is-live');
  };

  const onFrame = (f: HotspotsFrame) => {
    const c = f.project ? byId.get(f.project) : null;
    setLive(c && f.ready && !motion.reduced ? c.id : null);
    for (const ch of chapters) {
      if (ch !== c || !f.ready) {
        ch.el.classList.remove('has-anchors');
        continue;
      }
      ch.el.classList.add('has-anchors');
      ch.el.style.setProperty('--explode', f.explode.toFixed(3));
      const seen = new Set<string>();
      for (const pt of f.points) {
        const el = ch.hotspots.get(pt.id);
        if (!el) continue;
        seen.add(pt.id);
        el.style.transform = `translate3d(${pt.x.toFixed(1)}px, ${pt.y.toFixed(1)}px, 0)`;
        el.style.opacity = pt.opacity.toFixed(3);
        el.classList.toggle('is-on', pt.opacity > 0.05);
      }
      ch.hotspots.forEach((el, id) => {
        if (seen.has(id)) return;
        el.style.opacity = '0';
        el.classList.remove('is-on');
      });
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

  motion.onChange(() => {
    if (motion.reduced) setLive(null);
    sent = { id: null, p: -1 };
    measure();
    if (active) void renderPosters(active);
  });

  return {
    attachScene(h, root) {
      handle = h;
      document.documentElement.classList.add('has-showcase-scene');
      if (h.onHotspots) unsub = h.onHotspots(onFrame);
      else {
        const listener = (e: Event) => onFrame((e as CustomEvent<HotspotsFrame>).detail);
        root.addEventListener(SCENE_EVENTS.hotspots, listener);
        unsub = () => root.removeEventListener(SCENE_EVENTS.hotspots, listener);
      }
      sent = { id: null, p: -1 };
      measure();
    },
    detachScene() {
      unsub?.();
      unsub = null;
      handle = null;
      setLive(null);
      document.documentElement.classList.remove('has-showcase-scene');
      chapters.forEach((c) => c.el.classList.remove('has-anchors'));
    },
  };
}
