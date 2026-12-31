import {
  applyAction,
  buildDefaultLobbyName,
  CHAT_HISTORY_LIMIT,
  CHAT_MAX_LENGTH,
  createInitialState,
  DEFAULT_LOBBY_SETTINGS,
  getBotAction,
  getForbiddenBid,
  getPlayerView,
  getSuggestedAction,
  isAceOfDenari,
  normalizeRoomCode,
  replacePlayerWithBot,
  resolveLobbyListed,
  restoreBotToHuman,
  validateLobbyName,
  type AceChoice,
  type BotDifficulty,
  type CardId,
  type ChatMessage,
  type EndConditionMode,
  type GameState,
  type JoinMode,
  type LobbySettings,
  type LobbyVisibility,
  type NextHostChoice,
  type PlayerSetup,
  type PublicLobbyStatus,
  type RngFn,
  type RoomErrorCode,
  type RoomMember,
  type RoomNotice,
  type RoomSnapshot,
  type TrickPauseMode,
  type TurnTimerSeconds,
} from '@scommessata/engine';

export const MAX_PLAYERS = 8;
export const MIN_PLAYERS = 2;
export const ROUND_SUMMARY_TIMEOUT_MS = 15_000;
export const BLIND_REVEAL_DELAY_MS = 1_450;
export const DEALING_DELAY_NORMAL_MS = 650;
export const DEALING_DELAY_BLIND_MS = 750;
export const BOT_TURN_MIN_MS = 700;
export const BOT_TURN_MAX_MS = 1_000;
export const DISCONNECTED_GRACE_MS = 5_000;
export const DISCONNECTED_FIRST_TURN_FALLBACK_MS = 30_000;
export const DISCONNECTED_AUTO_BOT_THRESHOLD = 2;
export const ABANDONED_ROOM_TIMEOUT_MS = 2 * 60 * 1_000;
export const CHAT_RATE_LIMIT_MAX_MESSAGES = 4;
export const CHAT_RATE_LIMIT_WINDOW_MS = 4_000;
export const NICKNAME_TAKEN_MESSAGE =
  'Questo nickname è già in uso in questa lobby, scegline un altro.';
export const LOBBY_NOW_PRIVATE_MESSAGE =
  'Questa lobby è diventata privata: inserisci il codice per entrare.';
export const PLAYER_KICKED_REASON = "Sei stato rimosso dalla lobby dall'host.";
export const PLAYER_KICKED_REJOIN_MESSAGE =
  "Sei stato rimosso da questa lobby dall'host e non puoi rientrare.";

const BOT_NAMES = [
  'Marco',
  'Giulia',
  'Lorenzo',
  'Chiara',
  'Matteo',
  'Sofia',
  'Davide',
  'Elena',
];

export type ScheduledTaskKind =
  | 'dealing'
  | 'bot_turn'
  | 'turn_timeout'
  | 'blind_reveal'
  | 'trick_advance'
  | 'round_summary_timeout'
  | 'spectator_disconnect_cleanup'
  | 'abandoned_cleanup';

export interface ScheduledTask {
  kind: ScheduledTaskKind;
  dueAtMs: number;
  durationMs: number;
  actingPlayerId?: string;
}

export interface ActiveHumanTurn {
  turnKey: string;
  baseTurnDeadlineAt: number | null;
  baseTurnTotalMs: number | null;
}

export interface InternalMember {
  id: string;
  name: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  connected: boolean;
  isSpectator?: boolean;
  disconnectedAtMs?: number;
  replacedByBot?: boolean;
  sessionToken?: string;
  clientId?: string;
  consecutiveDisconnectedTimeouts?: number;
}

export interface RoomInternalState {
  roomCode: string;
  lobbyName: string;
  visibility: LobbyVisibility;
  listed: boolean;
  createdAt: number;
  initialized: boolean;
  status: 'LOBBY' | 'PLAYING';
  hostId: string | null;
  settings: LobbySettings;
  members: InternalMember[];
  kickedClientIds?: string[];
  gameState: GameState | null;
  readyHumanIds: string[];
  nextMemberSeq: number;
  nextBotSeq: number;
  nextNoticeSeq: number;
  scheduledTask: ScheduledTask | null;
  activeHumanTurn?: ActiveHumanTurn | null;
  chatHistory?: ChatMessage[];
  nextChatSeq?: number;
  chatRateLimitByPlayer?: Record<string, number[]>;
}

export interface RoomDirectoryMetadata {
  roomCode: string;
  name: string;
  visibility: LobbyVisibility;
  listed: boolean;
  status: PublicLobbyStatus;
  humanCount: number;
  botCount: number;
  maxPlayers: number;
  hostName: string;
  createdAt: number;
}

export type PreparedCreateMetadataResult =
  | {
      ok: true;
      roomCode: string;
      name: string;
      visibility: LobbyVisibility;
      listed: boolean;
      hostName: string;
      createdAt: number;
    }
  | {
      ok: false;
      code: RoomErrorCode;
      message: string;
    };

export interface ControllerResult {
  broadcast: boolean;
  notices: RoomNotice[];
  chatMessage?: ChatMessage;
  error?: { code: RoomErrorCode; message: string };
  joinedPlayerId?: string;
  supersededPlayerId?: string;
  kickedPlayer?: { playerId: string; reason: string };
  shouldClearStorage?: boolean;
}

export interface RoomControllerOptions {
  now?: () => number;
  rng?: RngFn;
}

function sanitizeNickname(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 20);
  return cleaned.length > 0 ? cleaned : 'Ospite';
}

function normalizeNicknameKey(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').toLowerCase();
}

function sanitizeClientId(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.length < 4 || trimmed.length > 128) return undefined;
  return trimmed;
}

function sanitizeChatText(raw: string): string {
  const normalized = raw.replace(/[\r\n\t]+/g, ' ').trim();
  if (normalized.length <= CHAT_MAX_LENGTH) return normalized;
  let end = CHAT_MAX_LENGTH;
  const lastCode = normalized.charCodeAt(end - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    end -= 1;
  }
  return normalized.slice(0, end).trimEnd();
}

function isValidDifficulty(val: unknown): val is BotDifficulty {
  return val === 'easy' || val === 'medium' || val === 'hard';
}

function isValidEndMode(val: unknown): val is EndConditionMode {
  return val === 'first_out' || val === 'fixed_cycles' || val === 'last_standing';
}

function isValidTurnTimer(val: unknown): val is TurnTimerSeconds {
  return val === null || val === 20 || val === 30 || val === 45;
}

function isValidTrickPauseMode(val: unknown): val is TrickPauseMode {
  return val === '3s' || val === '5s' || val === 'host';
}

function isValidLobbyVisibility(val: unknown): val is LobbyVisibility {
  return val === 'public' || val === 'private';
}

function cloneSettings(s: LobbySettings): LobbySettings {
  return { ...s };
}

function createEmptyRoomState(roomCode: string): RoomInternalState {
  return {
    roomCode: normalizeRoomCode(roomCode),
    lobbyName: '',
    visibility: 'private',
    listed: true,
    createdAt: 0,
    initialized: false,
    status: 'LOBBY',
    hostId: null,
    settings: cloneSettings(DEFAULT_LOBBY_SETTINGS),
    members: [],
    kickedClientIds: [],
    gameState: null,
    readyHumanIds: [],
    nextMemberSeq: 1,
    nextBotSeq: 1,
    nextNoticeSeq: 1,
    scheduledTask: null,
    activeHumanTurn: null,
    chatHistory: [],
    nextChatSeq: 1,
    chatRateLimitByPlayer: {},
  };
}

function emptyResult(): ControllerResult {
  return { broadcast: false, notices: [] };
}

function errorResult(code: RoomErrorCode, message: string): ControllerResult {
  return { broadcast: false, notices: [], error: { code, message } };
}

/**
 * Framework-agnostic authoritative multiplayer room controller.
 * Keeps `GameState` and `sessionToken`s private on the server and projects
 * per-player snapshots via `getPlayerView`.
 */
export class RoomController {
  private state: RoomInternalState;
  private readonly now: () => number;
  private readonly rng: RngFn;

