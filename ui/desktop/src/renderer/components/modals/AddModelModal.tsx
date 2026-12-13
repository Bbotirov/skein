import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ModalShell } from '../ui/Modal';
import { Check, Eye, EyeOff, Plug, X } from 'lucide-react';
import { checkApiKey, checkBaseUrl, checkModelId, isLocalBaseUrl, type EndpointProtocol } from '../../../shared/modelEndpoint';
import {
  OPENCODE_GO_BASE_URL,
  OPENCODE_GO_SUGGESTED_MODELS,
  isOpenCodeGoBaseInput,
} from '../../../shared/opencodeGo';
import type { SafeProviderView } from '../../../shared/models';
import { useAppStore } from '../../store/appStore';
import { useSettingsStore } from '../../store/settingsStore';
import { DEFAULT_CONTEXT_WINDOW } from '../../../shared/models';
import { ContextWindowField } from './ContextWindowField';
import { Select } from '../ui/Select';

const labelStyle: React.CSSProperties = { fontSize: 12.5, fontWeight: 500 };
const hintStyle: React.CSSProperties = { fontSize: 11.5, color: 'var(--text-muted)' };

/**
 * Add model = Base URL + API key. Connect lists {base}/models; the user picks one and saves.
 * When the endpoint has no list, a Model ID field takes its place. The key goes to the main
 * process once, on Connect / Save, and is never read back.
 */
