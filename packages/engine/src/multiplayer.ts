import type {
  AceChoice,
  BotDifficulty,
  CardId,
  EndConditionMode,
  PlayerView,
  RngFn,
} from './types.js';

/** Unambiguous uppercase alphanumeric alphabet (excludes 0, 1, I, O). */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export const ROOM_CODE_LENGTH = 5;

const ROOM_CODE_CHAR_SET = new Set(ROOM_CODE_ALPHABET.split(''));

/**
 * Generates a readable 5-character uppercase room code without ambiguous chars (O/0, I/1).
 */
export function generateRoomCode(rng: RngFn = Math.random): string {
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const idx = Math.floor(rng() * ROOM_CODE_ALPHABET.length);
    code += ROOM_CODE_ALPHABET[Math.max(0, Math.min(ROOM_CODE_ALPHABET.length - 1, idx))];
  }
  return code;
}

/**
 * Normalizes user-entered room codes (trims, removes spaces/hyphens, uppercases).
 */
export function normalizeRoomCode(raw: string): string {
  return raw.trim().replace(/[\s-]+/g, '').toUpperCase();
}

/**
 * Validates that a room code is normalized, has length 5, and uses only allowed characters.
 */
export function isValidRoomCode(code: string): boolean {
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (let i = 0; i < code.length; i += 1) {
    if (!ROOM_CODE_CHAR_SET.has(code[i])) return false;
  }
  return true;
}

export type TurnTimerSeconds = null | 20 | 30 | 45;

export type TrickPauseMode = '3s' | '5s' | 'host';

export type LobbyVisibility = 'public' | 'private';

export type JoinMode = 'public_list' | 'code';

export type PublicLobbyStatus = 'waiting' | 'in_game';

/**
 * Resolves whether a lobby should appear in the `Unisciti` lobby directory.
 * Public lobbies are always listed; private lobbies default to `true` unless hidden (`false`).
 */
export function resolveLobbyListed(visibility: LobbyVisibility, listed?: boolean): boolean {
  if (visibility === 'public') return true;
  return listed ?? true;
}

export const LOBBY_NAME_MIN_LENGTH = 2;

export const LOBBY_NAME_MAX_LENGTH = 32;

/**
 * Normalizes a lobby display name: converts line breaks/tabs to spaces, trims ends,
 * and collapses consecutive whitespace into single spaces while preserving casing.
 */
export function normalizeLobbyName(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').trim().replace(/\s+/g, ' ');
}

/**
 * Case-insensitive normalized key used to enforce unique active lobby names.
 */
export function normalizeLobbyNameKey(raw: string): string {
  return normalizeLobbyName(raw).toLowerCase();
}

export type LobbyNameValidationResult =
  | { ok: true; name: string; key: string }
  | { ok: false; code: 'INVALID_LOBBY_NAME'; message: string };

/**
 * Validates a user-provided lobby name (trimmed, collapsed spaces, length 2-32 chars).
 */
export function validateLobbyName(raw: string): LobbyNameValidationResult {
  const name = normalizeLobbyName(raw);
  if (name.length < LOBBY_NAME_MIN_LENGTH) {
    return {
      ok: false,
      code: 'INVALID_LOBBY_NAME',
      message: `Il nome della lobby deve avere almeno ${LOBBY_NAME_MIN_LENGTH} caratteri.`,
    };
  }
  if (name.length > LOBBY_NAME_MAX_LENGTH) {
    return {
      ok: false,
      code: 'INVALID_LOBBY_NAME',
      message: `Il nome della lobby può avere al massimo ${LOBBY_NAME_MAX_LENGTH} caratteri.`,
    };
  }
  return {
    ok: true,
    name,
    key: name.toLowerCase(),
  };
}

/**
 * Generates a sensible default lobby name derived from the host's nickname.
 */
export function buildDefaultLobbyName(nickname: string): string {
  const cleanNick = normalizeLobbyName(nickname);
  const candidate = cleanNick.length > 0 ? `Tavolo di ${cleanNick}` : 'Tavolo Scommessata';
  if (candidate.length <= LOBBY_NAME_MAX_LENGTH) return candidate;
  let end = LOBBY_NAME_MAX_LENGTH;
  const lastCode = candidate.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return candidate.slice(0, end).trimEnd();
}

export interface LobbySettings {
  initialLives: number;
  endMode: EndConditionMode;
  fixedCyclesCount: number;
  botDifficulty: BotDifficulty;
  turnTimerSeconds: TurnTimerSeconds;
  trickPauseMode: TrickPauseMode;
}

