import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Activity, Check, Loader2, MessageSquare, Square, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { formatDuration, type DesktopPetState, type PetPointerSample, type PetSheetPayload, type PetTaskCard, type PetVisualKey } from '../../shared/pet';
import { PETDEX_ID_PREFIX, petdexCellStyle, petdexRowForPhase } from '../../shared/petdex';
import { lookVisualFor, QODUCK_SPRITES } from './petAssets';

const DRAG_THRESHOLD_PX = 4;
const JUMP_DURATION_MS = 750;
const BUBBLE_GAP_PX = 8;
const MAX_SLIVERS = 2;
const SLIVER_STEP_PX = 6;

const sprites = QODUCK_SPRITES;

function spriteSizeFor(sizePercent: number): number {
  return Math.max(2, Math.round((128 * sizePercent) / 100 / 2) * 2);
}

/** Active tasks first (newest first), then finished ones (newest first). */
function orderCards(tasks: PetTaskCard[]): PetTaskCard[] {
  const active = (c: PetTaskCard) => c.status === 'running' || c.status === 'waiting';
  return [...tasks].sort((a, b) => Number(active(b)) - Number(active(a)) || (b.endedAt ?? b.startedAt) - (a.endedAt ?? a.startedAt));
}

const TaskCard: React.FC<{ card: PetTaskCard; expanded: boolean }> = ({ card, expanded }) => {
  const { t } = useTranslation();
  const active = card.status === 'running' || card.status === 'waiting';
  const duration = formatDuration((card.endedAt ?? Date.now()) - card.startedAt);
  const line =
    card.status === 'running'
      ? `${t('s25.pet.running')} · ${card.label || t('s25.pet.thinking')}`
      : card.status === 'waiting'
        ? t('s25.pet.waiting')
        : t(`s25.pet.${card.status}`, { duration });
  const icon =
    card.status === 'running' ? (
      <Loader2 size={13} className="qv-pet-spin" />
    ) : card.status === 'waiting' ? (
      <span style={{ width: 8, height: 8, borderRadius: 9999, background: 'currentColor' }} />
    ) : card.status === 'done' ? (
      <Check size={14} strokeWidth={2.6} />
    ) : card.status === 'failed' ? (
      <X size={14} strokeWidth={2.6} />
    ) : (
      <Square size={10} />
    );
  return (
    <div className="qv-pet-card" data-testid="pet-card" data-session-id={card.sessionId} data-status={card.status} data-expanded={expanded ? 'true' : 'false'}>
      <div className="qv-pet-card-head">
        <span className="qv-pet-card-icon" data-status={card.status} data-testid="pet-card-icon">
          {icon}
        </span>
        <span className="qv-pet-card-title" title={card.title}>
          {card.title}
        </span>
        <button
          type="button"
          className="qv-pet-card-btn"
          data-testid="pet-card-open"
          title={t('s25.pet.openChat')}
          aria-label={t('s25.pet.openChat')}
          onClick={() => void window.qoder.pet.action({ action: 'openTask', sessionId: card.sessionId })}
        >
          <MessageSquare size={13} />
        </button>
        {active && (
          <button
            type="button"
            className="qv-pet-card-btn"
            data-kind="stop"
            data-testid="pet-card-stop"
            title={t('s25.pet.stop')}
            aria-label={t('s25.pet.stop')}
            onClick={() => void window.qoder.pet.action({ action: 'stopTask', sessionId: card.sessionId })}
          >
            <Square size={11} fill="currentColor" />
          </button>
        )}
      </div>
      <div className="qv-pet-card-detail" data-testid="pet-card-detail">
        {line}
      </div>
      {active && card.thinking && (
        <pre className="qv-pet-card-thinking" data-testid="pet-card-thinking">
          {card.thinking}
        </pre>
      )}
    </div>
  );
};