  constructor(
    roomCode: string,
    savedState?: RoomInternalState | null,
    options: RoomControllerOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.rng = options.rng ?? Math.random;
    this.state = savedState
      ? {
          ...savedState,
          roomCode: normalizeRoomCode(savedState.roomCode || roomCode),
          lobbyName:
            typeof savedState.lobbyName === 'string' && savedState.lobbyName.trim().length > 0
              ? savedState.lobbyName
              : buildDefaultLobbyName(
                  savedState.members.find((m) => m.id === savedState.hostId)?.name ??
                    savedState.members.find((m) => !m.isBot)?.name ??
                    '',
                ),
          visibility: isValidLobbyVisibility(savedState.visibility)
            ? savedState.visibility
            : 'private',
          listed: resolveLobbyListed(
            isValidLobbyVisibility(savedState.visibility) ? savedState.visibility : 'private',
            typeof savedState.listed === 'boolean' ? savedState.listed : true,
          ),
          createdAt: typeof savedState.createdAt === 'number' ? savedState.createdAt : this.now(),
          settings: { ...DEFAULT_LOBBY_SETTINGS, ...savedState.settings },
          members: savedState.members.map((m) => ({ ...m })),
          kickedClientIds: Array.isArray(savedState.kickedClientIds)
            ? savedState.kickedClientIds.filter(
                (id): id is string => typeof id === 'string' && id.length > 0,
              )
            : [],
          readyHumanIds: [...(savedState.readyHumanIds ?? [])],
          scheduledTask: savedState.scheduledTask
            ? {
                ...savedState.scheduledTask,
                durationMs: savedState.scheduledTask.durationMs ?? 0,
              }
            : null,
          activeHumanTurn: savedState.activeHumanTurn
            ? { ...savedState.activeHumanTurn }
            : null,
          chatHistory: Array.isArray(savedState.chatHistory)
            ? savedState.chatHistory.slice(-CHAT_HISTORY_LIMIT).map((m) => ({ ...m }))
            : [],
          nextChatSeq: typeof savedState.nextChatSeq === 'number' ? savedState.nextChatSeq : 1,
          chatRateLimitByPlayer: savedState.chatRateLimitByPlayer
            ? Object.fromEntries(
                Object.entries(savedState.chatRateLimitByPlayer).map(([k, arr]) => [
                  k,
                  Array.isArray(arr) ? [...arr] : [],
                ]),
              )
            : {},
        }
      : createEmptyRoomState(roomCode);
  }

  public getState(): RoomInternalState {
    return this.state;
  }

  public ensureRoomCode(roomCode: string): void {
    const normalized = normalizeRoomCode(roomCode);
    if (!this.state.roomCode && normalized) {
      this.state.roomCode = normalized;
    }
  }

  public isInitialized(): boolean {
    return this.state.initialized;
  }

  public getNextAlarmMs(): number | null {
    return this.state.scheduledTask?.dueAtMs ?? null;
  }

  public getHostId(): string | null {
    return this.state.hostId;
  }

  public hasSessionToken(rawToken: string): boolean {
    const token = rawToken.trim();
    if (token.length < 4 || token.length > 128) return false;
    return this.state.members.some((m) => m.sessionToken === token);
  }

  /**
   * Validates lobby creation fields before reserving the name in `LobbyDirectory`.
   */
  public prepareCreateMetadata(params: {
    sessionToken: string;
    nickname: string;
    lobbyName?: string;
    visibility?: LobbyVisibility;
    listed?: boolean;
  }): PreparedCreateMetadataResult {
    const token = params.sessionToken.trim();
    if (token.length < 4 || token.length > 128) {
      return { ok: false, code: 'INVALID_MESSAGE', message: 'Token di sessione non valido.' };
    }

    if (params.visibility !== undefined && !isValidLobbyVisibility(params.visibility)) {
      return { ok: false, code: 'INVALID_MESSAGE', message: 'Visibilità lobby non valida.' };
    }

    if (params.listed !== undefined && typeof params.listed !== 'boolean') {
      return { ok: false, code: 'INVALID_MESSAGE', message: 'Opzione di elenco lobby non valida.' };
    }

    const hostName = sanitizeNickname(params.nickname);
    let resolvedName: string;
    if (params.lobbyName !== undefined) {
      const check = validateLobbyName(params.lobbyName);
      if (!check.ok) {
        return { ok: false, code: check.code, message: check.message };
      }
      resolvedName = check.name;
    } else {
      resolvedName = buildDefaultLobbyName(hostName);
    }

    const visibility = params.visibility ?? 'private';
    return {
      ok: true,
      roomCode: this.state.roomCode,
      name: resolvedName,
      visibility,
      listed: resolveLobbyListed(visibility, params.listed),
      hostName,
      createdAt: this.now(),
    };
  }

  /**
   * Returns current room metadata for synchronization with `LobbyDirectory`.
   */
  public getDirectoryMetadata(): RoomDirectoryMetadata | null {
    if (!this.state.initialized || !this.state.roomCode) return null;
    const nowMs = this.now();
    const activeMembers = this.state.members.filter(
      (m) => !this.isExpiredDisconnectedSpectator(m, nowMs),
    );
    const humanCount = activeMembers.filter((m) => !m.isBot).length;
    const botCount = activeMembers.filter((m) => m.isBot).length;
    const host = this.state.hostId ? this.findMember(this.state.hostId) : undefined;
    const firstHuman = activeMembers.find((m) => !m.isBot);
    const hostName = host?.name ?? firstHuman?.name ?? activeMembers[0]?.name ?? 'Host';

    return {
      roomCode: this.state.roomCode,
      name: this.state.lobbyName || buildDefaultLobbyName(hostName),
      visibility: this.state.visibility,
      listed: resolveLobbyListed(this.state.visibility, this.state.listed),
      status: this.state.status === 'PLAYING' ? 'in_game' : 'waiting',
      humanCount,
      botCount,
      maxPlayers: MAX_PLAYERS,
      hostName,
      createdAt: this.state.createdAt || nowMs,
    };
  }

  private getDisconnectedSpectatorTimeoutMs(): number {
    const firstTurnMs =
      this.state.settings.turnTimerSeconds !== null
        ? this.state.settings.turnTimerSeconds * 1_000
        : DISCONNECTED_FIRST_TURN_FALLBACK_MS;
    return firstTurnMs + DISCONNECTED_GRACE_MS;
  }

  private isExpiredDisconnectedSpectator(member: InternalMember, nowMs: number): boolean {
    if (!member.isSpectator || member.connected) return false;
    if (typeof member.disconnectedAtMs !== 'number') return false;
    return nowMs >= member.disconnectedAtMs + this.getDisconnectedSpectatorTimeoutMs();
  }

  private pruneExpiredDisconnectedSpectators(nowMs: number): boolean {
    let removed = false;
    const kept: InternalMember[] = [];
    for (const member of this.state.members) {
      if (this.isExpiredDisconnectedSpectator(member, nowMs)) {
        removed = true;
        if (this.state.chatRateLimitByPlayer) {
          delete this.state.chatRateLimitByPlayer[member.id];
        }
      } else {
        kept.push(member);
      }
    }
    if (removed) {
      this.state.members = kept;
    }
    return removed;
  }

  private getNextDisconnectedSpectatorCleanupTask(): ScheduledTask | null {
    const timeoutMs = this.getDisconnectedSpectatorTimeoutMs();
    let earliest: { id: string; dueAtMs: number } | null = null;
    for (const member of this.state.members) {
      if (!member.isSpectator || member.connected || typeof member.disconnectedAtMs !== 'number') {
        continue;
      }
      const dueAtMs = member.disconnectedAtMs + timeoutMs;
      if (!earliest || dueAtMs < earliest.dueAtMs) {
        earliest = { id: member.id, dueAtMs };
      }
    }
    if (!earliest) return null;
    return {
      kind: 'spectator_disconnect_cleanup',
      dueAtMs: earliest.dueAtMs,
      durationMs: timeoutMs,
      actingPlayerId: earliest.id,
    };
  }

  private getHumanCount(): number {
    return this.state.members.filter((m) => !m.isBot).length;
  }

  private getConnectedHumanCount(): number {
    return this.state.members.filter((m) => !m.isBot && m.connected).length;
  }

  private createNotice(message: string, kind: RoomNotice['kind']): RoomNotice {
    const id = `n_${this.state.nextNoticeSeq}`;
    this.state.nextNoticeSeq += 1;
    return {
      id,
      message,
      kind,
      createdAt: this.now(),
    };
  }

  private randomBotDelayMs(): number {
    return Math.round(BOT_TURN_MIN_MS + this.rng() * (BOT_TURN_MAX_MS - BOT_TURN_MIN_MS));
  }

  private pickBotName(extraUsedNames?: Iterable<string>): string {
    const used = new Set(this.state.members.map((m) => normalizeNicknameKey(m.name)));
    if (extraUsedNames) {
      for (const extra of extraUsedNames) {
        used.add(normalizeNicknameKey(extra));
      }
    }
    for (const candidate of BOT_NAMES) {
      if (!used.has(normalizeNicknameKey(candidate))) return candidate;
    }
    let idx = this.state.nextBotSeq;
    while (used.has(`bot ${idx}`)) {
      idx += 1;
    }
    return `Bot ${idx}`;
  }

  private renameCollidingBots(incomingNickname: string, notices: RoomNotice[]): void {
    const incomingKey = normalizeNicknameKey(incomingNickname);
    for (const member of this.state.members) {
      if (member.isBot && normalizeNicknameKey(member.name) === incomingKey) {
        const oldName = member.name;
        const newName = this.pickBotName([incomingNickname]);
        member.name = newName;
        if (this.state.gameState) {
          this.state.gameState = {
            ...this.state.gameState,
            players: this.state.gameState.players.map((p) =>
              p.id === member.id ? { ...p, name: newName } : p,
            ),
            ...(this.state.gameState.lastRoundSummary
              ? {
                  lastRoundSummary: {
                    ...this.state.gameState.lastRoundSummary,
                    players: this.state.gameState.lastRoundSummary.players.map((p) =>
                      p.playerId === member.id ? { ...p, name: newName } : p,
                    ),
                  },
                }
              : {}),
          };
        }
        notices.push(
          this.createNotice(`Il bot ${oldName} è stato rinominato in ${newName}.`, 'info'),
        );
      }
    }
  }

  private findMember(playerId: string): InternalMember | undefined {
    return this.state.members.find((m) => m.id === playerId);
  }

