import React from 'react';
import { useTranslation } from 'react-i18next';
import { AppWindow, MessagesSquare, Send, Sparkles, SquareSlash, Timer } from 'lucide-react';
import { DOCK_FEED_SECTIONS, type FeedSectionKey } from '../../shared/settings';
import { Toggle } from '../components/Toggle';
import { cardStyle, ExpanderCard, sectionTitleStyle, SettingRow, type SettingsPanelProps } from './SettingsPrimitives';
import { Select } from '../components/ui/Select';

const FEED_SECTION_META: Partial<Record<FeedSectionKey, { labelKey: string; descKey: string }>> = {
  recap: { labelKey: 's28.taskRuntime.feed.recap.label', descKey: 's28.taskRuntime.feed.recap.desc' },
  taskGoal: { labelKey: 's28.taskRuntime.feed.taskGoal.label', descKey: 's28.taskRuntime.feed.taskGoal.desc' },
  plan: { labelKey: 's28.taskRuntime.feed.plan.label', descKey: 's28.taskRuntime.feed.plan.desc' },
  subagents: { labelKey: 's28.taskRuntime.feed.subagents.label', descKey: 's28.taskRuntime.feed.subagents.desc' },
  backgroundProcesses: { labelKey: 's28.taskRuntime.feed.backgroundProcesses.label', descKey: 's28.taskRuntime.feed.backgroundProcesses.desc' },
  skillsAndMcp: { labelKey: 's28.taskRuntime.feed.skillsAndMcp.label', descKey: 's28.taskRuntime.feed.skillsAndMcp.desc' },
  artifacts: { labelKey: 's28.taskRuntime.feed.artifacts.label', descKey: 's28.taskRuntime.feed.artifacts.desc' },
  browsedPages: { labelKey: 's28.taskRuntime.feed.browsedPages.label', descKey: 's28.taskRuntime.feed.browsedPages.desc' },
  sources: { labelKey: 's28.taskRuntime.feed.sources.label', descKey: 's28.taskRuntime.feed.sources.desc' },
  quickNotes: { labelKey: 's28.taskRuntime.feed.quickNotes.label', descKey: 's28.taskRuntime.feed.quickNotes.desc' },
};

/** Seconds field: commits a valid value (30–86400) on blur / Enter, otherwise snaps back. */
const ToolTimeoutField: React.FC<{ value: number; onCommit: (v: number) => void }> = ({ value, onCommit }) => {
  const { t } = useTranslation();
  const [draft, setDraft] = React.useState(String(value));
  React.useEffect(() => setDraft(String(value)), [value]);
  const n = Number(draft);
  const valid = Number.isInteger(n) && n >= 30 && n <= 86400;
  const commit = () => {
    if (valid && n !== value) onCommit(n);
    else if (!valid) setDraft(String(value));
  };
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
      <input
        className="qv-input"
        data-testid="taskRuntime-toolTimeout"
        type="number"
        min={30}
        max={86400}
        step={30}
        style={{ width: 96, height: 28 }}
        aria-invalid={!valid}
        aria-label={t('s25.taskRuntime.toolTimeout')}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
        }}
      />
      <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('s25.taskRuntime.seconds')}</span>
    </span>
  );
};

