// @ts-check
import { defineConfig } from 'vite';
import { resolveSite } from './scripts/site-url.mjs';
import { devPrerender } from './scripts/vite-dev-prerender.mjs';
import { tokensPlugin } from './scripts/tokens.mjs';

const site = resolveSite();

export default defineConfig({
  base: site.basePath,
  appType: 'mpa', // preview отдаёт dist/<путь>/index.html; dev-страницы отдаёт devPrerender
  publicDir: false,
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: '_app',
    manifest: true,
    target: 'es2022',
    // Лицензионные комментарии (/*! … @license) сохраняем: GSAP Standard License запрещает их удалять.
    rolldownOptions: { input: 'src/main.ts', output: { comments: { legal: true } } },
  },
  // Ссылки из CSS (шрифты) — относительные: CSS и шрифт лежат рядом в _app/, такой
  // файл работает при любом base (Pages, свой домен, предпросмотр, /lab/).
  experimental: {
    renderBuiltUrl: (_file, { hostType }) => (hostType === 'css' ? { relative: true } : undefined),
  },
  plugins: [tokensPlugin(), devPrerender(site)],
});