  private getCurrentActingPlayerId(): string | null {
    const game = this.state.gameState;
    if (!game) return null;
    if (game.phase === 'BLIND_ACE_CHOICE') return game.blindAcePlayerId;
    if (game.phase === 'BIDDING' || game.phase === 'PLAYING_TRICK') return game.turnPlayerId;
    return null;
  }

  private getCurrentTurnKey(actingPlayerId: string): string | null {
    const game = this.state.gameState;
    if (!game) return null;
    return `${game.roundNumber}:${game.phase}:${game.trickNumber}:${actingPlayerId}`;
  }

  private getRequiredReadyHumanIds(): string[] {
    return this.state.members
      .filter((m) => !m.isBot && !m.isSpectator && m.connected)
      .map((m) => m.id);
  }

  private hasAnyHumanMember(): boolean {
    return this.state.members.some((m) => !m.isBot || Boolean(m.sessionToken));
  }

  private transferHostIfNeeded(
    notices: RoomNotice[],
    leavingHostName?: string,
    preferredNextHostId?: NextHostChoice,
  ): void {
    const currentHost = this.state.hostId ? this.findMember(this.state.hostId) : undefined;
    if (currentHost && !currentHost.isBot && currentHost.connected) {
      return;
    }

    const connectedHumans = this.state.members.filter((m) => !m.isBot && m.connected);
    const connectedPlayers = connectedHumans.filter((m) => !m.isSpectator);
    const candidatePool = connectedPlayers.length > 0 ? connectedPlayers : connectedHumans;
    let nextHost: InternalMember | undefined;

    if (candidatePool.length > 0) {
      if (preferredNextHostId === 'random') {
        const idx = Math.floor(this.rng() * candidatePool.length);
        nextHost = candidatePool[Math.max(0, Math.min(candidatePool.length - 1, idx))];
      } else if (typeof preferredNextHostId === 'string' && preferredNextHostId.length > 0) {
        nextHost = connectedHumans.find((m) => m.id === preferredNextHostId);
      }
      if (!nextHost) {
        nextHost = candidatePool[0];
      }
    }

    if (nextHost) {
      this.state.hostId = nextHost.id;
      const prefix = leavingHostName ? `${leavingHostName} ha lasciato il ruolo. ` : '';
      notices.push(
        this.createNotice(`${prefix}${nextHost.name} è ora l'Host della stanza.`, 'info'),
      );
    } else if (this.state.status === 'LOBBY') {
      const anyHuman = this.state.members.find((m) => !m.isBot);
      this.state.hostId = anyHuman ? anyHuman.id : null;
    }
  }

  private getTrickAdvanceDelayMs(): number | null {
    if (this.state.settings.trickPauseMode === '3s') return 3_000;
    if (this.state.settings.trickPauseMode === '5s') return 5_000;
    return null;
  }

  private armAbandonedCleanupIfNeeded(nowMs: number): void {
    if (!this.state.initialized || this.getConnectedHumanCount() > 0) {
      this.state.scheduledTask = null;
      return;
    }
    if (this.state.scheduledTask?.kind === 'abandoned_cleanup') {
      return;
    }
    this.state.scheduledTask = {
      kind: 'abandoned_cleanup',
      dueAtMs: nowMs + ABANDONED_ROOM_TIMEOUT_MS,
      durationMs: ABANDONED_ROOM_TIMEOUT_MS,
    };
  }

  /**
   * Computes all active future deadlines for the current state and schedules the
   * minimum timestamp as the next Durable Object alarm.
   */
  private scheduleNextTask(): void {
    const nowMs = this.now();
    if (!this.state.initialized || !this.hasAnyHumanMember()) {
      this.state.scheduledTask = null;
      this.state.activeHumanTurn = null;
      return;
    }

    const game = this.state.gameState;
    if (this.state.status !== 'PLAYING' || !game) {
      this.state.activeHumanTurn = null;
      this.armAbandonedCleanupIfNeeded(nowMs);
      return;
    }

    const candidates: ScheduledTask[] = [];
    let preservedHumanTurn: ActiveHumanTurn | null = null;

    if (game.phase === 'DEALING') {
      const delayMs = game.isBlindRound ? DEALING_DELAY_BLIND_MS : DEALING_DELAY_NORMAL_MS;
      candidates.push({ kind: 'dealing', dueAtMs: nowMs + delayMs, durationMs: delayMs });
    } else if (game.phase === 'BLIND_REVEAL') {
      candidates.push({
        kind: 'blind_reveal',
        dueAtMs: nowMs + BLIND_REVEAL_DELAY_MS,
        durationMs: BLIND_REVEAL_DELAY_MS,
      });
    } else if (game.phase === 'TRICK_RESULT') {
      const delayMs = this.getTrickAdvanceDelayMs();
      if (delayMs !== null) {
        candidates.push({
          kind: 'trick_advance',
          dueAtMs: nowMs + delayMs,
          durationMs: delayMs,
        });
      }
    } else if (game.phase === 'ROUND_SUMMARY') {
      candidates.push({
        kind: 'round_summary_timeout',
        dueAtMs: nowMs + ROUND_SUMMARY_TIMEOUT_MS,
        durationMs: ROUND_SUMMARY_TIMEOUT_MS,
      });
    } else if (
      game.phase === 'BIDDING' ||
      game.phase === 'PLAYING_TRICK' ||
      game.phase === 'BLIND_ACE_CHOICE'
    ) {
      const actingPlayerId = this.getCurrentActingPlayerId();
      const actingPlayer = actingPlayerId
        ? game.players.find((p) => p.id === actingPlayerId)
        : undefined;

      if (actingPlayer && !actingPlayer.eliminated) {
        if (actingPlayer.isBot) {
          const delayMs = this.randomBotDelayMs();
          candidates.push({
            kind: 'bot_turn',
            dueAtMs: nowMs + delayMs,
            durationMs: delayMs,
            actingPlayerId: actingPlayer.id,
          });
        } else {
          const member = this.findMember(actingPlayer.id);
          const configuredMs =
            this.state.settings.turnTimerSeconds !== null
              ? this.state.settings.turnTimerSeconds * 1_000
              : null;
          const turnKey = this.getCurrentTurnKey(actingPlayer.id);

          if (turnKey && this.state.activeHumanTurn?.turnKey === turnKey) {
            preservedHumanTurn = this.state.activeHumanTurn;
          } else if (turnKey) {
            preservedHumanTurn = {
              turnKey,
              baseTurnDeadlineAt: configuredMs !== null ? nowMs + configuredMs : null,
              baseTurnTotalMs: configuredMs,
            };
          }

          const baseDeadlineAt = preservedHumanTurn?.baseTurnDeadlineAt ?? null;
          const baseTotalMs = preservedHumanTurn?.baseTurnTotalMs ?? configuredMs;

          if (member && !member.connected) {
            const missed = member.consecutiveDisconnectedTimeouts ?? 0;
            if (missed === 0) {
              // 1st disconnected turn: preserve normal turn timer if configured,
              // or apply a safety fallback timeout when turn timer is disabled ("Nessuno").
              if (baseDeadlineAt !== null) {
                candidates.push({
                  kind: 'turn_timeout',
                  dueAtMs: baseDeadlineAt,
                  durationMs: baseTotalMs ?? configuredMs ?? 0,
                  actingPlayerId: actingPlayer.id,
                });
              } else {
                candidates.push({
                  kind: 'turn_timeout',
                  dueAtMs: nowMs + DISCONNECTED_FIRST_TURN_FALLBACK_MS,
                  durationMs: DISCONNECTED_FIRST_TURN_FALLBACK_MS,
                  actingPlayerId: actingPlayer.id,
                });
              }
            } else {
              // 2nd+ consecutive disconnected turn: short grace timer without losing baseTurnDeadlineAt
              const graceDeadlineAt = nowMs + DISCONNECTED_GRACE_MS;
              const dueAtMs =
                baseDeadlineAt !== null
                  ? Math.min(baseDeadlineAt, graceDeadlineAt)
                  : graceDeadlineAt;
              const isCappedByGrace = baseDeadlineAt === null || graceDeadlineAt < baseDeadlineAt;
              const durationMs = isCappedByGrace
                ? DISCONNECTED_GRACE_MS
                : (baseTotalMs ?? DISCONNECTED_GRACE_MS);
              candidates.push({
                kind: 'turn_timeout',
                dueAtMs,
                durationMs,
                actingPlayerId: actingPlayer.id,
              });
            }
          } else if (baseDeadlineAt !== null) {
            candidates.push({
              kind: 'turn_timeout',
              dueAtMs: baseDeadlineAt,
              durationMs: baseTotalMs ?? configuredMs ?? 0,
              actingPlayerId: actingPlayer.id,
            });
          }
        }
      }
    }

    this.state.activeHumanTurn = preservedHumanTurn;

    const spectatorCleanup = this.getNextDisconnectedSpectatorCleanupTask();
    if (spectatorCleanup) {
      candidates.push(spectatorCleanup);
    }

    if (candidates.length === 0) {
      this.armAbandonedCleanupIfNeeded(nowMs);
      return;
    }

    // Pick strictly the earliest due deadline
    candidates.sort((a, b) => a.dueAtMs - b.dueAtMs);
    this.state.scheduledTask = candidates[0];
  }

