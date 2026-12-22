# Инвентарь функций: до и после

До: `4a9b6c44d091496d72aef5d0cdccb2cfeb85fc72`. Файл собран `scripts/s31-inventory.mjs`; руками не править.
«код + parity» значит: контрол есть в коде, но отдельного E2E или юнита на него нет.

| Раздел | До | После | Потеряно | Добавлено |
|---|---|---|---|---|
| Экраны | 7 | 7 | 0 | 0 |
| Страницы настроек | 22 | 22 | 0 | 0 |
| Окна | 11 | 11 | 0 | 0 |
| Вкладки расширений | 5 | 5 | 0 | 0 |
| Шорткаты | 23 | 23 | 0 | 0 |
| Методы window.qoder | 296 | 297 | 0 | 1 |
| Каналы IPC | 295 | 296 | 0 | 1 |
| Строки EN | 2453 | 2533 | 0 | 80 |
| Строки RU | 2497 | 2577 | 0 | 80 |
| Темы | 8 | 8 | 0 | 0 |
| Контролы | 984 | 1093 | 0 | 109 |

## Экраны, страницы, окна

Экраны: new-task, chat, automations, my-attention, extensions, repo-wiki, settings.

Настройки: profile, general, myAttention, keyboardShortcuts, appearance, desktopPet, taskRuntime, models, memory, computerUse, builtInBrowser, permissions, network, usage, extensionManagement, agent, hooks, git, worktrees, workspaceIndex, codeSecurity, archived.

Окна: none, globalSearch, commandPalette, shortcutsHelp, newWorkspace, createAutomation, manageModels, addModel, quickNotes, sites, about.

## Шорткаты

- `Enter` — Send message (`input.send`)
- `Ctrl+L` — Focus composer (`input.focus`)
- `Ctrl+K` — Command palette (also Ctrl+Shift+P) (`nav.palette`)
- `Ctrl+,` — Open Settings (`nav.settings`)
- `Ctrl+[` — Navigate back (`nav.back`)
- `Ctrl+]` — Navigate forward (`nav.forward`)
- `Ctrl+Tab` — Switch to next Dock destination (`nav.cycleView`)
- `Ctrl+B` — Toggle left sidebar (`nav.sidebar`)
- `Ctrl+Alt+B` — Toggle right panel (`nav.rightDock`)
- `Ctrl+Alt+E` — Toggle workspace files (`tools.files`)
- `Ctrl+Shift+J` — Toggle terminal (`tools.terminal`)
- `Ctrl+Shift+V` — Toggle Preview panel (`tools.preview`)
- `Ctrl+T` — Toggle Built-in browser (`tools.browser`)
- `Ctrl+N` — New task (`task.new`)
- `Ctrl+/` — Switch model / Effort (`task.switchModel`)
- `Ctrl+Shift+F` — Global search (`task.search`)
- `Shift+Tab` — Toggle plan mode (`task.planMode`)
- `Ctrl+Shift+X` — Stop current generation (`task.stop`)
- `Ctrl+Shift+K` — Compact context (`task.compact`)
- `Ctrl+9` — Open Quick Note (`system.quickNote`)
- `Shift+Shift` — AppShot capture (`system.appshot`)
- `Ctrl+W` — Close window (`system.close`)
- `?` — Keyboard shortcuts cheat sheet (`help.shortcuts`)

## Контролы

