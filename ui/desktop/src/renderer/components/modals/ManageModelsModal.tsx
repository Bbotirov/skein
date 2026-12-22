import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalShell } from '../ui/Modal';
import { onTabListKeyDown } from '../ui/tabList';
import { X, Info, Boxes, Plus, HelpCircle } from 'lucide-react';
import { normalizeContextWindow, type ModelDescriptor } from '../../../shared/models';
import { GOOSE_THINKING_EFFORTS, type ModelOverride, type ThinkingEffort } from '../../../shared/settings';
import { hostOf } from '../../../shared/modelEndpoint';
import { useAppStore } from '../../store/appStore';
import { useSettingsStore } from '../../store/settingsStore';
import { ModelBrandIcon } from '../ModelBrandIcon';
import { Toggle } from '../Toggle';
import { ContextWindowField } from './ContextWindowField';
import { Select } from '../ui/Select';

export const ManageModelsModal: React.FC = () => {
  const { t } = useTranslation();
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const settings = useSettingsStore((s) => s.settings);

  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState<'default' | 'custom'>(settings.model.customModels.length > 0 ? 'custom' : 'default');
  const [defaultModelId, setDefaultModelId] = useState(settings.model.defaultModelId);
  const initialCaps = () =>
    Object.fromEntries(
      settings.model.customModels.map((cm) => [
        cm.id,
        { thinking: cm.capabilities.includes('thinking'), vision: cm.capabilities.includes('vision') },
      ]),
    ) as Record<string, { thinking: boolean; vision: boolean }>;
  const [caps, setCaps] = useState(initialCaps);

  const customDescriptors = useMemo<ModelDescriptor[]>(() => {
    return settings.model.customModels.map((cm) => {
      const prov = settings.model.providers.find((p) => p.id === cm.providerId);
      const hasThinking = cm.capabilities.includes('thinking');
      return {
        id: cm.id,
        name: cm.label || cm.model,
        providerId: cm.providerId,
        providerName: prov ? hostOf(prov.baseUrl) || prov.label || cm.providerId : cm.providerId,
        providerColor: 'var(--ok)',
        isDefault: false,
        rateLabel: 'BYOK',
        maxContextWindow: normalizeContextWindow(cm.contextWindow),
        defaultContextWindow: cm.contextWindow,
        supportsThinking: hasThinking,
        defaultThinking: hasThinking,
        defaultEffort: settings.model.defaultReasoningEffort,
        capabilities: cm.capabilities,
      };
    });
  }, [settings.model]);

  const allModels = customDescriptors;

  const buildInitialDraft = (): Record<string, ModelOverride> => {
    const map: Record<string, ModelOverride> = {};
    for (const m of allModels) {
      const existing = settings.model.overrides[m.id];
      map[m.id] = {
        thinking: m.supportsThinking ? (existing?.thinking ?? m.defaultThinking) : false,
        thinkingEffort: m.supportsThinking ? (existing?.thinkingEffort ?? m.defaultEffort) : null,
        visible: existing?.visible ?? true,
        // S20-I: the window lives on the model (goose's context_limit), not in UI overrides.
        contextWindow: m.defaultContextWindow,
      };
    }
    return map;
  };

  const [draft, setDraft] = useState<Record<string, ModelOverride>>(buildInitialDraft);
  const invalidContext = Object.values(draft).some((r) => !r.contextWindow);

  useEffect(() => {
    setCaps(initialCaps());
    setDraft(buildInitialDraft());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.model.overrides, settings.model.customModels.length]);

  const updateRow = (modelId: string, patch: Partial<ModelOverride>) => {
    setDraft((prev) => ({
      ...prev,
      [modelId]: {
        ...prev[modelId],
        ...patch,
      },
    }));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const capPatch = Object.fromEntries(
        Object.entries(caps).filter(([id, c]) => {
          const cm = settings.model.customModels.find((m) => m.id === id);
          return cm && (cm.capabilities.includes('thinking') !== c.thinking || cm.capabilities.includes('vision') !== c.vision);
        }),
      );
      if (Object.keys(capPatch).length > 0) await window.qoder.models.setCapabilities(capPatch);
      const nextDraft = Object.fromEntries(
        Object.entries(draft).map(([id, r]) =>
          caps[id]?.thinking === false ? [id, { ...r, thinking: false, thinkingEffort: null }] : [id, r],
        ),
      );
      await window.qoder.models.saveOverrides(nextDraft);
      if (defaultModelId && defaultModelId !== settings.model.defaultModelId) {
        await useSettingsStore.getState().update({ model: { defaultModelId } });
      }
      await window.qoder.models.setContextWindows(
        Object.fromEntries(Object.entries(draft).map(([id, r]) => [id, r.contextWindow])),
      );
      pushToast(t('s24.models.saved'), 'success');
      setOpenModal('none');
    } catch (err) {
      pushToast(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeRows = customDescriptors;

  return (
    <ModalShell
      label={t('composer.manageModels')}
      testId="manage-models-modal"
      style={{ width: 1020, maxWidth: '94vw', maxHeight: '84vh', background: 'var(--bg-modal-outer)' }}
      onClose={() => setOpenModal('none')}
    >
        {/* Top Tabs Header */}
        <div
          style={{
            padding: '14px 20px 10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 'var(--space-4)' }}>
            <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{t('composer.manageModels')}</h2>
            <div className="qv-tabs" role="tablist" aria-label={t('composer.manageModels')} onKeyDown={onTabListKeyDown}>
              {(['default', 'custom'] as const).map((id) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`manage-models-tab-${id}`}
                  aria-controls={`manage-models-panel-${id}`}
                  tabIndex={tab === id ? 0 : -1}
                  aria-selected={tab === id}
                  className="qv-tab"
                  data-active={tab === id ? 'true' : 'false'}
                  data-testid={`manage-models-tab-${id}`}
                  onClick={() => setTab(id)}
                >
                  {id === 'default' ? t('s24.models.tabDefault') : t('s24.models.tabCustom')}
                </button>
              ))}
            </div>
          </div>

          <button type="button" className="titlebar-icon-btn" onClick={() => setOpenModal('none')} aria-label={t('common.close')}>
            <X size={16} />
          </button>
        </div>

        {/* Recessed Body */}
        <div
          role="tabpanel"
          id={`manage-models-panel-${tab}`}
          aria-labelledby={`manage-models-tab-${tab}`}
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            margin: '0 12px',
            borderRadius: 12,
            background: 'var(--bg-settings-card)',
            border: '1px solid var(--border-subtle)',
            padding: '6px 16px',
          }}
        >
          {tab === 'default' ? (
            <div style={{ padding: 'var(--space-4) var(--space-1)', display: 'flex', flexDirection: 'column', gap: 'var(--space-3)' }} data-testid="manage-models-default">
              <label style={{ fontSize: 13, fontWeight: 500 }} htmlFor="manage-models-default-select">
                {t('s24.models.defaultModelLabel')}
              </label>
              {settings.model.customModels.length === 0 ? (
                <div className="s28-settings-hint">{t('s24.models.defaultEngine')}</div>
              ) : (
                <Select
                  id="manage-models-default-select"
                  className="qv-select"
                  data-testid="manage-models-default-select"
                  value={defaultModelId}
                  onChange={(e) => setDefaultModelId(e.target.value)}
                >
                  {settings.model.customModels.map((cm) => (
                    <option key={cm.id} value={cm.id}>
                      {cm.label || cm.model}
                    </option>
                  ))}
                </Select>
              )}
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{t('s24.models.defaultModelHint')}</div>
            </div>
          ) : activeRows.length === 0 ? (
            <div
              style={{
                minHeight: 300,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                gap: 10,
                padding: 24,
              }}
            >
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 11,
                  border: '1px solid var(--border-default)',
                  background: 'var(--bg-raised)',
                  display: 'grid',
                  placeItems: 'center',
                  color: 'var(--text-muted)',
                }}
              >
                <Boxes size={20} />
              </div>
              <div style={{ fontSize: 14.5, fontWeight: 600 }}>{t('settings.models.manageNoCustom')}</div>
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)', maxWidth: 420 }}>
                {t('settings.models.manageNoCustomDesc')}
              </div>
              <button
                type="button"
                className="qv-btn"
                style={{ marginTop: 6 }}
                onClick={() => setOpenModal('addModel')}
              >
                {t('settings.models.manageAddModelsBtn')}
              </button>
            </div>
          ) : (
            <table style={{ width: '100%', minWidth: 760, borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  <th style={{ textAlign: 'left', padding: '10px 6px', fontWeight: 500, whiteSpace: 'nowrap' }}>{t('settings.models.colModel')}</th>
                  <th style={{ textAlign: 'center', padding: '10px 6px', fontWeight: 500, whiteSpace: 'nowrap' }} title={t('s24.models.reasoningHint')}>{t('s24.models.colReasoning')}</th>
                  <th style={{ textAlign: 'center', padding: '10px 6px', fontWeight: 500, whiteSpace: 'nowrap' }} title={t('s24.models.visionHint')}>{t('s24.models.colVision')}</th>
                  <th style={{ textAlign: 'center', padding: '10px 6px', fontWeight: 500, whiteSpace: 'nowrap' }}>{t('settings.models.colThinking')}</th>
                  <th style={{ textAlign: 'left', padding: '10px 6px', fontWeight: 500, whiteSpace: 'nowrap' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span>{t('settings.models.colThinkingEffort')}</span>
                      <HelpCircle size={12} style={{ color: 'var(--text-faint)' }} />
                    </span>
                  </th>
                  <th style={{ textAlign: 'center', padding: '10px 6px', fontWeight: 500, whiteSpace: 'nowrap' }}>{t('settings.models.colVisibility')}</th>
                  <th style={{ textAlign: 'left', padding: '10px 6px', fontWeight: 500, whiteSpace: 'nowrap' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span>{t('settings.models.colContextWindow')}</span>
                      <HelpCircle size={12} style={{ color: 'var(--text-faint)' }} />
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {activeRows.map((model) => {
                  const row = draft[model.id] ?? {
                    thinking: model.defaultThinking,
                    thinkingEffort: model.defaultEffort,
                    visible: true,
                    contextWindow: model.defaultContextWindow,
                  };
                  const cap = caps[model.id] ?? { thinking: model.supportsThinking, vision: model.capabilities.includes('vision') };
                  return (
                    <tr key={model.id}>
                      <td style={{ padding: '12px 6px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                          <ModelBrandIcon
                            id={model.id}
                            providerId={model.providerId}
                            color={model.providerColor}
                            size={15}
                          />
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                            <span style={{ fontWeight: 500, minWidth: 130, overflowWrap: 'anywhere' }}>{model.name}</span>
                            {(
                              <span
                                style={{
                                  fontSize: 11,
                                  color: 'var(--text-muted)',
                                  background: 'var(--bg-app)',
                                  border: '1px solid var(--border-subtle)',
                                  padding: '1px 6px',
                                  borderRadius: 5,
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {model.providerName}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      <td style={{ padding: '12px 6px', textAlign: 'center' }}>
                        <Toggle
                          checked={cap.thinking}
                          ariaLabel={`${t('s24.models.colReasoning')}: ${model.name}`}
                          testId={`manage-model-reasoning-${model.id}`}
                          onChange={(v) => {
                            setCaps((prev) => ({ ...prev, [model.id]: { ...cap, thinking: v } }));
                            updateRow(model.id, v ? { thinking: true, thinkingEffort: row.thinkingEffort ?? model.defaultEffort } : { thinking: false, thinkingEffort: null });
                          }}
                        />
                      </td>
                      <td style={{ padding: '12px 6px', textAlign: 'center' }}>
                        <Toggle
                          checked={cap.vision}
                          ariaLabel={`${t('s24.models.colVision')}: ${model.name}`}
                          testId={`manage-model-vision-${model.id}`}
                          onChange={(v) => setCaps((prev) => ({ ...prev, [model.id]: { ...cap, vision: v } }))}
                        />
                      </td>
                      <td style={{ padding: '12px 6px', textAlign: 'center' }}>
                        {cap.thinking ? (
                          <Toggle
                            checked={row.thinking}
                            onChange={(v) =>
                              updateRow(model.id, {
                                thinking: v,
                                thinkingEffort: v ? (row.thinkingEffort ?? model.defaultEffort) : null,
                              })
                            }
                          />
                        ) : (
                          <span style={{ color: 'var(--text-faint)' }}>-</span>
                        )}
                      </td>

                      <td style={{ padding: '12px 6px' }}>
                        {cap.thinking && row.thinking ? (
                          <Select
                            className="qv-select"
                            style={{
                              height: 28,
                              fontSize: 12.5,
                              minWidth: 96,
                              backgroundColor: 'transparent',
                              border: 'none',
                              paddingLeft: 4,
                              color: 'var(--text-secondary)',
                              cursor: 'pointer',
                            }}
                            value={
                              row.thinkingEffort && GOOSE_THINKING_EFFORTS.includes(row.thinkingEffort)
                                ? row.thinkingEffort
                                : 'medium'
                            }
                            onChange={(e) =>
                              updateRow(model.id, { thinkingEffort: e.target.value as ThinkingEffort })
                            }
                          >
                            {GOOSE_THINKING_EFFORTS.map((eff) => (
                              <option key={eff} value={eff} style={{ background: 'var(--bg-raised)' }}>
                                {t(`composer.effort${eff.charAt(0).toUpperCase()}${eff.slice(1)}`)}
                              </option>
                            ))}
                          </Select>
                        ) : (
                          <span style={{ color: 'var(--text-faint)' }}>-</span>
                        )}
                      </td>

                      <td style={{ padding: '12px 6px', textAlign: 'center' }}>
                        <Toggle
                          checked={row.visible}
                          ariaLabel={`${t('settings.models.colVisibility')}: ${model.name}`}
                          onChange={(v) => updateRow(model.id, { visible: v })}
                        />
                      </td>

                      <td style={{ padding: '10px 6px' }}>
                        <ContextWindowField
                          value={model.defaultContextWindow}
                          onChange={(tokens) => updateRow(model.id, { contextWindow: tokens ?? 0 })}
                          testId={`manage-model-context-${model.id}`}
                          compact
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}

          {tab === 'custom' && activeRows.length > 0 && (
            <div style={{ marginTop: 14, marginBottom: 8 }}>
              <button type="button" className="qv-btn" onClick={() => setOpenModal('addModel')}>
                <Plus size={14} /> {t('settings.models.manageAddModelsBtn').replace(/^\+\s*/, '')}
              </button>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          style={{
            padding: '12px 20px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text-muted)' }}>
            <Info size={14} style={{ flexShrink: 0 }} />
            <span>{t('settings.models.manageFooterNote')}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              className="qv-btn"
              style={{ background: 'var(--bg-elevated)', borderColor: 'transparent' }}
              onClick={() => setOpenModal('none')}
            >
              {t('settings.models.cancel')}
            </button>
            <button
              type="button"
              className="qv-btn qv-btn-accent"
              data-testid="manage-models-save"
              disabled={saving || invalidContext}
              onClick={() => void handleSave()}
            >
              {t('settings.models.saveSettings')}
            </button>
          </div>
        </div>
    </ModalShell>
  );
};