  private tryAdvanceRoundIfReady(notices: RoomNotice[]): boolean {
    const game = this.state.gameState;
    if (!game || game.phase !== 'ROUND_SUMMARY') return false;

    const required = this.getRequiredReadyHumanIds();
    if (required.length === 0) return false;
    const allReady = required.every((id) => this.state.readyHumanIds.includes(id));
    if (!allReady) return false;

    this.state.readyHumanIds = [];
    this.state.gameState = applyAction(game, { type: 'ADVANCE_AFTER_ROUND' }, this.rng);
    this.scheduleNextTask();
    if (this.state.gameState.phase === 'GAME_OVER') {
      notices.push(this.createNotice('Partita terminata!', 'info'));
    }
    return true;
  }

  /**
   * Reconciles member connectivity flags against the currently open WebSockets (e.g. after hibernation).
   */
  public reconcileConnectedPlayers(connectedPlayerIds: Set<string>): boolean {
    const nowMs = this.now();
    let changed = this.pruneExpiredDisconnectedSpectators(nowMs);
    for (const member of this.state.members) {
      if (member.isBot) continue;
      const isConnected = connectedPlayerIds.has(member.id);
      if (member.connected !== isConnected) {
        member.connected = isConnected;
        if (member.isSpectator) {
          if (isConnected) {
            delete member.disconnectedAtMs;
          } else {
            member.disconnectedAtMs = nowMs;
          }
        }
        changed = true;
      }
    }
    if (changed) {
      this.transferHostIfNeeded([]);
    }
    const prevTaskKind = this.state.scheduledTask?.kind ?? null;
    if (changed || (this.state.initialized && this.getConnectedHumanCount() === 0 && !this.state.scheduledTask)) {
      this.scheduleNextTask();
      if ((this.state.scheduledTask?.kind ?? null) !== prevTaskKind) {
        changed = true;
      }
    }
    return changed;
  }

  public handleJoin(params: {
    sessionToken: string;
    nickname: string;
    clientId?: string;
    joinMode?: JoinMode;
    intent?: 'create' | 'join';
    lobbyName?: string;
    visibility?: LobbyVisibility;
    listed?: boolean;
  }): ControllerResult {
    const token = params.sessionToken.trim();
    if (token.length < 4 || token.length > 128) {
      return errorResult('INVALID_MESSAGE', 'Token di sessione non valido.');
    }

    const nickname = sanitizeNickname(params.nickname);
    const incomingKey = normalizeNicknameKey(nickname);
    const clientId = sanitizeClientId(params.clientId);
    const notices: RoomNotice[] = [];

    this.pruneExpiredDisconnectedSpectators(this.now());

    // Existing player or spectator reconnecting with their sessionToken
    const existing = this.state.members.find((m) => m.sessionToken === token);
    if (existing) {
      const wasDisconnected = !existing.connected;
      const wasReplacedByBot = Boolean(existing.replacedByBot);

      // If this player had been replaced by a bot and 8 other real humans now occupy all slots,
      // evict any disconnected spectator first or reject with ROOM_FULL so human count never exceeds 8.
      if (wasReplacedByBot && this.getHumanCount() >= MAX_PLAYERS) {
        const disconnectedSpecIdx = this.state.members.findIndex(
          (m) => m.isSpectator && !m.connected,
        );
        if (disconnectedSpecIdx !== -1) {
          const evicted = this.state.members[disconnectedSpecIdx];
          this.state.members.splice(disconnectedSpecIdx, 1);
          if (this.state.chatRateLimitByPlayer) {
            delete this.state.chatRateLimitByPlayer[evicted.id];
          }
        }
        if (this.getHumanCount() >= MAX_PLAYERS) {
          return errorResult(
            'ROOM_FULL',
            `La stanza è piena (massimo ${MAX_PLAYERS} giocatori).`,
          );
        }
      }

      existing.connected = true;
      existing.consecutiveDisconnectedTimeouts = 0;
      delete existing.disconnectedAtMs;
      if (clientId && !existing.clientId) {
        existing.clientId = clientId;
      }

      if (this.state.status === 'LOBBY') {
        const takenByOtherHuman = this.state.members.some(
          (m) => m.id !== existing.id && !m.isBot && normalizeNicknameKey(m.name) === incomingKey,
        );
        if (!takenByOtherHuman) {
          this.renameCollidingBots(nickname, notices);
          existing.name = nickname;
        }
      }

      if (wasReplacedByBot && this.state.gameState) {
        existing.isBot = false;
        existing.replacedByBot = false;
        delete existing.botDifficulty;
        this.state.gameState = restoreBotToHuman(this.state.gameState, existing.id);
        notices.push(
          this.createNotice(`${existing.name} si è riconnesso e ha ripreso il suo posto.`, 'info'),
        );
      } else if (wasDisconnected && this.state.status === 'PLAYING') {
        notices.push(
          this.createNotice(
            existing.isSpectator
              ? `${existing.name} è tornato a osservare.`
              : `${existing.name} è tornato al tavolo.`,
            'info',
          ),
        );
      }

      // If it is currently this reconnecting player's turn, restore exact baseTurnDeadlineAt
      // (and immediately trigger auto-move if the original deadline has already elapsed)
      if (this.state.status === 'PLAYING' && this.getCurrentActingPlayerId() === existing.id) {
        this.scheduleNextTask();
        const task = this.state.scheduledTask;
        if (
          task &&
          task.kind === 'turn_timeout' &&
          task.actingPlayerId === existing.id &&
          task.dueAtMs <= this.now()
        ) {
          const timeoutRes = this.handleAlarm();
          notices.push(...timeoutRes.notices);
        }
      }

      const currentHost = this.state.hostId ? this.findMember(this.state.hostId) : undefined;
      if (
        !currentHost ||
        (this.state.status === 'LOBBY' && !currentHost.connected) ||
        (!existing.isSpectator && currentHost.isSpectator && !currentHost.isBot)
      ) {
        const hasConnectedPlayingHuman = this.state.members.some(
          (m) => !m.isBot && !m.isSpectator && m.connected && m.id !== existing.id,
        );
        if (!existing.isSpectator || !hasConnectedPlayingHuman) {
          this.state.hostId = existing.id;
        }
      }

      if (
        this.state.status === 'LOBBY' ||
        this.state.scheduledTask?.kind === 'abandoned_cleanup' ||
        this.state.scheduledTask?.kind === 'spectator_disconnect_cleanup'
      ) {
        this.scheduleNextTask();
      }

      return {
        broadcast: true,
        notices,
        joinedPlayerId: existing.id,
        supersededPlayerId: existing.id,
      };
    }

    // New player joining a room that has not been created yet
    if (!this.state.initialized) {
      if (params.intent === 'join') {
        return errorResult(
          'ROOM_NOT_FOUND',
          `Stanza "${this.state.roomCode}" non trovata. Verifica il codice o crea una nuova lobby.`,
        );
      }

      const prepared = this.prepareCreateMetadata(params);
      if (!prepared.ok) {
        return errorResult(prepared.code, prepared.message);
      }

      this.state.initialized = true;
      this.state.status = 'LOBBY';
      this.state.lobbyName = prepared.name;
      this.state.visibility = prepared.visibility;
      this.state.listed = prepared.listed;
      this.state.createdAt = prepared.createdAt;
      this.state.settings = cloneSettings(DEFAULT_LOBBY_SETTINGS);
    } else if (params.intent === 'create') {
      return errorResult(
        'INVALID_STATE',
        'Esiste già una stanza con questo codice. Riprova a creare la lobby.',
      );
    }

    if (clientId && this.state.kickedClientIds?.includes(clientId)) {
      return errorResult('PLAYER_KICKED', PLAYER_KICKED_REJOIN_MESSAGE);
    }

    if (params.joinMode === 'public_list' && this.state.visibility === 'private') {
      return errorResult('LOBBY_NOW_PRIVATE', LOBBY_NOW_PRIVATE_MESSAGE);
    }

    const isJoiningAsSpectator = this.state.status === 'PLAYING';

    // Capacity is based strictly on real humans (< MAX_PLAYERS); bots are replaceable.
    if (this.getHumanCount() >= MAX_PLAYERS) {
      // If full solely because of a disconnected external spectator, free their slot first
      const disconnectedSpecIdx = this.state.members.findIndex(
        (m) => m.isSpectator && !m.connected,
      );
      if (disconnectedSpecIdx !== -1) {
        const evicted = this.state.members[disconnectedSpecIdx];
        this.state.members.splice(disconnectedSpecIdx, 1);
        if (this.state.chatRateLimitByPlayer) {
          delete this.state.chatRateLimitByPlayer[evicted.id];
        }
      }
    }

    if (this.getHumanCount() >= MAX_PLAYERS) {
      return errorResult('ROOM_FULL', `La stanza è piena (massimo ${MAX_PLAYERS} giocatori).`);
    }

    // Disallow duplicate nicknames among human players/spectators in the same room
    const duplicateHuman = this.state.members.some(
      (m) => !m.isBot && normalizeNicknameKey(m.name) === incomingKey,
    );
    if (duplicateHuman) {
      return errorResult('NICKNAME_TAKEN', NICKNAME_TAKEN_MESSAGE);
    }

    // In LOBBY, if bots filled the remaining seats up to MAX_PLAYERS, replace a bot automatically
    // (preferring any bot with the same nickname, otherwise the last bot in the list).
    if (!isJoiningAsSpectator && this.state.members.length >= MAX_PLAYERS) {
      let botToReplaceIdx = this.state.members.findIndex(
        (m) => m.isBot && normalizeNicknameKey(m.name) === incomingKey,
      );
      if (botToReplaceIdx === -1) {
        for (let i = this.state.members.length - 1; i >= 0; i -= 1) {
          if (this.state.members[i].isBot) {
            botToReplaceIdx = i;
            break;
          }
        }
      }
      if (botToReplaceIdx !== -1) {
        const [removedBot] = this.state.members.splice(botToReplaceIdx, 1);
        notices.push(
          this.createNotice(
            `Il bot ${removedBot.name} ha lasciato il posto a ${nickname}.`,
            'info',
          ),
        );
      }
    }

    // If a remaining bot has the same name, automatically rename the bot instead of blocking the human
    this.renameCollidingBots(nickname, notices);

    const playerId = `p_${this.state.nextMemberSeq}`;
    this.state.nextMemberSeq += 1;

    this.state.members.push({
      id: playerId,
      name: nickname,
      isBot: false,
      connected: true,
      ...(isJoiningAsSpectator ? { isSpectator: true } : {}),
      sessionToken: token,
      ...(clientId ? { clientId } : {}),
      consecutiveDisconnectedTimeouts: 0,
    });

    const currentHost = this.state.hostId ? this.findMember(this.state.hostId) : undefined;
    const hasOtherConnectedPlayingHuman = this.state.members.some(
      (m) => !m.isBot && !m.isSpectator && m.connected && m.id !== playerId,
    );
    if (
      (!currentHost || currentHost.isBot || !currentHost.connected) &&
      (!isJoiningAsSpectator || !hasOtherConnectedPlayingHuman)
    ) {
      this.state.hostId = playerId;
    }

    if (!isJoiningAsSpectator || this.state.scheduledTask?.kind === 'abandoned_cleanup') {
      this.scheduleNextTask();
    }

    notices.push(
      this.createNotice(
        isJoiningAsSpectator
          ? `${nickname} è entrato come spettatore (giocherà dalla prossima partita).`
          : `${nickname} è entrato nella stanza.`,
        'info',
      ),
    );
    return {
      broadcast: true,
      notices,
      joinedPlayerId: playerId,
    };
  }

