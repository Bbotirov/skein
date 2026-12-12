# S21 — handoff после S20

Дата: 2026-12-12
Автор: Bbotirov
Вход: [S20-REPORT.md](./S20-REPORT.md), [KNOWN-EXCLUSIONS.md](./KNOWN-EXCLUSIONS.md) п. 31–35, задание `Qoder-vibe/prompts/S21-INAPP-BROWSER.txt`.

Порядок смен по заданию: S20 → S24 → S21. Ниже — что из S20 браузер может взять готовым и где.

## Что уже есть в правом доке

| Что | Где | Как использовать в браузере |
|---|---|---|
| Слот панели справа от чата | `RightDock.tsx`: `PreviewSlot` (колонка в `workspace-row`), `CollapsedPreview` (иконка при ширине < 1400 px), плавающая панель в Settings | Браузер — вторая поверхность рядом с Preview. Логика «< 1400 px → иконка, клик → плавающая панель» общая: вынести в `DockSurfaceSlot` и выбирать поверхность (Preview / Browser) по последней активной |
| Вкладки до 5 | `previewStore.ts` (`tabs`, `activeGrantId`, `closeOthers`, `closePanel`, возврат фокуса `returnTo`) | Тот же шаблон стора для вкладок браузера; лимит и вытеснение самой старой — как в `openPreview` |
| Шапка и toolbar | `PreviewPanel.tsx`: классы `.pv-tabs`, `.pv-tab`, `.pv-header`, `.pv-toolbar`, `.pv-btn`, `ToolButton` (tooltip с клавишей, `aria-pressed`), `OverflowMenu` (стрелки, Esc при фокусе снаружи) | Адресная строка, Back/Forward/Reload и «…» строятся из тех же компонентов и токенов (`global.css`, раздел «S20-J») |
| Esc-порядок | Меню файла и overflow перехватывают Esc в capture-фазе раньше панели; `PreviewPanel` не закрывается, если открыта модалка или меню, и в полноэкранном режиме | Браузер должен встать в ту же цепочку: Esc в адресной строке — отмена ввода, а не закрытие панели |
| Карточка файла и меню | `files/FileCard.tsx` (`FileCard`, `FileTypeTile`, `FileMoreButton`), `FileContextMenu.tsx`, модель `shared/fileMenu.ts` | Скриншот `browser_screenshot` — это PNG в папке задачи: он сразу получает карточку, превью и меню, если путь попал в `registerVisible*` |
| Доступ к файлам для превью | `qoderBridge/previewHost.ts`: grant на файл, протокол `skein-preview://` на `persist:goose`, проверка `dev/ino/size/mtime` | `file://` в браузере запрещён заданием; локальные файлы открывать через Preview (`usePreviewStore.openPreview`) |
| Системные операции | `qoderBridge/systemFileOps.ts` (Open with, Share) с подменой в E2E через `globalThis.__skeinSystemFileOps` при `QODER_E2E=1` | Тот же приём для действий браузера, которые нельзя выполнять в тестах по-настоящему |
| HUD «Skein is using your computer» | Только для управляющих инструментов (S20-G, `shared/computerUse.ts`) | Браузерные инструменты работают внутри приложения: HUD и зелёная рамка не нужны, добавить их в список «не управляющих» |
| Стриминг | `shared/deltaCoalescer.ts`, коалесинг в main (40 мс) и renderer (rAF) | Поток событий браузера (навигация, загрузка, действия агента) пускать через тот же коалесер, чтобы не перерисовывать панель на каждое событие |
| E2E-каркас | `scripts/e2e-s20.mjs`: мок OpenAI-сервер с маршрутами по маркеру в тексте, фикстуры без сети, `shot()` через `capturePage`, гигиена процессов, ярлыков и пользовательских каталогов, Phase B (перезапуск) | Скопировать каркас для `e2e-s21.mjs`; локальный HTTP-сервер фикстур вместо внешних сайтов |

## Что оставлено на потом

- Чип вложения в композере без `FileCard` (KNOWN-EXCLUSIONS п. 32).
- Подменю «View in right sidebar ▸ новое окно» из референса Qoder: отдельного окна просмотра нет. Если в S21 появится отдельное окно браузера, туда же можно вывести просмотр файла.
- Worktrees, AppShot, Side chats — по-прежнему скрыты (S22, см. `Qoder-vibe/prompts/S22-REMAINING-PARITY.txt`).

## Как проверять

```powershell
cd ui/desktop; pnpm run typecheck; pnpm run test:run; pnpm run build
```

```powershell
$env:GOOSE_BINARY = "$PWD\ui\desktop\src\bin\goose.exe"; node scripts/e2e-s20.mjs
```

`S20_ONLY=file-card-menu,preview-toolbar` запускает часть сценариев.
