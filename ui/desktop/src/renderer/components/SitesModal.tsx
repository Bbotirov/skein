import React, { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, FolderOpen, Globe, Plus, Sparkles } from 'lucide-react';
import type { LocalSiteDescriptor } from '../../shared/sites';
import { useAppStore } from '../store/appStore';
import { usePreviewStore } from '../store/previewStore';
import { useSessionStore } from '../store/sessionStore';
import { LoadingState } from './ui/LoadingState';
import { Modal } from './ui/Modal';

export const SitesModal: React.FC = () => {
  const { t } = useTranslation();
  const openModal = useAppStore((s) => s.openModal);
  const setOpenModal = useAppStore((s) => s.setOpenModal);
  const navigate = useAppStore((s) => s.navigate);
  const pushToast = useAppStore((s) => s.pushToast);

  const workspaces = useSessionStore((s) => s.workspaces);
  const activeWorkspaceId = useSessionStore((s) => s.activeWorkspaceId);
  const tasks = useSessionStore((s) => s.tasks);
  const activeTaskId = useSessionStore((s) => s.activeTaskId);
  const createTask = useSessionStore((s) => s.createTask);
  const sendMessageToTask = useSessionStore((s) => s.sendMessageToTask);

  const isOpen = openModal === 'sites';
  const activeWsPath = workspaces.find((w) => w.id === activeWorkspaceId)?.path;
  const activeTask = tasks.find((tk) => tk.id === activeTaskId);
  const effectiveCwd = activeWsPath ?? activeTask?.cwd;

  const [sites, setSites] = useState<LocalSiteDescriptor[]>([]);
  const [loading, setLoading] = useState(false);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const refreshSites = useCallback(async () => {
    if (typeof window === 'undefined' || !window.qoder?.sites?.list) return;
    setLoading(true);
    try {
      const list = await window.qoder.sites.list(effectiveCwd, activeTaskId ?? undefined);
      setSites(list);
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setLoading(false);
    }
  }, [effectiveCwd, activeTaskId, pushToast]);

  useEffect(() => {
    if (!isOpen) return;
    setNewName('');
    void refreshSites();
  }, [isOpen, refreshSites]);

  if (!isOpen) return null;

  const handleCreateTemplate = async () => {
    const trimmed = newName.trim();
    if (!trimmed) {
      pushToast(t('s26.sites.nameRequired'), 'error');
      return;
    }
    setCreating(true);
    try {
      const created = await window.qoder.sites.create(effectiveCwd, trimmed, activeTaskId ?? undefined);
      setNewName('');
      await refreshSites();
      pushToast(t('s26.sites.createdToast', { name: created.slug }), 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    } finally {
      setCreating(false);
    }
  };

  const handleCreateWithAgent = async () => {
    const targetName = newName.trim() || 'landing';
    setOpenModal('none');
    try {
      const task =
        activeTask ??
        (await createTask(t('s26.sites.agentTaskTitle', { name: targetName }), {
          cwd: effectiveCwd,
        }));
      navigate('chat', { taskId: task.id });
      await sendMessageToTask(
        task.id,
        t('s26.sites.agentPrompt', { name: targetName }),
      );
    } catch (err) {
      pushToast(err instanceof Error ? err.message : String(err), 'error');
    }
  };

  const handlePreview = async (site: LocalSiteDescriptor) => {
    setOpenModal('none');
    await usePreviewStore.getState().openPreview(site.indexPath, activeTaskId ?? undefined);
  };

  return (
    <Modal
      open={isOpen}
      onClose={() => setOpenModal('none')}
      label={t('s26.sites.modalTitle')}
      title={t('s26.sites.modalTitle')}
      width="md"
      testId="sites-modal"
      footer={
        <button
          type="button"
          className="qv-btn"
          onClick={() => setOpenModal('none')}
        >
          {t('common.close')}
        </button>
      }
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--text-muted)' }}>
          {t('s26.sites.subtitle')}
        </p>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <input
            type="text"
            className="qv-input"
            data-testid="site-create-input"
            style={{ flex: 1, minWidth: 160 }}
            placeholder={t('s26.sites.namePlaceholder')}
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !creating) void handleCreateTemplate();
            }}
          />
          <button
            type="button"
            className="qv-btn qv-btn-primary"
            data-testid="site-create-btn"
            disabled={creating}
            onClick={() => void handleCreateTemplate()}
          >
            <Plus size={13} />
            <span>{t('s26.sites.createTemplate')}</span>
          </button>
          <button
            type="button"
            className="qv-btn"
            data-testid="site-create-agent-btn"
            onClick={() => void handleCreateWithAgent()}
          >
            <Sparkles size={13} />
            <span>{t('s26.sites.createWithAgent')}</span>
          </button>
        </div>

        {loading ? (
          <LoadingState testId="sites-loading" label={t('s26.sites.loading')} skeletonLines={2} />
        ) : sites.length === 0 ? (
          <div
            data-testid="sites-empty"
            style={{
              padding: 16,
              borderRadius: 8,
              border: '1px dashed var(--border-subtle)',
              color: 'var(--text-faint)',
              fontSize: 12.5,
              textAlign: 'center',
            }}
          >
            {t('s26.sites.empty')}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
            {sites.map((site) => (
              <div
                key={site.indexPath}
                data-testid="site-row"
                data-site-slug={site.slug}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'var(--bg-raised)',
                  border: '1px solid var(--border-subtle)',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                  <Globe size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>
                      {site.name}
                    </div>
                    <div
                      style={{
                        fontSize: 11,
                        color: 'var(--text-faint)',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                      title={site.indexPath}
                    >
                      {site.indexPath}
                    </div>
                  </div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    className="qv-btn"
                    title={t('s26.sites.revealFolder')}
                    onClick={() => void window.qoder.app.showInFolder(site.indexPath)}
                  >
                    <FolderOpen size={12} />
                  </button>
                  <button
                    type="button"
                    className="qv-btn qv-btn-primary"
                    data-testid={`site-preview-${site.slug}`}
                    onClick={() => void handlePreview(site)}
                  >
                    <Eye size={12} />
                    <span>{t('s26.sites.preview')}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};