  public handleDisconnect(playerId: string): ControllerResult {
    const member = this.findMember(playerId);
    if (!member || member.isBot || !member.connected) {
      return emptyResult();
    }

    member.connected = false;
    const notices: RoomNotice[] = [];
    const wasHost = this.state.hostId === playerId;

    if (wasHost) {
      this.transferHostIfNeeded(notices, member.name);
    }

    if (this.state.status === 'PLAYING' && this.state.gameState) {
      if (member.isSpectator) {
        member.disconnectedAtMs = this.now();
        if (this.getConnectedHumanCount() === 0) {
          this.scheduleNextTask();
        } else {
          const cleanupTask = this.getNextDisconnectedSpectatorCleanupTask();
          if (
            cleanupTask &&
            (!this.state.scheduledTask || cleanupTask.dueAtMs < this.state.scheduledTask.dueAtMs)
          ) {
            this.state.scheduledTask = cleanupTask;
          }
        }
      } else {
        notices.push(this.createNotice(`${member.name} si è disconnesso.`, 'warning'));
        if (this.state.gameState.phase === 'ROUND_SUMMARY') {
          this.tryAdvanceRoundIfReady(notices);
        } else if (
          this.getCurrentActingPlayerId() === playerId ||
          this.getConnectedHumanCount() === 0
        ) {
          // Re-evaluate turn timer (preserve normal timer, or arm fallback / short grace / abandoned cleanup)
          this.scheduleNextTask();
        }
      }
    } else {
      this.scheduleNextTask();
    }

    return { broadcast: true, notices };
  }

  public handleLeave(playerId: string, nextHostId?: NextHostChoice): ControllerResult {
    const member = this.findMember(playerId);
    if (!member || member.isBot) {
      return emptyResult();
    }

    if (this.state.status === 'LOBBY') {
      const wasHost = this.state.hostId === playerId;
      this.state.members = this.state.members.filter((m) => m.id !== playerId);
      if (this.state.chatRateLimitByPlayer) {
        delete this.state.chatRateLimitByPlayer[playerId];
      }
      const notices: RoomNotice[] = [
        this.createNotice(`${member.name} ha lasciato la lobby.`, 'info'),
      ];

      const remainingHumans = this.state.members.filter((m) => !m.isBot);
      if (remainingHumans.length === 0) {
        this.state = createEmptyRoomState(this.state.roomCode);
        return {
          broadcast: false,
          notices: [],
          shouldClearStorage: true,
        };
      }

      if (wasHost) {
        this.transferHostIfNeeded(notices, undefined, nextHostId);
      }

      this.scheduleNextTask();
      return { broadcast: true, notices };
    }

    // External spectator leaving during an active game: simply remove them without touching gameState
    if (member.isSpectator) {
      const wasHost = this.state.hostId === playerId;
      this.state.members = this.state.members.filter((m) => m.id !== playerId);
      if (this.state.chatRateLimitByPlayer) {
        delete this.state.chatRateLimitByPlayer[playerId];
      }

      if (!this.hasAnyHumanMember()) {
        this.state = createEmptyRoomState(this.state.roomCode);
        return {
          broadcast: false,
          notices: [],
          shouldClearStorage: true,
        };
      }

      const notices: RoomNotice[] = [
        this.createNotice(`${member.name} ha smesso di osservare.`, 'info'),
      ];

      if (wasHost) {
        this.transferHostIfNeeded(notices, member.name, nextHostId);
      }

      if (this.getConnectedHumanCount() === 0) {
        this.scheduleNextTask();
      }

      return { broadcast: true, notices };
    }

    // Voluntary leave during active game: immediately convert to a bot so seat never stays disconnected
    const wasHost = this.state.hostId === playerId;
    const difficulty = this.state.settings.botDifficulty;
    member.isBot = true;
    member.connected = true;
    member.replacedByBot = true;
    member.botDifficulty = difficulty;
    member.consecutiveDisconnectedTimeouts = 0;
    delete member.sessionToken;

    this.state.readyHumanIds = this.state.readyHumanIds.filter((id) => id !== playerId);
    if (this.state.gameState) {
      this.state.gameState = replacePlayerWithBot(this.state.gameState, playerId, difficulty);
    }

    const notices: RoomNotice[] = [
      this.createNotice(
        `${member.name} ha lasciato la partita ed è stato sostituito da un bot.`,
        'warning',
      ),
    ];

    if (!this.hasAnyHumanMember()) {
      this.state = createEmptyRoomState(this.state.roomCode);
      return {
        broadcast: false,
        notices: [],
        shouldClearStorage: true,
      };
    }

    if (wasHost) {
      this.transferHostIfNeeded(notices, member.name, nextHostId);
    }

    if (this.state.gameState?.phase === 'ROUND_SUMMARY') {
      this.tryAdvanceRoundIfReady(notices);
    } else if (
      this.getCurrentActingPlayerId() === playerId ||
      this.getConnectedHumanCount() === 0
    ) {
      this.scheduleNextTask();
    }

    return { broadcast: true, notices };
  }

  public handleUpdateLobbyVisibility(
    senderId: string,
    params: { visibility: LobbyVisibility; listed?: boolean },
  ): ControllerResult {
    if (this.state.status !== 'LOBBY') {
      return errorResult(
        'INVALID_STATE',
        'Puoi cambiare la visibilità solo nella sala d’attesa.',
      );
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può cambiare la visibilità della lobby.");
    }
    if (!isValidLobbyVisibility(params.visibility)) {
      return errorResult('INVALID_ACTION', 'Visibilità lobby non valida.');
    }
    if (params.listed !== undefined && typeof params.listed !== 'boolean') {
      return errorResult('INVALID_ACTION', 'Opzione di elenco lobby non valida.');
    }

    const nextVisibility = params.visibility;
    const nextListed = resolveLobbyListed(nextVisibility, params.listed);
    const currentListed = resolveLobbyListed(this.state.visibility, this.state.listed);

    if (this.state.visibility === nextVisibility && currentListed === nextListed) {
      return emptyResult();
    }

    this.state.visibility = nextVisibility;
    this.state.listed = nextListed;

    const noticeText =
      nextVisibility === 'public'
        ? 'La lobby è ora Pubblica e visibile in Unisciti.'
        : nextListed
          ? 'La lobby è ora Privata (visibile in Unisciti con codice).'
          : 'La lobby è ora Privata e nascosta dalla lista Unisciti.';

    return {
      broadcast: true,
      notices: [this.createNotice(noticeText, 'info')],
    };
  }

