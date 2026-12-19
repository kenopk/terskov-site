/**
 * Прелоадер «лог загрузки по UART» (storyboard §1, docs/motion/preloader.md).
 * Каждая строка печатается в момент реального события загрузки; числа —
 * реальные замеры (время, начертания, размер и формат фона). Неизвестное
 * значение не выдумывается: строка печатается без него.
 * Плашка видна только при html.js; CSS-страховка скрывает её через 4 с.
 */
import { gsap } from './gsap';
import { motion, T } from './env';
import type { PageData } from '../lib/page-data';

export interface PreloaderSignals {
  fonts: Promise<unknown>;
  /** Фото фона (размер, формат) или пресет окружения WebGL/CSS; null — неизвестно. */
  bg: Promise<{ w: number; h: number; fmt: string } | { env: string } | null>;
  /** 'ok' — WebGL-сцена запускается, 'no' — статичный кадр. */
  gl: 'ok' | 'no';
  /** Готовность сцены (модель или заглушка); null — сцены нет. */
  scene: Promise<boolean> | null;
}

export interface PreloaderResult {
  /** Плашка с логом показывалась (тогда фото «садится» после неё). */
  shown: boolean;
}

const SEEN_KEY = 'site.seen';

/** Подстановка {x}; неизвестное значение убирается вместе с единицей («{kb} КБ»). */
function fill(tpl: string, vars: Record<string, string | number | undefined>): string {
  return tpl
    .replace(/\{(\w+)\}(\s*(?:КБ|KB))?/g, (_m, key: string, unit = '') => {
      const v = vars[key];
      return v === undefined ? '' : `${v}${unit}`;
    })
    .replace(/\s{2,}/g, ' ')
    .replace(/:\s+…/, ': …');
}

export async function runPreloader(
  data: PageData,
  signals: PreloaderSignals,
): Promise<PreloaderResult> {
  const root = document.getElementById('preloader');
  const html = document.documentElement;
  const done = (shown: boolean, remove = true): PreloaderResult => {
    if (remove) root?.remove();
    try {
      sessionStorage.setItem(SEEN_KEY, '1');
    } catch {
      /* приватный режим */
    }
    return { shown };
  };
  if (!root || html.classList.contains('no-preloader')) return done(false);
  const log = root.querySelector<HTMLElement>('.preloader__log')!;
  const L = data.preloader;
  const P = T.preloader;
  const reduced = motion.reduced;

  // Критический набор готов за 0,12 с — лог не показываем, плашка просто гаснет.
  const quick = await Promise.race([
    Promise.all([signals.fonts, signals.bg]).then(() => true),
    new Promise<false>((r) => setTimeout(() => r(false), P.showIfNotReadyAfter * 1000)),
  ]);
  if (quick && !signals.scene) {
    await gsap.to(root, { opacity: 0, duration: T.duration.reducedFade, ease: 'none' });
    return done(false);
  }

  const shownAt = performance.now();
  root.classList.add('is-logging');

  /* очередь строк: не чаще одной за 0,07 с */
  const queue: string[] = [];
  let pumping: Promise<void> | null = null;
  const pump = async () => {
    while (queue.length) {
      const line = queue.shift()!;
      const row = document.createElement('span');
      row.className = 'preloader__line';
      row.textContent = line;
      log.querySelector('.preloader__cursor')?.remove();
      log.append(row);
      if (!reduced && !document.hidden) {
        gsap.fromTo(
          row,
          { opacity: 0, y: P.lineIn.fromY },
          { opacity: 1, y: 0, duration: P.lineIn.duration, ease: 'tap' },
        );
        await new Promise((r) => setTimeout(r, T.stagger.preloaderLineMinInterval * 1000));
      }
    }
    pumping = null;
  };
  const print = (line: string, info = true) => {
    queue.push(info ? `I (${Math.round(performance.now())}) ${line}` : line);
    pumping ??= pump();
  };

  print(L.boot1 ?? '', false);
  print(L.boot2 ?? '', false);
  print(fill(L.boot ?? '', { build: data.build, lang: data.lang }));
  print(fill(L.content ?? '', { projects: data.projects }));

  const fontsLine = signals.fonts.then(() => {
    const faces = Array.from(document.fonts).filter((f) => f.status === 'loaded').length;
    print(fill(L.fonts ?? '', { faces: faces || undefined }));
  });
  const bgLine = signals.bg.then((bg) => {
    if (bg && 'env' in bg) print(fill(L.bgEnv ?? '', { preset: bg.env }));
    else print(fill(L.bg ?? '', bg ? { w: bg.w, h: bg.h, fmt: bg.fmt } : {}));
  });
  if (signals.gl === 'ok') print(L.gl ?? '');
  else print(`W (${Math.round(performance.now())}) ${L.glNo ?? ''}`, false);

  const deadline = new Promise<'late'>((r) => setTimeout(() => r('late'), P.maxVisible * 1000));
  const sceneLine = signals.scene
    ? Promise.race([signals.scene.then(() => 'ok' as const), deadline]).then((res) => {
        if (res === 'ok') print(fill(L.model ?? '', {}));
        else print(`W (${Math.round(performance.now())}) ${L.modelLate ?? ''}`, false);
      })
    : Promise.resolve();

  await Promise.race([Promise.all([fontsLine, bgLine, sceneLine]), deadline]);
  print(
    motion.source === 'user' || motion.source === 'url'
      ? fill(L.motionUser ?? '', { mode: motion.mode })
      : motion.source === 'system'
        ? (L.motionSystem ?? '')
        : fill(L.motion ?? '', { mode: signals.gl === 'ok' ? 'full' : 'lite' }),
  );
  print(L.ready ?? '');
  await (pumping ?? Promise.resolve());
  const cursor = document.createElement('span');
  cursor.className = 'preloader__cursor';
  cursor.textContent = '▌';
  log.lastElementChild?.append(cursor);

  // Минимум 0,6 с показа — без вспышки.
  const left = P.minVisible * 1000 - (performance.now() - shownAt);
  if (left > 0) await new Promise((r) => setTimeout(r, left));

  // Выход: строки уходят вверх, плашка сворачивается к верхнему краю.
  const lines = Array.from(log.children).reverse();
  if (reduced || document.hidden) {
    await gsap.to(root, { opacity: 0, duration: T.duration.reducedFade, ease: 'none' });
    return done(true);
  }
  const tl = gsap.timeline();
  tl.to(
    lines,
    { opacity: 0, y: -8, duration: P.exit.duration, ease: 'fold', stagger: P.exit.linesStagger },
    0,
  );
  tl.to(
    root.querySelector('.preloader__plate'),
    {
      scaleY: 0,
      transformOrigin: 'top center',
      duration: P.exit.duration,
      ease: 'fold',
    },
    0.1,
  );
  tl.eventCallback('onComplete', () => root.remove());
  // Фото начинает «садиться» с перекрытием (delay.preloaderToBg = −0,35 от конца сворачивания).
  await new Promise((r) => setTimeout(r, (0.1 + P.exit.duration + T.delay.preloaderToBg) * 1000));
  return done(true, false);
}
