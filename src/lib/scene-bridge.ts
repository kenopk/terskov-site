/**
 * Подключение WebGL-сцены по контракту src/scene-api.ts.
 * Сцена — отдельный чанк (three.js), грузится только если устройство тянет
 * (src/lib/capabilities.ts). Любая ошибка → статичный кадр (фото-слои уже
 * в DOM), текст страницы не зависит от сцены.
 */
import { decideScene, type SceneDecision } from './capabilities';
import type { PageData } from './page-data';
import {
  SCENE_EVENTS,
  type CalloutsFrame,
  type SceneHandle,
  type SceneModule,
  type SceneSection,
  type TextSide,
} from '../scene-api';
import type { SectionId, Lang } from '../content/schema';
import { motion } from '../motion/env';
import type { CalloutsController } from '../ui/callouts';
import type { ShowcaseController } from '../ui/showcase';
import { RELAYOUT_EVENT } from '../ui/resize-anchor';
import { onTheme } from '../ui/theme';
import { daySkyStops, skyGradient, themedSkyStops } from './theme-sky';

/* Модуль сцены ищется через glob: пока файла нет, сборка не падает. */
const sceneModules = import.meta.glob<SceneModule>('../scene/index.ts');
const droneConfigs = import.meta.glob<unknown>('/content/drone.config.json', { import: 'default' });
/* Манифест моделей проектов (ведут 3D) — сцене для взрыва, камеры и клипов глав. */
const modelManifests = import.meta.glob<unknown>('/assets/models/projects/manifest.json', {
  import: 'default',
});

export interface SceneBridge {
  decision: SceneDecision | null;
  /** Есть ли модуль сцены в сборке. */
  available: boolean;
  /** Готовность (true — сцена рисует; false — статичный кадр). */
  ready: Promise<boolean>;
  handle: () => SceneHandle | null;
  playIntro(): void;
  setLanguage(lang: Lang): void;
  /** Текущий пресет фона WebGL; null — фон даёт CSS/фото (сцена не стартовала или окружение выключено). */
  environment(): string | null;
  /** Сменить пресет фона на лету (кроссфейд у сцены); без сцены — только CSS-кадр пресета. */
  setEnvironment(preset: string): void;
}

/** Пресет из адреса (?env=relief) — для показов; сцена читает его сама. */
function envFromUrl(): string | null {
  try {
    return new URLSearchParams(location.search).get('env');
  } catch {
    return null;
  }
}

/**
 * CSS-кадр пресета без WebGL (src/scene/environment/fallback.ts, без three) —
 * отдельный маленький чанк, грузится только при подмене пресета (?env=, setEnvironment)
 * без работающей сцены; пресет из конфига пререндер уже поставил в <html>.
 */
async function applyCssEnv(preset: string): Promise<void> {
  const loadConfig = droneConfigs['/content/drone.config.json'];
  const [{ applyEnvFallback }, config] = await Promise.all([
    import('../scene/environment/fallback.ts'),
    loadConfig ? loadConfig() : null,
  ]);
  const rawEnv = (config as { environment?: unknown } | null)?.environment;
  const html = document.documentElement;
  const css = applyEnvFallback(html, rawEnv, 'hero', preset);
  // v3: кадр неба для обеих тем — один и тот же (другой пресет — только для показов).
  // QA-8 П1-1: каждой теме — свой предел яркости (theme.sky → --sky-light / --sky-dark).
  if (css) {
    const cs = getComputedStyle(html);
    const limit = (name: string, dflt: string) => cs.getPropertyValue(name).trim() || dflt;
    // Цвета текста текущей темы (переменные другой темы здесь не видны) — только предел.
    const mix = Number(limit('--sky-tint-mix', '0.55'));
    html.style.setProperty(
      '--env-bg-light',
      skyGradient(
        daySkyStops(
          css.stops,
          limit('--sky-tint', '#DCE5E9'),
          Number.isFinite(mix) ? mix : 0.55,
          limit('--sky-light', '#D3DCE2'),
        ),
      ),
    );
    html.style.setProperty(
      '--env-bg-dark',
      skyGradient(themedSkyStops(css.stops, limit('--sky-dark', '#0B1A2C'), 'dark')),
    );
  }
}

