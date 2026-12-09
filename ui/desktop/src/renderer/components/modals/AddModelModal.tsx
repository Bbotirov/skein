import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { X, Eye, EyeOff, ExternalLink, ChevronDown, Check, RefreshCw, Plus } from 'lucide-react';
import { PROVIDER_PRESETS, type ProviderPreset } from '../../../shared/models';
import type { ProviderAuthType, ProviderProtocol } from '../../../shared/settings';
import { useAppStore } from '../../store/appStore';

export const AddModelModal: React.FC = () => {
  const { t } = useTranslation();
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const pushToast = useAppStore((s) => s.pushToast);

  const [selectedPreset, setSelectedPreset] = useState<ProviderPreset>(PROVIDER_PRESETS[0]);
  const [providerMenuOpen, setProviderMenuOpen] = useState(false);
  const [customLabel, setCustomLabel] = useState(PROVIDER_PRESETS[0].label);
  const [typeMode, setTypeMode] = useState<'tokenPlan' | 'apiKey'>('apiKey');
  const [baseUrl, setBaseUrl] = useState(PROVIDER_PRESETS[0].defaultBaseUrl);
  const [protocol, setProtocol] = useState<ProviderProtocol>(PROVIDER_PRESETS[0].protocol);
  const [authType, setAuthType] = useState<ProviderAuthType>(PROVIDER_PRESETS[0].authType);
  const [selectedModels, setSelectedModels] = useState<string[]>(PROVIDER_PRESETS[0].suggestedModels.slice(0, 1));
  const [availableModels, setAvailableModels] = useState<string[]>(PROVIDER_PRESETS[0].suggestedModels);
  const [modelFilter, setModelFilter] = useState('');
  const [customModelInput, setCustomModelInput] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);

  const [validating, setValidating] = useState(false);
  const [fetchingModels, setFetchingModels] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const isCustom = selectedPreset.group === 'custom';
  const canSkipKey = authType === 'none' || Boolean(selectedPreset.allowEmptyKey);
  const effectiveAuthType: ProviderAuthType = apiKey.trim()
    ? authType === 'none'
      ? protocol === 'anthropic'
        ? 'api-key'
        : 'bearer'
      : authType
    : 'none';

  const handleSelectPreset = (preset: ProviderPreset) => {
    setSelectedPreset(preset);
    setCustomLabel(preset.label);
    setBaseUrl(preset.defaultBaseUrl);
    setProtocol(preset.protocol);
    setAuthType(preset.authType);
    if (!preset.supportsTokenPlan) {
      setTypeMode('apiKey');
    }
    setAvailableModels(preset.suggestedModels);
    setSelectedModels(preset.suggestedModels.slice(0, 1));
    setModelFilter('');
    setStatusMsg(null);
    setProviderMenuOpen(false);
  };

  const toggleModel = (modelName: string) => {
    setSelectedModels((prev) =>
      prev.includes(modelName) ? prev.filter((x) => x !== modelName) : [...prev, modelName],
    );
  };

  const handleAddManualModel = () => {
    const clean = customModelInput.trim();
    if (!clean) return;
    if (!availableModels.includes(clean)) {
      setAvailableModels((prev) => [...prev, clean]);
    }
    if (!selectedModels.includes(clean)) {
      setSelectedModels((prev) => [...prev, clean]);
    }
    setCustomModelInput('');
  };

  const handleTestConnection = async () => {
    if (!baseUrl.trim() || (!apiKey.trim() && !canSkipKey)) {
      setStatusMsg({ ok: false, text: 'Enter Base URL and API key before testing.' });
      return;
    }
    setFetchingModels(true);
    setStatusMsg(null);
    try {
      const res = await window.qoder.models.validate({
        baseUrl,
        protocol,
        authType: effectiveAuthType,
        apiKey: apiKey.trim(),
        probeModel: selectedModels[0] || availableModels[0],
      });
      setStatusMsg({ ok: res.ok, text: res.message });
      if (res.ok && res.models.length > 0) {
        const merged = Array.from(new Set([...availableModels, ...res.models]));
        setAvailableModels(merged);
        if (selectedModels.length === 0) {
          setSelectedModels(res.models.slice(0, 2));
        }
      }
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setFetchingModels(false);
    }
  };

  const handleValidateAndSave = async () => {
    if ((!apiKey.trim() && !canSkipKey) || !baseUrl.trim() || selectedModels.length === 0) return;
    setValidating(true);
    setStatusMsg(null);
    try {
      const res = await window.qoder.models.validate({
        baseUrl,
        protocol,
        authType: effectiveAuthType,
        apiKey: apiKey.trim(),
        probeModel: selectedModels[0],
      });
      if (!res.ok) {
        setStatusMsg({ ok: false, text: res.message });
        return;
      }

      const providerLabel = (isCustom ? customLabel.trim() : '') || selectedPreset.label;
      await window.qoder.models.addProvider({
        presetId: selectedPreset.id,
        label: providerLabel,
        type:
          selectedPreset.id === 'custom-anthropic'
            ? 'anthropic-compatible'
            : isCustom
              ? 'openai-compatible'
              : 'preset',
        protocol,
        authType: effectiveAuthType,
        baseUrl,
        apiKey: apiKey.trim(),
        tokenPlan: typeMode === 'tokenPlan',
        models: selectedModels,
        contextWindow: selectedPreset.defaultContextWindow,
      });

      pushToast(`Added ${selectedModels.length} model(s) for ${providerLabel}`, 'success');
      setOpenModal('none');
    } catch (err) {
      setStatusMsg({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setValidating(false);
    }
  };

  const groups = useMemo(
    () => [
      { key: 'recommended', label: 'Recommended', items: PROVIDER_PRESETS.filter((p) => p.group === 'recommended') },
      { key: 'more', label: 'More', items: PROVIDER_PRESETS.filter((p) => p.group === 'more') },
      { key: 'custom', label: 'Custom', items: PROVIDER_PRESETS.filter((p) => p.group === 'custom') },
    ],
    [],
  );

  const visibleModels = useMemo(() => {
    const q = modelFilter.trim().toLowerCase();
    if (!q) return availableModels;
    return availableModels.filter((m) => m.toLowerCase().includes(q));
  }, [availableModels, modelFilter]);

  const canSubmit =
    (apiKey.trim().length > 0 || canSkipKey) &&
    baseUrl.trim().length > 0 &&
    selectedModels.length > 0 &&
    !validating;

  return (
    <div
      className="modal-backdrop"
      style={{ overflowY: 'auto', padding: '16px 0' }}
      onClick={() => setOpenModal('none')}
    >
      <div
        className="modal-card"
        style={{
          width: 540,
          maxWidth: '94vw',
          padding: 20,
          gap: 14,
          overflow: 'visible',
          background: 'var(--bg-modal-outer)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>Add model</h2>
          <button type="button" className="titlebar-icon-btn" onClick={() => setOpenModal('none')}>
            <X size={16} />
          </button>
        </div>

        <div
          style={{
            background: 'var(--bg-settings-card)',
            borderRadius: 10,
            padding: 16,
            border: '1px solid var(--border-subtle)',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          {/* Provider Dropdown */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, position: 'relative' }}>
            <label style={{ fontSize: 12.5, fontWeight: 500 }}>{t('settings.models.provider')}</label>
            <button
              type="button"
              className="qv-select"
              style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
              onClick={() => setProviderMenuOpen((v) => !v)}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ width: 10, height: 10, borderRadius: 9999, background: selectedPreset.color }} />
                <span>{selectedPreset.label}</span>
              </span>
              <ChevronDown size={14} style={{ color: 'var(--text-muted)' }} />
            </button>

            {providerMenuOpen && (
              <div
                className="menu-popup"
                style={{
                  position: 'absolute',
                  top: '100%',
                  left: 0,
                  right: 0,
                  marginTop: 4,
                  maxHeight: 320,
                  overflowY: 'auto',
                  zIndex: 280,
                }}
              >
                {groups.map((grp) => (
                  <div key={grp.key}>
                    <div style={{ padding: '6px 10px 4px', fontSize: 11.5, color: 'var(--text-muted)', fontWeight: 500 }}>
                      {grp.label}
                    </div>
                    {grp.items.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className="menu-item"
                        onClick={() => handleSelectPreset(preset)}
                      >
                        <span className="menu-item-left">
                          <span style={{ width: 9, height: 9, borderRadius: 9999, background: preset.color }} />
                          <span>{preset.label}</span>
                        </span>
                        {selectedPreset.id === preset.id && <Check size={14} style={{ color: 'var(--accent)' }} />}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Type / Custom Provider Name + Auth */}
          {isCustom ? (
            <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 10 }}>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontSize: 12.5, fontWeight: 500 }}>{t('settings.models.providerName')}</label>
                <input
                  className="qv-input"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  placeholder="Custom provider name"
                />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontSize: 12.5, fontWeight: 500 }}>{t('settings.models.authType')}</label>
                <select
                  className="qv-select"
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value as ProviderAuthType)}
                >
                  <option value="bearer">Bearer token</option>
                  <option value="api-key">API Key header</option>
                  <option value="none">{t('settings.models.authNone')}</option>
                </select>
              </div>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label style={{ fontSize: 12.5, fontWeight: 500 }}>{t('settings.models.type')}</label>
                {selectedPreset.purchaseUrl && (
                  <button
                    type="button"
                    onClick={() => void window.qoder.app.openExternal(selectedPreset.purchaseUrl!)}
                    style={{ fontSize: 12, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                  >
                    <span>{t('settings.models.purchaseTokenPlan')}</span>
                    <ExternalLink size={12} />
                  </button>
                )}
              </div>
              <select
                className="qv-select"
                value={typeMode}
                onChange={(e) => setTypeMode(e.target.value as 'tokenPlan' | 'apiKey')}
              >
                <option value="apiKey">{t('settings.models.apiKey')}</option>
                {selectedPreset.supportsTokenPlan && <option value="tokenPlan">{t('settings.models.tokenPlan')}</option>}
              </select>
            </div>
          )}

          {/* Base URL & Protocol */}
          <div style={{ display: 'grid', gridTemplateColumns: isCustom ? '1.6fr 1fr' : '1fr', gap: 10 }}>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label style={{ fontSize: 12.5, fontWeight: 500 }}>{t('settings.models.baseUrl')}</label>
              <input
                className="qv-input"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.openai.com/v1"
              />
            </div>
            {isCustom && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                <label style={{ fontSize: 12.5, fontWeight: 500 }}>{t('settings.models.protocol')}</label>
                <select
                  className="qv-select"
                  value={protocol}
                  onChange={(e) => {
                    const nextProto = e.target.value as ProviderProtocol;
                    setProtocol(nextProto);
                    if (authType !== 'none') {
                      setAuthType(nextProto === 'anthropic' ? 'api-key' : 'bearer');
                    }
                  }}
                >
                  <option value="openai">OpenAI Chat (/chat/completions)</option>
                  <option value="openai-responses">OpenAI Responses (/responses)</option>
                  <option value="anthropic">Anthropic (/v1/messages)</option>
                </select>
              </div>
            )}
          </div>

          {/* Models Multi-select + Manual Input + Fetch */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label style={{ fontSize: 12.5, fontWeight: 500 }}>{t('settings.models.modelsLabel')}</label>
              <button
                type="button"
                className="qv-btn"
                style={{ height: 24, fontSize: 11.5 }}
                disabled={fetchingModels}
                onClick={() => void handleTestConnection()}
              >
                <RefreshCw size={11} />
                <span>{t('settings.models.fetchModels')}</span>
              </button>
            </div>

            {availableModels.length > 8 && (
              <input
                className="qv-input"
                style={{ height: 28, fontSize: 12 }}
                placeholder={t('settings.models.filterModels')}
                value={modelFilter}
                onChange={(e) => setModelFilter(e.target.value)}
              />
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, maxHeight: 132, overflowY: 'auto' }}>
              {visibleModels.map((m) => {
                const active = selectedModels.includes(m);
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => toggleModel(m)}
                    style={{
                      height: 26,
                      padding: '0 10px',
                      borderRadius: 7,
                      fontSize: 12,
                      border: active ? '1px solid var(--accent-border)' : '1px solid var(--border-default)',
                      background: active ? 'var(--accent-dim)' : 'var(--bg-app)',
                      color: active ? 'var(--accent)' : 'var(--text-secondary)',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 5,
                    }}
                  >
                    {active && <Check size={12} />}
                    <span>{m}</span>
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <input
                className="qv-input"
                style={{ flex: 1 }}
                placeholder={t('settings.models.selectModels')}
                value={customModelInput}
                onChange={(e) => setCustomModelInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddManualModel();
                  }
                }}
              />
              <button type="button" className="qv-btn" style={{ height: 32 }} onClick={handleAddManualModel}>
                <Plus size={14} /> Add
              </button>
            </div>
          </div>

          {/* API Key */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <label style={{ fontSize: 12.5, fontWeight: 500 }}>{t('settings.models.apiKey')}</label>
              <button
                type="button"
                onClick={() => void window.qoder.app.openExternal(selectedPreset.docsUrl)}
                style={{ fontSize: 12, color: 'var(--accent)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
              >
                <span>{t('settings.models.getApiKey')}</span>
                <ExternalLink size={12} />
              </button>
            </div>
            <div style={{ position: 'relative' }}>
              <input
                type={showKey ? 'text' : 'password'}
                className="qv-input"
                style={{ width: '100%', paddingRight: 36 }}
                placeholder="Enter your API Key"
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
              <button
                type="button"
                aria-label="Toggle API key visibility"
                onClick={() => setShowKey((v) => !v)}
                style={{
                  position: 'absolute',
                  right: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: 'var(--text-muted)',
                }}
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            {canSkipKey && (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                {t('settings.models.localNoKeyHint')}
              </div>
            )}
          </div>

          {statusMsg && (
            <div
              data-testid="add-model-status"
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                fontSize: 12.5,
                background: statusMsg.ok ? 'var(--ok-dim)' : 'var(--danger-dim)',
                color: statusMsg.ok ? 'var(--ok)' : 'var(--danger-soft)',
              }}
            >
              {statusMsg.text}
            </div>
          )}
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 2 }}>
          <button
            type="button"
            className="qv-btn"
            style={{ background: 'transparent', borderColor: 'transparent' }}
            onClick={() => setOpenModal('none')}
          >
            {t('settings.models.cancel')}
          </button>
          <button
            type="button"
            className="qv-btn"
            disabled={fetchingModels || !baseUrl.trim() || (!apiKey.trim() && !canSkipKey)}
            onClick={() => void handleTestConnection()}
          >
            {t('settings.models.testConnection')}
          </button>
          <button
            type="button"
            className="qv-btn qv-btn-accent"
            disabled={!canSubmit}
            onClick={() => void handleValidateAndSave()}
          >
            {validating ? t('settings.models.validating') : t('settings.models.validateAndAdd')}
          </button>
        </div>
      </div>
    </div>
  );
};
