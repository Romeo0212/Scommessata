import type {
  LobbiesListResponse,
  RoomErrorCode,
  VerifyLobbyCodeResponse,
} from '@scommessata/engine';
import { getServerHost } from './sessionToken';

function isLocalHost(host: string): boolean {
  const lower = host.toLowerCase();
  return (
    lower === 'localhost' ||
    lower.startsWith('localhost:') ||
    lower === '127.0.0.1' ||
    lower.startsWith('127.0.0.1:') ||
    lower.startsWith('192.168.') ||
    lower.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(lower) ||
    lower.startsWith('[::1]') ||
    lower.startsWith('[::ffff:7f00:1]')
  );
}

/**
 * Resolves the HTTP(S) base URL matching the configured PartyServer host.
 */
export function getServerHttpBaseUrl(): string {
  const host = getServerHost();
  const protocol = isLocalHost(host) ? 'http' : 'https';
  return `${protocol}://${host}`;
}

export async function fetchActiveLobbies(signal?: AbortSignal): Promise<LobbiesListResponse> {
  const url = `${getServerHttpBaseUrl()}/api/lobbies`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new Error(
      `Impossibile raggiungere il server (${getServerHost()}). Verifica la connessione.`,
    );
  }

  if (!res.ok) {
    throw new Error('Impossibile caricare le lobby attive al momento.');
  }

  const data = (await res.json()) as Partial<LobbiesListResponse>;
  return {
    lobbies: Array.isArray(data.lobbies) ? data.lobbies : [],
    serverNowMs: typeof data.serverNowMs === 'number' ? data.serverNowMs : Date.now(),
  };
}

export async function verifyPrivateLobbyCode(
  lobbyId: string,
  roomCode: string,
  signal?: AbortSignal,
): Promise<VerifyLobbyCodeResponse> {
  const url = `${getServerHttpBaseUrl()}/api/lobbies/verify-code`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
      },
      body: JSON.stringify({ lobbyId, roomCode }),
      cache: 'no-store',
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    return {
      ok: false,
      code: 'INVALID_STATE',
      message: `Impossibile verificare il codice sul server (${getServerHost()}).`,
    };
  }

  try {
    const data = (await res.json()) as Partial<VerifyLobbyCodeResponse>;
    if (data.ok === true && typeof data.roomCode === 'string') {
      return { ok: true, roomCode: data.roomCode };
    }
    if (data.ok === false && typeof data.message === 'string') {
      return {
        ok: false,
        code: (data.code as RoomErrorCode) ?? 'WRONG_ROOM_CODE',
        message: data.message,
      };
    }
  } catch {
    // Non-JSON error response
  }

  return {
    ok: false,
    code: 'WRONG_ROOM_CODE',
    message: 'Codice stanza non valido o lobby non disponibile.',
  };
}
