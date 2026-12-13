// S25: Settings → Network → Web search. Provider choice plus Brave / Tavily keys kept in the vault.
import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { KeyRound, RotateCcw, Search } from 'lucide-react';
import type { WebSearchProvider, WebSearchStatus, WebSearchTestResult } from '../../shared/webSearch';
import { useAppStore } from '../store/appStore';
import { cardStyle, sectionTitleStyle, SettingRow } from './SettingsPrimitives';
import { Select } from '../components/ui/Select';

const KEY_ROWS = [
  { provider: 'brave', env: 'BRAVE_API_KEY', label: 'braveKey' },
  { provider: 'tavily', env: 'TAVILY_API_KEY', label: 'tavilyKey' },
] as const;

type KeyProvider = (typeof KEY_ROWS)[number]['provider'];

export function WebSearchSettingsSection() {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [status, setStatus] = useState<WebSearchStatus | null>(null);
  const [drafts, setDrafts] = useState<Record<KeyProvider, string>>({ brave: '', tavily: '' });
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<WebSearchTestResult | null>(null);
  const [restarting, setRestarting] = useState(false);

  const refresh = useCallback(async () => setStatus(await window.qoder.webSearch.status()), []);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (fn: () => Promise<WebSearchStatus>, toast?: string): Promise<void> => {
    try {
      setStatus(await fn());
      if (toast) pushToast(toast, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const saveKey = async (provider: KeyProvider): Promise<void> => {
    const value = drafts[provider].trim();
    if (!value) return;
    await run(() => window.qoder.webSearch.setKey(provider, value), t('s25.webSearch.savedToast'));
    setDrafts((d) => ({ ...d, [provider]: '' }));
  };

  const test = async (): Promise<void> => {
    setTesting(true);
    setResult(null);
    try {
      setResult(await window.qoder.webSearch.test('Skein web search test'));
    } catch (err) {
      setResult({ ok: false, engine: null, count: 0, ms: 0, sample: err instanceof Error ? err.message : String(err) });
    } finally {
      setTesting(false);
    }
  };

  const restart = async (): Promise<void> => {
    setRestarting(true);
    try {
      await window.qoder.engine.restart();
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setRestarting(false);
      void refresh();
    }
  };

  if (!status) return null;
  return (
    <div data-testid="settings-web-search">
      <div style={sectionTitleStyle}>{t('s25.webSearch.title')}</div>
      <div style={cardStyle}>
        <SettingRow title={t('s25.webSearch.provider')} desc={t('s25.webSearch.providerDesc')}>
          <Select
            className="qv-select"
            data-testid="web-search-provider"
            value={status.provider}
            onChange={(e) => void run(() => window.qoder.webSearch.setProvider(e.target.value as WebSearchProvider))}
          >
            <option value="auto">{t('s25.webSearch.auto')}</option>
            <option value="duckduckgo">{t('s25.webSearch.duckduckgo')}</option>
            <option value="brave">Brave Search</option>
            <option value="tavily">Tavily</option>
          </Select>
        </SettingRow>
        {KEY_ROWS.map((row) => {
          const stored = status.keys[row.provider];
          return (
            <SettingRow key={row.provider} title={t(`s25.webSearch.${row.label}`)} desc={t('s25.webSearch.keyDesc', { env: row.env })}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  data-testid={`web-search-key-state-${row.provider}`}
                  data-stored={stored ? 'true' : 'false'}
                  style={{ fontSize: 11.5, color: stored ? 'var(--ok)' : 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                >
                  <KeyRound size={12} />
                  {stored ? t('s25.webSearch.stored') : t('s25.webSearch.notSet')}
                </span>
                <input
                  className="qv-input"
                  type="password"
                  autoComplete="off"
                  data-testid={`web-search-key-${row.provider}`}
                  style={{ width: 180 }}
                  placeholder={t('s25.webSearch.placeholder')}
                  disabled={!status.vaultAvailable}
                  value={drafts[row.provider]}
                  onChange={(e) => setDrafts((d) => ({ ...d, [row.provider]: e.target.value }))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void saveKey(row.provider);
                  }}
                />
                <button
                  type="button"
                  className="qv-btn"
                  data-testid={`web-search-save-${row.provider}`}
                  disabled={!drafts[row.provider].trim() || !status.vaultAvailable}
                  onClick={() => void saveKey(row.provider)}
                >
                  {t('s25.webSearch.saveKey')}
                </button>
                {stored && (
                  <button
                    type="button"
                    className="qv-btn"
                    data-testid={`web-search-remove-${row.provider}`}
                    onClick={() => void run(() => window.qoder.webSearch.setKey(row.provider, null), t('s25.webSearch.removedToast'))}
                  >
                    {t('s25.webSearch.removeKey')}
                  </button>
                )}
              </div>
            </SettingRow>
          );
        })}
        <SettingRow
          title={t('s25.webSearch.test')}
          desc={
            result ? (
              <span data-testid="web-search-test-result" data-ok={result.ok ? 'true' : 'false'} data-engine={result.engine ?? ''}>
                {result.ok
                  ? t('s25.webSearch.testOk', { engine: result.engine ?? '?', count: result.count, ms: result.ms })
                  : t('s25.webSearch.testFail', { sample: result.sample })}
              </span>
            ) : status.vaultAvailable ? (
              ''
            ) : (
              t('s25.webSearch.noVault')
            )
          }
          last={!status.restartPending}
        >
          <button type="button" className="qv-btn qv-btn-accent" data-testid="web-search-test" disabled={testing} onClick={() => void test()}>
            <Search size={13} /> {testing ? t('s25.webSearch.testing') : t('s25.webSearch.test')}
          </button>
        </SettingRow>
        {status.restartPending && (
          <SettingRow title={t('s25.webSearch.restartNeeded')} desc="" last>
            {status.canRestart && (
              <button type="button" className="qv-btn" data-testid="web-search-restart" disabled={restarting} onClick={() => void restart()}>
                <RotateCcw size={13} /> {t('s25.engine.restart')}
              </button>
            )}
          </SettingRow>
        )}
      </div>
    </div>
  );
}