  public handleUpdateSettings(
    senderId: string,
    partial: Partial<LobbySettings>,
  ): ControllerResult {
    if (this.state.status !== 'LOBBY') {
      return errorResult(
        'INVALID_STATE',
        'Le impostazioni possono essere modificate solo in lobby.',
      );
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può modificare le impostazioni della stanza.");
    }

    const next = cloneSettings(this.state.settings);

    if (partial.initialLives !== undefined) {
      if (
        typeof partial.initialLives !== 'number' ||
        !Number.isInteger(partial.initialLives) ||
        partial.initialLives < 1 ||
        partial.initialLives > 15
      ) {
        return errorResult('INVALID_ACTION', 'Le vite iniziali devono essere tra 1 e 15.');
      }
      next.initialLives = partial.initialLives;
    }

    if (partial.endMode !== undefined) {
      if (!isValidEndMode(partial.endMode)) {
        return errorResult('INVALID_ACTION', 'Modalità di fine partita non valida.');
      }
      next.endMode = partial.endMode;
    }

    if (partial.fixedCyclesCount !== undefined) {
      if (
        typeof partial.fixedCyclesCount !== 'number' ||
        !Number.isInteger(partial.fixedCyclesCount) ||
        partial.fixedCyclesCount < 1 ||
        partial.fixedCyclesCount > 5
      ) {
        return errorResult('INVALID_ACTION', 'Il numero di giri fissi deve essere tra 1 e 5.');
      }
      next.fixedCyclesCount = partial.fixedCyclesCount;
    }

    if (partial.botDifficulty !== undefined) {
      if (!isValidDifficulty(partial.botDifficulty)) {
        return errorResult('INVALID_ACTION', 'Difficoltà bot non valida.');
      }
      next.botDifficulty = partial.botDifficulty;
    }

    if (partial.turnTimerSeconds !== undefined) {
      if (!isValidTurnTimer(partial.turnTimerSeconds)) {
        return errorResult('INVALID_ACTION', 'Timer turno non valido.');
      }
      next.turnTimerSeconds = partial.turnTimerSeconds;
    }

    if (partial.trickPauseMode !== undefined) {
      if (!isValidTrickPauseMode(partial.trickPauseMode)) {
        return errorResult('INVALID_ACTION', 'Pausa fine presa non valida.');
      }
      next.trickPauseMode = partial.trickPauseMode;
    }

    this.state.settings = next;
    return { broadcast: true, notices: [] };
  }

  public handleAddBot(senderId: string): ControllerResult {
    if (this.state.status !== 'LOBBY') {
      return errorResult('INVALID_STATE', 'Puoi aggiungere bot solo nella sala d’attesa.');
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può aggiungere bot.");
    }
    if (this.state.members.length >= MAX_PLAYERS) {
      return errorResult('ROOM_FULL', `Limite massimo di ${MAX_PLAYERS} giocatori raggiunto.`);
    }

    const botId = `bot_${this.state.nextBotSeq}`;
    this.state.nextBotSeq += 1;
    const name = this.pickBotName();

    this.state.members.push({
      id: botId,
      name,
      isBot: true,
      botDifficulty: this.state.settings.botDifficulty,
      connected: true,
    });

    return { broadcast: true, notices: [] };
  }

  public handleSetBotDifficulty(
    senderId: string,
    botId: string,
    difficulty: BotDifficulty,
  ): ControllerResult {
    if (this.state.status !== 'LOBBY') {
      return errorResult(
        'INVALID_STATE',
        'Puoi modificare la difficoltà dei bot solo nella sala d’attesa.',
      );
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può cambiare la difficoltà di un bot.");
    }
    if (!isValidDifficulty(difficulty)) {
      return errorResult('INVALID_ACTION', 'Difficoltà bot non valida.');
    }

    const target = this.findMember(botId);
    if (!target || !target.isBot) {
      return errorResult('INVALID_ACTION', 'Bot non trovato nella lobby.');
    }

    target.botDifficulty = difficulty;
    return { broadcast: true, notices: [] };
  }

  public handleRemoveBot(senderId: string, botId: string): ControllerResult {
    if (this.state.status !== 'LOBBY') {
      return errorResult('INVALID_STATE', 'Puoi rimuovere bot solo nella sala d’attesa.');
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può rimuovere bot.");
    }

    const target = this.findMember(botId);
    if (!target || !target.isBot) {
      return errorResult('INVALID_ACTION', 'Bot non trovato nella lobby.');
    }

    this.state.members = this.state.members.filter((m) => m.id !== botId);
    return { broadcast: true, notices: [] };
  }

  public handleRemoveDisconnected(senderId: string, targetPlayerId: string): ControllerResult {
    if (this.state.status !== 'LOBBY') {
      return errorResult('INVALID_STATE', 'Operazione disponibile solo nella sala d’attesa.');
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può rimuovere un giocatore disconnesso.");
    }
    if (targetPlayerId === senderId) {
      return errorResult('INVALID_ACTION', 'Non puoi rimuovere te stesso.');
    }

    const target = this.findMember(targetPlayerId);
    if (!target || target.isBot || target.connected) {
      return errorResult('INVALID_ACTION', 'Puoi rimuovere solo un giocatore umano disconnesso.');
    }

    this.state.members = this.state.members.filter((m) => m.id !== targetPlayerId);
    return {
      broadcast: true,
      notices: [this.createNotice(`${target.name} rimosso dalla lobby.`, 'info')],
    };
  }

  public handleKickPlayer(senderId: string, targetPlayerId: string): ControllerResult {
    if (this.state.status !== 'LOBBY') {
      return errorResult('INVALID_STATE', 'Puoi espellere un giocatore solo nella sala d’attesa.');
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può espellere un giocatore dalla lobby.");
    }
    if (targetPlayerId === senderId) {
      return errorResult('INVALID_ACTION', 'Non puoi espellere te stesso.');
    }

    const target = this.findMember(targetPlayerId);
    if (!target || target.isBot) {
      return errorResult('INVALID_ACTION', 'Puoi espellere solo un altro giocatore umano.');
    }

    const targetClientId = target.clientId;
    delete target.sessionToken;
    this.state.members = this.state.members.filter((m) => m.id !== targetPlayerId);
    if (this.state.chatRateLimitByPlayer) {
      delete this.state.chatRateLimitByPlayer[targetPlayerId];
    }

    if (targetClientId) {
      const kickedList = this.state.kickedClientIds ?? (this.state.kickedClientIds = []);
      if (!kickedList.includes(targetClientId)) {
        kickedList.push(targetClientId);
      }
    }

    this.scheduleNextTask();

    return {
      broadcast: true,
      notices: [this.createNotice(`${target.name} è stato rimosso dalla lobby.`, 'info')],
      kickedPlayer: {
        playerId: targetPlayerId,
        reason: PLAYER_KICKED_REASON,
      },
    };
  }

  public handleStartGame(senderId: string): ControllerResult {
    if (this.state.status !== 'LOBBY') {
      return errorResult('INVALID_STATE', 'La partita è già in corso.');
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può avviare la partita.");
    }
    if (this.state.members.length < MIN_PLAYERS) {
      return errorResult(
        'INVALID_ACTION',
        `Servono almeno ${MIN_PLAYERS} giocatori (o bot) per iniziare.`,
      );
    }
    if (this.state.members.length > MAX_PLAYERS) {
      return errorResult('INVALID_ACTION', `Massimo ${MAX_PLAYERS} giocatori consentiti.`);
    }

    const setups: PlayerSetup[] = this.state.members.map((m) => ({
      id: m.id,
      name: m.name,
      isBot: m.isBot,
      ...(m.isBot ? { botDifficulty: m.botDifficulty ?? this.state.settings.botDifficulty } : {}),
    }));

    const initial = createInitialState(setups, {
      initialLives: this.state.settings.initialLives,
      endMode: this.state.settings.endMode,
      fixedCyclesCount: this.state.settings.fixedCyclesCount,
      botDifficulty: this.state.settings.botDifficulty,
    });

    for (const member of this.state.members) {
      member.consecutiveDisconnectedTimeouts = 0;
    }

    this.state.status = 'PLAYING';
    this.state.readyHumanIds = [];
    this.state.activeHumanTurn = null;
    this.state.gameState = applyAction(initial, { type: 'START_GAME' }, this.rng);
    this.scheduleNextTask();

    return {
      broadcast: true,
      notices: [this.createNotice('Partita avviata! Buona fortuna a tutti.', 'info')],
    };
  }

  public handleSubmitBid(senderId: string, bid: number): ControllerResult {
    const game = this.state.gameState;
    if (this.state.status !== 'PLAYING' || !game) {
      return errorResult('INVALID_STATE', 'Nessuna partita attiva.');
    }
    if (game.phase !== 'BIDDING') {
      return errorResult('INVALID_STATE', 'Non è la fase di scommessa.');
    }
    if (game.turnPlayerId !== senderId) {
      return errorResult('INVALID_ACTION', 'Non è il tuo turno per scommettere.');
    }
    if (typeof bid !== 'number' || !Number.isInteger(bid) || bid < 0 || bid > game.cardsInRound) {
      return errorResult(
        'INVALID_ACTION',
        `Scommessa non valida: inserisci un numero tra 0 e ${game.cardsInRound}.`,
      );
    }

    const forbidden = getForbiddenBid(game, senderId);
    if (forbidden !== null && bid === forbidden) {
      return errorResult('INVALID_ACTION', `Vincolo mazziere: non puoi dichiarare ${forbidden}.`);
    }

    try {
      this.state.gameState = applyAction(
        game,
        { type: 'SUBMIT_BID', playerId: senderId, bid },
        this.rng,
      );
      const member = this.findMember(senderId);
      if (member) member.consecutiveDisconnectedTimeouts = 0;
      this.scheduleNextTask();
      return { broadcast: true, notices: [] };
    } catch (err) {
      return errorResult(
        'INVALID_ACTION',
        err instanceof Error ? err.message : 'Scommessa non valida.',
      );
    }
  }