export const TaskRuntimeSettingsPanel: React.FC<SettingsPanelProps> = ({ settings, update }) => {
  const { t } = useTranslation();
  const tr = settings.taskRuntime;
  const hiddenCount = DOCK_FEED_SECTIONS.filter((k) => tr.feed[k]?.visibility === 'hidden').length;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }} data-testid="settings-page-taskRuntime">
      <h1 className="s28-settings-h1">{t('settings.pages.taskRuntime')}</h1>

      {/* 1. Main composer */}
      <div>
        <div style={sectionTitleStyle}>{t('s24i.taskRuntimeSettingsPanel.mainComposer')}</div>
        <div style={cardStyle}>
          <SettingRow
            icon={<Send size={14} />}
            title={t('s24i.taskRuntimeSettingsPanel.inputWhileRunning')}
            desc={t('s24i.taskRuntimeSettingsPanel.controlWhatHappensWhenSubmitting')}
          >
            <Select
              className="qv-select"
              data-testid="taskRuntime-inputWhileRunning"
              value={tr.inputWhileRunning}
              onChange={(e) => void update({ taskRuntime: { inputWhileRunning: e.target.value } })}
            >
              <option value="queue">{t('s24i.taskRuntimeSettingsPanel.queue')}</option>
              <option value="interrupt">{t('s24i.taskRuntimeSettingsPanel.interrupt')}</option>
              <option value="block">{t('s24i.taskRuntimeSettingsPanel.block')}</option>
            </Select>
          </SettingRow>
          <SettingRow icon={<SquareSlash size={14} />} title={t('s25.taskRuntime.slashDisplay')} desc={t('s25.taskRuntime.slashDisplayDesc')}>
            <Select
              className="qv-select"
              data-testid="taskRuntime-slashDisplay"
              value={tr.slashCommandDisplay}
              onChange={(e) => void update({ taskRuntime: { slashCommandDisplay: e.target.value } })}
            >
              <option value="recentAndCategories">{t('s25.taskRuntime.slashRecentAndCategories')}</option>
              <option value="flat">{t('s25.taskRuntime.slashFlat')}</option>
              <option value="categoriesOnly">{t('s25.taskRuntime.slashCategoriesOnly')}</option>
            </Select>
          </SettingRow>
          <SettingRow icon={<AppWindow size={14} />} title={t('s25.taskRuntime.artifactLocation')} desc={t('s25.taskRuntime.artifactLocationDesc')}>
            <Select
              className="qv-select"
              data-testid="taskRuntime-artifactLocation"
              value={tr.defaultArtifactLocation === 'modal' ? 'modal' : 'rightSidebar'}
              onChange={(e) => void update({ taskRuntime: { defaultArtifactLocation: e.target.value } })}
            >
              <option value="rightSidebar">{t('s25.taskRuntime.artifactRightSidebar')}</option>
              <option value="modal">{t('s25.taskRuntime.artifactModal')}</option>
            </Select>
          </SettingRow>
          <SettingRow icon={<Timer size={14} />} title={t('s25.taskRuntime.toolTimeout')} desc={t('s25.taskRuntime.toolTimeoutDesc')} last>
            <ToolTimeoutField value={tr.toolTimeoutSec} onCommit={(v) => void update({ taskRuntime: { toolTimeoutSec: v } })} />
          </SettingRow>

        </div>
      </div>

      {/* 2. Task feed */}
      <div>
        <div style={sectionTitleStyle}>{t('s24i.taskRuntimeSettingsPanel.taskFeed')}</div>
        <div style={cardStyle}>
          <ExpanderCard
            title={t('s24i.taskRuntimeSettingsPanel.conversationDisplay')}
            desc={t('s24i.taskRuntimeSettingsPanel.controlCompactToolCardsTimestamps')}
            summary={tr.conversationDisplay.compactTools ? t('s28.taskRuntime.compactSummary') : t('s28.taskRuntime.expandedSummary')}
            defaultOpen
          >
            <SettingRow title={t('s24i.taskRuntimeSettingsPanel.compactToolCards')} desc={t('s24i.taskRuntimeSettingsPanel.collapseMultiStepFileReads')}>
              <Toggle
                checked={tr.conversationDisplay.compactTools}
                onChange={(v) =>
                  void update({ taskRuntime: { conversationDisplay: { compactTools: v } } })
                }
              />
            </SettingRow>
            <SettingRow title={t('s24i.taskRuntimeSettingsPanel.showTimestamps')} desc={t('s24i.taskRuntimeSettingsPanel.displayHhMmTimeNext')}>
              <Toggle
                checked={tr.conversationDisplay.showTimestamps}
                onChange={(v) =>
                  void update({ taskRuntime: { conversationDisplay: { showTimestamps: v } } })
                }
              />
            </SettingRow>
            <SettingRow title={t('s24i.taskRuntimeSettingsPanel.showTokenUsage')} desc={t('s24i.taskRuntimeSettingsPanel.displayPerTurnInputOutput')} last>
              <Toggle
                checked={tr.conversationDisplay.showTokenUsage}
                onChange={(v) =>
                  void update({ taskRuntime: { conversationDisplay: { showTokenUsage: v } } })
                }
              />
            </SettingRow>
          </ExpanderCard>

          <ExpanderCard
            title={t('s24i.taskRuntimeSettingsPanel.thinkingStatus')}
            desc={t('s24i.taskRuntimeSettingsPanel.visualIndicatorShownWhileThe')}
            summary={tr.thinkingStatus.animation}
            defaultOpen
            last
          >
            <SettingRow title={t('s24i.taskRuntimeSettingsPanel.animationStyle')} desc={t('s24i.taskRuntimeSettingsPanel.matrixGridSoftPulseClassic')} last>
              <Select
                className="qv-select"
                data-testid="taskRuntime-thinkingAnimation"
                value={tr.thinkingStatus.animation}
                onChange={(e) =>
                  void update({ taskRuntime: { thinkingStatus: { animation: e.target.value } } })
                }
              >
                <option value="matrix">{t('s28.taskRuntime.matrix')}</option>
                <option value="pulse">{t('s24i.taskRuntimeSettingsPanel.pulseRing')}</option>
                <option value="dots">{t('s24i.taskRuntimeSettingsPanel.threeDots')}</option>
                <option value="none">{t('s24i.taskRuntimeSettingsPanel.noneMinimal')}</option>
              </Select>
            </SettingRow>
          </ExpanderCard>

        </div>
      </div>

      {/* 3. Task monitor & 14 Feed Sections */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
          <span style={{ ...sectionTitleStyle, marginBottom: 0 }}>{t('s28.taskRuntime.monitorSections')}</span>
          <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>
            {t('s28.taskRuntime.visibleCount', { visible: DOCK_FEED_SECTIONS.length - hiddenCount, total: DOCK_FEED_SECTIONS.length })}
          </span>
        </div>
        <div style={cardStyle}>
          <SettingRow title={t('s24i.taskRuntimeSettingsPanel.taskMonitorMode')} desc={t('s24i.taskRuntimeSettingsPanel.displayModeForTheRight')}>
            <Select
              className="qv-select"
              data-testid="taskRuntime-taskMonitorMode"
              value={tr.taskMonitor.mode}
              onChange={(e) =>
                void update({ taskRuntime: { taskMonitor: { mode: e.target.value } } })
              }
            >
              <option value="fix">{t('s24i.taskRuntimeSettingsPanel.fixDockedRight')}</option>
              <option value="floating">{t('s24i.taskRuntimeSettingsPanel.floatingPanel')}</option>
              <option value="off">{t('s24i.taskRuntimeSettingsPanel.off')}</option>
            </Select>
          </SettingRow>
          <SettingRow title={t('s25.taskRuntime.monitorDefault')} desc={t('s25.taskRuntime.monitorDefaultDesc')}>
            <Select
              className="qv-select"
              data-testid="taskRuntime-monitorDefault"
              value={tr.taskMonitor.defaultVisibility}
              onChange={(e) => void update({ taskRuntime: { taskMonitor: { defaultVisibility: e.target.value } } })}
            >
              <option value="visible">{t('s25.taskRuntime.monitorVisible')}</option>
              <option value="hidden">{t('s25.taskRuntime.monitorHidden')}</option>
            </Select>
          </SettingRow>

          <ExpanderCard
            title={t('s24i.taskRuntimeSettingsPanel.feedSectionsVisibility')}
            desc={t('s24i.taskRuntimeSettingsPanel.showOrHideEachSection')}
            summary={t('s28.taskRuntime.sectionsSummary', { count: DOCK_FEED_SECTIONS.length })}
            defaultOpen
            last
          >
            {DOCK_FEED_SECTIONS.map((sectionKey, idx) => {
              const meta = FEED_SECTION_META[sectionKey];
              const label = meta ? t(meta.labelKey) : sectionKey;
              const desc = meta ? t(meta.descKey) : '';
              const visible = tr.feed[sectionKey]?.visibility !== 'hidden';
              return (
                <SettingRow
                  key={sectionKey}
                  title={label}
                  desc={desc}
                  last={idx === DOCK_FEED_SECTIONS.length - 1}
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

      {/* 4. Side tasks (S22a-C) */}
      <div>
        <div style={sectionTitleStyle}>{t('s22a.sideTasks.settingsSection')}</div>
        <div style={cardStyle}>
          <SettingRow
            icon={<MessagesSquare size={14} />}
            title={t('s22a.sideTasks.recoverableTitle')}
            desc={t('s22a.sideTasks.recoverableDesc')}
            last
          >
            <Toggle
              checked={settings.experiments.recoverableSideTasks}
              testId="taskRuntime-recoverableSideTasks"
              ariaLabel={t('s22a.sideTasks.recoverableTitle')}
              onChange={(v) => void update({ experiments: { recoverableSideTasks: v } })}
            />
          </SettingRow>
        </div>
        <div className="s28-settings-hint">{t('s22a.sideTasks.ttlHint')}</div>
      </div>

      {/* 5. Skill evolution suggestions (S22c-K) */}
      <div data-testid="taskRuntime-skill-evolution-section">
        <div style={sectionTitleStyle}>{t('s22d.skillEvolution.settingLabel')}</div>
        <div style={cardStyle}>
          <SettingRow
            icon={<Sparkles size={14} />}
            title={t('s22d.skillEvolution.settingLabel')}
            desc={t('s22d.skillEvolution.settingDesc')}
            last
          >
            <Toggle
              checked={tr.skillEvolutionSuggestions}
              testId="taskRuntime-skillEvolutionSuggestions"
              ariaLabel={t('s22d.skillEvolution.settingLabel')}
              onChange={(v) => void update({ taskRuntime: { skillEvolutionSuggestions: v } })}
            />
          </SettingRow>
        </div>
      </div>
    </div>
  );
};
