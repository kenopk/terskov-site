/**
 * Демо фона для команды: настоящая сцена (src/scene) с дроном и окружением
 * на макете страницы из шести секций. Пресет — кнопками или ?env=… в адресе.
 * Сборка: node docs/scene/env-demo/build.mjs → docs/scene/env-demo/build/.
 */
import droneConfig from '../../../content/drone.config.json';
import { initScene, type SceneHandleExt } from '../../../src/scene/index.ts';
import type { SceneSection } from '../../../src/scene-api.ts';
import type { SectionId } from '../../../src/content/schema.ts';

const root = document.getElementById('scene-root') as HTMLElement;
const params = new URLSearchParams(location.search);
const initial = params.get('env') ?? 'stratosphere';
root.dataset.env = initial;

const sections: SceneSection[] = Array.from(
  document.querySelectorAll<HTMLElement>('[data-section]'),
).map((element) => ({
  id: element.dataset.section as SectionId,
  element,
  textSide: (element.dataset.textSide ?? 'left') as SceneSection['textSide'],
}));

const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>('[data-env]'));
const mark = (id: string) =>
  buttons.forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.env === id)));
mark(initial);

const stats = document.querySelector<HTMLOutputElement>('.bar__stats');
const ac = new AbortController();

Promise.resolve(initScene(root, droneConfig, sections, { lang: 'ru', basePath: './', signal: ac.signal }))
  .then((h) => {
    const handle = h as SceneHandleExt;
    if (stats) stats.textContent = `дрон: ${handle.modelKind}; фон: ${handle.environment ?? 'нет'}`;
    buttons.forEach((b) =>
      b.addEventListener('click', () => {
        const id = b.dataset.env as string;
        handle.setEnvironment(id);
        mark(id);
        params.set('env', id);
        history.replaceState(null, '', `?${params}`);
      }),
    );
    const pause = document.querySelector<HTMLButtonElement>('.bar__pause');
    pause?.addEventListener('click', () => {
      const on = pause.getAttribute('aria-pressed') !== 'true';
      pause.setAttribute('aria-pressed', String(on));
      handle.setMotionPaused(on);
    });
    // Активная секция (для режима без движения: перестановка дрона).
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) handle.setSection((e.target as HTMLElement).dataset.section as SectionId);
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    sections.forEach((s) => io.observe(s.element));
    // Частота кадров страницы (rAF), раз в секунду.
    let frames = 0;
    let t0 = performance.now();
    const tick = (t: number) => {
      frames++;
      if (t - t0 >= 1000 && stats) {
        stats.textContent = `${Math.round((frames * 1000) / (t - t0))} к/с · дрон: ${handle.modelKind} · фон: ${handle.environment ?? 'нет'}`;
        frames = 0;
        t0 = t;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  })
  .catch((err: unknown) => {
    console.error(err);
    if (stats) stats.textContent = 'WebGL не запустился — виден CSS-фолбэк';
  });
