/**
 * Характеристики дрона (концепт «Правки после КТ2», К3; контракт сцены v3).
 *
 * Текст — <dl> из drone.config.json, отрисован пререндером: без JS и без
 * WebGL это плашка со списком в потоке страницы. Когда сцена присылает кадр
 * подписей (handle.onCallouts / событие scene:callouts), список становится
 * полупрозрачными чипами рядом с экранным прямоугольником дрона — БЕЗ линий и
 * точек (замечание владельца КТ2 №3):
 * - десктоп и планшет: 4 чипа столбиком слева от дрона, правый край = левый
 *   край дрона − 24px, по центру дрона по вертикали;
 * - телефон: 2 чипа рядом, по центру под дроном;
 * - чипы не заходят в строки имени и плашку героя (+16px, проверка пересечения
 *   прямоугольников, src/ui/place.ts) и под шапку; не помещаются у дрона слева —
 *   справа, под или над ним; совсем тесно — лишние чипы снимаются с конца;
 * - «модель временная» — строкой под чипами.
 * Появление: прозрачность 0→1 и сдвиг 6px за 240 мс, по очереди через 60 мс
 * (motion-tokens → callouts.chips); при отлёте — в обратном порядке. Общая
 * прозрачность — frame.opacity от сцены (близость). Подложка чипа —
 * полупрозрачная (callouts.style.opacity из конфига → --chip-alpha), без blur.
 * Позиции — только transform.
 * v7 (ТЗ v3, замечание владельца «плашки прыгают слева направо»):
 * - чипы появляются только после прилёта: влёт закончен (frame.introDone) и дрон
 *   висит (hover ≥ 0,95; снимаются ниже 0,85 — place.ts → chipsArrived). Пока дрон
 *   влетает, прямоугольник меняется каждый кадр — раньше первая подходящая
 *   сторона менялась, и чипы перескакивали;
 * - сторона (слева/справа/под/над) выбирается один раз при первом показе и
 *   закрепляется для текущей раскладки (ширина × высота окна × язык); дальше чипы
 *   только следуют за дроном по своей стороне. Не помещаются на ней — гаснут, на
 *   другую сторону не переезжают. Новая раскладка (resize, смена языка) — сторона
 *   выбирается заново. Телефон: ряд под дроном, если помещается, иначе над.
 * Кадры подписей приходят каждый кадр висения дрона: препятствия (шапка, строки
 * имени) читаются из DOM, только когда сменились прокрутка, окно, класс шапки или
 * фаза входа имени; стили чипов пишутся, только если значение изменилось.
 */
import { T } from '../motion/env';
import type { CalloutPoint, CalloutsFrame, DroneRect } from '../scene-api';
import { chipsArrived, placeChipsSide, type ChipSide, type Rect } from './place';

const GAP_TO_DRONE = 24; // px: design-tokens size.chip-to-drone
const CHIP_GAP = 8; // px: design-tokens size.chip-gap
const CLEAR_NAME = 16; // px: чипы держатся дальше имени
const COUNT = { phone: 2, tablet: 3, desktop: 3 } as const; // spec гибрида §2: ≤ 3 у дрона

type Screen = keyof typeof COUNT;

export interface CalloutsController {
  update(frame: CalloutsFrame): void;
  /** Вернуть статичную плашку (нет сцены / потерян контекст). */
  detach(): void;
  /** Размеры подписей поменялись (смена языка). */
  remeasure(): void;
}

interface Size {
  w: number;
  h: number;
}

