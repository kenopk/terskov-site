# Библиотеки — версии и лицензии (проверено 2026-12-18)

Источник версий: npm registry `https://registry.npmjs.org/<pkg>/latest` и `https://registry.npmjs.org/<pkg>` (поле `time`), запросы через curl. Ничего не устанавливалось.

| Пакет | Последняя версия | Дата публикации | Лицензия (npm `license`) | Зависимости | Примечание |
|---|---|---|---|---|---|
| gsap | **3.15.1** | 2026-11-04 | «Standard 'no charge' license: https://gsap.com/standard-license» — **не OSI** | нет | ScrollTrigger и SplitText входят в пакет `gsap` (`exports: ./*`, `./dist/*`) |
| three | **0.187.0** | 2026-10-30 | MIT | нет | DRACOLoader / meshopt-декодер в `three/examples/jsm` — у декодеров свои лицензии, сверить при сборке |
| lenis | **1.3.32** | 2026-12-18 | MIT | нет | peer только для react/vue/nuxt-обёрток, нам не нужны |
| vite | **8.4.4** | 2026-12-15 | MIT | postcss, rolldown, picomatch, tinyglobby, lightningcss | `engines.node: ^20.19.0 \|\| >=22.12.0`; в окружении Node v22.24.0 — подходит |
| zod | **4.6.7** | 2026-10-12 | MIT | нет | API v4 (`z.object`…); импорт `zod` или `zod/v4` — уточнить в документации при реализации |

Домашние страницы из npm: https://gsap.com, https://threejs.org/, https://github.com/darkroomengineering/lenis, https://vite.dev, https://zod.dev.

## GSAP — лицензия подробно

Источник: https://gsap.com/standard-license (WebFetch). Действует с 30.04.2025, изменена 30.05.2025, © Webflow.

- **Коммерческое использование разрешено** бесплатно: «Commercial usage is covered under the standard license».
- **Все плагины бесплатны**, включая бывшие платные: «All of GSAP including the plugins that were formerly 'members-only' like SplitText and MorphSVG can be used in commercial projects at no charge». ScrollTrigger по имени в тексте не назван, но «GSAP Products» определены как библиотека «and related plugins, tools, or extensions».
- **Ограничение Webflow (Prohibited Uses):** нельзя без письменного согласия использовать GSAP в «tools that allow users to build visual animations without code», которые помогают создать решение, конкурирующее с «Webflow's visual animation building capabilities».
  - **Наш сайт-резюме под ограничение не подпадает:** это сайт, а не no-code конструктор анимаций.
  - Нельзя превращать проект в публичный визуальный редактор анимаций.
- **Атрибуция не требуется**, но нельзя удалять или менять уведомления и брендинг в файлах GSAP (не вырезать лицензионные комментарии при сборке).
- Webflow может менять условия и отозвать лицензию при нарушении.
- Пакет — не open-source в смысле OSI. В `licenses.md` указывать «GSAP Standard License», а не MIT.

## Рекомендации

- В `package.json` закрепить точные версии: `gsap@3.15.1`, `three@0.187.0`, `lenis@1.3.32`, `vite@8.4.4`, `zod@4.6.7`, плюс lock-файл.
- `three` выходит часто, и API в `examples/jsm` меняется. Не обновлять без проверки.
- Для Draco нужен декодер (wasm/js) из `three/examples/jsm/libs/draco/` или CDN. Для meshopt — `three/examples/jsm/libs/meshopt_decoder.module.js`. Их лицензии не проверял, проверить по шапкам файлов после установки.
