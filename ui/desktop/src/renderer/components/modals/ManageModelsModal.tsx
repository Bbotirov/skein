import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Info, Boxes, Plus, HelpCircle } from 'lucide-react';
import { EFFORT_LABELS, normalizeContextWindow, type ModelDescriptor } from '../../../shared/models';
import { GOOSE_THINKING_EFFORTS, type ModelOverride, type ThinkingEffort } from '../../../shared/settings';
import { hostOf } from '../../../shared/modelEndpoint';
import { useAppStore } from '../../store/appStore';
import { useSettingsStore } from '../../store/settingsStore';
import { ModelBrandIcon } from '../ModelBrandIcon';
import { Toggle } from '../Toggle';
import { ContextWindowField } from './ContextWindowField';

export const ManageModelsModal: React.FC = () => {
  const { t } = useTranslation();
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const settings = useSettingsStore((s) => s.settings);

  const [saving, setSaving] = useState(false);

  const customDescriptors = useMemo<ModelDescriptor[]>(() => {
    return settings.model.customModels.map((cm) => {
      const prov = settings.model.providers.find((p) => p.id === cm.providerId);
      const hasThinking = cm.capabilities.includes('thinking');
      return {
        id: cm.id,
        name: cm.label || cm.model,
        providerId: cm.providerId,
        providerName: prov ? hostOf(prov.baseUrl) || prov.label || cm.providerId : cm.providerId,
        providerColor: '#73CD94',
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
      await window.qoder.models.saveOverrides(draft);
      await window.qoder.models.setContextWindows(
        Object.fromEntries(Object.entries(draft).map(([id, r]) => [id, r.contextWindow])),
      );
      pushToast('Model settings saved');
      setOpenModal('none');
    } catch (err) {
      pushToast(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err), 'error');
    } finally {
      setSaving(false);
    }
  };

  const activeRows = customDescriptors;

  return (
    <div className="modal-backdrop" onClick={() => setOpenModal('none')}>
      <div
        className="modal-card"
        style={{ width: 780, maxWidth: '94vw', maxHeight: '84vh', background: 'var(--bg-modal-outer)' }}
        onClick={(e) => e.stopPropagation()}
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
          <h2 style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>{t('composer.manageModels')}</h2>

          <button type="button" className="titlebar-icon-btn" onClick={() => setOpenModal('none')}>
            <X size={16} />
          </button>
        </div>

        {/* Recessed Body */}
        <div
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
          {activeRows.length === 0 ? (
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
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  <th style={{ textAlign: 'left', padding: '10px 6px', fontWeight: 500 }}>{t('settings.models.colModel')}</th>
                  <th style={{ textAlign: 'center', padding: '10px 6px', fontWeight: 500 }}>{t('settings.models.colThinking')}</th>
                  <th style={{ textAlign: 'left', padding: '10px 6px', fontWeight: 500 }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <span>{t('settings.models.colThinkingEffort')}</span>
                      <HelpCircle size={12} style={{ color: 'var(--text-faint)' }} />
                    </span>
                  </th>
                  <th style={{ textAlign: 'center', padding: '10px 6px', fontWeight: 500 }}>{t('settings.models.colVisibility')}</th>
                  <th style={{ textAlign: 'left', padding: '10px 6px', fontWeight: 500, width: 220 }}>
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
                            <span style={{ fontWeight: 500 }}>{model.name}</span>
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
                        {model.supportsThinking ? (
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
                        {model.supportsThinking && row.thinking ? (
                          <select
                            className="qv-select"
                            style={{
                              height: 28,
                              fontSize: 12.5,
                              minWidth: 96,
                              background: 'transparent',
                              border: 'none',
                              padding: '0 4px',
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
                                {EFFORT_LABELS[eff]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ color: 'var(--text-faint)' }}>-</span>
                        )}
                      </td>

                      <td style={{ padding: '12px 6px', textAlign: 'center' }}>
                        <Toggle
                          checked={row.visible}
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

          {activeRows.length > 0 && (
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
      </div>
    </div>
  );
};
