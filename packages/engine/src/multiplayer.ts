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
  | 'CHAT_RATE_LIMITED';

export interface RoomSnapshot {
  roomCode: string;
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
  | { type: 'join'; sessionToken: string; nickname: string; intent?: 'create' | 'join' }
  | { type: 'update_settings'; settings: Partial<LobbySettings> }
  | { type: 'add_bot' }
  | { type: 'remove_bot'; botId: string }
  | { type: 'set_bot_difficulty'; botId: string; difficulty: BotDifficulty }
  | { type: 'remove_disconnected'; playerId: string }
  | { type: 'start_game' }
  | { type: 'submit_bid'; bid: number }
  | { type: 'play_card'; cardId: CardId; aceChoice?: AceChoice }
  | { type: 'choose_blind_ace'; aceChoice: AceChoice }
  | { type: 'advance_after_trick' }
  | { type: 'ready_next_round' }
  | { type: 'replace_disconnected_with_bot'; playerId: string }
  | { type: 'return_to_lobby' }
  | { type: 'leave_room' }
  | { type: 'chat_send'; text: string };

export type ServerMessage =
  | { type: 'room_state'; snapshot: RoomSnapshot }
  | { type: 'notice'; notice: RoomNotice }
  | { type: 'chat_message'; message: ChatMessage }
  | { type: 'error'; code: RoomErrorCode; message: string };
