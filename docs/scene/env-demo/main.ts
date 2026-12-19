/**
 * Демо сцены для команды: настоящая сцена (src/scene) — фон (пресеты, по
 * умолчанию stratosphere «день → ночь → рассвет»), дрон, заполняющий зону
 * героя, и 7 глав-витрин проектов (showProject, якоря scene:hotspots,
 * «Разобрать»). ?env=… — пресет, ?debug=fps — HUD, ?quality=low|mid|high —
 * профиль качества. Сборка: node docs/scene/env-demo/build.mjs.
 */
import droneConfig from '../../../content/drone.config.json';
import manifest from '../../../assets/models/projects/manifest.json';
import { initScene, type SceneHandleExt } from '../../../src/scene/index.ts';
import type { HotspotsFrame, SceneSection, ShowcaseProject } from '../../../src/scene-api.ts';
import type { SectionId } from '../../../src/content/schema.ts';

const root = document.getElementById('scene-root') as HTMLElement;
const params = new URLSearchParams(location.search);
const initial = params.get('env') ?? 'stratosphere';
root.dataset.env = initial;

/* ---------- главы-витрины: 7 проектов главной (порядок UX) ---------- */
const ORDER = [
  'flight-controller-pixhawk',
  'fingerprint-login',
  'card-access',
  'ter-1',
  'bsync-k1921vg015',
  'esp32-examples',
  'ecsimulator',
];
const glbUrls = import.meta.glob<string>('/assets/models/projects/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
});
type Entry = {
  file: string;
  lite?: { file: string };
  hotspots: { node: string; label: { ru: string } }[];
  alt: { ru: string };
};
const projects = (manifest as unknown as { projects: Record<string, Entry> }).projects;
const showcase: (ShowcaseProject & { modelLite?: string })[] = ORDER.filter((k) => projects[k]).map((k) => {
  const e = projects[k] as Entry;
  return {
    id: k,
    model: glbUrls[`/assets/models/projects/${e.file}`] ?? '',
    modelLite: e.lite ? glbUrls[`/assets/models/projects/${e.lite.file}`] : undefined,
    manifestKey: k,
    hotspots: e.hotspots.map((h) => h.node.replace(/^hotspot_/, '')),
    poster: { assembled: '', exploded: null },
    temporary: true,
  };
});
const labels = new Map<string, string>();
for (const k of ORDER)
  for (const h of projects[k]?.hotspots ?? []) labels.set(`${k}:${h.node.replace(/^hotspot_/, '')}`, h.label.ru);

const chaptersEl = document.getElementById('chapters');
if (chaptersEl)
  chaptersEl.innerHTML = showcase
    .map(
      (p, i) => `<article class="chapter" data-chapter="${p.id}">
  <div class="chapter__frame" data-chapter-frame>
    <div class="chapter__model" data-scene-showcase></div>
    <div class="chapter__text">
      <div class="chapter__tag">[ ${String(i + 1).padStart(2, '0')} / ${String(showcase.length).padStart(2, '0')} ] · условная модель</div>
      <h2 class="chapter__title">${p.id}</h2>
      <p class="chapter__line">${projects[p.id]?.alt.ru ?? ''}</p>
      <button type="button" class="chapter__btn" data-explode="${p.id}" aria-pressed="false">Разобрать</button>
    </div>
  </div>
</article>`,
    )
    .join('');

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

/* ---------- якоря: DOM-подписи по кадру scene:hotspots ---------- */
const layer = document.querySelector<HTMLElement>('.hotspots');
const pool = new Map<string, HTMLElement>();
function drawHotspots(f: HotspotsFrame): void {
  if (!layer) return;
  const seen = new Set<string>();
  for (const p of f.points) {
    const key = `${f.project}:${p.id}`;
    seen.add(key);
    let el = pool.get(key);
    if (!el) {
      el = document.createElement('span');
      el.className = 'hotspot';
      el.textContent = labels.get(key) ?? p.id;
      layer.appendChild(el);
      pool.set(key, el);
    }
    el.style.left = `${p.x}px`;
    el.style.top = `${p.y}px`;
    el.style.opacity = String(p.opacity);
  }
  for (const [k, el] of pool)
    if (!seen.has(k)) {
      el.remove();
      pool.delete(k);
    }
}

Promise.resolve(
  initScene(root, droneConfig, sections, {
    lang: 'ru',
    basePath: './',
    signal: ac.signal,
    showcase,
    showcaseManifest: manifest,
  }),
)
  .then((h) => {
    const handle = h as SceneHandleExt;
    handle.setMotionPaused(false);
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
    // «Разобрать / Собрать» — ручной взрыв (повторное нажатие — снова по прокрутке).
    document.querySelectorAll<HTMLButtonElement>('[data-explode]').forEach((b) =>
      b.addEventListener('click', () => {
        const on = b.getAttribute('aria-pressed') !== 'true';
        b.setAttribute('aria-pressed', String(on));
        b.textContent = on ? 'Собрать' : 'Разобрать';
        handle.setExploded(b.dataset.explode as string, on ? true : null);
      }),
    );
    handle.onHotspots(drawHotspots);
    // Глава под линией экрана: sticky-кадр 100vh внутри статьи 130vh → прогресс 0…1.
    const chapters = Array.from(document.querySelectorAll<HTMLElement>('[data-chapter]'));
    let lastKey = '';
    const onScroll = () => {
      const vh = window.innerHeight;
      let id: string | null = null;
      let p = 0;
      for (const c of chapters) {
        const r = c.getBoundingClientRect();
        if (r.top <= vh && r.bottom >= 0) {
          // Вход снизу → 0, уход вверх → 1: путь = высота статьи + экран.
          const t = (vh - r.top) / (r.height + vh);
          if (t > 0 && t < 1) {
            id = c.dataset.chapter as string;
            p = t;
            break;
          }
        }
      }
      const key = `${id}:${p.toFixed(4)}`;
      if (key === lastKey) return;
      lastKey = key;
      handle.showProject(id, p);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    // Активная секция (для режима без движения: перестановка дрона).
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting) handle.setSection((e.target as HTMLElement).dataset.section as SectionId);
      },
      { rootMargin: '-45% 0px -45% 0px' },
    );
    sections.forEach((s) => io.observe(s.element));
    if (stats) stats.textContent = `дрон: ${handle.modelKind} · фон: ${handle.environment ?? 'нет'} · качество: ${handle.quality}`;
  })
  .catch((err: unknown) => {
    console.error(err);
    if (stats) stats.textContent = 'WebGL не запустился — виден CSS-фолбэк';
  });
