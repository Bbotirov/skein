# S22b Report — Canvas Annotations, MCP Apps & Office Preview

> Примечание S29 (K8): ссылки на `./shots/*.png` ниже — исторические имена; сами файлы удалены из репозитория коммитом `36b0d9b` (очистка диска).


Дата / Date: `2026-12-15`  
Ветка / Branch: `s22b` (базовый коммит / base: `51f70a7`)  
Автор / Author: `Bbotirov`

---

## RU · Итог смены S22b (Этап 2 паритета: блоки D, E, F)

Этап 2 паритета выполнен целиком в изолированном рабочем дереве `qoder-goose-shell-s22b`. По каждому блоку сделан отдельный зелёный коммит, добавлен сквозной E2E-прогон `scripts/e2e-s22b.mjs`, сняты и визуально проверены скриншоты в тёмной и светлой темах (EN + RU), а также подтверждены все регрессии (`s16`, `s21`, `s23`), `typecheck`, `eslint --max-warnings 0`, unit-тесты и `vite build`.

| Блок | Что сделано | Ключевые файлы | Unit-тесты и E2E | Скриншоты |
|---|---|---|---|---|
| **D. Canvas-аннотации** (`0cd4de8`) | Режим `Annotate` в `PreviewPanel` для изображений: инструменты **Select**, **Rect**, **Arrow**, **Freehand**, **Text**, 5 цветов и толщины (`2/4/6 px`), перетаскивание, ресайз за углы/концы, редактирование текста, удаление (`Del`/кнопка), `Undo`/`Redo` стек, очистка; сохранение копией `<name>-annotated.png` рядом с оригиналом (оригинал не перезаписывается) и вставка карточки-артефакта в активный чат с кнопками Preview / Add to chat / Reveal; баннер устаревания (`stale`) при изменении исходного файла на диске (`mtime`/`size`) и кнопка перезагрузки. Полная локализация RU + EN (`s22b.*`). | `src/shared/canvasAnnotations.ts`, `src/renderer/components/dock/ImageAnnotator.tsx`, `src/renderer/components/dock/PreviewPanel.tsx`, `src/renderer/components/transcript/AnnotatedImageArtifact.tsx`, `src/qoderBridge/previewHost.ts`, `src/renderer/store/sessionStore.ts`, `src/shared/chat.ts`, `src/renderer/i18n/s22b.ts` | `canvasAnnotations.test.ts` (5), `previewHost.test.ts` (9), `s24Ui.test.ts` (19); E2E сценарий D (`scripts/e2e-s22b.mjs`) | [S22-05-canvas-annotations.png](./shots/S22-05-canvas-annotations.png), [S22-05b-canvas-light-ru.png](./shots/S22-05b-canvas-light-ru.png) |
| **E. MCP Apps & `ui` MCP** (`5b17ebc`) | Строгий iframe-мост `postMessage` (`sandbox="allow-scripts"`, жёсткая CSP `default-src 'none'`, запрет внешних скриптов/сетей, запрос/ответ по `id`, таймауты, лимиты размера, лимит параллельных вызовов, запрет инструментов вне allowlist `UNAUTHORIZED_TOOL`). Расширен манифест плагинов (`mcpApp.allowedTools`, `mcpApp.uiResources`), добавлена кнопка «Открыть MCP App» (`plugin-open-app-*`) и модальное окно `PluginAppModal`. Реализован локальный stdio MCP-сервер `ui` (`ui_create_artifact`, `ui_update_artifact`, `ui_get_state`, `ui_save_state`), сохраняющий интерактивные HTML-артефакты и их JSON-состояние в `<workspace>/.skein-ui/` с живым инлайн-рендером `InteractiveUiArtifacts` в чате (ресайз, персистентность состояния после reload). | `src/shared/mcpAppBridge.ts`, `src/shared/plugins.ts`, `src/qoderBridge/pluginsHost.ts`, `src/qoderBridge/mcpAppHost.ts`, `src/renderer/components/mcpApps/McpAppFrame.tsx`, `src/renderer/components/mcpApps/PluginAppModal.tsx`, `src/renderer/components/transcript/InteractiveUiArtifacts.tsx`, `src/renderer/store/mcpAppStore.ts`, `resources/mcp-servers/ui/{ui-mcp.mjs,ui-core.mjs,ui-core.d.mts}`, `resources/plugin-template/*` | `mcpAppBridge.test.ts` (3), `pluginsHost.test.ts` (11), `uiMcp.test.ts` (4); E2E сценарий E (`scripts/e2e-s22b.mjs`) | — |
| **F. Офис-превью в `PreviewPanel`** (`eda9526`) | Локальный парсинг и предпросмотр офисных документов без облачных вызовов: **DOCX → HTML** через `mammoth` с санитизацией HTML и безопасным рендером DOM-узлов React без `dangerouslySetInnerHTML`; **XLSX → таблицы по листам** через `xlsx` (SheetJS) с вкладками листов и фильтром строк; **CSV → RFC 4180 таблица** с переключением Table/Raw; **PPTX → Outline preview** через уже завендоренный `jszip` с честным бейджем `Outline preview` / `Контурный предпросмотр`, слайдами/буллетами/заметками докладчика и кнопкой «Open externally» / «Открыть внешним приложением». Лицензии зафиксированы в `NOTICE` и `THIRD_PARTY_NOTICES.md`. | `src/shared/filePreview.ts`, `src/shared/officePreview.ts`, `src/qoderBridge/officePreview.ts`, `src/renderer/components/dock/OfficePreview.tsx`, `src/renderer/components/dock/PreviewPanel.tsx`, `src/shared/ipc.ts`, `src/preload.ts`, `NOTICE`, `THIRD_PARTY_NOTICES.md` | `filePreview.test.ts` (28), `shared/officePreview.test.ts`, `qoderBridge/officePreview.test.ts`; E2E сценарий F (`scripts/e2e-s22b.mjs`) | [S22-06-office-preview.png](./shots/S22-06-office-preview.png), [S22-06b-office-pptx-outline.png](./shots/S22-06b-office-pptx-outline.png), [S22-06c-office-light-ru.png](./shots/S22-06c-office-light-ru.png) |