export const AddModelModal: React.FC = () => {
  const { t } = useTranslation();
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const pushToast = useAppStore((s) => s.pushToast);
  const editingId = useAppStore((s) => s.editingModelProviderId);

  const [editing, setEditing] = useState<SafeProviderView | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [label, setLabel] = useState('');

  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [manual, setManual] = useState(false);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState('');
  const [manualId, setManualId] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  // S20-I: null while a Custom value is invalid.
  const [contextWindow, setContextWindow] = useState<number | null>(DEFAULT_CONTEXT_WINDOW);
  const [contextKey, setContextKey] = useState(0);
  const [thinking, setThinking] = useState(false);
  const [vision, setVision] = useState(false);
  const [probed, setProbed] = useState<Record<string, { thinking?: boolean; vision?: boolean }>>({});
  const [protocol, setProtocol] = useState<EndpointProtocol>('openai');
  const [noKeyChoice, setNoKeyChoice] = useState(false);

  useEffect(() => {
    if (!editingId) return;
    let alive = true;
    void window.qoder.models.list().then((res) => {
      const p = res.providers.find((x) => x.id === editingId);
      if (!alive || !p) return;
      setEditing(p);
      setBaseUrl(p.baseUrl);
      setProtocol(p.protocol ?? 'openai');
      setNoKeyChoice(Boolean(p.noKey));
      setSelected(p.models[0] ?? '');
      setManualId(p.models[0] ?? '');
      setLabel(p.label !== p.models[0] ? p.label : '');
      const cm = useSettingsStore.getState().settings.model.customModels.find((m) => m.providerId === p.id);
      if (cm?.contextWindow) {
        setContextWindow(cm.contextWindow);
        setContextKey((k) => k + 1);
      }
      if (cm) {
        setThinking(cm.capabilities.includes('thinking'));
        setVision(cm.capabilities.includes('vision'));
      }
    });
    return () => {
      alive = false;
    };
  }, [editingId]);

  const resetConnection = () => {
    setConnected(false);
    setModels([]);
    setManual(false);
    setStatus(null);
  };

  const isLocal = isLocalBaseUrl(baseUrl);
  const noKey = isLocal && noKeyChoice;
  const keyRequired = !noKey && (!editing?.hasKey || Boolean(editing?.noKey));
  const urlCheck = checkBaseUrl(baseUrl);
  const keyCheck = noKey ? null : apiKey.trim() ? checkApiKey(apiKey) : keyRequired ? checkApiKey('') : null;
  const fieldsValid = urlCheck.ok && (!keyCheck || keyCheck.ok);

  const handleConnect = async () => {
    if (!urlCheck.ok) {
      setStatus({ ok: false, text: urlCheck.error });
      return;
    }
    if (keyCheck && !keyCheck.ok) {
      setStatus({ ok: false, text: keyCheck.error });
      return;
    }
    setConnecting(true);
    setStatus(null);
    try {
      const res = await window.qoder.models.connect({
        baseUrl,
        apiKey: noKey ? undefined : apiKey.trim() || undefined,
        providerId: editing?.id,
        protocol,
        noKey,
      });
      setStatus({ ok: res.ok, text: res.message });
      if (!res.ok) {
        setConnected(false);
        return;
      }
      setConnected(true);
      setModels(res.models);
      setProbed(res.capabilities ?? {});
      setManual(Boolean(res.listUnavailable) || res.models.length === 0);
      if (res.models.length > 0 && !res.models.includes(selected)) setSelected(res.models[0]);
    } catch (err) {
      setStatus({ ok: false, text: err instanceof Error ? err.message : String(err) });
    } finally {
      setConnecting(false);
    }
  };

  const visibleModels = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? models.filter((m) => m.toLowerCase().includes(q)) : models;
  }, [models, filter]);

  const chosenModel = manual ? manualId.trim() : selected;
  const hint = probed[chosenModel];

  useEffect(() => {
    if (!hint) return;
    if (hint.thinking !== undefined) setThinking(hint.thinking);
    if (hint.vision !== undefined) setVision(hint.vision);
  }, [chosenModel, hint]);
  const modelCheck = checkModelId(chosenModel);
  const canSave = connected && fieldsValid && modelCheck.ok && contextWindow !== null && !saving;

  const handleSave = async () => {
    if (!modelCheck.ok) {
      setStatus({ ok: false, text: modelCheck.error });
      return;
    }
    setSaving(true);
    try {
      const saved = await window.qoder.models.save({
        providerId: editing?.id,
        baseUrl,
        apiKey: noKey ? undefined : apiKey.trim() || undefined,
        model: modelCheck.value,
        protocol,
        noKey,
        label: label.trim() || undefined,
        contextWindow: contextWindow ?? undefined,
        thinking,
        vision,
      });
      setApiKey('');
      pushToast(`${saved.label} · ${saved.host}`, 'success');
      setOpenModal('none');
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setStatus({ ok: false, text: raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') });
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell
      label={editing ? t('settings.models.editModelTitle') : t('settings.models.addModelTitle')}
      testId="add-model-modal"
      backdropStyle={{ overflowY: 'auto', padding: '16px 0' }}
      style={{ width: 520, maxWidth: '94vw', padding: 20, gap: 14, overflow: 'visible', background: 'var(--bg-modal-outer)' }}
      onClose={() => setOpenModal('none')}
    >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h2 id="add-model-title" style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
            {editing ? t('settings.models.editModelTitle') : t('settings.models.addModelTitle')}
          </h2>
          <button type="button" className="titlebar-icon-btn" aria-label={t('settings.models.cancel')} onClick={() => setOpenModal('none')}>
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
          {!editing && (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={hintStyle}>{t('s26.opencodeGo.presetLabel')}</span>
              <button
                type="button"
                className="qv-btn"
                data-testid="add-model-preset-opencode-go"
                style={{ height: 26, padding: '0 10px', fontSize: 12 }}
                onClick={() => {
                  setBaseUrl(OPENCODE_GO_BASE_URL);
                  setLabel('OpenCode Go');
                  setProtocol('openai');
                  setNoKeyChoice(false);
                  setManualId(OPENCODE_GO_SUGGESTED_MODELS[0]);
                  resetConnection();
                }}
              >
                OpenCode Go
              </button>
            </div>
          )}

          {isOpenCodeGoBaseInput(baseUrl) && (
            <div
              data-testid="opencode-go-notice"
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--bg-raised)',
                border: '1px solid var(--border-subtle)',
                fontSize: 11.5,
                color: 'var(--text-muted)',
                lineHeight: 1.45,
              }}
            >
              {t('s26.opencodeGo.notice')}
            </div>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label htmlFor="add-model-base-url" style={labelStyle}>
              {t('settings.models.baseUrl')}
            </label>
            <input
              id="add-model-base-url"
              data-testid="add-model-base-url"
              className="qv-input"
              value={baseUrl}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              placeholder="https://api.example.com/v1"
              aria-invalid={baseUrl.trim() ? !urlCheck.ok : undefined}
              onChange={(e) => {
                setBaseUrl(e.target.value);
                resetConnection();
              }}
            />
            <div style={hintStyle}>
              {baseUrl.trim() && !urlCheck.ok ? urlCheck.error : t('settings.models.baseUrlHint')}
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label htmlFor="add-model-protocol" style={labelStyle}>
              {t('s25.models.protocol')}
            </label>
            <Select
              id="add-model-protocol"
              data-testid="add-model-protocol"
              className="qv-select"
              value={protocol}
              onChange={(e) => {
                setProtocol(e.target.value as EndpointProtocol);
                resetConnection();
              }}
            >
              <option value="openai">{t('s25.models.protocolOpenai')}</option>
              <option value="openai-responses">{t('s25.models.protocolResponses')}</option>
              <option value="anthropic">{t('s25.models.protocolAnthropic')}</option>
            </Select>
            <div style={hintStyle}>{t('s25.models.protocolHint')}</div>
          </div>

          {isLocal && (
            <label className="qv-cap-row" style={{ alignItems: 'flex-start' }}>
              <input
                type="checkbox"
                data-testid="add-model-no-key"
                checked={noKeyChoice}
                onChange={(e) => {
                  setNoKeyChoice(e.target.checked);
                  resetConnection();
                }}
              />
              <span>{t('s25.models.noKey')}</span>
              <span className="qv-cap-hint">{t('s25.models.noKeyHint')}</span>
            </label>
          )}

          {!noKey && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <label htmlFor="add-model-api-key" style={labelStyle}>
              {t('settings.models.apiKey')}
            </label>
            <div style={{ position: 'relative' }}>
              <input
                id="add-model-api-key"
                data-testid="add-model-api-key"
                type={showKey ? 'text' : 'password'}
                className="qv-input"
                style={{ width: '100%', paddingRight: 36 }}
                spellCheck={false}
                autoComplete="off"
                placeholder={
                  editing?.hasKey
                    ? editing.maskedKey || '••••••••'
                    : isOpenCodeGoBaseInput(baseUrl)
                      ? 'oc_sk_…'
                      : 'sk-…'
                }
                value={apiKey}
                aria-invalid={apiKey.trim() ? !checkApiKey(apiKey).ok : undefined}
                onChange={(e) => {
                  setApiKey(e.target.value);
                  resetConnection();
                }}
              />
              <button
                type="button"
                aria-label={showKey ? t('settings.models.hideKey') : t('settings.models.showKey')}
                title={showKey ? t('settings.models.hideKey') : t('settings.models.showKey')}
                onClick={() => setShowKey((v) => !v)}
                style={{ position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
              >
                {showKey ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
            {apiKey.trim() && keyCheck && !keyCheck.ok ? (
              <div style={hintStyle}>{keyCheck.error}</div>
            ) : editing?.hasKey && !editing.noKey ? (
              <div style={hintStyle}>{t('settings.models.apiKeyKeep')}</div>
            ) : null}
          </div>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              className="qv-btn"
              data-testid="add-model-connect"
              disabled={connecting || !fieldsValid}
              onClick={() => void handleConnect()}
            >
              <Plug size={13} />
              <span>{connecting ? t('settings.models.connecting') : t('settings.models.connect')}</span>
            </button>
            {!connected && !status && <span style={hintStyle}>{t('settings.models.connectFirst')}</span>}
          </div>

          {status && (
            <div
              data-testid="add-model-status"
              role="status"
              style={{
                padding: '8px 12px',
                borderRadius: 8,
                fontSize: 12.5,
                background: status.ok ? 'var(--ok-dim)' : 'var(--danger-dim)',
                color: status.ok ? 'var(--ok)' : 'var(--danger-soft)',
              }}
            >
              {status.text}
            </div>
          )}

          {connected && !manual && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <span style={labelStyle}>{t('settings.models.model')}</span>
                <button type="button" style={{ fontSize: 12, color: 'var(--accent)' }} onClick={() => setManual(true)}>
                  {t('settings.models.enterManually')}
                </button>
              </div>
              {models.length > 8 && (
                <input
                  className="qv-input"
                  style={{ height: 28, fontSize: 12 }}
                  aria-label={t('settings.models.filterModels')}
                  placeholder={t('settings.models.filterModels')}
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                />
              )}
              <div
                role="listbox"
                aria-label={t('settings.models.model')}
                data-testid="add-model-list"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  maxHeight: 180,
                  overflowY: 'auto',
                  border: '1px solid var(--border-subtle)',
                  borderRadius: 8,
                }}
              >
                {visibleModels.length === 0 ? (
                  <div style={{ ...hintStyle, padding: 10 }}>{t('settings.models.noMatch')}</div>
                ) : (
                  visibleModels.map((m) => {
                    const active = m === selected;
                    return (
                      <button
                        key={m}
                        type="button"
                        role="option"
                        aria-selected={active}
                        data-testid="add-model-option"
                        onClick={() => setSelected(m)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '6px 10px',
                          fontSize: 12.5,
                          textAlign: 'left',
                          background: active ? 'var(--accent-dim)' : 'transparent',
                          color: active ? 'var(--accent)' : 'var(--text-secondary)',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{m}</span>
                        {active && <Check size={13} />}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          )}

          {connected && manual && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <label htmlFor="add-model-model-id" style={labelStyle}>
                  {t('settings.models.modelId')}
                </label>
                {models.length > 0 && (
                  <button type="button" style={{ fontSize: 12, color: 'var(--accent)' }} onClick={() => setManual(false)}>
                    {t('settings.models.pickFromList')}
                  </button>
                )}
              </div>
              <input
                id="add-model-model-id"
                data-testid="add-model-model-id"
                className="qv-input"
                spellCheck={false}
                autoComplete="off"
                value={manualId}
                onChange={(e) => setManualId(e.target.value)}
              />
              <div style={hintStyle}>{t('settings.models.modelIdHint')}</div>
            </div>
          )}

          {connected && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <label htmlFor="add-model-label" style={labelStyle}>
                {t('settings.models.displayName')}
              </label>
              <input
                id="add-model-label"
                className="qv-input"
                value={label}
                placeholder={chosenModel}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>
          )}

          {connected && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              <span style={labelStyle}>{t('settings.models.colContextWindow')}</span>
              <ContextWindowField
                key={contextKey}
                value={contextWindow ?? DEFAULT_CONTEXT_WINDOW}
                onChange={setContextWindow}
                testId="add-model-context"
              />
            </div>
          )}

          {connected && (
            <fieldset className="qv-cap-fieldset" data-testid="add-model-capabilities">
              <legend style={labelStyle}>{t('s24.models.colReasoning')} · {t('s24.models.colVision')}</legend>
              <label className="qv-cap-row">
                <input type="checkbox" data-testid="add-model-reasoning" checked={thinking} onChange={(e) => setThinking(e.target.checked)} />
                <span>{t('s24.models.colReasoning')}</span>
                <span className="qv-cap-hint">{t('s24.models.reasoningHint')}</span>
              </label>
              <label className="qv-cap-row">
                <input type="checkbox" data-testid="add-model-vision" checked={vision} onChange={(e) => setVision(e.target.checked)} />
                <span>{t('s24.models.colVision')}</span>
                <span className="qv-cap-hint">{t('s24.models.visionHint')}</span>
              </label>
              <div className="qv-cap-hint" data-testid="add-model-probe" data-probed={hint ? 'true' : 'false'}>
                {hint
                  ? t('s24.models.probeFound', {
                      caps: [hint.thinking ? t('s24.models.colReasoning') : null, hint.vision ? t('s24.models.colVision') : null]
                        .filter(Boolean)
                        .join(', ') || '—',
                    })
                  : t('s24.models.probeNone')}
              </div>
            </fieldset>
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
            className="qv-btn qv-btn-accent"
            data-testid="add-model-save"
            disabled={!canSave}
            title={!connected ? t('settings.models.connectFirst') : undefined}
            onClick={() => void handleSave()}
          >
            {saving ? t('settings.models.saving') : t('settings.models.save')}
          </button>
        </div>
    </ModalShell>
  );
};
