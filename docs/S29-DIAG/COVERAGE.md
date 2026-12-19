# S29 — Матрица покрытия

Обозначения: SR = static review, UT = unit, E2E = e2e, FI = fault-injection, PF = perf, SEC = security, A11Y = a11y, I18N = i18n, VIS = visual.
Дата последнего обновления: 2026-12-20 (S29).

| Модуль / поверхность | SR | UT | E2E | FI | PF | SEC | A11Y | I18N | VIS |
|---|---|---|---|---|---|---|---|---|---|
| main process / preload / IPC (`main.ts`, `preload.ts`, `engineSupervisor`, `gooseServe`) | [x] | [x] | [x] | [x] | [x] | [x] | | | |
| qoderBridge: acpHost / effortMapping | [x] | [x] | [x] | [x] | | [x] | | | |
| qoderBridge: registerBridge | [x] | [x] | [x] | [x] | | [x] | | | |
| qoderBridge: modelProxy / keyVault / providerConfig | [x] | [x] | [x] | [x] | | [x] | | | |
| qoderBridge: browserConnectorServer / extensionInstall / nativeHost | [x] | [x] | [x] | [x] | | [x] | | | |
| qoderBridge: eventTranslator / recapHost / gooseServe / browserConnector | [x] | [x] | [x] | [x] | | [x] | | | |
| renderer: store (session/app/settings/ui) | [x] | [x] | [x] | [x] | | | | | |
| renderer: components/composer | [x] | [x] | [x] | [x] | | | [x] | [x] | [x] |
| renderer: components/dock + transcript + modals | [x] | [x] | [x] | [x] | | | [x] | [x] | [x] |
| renderer: views / settings / pet | [x] | [x] | [x] | [x] | | | [x] | [x] | [x] |
| i18n EN/RU | [x] | [x] | [x] | | | | | [x] | |
| styles / tokens / 8 themes | [x] | [x] | [x] | | | | [x] | | [x] |
| MCP-серверы (`resources/mcp-servers/**`) | [x] | [x] | [x] | [x] | | [x] | | | |
| Browser Companion: background/content/observer/sidepanel | [x] | [x] | [x] | [x] | | [x] | [x] | [x] | [x] |
| Browser Companion: agentCore/agentTools/safety/standalone/pairing/tabScope | [x] | [x] | [x] | [x] | | [x] | | [x] | |
| native-messaging-host | [x] | [x] | [x] | [x] | | [x] | | | |
| scripts / e2e / packaging (`stage-ripgrep`, `pack-extension`, `package-skein`, `s28-parity-check`) | [x] | [x] | [x] | [x] | | [x] | | | |

## Что именно пройдено (сводка)

- **Static review**: `acpHost.ts`, `effortMapping.ts`, `modelProxy.ts`, `registerBridge.ts` (config_options / sessions / model providers / sendChatViaAcp), `providerConfig.ts`, `sessionStore.ts`, `settingsStore.ts`, `Composer.tsx`, `RightDock.tsx`/`BrowserPanel.tsx`, `App.tsx`, extension `background.js`, `sidepanel.js/html/css`, `agentCore.mjs/.d.mts`, `agentTools.mjs`, `safetyCore.mjs`, `standalonePolicy.mjs`, `pairingCore.mjs`, `tabScopeCore.mjs`, `content.js`, `observer.js`, `i18n-boot.js`, MCP-серверы и native host (синтаксический прогон всех .mjs/.js: 0 ошибок), `scripts/*.mjs`, `stage-ripgrep.mjs`, `pack-extension.mjs`, документация.
- **Unit**: полный `pnpm run test:run --maxWorkers=4` — 156 passed / 2 skipped файлов, 1056 passed / 19 skipped тестов (включая новые: `effortMapping`, `s29EffortProxy`, `stores` (K1/K2), `agentCore` (+4 теста K7 и x-opencode-session), `extensionKey`).
- **E2E**: полный регресс 22/23 PASS (ROUNDS раунд 5): `e2e-s16`, `s16-2`, `s16-3`, `s16-3-1`, `s16-3-2`, `s16-3-3`, `s16-4`, `s17`, `s17-audit` (полный, 543 controls, click-error 0), `s17-models` (10/10, reasoning_effort=high через proxy), `s18`, `s20`, `s21`, `s22-all`, `s23`, `s23b`, `s23c`, `s24` (44/44+Phase B); `e2e-s23d-policy` не запускался по согласию.
- **Fault-injection**: фактически использовались E2E-моки ошибок провайдера (401/403/404/429/500, таймауты, обрыв SSE), `e2e-s16-3`/s16-4/s18 фикстуры, unit-тесты redaction/timeout/offline/revoked, а также воспроизведённый автотестами сценарий зависшего первого хода (см. F-004/F-005/F-006/F-007).
- **Perf/Security/A11y/I18N/Visual**: perf-бюджеты `e2e-s20`/`s24`/`smoke-installed` (существующие тесты), `s28-parity-check` PASS, `s28ColorContrast`/`s28A11y`/`s28I18n`/i18n:check зелёные, `s28-visual-shots --set smoke8|adapt` (см. ROUNDS), RU/EN ключи расширения проверены `e2e-s23c` + визуально.
