/**
 * Лист 1: характеристики дрона (spec §6; контракт сцены v3/v7).
 *
 * Таблица «Поз. | Характеристика | Значение» стоит на своём месте в вёрстке (справа,
 * на телефоне — под дроном) и не прыгает. Со сценой она появляется только после
 * прилёта дрона: влёт закончен (frame.introDone) и дрон висит (hover ≥ 0,95;
 * снимается ниже 0,85 — place.ts → arrived). Без сцены (нет WebGL, scene:lost,
 * без JS) — видна сразу.
 * После прилёта поверх сцены рисуются (SVG на весь экран, без событий мыши):
 * - выноски к поз. 2 (подъёмный винт), 3 (маршевый винт), 4 (полётный контроллер;
 *   на телефоне — только 2 и 3): точка ⌀ 5 px → наклонная тонкая линия → полка с
 *   номером. Точки — экранные координаты якорей из кадра сцены; сторона выноски
 *   выбирается один раз на раскладку (окно × язык) и не меняется; выноска, которая
 *   легла бы на имя или таблицы, не рисуется;
 * - размерная линия размаха под дроном (по краям силуэта) с подписью из строки
 *   «Размах крыла» таблицы ([УТОЧНИТЬ]); тогда в таблице — «см. размер».
 * Хуки анимации: data-draw="leader" / "dim" у групп SVG, класс is-arrived у листа.
 * «Черчение» после прилёта (spec §13): таблица — как таблицы (draw.ts → drawIn, один
 * раз); выноски и размер — CSS по классу is-drawing у SVG, время с прилёта — в --draw-t
 * (узлы пересоздаются каждый кадр, отрицательная задержка продолжает с того же места).
 */
import type { CalloutsFrame, CalloutPoint } from '../scene-api';
import {
  arrived as isArrived,
  dimensionGeometry,
  leaderDir,
  leaderGeometry,
  overlaps,
  type LeaderDir,
  type Rect,
} from './place';
import { motion } from '../motion/env';
import { drawIn } from './draw';
import { DUR } from './draw-plan';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Выноски: id выноски конфига → номер позиции (= строка таблицы). */
const LEADER_IDS = ['lift-rotors', 'cruise-prop', 'flight-controller'] as const;
const PHONE_LEADERS = 2;

export interface CalloutsController {
  update(frame: CalloutsFrame): void;
  /** Вернуть статичную таблицу (нет сцены / потерян контекст). */
  detach(): void;
  /** Размеры поменялись (смена языка, resize). */
  remeasure(): void;
}

