import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, PanelRight, Columns2, Upload } from 'lucide-react';
import qoduckSticker from '../../../resources/branding/Qoduck01-Dwn546pz.webp';
import { hasExternalFileTransfer } from '../../shared/dnd';
import { useAppStore } from '../store/appStore';
import { useSessionStore } from '../store/sessionStore';
import { ingestDroppedOrPickedFiles } from '../utils/dndFiles';
import { Composer } from '../components/Composer';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const NewTaskView: React.FC = () => {
  const { t } = useTranslation();
  const navigate = useAppStore((s) => s.navigate);
  const toggleRightDock = useAppStore((s) => s.toggleRightDock);
  const toggleLayoutWideSplit = useAppStore((s) => s.toggleLayoutWideSplit);

  const tasks = useSessionStore((s) => s.tasks);
  const dailyCounts = useSessionStore((s) => s.dailyCounts);
  const createTask = useSessionStore((s) => s.createTask);

  const [role, setRole] = useState<'roleDefault' | 'roleFullstack' | 'roleArchitect' | 'roleReviewer'>('roleDefault');
  const [roleOpen, setRoleOpen] = useState(false);
  const [cardTab, setCardTab] = useState<'sessions' | 'usage'>('sessions');
  const [dropActive, setDropActive] = useState(false);
  const dropDepthRef = useRef(0);

  useEffect(() => {
    const resetDrag = () => {
      dropDepthRef.current = 0;
      setDropActive(false);
    };
    window.addEventListener('dragend', resetDrag);
    window.addEventListener('drop', resetDrag);
    return () => {
      window.removeEventListener('dragend', resetDrag);
      window.removeEventListener('drop', resetDrag);
    };
  }, []);

  // 52 weeks x 7 days heatmap from real persisted session dates
  const heatmapCols = useMemo(() => {
    const cols: number[][] = [];
    const today = new Date();
    const startDate = new Date(today);
    startDate.setDate(today.getDate() - 52 * 7 + 1);

    for (let w = 0; w < 52; w++) {
      const col: number[] = [];
      for (let d = 0; d < 7; d++) {
        const cur = new Date(startDate);
        cur.setDate(startDate.getDate() + w * 7 + d);
        const key = cur.toISOString().slice(0, 10);
        const count = dailyCounts[key] ?? 0;
        col.push(count === 0 ? 0 : count === 1 ? 1 : count <= 3 ? 2 : 3);
      }
      cols.push(col);
    }
    return cols;
  }, [dailyCounts]);

  const tasksCount = tasks.length;
  void tasksCount;

  const cellColor = (level: number): string => {
    if (level === 0) return 'var(--bg-raised)';
    if (level === 1) return 'var(--ok-dim)';
    if (level === 2) return 'rgba(115, 205, 148, 0.48)';
    return 'var(--ok)';
  };

  return (
    <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', padding: '10px 18px 18px' }}>
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6, height: 28 }}>
        <button type="button" className="titlebar-icon-btn" onClick={toggleRightDock} aria-label="Toggle dock">
          <PanelRight size={15} />
        </button>
        <button type="button" className="titlebar-icon-btn" onClick={toggleLayoutWideSplit} aria-label="Toggle layout">
          <Columns2 size={15} />
        </button>
      </div>

      <div
        data-testid="new-task-drop-zone"
        data-drag-over={dropActive ? 'true' : 'false'}
        className="qv-drop-zone"
        onDragEnter={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          dropDepthRef.current += 1;
          setDropActive(true);
        }}
        onDragOver={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
          if (!dropActive) setDropActive(true);
        }}
        onDragLeave={(e) => {
          if (!hasExternalFileTransfer(e.dataTransfer?.types)) return;
          e.preventDefault();
          e.stopPropagation();
          dropDepthRef.current = Math.max(0, dropDepthRef.current - 1);
          if (dropDepthRef.current === 0) setDropActive(false);
        }}
        onDrop={(e) => {
          const files = e.dataTransfer?.files;
          if (!hasExternalFileTransfer(e.dataTransfer?.types) && (!files || files.length === 0)) {
            return;
          }
          e.preventDefault();
          e.stopPropagation();
          dropDepthRef.current = 0;
          setDropActive(false);
          if (files && files.length > 0) {
            void ingestDroppedOrPickedFiles(files);
          }
        }}
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 20,
          position: 'relative',
          borderRadius: 12,
        }}
      >
        {dropActive && (
          <div data-testid="new-task-drop-overlay" className="qv-drop-overlay">
            <Upload size={22} style={{ color: 'var(--accent)' }} />
            <span>{t('composer.dropNewTaskHint')}</span>
          </div>
        )}
        <div style={{ textAlign: 'center', position: 'relative' }}>
          <img
            src={qoduckSticker}
            alt="Qoduck"
            style={{ width: 78, height: 78, objectFit: 'contain', marginBottom: 8, borderRadius: 16 }}
          />
          <h1 style={{ margin: 0, fontSize: 20, fontWeight: 600, letterSpacing: '-0.02em' }}>
            {t('home.beyondCoding')}
          </h1>

          <div
            style={{
              marginTop: 6,
              fontSize: 15.5,
              color: 'var(--text-muted)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              position: 'relative',
            }}
          >
            <span>{t('home.whatCanBuild')}</span>
            <button
              type="button"
              onClick={() => setRoleOpen((v) => !v)}
              style={{
                color: 'var(--text-secondary)',
                borderBottom: '1px solid var(--border-strong)',
                paddingBottom: 1,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 3,
              }}
            >
              <span>{t(`home.${role}`)}</span>
              <ChevronDown size={13} />
            </button>
            <span>{t('home.helpYouBuild')}</span>

            {roleOpen && (
              <div className="menu-popup" style={{ position: 'absolute', top: '100%', left: '50%', transform: 'translateX(-50%)', marginTop: 6, minWidth: 180 }}>
                {(['roleDefault', 'roleFullstack', 'roleArchitect', 'roleReviewer'] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    className="menu-item"
                    onClick={() => {
                      setRole(r);
                      setRoleOpen(false);
                    }}
                  >
                    <span>{t(`home.${r}`)}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Sessions / Credits Heatmap Card (53-new-task.png) */}
        <div
          style={{
            width: '100%',
            maxWidth: 740,
            borderRadius: 12,
            border: '1px solid var(--border-subtle)',
            background: 'var(--bg-container)',
            padding: '16px 20px 14px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 12.5 }}>
              <button
                type="button"
                onClick={() => setCardTab('sessions')}
                style={{
                  fontWeight: cardTab === 'sessions' ? 600 : 400,
                  color: cardTab === 'sessions' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t('home.sessionsTab')}
              </button>
              <button
                type="button"
                onClick={() => setCardTab('usage')}
                style={{
                  fontWeight: cardTab === 'usage' ? 600 : 400,
                  color: cardTab === 'usage' ? 'var(--text-primary)' : 'var(--text-muted)',
                }}
              >
                {t('home.usageTab')}
              </button>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(52, minmax(0, 1fr))', gap: 3 }}>
            {heatmapCols.map((col, wIdx) => (
              <div key={wIdx} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                {col.map((lvl, dIdx) => (
                  <div
                    key={dIdx}
                    style={{
                      width: '100%',
                      aspectRatio: '1 / 1',
                      borderRadius: 2,
                      background: cellColor(cardTab === 'usage' && lvl > 0 ? Math.max(1, lvl - 1) : lvl),
                    }}
                  />
                ))}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 8, fontSize: 11, color: 'var(--text-faint)', padding: '0 10px' }}>
            {MONTHS.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </div>
        </div>
      </div>

      <Composer
        mode="new-task"
        onSend={async (prompt, attachments) => {
          const created = await createTask(prompt, { attachments });
          navigate('chat', { taskId: created.id });
        }}
      />
    </div>
  );
};
