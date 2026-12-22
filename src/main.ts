/**
 * Клиентский вход. Страница уже полностью свёрстана пререндером и читается
 * без JS; здесь — улучшения: прелоадер-лог, плавная прокрутка, появления,
 * параллакс, наведение и магнит, RU/EN без перезагрузки, WebGL-сцена.
 */
import 'virtual:tokens.css';
import './styles/main.css';
import './styles/hybrid.css';
import { readPageData, type PageData } from './lib/page-data';
import { startScene, type SceneBridge } from './lib/scene-bridge';
import { initLangSwitch, type SwitchHooks } from './i18n/switch';
import { motion } from './motion/env';
import { ScrollTrigger } from './motion/gsap';
import { initAnchors, startSmooth, stopSmooth } from './motion/smooth';
import { finishReveals, heroIntro, initScrollReveals, killScrollReveals } from './motion/reveal';
import { initParallax, killParallax } from './motion/parallax';
import { watchLayout } from './motion/layout-watch';
import { initMagnet } from './motion/magnet';
import { runPreloader } from './motion/preloader';
import { initProjectIndex } from './ui/project-index';
import { initMotionToggle } from './ui/motion-toggle';
import { createCallouts } from './ui/callouts';
import { initMenu } from './ui/menu';
import { initHeader } from './ui/header';
import { initIndexPeek } from './ui/index-peek';
import { initRail } from './ui/rail';
import { initResizeAnchor } from './ui/resize-anchor';
import { initShowcase } from './ui/showcase';
import { initOdometers } from './motion/odometer';
import { applyPerfFlags } from './lib/debug-flags';
import { createDebugHud } from './scene/debug-hud';

/** Фон для строки прелоадера: фото (размер и формат) или пресет окружения WebGL/CSS. */
function bgSignal(): Promise<{ w: number; h: number; fmt: string } | { env: string } | null> {
  const env = document.documentElement.dataset.sceneEnv;
  if (env) return Promise.resolve({ env });
  const img = document.querySelector<HTMLImageElement>('.stage__layer--sky img');
  if (!img) return Promise.resolve(null);
  const info = () => {
    const src = img.currentSrc || img.src;
    const fmt = /\.(avif|webp|jpe?g|png)(?:$|\?)/i.exec(src)?.[1]?.toLowerCase() ?? '';
    return { w: img.naturalWidth, h: img.naturalHeight, fmt: fmt === 'jpeg' ? 'jpg' : fmt };
  };
  return img
    .decode()
    .then(info)
    .catch(() => (img.complete && img.naturalWidth ? info() : null));
}

/**
 * Шрифты загружены (или ждать больше нельзя): разбивка SplitText по строкам и
 * словам должна идти по настоящему шрифту, а не по запасному (QA П3-4).
 */
function fontsSettled(maxMs = 1500): Promise<void> {
  if (document.fonts.status === 'loaded') return Promise.resolve();
  return Promise.race([
    document.fonts.ready.then(() => undefined),
    new Promise<void>((r) => setTimeout(r, maxMs)),
  ]);
}

/** Изоляция инициализаций (QA П2-2): ошибка одной не обрывает остальные. */
function safe(name: string, fn: () => void): void {
  try {
    fn();
  } catch (err) {
    console.error(`[boot] ${name}`, err);
  }
}

/** Режимы движения, зависящие от «Паузы» и системной настройки. */
function applyMotionMode(): void {
  if (motion.reduced) {
    stopSmooth();
    killParallax();
  } else {
    startSmooth();
    initParallax();
  }
  ScrollTrigger.refresh();
}

async function bootHome(data: PageData): Promise<void> {
  const box = document.querySelector<HTMLElement>('[data-callouts]');
  const callouts = box ? createCallouts(box) : null;
  let showcase: ReturnType<typeof initShowcase> = null;
  safe('showcase', () => (showcase = initShowcase()));
  safe('rail', initRail);
  safe('resizeAnchor', initResizeAnchor);
  const scene: SceneBridge = startScene(data, callouts, showcase);

  const result = await runPreloader(data, {
    fonts: document.fonts.ready,
    bg: bgSignal(),
    gl: scene.decision?.run ? 'ok' : 'no',
    scene: scene.available && scene.decision?.run ? scene.ready : null,
  });

  const startIntro = () => {
    void fontsSettled().then(() => {
      safe('heroIntro', () => heroIntro(result.shown));
      // Влёт дрона — с перекрытием после фото (delay.bgToFlyIn), сцена сама решает про reduced.
      setTimeout(() => scene.playIntro(), result.shown ? 350 : 0);
    });
  };
  if (document.hidden) {
    document.addEventListener('visibilitychange', function once() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', once);
      startIntro();
    });
  } else startIntro();

  hooks.afterSwap = (lang) => scene.setLanguage(lang);
}

const hooks: SwitchHooks = { beforeSwap: finishReveals };

function boot(): void {
  const html = document.documentElement;
  html.classList.add('js');
  // Флаги замера (?nosun ?noglass ?noheaderfx ?nobgfx) — один раз, до инициализаций.
  safe('perfFlags', () => applyPerfFlags(html));
  // ?debug=fps: HUD и без сцены (?scene=off) — сцена, если запустится, добавит свои строки.
  safe('debugHud', () => void createDebugHud());
  const data = readPageData();
  if (!data) return; // корень и 404 обходятся без клиентского кода

  // Первым: снять исходные тексты до разбиения заголовков на слова.
  safe('langSwitch', () => initLangSwitch(data, hooks));
  safe('motionToggle', initMotionToggle);
  safe('menu', initMenu);
  safe('header', initHeader);
  safe('indexPeek', initIndexPeek);
  safe('projectIndex', initProjectIndex);
  safe('anchors', initAnchors);
  safe('motionMode', applyMotionMode);
  safe('magnet', initMagnet);
  // Появления — после загрузки шрифтов: SplitText режет строки по настоящим метрикам.
  void fontsSettled().then(() => {
    safe('scrollReveals', () => initScrollReveals());
    safe('odometers', () => initOdometers());
    // Высота страницы меняется и после этого — старты появлений пересчитываются.
    safe('layoutWatch', watchLayout);
  });
  motion.onChange(() => {
    safe('killReveals', killScrollReveals);
    safe('motionMode', applyMotionMode);
  });

  if (data.page === 'home')
    bootHome(data).catch((err) => {
      console.error('[boot] home', err);
      html.classList.add('intro-ready', 'intro-done');
    });
  else {
    html.classList.add('intro-ready', 'intro-done');
  }
}

boot();
