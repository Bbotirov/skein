# Skein

Личный настольный агент для Windows: интерфейс Skein поверх движка **goose** (Goose Desktop v1.62.0, `aaif-goose/goose`, Apache-2.0). Весь агентский цикл, сессии, подтверждения инструментов и MCP выполняет процесс `goose.exe` по протоколу ACP. Слой `ui/desktop/src/qoderBridge` переводит ACP в API `window.qoder` для React-интерфейса.

Автор: **Bbotirov** (`Botirov Baxtiyor`). Сборка для себя, не для публикации.

## Что умеет

## Быстрый старт (Windows)

## Установка

- Node.js `>= 24` и `pnpm` (`>= 10`)
- Бинарник `goose.exe` v1.62.0 (например, `C:\Users\user\.local\bin\goose.exe` или `ui/desktop/src/bin/goose.exe`)
- Для живого инференса NVIDIA NIM: переменная окружения `NVIDIA_API_KEY` (в конфиг записывается только имя переменной `"api_key_env": "NVIDIA_API_KEY"`, сам ключ на диск никогда не сохраняется)

### Установка, сборка и запуск

```powershell
cd ui/desktop
pnpm install
pnpm run build
pnpm run start-gui
```

Релиз (установщик, portable, суммы):

```powershell
node scripts/package-skein.mjs
```

## Проверки

```powershell
cd ui/desktop
pnpm run typecheck
pnpm run test:run

# Сборка main / preload / renderer
pnpm run build

# Изолированный Playwright-Electron smoke S16-1 (GOOSE_PATH_ROOT + NVIDIA_API_KEY + mock MCP)
pnpm run test:s16-e2e
```

Состояние и отчёты: [STATUS.md](./STATUS.md), [docs/S17-REPORT.md](./docs/S17-REPORT.md), [docs/PERF.md](./docs/PERF.md).

## Лицензии

- goose и все взятые из него файлы — Apache License 2.0, см. [LICENSE](./LICENSE) и [NOTICE](./NOTICE); сторонние компоненты — [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
- Собственный код Skein — MIT, см. [LICENSE-MIT](./LICENSE-MIT).
- Установщик показывает NOTICE и обе лицензии на странице лицензии и кладёт их рядом с `Skein.exe`. Окно About показывает «Powered by Goose Desktop v1.62.0 (Apache-2.0)».
pnpm run test:s16-2-e2e
pnpm run test:s16-3-e2e
pnpm run test:s16-31-e2e
pnpm run test:s16-3-2-e2e
pnpm run test:s16-3-3-e2e
pnpm run test:s16-4-e2e
pnpm run test:s17-e2e
