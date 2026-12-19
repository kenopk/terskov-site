/**
 * Диск солнца и ореол в ПОЛНОМ разрешении поверх фона (review-2 №2).
 *
 * Фон рисуется в масштабе 0,22…0,6 и растягивается браузером, поэтому диск
 * радиусом ~12 px превращался в «восьмиугольник» из 4–5 пикселей прохода.
 * Теперь купол фона диск не рисует (#define NO_SUN_DISK), а диск и узкий
 * ореол — это один DOM-элемент с двумя radial-gradient: браузер рисует их
 * в разрешении экрана со сглаженным краем, двигаем только transform
 * (композитор, без раскладки и без лишнего прохода WebGL). Широкое свечение
 * (фаза Ми) и лучи остаются в шейдере — они плавные и при 0,35.
 *
 * Чистая часть (sunDiscLook, placeSun) — без DOM и three, проверяется в node.
 */
import { aces, clamp, encodeSrgb, smoothstep, type SkyUniforms } from './sky-model.ts';
import type { RGB } from './presets.ts';

/** Угловой радиус диска, рад: ~внешний край прежнего smoothstep(0,012 → 0,007) — тот же видимый размер, что был на сайте (~29 px на 1080). */
export const SUN_DISC_RADIUS = 0.0125;
/** Яркость диска относительно пропускания атмосферы (как `* 40.0` в glsl.ts). */
const DISC_GAIN = 40;
/** Радиус ореола в радиусах диска. */
export const HALO_RADII = 7;

export interface SunDiscLook {
  /** Цвет диска на дисплее (sRGB 0…1). */
  rgb: RGB;
  /** Непрозрачность диска 0…1 (0 — не рисовать). */
  alpha: number;
}

/**
 * Цвет и видимость диска по uniform-ам неба: тот же расчёт, что в шейдере
 * (пропускание × 40 × экспозиция → ACES → sRGB × оттенок), гаснет с
 * пропусканием, при градиентном небе (gradMix) и за кромкой Земли.
 */
export function sunDiscLook(U: SkyUniforms): SunDiscLook {
  if (!U.physical) return { rgb: [1, 1, 1], alpha: 0 };
  const lin: RGB = [
    U.sunV[0] * DISC_GAIN * U.exposure,
    U.sunV[1] * DISC_GAIN * U.exposure,
    U.sunV[2] * DISC_GAIN * U.exposure,
  ];
  const rgb: RGB = [
    clamp(encodeSrgb(aces(lin[0])) * U.tint[0], 0, 1),
    clamp(encodeSrgb(aces(lin[1])) * U.tint[1], 0, 1),
    clamp(encodeSrgb(aces(lin[2])) * U.tint[2], 0, 1),
  ];
  const peak = Math.max(lin[0], lin[1], lin[2]);
  // Кромка Земли: центр диска уходит за неё — диск гаснет за ±0,8 радиуса.
  const limb = smoothstep(-0.8 * SUN_DISC_RADIUS, 0.8 * SUN_DISC_RADIUS, U.sunDir[1] - U.muH);
  const alpha = clamp(peak / 0.6, 0, 1) * clamp(1 - U.gradMix, 0, 1) * limb;
  return { rgb, alpha: alpha < 0.004 ? 0 : alpha };
}

export interface SunPlacement {
  /** Центр диска, CSS px от левого верхнего угла холста. */
  x: number;
  y: number;
  /** Радиус диска, CSS px. */
  r: number;
}

/**
 * Экранное положение по направлению на солнце в системе камеры (three: камера
 * смотрит в −Z) и элементам проекции P[0], P[5]. null — солнце за камерой
 * или дальше ореола от края кадра.
 */
export function placeSun(
  view: RGB,
  p0: number,
  p5: number,
  width: number,
  height: number,
): SunPlacement | null {
  const z = -view[2];
  if (z <= 1e-3) return null;
  const nx = (p0 * view[0]) / z;
  const ny = (p5 * view[1]) / z;
  const x = ((nx + 1) / 2) * width;
  const y = ((1 - ny) / 2) * height;
  // Радиус: угол × масштаб проекции (растяжение у края кадра при FOV 50° < 10 %).
  const r = (SUN_DISC_RADIUS * p5 * height) / 2;
  const pad = r * HALO_RADII;
  if (x < -pad || y < -pad || x > width + pad || y > height + pad) return null;
  return { x, y, r };
}

const rgba = (c: RGB, a: number) =>
  `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${a.toFixed(3)})`;