export function createCallouts(box: HTMLElement): CalloutsController {
  const chips = Array.from(box.querySelectorAll<HTMLElement>('[data-callout]'));
  const byId = new Map(chips.map((el) => [el.dataset.callout!, el]));
  const note = box.querySelector<HTMLElement>('[data-callouts-note]');
  const header = document.querySelector<HTMLElement>('.site-header');
  const name = document.querySelector<HTMLElement>('.hero__name');
  const avoid = Array.from(document.querySelectorAll<HTMLElement>('[data-scene-avoid]'));
  const sizes = new Map<HTMLElement, Size>();
  let anchored = false;
  let near = false;
  /** Дрон прилетел и висит (гистерезис по hover). */
  let arrived = false;
  /** Закреплённая сторона и раскладка, для которой она выбрана. */
  let locked: { key: string; side: ChipSide } | null = null;

  const c = T.callouts.chips;
  box.style.setProperty('--chip-dur', `${c.duration}s`);
  box.style.setProperty('--chip-step', `${c.stagger}s`);
  box.style.setProperty('--chip-rise', c.fromY);

  const size = (el: HTMLElement): Size => {
    let s = sizes.get(el);
    if (!s) {
      s = { w: el.offsetWidth, h: el.offsetHeight };
      sizes.set(el, s);
    }
    return s;
  };

  /** Кэш чтений DOM для кадра подписей (см. шапку файла). */
  let cache: { key: string; at: number; top: number; obstacles: Rect[] } | null = null;
  const html = document.documentElement;
  function layoutReads(): { top: number; obstacles: Rect[] } {
    const key = `${window.scrollY}|${window.innerWidth}|${window.innerHeight}|${header?.className ?? ''}|${html.classList.contains('intro-done')}`;
    const now = performance.now();
    // Раз в секунду — всё равно перечитать (шрифты, смена языка без remeasure).
    if (cache && cache.key === key && now - cache.at < 1000) return cache;
    const top = (header?.getBoundingClientRect().bottom ?? 0) + CHIP_GAP;
    cache = { key, at: now, top, obstacles: obstacles() };
    return cache;
  }

  /** Препятствия в координатах окна: строки текста имени и остальные data-scene-avoid. */
  function obstacles(): Rect[] {
    const out: Rect[] = [];
    const vh = window.innerHeight;
    const add = (r: DOMRect) => {
      if (r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < vh)
        out.push({ x: r.left, y: r.top, w: r.width, h: r.height });
    };
    for (const el of avoid) {
      if (name && el.contains(name) && document.documentElement.classList.contains('intro-done')) {
        // Строки имени по самому тексту (блок h1 шире строк); во время входа буквы
        // сдвинуты transform-ом — тогда берётся весь блок.
        const range = document.createRange();
        range.selectNodeContents(name);
        const lines = Array.from(range.getClientRects());
        if (lines.length) lines.forEach(add);
        else add(name.getBoundingClientRect());
        range.detach();
      } else add(el.getBoundingClientRect());
    }
    if (name && !avoid.some((el) => el.contains(name))) add(name.getBoundingClientRect());
    return out;
  }

  function attach(): void {
    anchored = true;
    cache = null;
    box.classList.add('is-anchored');
    sizes.clear();
  }

  function setNear(v: boolean): void {
    if (near === v) return;
    near = v;
    box.classList.toggle('is-near', v);
  }

  /** Какие чипы показать: по порядку кадра, с учётом showOn, не больше COUNT. */
  function pick(points: CalloutPoint[], screen: Screen): HTMLElement[] {
    const ids = points.length
      ? points.filter((p) => !p.showOn?.length || p.showOn.includes(screen)).map((p) => p.id)
      : chips.map((el) => el.dataset.callout!);
    return ids
      .map((id) => byId.get(id))
      .filter((el): el is HTMLElement => Boolean(el))
      .slice(0, COUNT[screen]);
  }

  function place(el: HTMLElement, x: number, y: number, i: number, n: number): void {
    setStyle(el, 'transform', `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`);
    setStyle(el, '--i', String(i));
    setStyle(el, '--ri', String(n - 1 - i));
  }

  return {
    update(frame) {
      arrived = chipsArrived(arrived, frame.introDone ?? true, frame.hover ?? 1);
      if (!arrived && anchored) {
        // Ещё влетает / ушёл в маршевый полёт: чипы гаснут на месте (без перелёта).
        setNear(false);
        return;
      }
      if (!arrived) return;
      if (!frame.active || frame.opacity <= 0.01) {
        if (anchored) {
          setNear(false);
          setStyle(box, 'opacity', String(Math.max(0, frame.opacity)));
        }
        return;
      }
      const rect = frame.rect ?? boundsOf(frame.points);
      if (!rect) return;
      if (!anchored) attach();
      setStyle(box, 'opacity', String(Math.min(1, frame.opacity)));

      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const screen: Screen = vw < 768 ? 'phone' : vw < 1024 ? 'tablet' : 'desktop';
      const candidates = pick(frame.points, screen);
      const items = note ? [...candidates, note] : candidates;

      // Границы: ниже шапки, в окне с полями. Препятствия: строки имени (по тексту,
      // не по блоку h1) и плашка героя — чипы в них не заходят никогда (QA-3 П1-2).
      const reads = layoutReads();
      const top = reads.top;
      const margin = Math.min(24, vw * 0.04);
      const key = `${vw}x${vh}|${frame.lang}`;
      if (locked && locked.key !== key) locked = null;
      const { layout, side } = placeChipsSide({
        drone: { x: rect.x, y: rect.y, w: rect.width, h: rect.height },
        sizes: items.map(size),
        hasNote: Boolean(note),
        obstacles: reads.obstacles,
        bounds: { x: margin, y: top, w: vw - 2 * margin, h: vh - top - margin },
        mode: screen === 'phone' ? 'row' : 'column',
        gap: CHIP_GAP,
        gapToDrone: GAP_TO_DRONE,
        clear: CLEAR_NAME,
        ...(locked ? { side: locked.side } : {}),
      });
      if (!locked && side) locked = { key, side };
      const shown: HTMLElement[] = [];
      let order = 0;
      const visible = layout.filter(Boolean).length;
      items.forEach((el, i) => {
        const at = layout[i];
        if (!at) return;
        if (el !== note) shown.push(el);
        place(el, at.x, at.y, order++, visible);
      });
      chips.forEach((el) => setClass(el, 'is-placed', shown.includes(el)));
      if (note) setClass(note, 'is-placed', layout[items.length - 1] != null);
      // Появление — со следующего кадра, чтобы переход начался с позиции, а не с нуля.
      if (!near) requestAnimationFrame(() => setNear(true));
    },
    detach() {
      anchored = false;
      near = false;
      arrived = false;
      locked = null;
      box.classList.remove('is-anchored', 'is-near');
      box.style.opacity = '';
      [...chips, note].forEach((el) => {
        if (!el) return;
        el.classList.remove('is-placed');
        el.style.removeProperty('transform');
        el.style.removeProperty('--i');
        el.style.removeProperty('--ri');
      });
    },
    remeasure() {
      sizes.clear();
      cache = null;
      locked = null; // размеры чипов другие (язык) — сторона выбирается заново
    },
  };
}

/** Сцена v2 без rect: габарит по точкам выносок. */
function boundsOf(points: CalloutPoint[]): DroneRect | null {
  if (!points.length) return null;
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y };
}

/** Записать свойство стиля, только если значение изменилось. */
function setStyle(el: HTMLElement, prop: string, value: string): void {
  if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value);
}

function setClass(el: HTMLElement, name: string, on: boolean): void {
  if (el.classList.contains(name) !== on) el.classList.toggle(name, on);
}
