# S29 — Реестр находок

| ID | Область | S | Файл:строка | Симптом / доказательство | Причина (root cause) | Исправление (коммит) | Проверка | Статус |
|---|---|---|---|---|---|---|---|---|
| F-001 | K1 / composer effort | S2 | `ui/desktop/src/qoderBridge/acpHost.ts:436`, `renderer/components/Composer.tsx:326` | UI показывает только «Off» у reasoning-моделей custom-провайдера: ACP `configOptions` goose 1.62 отдаёт `thinking_effort.values=['off']` | TBD | TBD | probe `skein-runs/s29-probe/probe-k1.mjs` | open |
| F-002 | K2 / default model | S2 | `store/sessionStore.ts` init + `Composer.tsx` | После рестарта `model.defaultModelId` сбрасывается на `customModels[0]` | TBD | TBD | TBD | open |
| F-003 | K3 / Home overlay | S3 | `RightDock/BrowserPanel` + `e2e-s17-audit` | `newtask-card-more` и `newtask-activity-toggle` перехватываются `[data-testid="browser-empty"]` | TBD | TBD | `node scripts/e2e-s17-audit.mjs` | open |
| F-004 | K4 / s24 | S3 | `scripts/e2e-s24.mjs` `s26-g6-e5-e4` | Таймаут 60с ожидания `S26_G6_PONG` в полном прогоне | TBD | TBD | S24_ONLY | open |
| F-005 | K5a / s16-2 | S3 | `scripts/e2e-s16-2.mjs` cleanup | `Timed out … 0 lingering goose.exe after Instance A` | TBD | TBD | TBD | open |
| F-006 | K5b / s17-models | S3 | `scripts/e2e-s17-models.mjs` | Таймаут ответа после рестарта | TBD | TBD | TBD | open |
| F-007 | K5c / s21 | S3 | `scripts/e2e-s21.mjs` | Таймаут `S21_NAV_DONE` в `navigate-read-click` | TBD | TBD | TBD | open |
| F-008 | K5d / s23b | S3 | `scripts/e2e-s23b.mjs` | Зависание в `finally` после `ALL REAL-EXTENSION CHECKS PASS` | TBD | TBD | TBD | open |
| F-009 | K6 / extension real Chrome | S3 | `resources/browser-companion/extension/**` | Кнопка «Ошибки» у расширения в `chrome://extensions` | TBD | TBD | TBD | open |
| F-010 | K7 / extension profiles | S3 | `extension/agentCore.mjs`, `sidepanel.js` | Одна конфигурация модели у standalone-агента; нужны профили | TBD | TBD | TBD | open |
| F-011 | K8 / packaging+docs | S4 | `scripts/stage-ripgrep.mjs`, `docs/S28-UI-REPORT.md` | `stage-ripgrep` затирает закоммиченный `ripgrep-LICENSE.txt`; битые ссылки на удалённые `docs/shots/` | TBD | TBD | TBD | open |
| F-012 | K9 / docs audit | S4 | `docs/KNOWN-EXCLUSIONS.md` | Устаревшие пункты не пересмотрены | TBD | TBD | TBD | open |