export const DEFAULT_LOBBY_SETTINGS: LobbySettings = {
  initialLives: 5,
  endMode: 'first_out',
  fixedCyclesCount: 2,
  botDifficulty: 'medium',
  turnTimerSeconds: null,
  trickPauseMode: '3s',
};

export interface RoomMember {
  id: string;
  name: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  connected: boolean;
  isHost: boolean;
  isSpectator?: boolean;
  replacedByBot?: boolean;
  readyForNextRound: boolean;
}

export interface RoomNotice {
  id: string;
  message: string;
  kind: 'info' | 'warning' | 'timeout' | 'dealer_skip';
  createdAt: number;
}

export const CHAT_MAX_LENGTH = 160;

export const CHAT_HISTORY_LIMIT = 50;

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  timestamp: number;
  isSpectator: boolean;
}

export type RoomErrorCode =
  | 'ROOM_NOT_FOUND'
  | 'ROOM_FULL'
  | 'GAME_ALREADY_STARTED'
  | 'NOT_HOST'
  | 'INVALID_STATE'
  | 'INVALID_ACTION'
  | 'INVALID_MESSAGE'
  | 'CHAT_RATE_LIMITED'
  | 'LOBBY_NAME_TAKEN'
  | 'INVALID_LOBBY_NAME'
  | 'WRONG_ROOM_CODE'
  | 'NICKNAME_TAKEN'
  | 'LOBBY_NOW_PRIVATE'
  | 'PLAYER_KICKED';

export type NextHostChoice = string | 'random';

export interface PublicLobbyEntry {
  /** Opaque stable ID for this lobby record (never equals or leaks private room codes). */
  id: string;
  name: string;
  visibility: LobbyVisibility;
  /** Whether this lobby is visible in the `Unisciti` directory (always `true` for public lobbies). */
  listed: boolean;
  status: PublicLobbyStatus;
  humanCount: number;
  botCount: number;
  maxPlayers: number;
  hostName: string;
  createdAt: number;
  updatedAt: number;
  /** Present ONLY when `visibility === 'public'`. Never exposed for private lobbies. */
  roomCode?: string;
}

export interface LobbiesListResponse {
  lobbies: PublicLobbyEntry[];
  serverNowMs: number;
}

export type VerifyLobbyCodeResponse =
  | { ok: true; roomCode: string }
  | { ok: false; code: RoomErrorCode; message: string };

export interface RoomSnapshot {
  roomCode: string;
  lobbyName: string;
  visibility: LobbyVisibility;
  listed: boolean;
  status: 'LOBBY' | 'PLAYING';
  hostId: string | null;
  yourPlayerId: string;
  settings: LobbySettings;
  members: RoomMember[];
  gameView: PlayerView | null;
  chatHistory: ChatMessage[];
  serverNowMs: number;
  turnDeadlineMs: number | null;
  turnTotalMs: number | null;
  trickAdvanceDeadlineMs: number | null;
  trickAdvanceTotalMs: number | null;
  roundSummaryDeadlineMs: number | null;
  roundSummaryTotalMs: number | null;
  readyHumanIds: string[];
  requiredReadyHumanIds: string[];
}

export type ClientMessage =
  | {
      type: 'join';
      sessionToken: string;
      nickname: string;
      clientId?: string;
      joinMode?: JoinMode;
      intent?: 'create' | 'join';
      lobbyName?: string;
      visibility?: LobbyVisibility;
      listed?: boolean;
    }
  | { type: 'update_settings'; settings: Partial<LobbySettings> }
  | { type: 'update_lobby_visibility'; visibility: LobbyVisibility; listed?: boolean }
  | { type: 'add_bot' }
  | { type: 'remove_bot'; botId: string }
  | { type: 'set_bot_difficulty'; botId: string; difficulty: BotDifficulty }
  | { type: 'remove_disconnected'; playerId: string }
  | { type: 'kick_player'; targetPlayerId: string }
  | { type: 'start_game' }
  | { type: 'submit_bid'; bid: number }
  | { type: 'play_card'; cardId: CardId; aceChoice?: AceChoice }
  | { type: 'choose_blind_ace'; aceChoice: AceChoice }
  | { type: 'advance_after_trick' }
  | { type: 'ready_next_round' }
  | { type: 'replace_disconnected_with_bot'; playerId: string }
  | { type: 'return_to_lobby' }
  | { type: 'leave_room'; nextHostId?: NextHostChoice }
  | { type: 'chat_send'; text: string };

export type ServerMessage =
  | { type: 'room_state'; snapshot: RoomSnapshot }
  | { type: 'notice'; notice: RoomNotice }
  | { type: 'chat_message'; message: ChatMessage }
  | { type: 'kicked'; reason: string }
  | { type: 'error'; code: RoomErrorCode; message: string };