export const PetSurface: React.FC = () => {
  const { t } = useTranslation();
  const [petState, setPetState] = useState<DesktopPetState>({
    enabled: true,
    activePetId: 'qoduck',
    phase: 'idle',
    sizePercent: 100,
    activityWidth: 380,
    activityOpen: false,
    activeTaskId: null,
    activeTaskTitle: 'Skein',
    activeDetail: 'Ready',
    tasks: [],
    bubbleOpen: true,
    bubbleSide: 'left',
  });
  const [pointer, setPointer] = useState<PetPointerSample>({ direction: null, dx: 0, dy: 0, withinRadius: false, onPet: false });
  const [waving, setWaving] = useState(true);
  const [jumping, setJumping] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [dragDir, setDragDir] = useState<'left' | 'right' | null>(null);
  const [hovered, setHovered] = useState(false);
  const [stackHovered, setStackHovered] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);
  const [petSheet, setPetSheet] = useState<PetSheetPayload | null>(null);
  const [petFrame, setPetFrame] = useState(0);

  const reducedMotion = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const dragOriginRef = useRef<{ startX: number; startY: number; lastX: number; dragging: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const wasOnPetRef = useRef(false);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const lastLayoutRef = useRef<string>('');

  useEffect(() => {
    void window.qoder.pet.getState().then(setPetState).catch(() => undefined);
    const unsubState = window.qoder.pet.onStateChanged(setPetState);
    const unsubPointer = window.qoder.pet.onPointerSample(setPointer);
    const waveTimer = setTimeout(() => setWaving(false), 2600);
    return () => {
      clearTimeout(waveTimer);
      unsubState();
      unsubPointer();
    };
  }, []);

  useEffect(() => {
    return () => {
      if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    };
  }, []);

  const isPetdex = petState.activePetId.startsWith(PETDEX_ID_PREFIX);
  useEffect(() => {
    setPetFrame(0);
    if (!petState.activePetId.startsWith(PETDEX_ID_PREFIX)) {
      setPetSheet(null);
      return undefined;
    }
    let alive = true;
    void window.qoder.pet
      .sheet(petState.activePetId)
      .then((res) => {
        if (alive) setPetSheet(res);
      })
      .catch(() => {
        if (alive) setPetSheet(null);
      });
    return () => {
      alive = false;
    };
  }, [petState.activePetId]);

  const petdexReady = isPetdex && Boolean(petSheet?.ok && petSheet.dataUrl);
  useEffect(() => {
    if (!petdexReady || reducedMotion) return undefined;
    const ms = petState.phase === 'idle' ? 220 : 130;
    const timer = window.setInterval(() => setPetFrame((f) => (f + 1) % 8), ms);
    return () => window.clearInterval(timer);
  }, [petdexReady, reducedMotion, petState.phase]);

  useEffect(() => {
    if (petState.phase !== 'idle' || waving || pointer.withinRadius || dragDir) {
      setBlinking(false);
      return;
    }
    let blinkReset: ReturnType<typeof setTimeout> | null = null;
    const interval = setInterval(() => {
      setBlinking(true);
      blinkReset = setTimeout(() => setBlinking(false), 1100);
    }, 5500);
    return () => {
      clearInterval(interval);
      if (blinkReset) clearTimeout(blinkReset);
    };
  }, [petState.phase, waving, pointer.withinRadius, dragDir]);

  const triggerJump = useMemo(
    () => () => {
      setJumping(true);
      if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
      jumpTimerRef.current = setTimeout(() => setJumping(false), JUMP_DURATION_MS);
    },
    [],
  );

  // Trigger a single jump right when the cursor enters Qoduck's sprite area.
  useEffect(() => {
    const onPetNow = Boolean(pointer.onPet);
    if (onPetNow && !wasOnPetRef.current && !dragDir && !reducedMotion) {
      wasOnPetRef.current = true;
      triggerJump();
    } else if (!onPetNow) {
      wasOnPetRef.current = false;
    }
  }, [pointer.onPet, dragDir, reducedMotion, triggerJump]);

  const bubbleSide = petState.bubbleSide === 'right' ? 'right' : 'left';
  const spriteSize = spriteSizeFor(petState.sizePercent);
  const columnWidth = Math.max(spriteSize + 24, 120);
  const columnHeight = spriteSize + 44;
  const bubbleWidth = Math.min(480, Math.max(280, petState.activityWidth || 380));
  const cards = useMemo(() => orderCards(petState.tasks ?? []), [petState.tasks]);
  const showBubble = petState.bubbleOpen && cards.length > 0;
  const expanded = stackHovered && cards.length > 1;

  useEffect(() => {
    if (!showBubble) setStackHovered(false);
  }, [showBubble]);

  // The pet window is exactly as large as what it shows: the main process anchors Qoduck's own column.
  useLayoutEffect(() => {
    const send = () => {
      const bubble = bubbleRef.current;
      const width = showBubble ? columnWidth + BUBBLE_GAP_PX + bubbleWidth : columnWidth;
      const height = showBubble && bubble ? Math.max(columnHeight, Math.ceil(bubble.getBoundingClientRect().height) + 42) : columnHeight;
      const key = `${width}x${height}`;
      if (key === lastLayoutRef.current) return;
      lastLayoutRef.current = key;
      void window.qoder.pet.action({ action: 'layout', width, height });
    };
    send();
    const bubble = bubbleRef.current;
    if (!bubble || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(send);
    ro.observe(bubble);
    return () => ro.disconnect();
  }, [showBubble, columnWidth, columnHeight, bubbleWidth, expanded, cards]);

  const { visualKey, imgSrc, lookOffset } = useMemo((): {
    visualKey: string;
    imgSrc: string;
    lookOffset: { x: number; y: number };
  } => {
    const zero = { x: 0, y: 0 };
    const pick = (k: PetVisualKey) => ({
      visualKey: k,
      imgSrc: reducedMotion ? sprites[k].stillSrc : sprites[k].animatedSrc,
      lookOffset: zero,
    });
    if (dragDir === 'left') return pick('runningLeft');
    if (dragDir === 'right') return pick('runningRight');
    if (jumping) return pick('jumping');
    if (!reducedMotion && pointer.withinRadius && !pointer.onPet) {
      const look = lookVisualFor(pointer.direction);
      if (look) {
        const dist = Math.hypot(pointer.dx, pointer.dy) || 1;
        const shift = Math.min(4, Math.max(1, dist * 0.035));
        return {
          visualKey: `${look}-${pointer.direction}`,
          imgSrc: sprites[look].animatedSrc,
          lookOffset: {
            x: Math.round((pointer.dx / dist) * shift * 10) / 10,
            y: Math.round((pointer.dy / dist) * shift * 10) / 10,
          },
        };
      }
    }
    if (petState.phase !== 'idle') return pick(petState.phase);
    if (waving) return pick('waving');
    if (blinking) return pick('idleEye');
    // S24: the pet is its own always-on-top window from the first launch, so a looping idle sprite would keep
    // the compositor busy all day (idle CPU 3–9 % of a core in smoke-installed). Idle is a still frame; the
    // blink above and the active phases still animate.
    return { visualKey: 'idle', imgSrc: sprites.idle.stillSrc, lookOffset: zero };
  }, [dragDir, jumping, petState.phase, waving, pointer.withinRadius, pointer.onPet, pointer.direction, pointer.dx, pointer.dy, blinking, reducedMotion]);

  const displayedSrc = imageFailed ? sprites.idle.stillSrc : imgSrc;
  const petdexRow = petdexRowForPhase(petState.phase);
  const petdexCol = reducedMotion ? 0 : petFrame % 8;
  const petdexGeom = petdexReady && petSheet
    ? petdexCellStyle(
        {
          columns: petSheet.columns ?? 8,
          rows: petSheet.rows ?? 9,
          cellWidth: petSheet.cellWidth ?? 48,
          cellHeight: petSheet.cellHeight ?? 52,
        },
        petdexRow,
        petdexCol,
        spriteSize,
      )
    : null;
  const visualKeyFinal = petdexReady ? `petdex-${petdexRow}-${petdexCol}` : visualKey;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = { startX: e.screenX, startY: e.screenY, lastX: e.screenX, dragging: false };
    suppressClickRef.current = false;
    void window.qoder.pet.action({ action: 'dragStart' });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    if (!origin) return;
    const dist = Math.hypot(e.screenX - origin.startX, e.screenY - origin.startY);
    if (!origin.dragging && dist > DRAG_THRESHOLD_PX) {
      origin.dragging = true;
      suppressClickRef.current = true;
    }
    if (origin.dragging) {
      const dx = e.screenX - origin.lastX;
      if (Math.abs(dx) >= 2) setDragDir(dx < 0 ? 'left' : 'right');
      origin.lastX = e.screenX;
      void window.qoder.pet.action({ action: 'dragMove' });
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    setDragDir(null);
    void window.qoder.pet.action({ action: 'dragEnd' });
    if (!origin?.dragging) suppressClickRef.current = false;
  };

  const slivers = expanded ? 0 : Math.min(MAX_SLIVERS, cards.length - 1);
  const hiddenCount = expanded ? 0 : cards.length - 1;

  return (
    <div
      data-testid="pet-surface"
      data-phase={petState.phase}
      data-bubble-side={bubbleSide}
      data-active-pet={petState.activePetId}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={{
        width: '100%',
        height: '100%',
        background: 'transparent',
        display: 'flex',
        flexDirection: bubbleSide === 'right' ? 'row-reverse' : 'row',
        alignItems: 'flex-end',
        justifyContent: bubbleSide === 'right' ? 'flex-start' : 'flex-end',
        gap: showBubble ? BUBBLE_GAP_PX : 0,
        userSelect: 'none',
        overflow: 'hidden',
      }}
    >
      {showBubble && (
        <div
          ref={bubbleRef}
          className="qv-pet-bubble"
          data-testid="pet-bubble"
          data-expanded={expanded ? 'true' : 'false'}
          data-count={cards.length}
          style={{ width: bubbleWidth, flex: 'none' }}
          onPointerEnter={() => setStackHovered(true)}
          onPointerLeave={() => setStackHovered(false)}
        >
          {expanded ? (
            cards.map((c) => <TaskCard key={c.sessionId} card={c} expanded />)
          ) : (
            <>
              <div className="qv-pet-stack" data-testid="pet-stack" style={{ paddingTop: slivers * SLIVER_STEP_PX }}>
                {Array.from({ length: slivers }, (_, i) => (
                  <div
                    key={i}
                    className="qv-pet-sliver"
                    data-testid="pet-card-sliver"
                    style={{ top: (slivers - 1 - i) * SLIVER_STEP_PX, left: 8 + (i + 1) * 6, right: 8 + (i + 1) * 6, opacity: 0.85 - i * 0.2 }}
                  />
                ))}
                <TaskCard card={cards[0]} expanded={false} />
              </div>
              {hiddenCount > 0 && (
                <span className="qv-pet-more" data-testid="pet-more">
                  {t('s25.pet.moreTasks', { count: hiddenCount })}
                </span>
              )}
            </>
          )}
        </div>
      )}

      <div
        style={{
          width: columnWidth,
          height: columnHeight,
          flex: 'none',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'flex-end',
          paddingBottom: 6,
          boxSizing: 'border-box',
        }}
      >
        <div
          data-testid="pet-sprite"
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishDrag}
          onPointerCancel={finishDrag}
          onClick={() => {
            if (suppressClickRef.current) {
              suppressClickRef.current = false;
              return;
            }
            triggerJump();
          }}
          onDoubleClick={() => void window.qoder.pet.action({ action: 'openWorkbench' })}
          onContextMenu={(e) => {
            e.preventDefault();
            if (dragOriginRef.current?.dragging) return;
            void window.qoder.pet.action({ action: 'contextMenu' });
          }}
          data-visual-key={visualKeyFinal}
          style={{
            position: 'relative',
            width: spriteSize,
            height: spriteSize,
            cursor: dragDir ? 'grabbing' : 'grab',
            display: 'grid',
            placeItems: 'center',
          }}
        >
          {petdexReady && petdexGeom && petSheet?.dataUrl ? (
            <div
              data-testid="pet-sprite-petdex"
              data-row={petdexRow}
              data-col={petdexCol}
              style={{
                width: (petSheet.cellWidth ?? 48) * petdexGeom.scale,
                height: (petSheet.cellHeight ?? 52) * petdexGeom.scale,
                overflow: 'hidden',
                position: 'relative',
                pointerEvents: 'none',
              }}
            >
              <img
                src={petSheet.dataUrl}
                alt={petSheet.displayName ?? 'Petdex pet'}
                draggable={false}
                onError={() => setPetSheet(null)}
                style={{
                  position: 'absolute',
                  left: 0,
                  top: 0,
                  width: petdexGeom.sheetWidth,
                  height: petdexGeom.sheetHeight,
                  maxWidth: 'none',
                  transform: `translate(${petdexGeom.offsetX}px, ${petdexGeom.offsetY}px)`,
                  pointerEvents: 'none',
                }}
              />
            </div>
          ) : (
            <img
              src={displayedSrc}
              alt="Qoduck"
              draggable={false}
              onError={() => setImageFailed(true)}
              onLoad={() => setImageFailed(false)}
              style={{
                width: spriteSize,
                height: spriteSize,
                objectFit: 'contain',
                pointerEvents: 'none',
                transform: `translate(${lookOffset.x}px, ${lookOffset.y}px)`,
                transition: reducedMotion ? 'none' : 'transform 140ms ease-out',
              }}
            />
          )}
        </div>

        <div className="qv-pet-toolbar" data-testid="pet-toolbar" data-visible={hovered ? 'true' : 'false'}>
          <button
            type="button"
            className="qv-pet-btn"
            data-testid="pet-toggle-activity"
            data-phase={petState.phase}
            data-open={petState.bubbleOpen ? 'true' : 'false'}
            title={petState.bubbleOpen ? t('s24.pet.hideTasks') : t('s24.pet.showTasks')}
            aria-label={petState.bubbleOpen ? t('s24.pet.hideTasks') : t('s24.pet.showTasks')}
            aria-pressed={petState.bubbleOpen}
            onClick={() => void window.qoder.pet.action({ action: 'toggleActivity' })}
          >
            <Activity size={13} />
          </button>
          <button
            type="button"
            className="qv-pet-btn"
            data-testid="pet-close"
            title={t('s24.pet.close')}
            aria-label={t('s24.pet.close')}
            onClick={() => void window.qoder.pet.action({ action: 'hidePet' })}
          >
            <X size={13} />
          </button>
        </div>
      </div>
    </div>
  );
};
