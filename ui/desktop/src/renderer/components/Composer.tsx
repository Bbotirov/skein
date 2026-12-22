import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Plus,
  Paperclip,
  AlertTriangle,
  ShieldCheck,
  ShieldAlert,
  ChevronDown,
  ChevronRight,
  ArrowUp,
  ListPlus,
  Square,
  Target,
  ListTodo,
  History,
  Puzzle,
  Sparkles,
  Laptop,
  Folder,
  Check,
  Settings,
  X,
  File as FileIcon,
  Upload,
  Minimize2,
  Bot,
  Users,
  FolderPlus,
  Presentation,
  Bookmark,
  Trash2,
  Globe,
  GitFork,
  Camera,
  MessageSquarePlus,
} from 'lucide-react';
import {
  deleteCustomSnippet,
  filterPromptSnippets,
  loadPromptSnippets,
  saveCustomSnippet,
  type PromptSnippet,
} from '../../shared/promptSnippets';
import { Menu, MenuItem } from './ui/Menu';
import { computeTaskTokenMetrics, formatTokenCount, formatTokPerSec } from '../../shared/tokenSpeed';
import type { MessageAttachment } from '../../shared/chat';
import type { SkillDescriptor } from '../../shared/knowledge';
import type { LocalSubagentProfile } from '../../shared/subagents';
import {
  DND_MIME_ATTACHMENT_ID,
  hasExternalFileTransfer,
} from '../../shared/dnd';
import type { ModelDescriptor } from '../../shared/models';
import { hostOf } from '../../shared/modelEndpoint';
import { extractAtFileQuery, insertAtFileSelection } from '../../shared/atFile';
import type { WorkspaceFileEntry } from '../../shared/workspaceTools';
import {
  loadFallbackConfig,
  saveFallbackConfig,
  type ModelFallbackConfig,
} from '../../shared/modelFallback';
import { type ThinkingEffort } from '../../shared/settings';
import { resolveAllowedEfforts } from '../../qoderBridge/effortMapping';
import { canAdoptFallbackModel } from '../store/modelSelection';
import { useAppStore } from '../store/appStore';
import { useLightboxStore } from '../store/lightboxStore';
import { useSettingsStore } from '../store/settingsStore';
import { useSessionStore, type PermissionMode } from '../store/sessionStore';
import { useGoalStore, useTaskGoal } from '../store/goalStore';
import { formatGoalProgress } from '../../shared/goal';
import { selectionLabel } from '../../shared/agents';
import { ingestDroppedOrPickedFiles } from '../utils/dndFiles';
import { ContextMeter } from './ContextMeter';
import { SlashMenu, isSlashItemDisabled } from './composer/SlashMenu';
import { ContextPopover } from './composer/ContextPopover';
import { ComposerTokenMetrics } from './composer/ComposerTokenMetrics';
import { ComposerAttachmentTile } from './composer/ComposerAttachmentTile';
import { Select } from './ui/Select';
import {
  SLASH_ACTIONS,
  buildSlashItems,
  chipFromItem,
  composeSlashPrompt,
  filterSlashItems,
  arrangeSlashItems,
  pushSlashRecent,
  readSlashRecents,
  removeSlashToken,
  slashTokenAt,
  type SlashCategory,
  type SlashChip,
  type SlashItem,
} from './composer/slashItems';
import { ModelBrandIcon } from './ModelBrandIcon';
import { activePlugins, startCreatePluginTask, usePluginsSnapshot } from '../hooks/usePlugins';
import { cleanBridgeError } from '../utils/worktreeMessages';
import { createSideTask, rootTaskId } from '../utils/sideTaskActions';

export type ComposerAttachment = MessageAttachment;

export interface ComposerProps {
  /** Turn measurements, drawn in the footer row so a chat has one status line. */
  status?: React.ReactNode;
  mode: 'new-task' | 'chat';
  isStreaming?: boolean;
  contextPercent?: number;
  onSend: (text: string, attachments: ComposerAttachment[]) => void | Promise<void>;
  onStop?: () => void;
  onScrollToBottom?: () => void;
  /** Manual compaction of the current task (`/compact`); omitted on the new-task screen. */
  onCompact?: () => Promise<boolean> | void;
  /** New Goose session in the same workspace, old one kept in history (`/clear`). */
  onClear?: () => void;
  /** Unsent text is kept per key (the task id) across task switches. */
  draftKey?: string;
  /** S25: prompts waiting for the running turn (Input while running: Queue). */
  queuedCount?: number;
  onClearQueue?: () => void;
  /** Queued prompt texts, in run order; with onRemoveQueued the counter opens a list. */
  queuedPrompts?: string[];
  onRemoveQueued?: (index: number) => void;
  /** S22a-A: Local / Worktree mode of a new task (existing tasks keep the mode they were created with). */
  taskMode?: 'local' | 'worktree';
  onTaskModeChange?: (mode: 'local' | 'worktree') => void;
  worktreeEligible?: boolean;
  worktreeChecking?: boolean;
  worktreeReason?: string;
  worktreeName?: string;
  onWorktreeNameChange?: (name: string) => void;
  /** S22a-C: side tasks inherit the permission preset of the main task and cannot widen it. */
  permissionLocked?: boolean;
  lockedPermissionMode?: PermissionMode;
}

const composerDrafts = new Map<string, string>();

