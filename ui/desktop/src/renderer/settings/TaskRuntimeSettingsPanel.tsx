import React from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, HelpCircle, MessageSquare, Send, Terminal } from 'lucide-react';
import { FEED_SECTIONS, type FeedSectionKey } from '../../shared/settings';
import { Toggle } from '../components/Toggle';
import { cardStyle, ExpanderCard, sectionTitleStyle, SettingRow, type SettingsPanelProps } from './SettingsPrimitives';

const FEED_SECTION_META: Record<FeedSectionKey, { label: string; desc: string }> = {
  recap: { label: 'Recap', desc: 'Condensed end-of-turn summary card' },
  taskGoal: { label: 'Task goal', desc: 'Pinned goal header in task monitor' },
  plan: { label: 'Plan & Todos', desc: 'Ordered checklist synced from agent steps' },
  subagents: { label: 'Subagents', desc: 'Delegated worker transcripts & progress' },
  backgroundProcesses: { label: 'Background processes', desc: 'Running terminals and helper jobs' },
  sideChats: { label: 'Side chats', desc: 'Temporary side-thread conversations' },
  skillsAndMcp: { label: 'Skills & MCP', desc: 'Active skills and connected MCP tools' },
  artifacts: { label: 'Artifacts', desc: 'Generated reports, diffs, and screenshots' },
  browsedPages: { label: 'Browsed pages', desc: 'Visited URLs during research runs' },
  sources: { label: 'Sources', desc: 'Referenced codebase files and docs' },
  knowledge: { label: 'Knowledge', desc: 'Loaded rules and memory context' },
  quickNotes: { label: 'Quick notes', desc: 'Scratchpad notes attached to the session' },
  memoryUpdates: { label: 'Memory updates', desc: 'Recorded facts written to memory store' },
  presentation: { label: 'Presentation', desc: 'Structured summary / slides view' },
};