| Функция (контрол) | Где была | Где теперь | Как проверяется |
|---|---|---|---|
| `about-licenses` | components/modals/CoreModals.tsx | components/modals/CoreModals.tsx | код + parity |
| `actions-add` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-command` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-configure` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-delete` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-dialog` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-dialog-close` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-edit` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-empty` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-error` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-form` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-form-cancel` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | код + parity |
| `actions-menu` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | код + parity |
| `actions-name` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-row` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-run` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actions-save` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `actual-model-indicator` | components/transcript/TurnSummary.tsx | components/transcript/TurnSummary.tsx | s24 |
| `add-model-api-key` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s17-models, s20, s24 |
| `add-model-base-url` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s17-models, s20, s24 |
| `add-model-capabilities` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | код + parity |
| `add-model-connect` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s17-models, s20, s24 |
| `add-model-list` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s17-models, s20, s24 |
| `add-model-model-id` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | код + parity |
| `add-model-no-key` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s24 |
| `add-model-option` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s20, s24 |
| `add-model-preset-opencode-go` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s24 |
| `add-model-probe` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s24 |
| `add-model-protocol` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s17-models |
| `add-model-reasoning` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s24 |
| `add-model-save` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s17-models, s20, s24 |
| `add-model-status` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s17-models |
| `add-model-vision` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s24 |
| `agent-engine-card` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `agent-engine-restart` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `agent-engine-status` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `approval-allow-always` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | код + parity |
| `approval-allow-once` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | s16-2, s16-3-1, s16-3-2, s16-3-3, s16-3, s16-4, s16, s17-audit, s17, s18, s20, s21, s22, s22b, s22c, s22d, s24 |
| `approval-banner` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | s16-3-1, s16, s24 |
| `approval-consequences` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | код + parity |
| `approval-deny` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | s16-3-1, s16, s24 |
| `approval-dry-run-btn` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | s24 |
| `approval-dry-run-panel` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | s24 |
| `approval-preview` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | s24 |
| `approval-reject-always` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | код + parity |
| `approval-timer` | components/ApprovalBanner.tsx | components/ApprovalBanner.tsx | код + parity |
| `appshot-settings-section` | settings/ComputerUseSettingsPanel.tsx | settings/ComputerUseSettingsPanel.tsx | s22 |
| `appshot-shortcut-select` | settings/ComputerUseSettingsPanel.tsx | settings/ComputerUseSettingsPanel.tsx | s22 |
| `appshot-status` | settings/ComputerUseSettingsPanel.tsx | settings/ComputerUseSettingsPanel.tsx | s22 |
| `appshot-status-detail` | settings/ComputerUseSettingsPanel.tsx | settings/ComputerUseSettingsPanel.tsx | код + parity |
| `appshot-test-btn` | settings/ComputerUseSettingsPanel.tsx | settings/ComputerUseSettingsPanel.tsx | s22 |
| `archived-delete` | settings/ArchivedSettingsPanel.tsx | settings/ArchivedSettingsPanel.tsx | s18 |
| `archived-delete-all` | settings/ArchivedSettingsPanel.tsx | settings/ArchivedSettingsPanel.tsx | s18 |
| `archived-empty` | settings/ArchivedSettingsPanel.tsx | settings/ArchivedSettingsPanel.tsx | s18 |
| `archived-row` | settings/ArchivedSettingsPanel.tsx | settings/ArchivedSettingsPanel.tsx | s18 |
| `archived-search` | settings/ArchivedSettingsPanel.tsx | settings/ArchivedSettingsPanel.tsx | s18 |
| `archived-tab-tasks` | settings/ArchivedSettingsPanel.tsx | settings/ArchivedSettingsPanel.tsx | код + parity |
| `archived-unarchive` | settings/ArchivedSettingsPanel.tsx | settings/ArchivedSettingsPanel.tsx | s18 |
| `artifact-add-btn` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s22d |
| `artifacts-empty` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | код + parity |
| `ask-user-cancel` | components/modals/AskUserModal.tsx | components/modals/AskUserModal.tsx | код + parity |
| `ask-user-custom-input` | components/modals/AskUserModal.tsx | components/modals/AskUserModal.tsx | код + parity |
| `ask-user-submit` | components/modals/AskUserModal.tsx | components/modals/AskUserModal.tsx | s16-2 |
| `assistant-video-artifacts` | components/transcript/AssistantVideoArtifacts.tsx | components/transcript/AssistantVideoArtifacts.tsx | код + parity |
| `attachment-lightbox` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s20, s21 |
| `attention-badge` | components/LeftRail.tsx | components/LeftRail.tsx | s16-4, s24 |
| `attention-filter` | views/SecondaryViews.tsx | views/MyAttentionView.tsx | код + parity |
| `attention-item` | views/SecondaryViews.tsx | views/MyAttentionView.tsx | код + parity |
| `attention-open` | views/SecondaryViews.tsx | views/MyAttentionView.tsx | код + parity |
| `attention-refresh` | views/SecondaryViews.tsx | views/MyAttentionView.tsx | код + parity |
| `attention-search` | views/SecondaryViews.tsx | views/MyAttentionView.tsx | код + parity |
| `attention-view` | views/SecondaryViews.tsx | views/MyAttentionView.tsx | код + parity |
| `automation-create-submit` | components/modals/CoreModals.tsx | components/modals/CoreModals.tsx | s16-3, s24 |
| `automation-dialog-title` | components/modals/CoreModals.tsx | components/modals/CoreModals.tsx | s24 |
| `automation-history-item` | views/AutomationsView.tsx | views/AutomationsView.tsx | s16-3 |
| `automation-interval-input` | components/modals/CoreModals.tsx | components/modals/CoreModals.tsx | s16-3 |
| `automation-name-input` | components/modals/CoreModals.tsx | components/modals/CoreModals.tsx | s16-3, s24 |
| `automation-prompt-input` | components/modals/CoreModals.tsx | components/modals/CoreModals.tsx | s16-3, s24 |
| `automation-schedule-select` | components/modals/CoreModals.tsx | components/modals/CoreModals.tsx | s16-3 |
| `automations-create` | views/AutomationsView.tsx | views/AutomationsView.tsx | код + parity |
| `automations-keep-awake-active` | views/AutomationsView.tsx | views/AutomationsView.tsx | код + parity |
| `automations-refresh` | views/AutomationsView.tsx | views/AutomationsView.tsx | код + parity |
| `automations-search` | views/AutomationsView.tsx | views/AutomationsView.tsx | код + parity |
| `automations-view` | views/AutomationsView.tsx | views/AutomationsView.tsx | s16-3, s24 |
| `background-tasks-pill` | components/BackgroundTasksPill.tsx | components/BackgroundTasksPill.tsx | s24 |
| `bg-tasks-dot` | components/BackgroundTasksPill.tsx | components/BackgroundTasksPill.tsx | s24 |
| `browser-agent-badge` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-close` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-collapsed-btn` | components/RightDock.tsx | components/RightDock.tsx | s21 |
| `browser-dock-resize` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-downloads` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-downloads-popover` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-empty` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-error` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-focus-url` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-loading-bar` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-newtab-globe-tile` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-newtab-quicklinks` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-newtab-results` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-newtab-search` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-newtab-search-form` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-overflow` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-page-ref` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-panel` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-retry` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-screenshot-banner` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-screenshot-open` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-surface-chip` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-tab` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-tab-close` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-tabs` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `browser-takeover-badge` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-toggle-terminal` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-url-input` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | s21 |
| `browser-viewport` | components/dock/BrowserPanel.tsx | components/dock/BrowserPanel.tsx | код + parity |
| `budget-chip` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | s24 |
| `budget-clear-btn` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | s24 |
| `budget-max-minutes` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | код + parity |
| `budget-max-tokens` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | код + parity |
| `budget-max-turns` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | s24 |
| `budget-mode-hard` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | s24 |
| `budget-mode-soft` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | s24 |
| `budget-popover` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | s24 |
| `budget-save-btn` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | s24 |
| `budget-usage-summary` | components/SessionBudgetChip.tsx | components/SessionBudgetChip.tsx | код + parity |
| `canvas-annotated-artifact` | components/transcript/AnnotatedImageArtifact.tsx | components/transcript/AnnotatedImageArtifact.tsx | s22b |
| `canvas-annotator` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | s22b |
| `canvas-artifact-add-chat` | components/transcript/AnnotatedImageArtifact.tsx | components/transcript/AnnotatedImageArtifact.tsx | код + parity |
| `canvas-artifact-preview` | components/transcript/AnnotatedImageArtifact.tsx | components/transcript/AnnotatedImageArtifact.tsx | код + parity |
| `canvas-artifact-reveal` | components/transcript/AnnotatedImageArtifact.tsx | components/transcript/AnnotatedImageArtifact.tsx | код + parity |
| `canvas-error` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | код + parity |
| `canvas-instructions` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | s22b |
| `canvas-save` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | s22b |
| `canvas-stage` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | s22b |
| `canvas-stale-banner` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | s22b |
| `canvas-stale-reload` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | код + parity |
| `canvas-text-input` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | s22b |
| `canvas-toolbar` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | код + parity |
| `changes-accept-all` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | код + parity |
| `changes-count` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4 |
| `changes-diff` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4 |
| `changes-diff-unavailable` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | код + parity |
| `changes-error` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | код + parity |
| `changes-file` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4, vitest |
| `changes-file-accept` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4 |
| `changes-file-reject` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4 |
| `changes-file-reviewed` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4 |
| `changes-list` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | код + parity |
| `changes-panel` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4 |
| `changes-reject-all` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4 |
| `changes-toggle` | components/ChangesPanel.tsx | components/ChangesPanel.tsx | s16-4 |
| `chat-drop-overlay` | views/ChatView.tsx | views/ChatView.tsx | код + parity |
| `chat-drop-zone` | views/ChatView.tsx | views/ChatView.tsx | код + parity |
| `chat-todo-panel` | components/TodoPlanPanel.tsx | components/TodoPlanPanel.tsx | s16-2 |
| `chat-todo-progress` | components/TodoPlanPanel.tsx | components/TodoPlanPanel.tsx | s16-2 |
| `chat-todo-toggle` | components/TodoPlanPanel.tsx | components/TodoPlanPanel.tsx | код + parity |
| `checkpoint-diff-btn` | components/modals/CheckpointsModal.tsx | components/modals/CheckpointsModal.tsx | код + parity |
| `checkpoint-diff-preview` | components/modals/CheckpointsModal.tsx | components/modals/CheckpointsModal.tsx | код + parity |
| `checkpoint-item` | components/modals/CheckpointsModal.tsx | components/modals/CheckpointsModal.tsx | код + parity |
| `checkpoints-create` | components/modals/CheckpointsModal.tsx | components/modals/CheckpointsModal.tsx | код + parity |
| `checkpoints-empty` | components/modals/CheckpointsModal.tsx | components/modals/CheckpointsModal.tsx | код + parity |
| `checkpoints-no-git` | components/modals/CheckpointsModal.tsx | components/modals/CheckpointsModal.tsx | код + parity |
| `command-palette-input` | components/CommandPalette.tsx | components/CommandPalette.tsx | s16-4, s24 |
| `command-palette-item` | components/CommandPalette.tsx | components/CommandPalette.tsx | s16-4, s24 |
| `command-palette-reason` | components/CommandPalette.tsx | components/CommandPalette.tsx | s16-4 |
| `composer-add-model` | components/Composer.tsx | components/Composer.tsx | s17-models |
| `composer-at-file-menu` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-attachment-by-path` | components/composer/ComposerAttachmentTile.tsx | components/composer/ComposerAttachmentTile.tsx | s20, s22 |
| `composer-attachment-chip` | components/composer/ComposerAttachmentTile.tsx | components/composer/ComposerAttachmentTile.tsx | s16-3, s18, s20, s21, s22, s22b |
| `composer-attachment-name` | components/composer/ComposerAttachmentTile.tsx | components/composer/ComposerAttachmentTile.tsx | s20, s22 |
| `composer-attachment-remove` | components/composer/ComposerAttachmentTile.tsx | components/composer/ComposerAttachmentTile.tsx | s16-3, s20 |
| `composer-auto-model-toggle` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-drop-hint` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-drop-zone` | App.tsx<br>components/CommandPalette.tsx<br>components/Composer.tsx<br>components/transcript/MessageContextMenu.tsx<br>hooks/useGlobalShortcuts.ts<br>store/previewStore.ts<br>utils/sideTaskActions.ts<br>views/ChatView.tsx | App.tsx<br>components/CommandPalette.tsx<br>components/Composer.tsx<br>components/transcript/MessageContextMenu.tsx<br>hooks/useGlobalShortcuts.ts<br>store/previewStore.ts<br>utils/sideTaskActions.ts<br>views/ChatView.tsx | s16-2, s16-3-1, s16-3-2, s16-3-3, s16-3, s16-4, s16, s17-audit, s17-models, s17, s18, s20, s21, s22, s22b, s22c, s22d, s23, s24 |
| `composer-effort-btn` | components/Composer.tsx | components/Composer.tsx | s16-2, s17-audit, s17-models |
| `composer-effort-menu` | components/Composer.tsx | components/Composer.tsx | s16-2, s17-audit |
| `composer-fallback-controls` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-fallback-select` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-goal-state` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-model-btn` | App.tsx<br>components/Composer.tsx | App.tsx<br>components/Composer.tsx | s16, s17-audit, s17-models, s20, s24 |
| `composer-model-option` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-permission-btn` | components/Composer.tsx | components/Composer.tsx | s16-3-1, s17-audit, s21, s22, s22b, s22c, s24 |
| `composer-permission-locked` | components/Composer.tsx | components/Composer.tsx | s22 |
| `composer-plan-state` | components/Composer.tsx | components/Composer.tsx | s16-4 |
| `composer-plugin-submenu` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-plus-add-file` | components/Composer.tsx | components/Composer.tsx | s18, s20, s22b |
| `composer-plus-add-folder` | components/Composer.tsx | components/Composer.tsx | s18 |
| `composer-plus-appshot` | components/Composer.tsx | components/Composer.tsx | s22 |
| `composer-plus-btn` | components/Composer.tsx | components/Composer.tsx | s18, s20, s22, s22b, s24 |
| `composer-plus-compact` | components/Composer.tsx | components/Composer.tsx | s16-3-2 |
| `composer-plus-goal` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-plus-open-side-task` | components/Composer.tsx | components/Composer.tsx | s22 |
| `composer-plus-ppt` | components/Composer.tsx | components/Composer.tsx | s18 |
| `composer-plus-sites` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-plus-skill` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-plus-snippets` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-queue` | components/Composer.tsx | components/Composer.tsx | s24, vitest |
| `composer-queue-clear` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-queue-item` | components/Composer.tsx | components/Composer.tsx | s24, vitest |
| `composer-queue-list` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-queue-remove` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-queue-toggle` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-skill-submenu` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-slash-chip` | components/Composer.tsx | components/Composer.tsx | s16-3-2, s24 |
| `composer-slash-chip-remove` | components/Composer.tsx | components/Composer.tsx | s16-3-2, s24 |
| `composer-snippet-search` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-snippets-submenu` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-stop` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-task-mode` | components/Composer.tsx | components/Composer.tsx | s22 |
| `composer-task-mode-local` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-task-mode-worktree` | components/Composer.tsx | components/Composer.tsx | s22 |
| `composer-token-metrics` | components/Composer.tsx<br>components/composer/ComposerTokenMetrics.tsx | components/Composer.tsx<br>components/composer/ComposerTokenMetrics.tsx | s21 |
| `composer-token-metrics-copy` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-token-metrics-toggle` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-workspace-add` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-workspace-menu` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-workspace-none` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-workspace-picker` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `composer-worktree-name` | components/Composer.tsx | components/Composer.tsx | s22 |
| `composer-worktree-note` | components/Composer.tsx | components/Composer.tsx | s22 |
| `composer-worktree-reason` | components/Composer.tsx | components/Composer.tsx | s22 |
| `computer-use-banner` | components/ComputerUseBannerSurface.tsx<br>main.tsx | components/ComputerUseBannerSurface.tsx<br>main.tsx | s16-3, s16 |
| `computer-use-banner-cancel` | components/ComputerUseBannerSurface.tsx | components/ComputerUseBannerSurface.tsx | код + parity |
| `computer-use-banner-root` | components/ComputerUseBannerSurface.tsx | components/ComputerUseBannerSurface.tsx | код + parity |
| `confirm-cancel` | components/ui/ConfirmDialog.tsx | components/ui/ConfirmDialog.tsx | s22, s23, s24, vitest |
| `confirm-ok` | components/ui/ConfirmDialog.tsx | components/ui/ConfirmDialog.tsx | s16-2, s16-3-3, s21, s22, s22b, s22d, s23, s24 |
| `confirm-type-input` | components/ui/ConfirmDialog.tsx | components/ui/ConfirmDialog.tsx | код + parity |
| `connector-action-log` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23 |
| `connector-bridge-status` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23 |
| `connector-clear-log` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-copy-path` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-crx-missing` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-id` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-install-card` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-install-error` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-install-status` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-path` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-restart-hint` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-unpacked-note` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-extension-update-url` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-generate-code` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23 |
| `connector-host-status` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-install-extension` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-install-host` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s17-audit, s23 |
| `connector-instances` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-log-empty` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-log-entry` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-main-card` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23 |
| `connector-open-chrome` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s17-audit |
| `connector-open-edge` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s17-audit |
| `connector-pairing-card` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-pairing-code` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23 |
| `connector-remove-host` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s17-audit, s23 |
| `connector-revoke` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23 |
| `connector-settings-section` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23 |
| `connector-sites` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23 |
| `connector-status` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | s23, s23b, s23c |
| `connector-uninstall-extension` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-version` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `context-meter` | components/ContextMeter.tsx | components/ContextMeter.tsx | s16-3-2, s16-4, s17-audit, s20, s21 |
| `context-popover` | components/composer/ContextPopover.tsx | components/composer/ContextPopover.tsx | s16-3-2, s17-audit, s20 |
| `context-popover-bar` | components/composer/ContextPopover.tsx | components/composer/ContextPopover.tsx | код + parity |
| `context-popover-compress` | components/composer/ContextPopover.tsx | components/composer/ContextPopover.tsx | s16-3-2 |
| `context-popover-percent` | components/composer/ContextPopover.tsx | components/composer/ContextPopover.tsx | s16-3-2 |
| `context-popover-row` | components/composer/ContextPopover.tsx | components/composer/ContextPopover.tsx | s16-3-2 |
| `context-popover-window` | components/composer/ContextPopover.tsx | components/composer/ContextPopover.tsx | s20 |
| `cu-check-helper` | settings/ComputerUseSettingsPanel.tsx | settings/ComputerUseSettingsPanel.tsx | s24 |
| `cu-helper-detail` | settings/ComputerUseSettingsPanel.tsx | settings/ComputerUseSettingsPanel.tsx | s24 |
| `cu-helper-status` | settings/ComputerUseSettingsPanel.tsx | settings/ComputerUseSettingsPanel.tsx | s24 |
| `diff-explain-btn` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | код + parity |
| `diff-hunk` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | код + parity |
| `diff-hunk-accept` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | код + parity |
| `diff-hunk-reject` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | код + parity |
| `dock-collapse-all` | components/RightDock.tsx | components/RightDock.tsx | код + parity |
| `dock-expand-all` | components/RightDock.tsx | components/RightDock.tsx | код + parity |
| `dock-side-tasks-toggle` | components/RightDock.tsx | components/RightDock.tsx | код + parity |
| `dock-subagents-search` | components/RightDock.tsx | components/RightDock.tsx | s24 |
| `effort-unavailable` | components/Composer.tsx | components/Composer.tsx | s16-2 |
| `extensions-agent` | components/AgentsPanel.tsx | components/AgentsPanel.tsx | s18 |
| `extensions-agent-profile` | components/AgentsPanel.tsx | components/AgentsPanel.tsx | код + parity |
| `extensions-agent-use` | components/AgentsPanel.tsx | components/AgentsPanel.tsx | s18 |
| `extensions-agents` | components/AgentsPanel.tsx | components/AgentsPanel.tsx | s18 |
| `extensions-agents-profiles-empty` | components/AgentsPanel.tsx | components/AgentsPanel.tsx | код + parity |
| `extensions-team` | components/AgentsPanel.tsx | components/AgentsPanel.tsx | s18 |
| `extensions-team-use` | components/AgentsPanel.tsx | components/AgentsPanel.tsx | s18 |
| `extensions-view` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | код + parity |
| `file-access-chip` | components/FileAccessChip.tsx | components/FileAccessChip.tsx | s18, s24 |
| `file-access-menu` | components/FileAccessChip.tsx | components/FileAccessChip.tsx | код + parity |
| `file-access-policy-status` | components/FileAccessChip.tsx | components/FileAccessChip.tsx | s24 |
| `file-access-risk-cancel` | components/FileAccessChip.tsx | components/FileAccessChip.tsx | код + parity |
| `file-access-risk-confirm` | components/FileAccessChip.tsx | components/FileAccessChip.tsx | s18 |
| `file-card-copy-path` | components/files/FileCard.tsx | components/files/FileCard.tsx | код + parity |
| `file-card-more` | components/files/FileCard.tsx | components/files/FileCard.tsx | s20 |
| `file-card-preview` | components/files/FileCard.tsx | components/files/FileCard.tsx | s20 |
| `file-context-menu` | components/FileContextMenu.tsx<br>components/dock/PreviewPanel.tsx | components/FileContextMenu.tsx<br>components/dock/PreviewPanel.tsx | s20 |
| `file-menu-open-with` | components/FileContextMenu.tsx | components/FileContextMenu.tsx | s20 |
| `file-menu-open-with-submenu` | components/FileContextMenu.tsx | components/FileContextMenu.tsx | s20 |
| `file-more` | components/files/FileCard.tsx | components/files/FileCard.tsx | s22d |
| `file-tile` | components/files/FileCard.tsx | components/files/FileCard.tsx | s20 |
| `files-close` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | s16-3-3, s20 |
| `files-copy-path` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | s16-3-3 |
| `files-open-default` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | s16-3-3 |
| `files-preview` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | s16-3-3 |
| `files-preview-close` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | код + parity |
| `files-refresh` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | код + parity |
| `files-reveal` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | s16-3-3 |
| `files-row` | components/WorkspaceFilesPanel.tsx<br>components/transcript/ToolGroup.tsx | components/WorkspaceFilesPanel.tsx<br>components/transcript/ToolGroup.tsx | s16-3-3, s20 |
| `files-search` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | s16-3-3 |
| `generated-image` | components/transcript/ToolMedia.tsx | components/transcript/ToolMedia.tsx | s16-4 |
| `generated-image-path` | components/transcript/ToolMedia.tsx | components/transcript/ToolMedia.tsx | s16-4 |
| `global-search` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s16-4, s24 |
| `global-search-ext-filter` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s24 |
| `global-search-hit` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s16-4 |
| `global-search-input` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s16-4 |
| `global-search-preview` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s16-4 |
| `global-search-preview-line` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s16-4 |
| `global-search-status` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | код + parity |
| `global-search-truncated` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | код + parity |
| `global-search-web-pane` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s24 |
| `global-search-web-sample` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | код + parity |
| `goal-editor` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4, s24 |
| `goal-editor-auto` | components/GoalEditor.tsx | components/GoalEditor.tsx | s24 |
| `goal-editor-clear` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4 |
| `goal-editor-error` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4 |
| `goal-editor-kind` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4 |
| `goal-editor-progress` | components/GoalEditor.tsx | components/GoalEditor.tsx | код + parity |
| `goal-editor-save` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4, s24 |
| `goal-editor-text` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4, s24 |
| `goal-editor-value` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4 |
| `goal-limit-reached` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4 |
| `goal-loop-state` | components/GoalEditor.tsx | components/GoalEditor.tsx | s24 |
| `goal-loop-stop` | components/GoalEditor.tsx | components/GoalEditor.tsx | s24 |
| `header-goal-chip` | components/GoalEditor.tsx | components/GoalEditor.tsx | s16-4, s24 |
| `header-plan-chip` | components/TaskHeader.tsx | components/TaskHeader.tsx | s16-4, s24 |
| `home-agent-chip` | components/Composer.tsx<br>components/TaskHeader.tsx | components/Composer.tsx<br>components/TaskHeader.tsx | s18 |
| `home-agent-chip-remove` | components/Composer.tsx | components/Composer.tsx | s18 |
| `home-agent-customize` | components/HomeAgentSelector.tsx | components/HomeAgentSelector.tsx | s18 |
| `home-agent-menu` | components/HomeAgentSelector.tsx | components/HomeAgentSelector.tsx | s18 |
| `home-agent-option` | components/HomeAgentSelector.tsx | components/HomeAgentSelector.tsx | s18 |
| `home-agent-profile` | components/HomeAgentSelector.tsx | components/HomeAgentSelector.tsx | код + parity |
| `home-agent-selector` | components/HomeAgentSelector.tsx | components/HomeAgentSelector.tsx | s18 |
| `home-agent-skein` | components/HomeAgentSelector.tsx | components/HomeAgentSelector.tsx | код + parity |
| `home-team-option` | components/HomeAgentSelector.tsx | components/HomeAgentSelector.tsx | s18 |
| `hooks-add-rule` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `hooks-counter` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | код + parity |
| `hooks-open-settings` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | s16-3-2 |
| `hooks-overview` | components/HooksPanels.tsx | components/HooksPanels.tsx | s16-3-2 |
| `hooks-plugin` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `hooks-plugin-problem` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `hooks-recent` | components/HooksPanels.tsx | components/HooksPanels.tsx | s16-3-2 |
| `hooks-recent-run` | components/HooksPanels.tsx | components/HooksPanels.tsx | s16-3-2 |
| `hooks-rule` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `hooks-rules` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `hooks-save-rules` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `hooks-test-btn` | components/HooksPanels.tsx | components/HooksPanels.tsx | s16-3-2 |
| `hooks-test-result` | components/HooksPanels.tsx | components/HooksPanels.tsx | s16-3-2 |
| `hooks-unavailable` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `image-search-grid` | components/transcript/ToolMedia.tsx | components/transcript/ToolMedia.tsx | s16-4 |
| `image-search-tile` | components/transcript/ToolMedia.tsx | components/transcript/ToolMedia.tsx | s16-4 |
| `inline-source-chip` | components/transcript/InlineSources.tsx | components/transcript/InlineSources.tsx | s18 |
| `inline-sources` | components/transcript/InlineSources.tsx | components/transcript/InlineSources.tsx | s18 |
| `inline-sources-group` | components/transcript/InlineSources.tsx | components/transcript/InlineSources.tsx | s18 |
| `inline-sources-more` | components/transcript/InlineSources.tsx | components/transcript/InlineSources.tsx | код + parity |
| `inline-video-center-play` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | код + parity |
| `inline-video-element` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | s21 |
| `inline-video-error` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | s21 |
| `inline-video-fullscreen` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | s21 |
| `inline-video-lightbox` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | код + parity |
| `inline-video-loading` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | код + parity |
| `inline-video-mute` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | s21 |
| `inline-video-name` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | код + parity |
| `inline-video-open-preview` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | s21 |
| `inline-video-play` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | s21 |
| `inline-video-retry` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | код + parity |
| `inline-video-seek` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | код + parity |
| `inline-video-time` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | s21 |
| `inline-video-volume` | components/media/InlineVideoPlayer.tsx | components/media/InlineVideoPlayer.tsx | код + parity |
| `interactive-ui-artifact` | components/transcript/InteractiveUiArtifacts.tsx | components/transcript/InteractiveUiArtifacts.tsx | s22b |
| `interactive-ui-artifacts` | components/transcript/InteractiveUiArtifacts.tsx | components/transcript/InteractiveUiArtifacts.tsx | код + parity |
| `interactive-ui-preview` | components/transcript/InteractiveUiArtifacts.tsx | components/transcript/InteractiveUiArtifacts.tsx | код + parity |
| `interactive-ui-reload` | components/transcript/InteractiveUiArtifacts.tsx | components/transcript/InteractiveUiArtifacts.tsx | s22b |
| `interactive-ui-toggle` | components/transcript/InteractiveUiArtifacts.tsx | components/transcript/InteractiveUiArtifacts.tsx | код + parity |
| `left-rail-repo-wiki` | components/LeftRail.tsx | components/LeftRail.tsx | s22d |
| `lightbox-backdrop` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s21 |
| `lightbox-close` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-counter` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s21 |
| `lightbox-error` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-file-card` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s21 |
| `lightbox-file-text` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-filename` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-image` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s21 |
| `lightbox-loading` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-next` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s21 |
| `lightbox-open-preview` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s20 |
| `lightbox-prev` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-thumb` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-video` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s21 |
| `lightbox-zoom-in` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s21 |
| `lightbox-zoom-level` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-zoom-out` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | код + parity |
| `lightbox-zoom-reset` | components/media/AttachmentLightbox.tsx | components/media/AttachmentLightbox.tsx | s21 |
| `local-subagent-cancel` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `local-subagent-description` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-error` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-form` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-instructions` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-model` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-name` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-new-btn` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-row` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-save` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagents-card` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagents-empty` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagents-no-workspace` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `manage-models-default` | components/modals/ManageModelsModal.tsx | components/modals/ManageModelsModal.tsx | код + parity |
| `manage-models-default-select` | components/modals/ManageModelsModal.tsx | components/modals/ManageModelsModal.tsx | код + parity |
| `manage-models-save` | components/modals/ManageModelsModal.tsx | components/modals/ManageModelsModal.tsx | код + parity |
| `mcp-add-args` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s24 |
| `mcp-add-auth-mode` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-add-command` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | код + parity |
| `mcp-add-env` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s24 |
| `mcp-add-name` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c, s24 |
| `mcp-add-oauth-auth-url` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | код + parity |
| `mcp-add-oauth-client-id` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | код + parity |
| `mcp-add-oauth-client-secret` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | код + parity |
| `mcp-add-oauth-register-url` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | код + parity |
| `mcp-add-oauth-scopes` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-add-oauth-token` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | код + parity |
| `mcp-add-oauth-token-url` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | код + parity |
| `mcp-add-submit` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c, s24 |
| `mcp-add-url` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-oauth-browser` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-oauth-fields` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-server-form` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c, s24 |
| `memory-form` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2, s24 |
| `memory-form-category` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `memory-form-content` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2, s24 |
| `memory-form-save` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2, s24 |
| `memory-form-scope` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2 |
| `memory-form-source` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `memory-form-summary` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2, s24 |
| `memory-form-title` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2, s24 |
| `memory-item-source` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `memory-new-btn` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2, s24 |
| `memory-search-input` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `message-actions` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | код + parity |
| `message-branch` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s18 |
| `message-context-branch` | components/transcript/MessageContextMenu.tsx | components/transcript/MessageContextMenu.tsx | s18 |
| `message-context-copy` | components/transcript/MessageContextMenu.tsx | components/transcript/MessageContextMenu.tsx | код + parity |
| `message-context-menu` | components/transcript/MessageContextMenu.tsx | components/transcript/MessageContextMenu.tsx | s18, s22 |
| `message-context-side-task` | components/transcript/MessageContextMenu.tsx | components/transcript/MessageContextMenu.tsx | s22 |
| `message-copy-md` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s16-4 |
| `message-copy-text` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s16-4 |
| `message-edit-box` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | код + parity |
| `message-edit-btn` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s24 |
| `message-edit-cancel` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | код + parity |
| `message-edit-input` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s24 |
| `message-edit-send` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s24 |
| `message-retry` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s16-4 |
| `message-side-task` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | код + parity |
| `message-time` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s16-4 |
| `message-tokens` | components/transcript/MessageActions.tsx | components/transcript/MessageActions.tsx | s16-4 |
| `models-empty` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | s17-models |
| `models-list` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | код + parity |
| `models-row` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | s17-models |
| `models-row-delete` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | s17-models |
| `models-row-edit` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | s17-models |
| `network-proxy-mode` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `network-proxy-restart` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `network-proxy-status` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `network-proxy-url` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `new-task-drop-overlay` | views/NewTaskView.tsx | views/NewTaskView.tsx | код + parity |
| `new-task-drop-zone` | components/CommandPalette.tsx<br>hooks/useGlobalShortcuts.ts<br>views/NewTaskView.tsx | components/CommandPalette.tsx<br>hooks/useGlobalShortcuts.ts<br>views/NewTaskView.tsx | s16-3-2, s16-3, s16-4, s16, s17-audit, s18, s20, s22, s22d, s24 |
| `new-workspace-drop-zone` | components/modals/CoreModals.tsx | components/modals/CoreModals.tsx | код + parity |
| `newtask-activity-toggle` | views/NewTaskView.tsx | components/HomeActivity.tsx | код + parity |
| `newtask-card-browser` | views/NewTaskView.tsx | views/NewTaskView.tsx | s21 |
| `newtask-card-files` | views/NewTaskView.tsx | views/NewTaskView.tsx | код + parity |
| `newtask-card-more` | views/NewTaskView.tsx | views/NewTaskView.tsx | код + parity |
| `newtask-card-terminal` | views/NewTaskView.tsx | views/NewTaskView.tsx | код + parity |
| `newtask-create-plugin` | views/NewTaskView.tsx | views/NewTaskView.tsx | код + parity |
| `newtask-more-list` | views/NewTaskView.tsx | views/NewTaskView.tsx | код + parity |
| `newtask-tools-column` | views/NewTaskView.tsx | views/NewTaskView.tsx | s21 |
| `notification-center-badge` | components/NotificationCenter.tsx | components/NotificationCenter.tsx | s24 |
| `notification-center-btn` | components/NotificationCenter.tsx<br>components/ui/Toasts.tsx | components/NotificationCenter.tsx<br>components/ui/Toasts.tsx | s24 |
| `notification-center-clear` | components/NotificationCenter.tsx | components/NotificationCenter.tsx | s24 |
| `notification-center-popover` | components/NotificationCenter.tsx | components/NotificationCenter.tsx | s24 |
| `opencode-go-notice` | components/modals/AddModelModal.tsx | components/modals/AddModelModal.tsx | s24 |
| `palette-loading` | components/CommandPalette.tsx | components/CommandPalette.tsx | код + parity |
| `permissions-add-policy` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-audit` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-audit-clear` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-audit-empty` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-audit-refresh` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-default-preset` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-new-policy` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-new-tool` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-policies` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-policies-empty` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-timeout` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | код + parity |
| `pet-activity-width` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | код + parity |
| `pet-bubble` | pet/PetSurface.tsx | pet/PetSurface.tsx | s24 |
| `pet-card` | pet/PetSurface.tsx | pet/PetSurface.tsx | s16, s24 |
| `pet-card-detail` | pet/PetSurface.tsx | pet/PetSurface.tsx | s16, s24 |
| `pet-card-icon` | pet/PetSurface.tsx | pet/PetSurface.tsx | s24 |
| `pet-card-open` | pet/PetSurface.tsx | pet/PetSurface.tsx | s24 |
| `pet-card-sliver` | pet/PetSurface.tsx | pet/PetSurface.tsx | s24 |
| `pet-card-stop` | pet/PetSurface.tsx | pet/PetSurface.tsx | s24 |
| `pet-card-thinking` | pet/PetSurface.tsx | pet/PetSurface.tsx | s24 |
| `pet-close` | pet/PetSurface.tsx | pet/PetSurface.tsx | s24 |
| `pet-more` | pet/PetSurface.tsx | pet/PetSurface.tsx | код + parity |
| `pet-settings-preview` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s24 |
| `pet-sprite` | pet/PetSurface.tsx | pet/PetSurface.tsx | s22d, s24 |
| `pet-sprite-petdex` | pet/PetSurface.tsx | pet/PetSurface.tsx | s22d |
| `pet-stack` | pet/PetSurface.tsx | pet/PetSurface.tsx | код + parity |
| `pet-surface` | pet/PetSurface.tsx | pet/PetSurface.tsx | s22d, s24 |
| `pet-toggle-activity` | pet/PetSurface.tsx | pet/PetSurface.tsx | s24 |
| `pet-toolbar` | pet/PetSurface.tsx | pet/PetSurface.tsx | код + parity |
| `petdex-appearance-select` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s24 |
| `petdex-empty` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s22d |
| `petdex-error` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s22d |
| `petdex-import-folder` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s22d |
| `petdex-import-zip` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s22d |
| `petdex-refresh` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | код + parity |
| `petdex-section` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s22d, s24 |
| `petdex-thumb` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | код + parity |
| `plan-card` | components/GoalEditor.tsx<br>components/PlanCard.tsx | components/GoalEditor.tsx<br>components/PlanCard.tsx | s16-4, s24 |
| `plan-card-approve` | components/PlanCard.tsx | components/PlanCard.tsx | s16-4, s24 |
| `plan-card-approve-goal` | components/PlanCard.tsx | components/PlanCard.tsx | s24 |
| `plan-card-blocked` | components/PlanCard.tsx | components/PlanCard.tsx | s16-4 |
| `plan-card-close` | components/GoalEditor.tsx<br>components/PlanCard.tsx | components/GoalEditor.tsx<br>components/PlanCard.tsx | s16-4 |
| `plan-card-feedback` | components/PlanCard.tsx | components/PlanCard.tsx | s16-4 |
| `plan-card-reject` | components/PlanCard.tsx | components/PlanCard.tsx | s16-4 |
| `plan-card-revise` | components/PlanCard.tsx | components/PlanCard.tsx | s16-4 |
| `plan-card-text` | components/PlanCard.tsx | components/PlanCard.tsx | s16-4 |
| `plugin-mcp-app-allowlist` | components/mcpApps/PluginAppModal.tsx | components/mcpApps/PluginAppModal.tsx | код + parity |
| `plugin-mcp-app-close` | components/mcpApps/PluginAppModal.tsx | components/mcpApps/PluginAppModal.tsx | s22b |
| `plugin-mcp-app-reload` | components/mcpApps/PluginAppModal.tsx | components/mcpApps/PluginAppModal.tsx | код + parity |
| `plugin-mcp-app-sandbox` | components/mcpApps/PluginAppModal.tsx | components/mcpApps/PluginAppModal.tsx | код + parity |
| `plugin-mcp-app-title` | components/mcpApps/PluginAppModal.tsx | components/mcpApps/PluginAppModal.tsx | код + parity |
| `plugins-counter` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | код + parity |
| `plugins-create-btn` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | код + parity |
| `plugins-empty` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | код + parity |
| `plugins-open-dir` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | код + parity |
| `plugins-panel` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3, s22b |
| `plugins-refresh` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | s16-3-3, s22b |
| `plus-skill-empty` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `plus-skill-item` | components/Composer.tsx | components/Composer.tsx | s24 |
| `plus-skill-manage` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `plus-skill-search` | components/Composer.tsx | components/Composer.tsx | s24 |
| `ppt-artifact` | components/transcript/PptArtifact.tsx | components/transcript/PptArtifact.tsx | s18 |
| `ppt-artifact-name` | components/transcript/PptArtifact.tsx | components/transcript/PptArtifact.tsx | код + parity |
| `ppt-artifact-open` | components/transcript/PptArtifact.tsx | components/transcript/PptArtifact.tsx | s18 |
| `ppt-artifact-reveal` | components/transcript/PptArtifact.tsx | components/transcript/PptArtifact.tsx | s18 |
| `preview-audio` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | код + parity |
| `preview-code` | components/GlobalSearch.tsx<br>components/WorkspaceFilesPanel.tsx<br>components/dock/PreviewPanel.tsx | components/GlobalSearch.tsx<br>components/WorkspaceFilesPanel.tsx<br>components/dock/PreviewPanel.tsx | s20, s24 |
| `preview-collapsed-btn` | components/RightDock.tsx | components/RightDock.tsx | s20 |
| `preview-csv` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-csv-copy` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-csv-dims` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-csv-filter` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-csv-mode-raw` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-csv-mode-table` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-csv-raw` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-csv-table` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-dimensions` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-docx` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-docx-warnings` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-docx-words` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-error` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-html` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-image` | components/WorkspaceFilesPanel.tsx<br>components/dock/PreviewPanel.tsx | components/WorkspaceFilesPanel.tsx<br>components/dock/PreviewPanel.tsx | s20, s22b |
| `preview-image-box` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-lines-count` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | код + parity |
| `preview-markdown` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20, s24 |
| `preview-more` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-name` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s16-3-2, s20 |
| `preview-office-error` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-office-open-external` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-office-too-large` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-overflow-menu` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-panel` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20, s21, s22b, s22d, s24 |
| `preview-path` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | код + parity |
| `preview-pdf` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-pdf-page` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-pdf-pages` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-pdf-zoom` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-pptx-count` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-pptx-notes` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-pptx-outline` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-pptx-outline-badge` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-pptx-slide` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-size` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-speed` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | код + parity |
| `preview-tab` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20, s21 |
| `preview-tab-close` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20, s21 |
| `preview-tabs` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-toc` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-toolbar` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-type` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | код + parity |
| `preview-video` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20, s21 |
| `preview-xlsx` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-xlsx-dims` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | код + parity |
| `preview-xlsx-filter` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-xlsx-sheet-tab` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-xlsx-table` | components/dock/OfficePreview.tsx | components/dock/OfficePreview.tsx | s22b |
| `preview-zoom-actual` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `preview-zoom-level` | components/dock/PreviewPanel.tsx | components/dock/PreviewPanel.tsx | s20 |
| `process-detail-duration` | components/RightDock.tsx | components/RightDock.tsx | код + parity |
| `process-detail-pid` | components/RightDock.tsx | components/RightDock.tsx | s24 |
| `process-detail-status` | components/RightDock.tsx | components/RightDock.tsx | код + parity |
| `process-detail-stop` | components/RightDock.tsx | components/RightDock.tsx | s24 |
| `process-item` | components/RightDock.tsx | components/RightDock.tsx | s16-3, s24 |
| `profile-menu-pet` | components/LeftRail.tsx | components/LeftRail.tsx | s24 |
| `radial-menu` | components/RadialQuickMenu.tsx | components/RadialQuickMenu.tsx | s24 |
| `radial-menu-backdrop` | components/RadialQuickMenu.tsx | components/RadialQuickMenu.tsx | код + parity |
| `radial-menu-hub` | components/RadialQuickMenu.tsx | components/RadialQuickMenu.tsx | код + parity |
| `recap-collapsed` | components/RightDock.tsx | components/RightDock.tsx | s18 |
| `recap-collapsed-btn` | components/RightDock.tsx | components/RightDock.tsx | s18 |
| `record-controls-bar` | components/RecordControlsBar.tsx | components/RecordControlsBar.tsx | s22c |
| `record-discard` | components/RecordControlsBar.tsx | components/RecordControlsBar.tsx | s22c |
| `record-elapsed` | components/RecordControlsBar.tsx | components/RecordControlsBar.tsx | код + parity |
| `record-remaining` | components/RecordControlsBar.tsx | components/RecordControlsBar.tsx | код + parity |
| `record-stop-keep` | components/RecordControlsBar.tsx | components/RecordControlsBar.tsx | s22c |
| `repo-wiki-view` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `right-dock` | App.tsx<br>components/CommandPalette.tsx<br>components/RightDock.tsx<br>components/dock/DockSections.tsx | App.tsx<br>components/CommandPalette.tsx<br>components/RightDock.tsx<br>components/dock/DockSections.tsx | s16-3-1, s16-3-2, s16-4, s17-audit, s18, s20, s21, s22, s22b, s22c, s22d, s24 |
| `right-dock-artifacts` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s22d |
| `right-dock-available-btn` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s24 |
| `right-dock-available-mcp` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s24 |
| `right-dock-available-pop` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s24 |
| `right-dock-available-skill` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s24 |
| `right-dock-drawer-btn` | components/RightDock.tsx | components/RightDock.tsx | s21, s22b, s22d, s24 |
| `right-dock-drawer-close` | components/RightDock.tsx | components/RightDock.tsx | s21, s22b, s22c, s22d, s24 |
| `right-dock-goal` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s16-4 |
| `right-dock-goal-progress` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | код + parity |
| `right-dock-quick-notes` | App.tsx<br>components/RightDock.tsx | App.tsx<br>components/RightDock.tsx | код + parity |
| `right-dock-recap` | components/RightDock.tsx<br>components/dock/DockSections.tsx | components/RightDock.tsx<br>components/dock/DockSections.tsx | s16-3-2, s16-4, s18 |
| `right-dock-recap-goal` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s16-4 |
| `right-dock-recap-line` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s16-3-2, s18 |
| `right-dock-recap-time` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s16-3-2, s18 |
| `right-dock-resize` | components/RightDock.tsx | components/RightDock.tsx | s24 |
| `right-dock-side-tasks` | components/RightDock.tsx | components/RightDock.tsx | s22 |
| `right-dock-skills-mcp` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | код + parity |
| `right-dock-sources` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s22b |
| `right-dock-subagent` | components/RightDock.tsx | components/RightDock.tsx | s16-3-1, s16-3-2, s18, s20, s24 |
| `right-dock-subagent-identity` | components/RightDock.tsx | components/RightDock.tsx | код + parity |
| `right-dock-subagents` | components/RightDock.tsx | components/RightDock.tsx | s16-3-1 |
| `right-dock-todo-panel` | components/RightDock.tsx | components/RightDock.tsx | код + parity |
| `right-dock-used-item` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s16-3-2 |
| `right-dock-web-domain` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s16-3-2 |
| `right-dock-web-page` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s16-3-2 |
| `right-dock-web-reading` | components/dock/DockSections.tsx | components/dock/DockSections.tsx | s16-3-2 |
| `rules-global-textarea` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2 |
| `rules-influence-preview` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `rules-project-save` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `rules-project-textarea` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `rules-save-btn` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2 |
| `rules-validation-summary` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `s28-attention-slot` | views/ChatView.tsx | views/ChatView.tsx | код + parity |
| `s28-sheet-close` | components/ui/Sheet.tsx<br>views/RepoWikiView.tsx | components/ui/Sheet.tsx<br>views/RepoWikiView.tsx | vitest |
| `s28-toast-more` | components/ui/Toasts.tsx | components/ui/Toasts.tsx | vitest |
| `selection-action-copy` | components/transcript/SelectionQuickActions.tsx | components/transcript/SelectionQuickActions.tsx | код + parity |
| `selection-action-explain` | components/transcript/SelectionQuickActions.tsx | components/transcript/SelectionQuickActions.tsx | код + parity |
| `selection-action-quote` | components/transcript/SelectionQuickActions.tsx | components/transcript/SelectionQuickActions.tsx | s24 |
| `selection-quick-actions` | components/transcript/SelectionQuickActions.tsx | components/transcript/SelectionQuickActions.tsx | s24 |
| `settings-add-model` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | s17-models, s20, s24 |
| `settings-archived` | settings/ArchivedSettingsPanel.tsx | settings/ArchivedSettingsPanel.tsx | s18 |
| `settings-browser-clear-data` | settings/BuiltInBrowserSettingsPanel.tsx | settings/BuiltInBrowserSettingsPanel.tsx | s21 |
| `settings-builtin-browser-page` | settings/BuiltInBrowserSettingsPanel.tsx | settings/BuiltInBrowserSettingsPanel.tsx | s21 |
| `settings-data-sharing` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | s24 |
| `settings-git-branch-prefix` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | s16-4 |
| `settings-git-commit-instructions` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | s16-4 |
| `settings-image-gen-base-url` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `settings-image-gen-model` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `settings-image-gen-provider` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `settings-image-search-provider` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `settings-images` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `settings-mobile-nav-toggle` | settings/SettingsLayout.tsx | settings/SettingsLayout.tsx | s21 |
| `settings-nav-drawer` | settings/SettingsLayout.tsx | settings/SettingsLayout.tsx | s21 |
| `settings-new-task-location` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | код + parity |
| `settings-new-task-location-reset` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | код + parity |
| `settings-page-agent` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `settings-page-codeSecurity` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | код + parity |
| `settings-page-models` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | s20, s24 |
| `settings-page-profile` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | код + parity |
| `settings-page-taskRuntime` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | s16-4, s22 |
| `settings-page-usage` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | s16-3 |
| `settings-page-worktrees` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | s22 |
| `settings-permissions` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `settings-reset-all` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | s24 |
| `settings-save-status` | settings/SettingsLayout.tsx | settings/SettingsLayout.tsx | s24 |
| `settings-search` | settings/SettingsLayout.tsx<br>settings/settingsSearch.ts | settings/SettingsLayout.tsx<br>settings/settingsSearch.ts | s21, s24, vitest |
| `settings-search-hit` | settings/SettingsLayout.tsx | settings/SettingsLayout.tsx | s24 |
| `settings-search-results` | settings/SettingsLayout.tsx | settings/SettingsLayout.tsx | код + parity |
| `settings-web-search` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | s24 |
| `share-browse` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | код + parity |
| `share-close` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | код + parity |
| `share-error` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | код + parity |
| `share-file-name` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | s18 |
| `share-folder` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | s18 |
| `share-include-images` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | код + parity |
| `share-open-folder` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | s18 |
| `share-preview` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | s18 |
| `share-preview-back` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | код + parity |
| `share-preview-frame` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | код + parity |
| `share-preview-text` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | s18 |
| `share-save` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | s18 |
| `share-save-from-preview` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | код + parity |
| `share-saved` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | s18 |
| `share-show-file` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | код + parity |
| `shortcuts-help-customize` | components/ShortcutsHelpModal.tsx | components/ShortcutsHelpModal.tsx | код + parity |
| `shortcuts-help-row` | components/ShortcutsHelpModal.tsx | components/ShortcutsHelpModal.tsx | код + parity |
| `shortcuts-help-search` | components/ShortcutsHelpModal.tsx | components/ShortcutsHelpModal.tsx | код + parity |
| `shortcuts-panel` | settings/VoiceAndAttentionPanels.tsx | settings/VoiceAndAttentionPanels.tsx | код + parity |
| `shortcuts-panel-search` | settings/VoiceAndAttentionPanels.tsx | settings/VoiceAndAttentionPanels.tsx | код + parity |
| `side-tab-add` | components/SideTaskTabs.tsx | components/SideTaskTabs.tsx | s22, vitest |
| `side-tab-expired` | components/SideTaskTabs.tsx | components/SideTaskTabs.tsx | s22 |
| `side-tab-main` | components/SideTaskTabs.tsx | components/SideTaskTabs.tsx | s22 |
| `side-tab-running` | components/SideTaskTabs.tsx | components/SideTaskTabs.tsx | s22 |
| `side-task-tabs` | components/SideTaskTabs.tsx | components/SideTaskTabs.tsx | s22 |
| `side-tasks-cleanup-expired` | components/RightDock.tsx | components/RightDock.tsx | s22 |
| `side-tasks-close-all` | components/RightDock.tsx | components/RightDock.tsx | s22 |
| `sidebar-bulk-archive` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-bulk-bar` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-bulk-clear` | components/Sidebar.tsx | components/Sidebar.tsx | код + parity |
| `sidebar-bulk-count` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-bulk-delete` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-bulk-select-all` | components/Sidebar.tsx | components/Sidebar.tsx | код + parity |
| `sidebar-bulk-toggle` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-search` | components/Sidebar.tsx | components/Sidebar.tsx | s16-4 |
| `sidebar-task-branch` | components/Sidebar.tsx | components/Sidebar.tsx | s18 |
| `sidebar-task-dots-3x3` | components/Sidebar.tsx | components/Sidebar.tsx | s21 |
| `sidebar-task-filter` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-task-state` | components/Sidebar.tsx | components/Sidebar.tsx | s21 |
| `sidebar-task-worktree` | components/Sidebar.tsx | components/Sidebar.tsx | s22 |
| `sidebar-task-worktree-path` | components/Sidebar.tsx | components/Sidebar.tsx | s22 |
| `sidebar-tasks-empty` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-workspace-rename` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `site-create-agent-btn` | components/SitesModal.tsx | components/SitesModal.tsx | код + parity |
| `site-create-btn` | components/SitesModal.tsx | components/SitesModal.tsx | s24 |
| `site-create-input` | components/SitesModal.tsx | components/SitesModal.tsx | s24 |
| `site-row` | components/SitesModal.tsx | components/SitesModal.tsx | s23, s24 |
| `sites-empty` | components/SitesModal.tsx | components/SitesModal.tsx | код + parity |
| `skill-edit-body` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `skill-edit-desc` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `skill-edit-name` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `skill-edit-save` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `skill-preview-card` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | s16-2 |
| `skill-suggestion-body` | components/SkillSuggestionCard.tsx | components/SkillSuggestionCard.tsx | s22d |
| `skill-suggestion-card` | components/SkillSuggestionCard.tsx | components/SkillSuggestionCard.tsx | s22d |
| `skill-suggestion-create` | components/SkillSuggestionCard.tsx | components/SkillSuggestionCard.tsx | s22d |
| `skill-suggestion-description` | components/SkillSuggestionCard.tsx | components/SkillSuggestionCard.tsx | s22d |
| `skill-suggestion-dismiss` | components/SkillSuggestionCard.tsx | components/SkillSuggestionCard.tsx | s22d |
| `skill-suggestion-name` | components/SkillSuggestionCard.tsx | components/SkillSuggestionCard.tsx | s22d |
| `skill-suggestion-never` | components/SkillSuggestionCard.tsx | components/SkillSuggestionCard.tsx | s22d |
| `skills-import-btn` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | код + parity |
| `skills-open-dir-btn` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | код + parity |
| `skills-search-input` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | s16-2 |
| `slash-empty` | components/composer/SlashMenu.tsx | components/composer/SlashMenu.tsx | код + parity |
| `slash-item` | components/composer/SlashMenu.tsx | components/composer/SlashMenu.tsx | s16-3-2, s24 |
| `slash-menu` | components/composer/SlashMenu.tsx | components/composer/SlashMenu.tsx | s16-3-2, s24 |
| `snippet-add-btn` | components/Composer.tsx | components/Composer.tsx | s24 |
| `snippet-body-input` | components/Composer.tsx | components/Composer.tsx | s24 |
| `snippet-delete-btn` | components/Composer.tsx | components/Composer.tsx | s24 |
| `snippet-empty` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `snippet-form` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `snippet-item` | components/Composer.tsx | components/Composer.tsx | s24 |
| `snippet-save-btn` | components/Composer.tsx | components/Composer.tsx | s24 |
| `snippet-title-input` | components/Composer.tsx | components/Composer.tsx | s24 |
| `status-bar` | components/StatusBar.tsx | components/StatusBar.tsx | s24, vitest |
| `status-bar-context` | components/StatusBar.tsx | components/StatusBar.tsx | код + parity |
| `status-bar-debug-export` | components/StatusBar.tsx | components/StatusBar.tsx | s24 |
| `status-bar-diagnostics` | components/StatusBar.tsx | components/StatusBar.tsx | код + parity |
| `status-bar-diagnostics-popover` | components/StatusBar.tsx | components/StatusBar.tsx | код + parity |
| `status-bar-model` | components/StatusBar.tsx | components/StatusBar.tsx | s24 |
| `status-bar-tokens` | components/StatusBar.tsx | components/StatusBar.tsx | код + parity |
| `status-bar-tool-latency` | components/StatusBar.tsx | components/StatusBar.tsx | код + parity |
| `status-bar-ttfb` | components/StatusBar.tsx | components/StatusBar.tsx | s24 |
| `status-pill-clear-queue` | components/TitleBarStatusPill.tsx | components/TitleBarStatusPill.tsx | s24 |
| `status-pill-diagnostics` | components/TitleBarStatusPill.tsx | components/TitleBarStatusPill.tsx | s24 |
| `status-pill-engine` | components/TitleBarStatusPill.tsx | components/TitleBarStatusPill.tsx | s24 |
| `status-pill-processes` | components/TitleBarStatusPill.tsx | components/TitleBarStatusPill.tsx | код + parity |
| `status-pill-restart` | components/TitleBarStatusPill.tsx | components/TitleBarStatusPill.tsx | код + parity |
| `status-pill-task` | components/TitleBarStatusPill.tsx | components/TitleBarStatusPill.tsx | s24 |
| `subagent-card` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s16-3-1, s16-3-2, s18, s20, s24 |
| `subagent-card-toggle` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | код + parity |
| `subagent-clear-btn` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s24 |
| `subagent-export-btn` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s24 |
| `subagent-identity` | components/RightDock.tsx<br>components/transcript/SubagentCard.tsx | components/RightDock.tsx<br>components/transcript/SubagentCard.tsx | s18 |
| `subagent-jump-parent` | components/SubagentWindowSurface.tsx | components/SubagentWindowSurface.tsx | s24 |
| `subagent-live-off` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | код + parity |
| `subagent-load-earlier` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | код + parity |
| `subagent-load-later` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | код + parity |
| `subagent-meta` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s16-3-1 |
| `subagent-open-window-btn` | components/RightDock.tsx<br>components/transcript/SubagentCard.tsx | components/RightDock.tsx<br>components/transcript/SubagentCard.tsx | s24 |
| `subagent-reconnecting` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | код + parity |
| `subagent-refresh` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | код + parity |
| `subagent-status-text` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s16-3-1 |
| `subagent-stop` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s16-3-1 |
| `subagent-thumb` | components/transcript/SubagentThumbnails.tsx | components/transcript/SubagentThumbnails.tsx | s20 |
| `subagent-thumbs` | components/transcript/SubagentThumbnails.tsx | components/transcript/SubagentThumbnails.tsx | код + parity |
| `subagent-tool-count` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s16-3-1 |
| `subagent-transcript` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | код + parity |
| `subagent-unavailable` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | код + parity |
| `subagent-window` | components/SubagentWindowSurface.tsx | components/SubagentWindowSurface.tsx | s24 |
| `subagent-window-final` | components/SubagentWindowSurface.tsx | components/SubagentWindowSurface.tsx | код + parity |
| `subagent-window-item` | components/SubagentWindowSurface.tsx | components/SubagentWindowSurface.tsx | s24 |
| `subagent-window-status` | components/SubagentWindowSurface.tsx | components/SubagentWindowSurface.tsx | код + parity |
| `subagent-window-stop` | components/SubagentWindowSurface.tsx | components/SubagentWindowSurface.tsx | код + parity |
| `subagent-window-tools` | components/SubagentWindowSurface.tsx | components/SubagentWindowSurface.tsx | код + parity |
| `subagent-working` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s16-3-1 |
| `subagents-inline` | components/transcript/TranscriptView.tsx | components/transcript/TranscriptView.tsx | код + parity |
| `task-actions-btn` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `task-agent-chip` | components/TaskHeader.tsx | components/TaskHeader.tsx | s18 |
| `task-context-checkpoints` | components/TaskContextMenu.tsx | components/TaskContextMenu.tsx | s16-3, s24 |
| `task-context-clear` | components/TaskContextMenu.tsx | components/TaskContextMenu.tsx | s16-4 |
| `task-context-compact` | components/TaskContextMenu.tsx | components/TaskContextMenu.tsx | s16-3, s16-4 |
| `task-context-delete` | components/TaskContextMenu.tsx | components/TaskContextMenu.tsx | s16-2, s24 |
| `task-context-duplicate` | components/TaskContextMenu.tsx | components/TaskContextMenu.tsx | s24 |
| `task-context-fork` | components/TaskContextMenu.tsx | components/TaskContextMenu.tsx | код + parity |
| `task-context-more` | components/TaskContextMenu.tsx | components/TaskContextMenu.tsx | s16-4 |
| `task-context-rename` | components/TaskContextMenu.tsx | components/TaskContextMenu.tsx | s16-2 |
| `task-fork-btn` | components/TaskHeader.tsx | components/TaskHeader.tsx | s16-2 |
| `task-header-menu` | components/TaskHeader.tsx | components/TaskHeader.tsx | s16-4, s18 |
| `task-header-overflow` | components/TaskHeader.tsx | components/TaskHeader.tsx | s16-2, s18, s24 |
| `task-header-overflow-menu` | components/TaskHeader.tsx | components/TaskHeader.tsx | s24 |
| `task-preview-btn` | components/TaskHeader.tsx | components/TaskHeader.tsx | s24 |
| `task-share-btn` | components/TaskHeader.tsx | components/TaskHeader.tsx | s18, s24 |
| `task-side-chip` | components/TaskHeader.tsx | components/TaskHeader.tsx | s22 |
| `task-worktree-chip` | components/TaskHeader.tsx | components/TaskHeader.tsx | s22 |
| `taskRuntime-artifactLocation` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | s24 |
| `taskRuntime-inputWhileRunning` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | код + parity |
| `taskRuntime-monitorDefault` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | s24 |
| `taskRuntime-skill-evolution-section` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | код + parity |
| `taskRuntime-slashDisplay` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | s24 |
| `taskRuntime-taskMonitorMode` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | код + parity |
| `taskRuntime-thinkingAnimation` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | код + parity |
| `taskRuntime-toolTimeout` | settings/TaskRuntimeSettingsPanel.tsx | settings/TaskRuntimeSettingsPanel.tsx | s24 |
| `terminal-close` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s16-3-3, s18, s21, s24 |
| `terminal-cwd-chip` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s24 |
| `terminal-history-btn` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s24 |
| `terminal-history-popover` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s24 |
| `terminal-minimize` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s16-3-3, s17-audit |
| `terminal-new` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s16-3-3, s24 |
| `terminal-panel` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s16-3-3, s16-4, s24 |
| `terminal-profile-select` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s24 |
| `terminal-resizer` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | код + parity |
| `terminal-run-selection-btn` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s24 |
| `terminal-tab` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s16-3-3, s18, s24, vitest |
| `terminal-tab-kill` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s18 |
| `terminal-xterm` | components/TerminalPanel.tsx | components/TerminalPanel.tsx | s16-3-3, s21, s24 |
| `theme-mode-toggle` | settings/SettingsPages.tsx | settings/SettingsPages.tsx | код + parity |
| `titlebar-browser-btn` | components/WorkspaceToolsButtons.tsx | components/WorkspaceToolsButtons.tsx | s21 |
| `titlebar-compact-back` | components/TitleBar.tsx | components/TitleBar.tsx | код + parity |
| `titlebar-compact-menu` | components/TitleBar.tsx | components/TitleBar.tsx | код + parity |
| `titlebar-files-btn` | components/WorkspaceToolsButtons.tsx | components/WorkspaceToolsButtons.tsx | s16-3-3, s20, s24 |
| `titlebar-more-tools-btn` | components/WorkspaceToolsButtons.tsx | components/WorkspaceToolsButtons.tsx | s16-3-3 |
| `titlebar-status-pill` | components/TitleBarStatusPill.tsx | components/TitleBarStatusPill.tsx | s24 |
| `titlebar-status-pop` | components/TitleBarStatusPill.tsx | components/TitleBarStatusPill.tsx | s24 |
| `titlebar-terminal-btn` | components/WorkspaceToolsButtons.tsx | components/WorkspaceToolsButtons.tsx | s16-3-3, s17, s24 |
| `toast-action` | components/ui/Toasts.tsx | components/ui/Toasts.tsx | s24, vitest |
| `toast-close` | components/ui/Toasts.tsx | components/ui/Toasts.tsx | s22 |
| `toast-item` | components/ui/Toasts.tsx | components/ui/Toasts.tsx | s21, s22, s24, vitest |
| `token-output-total` | components/composer/ComposerTokenMetrics.tsx | components/composer/ComposerTokenMetrics.tsx | s21 |
| `token-speed-in` | components/composer/ComposerTokenMetrics.tsx | components/composer/ComposerTokenMetrics.tsx | s21 |
| `token-speed-out` | components/composer/ComposerTokenMetrics.tsx | components/composer/ComposerTokenMetrics.tsx | s21 |
| `tool-call-badge` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | s24 |
| `tool-call-row` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | s24 |
| `tool-copy-btn` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | s24 |
| `tool-detail-toggle` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | s24 |
| `tool-files` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | код + parity |
| `tool-filter-errors` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | s24 |
| `tool-group` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | s16-4, s20, s22c, s24 |
| `tool-retry-btn` | components/transcript/ToolGroup.tsx | components/transcript/ToolGroup.tsx | s24 |
| `tools-create-plugin` | components/WorkspaceToolsButtons.tsx | components/WorkspaceToolsButtons.tsx | s16-3-3 |
| `tools-more-list` | components/WorkspaceToolsButtons.tsx | components/WorkspaceToolsButtons.tsx | код + parity |
| `tools-popover` | components/WorkspaceToolsButtons.tsx<br>components/dock/BrowserPanel.tsx | components/WorkspaceToolsButtons.tsx<br>components/dock/BrowserPanel.tsx | s16-3-3 |
| `transcript-message` | components/transcript/TranscriptView.tsx | components/transcript/TranscriptView.tsx | s16-4, s18, s20, s21, s22 |
| `turn-hook-run` | components/transcript/TurnHooks.tsx | components/transcript/TurnHooks.tsx | s16-3-2 |
| `turn-hooks` | components/transcript/TurnHooks.tsx | components/transcript/TurnHooks.tsx | s16-3-2 |
| `turn-hooks-empty` | components/transcript/TurnHooks.tsx | components/transcript/TurnHooks.tsx | код + parity |
| `turn-hooks-list` | components/transcript/TurnHooks.tsx | components/transcript/TurnHooks.tsx | код + parity |
| `turn-hooks-toggle` | components/transcript/TurnHooks.tsx | components/transcript/TurnHooks.tsx | s16-3-2 |
| `turn-resume-btn` | components/transcript/TranscriptView.tsx | components/transcript/TranscriptView.tsx | s24 |
| `turn-summary` | components/transcript/TurnSummary.tsx | components/transcript/TurnSummary.tsx | s24 |
| `ui-error-retry` | components/ui/ErrorState.tsx | components/ui/ErrorState.tsx | код + parity |
| `ui-skeleton` | components/ui/Skeleton.tsx | components/ui/Skeleton.tsx | s21 |
| `ui-tooltip` | components/ui/Tooltip.tsx | components/ui/Tooltip.tsx | код + parity |
| `usage-chart` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | s24 |
| `usage-chart-bar` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | код + parity |
| `usage-model` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | s16-3 |
| `usage-range` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | s16-3, s24 |
| `user-attachment-by-path` | components/transcript/UserMessage.tsx | components/transcript/UserMessage.tsx | s20 |
| `user-attachment-image` | components/transcript/UserMessage.tsx | components/transcript/UserMessage.tsx | s20, s21, s22b |
| `user-hook` | components/HooksPanels.tsx | components/HooksPanels.tsx | s24 |
| `user-hook-command` | components/HooksPanels.tsx | components/HooksPanels.tsx | s24 |
| `user-hook-event` | components/HooksPanels.tsx | components/HooksPanels.tsx | s24 |
| `user-hook-remove` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `user-hook-shell` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `user-hooks` | components/HooksPanels.tsx | components/HooksPanels.tsx | s24 |
| `user-hooks-add` | components/HooksPanels.tsx | components/HooksPanels.tsx | s24 |
| `user-hooks-empty` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `user-hooks-restart` | components/HooksPanels.tsx | components/HooksPanels.tsx | s24 |
| `user-hooks-save` | components/HooksPanels.tsx | components/HooksPanels.tsx | s24 |
| `web-search-provider` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | s24 |
| `web-search-restart` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | s24 |
| `web-search-test` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | s24 |
| `web-search-test-result` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | s24 |
| `wiki-cancel` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-card-delete` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-card-detail` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-card-detail-pin` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-card-detail-summary` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-card-detail-title` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-card-links` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-card-regenerate` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-card-related-files` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-card-search` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-card-version` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-cards-count` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-cards-empty` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-cards-list` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-cards-overview` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-code-view` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-copy` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-diff` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-doc` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-doc-body` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-drawer-backdrop` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-drawer-close` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-export` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-generate-btn` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-generating-banner` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-generation-panel` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-generation-phase` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-header-cancel` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-header-pause` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-header-resume` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-history` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-home` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-language-select` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-log` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-mode-code` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-mode-reader` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-model-select` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-no-workspaces` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-not-generated` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-overview` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-overview-settings` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-page-delete` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-page-search` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-page-title` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-page-version` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-pages-count` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-pause` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-pin-page` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-progress-bar` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-progress-label` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-project-search` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-repo-missing` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-repo-status-detail` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-resume` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-tab-panel-cards` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-tab-panel-overview` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-tab-panel-wiki` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-task-target` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-toc` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-toc-drawer` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-toc-toggle` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-tree` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-tree-drawer` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-tree-generating` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | код + parity |
| `wiki-tree-toggle` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `workspace-files-panel` | components/WorkspaceFilesPanel.tsx | components/WorkspaceFilesPanel.tsx | s16-3-3, s24 |
| `workspace-menu` | components/Composer.tsx<br>components/Sidebar.tsx<br>components/WorkspaceMenu.tsx | components/Composer.tsx<br>components/Sidebar.tsx<br>components/WorkspaceMenu.tsx | s24 |
| `workspace-menu-remove` | components/WorkspaceMenu.tsx | components/WorkspaceMenu.tsx | s24 |
| `workspace-menu-rename` | components/WorkspaceMenu.tsx | components/WorkspaceMenu.tsx | s24 |
| `workspace-menu-reveal` | components/WorkspaceMenu.tsx | components/WorkspaceMenu.tsx | код + parity |
| `workspaces-add-btn` | components/Sidebar.tsx | components/Sidebar.tsx | код + parity |
| `workspaces-drop-hint` | components/Sidebar.tsx | components/Sidebar.tsx | код + parity |
| `workspaces-drop-zone` | components/Sidebar.tsx | components/Sidebar.tsx | код + parity |
| `worktrees-empty` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | код + parity |
| `worktrees-limit-input` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | код + parity |
| `worktrees-managed-list` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | код + parity |
| `worktrees-refresh` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | код + parity |

