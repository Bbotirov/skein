# S22 Handoff — Очередь следующих фич после S21

Автор / Author: `Bbotirov`  
Дата / Date: `2026-12-14`  
База / Baseline: ветка `main`, закрытие смены **S21** ([S21-REPORT.md](./S21-REPORT.md))

---

## 1. Что закрыто к началу S22 (RU)

- **S16–S20, S24–S26**: ядро Goose v1.62.0 на Windows 11, UI Skein, модели/Key Vault + OpenCode Go, хуки (HTTP + node-фолбэк), субагенты, компьютерный HUD, превью файлов, `Settings` (22 экрана, 504 поисковых пункта), P0/P1/P2 полировка.
- **S21 (встроенный браузер агента)**: `WebContentsView` на изолированной партиции `persist:skein-inapp-browser`, до 5 вкладок, takeover, stdio-MCP `browser` (13 инструментов) + `InAppBrowserBridgeServer` (32-байтный токен, TTL 24 ч), стартовый скилл `skein-browser`, настройки `Settings → Built-in browser`, регресс `s16…s24`, NSIS/portable + `smoke-installed.mjs`.

## 2. Что остаётся в scope S22 (не делалось в S21)

1. **Git Worktrees** — изолированные worktree-задачи (создание/переключение/мердж/удаление worktree, статус в сайдбаре).
2. **AppShot** — публикация/снимок локального веб-приложения и быстрый визуальный шеринг.
3. **Side tasks / Side chats** — параллельные боковые чаты и карточка `Open Side task` в поповере `Tools`.
4. **Repo Wiki** — локальная генерация и просмотр вики по структуре репозитория.
5. **Остальное из S22/бэклога** — см. [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md).

## 3. Практические заметки для следующей смены

- **Hooks E2E на Windows**: в PowerShell-сессии без Git Bash убедитесь, что `C:\Program Files\Git\usr\bin` (`sh.exe`) присутствует в `PATH`, иначе `hooksHost` / `e2e-s16-3-2.mjs` сообщат об отсутствии `sh`.
- **Vitest vs E2E**: не оставляйте `GOOSE_BINARY` в окружении при запуске `pnpm run test:run` (`gooseServe.test.ts`); задавайте `GOOSE_BINARY` только для `test:s*-e2e`.
- **Границы окружения**: не трогать `%APPDATA%\Block\goose`, `~/.config/goose`, `~/.agents`, `qoder-vibe-app`; не делать `git push` и GitHub Release без явного разрешения; временные логи писать только в `C:\Users\user\Desktop\Agent-Workspace\_tmp\`.
- **Масштаб дисплея Windows (125% DPI)**: в `e2e-s24.mjs` (`pet-activity`) возможно 1px округление высоты окна (`173→174`) при перетаскивании; также в `inAppBrowserHost` композитный `capturePage` обязан работать через прямой побайтовый расчёт буфера (`bufScale`), без `NativeImage.resize()`.

---

## English Summary

- **Baseline**: Shift **S21** (built-in Chromium `WebContentsView` + stdio `browser` MCP + `skein-browser` skill + `Settings → Built-in browser` + full `s16…s24` regression + NSIS/portable `smoke-installed`) is closed on `main`. See [S21-REPORT.md](./S21-REPORT.md).
- **Remaining S22 candidates**: Git Worktrees, AppShot, Side tasks / Side chats (including `Open Side task` card in `Tools`), Repo Wiki, and remaining deferred items in [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md).
- **Environment reminders**: keep `C:\Program Files\Git\usr\bin` on `PATH` for `sh -c` hook tests, keep `GOOSE_BINARY` unset during `vitest`, never modify user Goose directories, and preserve raw pixel-buffer compositing at 125% Windows DPI.