/** Фон элемента: диск со сглаженным краем (±0,75 px) + узкий ореол, всё в px. */
export function sunBackground(look: SunDiscLook, r: number): string {
  const c = look.rgb;
  const H = r * HALO_RADII;
  const e = 0.75;
  const disc = `radial-gradient(circle ${(r + e).toFixed(2)}px at 50% 50%, ${rgba(c, 1)} 0px, ${rgba(c, 1)} ${Math.max(0, r - e).toFixed(2)}px, ${rgba(c, 0)} ${(r + e).toFixed(2)}px)`;
  // Ореол: ярко у края диска, к 7 радиусам — ноль (закрывает «ступеньки» ядра
  // свечения в низком разрешении, но не спорит с широким свечением шейдера).
  const halo = `radial-gradient(circle ${H.toFixed(2)}px at 50% 50%, ${rgba(c, 0.55)} ${(r * 0.9).toFixed(2)}px, ${rgba(c, 0.26)} ${(r * 1.6).toFixed(2)}px, ${rgba(c, 0.09)} ${(r * 3).toFixed(2)}px, ${rgba(c, 0.025)} ${(r * 5).toFixed(2)}px, ${rgba(c, 0)} ${H.toFixed(2)}px)`;
  return `${disc}, ${halo}`;
}

/**
 * DOM-слой диска поверх холста фона (внутри того же mount, под холстом дрона).
 * update() — в кадре отрисовки фона: двигается только transform, фон
 * элемента пересобирается, лишь когда меняются цвет или радиус.
 */
export class SunSprite {
  readonly el: HTMLDivElement;
  private key = '';
  private sizeKey = '';
  private shown = false;
  private fadeTimer = 0;
  /** Последние записанные значения: стиль пишется, только если строка изменилась. */
  private lastTransform = '';
  private lastOpacity = '';

  constructor(mount: HTMLElement) {
    const el = document.createElement('div');
    el.setAttribute('aria-hidden', 'true');
    el.dataset.sceneSun = '';
    Object.assign(el.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      width: '0',
      height: '0',
      pointerEvents: 'none',
      opacity: '0',
      // Свой слой композитора ~ (14 × 7 × 2)² ≈ 200×200 px: двигается transform,
      // гаснет opacity — без раскладки и без перерисовки соседей.
      willChange: 'transform, opacity',
      contain: 'strict',
    } satisfies Partial<CSSStyleDeclaration>);
    mount.appendChild(el);
    this.el = el;
  }

  /** Спрятать (нет солнца в кадре, холст не показан, контекст потерян). */
  hide(): void {
    if (!this.shown) return;
    this.shown = false;
    this.lastOpacity = '0';
    this.el.style.opacity = '0';
  }

  update(look: SunDiscLook, at: SunPlacement | null, visible: boolean): void {
    if (!visible || !at || look.alpha <= 0) {
      this.hide();
      return;
    }
    // Радиус квантуется по 0,5 px: размер слоя, фон и сдвиг считаются от одного rq.
    const rq = Math.max(0.5, Math.round(at.r * 2) / 2);
    const H = rq * HALO_RADII;
    const s = this.el.style;
    // Размер слоя — только при смене радиуса на 0,5 px (раскладка одного элемента
    // в contain: strict); цвет — квантование ~2/255 (перерисовка ~200×200 px).
    const sizeKey = String(rq);
    if (sizeKey !== this.sizeKey) {
      this.sizeKey = sizeKey;
      this.key = '';
      const size = `${(2 * H).toFixed(1)}px`;
      s.width = size;
      s.height = size;
    }
    const key = `${sizeKey}|${look.rgb.map((v) => Math.round(v * 128)).join(',')}`;
    if (key !== this.key) {
      this.key = key;
      s.background = sunBackground(look, rq);
    }
    const tr = `translate3d(${(at.x - H).toFixed(1)}px, ${(at.y - H).toFixed(1)}px, 0)`;
    if (tr !== this.lastTransform) {
      this.lastTransform = tr;
      s.transform = tr;
    }
    if (!this.shown) {
      // Появление — вместе с холстом фона (0,6 с); дальше прозрачность без задержки.
      s.transition = 'opacity 0.6s ease-out';
      window.clearTimeout(this.fadeTimer);
      this.fadeTimer = window.setTimeout(() => {
        s.transition = '';
      }, 650);
    }
    const op = look.alpha.toFixed(2);
    if (op !== this.lastOpacity) {
      this.lastOpacity = op;
      s.opacity = op;
    }
    this.shown = true;
  }

  destroy(): void {
    window.clearTimeout(this.fadeTimer);
    this.el.remove();
  }
}
