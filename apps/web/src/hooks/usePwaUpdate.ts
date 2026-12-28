import { useCallback, useEffect, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const UPDATE_CHECK_THROTTLE_MS = 60_000;

export interface UsePwaUpdateResult {
  /** True when a new Service Worker is waiting to activate. */
  needRefresh: boolean;
  /** True when the user dismissed the update banner for the current session. */
  dismissed: boolean;
  /** True while the Service Worker update and page reload are in progress. */
  isUpdating: boolean;
  /** Activates the waiting Service Worker and reloads the app. */
  applyUpdate: () => Promise<void>;
  /** Hides the update banner for the current session. */
  dismissUpdate: () => void;
}

export function usePwaUpdate(): UsePwaUpdateResult {
  const [dismissed, setDismissed] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | null>(null);
  const lastCheckAtRef = useRef<number>(0);

  const checkForUpdate = useCallback(() => {
    const registration = registrationRef.current;
    if (!registration) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    if (registration.installing) return;

    const now = Date.now();
    if (now - lastCheckAtRef.current < UPDATE_CHECK_THROTTLE_MS) return;
    lastCheckAtRef.current = now;

    void registration.update().catch(() => {
      // Ignore transient network errors while checking for SW updates
    });
  }, []);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swScriptUrl, registration) {
      if (!registration) return;
      registrationRef.current = registration;
      lastCheckAtRef.current = Date.now();
    },
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return undefined;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        checkForUpdate();
      }
    };

    const handleOnline = () => {
      checkForUpdate();
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
    };
  }, [checkForUpdate]);

  const applyUpdate = useCallback(async () => {
    if (isUpdating) return;
    setIsUpdating(true);
    try {
      await updateServiceWorker(true);
    } catch {
      setIsUpdating(false);
    }
  }, [isUpdating, updateServiceWorker]);

  const dismissUpdate = useCallback(() => {
    if (isUpdating) return;
    setDismissed(true);
  }, [isUpdating]);

  return {
    needRefresh,
    dismissed,
    isUpdating,
    applyUpdate,
    dismissUpdate,
  };
}
