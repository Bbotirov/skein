import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, FolderOpen, Share2, X } from 'lucide-react';
import {
  SHARE_FORMATS,
  buildShareDoc,
  shareFileName,
  type ShareFormat,
  type SharePreview,
  type ShareSource,
} from '../../../shared/shareExport';
import type { TranscriptMessage } from '../../../shared/chat';
import type { TaskItem } from '../../store/sessionStore';
import { useAppStore } from '../../store/appStore';
import { collectWebPages } from '../dock/taskInsights';

const FORMAT_LABEL: Record<ShareFormat, string> = { json: 'JSON', markdown: 'Markdown', html: 'HTML', pdf: 'PDF' };

export function inlineSourcesFor(msg: TranscriptMessage): ShareSource[] {
  if (msg.role !== 'assistant') return [];
  return collectWebPages([msg], 20).map((p) => ({ url: p.url, title: p.title, domain: p.domain }));
}

interface ShareDialogProps {
  task: TaskItem;
  onClose: () => void;
}

export function ShareDialog({ task, onClose }: ShareDialogProps) {
  const { t } = useTranslation();
  const pushToast = useAppStore((s) => s.pushToast);
  const [format, setFormat] = useState<ShareFormat>('markdown');
  const [includeImages, setIncludeImages] = useState(true);
  const [openFolder, setOpenFolder] = useState(false);
  const [folder, setFolder] = useState('');
  const [preview, setPreview] = useState<SharePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  const doc = useMemo(
    () =>
      buildShareDoc(
        { id: task.id, title: task.title, cwd: task.cwd, createdAt: task.createdAt, updatedAt: task.updatedAt, messages: task.messages },
        inlineSourcesFor,
      ),
    [task.id, task.title, task.cwd, task.createdAt, task.updatedAt, task.messages],
  );

  useEffect(() => {
    void window.qoder.sessions.shareDefaultDir().then((dir) => setFolder((f) => f || dir)).catch(() => undefined);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (preview) setPreview(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, preview]);

  useEffect(() => {
    setSavedPath(null);
    setError(null);
  }, [format, includeImages, folder]);

  const showPreview = async () => {
    setError(null);
    try {
      setPreview(await window.qoder.sessions.sharePreview(doc, format, includeImages));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const browse = async () => {
    const picked = await window.qoder.workspace.pickFolder().catch(() => null);
    if (picked) setFolder(picked);
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setSavedPath(null);
    try {
      const res = await window.qoder.sessions.shareSave({ doc, format, includeImages, openFolder, folder });
      if (res.ok) {
        setSavedPath(res.path);
        pushToast(t('share.saved', { file: res.path }), 'success');
      } else {
        setError(res.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const empty = task.messages.length === 0;

  return (
    <div
      className="modal-backdrop"
      data-testid="share-dialog-backdrop"
      onMouseDown={(e) => {
        if (cardRef.current && !cardRef.current.contains(e.target as Node)) onClose();
      }}
    >
      <div ref={cardRef} className="modal-card" role="dialog" aria-label={t('share.title')} data-testid="share-dialog" style={{ width: preview ? 760 : 460 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '14px 16px 6px' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8, fontWeight: 600, fontSize: 14.5 }}>
            <Share2 size={16} />
            {t('share.title')}
          </span>
          <button type="button" className="titlebar-icon-btn" aria-label={t('common.close')} data-testid="share-close" onClick={onClose}>
            <X size={15} />
          </button>
        </div>
        {preview ? (
          <div style={{ padding: '6px 16px 16px', display: 'flex', flexDirection: 'column', gap: 10, minHeight: 0 }}>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {t('share.previewOf', { format: FORMAT_LABEL[preview.format] })}
            </div>
            {preview.kind === 'html' ? (
              <iframe
                title={t('share.preview')}
                data-testid="share-preview-frame"
                sandbox=""
                srcDoc={preview.content}
                style={{ width: '100%', height: '60vh', border: '1px solid var(--border-subtle)', borderRadius: 8, background: '#fff' }}
              />
            ) : (
              <pre
                data-testid="share-preview-text"
                className="selectable-text"
                style={{ margin: 0, height: '60vh', overflow: 'auto', padding: 12, borderRadius: 8, background: 'var(--bg-code)', border: '1px solid var(--border-subtle)', fontSize: 12, whiteSpace: 'pre-wrap' }}
              >
                {preview.content}
              </pre>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="qv-btn" data-testid="share-preview-back" onClick={() => setPreview(null)}>
                {t('share.back')}
              </button>
              <button type="button" className="qv-btn qv-btn-primary" data-testid="share-save-from-preview" disabled={busy} onClick={() => void save()}>
                {t('share.save')}
              </button>
            </div>
          </div>
        ) : (
          <div style={{ padding: '6px 16px 16px', display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>{t('share.subtitle', { count: task.messages.length })}</div>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>{t('share.format')}</div>
              <div role="radiogroup" style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
                {SHARE_FORMATS.map((f) => (
                  <button
                    key={f}
                    type="button"
                    role="radio"
                    aria-checked={format === f}
                    data-testid={`share-format-${f}`}
                    className="qv-btn"
                    onClick={() => setFormat(f)}
                    style={{ justifyContent: 'center', borderColor: format === f ? 'var(--accent)' : undefined, color: format === f ? 'var(--accent)' : undefined }}
                  >
                    {FORMAT_LABEL[f]}
                  </button>
                ))}
              </div>
            </div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" data-testid="share-include-images" checked={includeImages} onChange={(e) => setIncludeImages(e.target.checked)} />
              {t('share.includeImages')}
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
              <input type="checkbox" data-testid="share-open-folder" checked={openFolder} onChange={(e) => setOpenFolder(e.target.checked)} />
              {t('share.openFolder')}
            </label>
            <div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 6 }}>{t('share.folder')}</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="qv-input" data-testid="share-folder" style={{ flex: 1, minWidth: 0 }} value={folder} onChange={(e) => setFolder(e.target.value)} />
                <button type="button" className="qv-btn" data-testid="share-browse" title={t('share.browse')} onClick={() => void browse()}>
                  <FolderOpen size={14} />
                </button>
              </div>
              <div style={{ fontSize: 11, color: 'var(--text-faint)', marginTop: 4 }} data-testid="share-file-name">
                {shareFileName(task.title, task.id, format)}
              </div>
            </div>
            {error && (
              <div role="alert" data-testid="share-error" style={{ padding: '8px 10px', borderRadius: 8, background: 'var(--danger-dim)', color: 'var(--danger-soft)', fontSize: 12.5 }}>
                {error}
              </div>
            )}
            {savedPath && (
              <div data-testid="share-saved" style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--ok)' }}>
                <Check size={13} />
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={savedPath}>
                  {savedPath}
                </span>
                <button type="button" className="qv-btn" style={{ height: 22, marginLeft: 'auto' }} data-testid="share-show-file" onClick={() => void window.qoder.app.showInFolder(savedPath)}>
                  {t('share.showFile')}
                </button>
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="qv-btn" data-testid="share-preview" disabled={empty} title={empty ? t('share.empty') : undefined} onClick={() => void showPreview()}>
                {t('share.preview')}
              </button>
              <button type="button" className="qv-btn qv-btn-primary" data-testid="share-save" disabled={busy || empty} title={empty ? t('share.empty') : undefined} onClick={() => void save()}>
                {busy ? t('share.saving') : t('share.save')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
