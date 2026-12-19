# Запрос владельцу: скачать модель дрона самолётного типа (ТЗ §13)

> **2026-12-19, версия 4.** Пока владелец не выбрал модель, на сайте собственная модель VTOL (`drone.glb`, генератор `src/build-vtol.mjs`, см. README §0). Скачивание ниже — только если владелец предпочтёт готовую модель; тогда собственная остаётся запасной.

Статус: **ждёт решения владельца. Ничего не скачано.**
Подготовил: 3D-дизайнер (роль 5), 2026-12-18. Обновлено по замечаниям на КТ2.

> **«Quadrocopter 2» (yanix) — отменена владельцем** (КТ2, 2026-12-19: «поменяем дрона на самолётный тип»). Скачивать её не нужно. Запасная «Quadcopter drone» (Annelida) тоже снята.

Sketchfab отдаёт файлы только после входа в аккаунт. Входить в чужие аккаунты агентам нельзя, поэтому скачать придётся вам. Достаточно одного архива — основного; запасной нужен, только если основной не подойдёт.

## Вопрос владельцу (одной строкой)

Скачаете с Sketchfab (кнопка «Download 3D Model» → glTF) основную модель — VTOL-самолёт с 4 подъёмными винтами, белый, без надписей, CC BY 4.0: https://sketchfab.com/3d-models/doosan-hydrogen-powered-vtol-drone-747fb98f64794cdd96486debaf20a02c — и согласны, что на странице «Авторы и лицензии» будет её название с маркой Doosan (с пометкой «не связана с производителем»)? Если нет — запасная: https://sketchfab.com/3d-models/drone-airplane-e286d8a4351847bbba7b239685c8597a

## 1. Основная — «Doosan Hydrogen Powered VTOL Drone»

| Поле | Значение |
|---|---|
| Страница | https://sketchfab.com/3d-models/doosan-hydrogen-powered-vtol-drone-747fb98f64794cdd96486debaf20a02c |
| Автор | AnthroBird (https://sketchfab.com/AnthroBird) |
| Лицензия | CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/ (указана на странице модели, проверено 2026-12-18; API Sketchfab: «CC Attribution») |
| Что скачать | «Download 3D Model» → формат **glTF** (автоконвертация Sketchfab) |
| Имя файла | Sketchfab называет архив по модели — [УТОЧНИТЬ в окне скачивания]. У нас: `assets/models/source/doosan-vtol_gltf.zip` (исходник, в сборку не идёт) |
| Размер | Без входа API размер архива не отдаёт — [УТОЧНИТЬ в окне скачивания]; оценка по числу вершин ≈ 5–9 МБ |
| Геометрия | 281 600 треугольников, 140 720 вершин; 4 материала, **0 текстур**; анимаций нет (API Sketchfab) |
| Как выглядит | Превью 1920×1080 (вид спереди): белый фюзеляж, высокое тонкое крыло, две балки, Λ-оперение между балками, 4 двухлопастных подъёмных винта, полозья. Текстур нет — надписей и логотипов на модели нет. Маршевый винт спереди не виден (вероятно, толкающий сзади) — проверить после скачивания |
| Обработка | Упрощение до ≈ 40k треугольников, сжатие meshopt, свои материалы; итог оценочно ≤ 1 МБ |
| Риск | В названии — марка производителя реального изделия (Doosan). На сайте название появится только в атрибуции |

Атрибуция (обязательна по CC BY 4.0: автор, название, ссылка на источник, ссылка на лицензию, пометка об изменениях):

> RU: «Doosan Hydrogen Powered VTOL Drone» — автор AnthroBird, Sketchfab (https://sketchfab.com/3d-models/doosan-hydrogen-powered-vtol-drone-747fb98f64794cdd96486debaf20a02c), лицензия CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Изменено: упрощение и сжатие геометрии, материалы. Модель не связана с производителем и не одобрена им.
>
> EN: "Doosan Hydrogen Powered VTOL Drone" by AnthroBird, Sketchfab (https://sketchfab.com/3d-models/doosan-hydrogen-powered-vtol-drone-747fb98f64794cdd96486debaf20a02c), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Modified: geometry simplification and compression, materials. Not affiliated with or endorsed by the manufacturer.

## 2. Запасная — «Drone airplane»

| Поле | Значение |
|---|---|
| Страница | https://sketchfab.com/3d-models/drone-airplane-e286d8a4351847bbba7b239685c8597a |
| Автор | newbietomar753 (https://sketchfab.com/newbietomar753) |
| Лицензия | CC BY 4.0 — https://creativecommons.org/licenses/by/4.0/ (страница модели, проверено 2026-12-18) |
| Что скачать | «Download 3D Model» → **glTF** |
| Имя файла | [УТОЧНИТЬ в окне скачивания]; у нас — `assets/models/source/drone-airplane_gltf.zip` |
| Размер | [УТОЧНИТЬ в окне скачивания] |
| Геометрия | 31 942 треугольника, 15 958 вершин; 1 материал, 0 текстур; анимаций нет (API Sketchfab) |
| Как выглядит | Превью (вид спереди): белый высокоплан с Т-образным оперением, на концах крыла гондолы с трёхлопастными поворотными винтами (схема tiltrotor, а не 4 + 1), мелкие детали под фюзеляжем |

Атрибуция:

> RU: «Drone airplane» — автор newbietomar753, Sketchfab (https://sketchfab.com/3d-models/drone-airplane-e286d8a4351847bbba7b239685c8597a), лицензия CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Изменено: сжатие геометрии, материалы.
>
> EN: "Drone airplane" by newbietomar753, Sketchfab (https://sketchfab.com/3d-models/drone-airplane-e286d8a4351847bbba7b239685c8597a), licensed under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Modified: geometry compression, materials.

## Пока модели нет

Сцена показывает процедурную заглушку самолётного типа (`drone.config.json → fallback.procedural`, описание — README.md §4) с подписью «модель временная».
