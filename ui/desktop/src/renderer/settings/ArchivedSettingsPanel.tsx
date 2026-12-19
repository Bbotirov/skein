import { confirmDialog } from '../components/ui/ConfirmDialog';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArchiveRestore, Search, Trash2 } from 'lucide-react';
import { archivedTasks } from '../../shared/archive';
import { useSessionStore } from '../store/sessionStore';
import { useAppStore } from '../store/appStore';
import { cardStyle, SettingRow } from './SettingsPrimitives';
import { onTabListKeyDown } from '../components/ui/tabList';

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** Settings → Archived: local archived tasks with search, Unarchive and Delete all (archived only). */
export function ArchivedSettingsPanel() {
  const { t } = useTranslation();
  const tasks = useSessionStore((s) => s.tasks);
  const unarchiveTask = useSessionStore((s) => s.unarchiveTask);
  const deleteTask = useSessionStore((s) => s.deleteTask);
  const clearArchivedTasks = useSessionStore((s) => s.clearArchivedTasks);
  const pushToast = useAppStore((s) => s.pushToast);
  const [query, setQuery] = useState('');
  const all = archivedTasks(tasks);
  const shown = archivedTasks(tasks, query);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }} data-testid="settings-archived">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <h1 className="s28-settings-h1">{t('settings.pages.archived')}</h1>
        {all.length > 0 && (
          <button
            type="button"
            className="qv-btn"
            data-testid="archived-delete-all"
            onClick={async () => {
              if (!(await confirmDialog({ title: t('s24.confirm.genericTitle'), body: t('archive.confirmDeleteAll', { count: all.length }), confirmLabel: t('s24.confirm.actionDelete'), danger: true }))) return;
              clearArchivedTasks();
              pushToast(t('archive.deletedAll', { count: all.length }), 'success');
            }}
          >
            <Trash2 size={14} /> {t('archive.deleteAll')}
          </button>
        )}
      </div>
      <div role="tablist" aria-label={t('archive.tabTasks')} onKeyDown={onTabListKeyDown} style={{ display: 'flex', gap: 16, borderBottom: '1px solid var(--border-subtle)' }}>
        <button type="button" role="tab" id="archived-tab-tasks" aria-controls="archived-tabpanel" aria-selected tabIndex={0} data-testid="archived-tab-tasks" style={{ padding: '6px 2px', fontSize: 13, fontWeight: 600, borderBottom: '2px solid var(--accent)' }}>
          {t('archive.tabTasks')} ({all.length})
        </button>
      </div>
      <div role="tabpanel" id="archived-panel-tasks" aria-labelledby="archived-tab-tasks" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div style={{ position: 'relative' }}>
        <Search size={14} style={{ position: 'absolute', left: 10, top: 9, color: 'var(--text-faint)' }} />
        <input
          className="qv-input"
          data-testid="archived-search"
          placeholder={t('archive.search')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ width: '100%', paddingLeft: 30 }}
        />
      </div>
      <div style={cardStyle}>
        {shown.length === 0 ? (
          <div data-testid="archived-empty" style={{ padding: 28, textAlign: 'center', color: 'var(--text-muted)' }}>
            {all.length === 0 ? t('archive.empty') : t('archive.noMatches')}
          </div>
        ) : (
          shown.map((item, idx) => (
            <div key={item.id} data-testid="archived-row" data-task-id={item.id}>
              <SettingRow title={item.title} desc={`${formatDate(item.updatedAt)}${item.cwd ? ` · ${item.cwd}` : ''}`} last={idx === shown.length - 1}>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button type="button" className="qv-btn" data-testid="archived-unarchive" onClick={() => unarchiveTask(item.id)}>
                    <ArchiveRestore size={14} /> {t('common.unarchive')}
                  </button>
                  <button
                    type="button"
                    className="qv-btn"
                    data-testid="archived-delete"
                    title={t('archive.deleteOne')}
                    aria-label={t('archive.deleteOne')}
                    onClick={async () => {
                      if (await confirmDialog({ title: t('s24.confirm.genericTitle'), body: t('archive.confirmDeleteOne', { title: item.title }), confirmLabel: t('s24.confirm.actionDelete'), danger: true })) deleteTask(item.id);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </SettingRow>
            </div>
          ))
        )}
      </div>
      </div>
    </div>
  );
}
