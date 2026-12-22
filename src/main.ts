/**
 * Клиентский вход v3 «Чертёж». Страница уже полностью свёрстана пререндером и
 * читается без JS; здесь — улучшения: тема по времени, графы шапки, высотомер,
 * окно документов, цепь опыта, плавная прокрутка, RU/EN без перезагрузки,
 * WebGL-сцена с выносками и главами-видами, хуки «черчения» (data-draw).
 */
import 'virtual:tokens.css';
import './styles/fonts.css';
import './styles/v3.css';
import { readPageData, type PageData } from './lib/page-data';
import { startScene, type SceneBridge } from './lib/scene-bridge';
import { initLangSwitch, type SwitchHooks } from './i18n/switch';
import { motion } from './motion/env';
import { initAnchors, startSmooth, stopSmooth } from './motion/smooth';
import { initMotionToggle } from './ui/motion-toggle';
import { createCallouts } from './ui/callouts';
import { initHeader } from './ui/header';
import { initTheme } from './ui/theme';
import { initAltimeter } from './ui/altimeter';
import { initViewer } from './ui/viewer';
import { refreshChain } from './ui/experience';
import { initDraw } from './ui/draw';
import { initResizeAnchor } from './ui/resize-anchor';
import { initShowcase } from './ui/showcase';
import { applyPerfFlags } from './lib/debug-flags';
import { createDebugHud } from './scene/debug-hud';

/** Шрифты загружены (или ждать больше нельзя) — зоны имени для сцены по настоящим метрикам. */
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

/** Плавная прокрутка — только в полном режиме движения. */
function applyMotionMode(): void {
  if (motion.reduced) stopSmooth();
  else startSmooth();
}

/** Подсказка «Прокрутите вниз» исчезает после первой прокрутки на 40 px (spec §6). */
function initScrollHint(): void {
  const hint = document.querySelector<HTMLElement>('[data-scroll-hint]');
  if (!hint) return;
  const check = () => {
    if (window.scrollY < 40) return;
    hint.classList.add('is-gone');
    removeEventListener('scroll', check);
  };
  addEventListener('scroll', check, { passive: true });
  check();
}

function bootHome(data: PageData): void {
  const box = document.querySelector<HTMLElement>('[data-callouts]');
  const callouts = box ? createCallouts(box) : null;
  let showcase: ReturnType<typeof initShowcase> = null;
  safe('showcase', () => (showcase = initShowcase()));
  safe('resizeAnchor', initResizeAnchor);
  safe('viewer', initViewer);
  safe('chain', () => refreshChain());
  safe('scrollHint', initScrollHint);
  const scene: SceneBridge = startScene(data, callouts, showcase);
  // Прелоадера нет (spec §1): первый кадр — лист с рамкой, влёт дрона — когда
  // шрифты готовы (зоны имени и таблиц для вписывания дрона — по настоящим метрикам).
  const startIntro = () => void fontsSettled().then(() => scene.playIntro());
  if (document.hidden) {
    document.addEventListener('visibilitychange', function once() {
      if (document.hidden) return;
      document.removeEventListener('visibilitychange', once);
      startIntro();
    });
  } else startIntro();
  hooks.afterSwap = (lang) => {
    scene.setLanguage(lang);
    refreshChain();
  };
}

const hooks: SwitchHooks = {};

function boot(): void {
  const html = document.documentElement;
  html.classList.add('js');
  safe('perfFlags', () => applyPerfFlags(html));
  safe('theme', initTheme);
  // ?debug=fps: HUD и без сцены (?scene=off) — сцена, если запустится, добавит свои строки.
  safe('debugHud', () => void createDebugHud());
  const data = readPageData();
  if (!data) return; // корень и 404 обходятся без клиентского кода

  safe('langSwitch', () => initLangSwitch(data, hooks));
  safe('motionToggle', initMotionToggle);
  safe('altimeter', initAltimeter);
  safe('header', initHeader);
  safe('anchors', initAnchors);
  safe('motionMode', applyMotionMode);
  safe('draw', initDraw);
  motion.onChange(() => safe('motionMode', applyMotionMode));

  if (data.page === 'home') {
    try {
      bootHome(data);
    } catch (err) {
      console.error('[boot] home', err);
    }
  }
  // Признак «страница готова» (раньше — после прелоадера): для анимации и QA.
  html.classList.add('intro-ready', 'intro-done');
}

boot();