export function startScene(
  data: PageData,
  callouts: CalloutsController | null,
  showcase: ShowcaseController | null = null,
): SceneBridge {
  const html = document.documentElement;
  const root = document.getElementById('scene-root');
  const load = sceneModules['../scene/index.ts'];
  let handle: SceneHandle | null = null;
  let introQueued = false;
  /** v3: перемерить зоны героя (data-scene-avoid / data-scene-zone). Сцена v2 — ничего. */
  const refreshZones = () => {
    handle?.setAvoidRects?.(null);
    handle?.setHeroZone?.(null);
  };

  const bridge: SceneBridge = {
    decision: null,
    available: Boolean(root && load),
    ready: Promise.resolve(false),
    handle: () => handle,
    playIntro() {
      if (handle?.playIntro) handle.playIntro();
      else introQueued = true;
    },
    environment: () => handle?.environment ?? null,
    setEnvironment(preset) {
      if (handle?.setEnvironment && handle.environment) handle.setEnvironment(preset);
      else void applyCssEnv(preset).catch((err) => console.warn('[env] CSS-кадр', err));
    },
    setLanguage(lang) {
      handle?.setLanguage(lang);
      // Имя и плашка героя сменили ширину: сцена перемеряет data-scene-avoid/zone.
      refreshZones();
      callouts?.remeasure();
    },
  };

  // ?env= без сцены: CSS-кадр выбранного пресета (со сценой окружение ставит его само).
  const urlEnv = envFromUrl();
  const cssEnvOverride = () => {
    if (urlEnv && html.dataset.sceneEnv !== urlEnv) bridge.setEnvironment(urlEnv);
  };

  if (!root || !load) {
    html.dataset.scene = 'static';
    html.dataset.sceneReason = 'no-scene';
    cssEnvOverride();
    return bridge;
  }
  const decision = decideScene();
  bridge.decision = decision;
  html.dataset.scene = decision.run ? 'webgl' : 'static';
  html.dataset.sceneReason = decision.reason;
  if (!decision.run) {
    cssEnvOverride();
    return bridge;
  }

  const sections: SceneSection[] = Array.from(
    document.querySelectorAll<HTMLElement>('[data-section]'),
  ).map((element) => ({
    id: element.dataset.section as SectionId,
    element,
    textSide: (element.dataset.textSide ?? 'left') as TextSide,
  }));
  const controller = new AbortController();
  root.dataset.intro = 'manual'; // влёт — после загрузки шрифтов (main.ts)

  const fallback = (reason: string, err?: unknown) => {
    if (err) console.error('[scene] не запустилась, остаётся статичный кадр', err);
    html.dataset.scene = 'static';
    html.dataset.sceneReason = reason;
    delete html.dataset.sceneReady;
    callouts?.detach();
    showcase?.detachScene();
  };

  bridge.ready = (async () => {
    try {
      const loadConfig = droneConfigs['/content/drone.config.json'];
      const loadManifest = data.showcase?.length
        ? modelManifests['/assets/models/projects/manifest.json']
        : undefined;
      const [mod, config, manifest] = await Promise.all([
        load(),
        loadConfig ? loadConfig() : null,
        loadManifest ? loadManifest().catch(() => null) : null,
      ]);
      handle = await mod.initScene(root, config, sections, {
        lang: data.lang,
        basePath: data.base,
        signal: controller.signal,
        ...(data.showcase?.length
          ? { showcase: data.showcase, showcaseManifest: manifest ?? undefined }
          : {}),
      });
    } catch (err) {
      fallback('error', err);
      cssEnvOverride();
      return false;
    }
    html.dataset.sceneReady = 'true';
    wire(handle, sections);
    // Зоны листа 1 страница задаёт атрибутами (data-scene-avoid на имени и таблицах,
    // data-scene-zone на окне дрона); сцена меряет их сама при resize, здесь — ещё раз
    // после загрузки шрифтов.
    void document.fonts.ready.then(refreshZones);
    // Окно изменило размер (src/ui/resize-anchor.ts): после восстановления прокрутки —
    // зоны героя и чипы заново (QA-4 П2-3).
    document.addEventListener(RELAYOUT_EVENT, () => {
      refreshZones();
      callouts?.remeasure();
    });
    // Один режим на страницу и сцену (system-v2.md §3 п. 8): мягкий → сцена без влёта,
    // висения и петель. Передаётся всегда — в т. ч. «полный» при системном reduce.
    handle.setMotionPaused?.(motion.reduced);
    motion.onChange(() => handle?.setMotionPaused?.(motion.reduced));
    // v8: тема страницы (кнопка «Тема», граница часа) — дневное или ночное небо.
    onTheme((t) => handle?.setTheme?.(t));
    if (callouts) {
      const onFrame = (f: CalloutsFrame) => callouts.update(f);
      if (handle.onCallouts) handle.onCallouts(onFrame);
      else
        root.addEventListener(SCENE_EVENTS.callouts, (e) =>
          onFrame((e as CustomEvent<CalloutsFrame>).detail),
        );
    }
    showcase?.attachScene(handle, root);
    root.addEventListener(SCENE_EVENTS.lost, () => fallback('error'));
    window.addEventListener('pagehide', () => {
      controller.abort();
      handle?.destroy();
    });
    if (introQueued) handle.playIntro?.();
    return true;
  })();
  return bridge;
}

function wire(handle: SceneHandle, sections: SceneSection[]): void {
  // Активная секция — та, что содержит середину окна. Считается по прокрутке, а не
  // IntersectionObserver с rootMargin: в cross-origin iframe rootMargin игнорируется
  // (W3C Intersection Observer §2.2) — QA П2-3.
  let active: SectionId | null = null;
  const pickSection = () => {
    const mid = window.innerHeight / 2;
    let id: SectionId | null = null;
    for (const s of sections) {
      const r = s.element.getBoundingClientRect();
      if (r.top <= mid && r.bottom > mid) {
        id = s.id;
        break;
      }
      // Выше середины уже прошли: запомнить последнюю (середина в промежутке между секциями).
      if (r.bottom <= mid) id = s.id;
    }
    id ??= sections[0]?.id ?? null;
    if (id && id !== active) {
      active = id;
      handle.setSection(id);
    }
  };

  // Прогресс прокрутки — не чаще раза за кадр (Lenis двигает нативный scroll).
  let queued = false;
  const onScroll = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      handle.setProgress(max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0);
      pickSection();
    });
  };
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onScroll, { passive: true });
  onScroll();
  document.addEventListener('visibilitychange', () =>
    handle.setVisible?.(document.visibilityState === 'visible'),
  );
}