export const Composer: React.FC<ComposerProps> = ({
  mode,
  isStreaming = false,
  contextPercent = 0,
  onSend,
  onStop,
  onScrollToBottom,
  status,
  onCompact,
  onClear,
  draftKey,
  queuedCount = 0,
  onClearQueue,
  queuedPrompts,
  onRemoveQueued,
  taskMode = 'local',
  onTaskModeChange,
  worktreeEligible = false,
  worktreeChecking = false,
  worktreeReason,
  worktreeName = '',
  onWorktreeNameChange,
  permissionLocked = false,
  lockedPermissionMode,
}) => {
  const { t } = useTranslation();
  const sendHintId = useId();
  const inputPolicy = useSettingsStore((s) => s.settings.taskRuntime.inputWhileRunning);
  const [queueListOpen, setQueueListOpen] = useState(false);
  const [text, setText] = useState(() => (draftKey && composerDrafts.get(draftKey)) || '');
  const draftKeyRef = useRef(draftKey);
  useEffect(() => {
    if (draftKeyRef.current === draftKey) return;
    draftKeyRef.current = draftKey;
    setText((draftKey && composerDrafts.get(draftKey)) || '');
  }, [draftKey]);
  useEffect(() => {
    const key = draftKeyRef.current;
    if (!key) return;
    if (text) composerDrafts.set(key, text);
    else composerDrafts.delete(key);
  }, [text]);
  const [openMenu, setOpenMenu] = useState<'plus' | 'permissions' | 'model' | 'effort' | 'context' | null>(null);
  const [plusMenuStyle, setPlusMenuStyle] = useState<React.CSSProperties>({});
  const [fallbackCfg, setFallbackCfg] = useState<ModelFallbackConfig>(() => loadFallbackConfig());
  const [plusSubmenu, setPlusSubmenu] = useState<'plugin' | 'skill' | 'snippets' | null>(null);
  const [workspaceMenuOpen, setWorkspaceMenuOpen] = useState(false);
  const [metricsCollapsed, setMetricsCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('skein.ui.composer.tokenMetricsCollapsed') === '1';
    } catch {
      return false;
    }
  });
  const [workspaceMenuStyle, setWorkspaceMenuStyle] = useState<React.CSSProperties>({});
  const workspaceBtnRef = useRef<HTMLButtonElement>(null);
  const [historyFilter, setHistoryFilter] = useState('');
  const [skillFilter, setSkillFilter] = useState('');
  const [skillIndex, setSkillIndex] = useState(0);
  const [snippets, setSnippets] = useState<PromptSnippet[]>(() => loadPromptSnippets());
  const [snippetFilter, setSnippetFilter] = useState('');
  const [showNewSnippetForm, setShowNewSnippetForm] = useState(false);
  const [newSnippetTitle, setNewSnippetTitle] = useState('');
  const [newSnippetBody, setNewSnippetBody] = useState('');
  const [isDragOver, setIsDragOver] = useState(false);
  const [draggingAttId, setDraggingAttId] = useState<string | null>(null);
  const [dragOverAttId, setDragOverAttId] = useState<string | null>(null);
  const [chips, setChips] = useState<SlashChip[]>([]);
  const [slashSources, setSlashSources] = useState<{ skills: SkillDescriptor[]; agents: LocalSubagentProfile[] }>({ skills: [], agents: [] });
  const [slashCategory, setSlashCategory] = useState<SlashCategory | 'all'>('all');
  const [slashIndex, setSlashIndex] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [atDismissed, setAtDismissed] = useState(false);
  const [atIndex, setAtIndex] = useState(0);
  const [atFiles, setAtFiles] = useState<WorkspaceFileEntry[]>([]);
  const [caret, setCaret] = useState(0);
  const [creatingTask, setCreatingTask] = useState(false);
  const [appshotBusy, setAppshotBusy] = useState(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const onInsert = (ev: Event) => {
      const detail = (ev as CustomEvent<{ text?: string; focus?: boolean }>).detail;
      const incoming = detail?.text;
      if (!incoming) return;
      setText((prev) => (prev ? `${prev.trimEnd()}\n\n${incoming}` : incoming));
      if (detail?.focus) {
        window.requestAnimationFrame(() => textareaRef.current?.focus());
      }
    };
    window.addEventListener('skein:composer-insert', onInsert);
    return () => window.removeEventListener('skein:composer-insert', onInsert);
  }, []);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const controlsRef = useRef<HTMLDivElement>(null);
  const dragDepthRef = useRef(0);

  const navigate = useAppStore((s) => s.navigate);
  const windowWidth = useAppStore((s) => s.windowWidth);
  const narrowComposer = windowWidth < 780;
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const addComposerAttachments = useSessionStore((s) => s.addComposerAttachments);
  const enqueueComposerAttachment = useSessionStore((s) => s.enqueueComposerAttachment);
  const captureAppShotIntoComposer = async () => {
    if (appshotBusy) return;
    setAppshotBusy(true);
    try {
      const payload = await window.qoder.computerUse.captureAppShot({ allowSelf: true });
      enqueueComposerAttachment(payload.attachment);
      pushToast(t('s22a.appshot.capturedToast', { title: payload.window.title || payload.window.app }), 'success');
    } catch (err) {
      pushToast(t('s22a.appshot.failed', { message: cleanBridgeError(err) }), 'error');
    } finally {
      setAppshotBusy(false);
    }
  };
  /** S20-B: Alt held on "Add file" sends every picked file by path. */
  const attachFromDialog = async (kind: 'file' | 'folder', byPath = false) => {
    setOpenMenu(null);
    try {
      const picked = await window.qoder.attach.pick(kind);
      if (picked.length === 0) return;
      const merged = addComposerAttachments(byPath && kind === 'file' ? picked.map((p) => ({ ...p, byPath: true })) : picked);
      const skipped = [...merged.skippedDuplicates, ...merged.skippedOversize, ...merged.skippedCountLimit, ...merged.skippedTotalSize];
      if (skipped.length > 0) pushToast(t('attachPlus.skipped', { names: skipped.join(', ') }), 'error');
    } catch (err) {
      pushToast(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err), 'error');
    }
  };

  const settings = useSettingsStore((s) => s.settings);
  const tasks = useSessionStore((s) => s.tasks);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const setActiveWorkspaceId = useSessionStore((s) => s.setActiveWorkspaceId);
  const setActiveTaskId = useSessionStore((s) => s.setActiveTaskId);
  const taskDisabledSkills = useSessionStore((s) => s.taskDisabledSkills);
  const permissionMode = useSessionStore((s) => s.permissionMode);
  const setPermissionMode = useSessionStore((s) => s.setPermissionMode);
  const planMode = useSessionStore((s) => s.planMode);
  const goalTaskId = mode === 'chat' ? activeTaskId : null;
  const taskGoal = useTaskGoal(goalTaskId);
  const openGoalEditor = useGoalStore((s) => s.openEditor);
  const homeSelection = useAppStore((s) => (mode === 'new-task' ? s.homeSelection : null));
  const setHomeSelection = useAppStore((s) => s.setHomeSelection);
  const togglePlanMode = useSessionStore((s) => s.togglePlanMode);
  const selectedModelId = useSessionStore((s) => s.selectedModelId);
  const selectedEffort = useSessionStore((s) => s.selectedEffort);
  const activeAvailableEfforts = useSessionStore((s) => s.activeAvailableEfforts);
  const sessionHydrated = useSessionStore((s) => s.hydrated);
  const settingsLoaded = useSettingsStore((s) => s.loaded);
  const setSelectedModel = useSessionStore((s) => s.setSelectedModel);
  const setSelectedEffort = useSessionStore((s) => s.setSelectedEffort);
  const pendingAttachments = useSessionStore((s) => s.pendingComposerAttachments);
  const removePendingAttachment = useSessionStore((s) => s.removeComposerAttachment);
  const reorderComposerAttachments = useSessionStore((s) => s.reorderComposerAttachments);
  const clearPendingAttachments = useSessionStore((s) => s.clearComposerAttachments);

  const allAttachments = pendingAttachments;

  const availableModels = useMemo<ModelDescriptor[]>(() => {
    const customList: ModelDescriptor[] = settings.model.customModels.map((cm) => {
      const prov = settings.model.providers.find((p) => p.id === cm.providerId);
      return {
        id: cm.id,
        name: cm.label || cm.model,
        providerId: cm.providerId,
        providerName: prov ? hostOf(prov.baseUrl) || prov.label || cm.providerId : cm.providerId,
        providerColor: '#73CD94',
        isDefault: false,
        rateLabel: cm.inputPricePer1M ? `$${cm.inputPricePer1M}/1M` : 'BYOK',
        maxContextWindow: cm.maxContextWindow ?? cm.contextWindow ?? 200000,
        defaultContextWindow: cm.contextWindow ?? 128000,
        supportsThinking: cm.capabilities.includes('thinking'),
        defaultThinking: cm.capabilities.includes('thinking'),
        defaultEffort: settings.model.defaultReasoningEffort,
        capabilities: cm.capabilities,
      };
    });
    return customList.filter((m) => settings.model.overrides[m.id]?.visible !== false);
  }, [settings.model]);

  // Clean install: no model until the user adds one; sending stays off and the picker offers Add model.
  const activeModel: ModelDescriptor | undefined =
    availableModels.find((m) => m.id === selectedModelId) ?? availableModels[0];
  const hasModel = Boolean(activeModel);
  const fallbackModelId = activeModel && activeModel.id !== selectedModelId ? activeModel.id : null;
  useEffect(() => {
    // S29-K2: only follow the fallback after settings and sessions hydrated; writing the fallback
    // before hydration replaced the saved defaultModelId with customModels[0] on every restart.
    if (fallbackModelId && canAdoptFallbackModel(fallbackModelId, sessionHydrated, settingsLoaded)) {
      setSelectedModel(fallbackModelId);
    }
  }, [fallbackModelId, sessionHydrated, settingsLoaded, setSelectedModel]);

  const activeTask = tasks.find((t) => t.id === activeTaskId) ?? null;
  const hasMeasuredTurns = (activeTask?.messages ?? []).some((m) => m.role === 'assistant' && ((m.usage?.inputTokens ?? 0) > 0 || (m.usage?.outputTokens ?? 0) > 0));
  const acpEfforts = activeTask ? activeTask.availableEfforts : activeAvailableEfforts;
  const activeModelOverride = activeModel ? settings.model.overrides[activeModel.id] : undefined;
  const effortSupported =
    Boolean(activeModel?.supportsThinking) &&
    activeModelOverride?.thinking !== false &&
    !(Array.isArray(acpEfforts) && acpEfforts.length === 0);
  const allowedEfforts: ThinkingEffort[] = useMemo(
    () => (effortSupported ? resolveAllowedEfforts(acpEfforts, true) : []),
    [effortSupported, acpEfforts],
  );
  const effectiveEffort: ThinkingEffort =
    allowedEfforts.includes(selectedEffort)
      ? selectedEffort
      : allowedEfforts[0] ?? 'medium';

  const activeWorkspace = workspaces.find((w) => w.id === activeWorkspaceId) ?? null;
  // A send already creates a session; preparing another one next to it makes both wait.
  const draftStarted = mode === 'new-task' && taskMode !== 'worktree' && !creatingTask && text.trim().length > 0;
  const draftCwd = activeWorkspace?.path ?? '';
  useEffect(() => {
    if (!draftStarted) return;
    const timer = setTimeout(() => void window.qoder?.sessions?.prepare?.(draftCwd).catch(() => undefined), 150);
    return () => clearTimeout(timer);
  }, [draftStarted, draftCwd]);
  const effortLabel = (eff: string): string => t(`composer.effort${eff.charAt(0).toUpperCase()}${eff.slice(1)}`);
  const toggleMetricsCollapsed = () => {
    setMetricsCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('skein.ui.composer.tokenMetricsCollapsed', next ? '1' : '0');
      } catch {
        // storage unavailable: keep the in-memory state
      }
      return next;
    });
  };
  const openWorkspacePicker = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (workspaceMenuOpen) {
      setWorkspaceMenuOpen(false);
      return;
    }
    setOpenMenu(null);
    const rect = e.currentTarget.getBoundingClientRect();
    const openUp = window.innerHeight - rect.bottom < 280;
    setWorkspaceMenuStyle({
      left: Math.max(8, Math.min(rect.left, window.innerWidth - 260)),
      top: openUp ? undefined : rect.bottom + 4,
      bottom: openUp ? window.innerHeight - rect.top + 4 : undefined,
      minWidth: 240,
    });
    setWorkspaceMenuOpen(true);
  };
  const slashCwd = activeTask?.cwd || activeWorkspace?.path;

  const slashToken = slashDismissed ? null : slashTokenAt(text, caret);
  const query = slashToken ? slashToken.query : null;
  const slashOpen = query !== null;
  const atMatch = !slashOpen && !atDismissed ? extractAtFileQuery(text, caret) : null;
  const atQuery = atMatch?.query ?? null;

  useEffect(() => {
    if (atQuery === null || typeof window === 'undefined' || !window.qoder?.files) {
      setAtFiles([]);
      return;
    }
    let alive = true;
    const cwdParam = slashCwd || null;
    const req = atQuery
      ? window.qoder.files.search(cwdParam, atQuery).then((res) => res.hits.slice(0, 12))
      : window.qoder.files.list(cwdParam, '').then((res) => res.entries.filter((e) => e.kind === 'file').slice(0, 12));
    void req
      .then((list) => {
        if (alive) {
          setAtFiles(list);
          setAtIndex(0);
        }
      })
      .catch(() => {
        if (alive) setAtFiles([]);
      });
    return () => {
      alive = false;
    };
  }, [atQuery, slashCwd]);

  const atOpen = atMatch !== null && atFiles.length > 0;

  const pickAtFile = (entry: WorkspaceFileEntry) => {
    if (!atMatch) return;
    const applied = insertAtFileSelection(text, atMatch.start, atMatch.end, entry.rel);
    setText(applied.nextText);
    setCaret(applied.nextCaret);
    setAtDismissed(true);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(applied.nextCaret, applied.nextCaret);
    });
  };

  const loadSlashSources = slashOpen || openMenu === 'plus';
  useEffect(() => {
    if (!loadSlashSources || typeof window === 'undefined' || !window.qoder) return;
    let cancelled = false;
    void Promise.all([
      window.qoder.knowledge?.listSkills(slashCwd).catch(() => [] as SkillDescriptor[]) ?? Promise.resolve([] as SkillDescriptor[]),
      window.qoder.subagents?.listLocal(slashCwd).catch(() => [] as LocalSubagentProfile[]) ?? Promise.resolve([] as LocalSubagentProfile[]),
    ]).then(([skills, agents]) => {
      if (!cancelled) setSlashSources({ skills, agents });
    });
    return () => {
      cancelled = true;
    };
  }, [loadSlashSources, slashCwd]);

  const taskDisabledSet = useMemo(
    () => new Set(activeTaskId ? (taskDisabledSkills[activeTaskId] ?? []) : []),
    [activeTaskId, taskDisabledSkills],
  );
  const activeSkillsForTask = useMemo(
    () => slashSources.skills.filter((s) => s.enabled && !taskDisabledSet.has(s.slug)),
    [slashSources.skills, taskDisabledSet],
  );

  const slashItems = useMemo(() => {
    const actions = SLASH_ACTIONS.filter((a) => (a.action === 'compact' ? Boolean(onCompact) : Boolean(onClear)));
    return buildSlashItems(activeSkillsForTask, slashSources.agents, actions);
  }, [activeSkillsForTask, slashSources.agents, onCompact, onClear]);
  const slashDisplay = useSettingsStore((s) => s.settings.taskRuntime.slashCommandDisplay);
  const [slashRecents, setSlashRecents] = useState<string[]>(() => readSlashRecents());
  const effectiveSlashCategory = slashDisplay === 'flat' ? 'all' : slashCategory;
  const arrangedSlash = useMemo(
    () =>
      query === null
        ? { items: [], recentCount: 0 }
        : arrangeSlashItems(filterSlashItems(slashItems, query, effectiveSlashCategory), slashDisplay, effectiveSlashCategory === 'all' ? slashRecents : [], query),
    [slashItems, query, effectiveSlashCategory, slashDisplay, slashRecents],
  );
  const visibleSlashItems = arrangedSlash.items;

  useEffect(() => {
    setSlashIndex(0);
  }, [query, slashCategory]);

  const composerPrefill = useSessionStore((s) => s.composerPrefill);
  useEffect(() => {
    if (!composerPrefill) return;
    setText(composerPrefill.text);
    useSessionStore.getState().setComposerPrefill(null);
    requestAnimationFrame(() => {
      const el = textareaRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    });
  }, [composerPrefill]);

  const { snapshot: pluginsSnapshot } = usePluginsSnapshot(plusSubmenu === 'plugin');
  const pluginChatItems = useMemo(
    () =>
      activePlugins(pluginsSnapshot).flatMap((p) => [
        ...p.entrypoints
          .filter((e) => e.kind === 'chat' && e.action === 'prompt' && e.prompt)
          .map((e) => ({ key: `${p.id}:ep:${e.label}`, plugin: p.id, label: e.label, prompt: e.prompt as string })),
        ...p.commands.map((c) => ({ key: `${p.id}:cmd:${c.name}`, plugin: p.id, label: `/${c.name}`, prompt: c.prompt })),
      ]),
    [pluginsSnapshot],
  );

  const pickSlashItem = (item: SlashItem) => {
    if (isSlashItemDisabled(item, isStreaming)) return;
    setSlashRecents(pushSlashRecent(item.id));
    const rest = slashToken ? removeSlashToken(text, slashToken) : { text: '', caret: 0 };
    setText(rest.text);
    setCaret(rest.caret);
    requestAnimationFrame(() => textareaRef.current?.setSelectionRange(rest.caret, rest.caret));
    setSlashCategory('all');
    if (item.action === 'compact') onCompact?.();
    else if (item.action === 'clear') onClear?.();
    else setChips((cs) => (cs.some((c) => c.id === item.id) ? cs : [...cs, chipFromItem(item)]));
    textareaRef.current?.focus();
  };

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    const maxH = Math.round(window.innerHeight * 0.36);
    el.style.height = `${Math.min(Math.max(el.scrollHeight, 44), maxH)}px`;
  }, [text]);

  useEffect(() => {
    if (!openMenu) return;
    const onDown = (e: MouseEvent) => {
      if (controlsRef.current && !controlsRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
        setPlusSubmenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setPlusSubmenu(null);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenu]);

  useEffect(() => {
    const resetDragState = () => {
      dragDepthRef.current = 0;
      setIsDragOver(false);
      setDraggingAttId(null);
      setDragOverAttId(null);
    };
    window.addEventListener('dragend', resetDragState);
    window.addEventListener('drop', resetDragState);
    return () => {
      window.removeEventListener('dragend', resetDragState);
      window.removeEventListener('drop', resetDragState);
    };
  }, []);

  const composerHasInput = text.trim().length > 0 || chips.length > 0 || pendingAttachments.length > 0;

  const handleSubmit = (fromKeyboard = false) => {
    // S25: while a turn runs, a non-empty prompt goes through Input-while-running (queue by default);
    // Enter on an empty composer never stops the turn, only the Stop button does.
    if (isStreaming && !composerHasInput) {
      if (!fromKeyboard) onStop?.();
      return;
    }
    if (!hasModel) {
      setOpenModal('addModel');
      return;
    }
    const trimmed = composeSlashPrompt(chips, text);
    const combined = [...pendingAttachments];
    if (!trimmed && combined.length === 0) return;
    const clear = () => {
      setText('');
      setChips([]);
      clearPendingAttachments();
    };
    if (mode === 'new-task') {
      if (creatingTask) return;
      // S22a-A: creating a worktree can fail (git); the draft and attachments stay until the task really exists.
      setCreatingTask(true);
      void Promise.resolve(onSend(trimmed, combined))
        .then(clear)
        .catch((err) => {
          pushToast(cleanBridgeError(err), 'error');
        })
        .finally(() => setCreatingTask(false));
      return;
    }
    onSend(trimmed, combined);
    clear();
  };

  const addFiles = (files: FileList | File[], byPath = false) => {
    void ingestDroppedOrPickedFiles(files, { byPath });
  };

  const effectivePermission: PermissionMode = permissionLocked && lockedPermissionMode ? lockedPermissionMode : permissionMode;
  const permColor =
    effectivePermission === 'fullAccess'
      ? 'var(--danger-soft)'
      : effectivePermission === 'autoApprove'
        ? 'var(--accent)'
        : 'var(--text-secondary)';
  const permIcon =
    effectivePermission === 'fullAccess' ? (
      <AlertTriangle size={13} style={{ flexShrink: 0 }} />
    ) : effectivePermission === 'autoApprove' ? (
      <ShieldAlert size={13} style={{ flexShrink: 0 }} />
    ) : (
      <ShieldCheck size={13} style={{ flexShrink: 0 }} />
    );

  return (
    <div style={{ width: '100%', maxWidth: 'var(--content-max-width)', margin: '0 auto', position: 'relative' }} ref={controlsRef}>
      {mode === 'new-task' && taskMode === 'worktree' && (
        <div
          data-testid="composer-worktree-note"
          style={{
            marginBottom: 8,
            padding: '7px 10px',
            borderRadius: 10,
            border: '1px solid var(--accent-border, var(--border-subtle))',
            background: 'var(--accent-dim)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            fontSize: 12,
            color: 'var(--text-secondary)',
          }}
        >
          <GitFork size={13} style={{ color: 'var(--accent)', flexShrink: 0 }} />
          <span style={{ flex: '1 1 240px', minWidth: 0 }}>{t('s22a.worktrees.note')}</span>
          {onWorktreeNameChange && (
            <input
              className="qv-input"
              data-testid="composer-worktree-name"
              aria-label={t('s22a.worktrees.nameLabel')}
              placeholder={t('s22a.worktrees.namePlaceholder')}
              value={worktreeName}
              maxLength={40}
              onChange={(e) => onWorktreeNameChange(e.target.value)}
              style={{ height: 26, fontSize: 12, width: 240, maxWidth: '100%' }}
            />
          )}
        </div>
      )}
      <div
        data-testid="composer-drop-zone"
        data-drag-over={isDragOver ? 'true' : 'false'}
        className="qv-drop-zone"
        onDragEnter={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          dragDepthRef.current += 1;
          setIsDragOver(true);
        }}
        onDragOver={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          if (!isDragOver) setIsDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
          if (dragDepthRef.current === 0) {
            setIsDragOver(false);
          }
        }}
        onDrop={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types) && e.dataTransfer.files.length === 0) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          dragDepthRef.current = 0;
          setIsDragOver(false);
          if (e.dataTransfer.files.length > 0) {
            // S20-B: Alt while dropping → by path for any file.
            addFiles(e.dataTransfer.files, e.altKey);
          }
        }}
        style={{
          position: 'relative',
          borderRadius: 16,
          background: isDragOver ? 'var(--accent-dim)' : 'var(--bg-container)',
          border: isDragOver ? '1.5px dashed var(--accent)' : '1px solid var(--border-default)',
          padding: '12px 13px 9px',
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        {isDragOver && (
          <div
            data-testid="composer-drop-hint"
            style={{
              position: 'absolute',
              top: 8,
              right: 12,
              padding: '2px 8px',
              borderRadius: 6,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--accent)',
              color: 'var(--accent)',
              fontSize: 11.5,
              fontWeight: 500,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              pointerEvents: 'none',
              zIndex: 10,
            }}
          >
            <Upload size={12} />
            <span>{t('composer.dropFilesHint')}</span>
          </div>
        )}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 44,
            height: 2,
            borderRadius: 2,
            background: 'var(--border-strong)',
            opacity: 0.6,
          }}
        />
        {slashOpen && (
          <SlashMenu
            items={visibleSlashItems}
            activeIndex={slashIndex}
            category={effectiveSlashCategory}
            display={slashDisplay}
            recentCount={arrangedSlash.recentCount}
            isStreaming={isStreaming}
            onCategory={setSlashCategory}
            onHover={setSlashIndex}
            onPick={pickSlashItem}
          />
        )}
        {atOpen && (
          <div className="menu-popup qv-at-file-menu" data-testid="composer-at-file-menu" role="listbox">
            <div className="palette-group">{t('s26.p2.atFilesTitle')}</div>
            {atFiles.map((entry, idx) => (
              <button
                key={entry.rel}
                type="button"
                role="option"
                aria-selected={idx === atIndex}
                className="menu-item"
                data-testid={`composer-at-file-${idx}`}
                style={{ background: idx === atIndex ? 'var(--bg-active)' : undefined }}
                onMouseEnter={() => setAtIndex(idx)}
                onClick={() => pickAtFile(entry)}
              >
                <span className="menu-item-left" style={{ minWidth: 0 }}>
                  <FileIcon size={13} />
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {entry.rel}
                  </span>
                </span>
              </button>
            ))}
          </div>
        )}
        {(taskGoal || planMode || allAttachments.length > 0 || chips.length > 0 || homeSelection) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {homeSelection && (
              <span
                data-testid="home-agent-chip"
                data-kind={homeSelection.kind}
                data-agent-id={homeSelection.id}
                className="home-agent-chip"
                title={homeSelection.kind === 'team' ? t('homeAgents.teamChipHint') : t('homeAgents.agentChipHint')}
              >
                {homeSelection.kind === 'team' ? <Users size={11} /> : <Bot size={11} />}
                {selectionLabel(homeSelection)}
                <button type="button" data-testid="home-agent-chip-remove" aria-label={t('homeAgents.clear')} onClick={() => setHomeSelection(null)}>
                  <X size={11} />
                </button>
              </span>
            )}
            {chips.map((chip) => (
              <span
                key={chip.id}
                data-testid="composer-slash-chip"
                data-category={chip.category}
                data-name={chip.name}
                style={{
                  fontSize: 11.5,
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: chip.category === 'agents' ? 'var(--info-dim)' : 'var(--accent-dim)',
                  color: chip.category === 'agents' ? 'var(--info)' : 'var(--accent)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  fontFamily: 'var(--font-mono)',
                }}
              >
                /{chip.name}
                <button
                  type="button"
                  data-testid="composer-slash-chip-remove"
                  aria-label={t('slash.removeChip', { name: chip.name })}
                  onClick={() => setChips((cs) => cs.filter((c) => c.id !== chip.id))}
                >
                  <X size={11} />
                </button>
              </span>
            ))}
            {taskGoal && goalTaskId && (
              <button
                type="button"
                data-testid="composer-goal-state"
                data-goal-status={taskGoal.status}
                title={taskGoal.text}
                onClick={() => openGoalEditor(goalTaskId)}
                style={{
                  fontSize: 11.5,
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: taskGoal.status === 'limit_reached' ? 'var(--warn-dim, var(--accent-dim))' : 'var(--accent-dim)',
                  color: 'var(--accent)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  maxWidth: 320,
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                <Target size={12} /> {t('goal.chip')}: {taskGoal.text.split('\n')[0].slice(0, 48)} · {formatGoalProgress(taskGoal)}
              </button>
            )}
            {planMode && (
              <span
                data-testid="composer-plan-state"
                title={t('planCard.chipOn')}
                style={{
                  fontSize: 11.5,
                  padding: '2px 8px',
                  borderRadius: 6,
                  background: 'var(--info-dim)',
                  color: 'var(--info)',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <ListTodo size={12} /> {t('planCard.composerState')}
                <button type="button" aria-label={t('planCard.chipOff')} onClick={togglePlanMode}><X size={11} /></button>
              </span>
            )}
            {allAttachments.map((att, idx) => (
              <ComposerAttachmentTile
                key={att.id}
                attachment={att}
                sessionId={activeTaskId ?? undefined}
                dragging={draggingAttId === att.id}
                reorderTarget={dragOverAttId === att.id}
                onDragStart={(id) => setDraggingAttId(id)}
                onDragOver={(id, e) => {
                  const hasInternalType = e.dataTransfer?.types
                    ? Array.from(e.dataTransfer.types).includes(DND_MIME_ATTACHMENT_ID)
                    : false;
                  if (!draggingAttId && !hasInternalType) return;
                  e.preventDefault();
                  e.stopPropagation();
                  if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
                  if (dragOverAttId !== id) {
                    setDragOverAttId(id);
                  }
                }}
                onDragLeave={(id) => {
                  if (dragOverAttId === id) {
                    setDragOverAttId(null);
                  }
                }}
                onDrop={(targetId, e) => {
                  const sourceId = e.dataTransfer?.getData(DND_MIME_ATTACHMENT_ID) || draggingAttId;
                  if (!sourceId) return;
                  e.preventDefault();
                  e.stopPropagation();
                  reorderComposerAttachments(sourceId, targetId);
                  setDraggingAttId(null);
                  setDragOverAttId(null);
                }}
                onDragEnd={() => {
                  setDraggingAttId(null);
                  setDragOverAttId(null);
                }}
                onOpenLightbox={() =>
                  useLightboxStore.getState().openLightbox(allAttachments, idx, activeTaskId ?? undefined)
                }
                onRemove={removePendingAttachment}
              />
            ))}
          </div>
        )}

        <textarea
          ref={textareaRef}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setCaret(e.target.selectionStart ?? e.target.value.length);
            setSlashDismissed(false);
            setAtDismissed(false);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart ?? 0)}
          onPaste={(e) => {
            const files = e.clipboardData?.files;
            if (files && files.length > 0) addFiles(files);
          }}
          onKeyDown={(e) => {
            if (slashOpen) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const n = visibleSlashItems.length;
                if (n > 0) setSlashIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
                return;
              }
              if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                const item = visibleSlashItems[slashIndex];
                if (item) {
                  e.preventDefault();
                  pickSlashItem(item);
                  return;
                }
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setSlashDismissed(true);
                return;
              }
            }
            if (atOpen) {
              if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                e.preventDefault();
                const n = atFiles.length;
                if (n > 0) setAtIndex((i) => (i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
                return;
              }
              if ((e.key === 'Enter' && !e.shiftKey) || e.key === 'Tab') {
                const picked = atFiles[atIndex];
                if (picked) {
                  e.preventDefault();
                  pickAtFile(picked);
                  return;
                }
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setAtDismissed(true);
                return;
              }
            }
            if (e.key === 'Backspace' && text === '' && chips.length > 0) {
              setChips((cs) => cs.slice(0, -1));
              return;
            }
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit(true);
            }
          }}
          rows={2}
          placeholder={
            mode === 'new-task'
              ? t('composer.placeholderAsk')
              : isStreaming
                ? t(`s25.composer.placeholderWhileRunning.${inputPolicy}`)
                : t('composer.placeholderContinue')
          }
          style={{
            width: '100%',
            resize: 'none',
            border: 'none',
            outline: 'none',
            background: 'transparent',
            fontSize: 13.5,
            lineHeight: 1.5,
            color: 'var(--text-primary)',
            userSelect: 'text',
          }}
        />

        <input
          ref={fileInputRef}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = '';
          }}
        />

        <div className="composer-toolbar">
          {/* Left controls */}
          <div className="composer-toolbar-left">
            <button
              type="button"
              aria-label={t('s28.composer.addMenuTitle')}
              title={t('s28.composer.addMenuTitle')}
              aria-haspopup="menu"
              aria-expanded={openMenu === 'plus'}
              data-testid="composer-plus-btn"
              onClick={(e) => {
                setPlusSubmenu(null);
                if (openMenu === 'plus') {
                  setOpenMenu(null);
                  return;
                }
                const rect = e.currentTarget.getBoundingClientRect();
                const openUp = window.innerHeight - rect.bottom < 360 && rect.top > 260;
                setPlusMenuStyle({
                  position: 'fixed',
                  left: Math.max(8, Math.min(rect.left, window.innerWidth - 220)),
                  top: openUp ? undefined : rect.bottom + 6,
                  bottom: openUp ? window.innerHeight - rect.top + 6 : undefined,
                  maxHeight: Math.max(180, (openUp ? rect.top : window.innerHeight - rect.bottom) - 12),
                  overflowY: 'auto',
                });
                setOpenMenu('plus');
              }}
              className="composer-tool-btn"
              data-open={openMenu === 'plus' ? 'true' : undefined}
            >
              {openMenu === 'plus' ? <X size={14} aria-hidden="true" /> : <Plus size={14} aria-hidden="true" />}
            </button>

            <button
              type="button"
              title={t('composer.attachFiles')}
              aria-label={t('composer.attachFiles')}
              onClick={() => fileInputRef.current?.click()}
              className="composer-tool-btn composer-tool-btn--plain"
            >
              <Paperclip size={14} aria-hidden="true" />
            </button>

            {permissionLocked ? (
              <span
                className="composer-chip-btn composer-chip-btn--permission composer-chip-btn--accent"
                data-testid="composer-permission-locked"
                data-mode={effectivePermission}
                data-narrow={narrowComposer ? 'true' : undefined}
                style={{ color: permColor }}
                title={t('s22a.sideTasks.permissionLocked')}
              >
                {permIcon}
                <span className="composer-chip-label">{t(`composer.${effectivePermission}`)}</span>
              </span>
            ) : (
              <button
                type="button"
                data-testid="composer-permission-btn"
                aria-label={t('s28.composer.permissionAria', { mode: t(`composer.${effectivePermission}`) })}
                aria-haspopup="menu"
                aria-expanded={openMenu === 'permissions'}
                onClick={() => setOpenMenu(openMenu === 'permissions' ? null : 'permissions')}
                className="composer-chip-btn composer-chip-btn--permission"
                data-narrow={narrowComposer ? 'true' : undefined}
                style={{ color: permColor }}
              >
                {permIcon}
                <span className="composer-chip-label">{t(`composer.${effectivePermission}`)}</span>
                <ChevronDown size={12} style={{ flexShrink: 0 }} aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Right controls */}
          <div className="composer-toolbar-right">
            <div className="composer-toolbar-pair">
              {activeModel ? (
              <button
                type="button"
                data-testid="composer-model-btn"
                aria-label={t('s28.composer.modelAria', { model: activeModel.name })}
                aria-haspopup="menu"
                aria-expanded={openMenu === 'model'}
                onClick={() => setOpenMenu(openMenu === 'model' ? null : 'model')}
                className="composer-chip-btn composer-chip-btn--model"
                data-narrow={narrowComposer ? 'true' : undefined}
              >
                <ModelBrandIcon
                  id={activeModel.id}
                  providerId={activeModel.providerId}
                  color={activeModel.providerColor}
                  size={14}
                />
                <span className="composer-chip-label">{activeModel.name}</span>
              </button>
              ) : (
                <button
                  type="button"
                  data-testid="composer-add-model"
                  aria-label={t('composer.addModel')}
                  onClick={() => setOpenModal('addModel')}
                  className="composer-chip-btn composer-chip-btn--accent"
                >
                  <Plus size={13} aria-hidden="true" />
                  <span>{t('composer.addModel')}</span>
                </button>
              )}

              {effortSupported ? (
                <button
                  type="button"
                  data-testid="composer-effort-btn"
                  aria-label={t('s28.composer.effortAria', { effort: effortLabel(effectiveEffort) })}
                  aria-haspopup="menu"
                  aria-expanded={openMenu === 'effort'}
                  onClick={() => setOpenMenu(openMenu === 'effort' ? null : 'effort')}
                  className="composer-chip-btn composer-chip-btn--effort"
                >
                  <span>{effortLabel(effectiveEffort)}</span>
                  <ChevronDown size={12} aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled
                  data-testid="effort-unavailable"
                  title={t('composer.effortUnavailableHint')}
                  className="composer-chip-btn composer-chip-btn--unavailable"
                >
                  <span>{t('composer.effortUnavailable')}</span>
                </button>
              )}
            </div>

            {isStreaming && composerHasInput && (
              <button
                type="button"
                data-testid="composer-stop"
                aria-label={t('transcript.stop')}
                title={t('transcript.stop')}
                onClick={() => onStop?.()}
                className="composer-send-btn composer-send-btn--stop"
              >
                <Square size={11} fill="currentColor" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              data-testid={isStreaming && composerHasInput ? 'composer-queue-send' : undefined}
              data-policy={isStreaming && composerHasInput ? inputPolicy : undefined}
              aria-label={isStreaming ? (composerHasInput ? t(`s25.composer.sendWhileRunning.${inputPolicy}`) : t('transcript.stop')) : t('s28.composer.sendAria')}
              aria-describedby={!isStreaming && !hasModel ? sendHintId : undefined}
              title={!isStreaming && !hasModel ? t('composer.noModel') : undefined}
              disabled={isStreaming ? composerHasInput && inputPolicy === 'block' : !hasModel || (text.trim().length === 0 && allAttachments.length === 0 && chips.length === 0)}
              onClick={() => handleSubmit()}
              className="composer-send-btn"
            >
              {isStreaming && composerHasInput ? (
                <ListPlus size={15} strokeWidth={2.2} />
              ) : isStreaming ? (
                <Square size={12} fill="currentColor" />
              ) : (
                <ArrowUp size={15} strokeWidth={2.3} />
              )}
            </button>
            {!isStreaming && !hasModel && (
              <span id={sendHintId} className="sr-only">{t('composer.noModel')}</span>
            )}
          </div>
        </div>
      </div>

      {/* Footer line under composer */}
      <div className="composer-footer-line">
        {mode === 'new-task' ? (
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', minWidth: 0 }}>
            <button
              ref={workspaceBtnRef}
              type="button"
              className="composer-workspace-btn"
              data-testid="composer-workspace-picker"
              aria-haspopup="menu"
              aria-expanded={workspaceMenuOpen}
              aria-label={t('s28.composer.workspacePicker')}
              title={t('s28.composer.workspacePicker')}
              onClick={openWorkspacePicker}
            >
              <Folder size={13} aria-hidden="true" />
              <span>{activeWorkspace ? activeWorkspace.name : t('composer.noWorkspaceSelected')}</span>
              <ChevronDown size={12} aria-hidden="true" />
            </button>
            {workspaceMenuOpen && (
              <Menu
                open
                onClose={() => setWorkspaceMenuOpen(false)}
                label={t('s28.composer.workspacePicker')}
                anchorRef={workspaceBtnRef}
                returnFocusRef={workspaceBtnRef}
                className="composer-workspace-menu"
                data-testid="composer-workspace-menu"
                style={workspaceMenuStyle}
              >
                {workspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    role="menuitemradio"
                    tabIndex={-1}
                    aria-checked={activeWorkspaceId === ws.id}
                    className="menu-item s28-menu-item"
                    data-testid={`composer-workspace-option-${ws.id}`}
                    onClick={() => {
                      setActiveWorkspaceId(ws.id);
                      setWorkspaceMenuOpen(false);
                    }}
                  >
                    <span className="menu-item-icon s28-menu-icon" aria-hidden="true">
                      <Folder size={14} />
                    </span>
                    <span className="s28-menu-label">{ws.name}</span>
                    {activeWorkspaceId === ws.id && <Check size={14} aria-hidden="true" />}
                  </button>
                ))}
                {workspaces.length > 0 && <div className="menu-separator" role="separator" />}
                <MenuItem
                  icon={<Plus size={14} aria-hidden="true" />}
                  data-testid="composer-workspace-add"
                  onSelect={() => {
                    setWorkspaceMenuOpen(false);
                    setOpenModal('newWorkspace');
                  }}
                >
                  {t('s28.composer.addWorkspace')}
                </MenuItem>
                <button
                  type="button"
                  role="menuitemradio"
                  tabIndex={-1}
                  aria-checked={activeWorkspaceId === null}
                  className="menu-item s28-menu-item"
                  data-testid="composer-workspace-none"
                  onClick={() => {
                    setActiveWorkspaceId(null);
                    setWorkspaceMenuOpen(false);
                  }}
                >
                  <span className="menu-item-icon s28-menu-icon" aria-hidden="true">
                    <Folder size={14} />
                  </span>
                  <span className="s28-menu-label">{t('s28.composer.noWorkspace')}</span>
                  {activeWorkspaceId === null && <Check size={14} aria-hidden="true" />}
                </button>
              </Menu>
            )}
            {onTaskModeChange && (
              <span
                className="composer-task-mode"
                data-testid="composer-task-mode"
                role="group"
                aria-label={t('s22a.worktrees.modeLabel')}
              >
                <button
                  type="button"
                  className="composer-task-mode-btn"
                  data-testid="composer-task-mode-local"
                  aria-pressed={taskMode !== 'worktree'}
                  data-active={taskMode !== 'worktree' ? 'true' : 'false'}
                  title={t('s22a.worktrees.modeLocalHint')}
                  onClick={() => onTaskModeChange('local')}
                >
                  {t('s22a.worktrees.modeLocal')}
                </button>
                <button
                  type="button"
                  className="composer-task-mode-btn composer-task-mode-btn--worktree"
                  data-testid="composer-task-mode-worktree"
                  aria-pressed={taskMode === 'worktree'}
                  data-active={taskMode === 'worktree' ? 'true' : 'false'}
                  disabled={!worktreeEligible || worktreeChecking}
                  title={
                    worktreeEligible
                      ? t('s22a.worktrees.modeWorktreeHint')
                      : worktreeChecking
                        ? t('s22a.worktrees.checking')
                        : worktreeReason || t('s22a.worktrees.worktreeHint')
                  }
                  onClick={() => {
                    if (worktreeEligible) onTaskModeChange('worktree');
                  }}
                >
                  <GitFork size={12} />
                  <span>{t('s22a.worktrees.modeWorktree')}</span>
                </button>
              </span>
            )}
            {onTaskModeChange && !worktreeChecking && !worktreeEligible && (
              <span data-testid="composer-worktree-reason" className="composer-worktree-reason">
                {worktreeReason || t('s22a.worktrees.worktreeHint')}
              </span>
            )}
          </div>
        ) : (
          <div className="composer-footer-left">
            <span className="composer-local-label">
              <Laptop size={13} />
              <span>{t('composer.localExecution')}</span>
            </span>
            <span className="composer-metrics-wrap">
              <span className="composer-metrics-original" hidden={metricsCollapsed || undefined}>
                <ComposerTokenMetrics
                  messages={activeTask?.messages ?? []}
                  isStreaming={isStreaming}
                />
              </span>
              <button
                type="button"
                className="composer-metrics-toggle"
                hidden={!hasMeasuredTurns || undefined}
                data-testid="composer-token-metrics-toggle"
                aria-expanded={!metricsCollapsed}
                aria-controls="composer-token-metrics-popover"
                aria-label={t('s28.composer.metricsDetails')}
                title={t('s28.composer.metricsDetails')}
                onClick={toggleMetricsCollapsed}
              >
                <ChevronDown size={12} aria-hidden="true" />
              </button>
              {metricsCollapsed && hasMeasuredTurns && (() => {
                const m = computeTaskTokenMetrics(activeTask?.messages ?? [], Date.now());
                return (
                  <span
                    id="composer-token-metrics-popover"
                    className="menu-popup composer-metrics-popover"
                    role="status"
                    data-testid="composer-token-metrics-copy"
                  >
                    {t('composer.tokenMetrics.inputSpeed')} {formatTokPerSec(m.inputTokPerSec)} {t('composer.tokenMetrics.tokPerSec')} ·{' '}
                    {t('composer.tokenMetrics.outputSpeed')} {formatTokPerSec(m.outputTokPerSec)} {t('composer.tokenMetrics.tokPerSec')} ·{' '}
                    {t('composer.tokenMetrics.outputTotal')} {formatTokenCount(m.totalOutputTokens)}
                  </span>
                );
              })()}
            </span>
          </div>
        )}

        {mode === 'chat' && queuedCount > 0 && (
          <span data-testid="composer-queue" className="composer-queue" role="status">
            {queuedPrompts && onRemoveQueued ? (
              <button
                type="button"
                className="composer-queue-toggle"
                data-testid="composer-queue-toggle"
                aria-expanded={queueListOpen}
                onClick={() => setQueueListOpen((v) => !v)}
              >
                <ListPlus size={12} aria-hidden="true" />
                {t('s25.composer.queued', { count: queuedCount })}
              </button>
            ) : (
              t('s25.composer.queued', { count: queuedCount })
            )}
            {queueListOpen && queuedPrompts && onRemoveQueued && (
              <div className="menu-popup composer-queue-list" data-testid="composer-queue-list" role="list" aria-label={t('s25.composer.queueTitle')}>
                <div className="composer-queue-title">{t('s25.composer.queueTitle')}</div>
                {queuedPrompts.map((p, i) => (
                  <div key={`${i}-${p.slice(0, 12)}`} className="composer-queue-item" role="listitem" data-testid="composer-queue-item">
                    <span className="composer-queue-index">{i + 1}</span>
                    <span className="composer-queue-text" title={p}>{p}</span>
                    <button
                      type="button"
                      data-testid="composer-queue-remove"
                      aria-label={t('s25.composer.removeQueued')}
                      title={t('s25.composer.removeQueued')}
                      onClick={() => {
                        onRemoveQueued(i);
                        if (queuedPrompts.length <= 1) setQueueListOpen(false);
                      }}
                    >
                      <X size={12} aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {onClearQueue && (
              <button type="button" className="composer-queue-clear" data-testid="composer-queue-clear" onClick={onClearQueue}>
                {t('s25.composer.clearQueue')}
              </button>
            )}
          </span>
        )}
        {status}
        {mode === 'chat' && (
          <ContextMeter
            percent={contextPercent}
            showScrollButton={Boolean(onScrollToBottom)}
            onScrollToBottom={onScrollToBottom}
            isOpen={openMenu === 'context'}
            onOpen={activeTask && onCompact ? () => setOpenMenu(openMenu === 'context' ? null : 'context') : undefined}
          />
        )}
      </div>

      {openMenu === 'context' && activeTask && onCompact && (
        <ContextPopover
          percent={contextPercent}
          windowTokens={activeTask.contextWindow}
          messages={activeTask.messages}
          cwd={slashCwd}
          systemPrompt={activeTask.systemPrompt}
          isStreaming={isStreaming}
          onCompress={async () => Boolean(await onCompact())}
          onClose={() => setOpenMenu(null)}
        />
      )}

      {/* + Popover Menu (65-composer-plus-menu.png) */}
      {openMenu === 'plus' && (
        <div
          className="menu-popup composer-plus-menu"
          role="menu"
          aria-label={t('s28.composer.addMenuTitle')}
          style={plusMenuStyle}
        >
          <div className="s28-group-title composer-menu-group" role="presentation">
            {t('s28.composer.addMenuTitle')}
          </div>
          <button type="button" className="menu-item" data-testid="composer-plus-add-file" title={t('attachPlus.addFileAltHint')} onClick={(e) => void attachFromDialog('file', e.altKey)}>
            <span className="menu-item-left">
              <FileIcon size={14} />
              <span>{t('attachPlus.addFile')}</span>
            </span>
          </button>
          <button
            type="button"
            className="menu-item"
            data-testid="composer-plus-add-folder"
            title={t('attachPlus.addFolderHint')}
            onClick={() => void attachFromDialog('folder')}
          >
            <span className="menu-item-left">
              <FolderPlus size={14} />
              <span>{t('attachPlus.addFolder')}</span>
            </span>
          </button>
          <button
            type="button"
            className="menu-item"
            data-testid="composer-plus-appshot"
            disabled={appshotBusy}
            title={t('s22a.appshot.addMenuHint')}
            onClick={() => {
              setOpenMenu(null);
              void captureAppShotIntoComposer();
            }}
          >
            <span className="menu-item-left">
              <Camera size={14} />
              <span>{t('s22a.appshot.addMenu')}</span>
            </span>
            {appshotBusy && <span className="menu-shortcut">{t('s22a.appshot.testing')}</span>}
          </button>
          <button
            type="button"
            className="menu-item"
            data-testid="composer-plus-ppt"
            title={t('ppt.menuHint')}
            onClick={() => {
              setOpenMenu(null);
              const sess = useSessionStore.getState();
              sess.setActiveTaskId(null);
              navigate('new-task');
              sess.setComposerPrefill(t('ppt.prefill'));
            }}
          >
            <span className="menu-item-left">
              <Presentation size={14} />
              <span>{t('ppt.menu')}</span>
            </span>
          </button>
          <div className="menu-separator" role="separator" />
          <div className="s28-group-title composer-menu-group" role="presentation">
            {t('s28.composer.modeMenuTitle')}
          </div>
          <button
            type="button"
            className="menu-item"
            data-testid="composer-plus-open-side-task"
            disabled={!activeTaskId || mode !== 'chat'}
            title={
              mode === 'chat' && activeTaskId
                ? t('s22a.sideTasks.openSideHint')
                : mode === 'chat'
                  ? t('s22a.sideTasks.needsTask')
                  : t('s22a.sideTasks.needsTask')
            }
            onClick={() => {
              if (mode !== 'chat' || !activeTaskId) return;
              setOpenMenu(null);
              void createSideTask(rootTaskId(activeTask) ?? activeTaskId);
            }}
          >
            <span className="menu-item-left">
              <MessageSquarePlus size={14} />
              <span>{t('s22a.sideTasks.openSide')}</span>
            </span>
          </button>
          <button
            type="button"
            className="menu-item"
            data-testid="composer-plus-goal"
            disabled={!goalTaskId}
            title={goalTaskId ? undefined : t('goal.needsTask')}
            onClick={() => {
              if (goalTaskId) openGoalEditor(goalTaskId);
              setOpenMenu(null);
            }}
          >
            <span className="menu-item-left">
              <Target size={14} />
              <span>{t('composer.goal')}</span>
            </span>
            {taskGoal && <Check size={14} style={{ color: 'var(--accent)' }} />}
          </button>
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              togglePlanMode();
              setOpenMenu(null);
            }}
          >
            <span className="menu-item-left">
              <ListTodo size={14} />
              <span>{t('composer.plan')}</span>
            </span>
            {planMode ? <Check size={14} style={{ color: 'var(--info)' }} /> : <span className="menu-shortcut">Shift+Tab</span>}
          </button>
          {onCompact && (
            <button
              type="button"
              className="menu-item"
              data-testid="composer-plus-compact"
              aria-disabled={isStreaming}
              title={isStreaming ? t('taskActions.stopFirst') : undefined}
              style={isStreaming ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
              onClick={() => {
                if (isStreaming) return;
                setOpenMenu(null);
                onCompact();
              }}
            >
              <span className="menu-item-left">
                <Minimize2 size={14} />
                <span>{t('taskActions.compact')}</span>
              </span>
              <span className="menu-shortcut">/compact</span>
            </button>
          )}

          <div className="menu-separator" role="separator" />
          <div className="s28-group-title composer-menu-group" role="presentation">
            {t('s28.composer.contextMenuTitle')}
          </div>
          <div className="composer-history-inline">
            <label className="composer-history-label">
              <History size={13} aria-hidden="true" />
              <span>{t('composer.taskHistory')}</span>
            </label>
            <input
              className="qv-input composer-history-search"
              aria-label={t('composer.searchTaskHistory')}
              placeholder={t('composer.searchTaskHistory')}
              value={historyFilter}
              onChange={(e) => setHistoryFilter(e.target.value)}
            />
            {tasks
              .filter((x) => !x.archived && x.title.toLowerCase().includes(historyFilter.toLowerCase()))
              .slice(0, 5)
              .map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="menu-item composer-history-item"
                  onClick={() => {
                    setActiveTaskId(item.id);
                    navigate('chat', { taskId: item.id });
                    setOpenMenu(null);
                  }}
                >
                  <span className="composer-history-title"># {item.title}</span>
                </button>
              ))}
          </div>
          <button
            type="button"
            className="menu-item"
            aria-haspopup="menu"
            aria-expanded={plusSubmenu === 'plugin'}
            onMouseEnter={() => setPlusSubmenu('plugin')}
            onClick={() => setPlusSubmenu(plusSubmenu === 'plugin' ? null : 'plugin')}
          >
            <span className="menu-item-left">
              <Puzzle size={14} aria-hidden="true" />
              <span>{t('composer.plugin')}</span>
            </span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="menu-item"
            data-testid="composer-plus-skill"
            aria-haspopup="menu"
            aria-expanded={plusSubmenu === 'skill'}
            onMouseEnter={() => {
              setSkillFilter('');
              setSkillIndex(0);
              setPlusSubmenu('skill');
            }}
            onClick={() => {
              setSkillFilter('');
              setSkillIndex(0);
              setPlusSubmenu(plusSubmenu === 'skill' ? null : 'skill');
            }}
          >
            <span className="menu-item-left">
              <Sparkles size={14} aria-hidden="true" />
              <span>{t('composer.skill')}</span>
            </span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="menu-item"
            data-testid="composer-plus-snippets"
            aria-haspopup="menu"
            aria-expanded={plusSubmenu === 'snippets'}
            onMouseEnter={() => {
              setSnippets(loadPromptSnippets());
              setSnippetFilter('');
              setShowNewSnippetForm(false);
              setPlusSubmenu('snippets');
            }}
            onClick={() => {
              setSnippets(loadPromptSnippets());
              setSnippetFilter('');
              setShowNewSnippetForm(false);
              setPlusSubmenu(plusSubmenu === 'snippets' ? null : 'snippets');
            }}
          >
            <span className="menu-item-left">
              <Bookmark size={14} aria-hidden="true" />
              <span>{t('s26.snippets.menuTitle')}</span>
            </span>
            <ChevronRight size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="menu-item"
            data-testid="composer-plus-sites"
            onMouseEnter={() => setPlusSubmenu(null)}
            onClick={() => {
              setOpenMenu(null);
              setPlusSubmenu(null);
              setOpenModal('sites');
            }}
          >
            <span className="menu-item-left">
              <Globe size={14} />
              <span>{t('s26.sites.menuTitle')}</span>
            </span>
          </button>

          {plusSubmenu === 'plugin' && (
            <div
              className="menu-popup"
              data-testid="composer-plugin-submenu"
              style={
                narrowComposer
                  ? { position: 'absolute', left: 0, bottom: 'calc(100% + 6px)', width: 'min(260px, calc(100vw - 28px))' }
                  : { position: 'absolute', left: '100%', bottom: 0, marginLeft: 6, width: 260 }
              }
            >
              {pluginChatItems.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  className="menu-item"
                  title={item.prompt}
                  onClick={() => {
                    setOpenMenu(null);
                    setText(item.prompt);
                    requestAnimationFrame(() => textareaRef.current?.focus());
                  }}
                >
                  <span className="menu-item-left" style={{ minWidth: 0 }}>
                    <Puzzle size={14} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.label}</span>
                  </span>
                  <span className="menu-shortcut">{item.plugin}</span>
                </button>
              ))}
              {pluginChatItems.length > 0 && <div className="menu-separator" />}
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  navigate('extensions', { extensionsTab: 'plugins' });
                }}
              >
                <span>{t('composer.managePlugins')}</span>
              </button>
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  setOpenMenu(null);
                  void startCreatePluginTask().catch((err) => pushToast(String(err), 'error'));
                }}
              >
                <span>{t('tools.createPlugin')}</span>
              </button>
            </div>
          )}

          {plusSubmenu === 'skill' && (() => {
            const enabledSkills = activeSkillsForTask;
            const q = skillFilter.trim().toLowerCase();
            const filteredSkills = q
              ? enabledSkills.filter(
                  (s) =>
                    s.name.toLowerCase().includes(q) ||
                    s.slug.toLowerCase().includes(q) ||
                    s.description.toLowerCase().includes(q),
                )
              : enabledSkills;
            const activeIdx = filteredSkills.length > 0 ? Math.min(skillIndex, filteredSkills.length - 1) : 0;
            const pickSkill = (skill: SkillDescriptor) => {
              const token = `/${skill.slug} `;
              setText((prev) => (prev.trim() ? `${prev.trimEnd()} ${token}` : token));
              setOpenMenu(null);
              setPlusSubmenu(null);
              requestAnimationFrame(() => textareaRef.current?.focus());
            };
            return (
              <div
                className="menu-popup"
                data-testid="composer-skill-submenu"
                style={
                  narrowComposer
                    ? { position: 'absolute', left: 0, bottom: 'calc(100% + 6px)', width: 'min(268px, calc(100vw - 28px))' }
                    : { position: 'absolute', left: '100%', bottom: 0, marginLeft: 6, width: 268 }
                }
              >
                <input
                  autoFocus
                  data-testid="plus-skill-search"
                  className="qv-input"
                  style={{ width: '100%', marginBottom: 6 }}
                  placeholder={t('composer.searchSkills')}
                  value={skillFilter}
                  onChange={(e) => {
                    setSkillFilter(e.target.value);
                    setSkillIndex(0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowDown' && filteredSkills.length > 0) {
                      e.preventDefault();
                      setSkillIndex((i) => (i + 1) % filteredSkills.length);
                    } else if (e.key === 'ArrowUp' && filteredSkills.length > 0) {
                      e.preventDefault();
                      setSkillIndex((i) => (i - 1 + filteredSkills.length) % filteredSkills.length);
                    } else if (e.key === 'Enter' && filteredSkills[activeIdx]) {
                      e.preventDefault();
                      pickSkill(filteredSkills[activeIdx]);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setOpenMenu(null);
                      setPlusSubmenu(null);
                    }
                  }}
                />
                {filteredSkills.length === 0 ? (
                  <div
                    data-testid="plus-skill-empty"
                    style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-faint)' }}
                  >
                    {enabledSkills.length === 0 ? t('composer.noSkillsEnabled') : t('composer.noSkillsMatch')}
                  </div>
                ) : (
                  <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {filteredSkills.map((skill, idx) => (
                      <button
                        key={`${skill.source}-${skill.slug}`}
                        type="button"
                        data-testid="plus-skill-item"
                        data-skill-slug={skill.slug}
                        data-selected={idx === activeIdx}
                        className="menu-item"
                        style={{
                          background: idx === activeIdx ? 'var(--bg-hover)' : undefined,
                        }}
                        title={skill.description || skill.name}
                        onMouseEnter={() => setSkillIndex(idx)}
                        onClick={() => pickSkill(skill)}
                      >
                        <span className="menu-item-left" style={{ minWidth: 0 }}>
                          <Sparkles size={13} />
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {skill.name}
                          </span>
                        </span>
                        <span className="menu-shortcut">/{skill.slug}</span>
                      </button>
                    ))}
                  </div>
                )}
                <div className="menu-separator" />
                <button
                  type="button"
                  data-testid="plus-skill-manage"
                  className="menu-item"
                  onClick={() => {
                    setOpenMenu(null);
                    setPlusSubmenu(null);
                    navigate('extensions', { extensionsTab: 'skills' });
                  }}
                >
                  <span>{t('composer.manageSkills')}</span>
                </button>
              </div>
            );
          })()}

          {plusSubmenu === 'snippets' && (() => {
            const visibleSnippets = filterPromptSnippets(snippets, snippetFilter);
            const insertSnippet = (snippet: PromptSnippet) => {
              setText((prev) => {
                if (!prev.trim()) return snippet.body;
                const sep = prev.endsWith('\n') || prev.endsWith(' ') ? '' : '\n';
                return `${prev}${sep}${snippet.body}`;
              });
              setOpenMenu(null);
              setPlusSubmenu(null);
              requestAnimationFrame(() => textareaRef.current?.focus());
            };
            const handleSaveSnippet = () => {
              try {
                const updated = saveCustomSnippet({ title: newSnippetTitle, body: newSnippetBody });
                setSnippets(updated);
                setNewSnippetTitle('');
                setNewSnippetBody('');
                setShowNewSnippetForm(false);
                pushToast(t('s26.snippets.savedToast'), 'success');
              } catch {
                pushToast(t('s26.snippets.invalidToast'), 'error');
              }
            };
            return (
              <div
                className="menu-popup"
                data-testid="composer-snippets-submenu"
                style={
                  narrowComposer
                    ? { position: 'absolute', left: 0, bottom: 'calc(100% + 6px)', width: 'min(292px, calc(100vw - 28px))' }
                    : { position: 'absolute', left: '100%', bottom: 0, marginLeft: 6, width: 292 }
                }
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <input
                    autoFocus
                    data-testid="composer-snippet-search"
                    className="qv-input"
                    style={{ flex: 1, minWidth: 0 }}
                    placeholder={t('s26.snippets.searchPlaceholder')}
                    value={snippetFilter}
                    onChange={(e) => setSnippetFilter(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        setOpenMenu(null);
                        setPlusSubmenu(null);
                      }
                    }}
                  />
                  <button
                    type="button"
                    data-testid="snippet-add-btn"
                    className="btn-outline"
                    style={{ height: 28, padding: '0 8px', fontSize: 11.5, display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}
                    title={t('s26.snippets.addButton')}
                    onClick={() => {
                      if (!showNewSnippetForm && !newSnippetBody.trim() && text.trim()) {
                        setNewSnippetBody(text);
                      }
                      setShowNewSnippetForm((v) => !v);
                    }}
                  >
                    <Plus size={12} />
                    <span>{t('common.create')}</span>
                  </button>
                </div>

                {showNewSnippetForm && (
                  <div
                    data-testid="snippet-form"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 6,
                      padding: 8,
                      marginBottom: 6,
                      borderRadius: 8,
                      background: 'var(--bg-raised)',
                      border: '1px solid var(--border-subtle)',
                    }}
                  >
                    <input
                      data-testid="snippet-title-input"
                      className="qv-input"
                      placeholder={t('s26.snippets.titlePlaceholder')}
                      value={newSnippetTitle}
                      onChange={(e) => setNewSnippetTitle(e.target.value)}
                    />
                    <textarea
                      data-testid="snippet-body-input"
                      className="qv-input"
                      rows={3}
                      style={{ height: 'auto', minHeight: 56, padding: '6px 8px', resize: 'vertical' }}
                      placeholder={t('s26.snippets.bodyPlaceholder')}
                      value={newSnippetBody}
                      onChange={(e) => setNewSnippetBody(e.target.value)}
                    />
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                      <button
                        type="button"
                        className="btn-outline"
                        style={{ height: 26, padding: '0 8px', fontSize: 11.5 }}
                        onClick={() => setShowNewSnippetForm(false)}
                      >
                        {t('common.cancel')}
                      </button>
                      <button
                        type="button"
                        data-testid="snippet-save-btn"
                        className="btn-primary"
                        style={{ height: 26, padding: '0 10px', fontSize: 11.5 }}
                        onClick={handleSaveSnippet}
                      >
                        {t('common.save')}
                      </button>
                    </div>
                  </div>
                )}

                {visibleSnippets.length === 0 ? (
                  <div
                    data-testid="snippet-empty"
                    style={{ padding: '8px 10px', fontSize: 12, color: 'var(--text-faint)' }}
                  >
                    {t('s26.snippets.empty')}
                  </div>
                ) : (
                  <div style={{ maxHeight: 220, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
                    {visibleSnippets.map((snippet) => (
                      <div
                        key={snippet.id}
                        style={{ display: 'flex', alignItems: 'center', gap: 4 }}
                      >
                        <button
                          type="button"
                          data-testid="snippet-item"
                          data-snippet-id={snippet.id}
                          className="menu-item"
                          style={{ flex: 1, minWidth: 0 }}
                          title={snippet.body}
                          onClick={() => insertSnippet(snippet)}
                        >
                          <span className="menu-item-left" style={{ minWidth: 0 }}>
                            <Bookmark size={13} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {snippet.title}
                            </span>
                          </span>
                          {snippet.builtIn && (
                            <span className="menu-shortcut">{t('s26.snippets.builtInBadge')}</span>
                          )}
                        </button>
                        {!snippet.builtIn && (
                          <button
                            type="button"
                            data-testid="snippet-delete-btn"
                            className="icon-btn"
                            aria-label={t('common.delete')}
                            title={t('common.delete')}
                            style={{ width: 24, height: 24, flexShrink: 0, color: 'var(--text-muted)' }}
                            onClick={(e) => {
                              e.stopPropagation();
                              setSnippets(deleteCustomSnippet(snippet.id));
                              pushToast(t('s26.snippets.deletedToast'), 'info');
                            }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      )}

      {/* Permissions Popover (69-composer-permissions.png) */}
      {openMenu === 'permissions' && (
        <div
          className="menu-popup"
          style={{ position: 'absolute', left: narrowComposer ? 10 : 76, bottom: 72, width: 'min(320px, calc(100vw - 24px))', padding: 6 }}
        >
          {(['askEveryTime', 'autoApprove', 'fullAccess'] as PermissionMode[]).map((pm) => {
            const active = permissionMode === pm;
            const isFull = pm === 'fullAccess';
            return (
              <button
                key={pm}
                type="button"
                className="menu-item"
                data-testid={`composer-permission-${pm}`}
                role="menuitemradio"
                aria-checked={active}
                style={{ alignItems: 'flex-start', padding: '7px 10px' }}
                onClick={() => {
                  setPermissionMode(pm);
                  setOpenMenu(null);
                }}
              >
                <div style={{ display: 'flex', gap: 9, alignItems: 'flex-start' }}>
                  <span style={{ marginTop: 2, color: isFull ? 'var(--danger-soft)' : 'var(--text-secondary)' }}>
                    {isFull ? <AlertTriangle size={14} /> : pm === 'autoApprove' ? <ShieldAlert size={14} /> : <ShieldCheck size={14} />}
                  </span>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500, color: isFull ? 'var(--danger-soft)' : 'var(--text-primary)' }}>
                      {t(`composer.${pm}`)}
                    </div>
                    <div style={{ fontSize: 11.5, color: isFull ? 'var(--danger-soft)' : 'var(--text-muted)', opacity: isFull ? 0.85 : 1 }}>
                      {t(`composer.${pm}Desc`)}
                    </div>
                  </div>
                </div>
                {active && <Check size={14} style={{ color: isFull ? 'var(--danger-soft)' : 'var(--accent)', flexShrink: 0, marginTop: 2 }} />}
              </button>
            );
          })}
        </div>
      )}

      {/* Model Picker Popover (04-model-picker.png) */}
      {openMenu === 'model' && (
        <div
          className="menu-popup"
          style={{ position: 'absolute', right: narrowComposer ? 8 : 86, bottom: 72, width: 'min(300px, calc(100vw - 24px))', padding: 0, overflow: 'hidden' }}
        >
          <div style={{ padding: 5, maxHeight: 300, overflowY: 'auto' }}>
            {availableModels.map((model) => {
              const selected = model.id === activeModel?.id;
              return (
                <button
                  key={model.id}
                  type="button"
                  className="menu-item"
                  data-testid="composer-model-option"
                  data-model-id={model.id}
                  style={{ background: selected ? 'var(--bg-active)' : undefined }}
                  onClick={() => {
                    setSelectedModel(model.id);
                    setOpenMenu(null);
                  }}
                >
                  <span className="menu-item-left" style={{ minWidth: 0 }}>
                    <ModelBrandIcon
                      id={model.id}
                      providerId={model.providerId}
                      color={model.providerColor}
                      size={14}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{model.name}</span>
                    {model.isNew && <span className="qv-badge-new">{t('common.newBadge')}</span>}
                  </span>
                  <span style={{ fontSize: 11.5, color: 'var(--text-muted)', flexShrink: 0 }}>{model.rateLabel}</span>
                </button>
              );
            })}
          </div>
          <div
            data-testid="composer-fallback-controls"
            style={{
              borderTop: '1px solid var(--border-subtle)',
              padding: '8px 10px',
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
            }}
          >
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
                fontSize: 11.5,
                color: 'var(--text-secondary)',
              }}
            >
              <span>{t('s26.fallback.label')}</span>
              <Select
                data-testid="composer-fallback-select"
                variant="compact"
                style={{ maxWidth: 160, fontSize: 11.5, padding: '2px 6px' }}
                value={fallbackCfg.fallbackChain[0] ?? ''}
                onChange={(e) => {
                  const nextId = e.target.value;
                  const next: ModelFallbackConfig = {
                    ...fallbackCfg,
                    fallbackChain: nextId ? [nextId] : [],
                  };
                  setFallbackCfg(next);
                  saveFallbackConfig(next);
                }}
              >
                <option value="">{t('s26.fallback.none')}</option>
                {availableModels
                  .filter((m) => m.id !== activeModel?.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
              </Select>
            </label>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 11.5,
                color: 'var(--text-secondary)',
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                data-testid="composer-auto-model-toggle"
                checked={fallbackCfg.autoSelect}
                onChange={(e) => {
                  const next: ModelFallbackConfig = {
                    ...fallbackCfg,
                    autoSelect: e.target.checked,
                  };
                  setFallbackCfg(next);
                  saveFallbackConfig(next);
                }}
              />
              <span>{t('s26.fallback.autoSelect')}</span>
            </label>
          </div>
          <div style={{ borderTop: '1px solid var(--border-subtle)', padding: 5 }}>
            <button
              type="button"
              className="menu-item"
              onClick={() => {
                setOpenMenu(null);
                setOpenModal('manageModels');
              }}
            >
              <span className="menu-item-left">
                <Settings size={14} />
                <span>{t('composer.manageModels')}</span>
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Effort Popover (Goose 1:1 thinking_effort) */}
      {openMenu === 'effort' && effortSupported && allowedEfforts.length > 0 && (
        <div
          data-testid="composer-effort-menu"
          className="menu-popup"
          style={{ position: 'absolute', right: narrowComposer ? 8 : 70, bottom: 72, width: 'min(165px, calc(100vw - 24px))' }}
        >
          {allowedEfforts.map((eff) => (
            <button
              key={eff}
              type="button"
              data-testid={`composer-effort-option-${eff}`}
              className="menu-item"
              onClick={() => {
                setSelectedEffort(eff);
                setOpenMenu(null);
              }}
            >
              <span>{effortLabel(eff)}</span>
              {effectiveEffort === eff && <Check size={14} className="composer-menu-check" aria-hidden="true" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
