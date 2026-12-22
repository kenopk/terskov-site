/**
 * Прелоадер «Предполётная проверка» (motion system-v2.md S1, заявка F3; токены
 * motion-tokens.json → signature.preflight). Заменяет лог UART v1.
 *
 * Чек-лист из четырёх строк — каждая строка закрывается РЕАЛЬНЫМ событием
 * загрузки (честность, как в v1): шрифты (document.fonts), сцена (решение о
 * WebGL), модель (готовность сцены или «в фоне» по таймауту), фон (окружение
 * или фото). Линейка из 96 штрихов и счётчик 000→100 идут за долей закрытых
 * строк; между событиями счётчик ползёт к следующей отметке, но не доходит до неё.
 *
 * Показывается при первом визите в сессии (sessionStorage site.seen), если
 * сцена запускается или критический набор не готов за 0,12 с. Выход: пауза на
 * 100 → штрихи схлопываются в линию → линия растягивается во всю ширину
 * («горизонт») → стекло уходит вверх (clip-path). Мягкий режим — только
 * прозрачность. CSS-страховка скрывает плашку через 4 с (main.css).
 */
import { gsap } from './gsap';
import { motion, T } from './env';
import type { PageData } from '../lib/page-data';
import { signature } from '../../motion-tokens.json';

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
  /** Плашка показывалась (тогда вход героя идёт с перекрытием после неё). */
  shown: boolean;
}

const SEEN_KEY = 'site.seen';
const PF = signature.preflight;

type CheckId = 'fonts' | 'scene' | 'model' | 'background';

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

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
    html.classList.add('preloader-done');
    return { shown };
  };
  if (!root || html.classList.contains('no-preloader')) return done(false);
  const L = data.preflight ?? {};
  const reduced = motion.reduced;

  // Сцены нет и критический набор готов за 0,12 с — проверку не показываем.
  const quick = await Promise.race([
    Promise.all([signals.fonts, signals.bg]).then(() => true),
    wait(T.preloader.showIfNotReadyAfter * 1000).then(() => false),
  ]);
  if (quick && !signals.scene) {
    await gsap.to(root, { opacity: 0, duration: T.duration.reducedFade, ease: 'none' });
    return done(false);
  }

  const shownAt = performance.now();
  root.classList.add('is-checking');
  const count = root.querySelector<HTMLElement>('[data-preflight-count]');
  const ruler = root.querySelector<HTMLElement>('[data-preflight-ruler]');
  const horizon = root.querySelector<HTMLElement>('[data-preflight-horizon]');
  const glass = root.querySelector<HTMLElement>('.preflight');

  /* ---------- чек-лист ---------- */
  const total = 4;
  let closed = 0;
  const close = (id: CheckId, value: string, state: 'ok' | 'warn' = 'ok') => {
    const row = root.querySelector<HTMLElement>(`[data-check="${id}"]`);
    if (!row || row.dataset.state) return;
    row.dataset.state = state;
    const val = row.querySelector<HTMLElement>('[data-check-val]');
    if (val) val.textContent = value;
    closed += 1;
  };
  const ok = L.ok ?? 'OK';

  void signals.fonts.then(() => close('fonts', ok));
  void signals.bg.then(() => close('background', ok));
  if (signals.gl === 'ok') close('scene', ok);
  else close('scene', L.static ?? '—', 'warn');

  const deadline = wait(PF.maxVisible * 1000).then(() => 'late' as const);
  const modelDone = signals.scene
    ? Promise.race([signals.scene.then((r) => (r ? 'ok' : 'no')), deadline]).then((res) => {
        if (res === 'ok') close('model', ok);
        else close('model', res === 'late' ? (L.late ?? '…') : (L.static ?? '—'), 'warn');
      })
    : Promise.resolve(close('model', L.static ?? '—', 'warn'));

  /* ---------- счётчик и линейка ---------- */
  // Отображаемая доля догоняет закрытые строки; между событиями ползёт к следующей
  // отметке, но останавливается на 85 % пути до неё (не обещает того, чего нет).
  let shown = 0;
  let raf: number | undefined;
  const paint = () => {
    const target = closed / total;
    const ceiling = closed < total ? target + (0.85 / total) * 0.6 : 1;
    const speed = closed < total ? 0.04 : 0.18;
    shown += (Math.max(target, Math.min(ceiling, shown + 0.004)) - shown) * speed;
    if (closed >= total && 1 - shown < 0.004) shown = 1;
    const pct = Math.round(shown * 100);
    if (count) count.textContent = String(pct).padStart(PF.counterDigits, '0');
    root.style.setProperty('--pf', shown.toFixed(4));
    if (shown < 1) raf = requestAnimationFrame(paint);
  };
  if (reduced) {
    // Мягкий режим: без «ползущих» чисел — значение меняется только по событиям.
    const step = () => {
      const pct = Math.round((closed / total) * 100);
      if (count) count.textContent = String(pct).padStart(PF.counterDigits, '0');
      root.style.setProperty('--pf', String(closed / total));
    };
    const id = setInterval(step, 120);
    await Promise.race([
      Promise.all([signals.fonts, signals.bg, modelDone]).then(() => undefined),
      deadline,
    ]);
    clearInterval(id);
    step();
  } else {
    requestAnimationFrame(paint);
    await Promise.race([
      Promise.all([signals.fonts, signals.bg, modelDone]).then(() => undefined),
      deadline,
    ]);
    // Дождаться, пока счётчик докатится до 100 (≤ 0,6 с).
    const until = performance.now() + 600;
    while (shown < 1 && performance.now() < until) await wait(30);
    if (raf !== undefined) cancelAnimationFrame(raf);
    shown = 1;
    if (count) count.textContent = '100';
    root.style.setProperty('--pf', '1');
  }

  // Не меньше minVisible — без вспышки.
  const left = PF.minVisible * 1000 - (performance.now() - shownAt);
  if (left > 0) await wait(left);

  if (reduced || document.hidden) {
    await gsap.to(root, { opacity: 0, duration: T.duration.reducedFade, ease: 'none' });
    return done(true);
  }

  /* ---------- выход: линейка → горизонт → стекло вверх ---------- */
  const tl = gsap.timeline({ delay: PF.holdAt100 });
  if (ruler)
    tl.to(ruler, {
      scaleY: 0,
      duration: PF.collapse.duration,
      ease: PF.collapse.ease,
      transformOrigin: '50% 50%',
    });
  if (horizon)
    tl.fromTo(
      horizon,
      { scaleX: 0.6, opacity: 1 },
      { scaleX: 1, duration: PF.horizon.duration, ease: PF.horizon.ease },
      '<0.15',
    ).to(horizon, { opacity: 0, duration: 0.5, ease: 'none' }, '>-0.1');
  const panelAt = PF.holdAt100 + PF.collapse.duration + 0.15;
  if (glass)
    tl.fromTo(
      glass,
      { clipPath: PF.plateExit.clipPath[0] },
      { clipPath: PF.plateExit.clipPath[1], duration: PF.plateExit.duration, ease: 'glide' },
      panelAt - PF.holdAt100,
    );
  tl.eventCallback('onComplete', () => root.remove());
  // Вход героя и подлёт дрона — с перекрытием (droneOverlap −0,4 с от конца стекла).
  await wait((panelAt + PF.plateExit.duration + PF.droneOverlap) * 1000);
  return done(true, false);
}
