import { useCallback, useEffect, useRef, useState } from 'react';
import type { PublicLobbyEntry } from '@scommessata/engine';
import { fetchActiveLobbies } from '../online/lobbyApi';

export const DEFAULT_LOBBY_REFRESH_INTERVAL_MS = 14_000;
const VISIBILITY_RESUME_MIN_GAP_MS = 4_000;

export interface UseLobbyBrowserOptions {
  enabled: boolean;
  intervalMs?: number;
}

export interface UseLobbyBrowserResult {
  lobbies: PublicLobbyEntry[];
  isLoading: boolean;
  isRefreshing: boolean;
  hasLoadedOnce: boolean;
  error: string | null;
  refresh: () => void;
}

/**
 * Fetches active lobbies on demand and refreshes gently every ~14s ONLY while
 * the Join tab is active and the browser tab is visible.
 */
export function useLobbyBrowser({
  enabled,
  intervalMs = DEFAULT_LOBBY_REFRESH_INTERVAL_MS,
}: UseLobbyBrowserOptions): UseLobbyBrowserResult {
  const [lobbies, setLobbies] = useState<PublicLobbyEntry[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const lastFetchedAtRef = useRef(0);
  const hasLoadedOnceRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const loadLobbies = useCallback(async (mode: 'initial' | 'manual' | 'background') => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    if (!hasLoadedOnceRef.current && mode !== 'background') {
      setIsLoading(true);
    }
    if (mode === 'manual' || !hasLoadedOnceRef.current) {
      setIsRefreshing(true);
    }

    try {
      const response = await fetchActiveLobbies(controller.signal);
      if (!mountedRef.current || controller.signal.aborted) return;
      lastFetchedAtRef.current = Date.now();
      hasLoadedOnceRef.current = true;
      setLobbies(response.lobbies);
      setHasLoadedOnce(true);
      setError(null);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!mountedRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Impossibile aggiornare l’elenco delle lobby.',
      );
    } finally {
      if (mountedRef.current && abortRef.current === controller) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  }, []);

  const refresh = useCallback(() => {
    void loadLobbies('manual');
  }, [loadLobbies]);

  useEffect(() => {
    if (!enabled) {
      abortRef.current?.abort();
      setIsLoading(false);
      setIsRefreshing(false);
      return undefined;
    }

    if (typeof document === 'undefined' || document.visibilityState === 'visible') {
      void loadLobbies('initial');
    }

    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return;
      }
      void loadLobbies('background');
    }, intervalMs);

    const handleVisibilityChange = () => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastFetchedAtRef.current >= VISIBILITY_RESUME_MIN_GAP_MS) {
        void loadLobbies('background');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      abortRef.current?.abort();
    };
  }, [enabled, intervalMs, loadLobbies]);

  return {
    lobbies,
    isLoading,
    isRefreshing,
    hasLoadedOnce,
    error,
    refresh,
  };
}
