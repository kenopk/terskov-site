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
 * - чипы не заходят в имя (+16px) и под шапку;
 * - «модель временная» — строкой под чипами.
 * Появление: прозрачность 0→1 и сдвиг 6px за 240 мс, по очереди через 60 мс
 * (motion-tokens → callouts.chips); при отлёте — в обратном порядке. Общая
 * прозрачность — frame.opacity от сцены (близость). Подложка чипа —
 * полупрозрачная (callouts.style.opacity из конфига → --chip-alpha), без blur.
 * Позиции — только transform.
 */
import { T } from '../motion/env';
import type { CalloutPoint, CalloutsFrame, DroneRect } from '../scene-api';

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
  const sizes = new Map<HTMLElement, Size>();
  let anchored = false;
  let near = false;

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

  function attach(): void {
    anchored = true;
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
    el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    el.style.setProperty('--i', String(i));
    el.style.setProperty('--ri', String(n - 1 - i));
  }

  return {
    update(frame) {
      if (!frame.active || frame.opacity <= 0.01) {
        if (anchored) {
          setNear(false);
          box.style.opacity = String(Math.max(0, frame.opacity));
        }
        return;
      }
      const rect = frame.rect ?? boundsOf(frame.points);
      if (!rect) return;
      if (!anchored) attach();
      box.style.opacity = String(Math.min(1, frame.opacity));

      const vw = window.innerWidth;
      const screen: Screen = vw < 768 ? 'phone' : vw < 1024 ? 'tablet' : 'desktop';
      const shown = pick(frame.points, screen);
      const items = note ? [...shown, note] : shown;
      const dims = items.map(size);
      const n = items.length;

      // Границы: ниже шапки, выше имени (визуальное положение — с учётом ухода имени).
      const top = (header?.getBoundingClientRect().bottom ?? 0) + CHIP_GAP;
      const nr = name?.getBoundingClientRect();
      const nameTop = nr && nr.width > 0 ? nr.top - CLEAR_NAME : Infinity;
      const margin = Math.min(24, vw * 0.04);

      if (screen === 'phone') {
        // Ряд чипов по центру под дроном, «модель временная» — под рядом.
        const row = dims.slice(0, shown.length);
        const rowW = row.reduce((a, d) => a + d.w, 0) + CHIP_GAP * Math.max(0, row.length - 1);
        const rowH = Math.max(0, ...row.map((d) => d.h));
        const noteH = note ? (dims[n - 1]?.h ?? 0) + CHIP_GAP : 0;
        let y = rect.y + rect.height + CHIP_GAP;
        y = Math.max(top, Math.min(y, nameTop - rowH - noteH));
        let x = Math.max(margin, Math.min(rect.x + rect.width / 2 - rowW / 2, vw - margin - rowW));
        shown.forEach((el, i) => {
          place(el, x, y, i, n);
          x += (dims[i]?.w ?? 0) + CHIP_GAP;
        });
        if (note) {
          const d = dims[n - 1]!;
          place(
            note,
            Math.max(margin, rect.x + rect.width / 2 - d.w / 2),
            y + rowH + CHIP_GAP,
            n - 1,
            n,
          );
        }
      } else {
        // Столбик слева от дрона: правые края на rect.x − 24, по центру дрона.
        const colH = dims.reduce((a, d) => a + d.h, 0) + CHIP_GAP * Math.max(0, n - 1);
        const colW = Math.max(0, ...dims.map((d) => d.w));
        let right = rect.x - GAP_TO_DRONE;
        if (right - colW < margin)
          right = Math.min(vw - margin, rect.x + rect.width + GAP_TO_DRONE + colW); // мало места слева — справа
        let y = rect.y + rect.height / 2 - colH / 2;
        y = Math.max(top, Math.min(y, nameTop - colH));
        items.forEach((el, i) => {
          const d = dims[i]!;
          place(el, right - d.w, y, i, n);
          y += d.h + CHIP_GAP;
        });
      }
      chips.forEach((el) => el.classList.toggle('is-placed', shown.includes(el)));
      note?.classList.add('is-placed');
      // Появление — со следующего кадра, чтобы переход начался с позиции, а не с нуля.
      if (!near) requestAnimationFrame(() => setNear(true));
    },
    detach() {
      anchored = false;
      near = false;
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