export const TaskRuntimeSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const tr = settings.taskRuntime;
  const hiddenCount = FEED_SECTIONS.filter((k) => tr.feed[k]?.visibility === 'hidden').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="settings-page-taskRuntime">
      <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>{t('settings.pages.taskRuntime')}</h1>

      {/* 1. Main composer */}
      <div>
        <div style={sectionTitleStyle}>Main composer</div>
        <div style={cardStyle}>
          <SettingRow
            icon={<Send size={14} />}
            title="Input while running"
            desc="Control what happens when submitting a message while a turn is active"
          >
            <select
              className="qv-select"
              data-testid="taskRuntime-inputWhileRunning"
              value={tr.inputWhileRunning}
              onChange={(e) => void update({ taskRuntime: { inputWhileRunning: e.target.value } })}
            >
              <option value="queue">Queue</option>
              <option value="interrupt">Interrupt</option>
              <option value="block">Block</option>
            </select>
          </SettingRow>

          <SettingRow
            icon={<Terminal size={14} />}
            title="Slash command display"
            desc="Choose how slash command suggestions are grouped in the composer"
          >
            <select
              className="qv-select"
              value={tr.slashCommandDisplay}
              onChange={(e) => void update({ taskRuntime: { slashCommandDisplay: e.target.value } })}
            >
              <option value="recentAndCategories">Recent &amp; Categories</option>
              <option value="flat">Flat list</option>
              <option value="categoriesOnly">Categories only</option>
            </select>
          </SettingRow>

          <SettingRow
            icon={<HelpCircle size={14} />}
            title="Automatically skip waiting questions"
            desc="Auto-continue with default choice after timeout when user input is idle"
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {tr.silentSkipQuestions.enabled && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-muted)' }}>
                  <input
                    type="number"
                    min={10}
                    max={900}
                    className="qv-input"
                    style={{ width: 68 }}
                    value={tr.silentSkipQuestions.timeoutSec}
                    onChange={(e) =>
                      void update({
                        taskRuntime: {
                          silentSkipQuestions: {
                            timeoutSec: Math.max(10, Number(e.target.value) || 150),
                          },
                        },
                      })
                    }
                  />
                  <span>sec</span>
                </label>
              )}
              <Toggle
                checked={tr.silentSkipQuestions.enabled}
                onChange={(v) =>
                  void update({ taskRuntime: { silentSkipQuestions: { enabled: v } } })
                }
              />
            </div>
          </SettingRow>

          <SettingRow
            icon={<MessageSquare size={14} />}
            title="Prompt suggestions"
            desc="Display contextual next-step suggestions in composer"
          >
            <Toggle
              checked={tr.promptSuggestions}
              onChange={(v) => void update({ taskRuntime: { promptSuggestions: v } })}
            />
          </SettingRow>

          <SettingRow
            icon={<FileText size={14} />}
            title="Default artifact location"
            desc="Where generated markdown plans and artifact files open by default"
            last
          >
            <select
              className="qv-select"
              value={tr.defaultArtifactLocation}
              onChange={(e) => void update({ taskRuntime: { defaultArtifactLocation: e.target.value } })}
            >
              <option value="rightSidebar">Right sidebar</option>
              <option value="inline">Inline card</option>
              <option value="modal">Modal overlay</option>
            </select>
          </SettingRow>
        </div>
      </div>

      {/* 2. Task feed */}
      <div>
        <div style={sectionTitleStyle}>Task feed</div>
        <div style={cardStyle}>
          <ExpanderCard
            title="Conversation display"
            desc="Control compact tool cards, timestamps, and token metrics in transcript"
            summary={tr.conversationDisplay.compactTools ? 'Compact' : 'Expanded'}
            defaultOpen
          >
            <SettingRow title="Compact tool cards" desc="Collapse multi-step file reads and commands by default">
              <Toggle
                checked={tr.conversationDisplay.compactTools}
                onChange={(v) =>
                  void update({ taskRuntime: { conversationDisplay: { compactTools: v } } })
                }
              />
            </SettingRow>
            <SettingRow title="Show timestamps" desc="Display HH:MM time next to user and assistant turns">
              <Toggle
                checked={tr.conversationDisplay.showTimestamps}
                onChange={(v) =>
                  void update({ taskRuntime: { conversationDisplay: { showTimestamps: v } } })
                }
              />
            </SettingRow>
            <SettingRow title="Show token usage" desc="Display per-turn input/output token usage footer" last>
              <Toggle
                checked={tr.conversationDisplay.showTokenUsage}
                onChange={(v) =>
                  void update({ taskRuntime: { conversationDisplay: { showTokenUsage: v } } })
                }
              />
            </SettingRow>
          </ExpanderCard>

          <ExpanderCard
            title="Thinking status"
            desc="Visual indicator shown while the agent is reasoning or executing tools"
            summary={tr.thinkingStatus.animation}
            defaultOpen
          >
            <SettingRow title="Animation style" desc="Matrix grid, soft pulse, classic dots, or hidden" last>
              <select
                className="qv-select"
                data-testid="taskRuntime-thinkingAnimation"
                value={tr.thinkingStatus.animation}
                onChange={(e) =>
                  void update({ taskRuntime: { thinkingStatus: { animation: e.target.value } } })
                }
              >
                <option value="matrix">Matrix (3x3)</option>
                <option value="pulse">Pulse ring</option>
                <option value="dots">Three dots</option>
                <option value="none">None (minimal)</option>
              </select>
            </SettingRow>
          </ExpanderCard>

          <SettingRow
            title="Goal-driven execution limit"
            desc="Maximum autonomous agent turns before pausing for confirmation (1–100)"
          >
            <input
              type="number"
              min={1}
              max={100}
              className="qv-input"
              style={{ width: 84 }}
              value={tr.goalDrivenExecutionLimit}
              onChange={(e) => {
                const clamped = Math.min(100, Math.max(1, Number(e.target.value) || 20));
                void update({ taskRuntime: { goalDrivenExecutionLimit: clamped } });
              }}
            />
          </SettingRow>

          <SettingRow title="Home screen mini game" desc="Display a lightweight interactive widget when chat is empty">
            <select
              className="qv-select"
              value={tr.homeScreenGame}
              onChange={(e) => void update({ taskRuntime: { homeScreenGame: e.target.value } })}
            >
              <option value="random">Random</option>
              <option value="off">Off</option>
            </select>
          </SettingRow>

          <SettingRow
            title="Skill evolution suggestions"
            desc="Suggest saving reusable skills after repetitive multi-step workflows"
            last
          >
            <Toggle
              checked={tr.skillEvolutionSuggestions}
              onChange={(v) => void update({ taskRuntime: { skillEvolutionSuggestions: v } })}
            />
          </SettingRow>
        </div>
      </div>

      {/* 3. Task monitor & 14 Feed Sections */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ ...sectionTitleStyle, marginBottom: 0 }}>Task monitor &amp; feed sections</span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {FEED_SECTIONS.length - hiddenCount} / {FEED_SECTIONS.length} visible
          </span>
        </div>
        <div style={cardStyle}>
          <SettingRow title="Task monitor mode" desc="Display mode for the right-hand task inspector dock">
            <select
              className="qv-select"
              data-testid="taskRuntime-taskMonitorMode"
              value={tr.taskMonitor.mode}
              onChange={(e) =>
                void update({ taskRuntime: { taskMonitor: { mode: e.target.value } } })
              }
            >
              <option value="fix">Fix (docked right)</option>
              <option value="floating">Floating panel</option>
              <option value="off">Off</option>
            </select>
          </SettingRow>

          <SettingRow title="Default visibility" desc="Initial state when starting a new session">
            <select
              className="qv-select"
              value={tr.taskMonitor.defaultVisibility}
              onChange={(e) =>
                void update({ taskRuntime: { taskMonitor: { defaultVisibility: e.target.value } } })
              }
            >
              <option value="visible">Visible</option>
              <option value="hidden">Hidden</option>
            </select>
          </SettingRow>

          <ExpanderCard
            title="Feed sections visibility"
            desc="Show or hide each section in the Right Dock and session feed"
            summary={`${FEED_SECTIONS.length} sections`}
            defaultOpen
            last
          >
            {FEED_SECTIONS.map((sectionKey, idx) => {
              const meta = FEED_SECTION_META[sectionKey];
              const visible = tr.feed[sectionKey]?.visibility !== 'hidden';
              return (
                <SettingRow
                  key={sectionKey}
                  title={meta.label}
                  desc={meta.desc}
                  last={idx === FEED_SECTIONS.length - 1}
                >
                  <Toggle
                    checked={visible}
                    testId={`feed-toggle-${sectionKey}`}
                    onChange={(nextVisible) =>
                      void update({
                        taskRuntime: {
                          feed: {
                            [sectionKey]: { visibility: nextVisible ? 'visible' : 'hidden' },
                          },
                        },
                      })
                    }
                  />
                </SettingRow>
              );
            })}
          </ExpanderCard>
        </div>
      </div>
    </div>
  );
};
