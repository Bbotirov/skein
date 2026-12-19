# S29 — Матрица покрытия

Обозначения: SR = static review, UT = unit, E2E = e2e, FI = fault-injection, PF = perf, SEC = security, A11Y = a11y, I18N = i18n, VIS = visual.

| Модуль / поверхность | SR | UT | E2E | FI | PF | SEC | A11Y | I18N | VIS |
|---|---|---|---|---|---|---|---|---|---|
| main process / preload / IPC | [ ] | [ ] | [ ] | [ ] | [ ] | [ ] | | | |
| qoderBridge: acpHost / effortMapping | [ ] | [ ] | [ ] | [ ] | | | | | |
| qoderBridge: registerBridge | [ ] | [ ] | [ ] | [ ] | | [ ] | | | |
| qoderBridge: modelProxy / keyVault / providerConfig | [ ] | [ ] | [ ] | [ ] | | [ ] | | | |
| qoderBridge: browserConnectorServer / extensionInstall | [ ] | [ ] | [ ] | [ ] | | [ ] | | | |
| qoderBridge: eventTranslator / recapHost / gooseServe | [ ] | [ ] | [ ] | [ ] | | | | | |
| renderer: store (session/app/settings/ui) | [ ] | [ ] | [ ] | [ ] | | | | | |
| renderer: components/composer | [ ] | [ ] | [ ] | [ ] | | | [ ] | [ ] | [ ] |
| renderer: components/dock + transcript + modals | [ ] | [ ] | [ ] | [ ] | | | [ ] | [ ] | [ ] |
| renderer: views / settings / pet | [ ] | [ ] | [ ] | [ ] | | | [ ] | [ ] | [ ] |
| i18n EN/RU | [ ] | [ ] | [ ] | | | | | [ ] | |
| styles / tokens / 8 themes | [ ] | [ ] | [ ] | | | | [ ] | | [ ] |
| MCP-серверы (resources/mcp-servers) | [ ] | [ ] | [ ] | [ ] | | [ ] | | | |
| Browser Companion: background/content/observer/sidepanel | [ ] | [ ] | [ ] | [ ] | | [ ] | [ ] | [ ] | [ ] |
| Browser Companion: agentCore/agentTools/safety/standalone/pairing/tabScope | [ ] | [ ] | [ ] | [ ] | | [ ] | | [ ] | |
| native-messaging-host | [ ] | [ ] | [ ] | [ ] | | [ ] | | | |
| scripts / e2e / packaging | [ ] | | [ ] | | | [ ] | | | |
