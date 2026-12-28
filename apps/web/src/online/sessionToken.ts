const LOCAL_SESSION_TOKEN_KEY = 'scommessata_session_token_v1';
const LOCAL_CLIENT_ID_KEY = 'scommessata_client_id_v1';
const TAB_SESSION_TOKEN_KEY = 'scommessata_tab_session_token_v1';
const ACTIVE_ONLINE_SESSION_KEY = 'scommessata_active_online_v1';
const SESSION_LOCK_PREFIX = 'scommessata_session_lock_';

let heldLockRelease: (() => void) | null = null;
let resolvedToken: string | null = null;
let resolvedClientId: string | null = null;

export interface ActiveOnlineSession {
  roomCode: string;
  nickname: string;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `tok_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function readOrCreateStorageToken(storage: Storage, key: string): string {
  try {
    const existing = storage.getItem(key);
    if (existing && existing.length >= 4) return existing;
    const created = generateUuid();
    storage.setItem(key, created);
    return created;
  } catch {
    return generateUuid();
  }
}

/**
 * Acquires a stable `sessionToken`:
 * - Single tab / reload / close-and-reopen always reuses the `localStorage` token.
 * - Multiple simultaneous tabs in the same browser detect the held Web Lock and use
 *   a per-tab `sessionStorage` token so each tab can join as its own player and still
 *   survive F5 reloads cleanly.
 */
export async function resolveSessionToken(): Promise<string> {
  if (resolvedToken) return resolvedToken;

  const baseToken = readOrCreateStorageToken(window.localStorage, LOCAL_SESSION_TOKEN_KEY);

  // If this tab already fell back to a dedicated tab token (e.g. after F5 reload in tab 2), keep it
  try {
    const existingTabToken = window.sessionStorage.getItem(TAB_SESSION_TOKEN_KEY);
    if (existingTabToken && existingTabToken.length >= 4) {
      resolvedToken = existingTabToken;
      return resolvedToken;
    }
  } catch {
    // Ignore sessionStorage errors
  }

  if (typeof navigator !== 'undefined' && navigator.locks?.request) {
    const acquiredPrimary = await new Promise<boolean>((resolve) => {
      navigator.locks
        .request(
          `${SESSION_LOCK_PREFIX}${baseToken}`,
          { ifAvailable: true },
          async (lock) => {
            if (!lock) {
              resolve(false);
              return;
            }
            resolve(true);
            // Hold lock for the lifetime of this tab
            await new Promise<void>((release) => {
              heldLockRelease = release;
            });
          },
        )
        .catch(() => {
          resolve(true);
        });
    });

    if (acquiredPrimary) {
      resolvedToken = baseToken;
      return resolvedToken;
    }

    // Another tab in the same browser is already using the primary localStorage token
    const tabToken = readOrCreateStorageToken(window.sessionStorage, TAB_SESSION_TOKEN_KEY);
    resolvedToken = tabToken;
    return resolvedToken;
  }

  resolvedToken = baseToken;
  return resolvedToken;
}

export function releaseSessionTokenLock(): void {
  if (heldLockRelease) {
    heldLockRelease();
    heldLockRelease = null;
  }
}

/**
 * Returns a stable per-browser `clientId` persisted in `localStorage`.
 * Unlike `sessionToken`, this stays identical across tabs in the same browser
 * so room-level anti-rejoin checks after a host kick remain effective.
 */
export function getClientId(): string {
  if (resolvedClientId) return resolvedClientId;
  resolvedClientId = readOrCreateStorageToken(window.localStorage, LOCAL_CLIENT_ID_KEY);
  return resolvedClientId;
}

export function saveActiveOnlineSession(session: ActiveOnlineSession): void {
  try {
    window.sessionStorage.setItem(ACTIVE_ONLINE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore sessionStorage errors
  }
}

export function loadActiveOnlineSession(): ActiveOnlineSession | null {
  try {
    const raw = window.sessionStorage.getItem(ACTIVE_ONLINE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveOnlineSession>;
    if (
      typeof parsed.roomCode === 'string' &&
      parsed.roomCode.trim().length > 0 &&
      typeof parsed.nickname === 'string'
    ) {
      return {
        roomCode: parsed.roomCode.trim().toUpperCase(),
        nickname: parsed.nickname.trim() || 'Ospite',
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function clearActiveOnlineSession(): void {
  try {
    window.sessionStorage.removeItem(ACTIVE_ONLINE_SESSION_KEY);
  } catch {
    // Ignore sessionStorage errors
  }
}

/**
 * Returns the backend PartyServer host (`VITE_SERVER_HOST` or `localhost:8787` in local dev),
 * stripping any accidental protocol prefix or trailing slash.
 */
export function getServerHost(): string {
  const configured = import.meta.env.VITE_SERVER_HOST?.trim();
  const raw = configured && configured.length > 0 ? configured : 'localhost:8787';
  return raw.replace(/^https?:\/\//i, '').replace(/^wss?:\/\//i, '').replace(/\/+$/, '');
}