  public handlePlayCard(
    senderId: string,
    cardId: CardId,
    aceChoice?: AceChoice,
  ): ControllerResult {
    const game = this.state.gameState;
    if (this.state.status !== 'PLAYING' || !game) {
      return errorResult('INVALID_STATE', 'Nessuna partita attiva.');
    }
    if (game.phase !== 'PLAYING_TRICK') {
      return errorResult('INVALID_STATE', 'Non puoi giocare una carta in questa fase.');
    }
    if (game.turnPlayerId !== senderId) {
      return errorResult('INVALID_ACTION', 'Non è il tuo turno per giocare una carta.');
    }

    const player = game.players.find((p) => p.id === senderId);
    if (!player || player.eliminated) {
      return errorResult('INVALID_ACTION', 'Giocatore non attivo.');
    }

    const card = player.hand.find((c) => c.id === cardId);
    if (!card) {
      return errorResult('INVALID_ACTION', 'La carta selezionata non è nella tua mano.');
    }

    if (isAceOfDenari(card)) {
      if (aceChoice !== 'HIGH' && aceChoice !== 'LOW') {
        return errorResult(
          'INVALID_ACTION',
          "Devi scegliere HIGH o LOW per giocare l'Asso di Denari.",
        );
      }
    } else if (aceChoice !== undefined) {
      return errorResult(
        'INVALID_ACTION',
        "La scelta HIGH/LOW è consentita solo sull'Asso di Denari.",
      );
    }

    try {
      this.state.gameState = applyAction(
        game,
        {
          type: 'PLAY_CARD',
          playerId: senderId,
          cardId,
          ...(isAceOfDenari(card) ? { aceChoice } : {}),
        },
        this.rng,
      );
      const member = this.findMember(senderId);
      if (member) member.consecutiveDisconnectedTimeouts = 0;
      this.scheduleNextTask();
      return { broadcast: true, notices: [] };
    } catch (err) {
      return errorResult(
        'INVALID_ACTION',
        err instanceof Error ? err.message : 'Giocata non valida.',
      );
    }
  }

  public handleChooseBlindAce(senderId: string, aceChoice: AceChoice): ControllerResult {
    const game = this.state.gameState;
    if (this.state.status !== 'PLAYING' || !game) {
      return errorResult('INVALID_STATE', 'Nessuna partita attiva.');
    }
    if (game.phase !== 'BLIND_ACE_CHOICE') {
      return errorResult('INVALID_STATE', 'Non è richiesta la scelta dell’Asso di Denari.');
    }
    if (game.blindAcePlayerId !== senderId) {
      return errorResult('INVALID_ACTION', 'Non hai l’Asso di Denari in questa manche.');
    }
    if (aceChoice !== 'HIGH' && aceChoice !== 'LOW') {
      return errorResult('INVALID_ACTION', 'Scelta non valida: indica HIGH o LOW.');
    }

    try {
      this.state.gameState = applyAction(
        game,
        { type: 'CHOOSE_BLIND_ACE', playerId: senderId, aceChoice },
        this.rng,
      );
      const member = this.findMember(senderId);
      if (member) member.consecutiveDisconnectedTimeouts = 0;
      this.scheduleNextTask();
      return { broadcast: true, notices: [] };
    } catch (err) {
      return errorResult('INVALID_ACTION', err instanceof Error ? err.message : 'Scelta non valida.');
    }
  }

  public handleAdvanceAfterTrick(senderId: string): ControllerResult {
    const game = this.state.gameState;
    if (this.state.status !== 'PLAYING' || !game || game.phase !== 'TRICK_RESULT') {
      return errorResult('INVALID_STATE', 'Non è il momento di avanzare dopo la presa.');
    }
    if (this.state.settings.trickPauseMode !== 'host') {
      return errorResult('INVALID_ACTION', 'La pausa fine presa avanza automaticamente.');
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può confermare il passaggio alla prossima presa.");
    }

    this.state.gameState = applyAction(game, { type: 'ADVANCE_AFTER_TRICK' }, this.rng);
    const notices: RoomNotice[] = [];
    if (this.state.gameState.phase === 'GAME_OVER') {
      this.state.readyHumanIds = [];
      notices.push(this.createNotice('Partita terminata!', 'info'));
    }
    this.scheduleNextTask();
    return { broadcast: true, notices };
  }

  /**
   * Idempotent: if the room already advanced past `ROUND_SUMMARY` (e.g. countdown race),
   * silently ignores the stale click instead of emitting a red error.
   */
  public handleReadyNextRound(senderId: string): ControllerResult {
    const game = this.state.gameState;
    if (this.state.status !== 'PLAYING' || !game || game.phase !== 'ROUND_SUMMARY') {
      return emptyResult();
    }

    const member = this.findMember(senderId);
    if (!member || member.isBot || member.isSpectator) {
      return emptyResult();
    }

    if (!this.state.readyHumanIds.includes(senderId)) {
      this.state.readyHumanIds.push(senderId);
    }

    const notices: RoomNotice[] = [];
    this.tryAdvanceRoundIfReady(notices);
    return { broadcast: true, notices };
  }

  public handleReplaceDisconnectedWithBot(
    senderId: string,
    targetPlayerId: string,
  ): ControllerResult {
    if (this.state.status !== 'PLAYING' || !this.state.gameState) {
      return errorResult('INVALID_STATE', 'Operazione disponibile solo a partita in corso.');
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può sostituire un giocatore con un bot.");
    }

    const target = this.findMember(targetPlayerId);
    if (!target || target.isBot || target.isSpectator) {
      return errorResult('INVALID_ACTION', 'Il giocatore indicato è già un bot o non esiste.');
    }
    if (target.connected) {
      return errorResult(
        'INVALID_ACTION',
        'Puoi sostituire con un bot solo un giocatore disconnesso.',
      );
    }

    const difficulty = this.state.settings.botDifficulty;
    target.isBot = true;
    target.connected = true;
    target.replacedByBot = true;
    target.botDifficulty = difficulty;
    target.consecutiveDisconnectedTimeouts = 0;
    this.state.readyHumanIds = this.state.readyHumanIds.filter((id) => id !== targetPlayerId);
    this.state.gameState = replacePlayerWithBot(this.state.gameState, targetPlayerId, difficulty);

    const notices: RoomNotice[] = [
      this.createNotice(`${target.name} è stato sostituito da un bot.`, 'warning'),
    ];

    const game = this.state.gameState;
    if (game.phase === 'ROUND_SUMMARY') {
      this.tryAdvanceRoundIfReady(notices);
    } else if (this.getCurrentActingPlayerId() === targetPlayerId) {
      this.scheduleNextTask();
    }

    return { broadcast: true, notices };
  }

  public handleReturnToLobby(senderId: string): ControllerResult {
    const game = this.state.gameState;
    if (this.state.status !== 'PLAYING' || !game || game.phase !== 'GAME_OVER') {
      return errorResult('INVALID_STATE', 'Puoi tornare in lobby solo a fine partita.');
    }
    if (this.state.hostId !== senderId) {
      return errorResult('NOT_HOST', "Solo l'host può riportare il tavolo in lobby.");
    }

    // Remove substitute bots created from disconnected/left humans,
    // drop external spectators who disconnected before the match ended,
    // and promote connected external spectators to regular lobby players.
    this.state.members = this.state.members
      .filter((m) => !m.replacedByBot && !(m.isSpectator && !m.connected))
      .map((m) => {
        const next: InternalMember = { ...m, consecutiveDisconnectedTimeouts: 0 };
        delete next.isSpectator;
        delete next.disconnectedAtMs;
        return next;
      });

    // If promoted spectators + original bots exceed MAX_PLAYERS, remove excess bots from the end
    let replacedBotsCount = 0;
    while (this.state.members.length > MAX_PLAYERS) {
      let lastBotIdx = -1;
      for (let i = this.state.members.length - 1; i >= 0; i -= 1) {
        if (this.state.members[i].isBot) {
          lastBotIdx = i;
          break;
        }
      }
      if (lastBotIdx === -1) break;
      this.state.members.splice(lastBotIdx, 1);
      replacedBotsCount += 1;
    }

    this.state.status = 'LOBBY';
    this.state.gameState = null;
    this.state.readyHumanIds = [];
    this.state.scheduledTask = null;
    this.state.activeHumanTurn = null;

    const notices: RoomNotice[] = [
      this.createNotice('Tutti tornati in lobby per una nuova partita!', 'info'),
    ];
    if (replacedBotsCount > 0) {
      notices.push(
        this.createNotice(
          replacedBotsCount === 1
            ? '1 bot ha lasciato il posto a un nuovo giocatore.'
            : `${replacedBotsCount} bot hanno lasciato il posto ai nuovi giocatori.`,
          'info',
        ),
      );
    }
    this.transferHostIfNeeded(notices);
    this.scheduleNextTask();

    return { broadcast: true, notices };
  }

