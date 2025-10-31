# BackTest API Coverage Analysis

Набор скриптов для анализа покрытия API из Playwright-трасс с использованием swagger-coverage.

Папка `count/` содержит только скрипты и утилиты. Скопируйте её в корень вашего проекта; все артефакты (trace из Playwright, конфигурация и результаты) хранятся в вашем проекте вне `count/`.

## 🔧 Настройка путей

### Конфигурация в `swagger-coverage-config.json`:

```json
{
  "traceDir": "../../test-results",           // ← Путь к trace файлам Playwright
  "outputDir": "swagger-coverage-output",     // ← Папка для результатов
  "format": "openapi3",                       // ← Формат: swagger2 или openapi3
  "outputFormat": "json"                      // ← Расширение: json или yaml
}
```

### Основные пути для настройки:

| Параметр | Описание | Пример |
|----------|----------|---------|
| `traceDir` | Папка с trace.zip файлами | `"../../test-results"` |
| `outputDir` | Папка для результатов | `"swagger-coverage-output"` |
| `format` | Формат спецификации | `"openapi3"` или `"swagger2"` |
| `outputFormat` | Расширение файлов | `"json"` или `"yaml"` |

### Структура путей:
```
your-project/
├── count/                           # ← скопируйте эту папку из репо (только скрипты)
│   ├── extract-trace-data.js
│   └── convert-trace-to-swagger-config.js
├── test-results/                    # ← traceDir (trace файлы)
│   └── */trace.zip
```

Принцип использования: скопируйте нашу папку `count/` в корень вашего проекта; все артефакты (trace, конфигурация и результаты) живут в вашем проекте вне `count/`.

## ⚠️ Важно: Включение трассировки

**Перед запуском анализа покрытия убедитесь, что в `playwright.config.js` включена трассировка:**

```javascript
export default defineConfig({
  use: {
    trace: 'on',  // ← Обязательно включить!
  },
  // ... остальные настройки
});
```

**Без трассировки система не сможет извлечь HTTP запросы из тестов!**

## Запуск через конфигурацию (единственный способ)

```bash
# 1) Убедитесь, что Playwright пишет trace (trace: 'on') и есть папка с результатами
#    по умолчанию ищутся zip-файлы в ./test-results/**/trace.zip

# 2) Подготовьте конфигурацию в вашем проекте (например, ./swagger-coverage-config.json)
#    Пример конфигурации см. выше в разделе «Конфигурация в swagger-coverage-config.json»

# 3) Запустите конвертацию (конфиг должен быть в ./count/swagger-coverage-config.json)
#    Можно без аргумента — скрипт сам возьмёт конфиг из папки count
node ./count/convert-trace-to-swagger-config.js
#    Либо явно указать путь к конфигу в папке count
# node ./count/convert-trace-to-swagger-config.js ./count/swagger-coverage-config.json

# Результаты будут в outputDir, указанном в конфигурации (путь интерпретируется относительно файла конфига)
```

## 📋 Доступные команды

## Структура

```
coverage/
├── extract-trace-data.js              # Извлечение данных из trace
├── convert-trace-to-swagger-config.js # Конвертация с конфигурацией
├── swagger-coverage-config.json       # Конфигурация
├── testing-playground-spec.yaml       # OpenAPI спецификация
├── swagger-coverage-commandline-1.5.0/ # Java инструмент
└── swagger-coverage-output/           # Результаты анализа
```

## Конфигурация

Файл `swagger-coverage-config.json` настраивает:

- **traceDir**: Путь к trace файлам Playwright
- **outputDir**: Директория для результатов
- **format**: swagger2 или openapi3
- **maskSensitiveData**: Маскировка чувствительных данных
- **sensitiveFields**: Поля для маскировки

## Результаты

После выполнения `npm run coverage-full` создаются:

- **swagger-coverage-report.html** - HTML отчет
- **swagger-coverage-results.json** - JSON с детальными результатами
- **swagger-coverage-output/** - Данные для анализа


## 🚨 Диагностика проблем

### Проблема: "Trace файлы не найдены"
```bash
# Проверьте, что trace включен в playwright.config.js
grep "trace:" ../../playwright.config.js

# Должно быть: trace: 'on'
# НЕ: trace: 'on-first-retry'


## 📝 Быстрая настройка для нового проекта

### 1. Скопируйте папку со скриптами в ваш проект:
```bash
# Скопируйте папку count (содержит только скрипты/утилиты)
cp -r /path/to/repo/count /path/to/your-project/
```

### 2. Измените конфигурационный файл
- Откройте `./count/swagger-coverage-config.json`.
- Установите `traceDir` на `../test-results` (папка с trace.zip в корне проекта).
- При необходимости измените `outputDir` (по умолчанию `swagger-coverage-output`).

### 3. Запустите три скрипта:
```bash
# 1) Извлечь данные из trace (опционально, для диагностики)
node ./count/extract-trace-data.js

# 2) Конвертация trace → swagger-coverage записи (использует ./count/swagger-coverage-config.json)
node ./count/convert-trace-to-swagger-config.js

# 3) Генерация отчета по swagger-coverage (CLI из поставки)
./count/swagger-coverage-commandline-1.5.0/bin/swagger-coverage-commandline
#   Используйте в качестве источника директорию из outputDir конфигурации
#   (по умолчанию: ./count/swagger-coverage-output)
```

## 🔄 Интеграция с BackTest

Система автоматически:
1. Запускает тесты из `../../tests/`
2. Извлекает HTTP запросы из trace файлов
3. Конвертирует в формат swagger-coverage
4. Анализирует покрытие API
5. Генерирует отчеты

## 📊 Примеры использования

### Анализ покрытия Petstore API:
```bash
# 1. Запустите тесты с трассировкой
cd ../../tests
npx playwright test petstore-apicover.spec.js

# 2. Конвертируйте trace в swagger-coverage
cd ../exp/coverage
./run-converter.sh

# 3. Просмотрите результаты
ls -la swagger-coverage-output/petstore3.swagger.io/
```
