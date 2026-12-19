// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/** Глобальные имена браузера, которые встречаются в коде сайта, досок и прототипов. */
const browser = Object.fromEntries(
  [
    'window',
    'document',
    'navigator',
    'location',
    'history',
    'localStorage',
    'sessionStorage',
    'screen',
    'matchMedia',
    'requestAnimationFrame',
    'cancelAnimationFrame',
    'setTimeout',
    'clearTimeout',
    'setInterval',
    'clearInterval',
    'performance',
    'devicePixelRatio',
    'addEventListener',
    'removeEventListener',
    'getComputedStyle',
    'IntersectionObserver',
    'ResizeObserver',
    'MutationObserver',
    'CustomEvent',
    'Event',
    'URL',
    'URLSearchParams',
    'Image',
    'HTMLElement',
    'HTMLCanvasElement',
    'console',
    'fetch',
    'innerWidth',
    'innerHeight',
    'scrollY',
  ].map((n) => [n, 'readonly']),
);
/** Глобальные имена node для скриптов сборки и тестов. */
const node = { process: 'readonly', console: 'readonly', URL: 'readonly', Buffer: 'readonly' };

export default tseslint.config(
  {
    ignores: [
      'dist/',
      'node_modules/',
      'assets/',
      'coverage/',
      // Чужой и собранный код: копии библиотек и бандлы (лицензии сохранены как есть).
      '**/vendor/**',
      '**/bundle/**',
      '**/build/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: [
      'scripts/**/*.mjs',
      'tests/**/*.mjs',
      'docs/**/tools/**/*.mjs',
      'vite.config.js',
      'eslint.config.mjs',
    ],
    languageOptions: { globals: node },
  },
  {
    // Инструменты дизайнеров объявляют глобальные имена комментарием /* global … */.
    files: ['docs/**/tools/**/*.mjs'],
    rules: { 'no-redeclare': ['error', { builtinGlobals: false }] },
  },
  {
    files: ['src/**/*.ts'],
    languageOptions: { globals: browser },
  },
  {
    // Доски дизайнеров и прототипы motion: браузерный код вне сборки сайта.
    // Это эскизы, не код сайта: мелочи — предупреждения, а не ошибки проверки.
    files: ['docs/**/*.js', 'docs/**/*.ts'],
    languageOptions: { globals: browser },
    rules: {
      '@typescript-eslint/no-unused-vars': 'warn',
      '@typescript-eslint/no-unused-expressions': 'warn',
    },
  },
);