  public handleChatSend(senderId: string, rawText: unknown): ControllerResult {
    if (!this.state.initialized) {
      return emptyResult();
    }

    const member = this.findMember(senderId);
    if (!member || member.isBot) {
      return emptyResult();
    }

    if (typeof rawText !== 'string') {
      return emptyResult();
    }

    const text = sanitizeChatText(rawText);
    if (text.length === 0) {
      return emptyResult();
    }

    const nowMs = this.now();
    const rateMap = this.state.chatRateLimitByPlayer ?? (this.state.chatRateLimitByPlayer = {});
    const recent = (rateMap[senderId] ?? []).filter(
      (ts) => nowMs - ts < CHAT_RATE_LIMIT_WINDOW_MS,
    );
    if (recent.length >= CHAT_RATE_LIMIT_MAX_MESSAGES) {
      rateMap[senderId] = recent;
      return errorResult(
        'CHAT_RATE_LIMITED',
        'Stai inviando troppi messaggi. Attendi qualche secondo.',
      );
    }
    recent.push(nowMs);
    rateMap[senderId] = recent;

    const gamePlayer =
      this.state.status === 'PLAYING' && this.state.gameState
        ? this.state.gameState.players.find((p) => p.id === senderId)
        : undefined;
    const isSpectator = Boolean(member.isSpectator || gamePlayer?.eliminated);

    const nextSeq = this.state.nextChatSeq ?? 1;
    this.state.nextChatSeq = nextSeq + 1;

    const chatMessage: ChatMessage = {
      id: `c_${nextSeq}`,
      senderId: member.id,
      senderName: member.name,
      text,
      timestamp: nowMs,
      isSpectator,
    };

    const history = this.state.chatHistory ?? (this.state.chatHistory = []);
    history.push(chatMessage);
    if (history.length > CHAT_HISTORY_LIMIT) {
      this.state.chatHistory = history.slice(-CHAT_HISTORY_LIMIT);
    }

    return {
      broadcast: false,
      notices: [],
      chatMessage,
    };
  }

  /**
   * Executes the currently due scheduled server task (dealing, bot move, turn timeout,
   * blind reveal, trick auto-advance, or round summary safety timer) and immediately
   * arms the next task in the chain.
   */
  public handleAlarm(options: { allowEarlyMs?: number } = {}): ControllerResult {
    const task = this.state.scheduledTask;
    if (!task || !this.state.initialized) {
      this.state.scheduledTask = null;
      return emptyResult();
    }

    const tolerance = options.allowEarlyMs ?? 0;
    if (this.now() + tolerance < task.dueAtMs) {
      return emptyResult();
    }

    const prunedSpectators = this.pruneExpiredDisconnectedSpectators(this.now() + tolerance);

    if (task.kind === 'spectator_disconnect_cleanup') {
      this.state.scheduledTask = null;
      if (!this.hasAnyHumanMember()) {
        this.state = createEmptyRoomState(this.state.roomCode);
        return {
          broadcast: false,
          notices: [],
          shouldClearStorage: true,
        };
      }
      this.scheduleNextTask();
      return { broadcast: prunedSpectators, notices: [] };
    }

    if (task.kind === 'abandoned_cleanup') {
      this.state.scheduledTask = null;
      if (this.getConnectedHumanCount() === 0) {
        this.state = createEmptyRoomState(this.state.roomCode);
        return {
          broadcast: false,
          notices: [],
          shouldClearStorage: true,
        };
      }
      this.scheduleNextTask();
      return emptyResult();
    }

    const game = this.state.gameState;
    if (this.state.status !== 'PLAYING' || !game) {
      this.state.scheduledTask = null;
      return emptyResult();
    }

    this.state.scheduledTask = null;
    const notices: RoomNotice[] = [];

    switch (task.kind) {
      case 'dealing': {
        if (game.phase === 'DEALING') {
          this.state.gameState = applyAction(game, { type: 'FINISH_DEALING' }, this.rng);
        }
        break;
      }

      case 'blind_reveal': {
        if (game.phase === 'BLIND_REVEAL') {
          this.state.gameState = applyAction(game, { type: 'RESOLVE_BLIND_REVEAL' }, this.rng);
        }
        break;
      }

      case 'trick_advance': {
        if (game.phase === 'TRICK_RESULT') {
          this.state.gameState = applyAction(game, { type: 'ADVANCE_AFTER_TRICK' }, this.rng);
          if (this.state.gameState.phase === 'GAME_OVER') {
            this.state.readyHumanIds = [];
            notices.push(this.createNotice('Partita terminata!', 'info'));
          }
        }
        break;
      }

      case 'round_summary_timeout': {
        if (game.phase === 'ROUND_SUMMARY') {
          this.state.readyHumanIds = [];
          this.state.gameState = applyAction(game, { type: 'ADVANCE_AFTER_ROUND' }, this.rng);
          if (this.state.gameState.phase === 'GAME_OVER') {
            notices.push(this.createNotice('Partita terminata!', 'info'));
          }
        }
        break;
      }

      case 'bot_turn': {
        const targetId = task.actingPlayerId;
        if (targetId) {
          const action = getBotAction(game, targetId, this.rng);
          if (action) {
            this.state.gameState = applyAction(game, action, this.rng);
          }
        }
        break;
      }

      case 'turn_timeout': {
        const targetId = task.actingPlayerId;
        const currentActingId = this.getCurrentActingPlayerId();
        if (targetId && currentActingId === targetId) {
          const action = getSuggestedAction(
            game,
            targetId,
            this.state.settings.botDifficulty,
            this.rng,
          );
          if (action) {
            const player = game.players.find((p) => p.id === targetId);
            const member = this.findMember(targetId);
            this.state.gameState = applyAction(game, action, this.rng);

            if (member && !member.isBot && !member.connected) {
              const missed = (member.consecutiveDisconnectedTimeouts ?? 0) + 1;
              member.consecutiveDisconnectedTimeouts = missed;

              if (missed >= DISCONNECTED_AUTO_BOT_THRESHOLD) {
                const difficulty = this.state.settings.botDifficulty;
                member.isBot = true;
                member.connected = true;
                member.replacedByBot = true;
                member.botDifficulty = difficulty;
                // Keep member.sessionToken intact so they can reclaim their seat if they reconnect
                this.state.gameState = replacePlayerWithBot(
                  this.state.gameState,
                  targetId,
                  difficulty,
                );
                notices.push(
                  this.createNotice(
                    `${player?.name ?? member.name} ha saltato ${DISCONNECTED_AUTO_BOT_THRESHOLD} turni da disconnesso ed è stato sostituito da un bot.`,
                    'warning',
                  ),
                );
              } else {
                notices.push(
                  this.createNotice(
                    `${player?.name ?? member.name} disconnesso: mossa automatica (${missed}/${DISCONNECTED_AUTO_BOT_THRESHOLD}).`,
                    'timeout',
                  ),
                );
              }
            } else {
              if (member) member.consecutiveDisconnectedTimeouts = 0;
              notices.push(
                this.createNotice(
                  `Tempo scaduto per ${player?.name ?? 'un giocatore'}: mossa automatica eseguita.`,
                  'timeout',
                ),
              );
            }
          }
        }
        break;
      }
    }

    this.scheduleNextTask();
    return { broadcast: true, notices };
  }

  /**
   * Produces a sanitized, anti-cheat snapshot tailored strictly to `playerId`.
   * Never leaks `sessionToken` or hidden cards.
   */
  public getSnapshotForPlayer(playerId: string): RoomSnapshot | null {
    const self = this.findMember(playerId);
    if (!self) return null;

    const readySet = new Set(this.state.readyHumanIds);
    const members: RoomMember[] = this.state.members.map((m) => ({
      id: m.id,
      name: m.name,
      isBot: m.isBot,
      ...(m.botDifficulty ? { botDifficulty: m.botDifficulty } : {}),
      connected: m.connected,
      isHost: this.state.hostId === m.id,
      ...(m.isSpectator ? { isSpectator: true } : {}),
      ...(m.replacedByBot ? { replacedByBot: true } : {}),
      readyForNextRound: readySet.has(m.id),
    }));

    const task = this.state.scheduledTask;
    const gameView = this.state.gameState ? getPlayerView(this.state.gameState, playerId) : null;

    return {
      roomCode: this.state.roomCode,
      lobbyName: this.state.lobbyName,
      visibility: this.state.visibility,
      listed: resolveLobbyListed(this.state.visibility, this.state.listed),
      status: this.state.status,
      hostId: this.state.hostId,
      yourPlayerId: playerId,
      settings: cloneSettings(this.state.settings),
      members,
      gameView,
      chatHistory: (this.state.chatHistory ?? []).map((m) => ({ ...m })),
      serverNowMs: this.now(),
      turnDeadlineMs: task?.kind === 'turn_timeout' ? task.dueAtMs : null,
      turnTotalMs: task?.kind === 'turn_timeout' ? task.durationMs : null,
      trickAdvanceDeadlineMs: task?.kind === 'trick_advance' ? task.dueAtMs : null,
      trickAdvanceTotalMs: task?.kind === 'trick_advance' ? task.durationMs : null,
      roundSummaryDeadlineMs: task?.kind === 'round_summary_timeout' ? task.dueAtMs : null,
      roundSummaryTotalMs: task?.kind === 'round_summary_timeout' ? task.durationMs : null,
      readyHumanIds: [...this.state.readyHumanIds],
      requiredReadyHumanIds: this.getRequiredReadyHumanIds(),
    };
  }
}
