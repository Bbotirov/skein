import React, { useEffect, useState } from 'react';
import { MessageSquare, Square } from 'lucide-react';
import type { DesktopPetState } from '../../shared/pet';

export const CompanionActivitySurface: React.FC = () => {
  const [petState, setPetState] = useState<DesktopPetState>({
    enabled: true,
    activePetId: 'qoduck',
    phase: 'running',
    sizePercent: 100,
    activityWidth: 380,
    activityOpen: true,
    activeTaskId: null,
    activeTaskTitle: 'Skein',
    activeDetail: 'Running · Tool call',
    tasks: [],
    bubbleOpen: true,
  });

  useEffect(() => {
    void window.qoder.pet.getState().then(setPetState).catch(() => undefined);
    return window.qoder.pet.onStateChanged(setPetState);
  }, []);

  const phaseDotColor =
    petState.phase === 'failed'
      ? '#EF4444'
      : petState.phase === 'waiting'
        ? '#E6CE6A'
        : '#8D8E88';

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        padding: 4,
        background: 'transparent',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          borderRadius: 12,
          background: '#141512',
          border: '1px solid #2b2d27',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          color: '#F2F1E8',
        }}
      >
        <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 5 }}>
          <div
            style={{
              fontSize: 15,
              fontWeight: 500,
              color: '#F2F1E8',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {petState.activeTaskTitle || 'Skein'}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: '#999A94' }}>
            {/* 3x3 Status Matrix */}
            <span
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 3px)',
                gap: 2,
                flexShrink: 0,
              }}
            >
              {Array.from({ length: 9 }).map((_, idx) => (
                <span
                  key={idx}
                  style={{
                    width: 3,
                    height: 3,
                    borderRadius: 1,
                    background: idx % 2 === 0 ? phaseDotColor : 'rgba(255,255,255,0.28)',
                  }}
                />
              ))}
            </span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {petState.activeDetail || 'Running · Tool call'}
            </span>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            title="Open chat workbench"
            onClick={() => void window.qoder.pet.action({ action: 'openWorkbench' })}
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: '#2B2C27',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'grid',
              placeItems: 'center',
              color: '#E7E7E1',
            }}
          >
            <MessageSquare size={15} fill="currentColor" />
          </button>

          <button
            type="button"
            title="Stop active task"
            onClick={() => void window.qoder.pet.action({ action: 'stopActiveTask' })}
            style={{
              width: 34,
              height: 34,
              borderRadius: 9,
              background: '#2B2C27',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'grid',
              placeItems: 'center',
            }}
          >
            <Square size={12} fill="#E5534B" color="#E5534B" />
          </button>
        </div>
      </div>
    </div>
  );
};