### Верификация S22b (итоговые прогоны из `ui/desktop`)

- `pnpm run typecheck` (`tsc --noEmit`) — **Exit `0`**
- `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` — **Exit `0`** (0 warnings, 0 errors)
- `pnpm run test:run` (`vitest run`) — **Exit `0`**: **`130 passed | 2 skipped (132)`** test files, **`837 passed | 19 skipped (856)`** tests
- `pnpm run build` — **Exit `0`** (`vite` renderer built in `2.09s`, `[build-all] Done.`)
- `pnpm run test:s22b-e2e` (`node ../../scripts/e2e-s22b.mjs`) — **Exit `0`** (`32s`):
  - Сценарии D, E, F: **PASS**
  - Гигиена ярлыков Windows: `72 shortcuts before, 0 new (0 dev Electron.lnk removed), 0 left`
  - 0 ошибок консоли/страницы, 0 оставшихся дочерних процессов, пользовательские директории Goose / `~/.agents` / `Qoder-vibe` не затронуты
- Регрессионные E2E (строго последовательно после финального кода):
  - `pnpm run test:s16-e2e` — **Exit `0`** (`50s`, `ALL 5 SCENARIOS AND HYGIENE CHECKS PASSED`)
  - `pnpm run test:s21-e2e` — **Exit `0`** (`1m30s`, `ALL 8 S21 SCENARIOS + PHASE B + HYGIENE PASSED`, включая S21.1 и S21.2 P2–P8)
  - `pnpm run test:s23-e2e` — **Exit `0`** (`18s`, `ALL PASS` — side panel, content script, settings connector)

### Лицензии сторонних пакетов (NOTICE / THIRD_PARTY_NOTICES.md)

- `mammoth@1.13.1` — `BSD-2-Clause` (DOCX → HTML)
- `xlsx@0.18.5` — `Apache-2.0` (XLSX workbook & sheet parser)
- Vendored `jszip@3.10.2` — `MIT` (PPTX XML slide/notes extraction via `resources/mcp-servers/docs-reader/node_modules/jszip`)

### Честные ограничения

- **PPTX**: отображается как текстовый **Outline preview** (заголовки слайдов, текст и заметки докладчика из `ppt/slides/*.xml` и `ppt/notesSlides/*.xml`), а не попиксельный рендер макета PowerPoint; для полной визуальной вёрстки предусмотрена кнопка «Open externally».
- **MCP Apps**: код iframe изолирован через `sandbox="allow-scripts"` без `allow-same-origin` и строгий CSP без сетевых обращений; локальные ресурсы плагина инлайнятся в пределах каталога плагина при сборке HTML.

