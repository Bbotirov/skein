import { useTranslation } from 'react-i18next';
import { subagentModelBadge } from '../../../shared/subagentModel';
import { useSessionStore } from '../../store/sessionStore';
import { useSettingsStore } from '../../store/settingsStore';

/** Model the parent task runs on (the provider model id, not the Skein model entry id). */
export function useParentModel(parentSessionId: string): string | undefined {
  const modelId = useSessionStore((s) => s.tasks.find((t) => t.id === parentSessionId)?.modelId);
  const models = useSettingsStore((s) => s.settings.model.customModels);
  if (!modelId) return undefined;
  return models.find((m) => m.id === modelId)?.model ?? modelId;
}

type Props = {
  parentSessionId: string;
  actual?: string;
  declared?: string;
  history?: string[];
  testId?: string;
  compact?: boolean;
};

export function SubagentModelBadge({ parentSessionId, actual, declared, history, testId = 'subagent-model', compact = false }: Props) {
  const { t } = useTranslation();
  const parentModel = useParentModel(parentSessionId);
  const badge = subagentModelBadge({ actual, declared, parentModel, history });
  const titleLines = [
    badge.source === 'actual' ? t('subagents.modelActual') : badge.source === 'declared' ? t('subagents.modelDeclared') : t('subagents.modelUnknownHint'),
    parentModel ? t('subagents.modelParent', { model: parentModel }) : '',
    badge.differsFromParent ? t('subagents.modelDiffers') : '',
    badge.changed ? t('subagents.modelChanged', { models: badge.history.join(' → ') }) : '',
  ].filter(Boolean);
  return (
    <span
      data-testid={testId}
      data-model={badge.model ?? ''}
      data-source={badge.source}
      data-inherited={badge.inherited ? 'true' : 'false'}
      data-differs={badge.differsFromParent ? 'true' : 'false'}
      data-changed={badge.changed ? 'true' : 'false'}
      title={titleLines.join('\n')}
      style={{ display: 'inline-flex', alignItems: 'center', gap: 4, minWidth: 0, maxWidth: compact ? 160 : 280 }}
    >
      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontStyle: badge.source === 'actual' ? undefined : 'italic' }}>
        {badge.model ?? t('subagents.modelNotSpecified')}
      </span>
      {badge.inherited && <span data-testid={`${testId}-inherited`}>({t('subagents.modelInherited')})</span>}
      {badge.differsFromParent && (
        <span data-testid={`${testId}-differs`} aria-label={t('subagents.modelDiffers')} style={{ color: 'var(--accent)', fontWeight: 600 }}>
          ≠
        </span>
      )}
      {badge.changed && (
        <span data-testid={`${testId}-changed`} aria-label={t('subagents.modelChangedShort')} style={{ color: 'var(--accent)' }}>
          ↻
        </span>
      )}
    </span>
  );
}