## Семейства контролов (имя с переменной частью)

| Функция (контрол) | Где была | Где теперь | Как проверяется |
|---|---|---|---|
| `actions-icon-<…>` | components/WorkspaceActions.tsx | components/WorkspaceActions.tsx | s18 |
| `ask-user-option-<…>` | components/modals/AskUserModal.tsx | components/modals/AskUserModal.tsx | s16-2 |
| `automation-cancel-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | s24 |
| `automation-card-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | код + parity |
| `automation-delete-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | код + parity |
| `automation-edit-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | s24 |
| `automation-live-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | s24 |
| `automation-open-run-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | s24 |
| `automation-paused-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | s24 |
| `automation-run-now-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | s16-3, s24 |
| `automation-status-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | s24 |
| `automations-tab-<…>` | views/AutomationsView.tsx | views/AutomationsView.tsx | s16-3 |
| `canvas-color-<…>` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | s22b |
| `canvas-width-<…>` | components/dock/ImageAnnotator.tsx | components/dock/ImageAnnotator.tsx | код + parity |
| `checkpoint-restore-<…>` | components/modals/CheckpointsModal.tsx | components/modals/CheckpointsModal.tsx | s16-3 |
| `composer-at-file-<…>` | components/Composer.tsx | components/Composer.tsx | s24 |
| `composer-effort-option-<…>` | components/Composer.tsx | components/Composer.tsx | s16-2, s17-models |
| `composer-permission-<…>` | components/Composer.tsx | components/Composer.tsx | s16-3-1, s17-audit, s21, s22, s22b, s22c, s24 |
| `composer-workspace-option-<…>` | components/Composer.tsx | components/Composer.tsx | код + parity |
| `connector-instance-<…>` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-remove-site-<…>` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-site-<…>` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `connector-switch-<…>` | settings/BrowserConnectorSettingsSection.tsx | settings/BrowserConnectorSettingsSection.tsx | код + parity |
| `dock-side-task-<…>` | components/RightDock.tsx | components/RightDock.tsx | s22 |
| `dock-side-task-expired-<…>` | components/RightDock.tsx | components/RightDock.tsx | код + parity |
| `dock-side-task-open-<…>` | components/RightDock.tsx | components/RightDock.tsx | s22 |
| `dock-side-task-reopen-<…>` | components/RightDock.tsx | components/RightDock.tsx | s22 |
| `extensions-tab-<…>` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | s16-2, s16-3-2, s16-3-3, s22b, s22c |
| `file-access-option-<…>` | components/FileAccessChip.tsx | components/FileAccessChip.tsx | s18 |
| `global-search-scope-<…>` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s16-4 |
| `global-search-tab-<…>` | components/GlobalSearch.tsx | components/GlobalSearch.tsx | s24 |
| `hooks-toggle-<…>` | components/HooksPanels.tsx | components/HooksPanels.tsx | код + parity |
| `left-rail-<…>` | components/LeftRail.tsx | components/LeftRail.tsx | s16-3-3, s17-audit, s21, s22b, s22d |
| `local-subagent-delete-<…>` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `local-subagent-edit-<…>` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s24 |
| `manage-models-tab-<…>` | components/modals/ManageModelsModal.tsx | components/modals/ManageModelsModal.tsx | код + parity |
| `mcp-check-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s24 |
| `mcp-edit-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s24 |
| `mcp-health-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s24 |
| `mcp-health-error-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s24 |
| `mcp-oauth-authorize-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-oauth-clear-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-oauth-error-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | код + parity |
| `mcp-oauth-note-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-oauth-panel-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `mcp-oauth-status-<…>` | components/McpConnectorsPanel.tsx | components/McpConnectorsPanel.tsx | s22c |
| `memory-delete-<…>` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2, s24 |
| `memory-edit-<…>` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2 |
| `memory-item-<…>` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | s16-2, s24 |
| `memory-scope-<…>` | settings/KnowledgeSettingsPanels.tsx | settings/KnowledgeSettingsPanels.tsx | код + parity |
| `newtask-plugin-<…>` | views/NewTaskView.tsx | views/NewTaskView.tsx | код + parity |
| `notice-<…>` | components/transcript/TranscriptView.tsx | components/transcript/TranscriptView.tsx | s16-3 |
| `palette-group-<…>` | components/CommandPalette.tsx | components/CommandPalette.tsx | s24 |
| `permissions-policy-<…>` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `permissions-policy-remove-<…>` | settings/PermissionsSettingsPanel.tsx | settings/PermissionsSettingsPanel.tsx | s24 |
| `petdex-active-<…>` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | код + parity |
| `petdex-remove-<…>` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s22d |
| `petdex-row-<…>` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s22d, s24 |
| `petdex-use-<…>` | settings/DesktopPetSettingsPanel.tsx | settings/DesktopPetSettingsPanel.tsx | s22d |
| `plugin-approve-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3, s22b |
| `plugin-issues-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3 |
| `plugin-needs-approval-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3 |
| `plugin-open-app-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s22b |
| `plugin-open-dir-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | код + parity |
| `plugin-open-ui-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3 |
| `plugin-register-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3, s22b |
| `plugin-remove-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3 |
| `plugin-remove-confirm-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | код + parity |
| `plugin-remove-yes-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3 |
| `plugin-row-<…>` | components/PluginsPanel.tsx | components/PluginsPanel.tsx | s16-3-3, s22b |
| `process-stop-<…>` | components/RightDock.tsx | components/RightDock.tsx | s16-3 |
| `radial-item-<…>` | components/RadialQuickMenu.tsx | components/RadialQuickMenu.tsx | s24 |
| `settings-nav-<…>` | settings/SettingsLayout.tsx | settings/SettingsLayout.tsx | s16-4, s17-audit, s20, s21, s22, s22d, s23, s24, vitest |
| `share-format-<…>` | components/modals/ShareDialog.tsx | components/modals/ShareDialog.tsx | s18 |
| `shortcut-record-<…>` | settings/VoiceAndAttentionPanels.tsx | settings/VoiceAndAttentionPanels.tsx | код + parity |
| `shortcut-reset-<…>` | settings/VoiceAndAttentionPanels.tsx | settings/VoiceAndAttentionPanels.tsx | код + parity |
| `side-tab-<…>` | components/SideTaskTabs.tsx | components/SideTaskTabs.tsx | s22, vitest |
| `side-tab-close-<…>` | components/SideTaskTabs.tsx | components/SideTaskTabs.tsx | s22 |
| `side-tab-wrap-<…>` | components/SideTaskTabs.tsx | components/SideTaskTabs.tsx | код + parity |
| `sidebar-bulk-check-<…>` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-task-<…>` | components/Sidebar.tsx | components/Sidebar.tsx | s16-2, s16-3-1, s16-3-2, s16-3-3, s16-4, s17-audit, s17, s18, s20, s21, s22, s22b, s22d, s24 |
| `sidebar-workspace-<…>` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `sidebar-workspace-menu-<…>` | components/Sidebar.tsx | components/Sidebar.tsx | s24 |
| `site-preview-<…>` | components/SitesModal.tsx | components/SitesModal.tsx | s24 |
| `skill-card-<…>` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | s16-2 |
| `skill-edit-btn-<…>` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `skill-editor-<…>` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | код + parity |
| `skill-row-<…>` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `skill-task-toggle-<…>` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `skill-test-btn-<…>` | settings/NetworkAndExtensionsPanels.tsx | settings/NetworkAndExtensionsPanels.tsx | s24 |
| `skills-pack-<…>` | views/SecondaryViews.tsx | views/SecondaryViews.tsx | код + parity |
| `slash-tab-<…>` | components/composer/SlashMenu.tsx | components/composer/SlashMenu.tsx | s24 |
| `subagent-item-<…>` | components/transcript/SubagentCard.tsx | components/transcript/SubagentCard.tsx | s16-3-1 |
| `titlebar-compact-<…>` | components/TitleBar.tsx | components/TitleBar.tsx | код + parity |
| `todo-item-<…>` | components/TodoPlanPanel.tsx | components/TodoPlanPanel.tsx | s16-2 |
| `tools-plugin-<…>` | components/WorkspaceToolsButtons.tsx | components/WorkspaceToolsButtons.tsx | s16-3-3 |
| `usage-price-in-<…>` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | s16-3 |
| `usage-price-out-<…>` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | s16-3 |
| `usage-price-save-<…>` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | s16-3 |
| `usage-total-<…>` | settings/UsageSettingsPanel.tsx | settings/UsageSettingsPanel.tsx | s16-3, s24 |
| `web-search-key-<…>` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | s24 |
| `web-search-key-state-<…>` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | s24 |
| `web-search-remove-<…>` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | код + parity |
| `web-search-save-<…>` | settings/WebSearchSettingsSection.tsx | settings/WebSearchSettingsSection.tsx | s24 |
| `wiki-card-item-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-card-pin-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-filter-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-go-generate-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-history-v<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-page-item-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-pin-repo-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-pinned-card-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-pinned-page-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-pinned-repo-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-repo-card-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-repo-status-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-tab-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-tag-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-toc-item-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `wiki-tree-toggle-<…>` | views/RepoWikiView.tsx | views/RepoWikiView.tsx | s22d |
| `workspace-color-<…>` | components/WorkspaceMenu.tsx | components/WorkspaceMenu.tsx | s24 |
| `worktree-row-<…>` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | s22 |
| `worktrees-delete-<…>` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | s22 |
| `worktrees-restore-<…>` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | s22 |
| `worktrees-reveal-<…>` | settings/CodingAndDevicesPanels.tsx | settings/CodingAndDevicesPanels.tsx | код + parity |

## Новые контролы

- `add-model-context` — components/modals/AddModelModal.tsx
- `add-model-modal` — components/modals/AddModelModal.tsx
- `ask-user-modal` — components/modals/AskUserModal.tsx
- `attention-empty` — views/MyAttentionView.tsx
- `automations-empty` — views/AutomationsView.tsx
- `automations-history-empty` — views/AutomationsView.tsx
- `automations-keep-awake-toggle` — views/AutomationsView.tsx
- `automations-loading` — views/AutomationsView.tsx
- `browser-back` — components/dock/BrowserPanel.tsx
- `browser-expand` — components/dock/BrowserPanel.tsx
- `browser-forward` — components/dock/BrowserPanel.tsx
- `browser-new-tab` — components/dock/BrowserPanel.tsx
- `browser-overflow-menu` — components/dock/BrowserPanel.tsx
- `browser-reload` — components/dock/BrowserPanel.tsx
- `browser-screenshot-artifact` — components/transcript/BrowserScreenshotArtifact.tsx
- `browser-switch-preview` — components/dock/BrowserPanel.tsx
- `canvas-clear` — components/dock/ImageAnnotator.tsx
- `canvas-delete` — components/dock/ImageAnnotator.tsx
- `canvas-loading` — components/dock/ImageAnnotator.tsx
- `canvas-redo` — components/dock/ImageAnnotator.tsx
- `canvas-tool-arrow` — components/dock/ImageAnnotator.tsx
- `canvas-tool-freehand` — components/dock/ImageAnnotator.tsx
- `canvas-tool-rect` — components/dock/ImageAnnotator.tsx
- `canvas-tool-select` — components/dock/ImageAnnotator.tsx
- `canvas-tool-text` — components/dock/ImageAnnotator.tsx
- `canvas-undo` — components/dock/ImageAnnotator.tsx
- `chat-boot-loading` — views/ChatView.tsx
- `chat-task-loading` — views/ChatView.tsx
- `checkpoints-loading` — components/modals/CheckpointsModal.tsx
- `checkpoints-modal` — components/modals/CheckpointsModal.tsx
- `command-palette` — components/CommandPalette.tsx
- `connector-enabled-toggle` — settings/BrowserConnectorSettingsSection.tsx
- `core-modal-about` — components/modals/CoreModals.tsx
- `core-modal-createAutomation` — components/modals/CoreModals.tsx
- `core-modal-newWorkspace` — components/modals/CoreModals.tsx
- `core-modal-quickNotes` — components/modals/CoreModals.tsx
- `cu-browser-toggle` — settings/ComputerUseSettingsPanel.tsx
- `cu-enable-toggle` — settings/ComputerUseSettingsPanel.tsx
- `file-access-risk` — components/FileAccessChip.tsx
- `help-button` — components/HelpButton.tsx
- `home-launching` — views/NewTaskView.tsx
- `manage-models-modal` — components/modals/ManageModelsModal.tsx
- `mcp-empty` — components/McpConnectorsPanel.tsx
- `mcp-loading` — components/McpConnectorsPanel.tsx
- `notif-automationResult` — settings/SettingsPages.tsx
- `notif-goalLimit` — settings/SettingsPages.tsx
- `notif-permissionRequest` — settings/SettingsPages.tsx
- `notif-waitingForAnswer` — settings/SettingsPages.tsx
- `permissions-loading` — settings/PermissionsSettingsPanel.tsx
- `plugin-mcp-app-frame` — components/mcpApps/PluginAppModal.tsx
- `plugin-mcp-app-modal` — components/mcpApps/PluginAppModal.tsx
- `plugins-error` — components/PluginsPanel.tsx<br>views/SecondaryViews.tsx
- `plugins-loading` — views/SecondaryViews.tsx
- `preview-add-to-chat` — components/dock/PreviewPanel.tsx
- `preview-annotate-toggle` — components/dock/PreviewPanel.tsx
- `preview-close` — components/CommandPalette.tsx<br>components/WorkspaceFilesPanel.tsx<br>components/dock/PreviewPanel.tsx
- `preview-copy-content` — components/dock/PreviewPanel.tsx
- `preview-copy-path` — components/dock/PreviewPanel.tsx
- `preview-line-numbers` — components/dock/PreviewPanel.tsx
- `preview-md-source` — components/dock/PreviewPanel.tsx
- `preview-modal` — components/dock/PreviewPanel.tsx
- `preview-office-loading` — components/dock/OfficePreview.tsx
- `preview-open` — components/dock/PreviewPanel.tsx
- `preview-pdf-fit` — components/dock/PreviewPanel.tsx
- `preview-pdf-next` — components/dock/PreviewPanel.tsx
- `preview-pdf-prev` — components/dock/PreviewPanel.tsx
- `preview-pdf-zoom-in` — components/dock/PreviewPanel.tsx
- `preview-pdf-zoom-out` — components/dock/PreviewPanel.tsx
- `preview-reveal` — components/dock/PreviewPanel.tsx
- `preview-rotate` — components/dock/PreviewPanel.tsx
- `preview-switch-browser` — components/dock/PreviewPanel.tsx
- `preview-toc-toggle` — components/dock/PreviewPanel.tsx
- `preview-wrap` — components/dock/PreviewPanel.tsx
- `preview-zoom-fit` — components/dock/PreviewPanel.tsx
- `preview-zoom-in` — components/dock/PreviewPanel.tsx
- `preview-zoom-out` — components/dock/PreviewPanel.tsx
- `right-dock-artifact-item` — components/dock/DockSections.tsx
- `right-dock-source-item` — components/dock/DockSections.tsx
- `right-dock-subagent-model` — components/RightDock.tsx
- `settings-browser-allow-agent` — settings/BuiltInBrowserSettingsPanel.tsx
- `settings-browser-allow-downloads` — settings/BuiltInBrowserSettingsPanel.tsx
- `settings-browser-links` — settings/BuiltInBrowserSettingsPanel.tsx
- `share-dialog` — components/modals/ShareDialog.tsx
- `shortcuts-help-modal` — components/ShortcutsHelpModal.tsx
- `sidebar-slow-banner` — components/Sidebar.tsx
- `sidebar-tasks-loading` — components/Sidebar.tsx
- `sites-loading` — components/SitesModal.tsx
- `sites-modal` — components/SitesModal.tsx
- `skills-empty` — views/SecondaryViews.tsx
- `skills-loading` — views/SecondaryViews.tsx
- `subagent-loading` — components/transcript/SubagentCard.tsx
- `taskRuntime-recoverableSideTasks` — settings/TaskRuntimeSettingsPanel.tsx
- `taskRuntime-skillEvolutionSuggestions` — settings/TaskRuntimeSettingsPanel.tsx
- `tool-file-chip` — components/transcript/ToolGroup.tsx
- `tool-input-json` — components/transcript/ToolGroup.tsx
- `tools-card-browser` — components/WorkspaceToolsButtons.tsx
- `tools-card-files` — components/WorkspaceToolsButtons.tsx
- `tools-card-more` — components/WorkspaceToolsButtons.tsx
- `tools-card-terminal` — components/WorkspaceToolsButtons.tsx
- `usage-by-day` — settings/UsageSettingsPanel.tsx
- `usage-by-model` — settings/UsageSettingsPanel.tsx
- `usage-by-session` — settings/UsageSettingsPanel.tsx
- `user-attachment` — components/transcript/UserMessage.tsx
- `wiki-auto-update-toggle` — views/RepoWikiView.tsx
- `wiki-error` — views/RepoWikiView.tsx
- `wiki-loading` — views/RepoWikiView.tsx
- `wiki-sources-toggle` — views/RepoWikiView.tsx
- `worktrees-autodelete-toggle` — settings/CodingAndDevicesPanels.tsx
- `worktrees-fetch-toggle` — settings/CodingAndDevicesPanels.tsx
