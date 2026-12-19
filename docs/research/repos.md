# Репозитории владельца — проверка (2026-12-18)

Источники:
- Список репозиториев: https://github.com/kenopk?tab=repositories (облачный браузер; счётчик «Repositories 10»).
- Метаданные части репозиториев: api.github.com через WebFetch.

Ограничения проверки:
- `gh api` для этих репозиториев недоступен (сессия привязана к своим репозиториям).
- По ESP-IDF_dht11, SSD1306_display и содержимому ECSimulator api.github.com вернул ошибку. Для них существование и язык подтверждены только по списку в профиле.

Личные данные из профиля (место, организация и т. п.) сюда не переносятся по правилам задачи.

| # | Репозиторий | Язык (GitHub) | Создан / обновлён | Описание | Что внутри (видел) | Лицензия | Вывод для сайта |
|---|---|---|---|---|---|---|---|
| 1 | [rfid_door](https://github.com/kenopk/rfid_door) | C++ (≈75% C++, ≈25% C) | 2026-12-16 / 2026-12-16 | нет | 1 коммит «initial commit: rfid_door driver». `main/main.cpp` — собственный драйвер MFRC522 (RC522) по SPI на ESP32, ESP-IDF/C++. Этап 1: reset, SPI, чтение и запись регистров. Этап 2: антенна + REQA. В коде есть антиколлизия CL1 / чтение UID. В планах: ATQA, UID, база карт в NVS, мотор, сенсор касания | нет | Проект «Доступ по карте», статус «в разработке» |
| 2 | [fingerprint_module_C1B92150](https://github.com/kenopk/fingerprint_module_C1B92150) | C (≈65% C, ≈33% C++) | 2026-11-23 / 2026-11-24 | нет | 2 коммита: транспорт UART `fp_serial` (init, TX, RX, reset_buffer, speed, контракт RX) | нет | «Вход по отпечатку», «в разработке» |
| 3 | [ECSimulator](https://github.com/kenopk/ECSimulator) | C++ | 2026-07-04 / 2026-10-20 | «Электронный симулятор схем на Qt» | — | нет | Проект-симулятор на Qt, описание совпадает |
| 4 | [ESP-idf_button](https://github.com/kenopk/ESP-idf_button) | C++ | 2026-11-01 / 2026-11-01 | нет | `.devcontainer`, `.vscode`, `docs`, `main`, `CMakeLists.txt` — проект ESP-IDF | нет | Учебные ESP-IDF |
| 5 | [ESP-IDF_dht11](https://github.com/kenopk/ESP-IDF_dht11) | C++ | — / 1 ноября 2026 (по списку) | — | не открывался (ошибка API) | не проверено | Учебные ESP-IDF |
| 6 | [sd_card_reader](https://github.com/kenopk/sd_card_reader) | CMake | 2026-10-10 / 2026-10-10 | нет | `.devcontainer`, `.vscode`, `main`, `CMakeLists.txt`, `main.cpp` — структура ESP-IDF | нет | Учебные ESP-IDF |
| 7 | [SSD1306_display](https://github.com/kenopk/SSD1306_display) | C | — / 10 октября 2026 (по списку) | — | не открывался (ошибка API) | не проверено | Дисплеи |
| 8 | [7735_display_with_esp32_with_eTFT_SPIh_](https://github.com/kenopk/7735_display_with_esp32_with_eTFT_SPIh_) | C++ | 2025-04-08 / 2025-04-08 | нет | `README.md` (только заголовок), `TFT_eSPI-master.zip`, `tft/` | нет | **Arduino + TFT_eSPI, НЕ ESP-IDF** |
| 9 | [7735_display_with_esp32_with_Adafruit](https://github.com/kenopk/7735_display_with_esp32_with_Adafruit) | C | 2025-03-09 / 2025-04-08 | нет | Библиотеки Adafruit_BusIO, Adafruit_GFX, Adafruit_ST7735_and_ST7789, скетчи `graphicstest`, `sketch_mar10a`, README про ST7735 1.77" 160×128 + ESP32 dev board | нет | **Arduino-скетч, НЕ ESP-IDF**. В репозитории лежит чужой библиотечный код |
| 10 | [kenopk](https://github.com/kenopk/kenopk) | — | 2026-10-15 / 2026-10-15 | — | профильный README | нет | Не показывать как проект |

Итог: **все 10 репозиториев существуют и публичны.** Ни в одном нет файла лицензии.

## Расхождения с ТЗ (важно для «Контента»)

1. **Дисплеи ST7735 — это Arduino, а не ESP-IDF.** Оба репозитория `7735_*` используют Arduino-библиотеки (TFT_eSPI, Adafruit). В групповом проекте «дисплеи» писать «ESP32», а не «ESP-IDF». ESP-IDF честно указывать только для rfid_door, ESP-idf_button и sd_card_reader. По dht11 судим только по названию.
2. **Чужой код в репозиториях.** В `7735_*_Adafruit` лежат библиотеки Adafruit, в `*_eTFT_*` — архив TFT_eSPI. Если показываем эти репозитории, подписывать как «учебный пример с библиотеками Adafruit / TFT_eSPI», а не как собственный драйвер.
3. **Нет лицензий.** Это нормально для портфолио, но ссылаться можно только как на «исходники для просмотра».

## GitFlic

- Открыто: https://gitflic.ru/user/kenopk (облачный браузер).
- Один публичный проект: [kenopk/kenopk](https://gitflic.ru/project/kenopk/kenopk), язык C, обновлён «3 недели назад».
- **Риск:** README профиля утверждает, что платы «собраны», а визитка — «рабочая демо-плата». Это противоречит правилу ТЗ («платы — в разработке»). Формулировки GitFlic на сайт **не переносить**. Владельцу стоит выровнять README, иначе рекрутер увидит противоречие.
- Прочие личные сведения с GitFlic в отчёт не переносятся.
