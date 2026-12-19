# Временные 3D-витрины проектов

Модели-иллюстрации «временная модель / temporary model»: построены кодом (three.js в node → GLB), без текстур, надписей, номеров и логотипов. Это не чертежи изделий: формы, размеры, число выводов и расстановка условные. Когда владелец пришлёт свои 3D-файлы (экспорт EasyEDA, корпуса КОМПАС-3D), их заменяют по тому же контракту.

Группы: 3D-5А — 7 проектов главной (генераторы `assets/models/src/projects/<slug>.mjs`), 3D-5Б — 4 проекта «Все проекты» (их же папка, `kit-5b.mjs`).

## Сборка и проверка

```
node assets/models/src/projects/<slug>.mjs               # 4 GLB группы Б (+ <slug>-lite.glb)
node assets/models/src/projects/check-projects-5b.mjs --manifest   # проверка Б → manifest-5b.json
node assets/models/src/projects/build-all.mjs            # 7 GLB группы А (+ lite) + manifest.json (+ записи Б)
node assets/models/src/projects/build-all.mjs --only ter-1
node assets/models/src/projects/posters.mjs [slug …]     # постеры poster/*.webp + поля poster/lite/previews в manifest
node assets/models/src/projects/check.mjs [slug …]        # проверка всех записей manifest.json (GLB, lite, постеры, подписи)
node assets/models/src/projects/check-front.mjs [slug …]  # pose_passport со стороны +Z, якоря в кадре и не закрыты
node assets/models/src/projects/views.mjs <slug> 160      # отладочный ракурс (160° — тыл) → /tmp/v-<slug>-160.webp
```

Порядок полной пересборки: группа Б → check-projects-5b --manifest → build-all → posters (≈ 4 мин).

Только `three` из node_modules, node ≥ 22; превью — ImageMagick `convert`.

## Контракт (согласован на доске 3D-5А/5Б и UX, docs/ux/showcase.md §1.6)

- Единицы: 1 ед. = 10 см (мм × 0,01); центр габарита собранной модели — (0,0,0); верх +Y; «лицо» к камере +Z. Сцена всё равно нормализует по сфере.
- Взрыв-схема: любой узел с `extras.explode = [dx,dy,dz]` (в ед. модели, в системе родителя); `extras.hideOnExplode` — спрятать при разборе (провода, эффекты). Клип `explode` (0→1 с) делает то же — запасной путь.
- Свой клип у каждой модели (`signatureClip` в manifest): tilt, scan, tap, chip_focus, flash, sd_insert, assemble. Анимируются только группы, не мешы.
- Якоря `hotspot_<id>` (≤ 4, id стабильные) стоят на лицевой стороне: из `pose_passport` в кадре и не закрыты (`check-front.mjs`). `extras.label {ru,en}` — запасная подпись, и только подтверждённая копирайтером: экспортёры берут её из `docs/copy/showcase.json` (`lib/labels.mjs`); у якоря с `_check` (не подтверждено / «лучше скрыть») подписи в GLB и manifest нет.
- `pose_passport` — пустой узел «паспортного» ракурса: камера three в нём смотрит вдоль −Z, `extras.fov`.
- Эффекты `fx_*` (`extras.fx`) — кольца поля, узор скана, импульсы данных, интерфейс экрана; в режиме soft можно гасить/не анимировать.
- Материалы PBR (общие имена, `src/projects/lib/materials.mjs`): `pcb_mask_*`, `pcb_trace_*`, `fr4_edge`, `pad_enig`, `solder_tin`, `silk_white`, `ic_epoxy`, `ic_mark`, `metal_*`, `plastic_*`, `ceramic_mlcc`, `sensor_face`, `screen_*`; прозрачные `glass_*`, `fx_*` (BLEND, depthWrite false — сцене проверить порядок); светящиеся `led_*`, `screen_glow*`, `fx_*` (KHR_materials_emissive_strength ≤ 3). Света в GLB нет.
- Отделка (`lib/finish.mjs`, вызывается в обоих экспортёрах): материалы под тёмную сцену и студийный свет — маска: сатин + лак (clearcoat 1 / 0,05, зеркальный блик), дорожки под тем же лаком, ENIG #F4C672 (металл, 0,2), медь, олово и сталь — металл с узким бликом, стекло — MeshPhysical (ior 1,5, лак), тёмные неметаллы — не ниже 0,025 линейного альбедо, металлы — не ниже 0,12, графитовые пластики ≈ 0,12 (отчёт QA 3, П2-5: считыватель и монитор были «чёрными»), белые ≤ 0,72, эмиссия ×1,25 (≤ 4). Фаски: плата (0,18 мм), корпуса микросхем, разъёмы, крышки — `slab(… bevel)` / `RoundedBoxGeometry`.
- Облегчённый вариант `<slug>-lite.glb` (телефон): ≤ 14 тыс. и ≈ 60 % треугольников полной; те же узлы, extras, клипы, материалы; геометрия кластеризована (сетка + корзина нормали ≈ 30°, острые рёбра сохраняются). Сцене: на телефоне брать `lite.file`.
- Сжатие: KHR_mesh_quantization (позиции int16, нормали int8, деквантование в TRS листового узла) — GLTFLoader читает без декодеров, вес ≈ ×0,6.

## manifest.json

`projects.<slug>`: `file`, `bytes`, `triangles`, `size`, `group`, `temporary`, `caption {ru,en}`, `alt {ru,en}`, `camera {azimuthDeg (от +Z к +X), elevationDeg, distance (в радиусах описанной сферы), fovDeg, target}`, `posePassport`, `turntable`, `explode [{node, offset}]`, `hideOnExplode`, `fx`, `hotspots [{node, label}]`, `clips [{name, duration}]`, `signatureClip`, `lite {file, bytes, triangles}`, `poster {assembled, exploded, width, height, bytes}`, `previews` (= пути постеров, читает страница), `generator`.

## Постеры (режим без WebGL)

`poster/<slug>.webp` и `poster/<slug>-exploded.webp` — 1200×800, ≤ 60 КБ (сейчас 16–43 КБ). Программный растеризатор `lib/poster.mjs`: отложенное затенение, GGX + лак вторым слоем, отражения окружения с размытием по шероховатости, карта теней ключевого света, контактная тень на «полу», свечение эмиссии, ACES. Свет и фон — направление Б (тёмная сцена гибрида): ключ #F2F6FF сверху-слева-спереди, контровой #9FD8FF снизу-сзади, полусфера #6F8FC0/#05070D, полоса горизонта #9FD8FF, полоса-софтбокс за объектом (блик на лаке маски), фон #0A1426 → #1B2C4A → #070F1E. Объект вписан на 74 % (разбор — 78 %) кадра. Это статичная картинка, не снимок сцены сайта; в браузере модели не проверены.

Прежние светлые «CAD»-превью (`preview/`, `lib/preview.mjs`) удалены из витрины; `build-all.mjs --preview` по-прежнему их строит для отладки формы.
