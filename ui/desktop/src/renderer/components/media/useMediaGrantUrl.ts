import { useEffect, useState } from 'react';
import { useSessionStore } from '../../store/sessionStore';

const COMPOSER_SCOPE = '__composer__';

function cleanError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
}

export interface MediaGrantState {
  url: string | null;
  loading: boolean;
  error: string | null;
}

/**
 * Resolves a safe media URL for local preview/playback: returns `directUrl` immediately when present,
 * otherwise acquires a `skein-preview://` grant from main and revokes it on cleanup.
 */
export function useMediaGrantUrl(
  directUrl: string | undefined,
  filePath: string | undefined,
  sessionId?: string,
  retryNonce = 0,
): MediaGrantState {
  const [state, setState] = useState<MediaGrantState>(() =>
    directUrl
      ? { url: directUrl, loading: false, error: null }
      : filePath
        ? { url: null, loading: true, error: null }
        : { url: null, loading: false, error: null },
  );

  useEffect(() => {
    if (directUrl) {
      setState({ url: directUrl, loading: false, error: null });
      return undefined;
    }
    if (!filePath) {
      setState({ url: null, loading: false, error: null });
      return undefined;
    }
    if (typeof window === 'undefined' || !window.qoder?.preview?.grant) {
      setState({ url: null, loading: false, error: 'Preview bridge unavailable' });
      return undefined;
    }

    let alive = true;
    let grantedId: string | null = null;
    setState({ url: null, loading: true, error: null });

    const sid = sessionId || useSessionStore.getState().activeTaskId || COMPOSER_SCOPE;
    void window.qoder.preview
      .grant(sid, filePath)
      .then((grant) => {
        if (!alive) {
          void window.qoder.preview.revoke(grant.grantId).catch(() => undefined);
          return;
        }
        grantedId = grant.grantId;
        setState({ url: grant.url, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setState({ url: null, loading: false, error: cleanError(err) });
      });

    return () => {
      alive = false;
      if (grantedId && window.qoder?.preview?.revoke) {
        void window.qoder.preview.revoke(grantedId).catch(() => undefined);
      }
    };
  }, [directUrl, filePath, sessionId, retryNonce]);

  return state;
}
