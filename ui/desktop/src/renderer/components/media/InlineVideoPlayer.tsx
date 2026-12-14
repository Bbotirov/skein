import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  AlertTriangle,
  Eye,
  Film,
  Loader2,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCw,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { clampMediaTime, formatMediaTime } from '../../../shared/videoPlayer';
import { fileSurfaceProps, usePreviewStore } from '../../store/previewStore';
import { useMediaGrantUrl } from './useMediaGrantUrl';

export interface InlineVideoPlayerProps {
  src?: string;
  path?: string;
  name: string;
  sessionId?: string;
  compact?: boolean;
  onOpenPreview?: () => void;
  onOpenLightbox?: () => void;
  testId?: string;
  className?: string;
}

export const InlineVideoPlayer: React.FC<InlineVideoPlayerProps> = ({
  src,
  path,
  name,
  sessionId,
  compact = false,
  onOpenPreview,
  onOpenLightbox,
  testId = 'inline-video-player',
  className,
}) => {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);

  const [retryNonce, setRetryNonce] = useState(0);
  const { url: resolvedUrl, loading: grantLoading, error: grantError } = useMediaGrantUrl(src, path, sessionId, retryNonce);

  const [mediaReady, setMediaReady] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);

  useEffect(() => {
    setMediaReady(false);
    setMediaError(null);
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [resolvedUrl, retryNonce]);

  useEffect(() => {
    const onFs = () => {
      setFullscreen(Boolean(containerRef.current && document.fullscreenElement === containerRef.current));
    };
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  const effectiveError = grantError || mediaError;
  const isLoading = !effectiveError && (grantLoading || (!mediaReady && Boolean(resolvedUrl)));

  const togglePlay = useCallback(() => {
    const el = videoRef.current;
    if (!el || effectiveError || !resolvedUrl) return;
    if (el.paused || el.ended) {
      void el.play().catch((err: unknown) => {
        setMediaError(err instanceof Error ? err.message : t('s21_2.video.loadError'));
      });
    } else {
      el.pause();
    }
  }, [effectiveError, resolvedUrl, t]);

  const seekTo = useCallback(
    (nextTime: number) => {
      const el = videoRef.current;
      if (!el) return;
      const clamped = clampMediaTime(nextTime, Number.isFinite(el.duration) ? el.duration : duration);
      el.currentTime = clamped;
      setCurrentTime(clamped);
    },
    [duration],
  );

  const toggleMute = useCallback(() => {
    const el = videoRef.current;
    if (!el) return;
    const nextMuted = !el.muted;
    el.muted = nextMuted;
    setMuted(nextMuted);
  }, []);

  const changeVolume = useCallback((next: number) => {
    const clamped = Math.max(0, Math.min(1, next));
    const el = videoRef.current;
    if (el) {
      el.volume = clamped;
      if (clamped > 0 && el.muted) {
        el.muted = false;
        setMuted(false);
      } else if (clamped === 0) {
        el.muted = true;
        setMuted(true);
      }
    }
    setVolume(clamped);
  }, []);

  const toggleFullscreen = useCallback(() => {
    const host = containerRef.current;
    if (!host) return;
    if (document.fullscreenElement === host) {
      void document.exitFullscreen().catch(() => undefined);
    } else if (typeof host.requestFullscreen === 'function') {
      void host.requestFullscreen().catch(() => undefined);
    }
  }, []);

  const handleOpenPreview = useCallback(() => {
    if (onOpenPreview) {
      onOpenPreview();
    } else if (path) {
      void usePreviewStore.getState().openPreview(path, sessionId);
    }
  }, [onOpenPreview, path, sessionId]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (target && /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName)) return;

    const key = e.key;
    if (key === ' ' && target?.tagName === 'BUTTON') return;

    let handled = true;
    if (key === ' ' || key === 'k' || key === 'K') {
      togglePlay();
    } else if (key === 'ArrowLeft') {
      seekTo(currentTime - 5);
    } else if (key === 'ArrowRight') {
      seekTo(currentTime + 5);
    } else if (key === 'ArrowUp') {
      changeVolume(volume + 0.1);
    } else if (key === 'ArrowDown') {
      changeVolume(volume - 0.1);
    } else if (key === 'm' || key === 'M') {
      toggleMute();
    } else if (key === 'f' || key === 'F') {
      toggleFullscreen();
    } else {
      handled = false;
    }

    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const stateAttr = effectiveError ? 'error' : isLoading ? 'loading' : 'ready';
  const surface = path ? fileSurfaceProps(path, name, sessionId, { clickToPreview: false }) : {};
  const seekMax = duration > 0 ? duration : 100;

  return (
    <div
      ref={containerRef}
      className={`ivp-card${compact ? ' ivp-card--compact' : ''}${fullscreen ? ' ivp-card--fullscreen' : ''}${className ? ` ${className}` : ''}`}
      data-testid={testId}
      data-state={stateAttr}
      data-playing={playing ? 'true' : 'false'}
      data-muted={muted ? 'true' : 'false'}
      data-video-name={name}
      role="region"
      aria-label={t('s21_2.video.playerLabel', { name })}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onContextMenu={surface.onContextMenu}
    >
      <div className="ivp-header">
        <span className="ivp-title-wrap">
          <Film size={13} className="ivp-title-icon" aria-hidden="true" />
          <span className="ivp-title" title={path ?? name} data-testid="inline-video-name">
            {name}
          </span>
        </span>
        <div className="ivp-header-actions">
          {onOpenLightbox && (
            <button
              type="button"
              className="ivp-icon-btn"
              data-testid="inline-video-lightbox"
              title={t('s21_2.video.expandLightbox')}
              aria-label={t('s21_2.video.expandLightbox')}
              onClick={onOpenLightbox}
            >
              <Maximize2 size={13} />
            </button>
          )}
          {(path || onOpenPreview) && (
            <button
              type="button"
              className="ivp-preview-btn"
              data-testid="inline-video-open-preview"
              title={t('s21_2.video.openInPreview')}
              aria-label={t('s21_2.video.openInPreview')}
              onClick={handleOpenPreview}
            >
              <Eye size={13} />
              <span>{t('s21_2.video.openInPreviewShort')}</span>
            </button>
          )}
        </div>
      </div>

      <div className="ivp-stage">
        {resolvedUrl && !effectiveError && (
          <video
            ref={videoRef}
            className="ivp-video"
            data-testid="inline-video-element"
            src={resolvedUrl}
            preload="metadata"
            playsInline
            muted={muted}
            onClick={togglePlay}
            onLoadedMetadata={(e) => {
              const el = e.currentTarget;
              setMediaReady(true);
              setDuration(Number.isFinite(el.duration) ? el.duration : 0);
            }}
            onCanPlay={() => setMediaReady(true)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onDurationChange={(e) => setDuration(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
            onVolumeChange={(e) => {
              setMuted(e.currentTarget.muted);
              setVolume(e.currentTarget.volume);
            }}
            onError={() => {
              setPlaying(false);
              setMediaError(t('s21_2.video.loadError'));
            }}
          />
        )}

        {isLoading && (
          <div className="ivp-overlay ivp-overlay--loading" data-testid="inline-video-loading" aria-busy="true">
            <Loader2 size={22} className="qv-spin" />
            <span>{t('s21_2.video.loading')}</span>
          </div>
        )}

        {!isLoading && !effectiveError && !playing && resolvedUrl && (
          <button
            type="button"
            className="ivp-play-overlay"
            data-testid="inline-video-center-play"
            aria-label={t('s21_2.video.play')}
            title={t('s21_2.video.play')}
            onClick={togglePlay}
          >
            <Play size={22} fill="currentColor" />
          </button>
        )}

        {effectiveError && (
          <div className="ivp-error" data-testid="inline-video-error" role="alert">
            <AlertTriangle size={20} className="ivp-error-icon" />
            <span className="ivp-error-title">{t('s21_2.video.errorTitle')}</span>
            <span className="ivp-error-msg">{effectiveError}</span>
            <div className="ivp-error-actions">
              <button
                type="button"
                className="qv-btn"
                data-testid="inline-video-retry"
                onClick={() => {
                  setMediaError(null);
                  setRetryNonce((n) => n + 1);
                }}
              >
                <RotateCw size={12} />
                <span>{t('s21_2.video.retry')}</span>
              </button>
              {(path || onOpenPreview) && (
                <button type="button" className="qv-btn" onClick={handleOpenPreview}>
                  <Eye size={12} />
                  <span>{t('s21_2.video.openInPreview')}</span>
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="ivp-controls">
        <button
          type="button"
          className="ivp-ctrl-btn"
          data-testid="inline-video-play"
          disabled={Boolean(effectiveError) || !resolvedUrl}
          aria-pressed={playing}
          aria-label={playing ? t('s21_2.video.pause') : t('s21_2.video.play')}
          title={`${playing ? t('s21_2.video.pause') : t('s21_2.video.play')} (Space)`}
          onClick={togglePlay}
        >
          {playing ? <Pause size={14} /> : <Play size={14} />}
        </button>

        <input
          type="range"
          className="ivp-seek"
          data-testid="inline-video-seek"
          aria-label={t('s21_2.video.seek')}
          min={0}
          max={seekMax}
          step={0.05}
          value={duration > 0 ? Math.min(currentTime, duration) : 0}
          disabled={Boolean(effectiveError) || !resolvedUrl || duration <= 0}
          onChange={(e) => seekTo(Number(e.target.value))}
        />

        <span className="ivp-time" data-testid="inline-video-time">
          {formatMediaTime(currentTime)} / {formatMediaTime(duration)}
        </span>

        <button
          type="button"
          className="ivp-ctrl-btn"
          data-testid="inline-video-mute"
          disabled={Boolean(effectiveError) || !resolvedUrl}
          aria-pressed={muted}
          aria-label={muted ? t('s21_2.video.unmute') : t('s21_2.video.mute')}
          title={`${muted ? t('s21_2.video.unmute') : t('s21_2.video.mute')} (M)`}
          onClick={toggleMute}
        >
          {muted || volume === 0 ? <VolumeX size={14} /> : <Volume2 size={14} />}
        </button>

        {!compact && (
          <input
            type="range"
            className="ivp-volume"
            data-testid="inline-video-volume"
            aria-label={t('s21_2.video.volume')}
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            disabled={Boolean(effectiveError) || !resolvedUrl}
            onChange={(e) => changeVolume(Number(e.target.value))}
          />
        )}

        <button
          type="button"
          className="ivp-ctrl-btn"
          data-testid="inline-video-fullscreen"
          disabled={Boolean(effectiveError) || !resolvedUrl}
          aria-pressed={fullscreen}
          aria-label={fullscreen ? t('s21_2.video.exitFullscreen') : t('s21_2.video.fullscreen')}
          title={`${fullscreen ? t('s21_2.video.exitFullscreen') : t('s21_2.video.fullscreen')} (F)`}
          onClick={toggleFullscreen}
        >
          {fullscreen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
        </button>
      </div>
    </div>
  );
};
