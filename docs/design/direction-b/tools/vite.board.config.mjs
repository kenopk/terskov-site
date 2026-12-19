// Сборка доски в один классический скрипт (IIFE), чтобы index.html открывался двойным щелчком (file://)
// и в хостинге артефактов. Запуск из корня репозитория:
//   npx vite build --config docs/design/direction-b/tools/vite.board.config.mjs
import { fileURLToPath } from 'node:url';
const here = (p) => fileURLToPath(new URL(p, import.meta.url));
export default {
  configFile: false,
  logLevel: 'warn',
  build: {
    outDir: here('../board/bundle'),
    emptyOutDir: true,
    minify: true,
    lib: { entry: here('../board/board.js'), formats: ['iife'], name: 'BoardB', fileName: () => 'board.bundle.js' },
  },
};
