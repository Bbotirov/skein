import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { DesktopPetState, PetPointerSample, PetVisualKey } from '../../shared/pet';
import { getSpriteMapForPet, getLookFramesForPet } from './petAssets';

const DRAG_THRESHOLD_PX = 4;
const JUMP_DURATION_MS = 750;

export const PetSurface: React.FC = () => {
  const { t } = useTranslation();
  const [petState, setPetState] = useState<DesktopPetState>({
    enabled: true,
    activePetId: 'qoduck',
    phase: 'idle',
    sizePercent: 100,
    activityWidth: 380,
    activityOpen: true,
    activeTaskId: null,
    activeTaskTitle: 'Skein',
    activeDetail: 'Ready',
  });
  const [pointer, setPointer] = useState<PetPointerSample>({
    direction: null,
    dx: 0,
    dy: 0,
    withinRadius: false,
  });
  const [waving, setWaving] = useState(true);
  const [jumping, setJumping] = useState(false);
  const [blinking, setBlinking] = useState(false);
  const [dragDir, setDragDir] = useState<'left' | 'right' | null>(null);
  const [hovered, setHovered] = useState(false);
  const [imageFailed, setImageFailed] = useState(false);

  const reducedMotion = useMemo(
    () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
    [],
  );

  const dragOriginRef = useRef<{ startX: number; startY: number; lastX: number; dragging: boolean } | null>(null);
  const suppressClickRef = useRef(false);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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

  const sprites = getSpriteMapForPet(petState.activePetId);
  const lookFrames = getLookFramesForPet(petState.activePetId);

  // Periodic idle blink every ~5.5s when idle & not waving/looking
  useEffect(() => {
    if (petState.phase !== 'idle' || waving || pointer.direction !== null || dragDir) {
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
  }, [petState.phase, waving, pointer.direction, dragDir]);

  const spriteSize = useMemo(
    () => Math.max(2, Math.round(((128 * petState.sizePercent) / 100) / 2) * 2),
    [petState.sizePercent],
  );

  const { visualKey, imgSrc } = useMemo((): { visualKey: string; imgSrc: string } => {
    if (dragDir === 'left') {
      return {
        visualKey: 'runningLeft',
        imgSrc: reducedMotion ? sprites.runningLeft.stillSrc : sprites.runningLeft.animatedSrc,
      };
    }
    if (dragDir === 'right') {
      return {
        visualKey: 'runningRight',
        imgSrc: reducedMotion ? sprites.runningRight.stillSrc : sprites.runningRight.animatedSrc,
      };
    }
    if (jumping) {
      return {
        visualKey: 'jumping',
        imgSrc: reducedMotion ? sprites.jumping.stillSrc : sprites.jumping.animatedSrc,
      };
    }
    if (petState.phase !== 'idle') {
      const k = petState.phase as PetVisualKey;
      const pair = sprites[k] ?? sprites.idle;
      return {
        visualKey: k,
        imgSrc: reducedMotion ? pair.stillSrc : pair.animatedSrc,
      };
    }
    if (waving) {
      return {
        visualKey: 'waving',
        imgSrc: reducedMotion ? sprites.waving.stillSrc : sprites.waving.animatedSrc,
      };
    }
    if (!reducedMotion && lookFrames.length > 0 && pointer.direction !== null) {
      const frame = lookFrames[pointer.direction];
      if (frame) {
        return { visualKey: `look-${pointer.direction}`, imgSrc: frame };
      }
    }
    if (blinking) {
      return {
        visualKey: 'idleEye',
        imgSrc: reducedMotion ? sprites.idleEye.stillSrc : sprites.idleEye.animatedSrc,
      };
    }
    // S24: the pet is its own always-on-top window from the first launch, so a looping idle sprite would keep
    // the compositor busy all day (idle CPU 3–9 % of a core in smoke-installed). Idle is a still frame; the
    // blink above and the active phases still animate.
    return {
      visualKey: 'idle',
      imgSrc: sprites.idle.stillSrc,
    };
  }, [dragDir, jumping, petState.phase, waving, pointer.direction, blinking, reducedMotion, sprites, lookFrames]);

  const displayedSrc = imageFailed ? sprites.idle.stillSrc : imgSrc;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragOriginRef.current = {
      startX: e.screenX,
      startY: e.screenY,
      lastX: e.screenX,
      dragging: false,
    };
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
      if (Math.abs(dx) >= 2) {
        setDragDir(dx < 0 ? 'left' : 'right');
      }
      origin.lastX = e.screenX;
      void window.qoder.pet.action({ action: 'dragMove' });
    }
  };

  const finishDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = dragOriginRef.current;
    dragOriginRef.current = null;
    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragDir(null);
    void window.qoder.pet.action({ action: 'dragEnd' });
    if (!origin?.dragging) {
      suppressClickRef.current = false;
    }
  };

  const triggerJump = () => {
    setJumping(true);
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = setTimeout(() => setJumping(false), JUMP_DURATION_MS);
  };

  return (
    <div
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      style={{
        width: '100%',
        height: '100%',
        background: 'transparent',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'flex-end',
        paddingBottom: 6,
        userSelect: 'none',
      }}
    >
      <div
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
        data-visual-key={visualKey}
        style={{
          position: 'relative',
          width: spriteSize,
          height: spriteSize,
          cursor: dragDir ? 'grabbing' : 'grab',
          display: 'grid',
          placeItems: 'center',
        }}
      >
        <img
          src={displayedSrc}
          alt={petState.activePetId}
          draggable={false}
          onError={() => setImageFailed(true)}
          onLoad={() => setImageFailed(false)}
          style={{
            width: spriteSize,
            height: spriteSize,
            objectFit: 'contain',
            pointerEvents: 'none',
          }}
        />
      </div>

      {/* Hover Pill Toolbar */}
      <div
        className="qv-pet-toolbar"
        data-testid="pet-toolbar"
        data-visible={hovered ? 'true' : 'false'}
      >
        <button
          type="button"
          className="qv-pet-btn"
          data-testid="pet-toggle-activity"
          data-phase={petState.phase}
          title={t('s24.pet.toggleActivity')}
          aria-label={t('s24.pet.toggleActivity')}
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
  );
};