---

## EN · S22b Shift Summary (Parity Stage 2: Blocks D, E, F)

Stage 2 parity was completed end-to-end inside the isolated `qoder-goose-shell-s22b` worktree (`s22b` branch on top of `51f70a7`). Each block landed in a dedicated green commit, covered by unit tests, a full Electron/Playwright E2E suite (`scripts/e2e-s22b.mjs`), visually verified dark/light EN/RU screenshots, and serial regressions (`s16`, `s21`, `s23`).

### Implemented Scope

1. **Block D — Canvas Image Annotations (`0cd4de8`)**:
   - Added `Annotate` mode inside `PreviewPanel` for raster images with **Select**, **Rect**, **Arrow**, **Freehand**, **Text**, 5 colors, 3 stroke widths (`2/4/6 px`), drag-move, handle resize, inline text edit, delete, undo/redo history, and clear.
   - Exports a lossless copy `<name>-annotated.png` alongside the source file without modifying the original, and appends an `AnnotatedImageArtifact` card into the active chat (Preview / Add to chat / Reveal).
   - Tracks disk `mtime`/`size` staleness and shows a non-destructive reload banner when the source image changes outside Preview.
2. **Block E — Sandboxed MCP Apps & `ui` Local MCP (`5b17ebc`)**:
   - Added request/response `postMessage` bridge (`src/shared/mcpAppBridge.ts`) with ID correlation, byte/concurrency limits, timeouts, strict CSP, and plugin manifest allowlist enforcement (`mcpApp.allowedTools` / `mcpApp.uiResources` in `src/shared/plugins.ts` and `pluginsHost.ts`).
   - Added `PluginAppModal` (`plugin-open-app-<id>`) while keeping existing `plugin-open-ui-<id>` separate window flow intact for S16 compatibility.
   - Added local stdio MCP server `ui` (`resources/mcp-servers/ui/ui-mcp.mjs`) exposing `ui_create_artifact`, `ui_update_artifact`, `ui_get_state`, and `ui_save_state`, storing HTML + persisted JSON state under `<workspace>/.skein-ui/` and rendering live sandboxed cards in chat (`InteractiveUiArtifacts.tsx`).
3. **Block F — Local Office Preview in `PreviewPanel` (`eda9526`)**:
   - **DOCX**: `mammoth` (`BSD-2-Clause`) -> sanitized HTML -> safe React node rendering (`parseOfficeHtmlToNodes`, no `dangerouslySetInnerHTML`).
   - **XLSX**: `xlsx` (`Apache-2.0`) multi-sheet tabs and live row filter.
   - **CSV**: RFC 4180 table view with raw text toggle.
   - **PPTX**: vendored `jszip` (`MIT`) slide + speaker-notes extractor rendered with an explicit **Outline preview** badge and **Open externally** button.
   - Added notices to `NOTICE` and `THIRD_PARTY_NOTICES.md`.

### Verification Matrix

| Check | Result | Notes |
|---|---|---|
| `pnpm run typecheck` | Exit `0` | Clean TypeScript check |
| `pnpm exec eslint "src/**/*.{ts,tsx}" --max-warnings 0 --no-warn-ignored` | Exit `0` | 0 errors, 0 warnings |
| `pnpm run test:run` | Exit `0` | `130 passed \| 2 skipped (132)` files, `837 passed \| 19 skipped (856)` tests |
| `pnpm run build` | Exit `0` | Main + preload + renderer built cleanly (`2.09s`) |
| `pnpm run test:s22b-e2e` | Exit `0` | `32s`; Scenarios D, E, F + shortcut/user-dir/process hygiene pass; 5 screenshots captured |
| `pnpm run test:s16-e2e` | Exit `0` | `50s`; all 5 scenarios + hygiene pass |
| `pnpm run test:s21-e2e` | Exit `0` | `1m30s`; all S21 / S21.1 / S21.2 scenarios + Phase B + hygiene pass |
| `pnpm run test:s23-e2e` | Exit `0` | `18s`; side panel + content script + Settings HKCU connector pass |