const el = <K extends keyof SVGElementTagNameMap>(name: K, attrs: Record<string, string>) => {
  const node = document.createElementNS(SVG_NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
};

export function createCallouts(box: HTMLElement): CalloutsController {
  const html = document.documentElement;
  const sheet = box.closest<HTMLElement>('.sheet') ?? box;
  const svg = sheet.querySelector<SVGSVGElement>('[data-leaders]');
  const rows = new Map(
    Array.from(box.querySelectorAll<HTMLElement>('[data-callout]')).map((r) => [
      r.dataset.callout!,
      r,
    ]),
  );
  const avoid = Array.from(document.querySelectorAll<HTMLElement>('[data-scene-avoid]'));
  let on = false;
  let locked: { key: string; dirs: Map<string, LeaderDir> } | null = null;
  let obstacleCache: { key: string; list: Rect[] } | null = null;
  /** Когда дрон прилетел (performance.now), для прорисовки выносок; 0 — не рисовать. */
  let arrivedAt = 0;
  /** Выноски 300 мс, размер: линия с 80 мс по 500 мс, число с 560 мс по 160 мс. */
  const DRAW_WINDOW = Math.max(DUR.leader + 2 * 40, 80 + DUR.dim, 560 + 160) + 40;

  const posOf = (id: string) => Number(rows.get(id)?.dataset.pos ?? 0);

  /** Имя и таблицы листа в координатах окна (перечитываются при прокрутке/размере). */
  const obstacles = (): Rect[] => {
    const key = `${window.scrollY}|${window.innerWidth}|${window.innerHeight}`;
    if (obstacleCache?.key === key) return obstacleCache.list;
    const list = avoid
      .map((a) => a.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map((r) => ({ x: r.left, y: r.top, w: r.width, h: r.height }));
    obstacleCache = { key, list };
    return list;
  };

  const setArrived = (v: boolean) => {
    if (on === v) return;
    on = v;
    sheet.classList.toggle('is-arrived', v);
    if (!v && svg) svg.replaceChildren();
    if (v) {
      // Первый прилёт — прорисовка; повторный (дрон снова завис) — сразу конечный вид.
      arrivedAt = !box.dataset.drawReplayed && !motion.reduced ? performance.now() : 0;
      drawIn(box);
    }
  };

  function draw(frame: CalloutsFrame): void {
    if (!svg || !frame.rect) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    const drone: Rect = {
      x: frame.rect.x,
      y: frame.rect.y,
      w: frame.rect.width,
      h: frame.rect.height,
    };
    const key = `${vw}x${vh}|${frame.lang}`;
    if (locked?.key !== key) locked = { key, dirs: new Map() };
    const phone = vw < 768;
    const byId = new Map<string, CalloutPoint>(frame.points.map((p) => [p.id, p]));
    const obs = obstacles();
    const parts: SVGElement[] = [];

    const ids = phone ? LEADER_IDS.slice(0, PHONE_LEADERS) : LEADER_IDS;
    let k = 0;
    for (const id of ids) {
      const pt = byId.get(id);
      if (!pt) continue;
      let dir = locked.dirs.get(id);
      if (!dir) {
        dir = leaderDir(pt, drone);
        locked.dirs.set(id, dir);
      }
      const g = leaderGeometry(pt, dir, { len: phone ? 40 : 56 });
      if (obs.some((o) => overlaps(g.box, o, 4))) continue;
      const grp = el('g', {
        class: 'leader',
        'data-draw': 'leader',
        'data-leader': id,
        style: `--k: ${k++}`,
      });
      grp.append(
        el('circle', { class: 'leader__dot', cx: f(g.dot.x), cy: f(g.dot.y), r: '2.5' }),
        el('polyline', {
          class: 'leader__line',
          pathLength: '1',
          points: `${f(g.dot.x)},${f(g.dot.y)} ${f(g.knee.x)},${f(g.knee.y)} ${f(g.end.x)},${f(g.end.y)}`,
        }),
      );
      const num = el('text', { class: 'leader__num', x: f(g.text.x), y: f(g.text.y) });
      num.textContent = String(posOf(id));
      grp.append(num);
      parts.push(grp);
    }

    // Размер размаха: подпись — текущий текст строки таблицы ([УТОЧНИТЬ] / [TBD]).
    const wing = byId.get('wingspan');
    const label = rows.get('wingspan')?.querySelector('.when-nodim')?.textContent?.trim() ?? '';
    const d = dimensionGeometry(drone, wing ? wing.y : drone.y + drone.h / 2, phone ? 18 : 28);
    if (d.b.y < vh - 8) {
      const grp = el('g', { class: 'dim', 'data-draw': 'dim' });
      grp.append(
        el('line', {
          class: 'dim__ext',
          x1: f(d.extA[0].x),
          y1: f(d.extA[0].y),
          x2: f(d.extA[1].x),
          y2: f(d.extA[1].y),
        }),
        el('line', {
          class: 'dim__ext',
          x1: f(d.extB[0].x),
          y1: f(d.extB[0].y),
          x2: f(d.extB[1].x),
          y2: f(d.extB[1].y),
        }),
        el('line', {
          class: 'dim__line',
          pathLength: '1',
          x1: f(d.a.x + 10),
          y1: f(d.a.y),
          x2: f(d.b.x - 10),
          y2: f(d.b.y),
        }),
        el('path', { class: 'dim__arrow', d: arrow(d.a.x, d.a.y, 1) }),
        el('path', { class: 'dim__arrow', d: arrow(d.b.x, d.b.y, -1) }),
      );
      const t = el('text', { class: 'dim__text', x: f(d.text.x), y: f(d.text.y) });
      t.textContent = label;
      grp.append(t);
      parts.push(grp);
    }
    // Прорисовка после прилёта: время идёт отрицательной задержкой (CSS, v3.css).
    const t = arrivedAt ? performance.now() - arrivedAt : Infinity;
    const drawing = t < DRAW_WINDOW && !motion.reduced;
    svg.classList.toggle('is-drawing', drawing);
    if (drawing) svg.style.setProperty('--draw-t', `${-Math.round(t)}ms`);
    else arrivedAt = 0;
    svg.replaceChildren(...parts);
    svg.style.opacity = String(Math.min(1, Math.max(0, frame.opacity)));
  }

  return {
    update(frame) {
      const next = isArrived(on, frame.introDone ?? true, frame.hover ?? 1);
      html.classList.add('has-callouts-scene');
      setArrived(next);
      if (!next) return;
      if (!frame.active || frame.opacity <= 0.01) {
        if (svg) svg.style.opacity = '0';
        return;
      }
      draw(frame);
    },
    detach() {
      on = false;
      arrivedAt = 0;
      locked = null;
      html.classList.remove('has-callouts-scene');
      sheet.classList.remove('is-arrived');
      svg?.replaceChildren();
    },
    remeasure() {
      locked = null;
      obstacleCache = null;
    },
  };
}

const f = (n: number) => n.toFixed(1);

/** Стрелка размерной линии 10 × 3,4 px (drawing.dimension.arrow); dir 1 — остриём влево. */
function arrow(x: number, y: number, dir: 1 | -1): string {
  const l = 10 * dir;
  return `M${f(x)},${f(y)} L${f(x + l)},${f(y - 1.7)} L${f(x + l)},${f(y + 1.7)} Z`;
}
