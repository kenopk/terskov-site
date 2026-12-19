/**
 * Страница постеров (запускает full-stack в браузере с WebGL):
 *   node docs/scene/poster-tool/build.mjs --dev → /docs/scene/poster-tool/index.html
 * Рисует все постеры src/scene/poster.ts и даёт скачать их по одному.
 * Имена файлов: <slug>-assembled.webp, <slug>-exploded.webp,
 * drone-hero-<w>x<h>.webp (прозрачный), drone-hero-sky-<w>x<h>.webp (с небом).
 */
import droneConfig from '../../../content/drone.config.json';
import manifest from '../../../assets/models/projects/manifest.json';
import { renderDronePoster, renderProjectPoster } from '../../../src/scene/poster.ts';

const glbUrls = import.meta.glob<string>('/assets/models/projects/*.glb', {
  query: '?url',
  import: 'default',
  eager: true,
});
const projects = (manifest as unknown as { projects: Record<string, { file: string }> }).projects;
const grid = document.getElementById('grid') as HTMLElement;
const status = document.getElementById('status') as HTMLOutputElement;
const run = document.getElementById('run') as HTMLButtonElement;

function add(url: string, name: string): void {
  const fig = document.createElement('figure');
  const img = document.createElement('img');
  img.src = url;
  img.alt = name;
  const cap = document.createElement('figcaption');
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.textContent = name;
  cap.appendChild(a);
  fig.append(img, cap);
  grid.appendChild(fig);
}

run.addEventListener('click', async () => {
  run.disabled = true;
  grid.textContent = '';
  const jobs: { name: string; make: () => Promise<string> }[] = [];
  for (const [w, h, sky] of [
    [1920, 1080, false],
    [1920, 1080, true],
    [780, 1688, true],
  ] as const) {
    const phone = w < h;
    jobs.push({
      name: `drone-hero${sky ? '-sky' : ''}-${w}x${h}.webp`,
      make: () =>
        renderDronePoster({
          droneConfig,
          width: w,
          height: h,
          withSky: sky,
          zone: phone ? { x0: 0.05, x1: 0.95, y0: 0.09, y1: 0.37 } : undefined,
        }),
    });
  }
  for (const [key, e] of Object.entries(projects)) {
    const url = glbUrls[`/assets/models/projects/${e.file}`];
    if (!url) continue;
    for (const state of ['assembled', 'exploded'] as const)
      jobs.push({
        name: `${key}-${state}.webp`,
        make: () => renderProjectPoster({ url, manifest, manifestKey: key, state }),
      });
  }
  let done = 0;
  for (const j of jobs) {
    status.textContent = `${done} / ${jobs.length}: ${j.name}`;
    try {
      add(await j.make(), j.name);
    } catch (err) {
      console.error(j.name, err);
    }
    done++;
  }
  status.textContent = `Готово: ${done} / ${jobs.length}`;
  run.disabled = false;
});
