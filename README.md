# Qoder (vibe) · Goose Desktop Shell

Настольный клиент **Qoder (vibe)** на базе **Goose Desktop v1.62.0** (`aaif-goose/goose`, лицензия Apache-2.0). Весь агентский цикл, управление сессиями, подтверждения инструментов и подключения MCP выполняются процессом `goose` по протоколу ACP; слой `ui/desktop/src/qoderBridge` лишь транслирует ACP/расширения Goose в интерфейс `window.qoder` для React-рендерера Qoder (vibe).

Автор интеграции: **Bbotirov** (`Botirov Baxtiyor`).

---

## Быстрый старт (Windows)

### Требования

- Node.js `>= 24` и `pnpm` (`>= 10`)
- Бинарник `goose.exe` v1.62.0 (например, `C:\Users\user\.local\bin\goose.exe` или `ui/desktop/src/bin/goose.exe`)
- Для живого инференса NVIDIA NIM: переменная окружения `NVIDIA_API_KEY` (в конфиг записывается только имя переменной `"api_key_env": "NVIDIA_API_KEY"`, сам ключ на диск никогда не сохраняется)

### Установка, сборка и запуск

```powershell
cd ui/desktop
pnpm install --no-frozen-lockfile
pnpm run build
pnpm run start-gui
```

## Проверки и тесты

```powershell
cd ui/desktop

# Проверка типов TypeScript
pnpm run typecheck

# Unit-тесты (Vitest)
pnpm run test:run

# Сборка main / preload / renderer
pnpm run build

# Изолированный Playwright-Electron smoke S16-1 (GOOSE_PATH_ROOT + NVIDIA_API_KEY + mock MCP)
pnpm run test:s16-e2e
```

Актуальное состояние работ и подробный отчёт по вертикальному срезу S16-1:
- [STATUS.md](./STATUS.md)
- [docs/S16-REPORT.md](./docs/S16-REPORT.md)

## Лицензия и атрибуция

Основано на **Goose Desktop v1.62.0** ([aaif-goose/goose](https://github.com/aaif-goose/goose)) по лицензии **Apache License, Version 2.0**. Полный текст лицензии находится в файле [LICENSE](./LICENSE), уведомление о сторонних компонентах — в [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
