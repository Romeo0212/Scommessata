import {
  routePartykitRequest,
  Server,
  type Connection,
  type ConnectionContext,
  type WSMessage,
} from 'partyserver';
import {
  normalizeRoomCode,
  type ClientMessage,
  type RoomErrorCode,
  type ServerMessage,
} from '@scommessata/engine';
import {
  LOBBY_DIRECTORY_SINGLETON_NAME,
  LobbyDirectory,
} from './lobbyDirectory.js';
import {
  MAX_PLAYERS,
  RoomController,
  type ControllerResult,
  type RoomDirectoryMetadata,
  type RoomInternalState,
} from './roomController.js';

export { LobbyDirectory };

export interface Env {
  ScommessataRoom: DurableObjectNamespace<ScommessataRoom>;
  LobbyDirectory: DurableObjectNamespace<LobbyDirectory>;
}

interface ConnState {
  playerId?: string;
}

const STORAGE_KEY = 'room_state';
const ALARM_EARLY_TOLERANCE_MS = 50;
const DIRECTORY_HEARTBEAT_INTERVAL_MS = 5 * 60 * 1_000;

const CORS_HEADERS: Record<string, string> = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, HEAD, OPTIONS',
  'access-control-allow-headers': 'content-type, authorization, *',
  'access-control-max-age': '86400',
};

function getLobbyDirectoryStub(env: Env): DurableObjectStub<LobbyDirectory> {
  return env.LobbyDirectory.get(
    env.LobbyDirectory.idFromName(LOBBY_DIRECTORY_SINGLETON_NAME),
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...CORS_HEADERS,
    },
  });
}

function directoryMetadataSignature(meta: RoomDirectoryMetadata): string {
  return `${meta.status}|${meta.humanCount}|${meta.botCount}|${meta.hostName}|${meta.name}|${meta.visibility}|${meta.listed}`;
}

function parseClientMessage(raw: WSMessage): ClientMessage | null {
  if (typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const obj = parsed as Record<string, unknown>;
    if (typeof obj.type !== 'string') return null;
    return obj as unknown as ClientMessage;
  } catch {
    return null;
  }
}

function sendJson(connection: Connection, message: ServerMessage): void {
  try {
    connection.send(JSON.stringify(message));
  } catch {
    // Socket may have already closed
  }
}

/**
 * Authoritative Cloudflare Durable Object managing a single Scommessata room
 * (public or private) and synchronizing its lifecycle with `LobbyDirectory`.
 * Uses SQLite-backed Durable Objects (`new_sqlite_classes` in wrangler.jsonc) for Free Tier support.
 */
export class ScommessataRoom extends Server<Env> {
  static options = {
    hibernate: true,
  };

  private controller!: RoomController;
  private knownRoomCode = '';
  private lastDirectorySyncAt = 0;
  private lastDirectorySignature = '';
  private creatingRoom = false;

  /**
   * Resolves the room code safely across all DO wake-up paths.
   * Crucially, when waking from hibernation via `alarm()`, partyserver has NOT yet
   * populated `this.#_name` during `onStart()` / `onAlarm()`, so reading `this.name`
   * directly throws. We prefer persisted `saved.roomCode`, the active controller's
   * room code, cached `knownRoomCode`, and hibernated WebSocket metadata first.
   */
  private safeGetRoomCode(saved?: RoomInternalState | null): string {
    if (saved?.roomCode) {
      const normalized = normalizeRoomCode(saved.roomCode);
      if (normalized) this.knownRoomCode = normalized;
      return normalized;
    }
    const controllerCode = this.controller?.getState().roomCode;
    if (controllerCode) {
      const normalized = normalizeRoomCode(controllerCode);
      if (normalized) this.knownRoomCode = normalized;
      return normalized;
    }
    if (this.knownRoomCode) {
      return this.knownRoomCode;
    }
    for (const conn of this.getConnections<ConnState>()) {
      if (conn.server) {
        const normalized = normalizeRoomCode(conn.server);
        if (normalized) this.knownRoomCode = normalized;
        return normalized;
      }
    }
    try {
      const normalized = normalizeRoomCode(this.name);
      if (normalized) this.knownRoomCode = normalized;
      return normalized;
    } catch {
      return '';
    }
  }

  /**
   * Lightweight RPC used by `/api/lobbies/verify-code` to verify that a listed
   * room still exists in Durable Object storage (auto-healing stale directory entries).
   */
  public async getRoomExistence(): Promise<{ exists: boolean; status?: 'LOBBY' | 'PLAYING' }> {
    if (this.controller) {
      return this.controller.isInitialized()
        ? { exists: true, status: this.controller.getState().status }
        : { exists: false };
    }
    const saved = await this.ctx.storage.get<RoomInternalState>(STORAGE_KEY);
    if (!saved?.initialized) {
      return { exists: false };
    }
    return { exists: true, status: saved.status };
  }

  private getConnectedPlayerIds(): Set<string> {
    const ids = new Set<string>();
    for (const conn of this.getConnections<ConnState>()) {
      const pid = conn.state?.playerId;
      if (pid) ids.add(pid);
    }
    return ids;
  }

  private hasOtherConnectionForPlayer(playerId: string, excludedConnId: string): boolean {
    for (const conn of this.getConnections<ConnState>()) {
      if (conn.id !== excludedConnId && conn.state?.playerId === playerId) {
        return true;
      }
    }
    return false;
  }

  private closeSupersededConnections(playerId: string, currentConnId: string): void {
    for (const conn of this.getConnections<ConnState>()) {
      if (conn.id !== currentConnId && conn.state?.playerId === playerId) {
        try {
          conn.close(4000, 'Superseded');
        } catch {
          // Ignore close errors on stale socket
        }
      }
    }
  }

  private kickPlayerConnections(playerId: string, reason: string): void {
    for (const conn of this.getConnections<ConnState>()) {
      if (conn.state?.playerId === playerId) {
        sendJson(conn, { type: 'kicked', reason });
        conn.setState({});
        try {
          conn.close(4001, 'Kicked');
        } catch {
          // Ignore close errors on stale socket
        }
      }
    }
  }

  private async persistAndSyncAlarm(shouldClearStorage = false): Promise<void> {
    if (shouldClearStorage || !this.controller.isInitialized()) {
      await this.ctx.storage.delete(STORAGE_KEY);
      await this.ctx.storage.deleteAlarm();
      return;
    }

    await this.ctx.storage.put(STORAGE_KEY, this.controller.getState());
    const nextAlarmMs = this.controller.getNextAlarmMs();
    if (nextAlarmMs !== null) {
      await this.ctx.storage.setAlarm(nextAlarmMs);
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private async syncDirectory(options?: {
    force?: boolean;
    unregister?: boolean;
    roomCodeOverride?: string;
  }): Promise<void> {
    if (!this.env.LobbyDirectory) return;

    const directory = getLobbyDirectoryStub(this.env);
    if (options?.unregister || !this.controller.isInitialized()) {
      const code = normalizeRoomCode(options?.roomCodeOverride || this.safeGetRoomCode());
      this.lastDirectorySignature = '';
      this.lastDirectorySyncAt = 0;
      if (!code) return;
      try {
        await directory.unregisterLobby(code);
      } catch (err) {
        console.error('Failed to unregister lobby from directory:', err);
      }
      return;
    }

    const meta = this.controller.getDirectoryMetadata();
    if (!meta) return;

    const sig = directoryMetadataSignature(meta);
    const nowMs = Date.now();
    if (
      !options?.force &&
      sig === this.lastDirectorySignature &&
      nowMs - this.lastDirectorySyncAt < DIRECTORY_HEARTBEAT_INTERVAL_MS
    ) {
      return;
    }

    try {
      await directory.upsertLobby(meta);
      this.lastDirectorySignature = sig;
      this.lastDirectorySyncAt = nowMs;
    } catch (err) {
      console.error('Failed to sync lobby with directory:', err);
    }
  }

  private broadcastResult(result: ControllerResult): void {
    if (result.broadcast) {
      for (const conn of this.getConnections<ConnState>()) {
        const pid = conn.state?.playerId;
        if (!pid) continue;
        const snapshot = this.controller.getSnapshotForPlayer(pid);
        if (snapshot) {
          sendJson(conn, { type: 'room_state', snapshot });
        }
      }
    }

    if (result.notices.length > 0) {
      for (const conn of this.getConnections<ConnState>()) {
        if (!conn.state?.playerId) continue;
        for (const notice of result.notices) {
          sendJson(conn, { type: 'notice', notice });
        }
      }
    }

    if (result.chatMessage) {
      for (const conn of this.getConnections<ConnState>()) {
        if (!conn.state?.playerId) continue;
        sendJson(conn, { type: 'chat_message', message: result.chatMessage });
      }
    }
  }

  override async onStart(): Promise<void> {
    const saved = await this.ctx.storage.get<RoomInternalState>(STORAGE_KEY);
    this.controller = new RoomController(this.safeGetRoomCode(saved), saved ?? null);

    if (this.controller.isInitialized()) {
      const changed = this.controller.reconcileConnectedPlayers(this.getConnectedPlayerIds());
      if (changed) {
        await this.ctx.storage.put(STORAGE_KEY, this.controller.getState());
        this.broadcastResult({ broadcast: true, notices: [] });
        this.ctx.waitUntil(this.syncDirectory());
      }

      // Ensure a pending scheduled task always has an armed DO alarm (never runs handleAlarm
      // inside onStart so it cannot race with onMessage or double-fire with onAlarm).
      const nextAlarmMs = this.controller.getNextAlarmMs();
      if (nextAlarmMs !== null) {
        const existingAlarm = await this.ctx.storage.getAlarm();
        if (existingAlarm === null || (changed && existingAlarm > nextAlarmMs)) {
          await this.ctx.storage.setAlarm(Math.max(Date.now(), nextAlarmMs));
        }
      }
    }
  }

  override onConnect(connection: Connection<ConnState>, _ctx: ConnectionContext): void {
    connection.setState({});
    this.controller.ensureRoomCode(this.safeGetRoomCode());
  }

  override async onMessage(connection: Connection<ConnState>, rawMessage: WSMessage): Promise<void> {
    const msg = parseClientMessage(rawMessage);
    if (!msg) {
      sendJson(connection, {
        type: 'error',
        code: 'INVALID_MESSAGE',
        message: 'Messaggio non valido o malformato.',
      });
      return;
    }

    this.controller.ensureRoomCode(this.safeGetRoomCode());

    if (msg.type === 'join') {
      if (typeof msg.sessionToken !== 'string' || typeof msg.nickname !== 'string') {
        sendJson(connection, {
          type: 'error',
          code: 'INVALID_MESSAGE',
          message: 'Dati di ingresso mancanti.',
        });
        return;
      }

      const clientId = typeof msg.clientId === 'string' ? msg.clientId : undefined;
      const joinMode =
        msg.joinMode === 'public_list' || msg.joinMode === 'code' ? msg.joinMode : undefined;

      const isExistingSession = this.controller.hasSessionToken(msg.sessionToken);
      const isCreatingNewRoom =
        !this.controller.isInitialized() && !isExistingSession && msg.intent !== 'join';

      if (isCreatingNewRoom) {
        if (this.creatingRoom) {
          sendJson(connection, {
            type: 'error',
            code: 'INVALID_STATE',
            message: 'Creazione della lobby già in corso, riprova tra un istante.',
          });
          return;
        }

        const prepared = this.controller.prepareCreateMetadata({
          sessionToken: msg.sessionToken,
          nickname: msg.nickname,
          lobbyName: msg.lobbyName,
          visibility: msg.visibility,
          listed: msg.listed,
        });
        if (!prepared.ok) {
          sendJson(connection, {
            type: 'error',
            code: prepared.code,
            message: prepared.message,
          });
          return;
        }

        this.creatingRoom = true;
        try {
          if (this.env.LobbyDirectory) {
            let regResult:
              | { ok: true }
              | { ok: false; code: RoomErrorCode; message: string };
            try {
              regResult = await getLobbyDirectoryStub(this.env).registerLobby({
                roomCode: prepared.roomCode,
                name: prepared.name,
                visibility: prepared.visibility,
                listed: prepared.listed,
                status: 'waiting',
                humanCount: 1,
                botCount: 0,
                maxPlayers: MAX_PLAYERS,
                hostName: prepared.hostName,
                createdAt: prepared.createdAt,
              });
            } catch (err) {
              console.error('Failed to register lobby in directory:', err);
              sendJson(connection, {
                type: 'error',
                code: 'INVALID_STATE',
                message: 'Impossibile registrare la lobby al momento. Riprova.',
              });
              return;
            }

            if (!regResult.ok) {
              sendJson(connection, {
                type: 'error',
                code: regResult.code,
                message: regResult.message,
              });
              return;
            }
          }

          if (this.controller.isInitialized()) {
            sendJson(connection, {
              type: 'error',
              code: 'INVALID_STATE',
              message: 'Esiste già una stanza con questo codice. Riprova a creare la lobby.',
            });
            return;
          }

          const result = this.controller.handleJoin({
            sessionToken: msg.sessionToken,
            nickname: msg.nickname,
            clientId,
            joinMode,
            intent: msg.intent,
            lobbyName: prepared.name,
            visibility: prepared.visibility,
            listed: prepared.listed,
          });

          if (result.error || !result.joinedPlayerId) {
            await this.syncDirectory({
              unregister: true,
              roomCodeOverride: prepared.roomCode,
            });
            sendJson(connection, {
              type: 'error',
              code: result.error?.code ?? 'INVALID_ACTION',
              message: result.error?.message ?? 'Impossibile creare la stanza.',
            });
            return;
          }

          const meta = this.controller.getDirectoryMetadata();
          if (meta) {
            this.lastDirectorySignature = directoryMetadataSignature(meta);
            this.lastDirectorySyncAt = Date.now();
          }

          connection.setState({ playerId: result.joinedPlayerId });
          await this.persistAndSyncAlarm(result.shouldClearStorage);
          this.broadcastResult(result);
          return;
        } finally {
          this.creatingRoom = false;
        }
      }

      const result = this.controller.handleJoin({
        sessionToken: msg.sessionToken,
        nickname: msg.nickname,
        clientId,
        joinMode,
        intent: msg.intent,
        lobbyName: msg.lobbyName,
        visibility: msg.visibility,
        listed: msg.listed,
      });

      if (result.error || !result.joinedPlayerId) {
        if (result.error?.code === 'ROOM_NOT_FOUND') {
          await this.syncDirectory({
            unregister: true,
            roomCodeOverride: this.safeGetRoomCode(),
          });
        }
        sendJson(connection, {
          type: 'error',
          code: result.error?.code ?? 'INVALID_ACTION',
          message: result.error?.message ?? 'Impossibile entrare nella stanza.',
        });
        return;
      }

      connection.setState({ playerId: result.joinedPlayerId });
      if (result.supersededPlayerId) {
        this.closeSupersededConnections(result.supersededPlayerId, connection.id);
      }

      await this.persistAndSyncAlarm(result.shouldClearStorage);
      await this.syncDirectory();
      this.broadcastResult(result);
      return;
    }

    const playerId = connection.state?.playerId;
    if (!playerId) {
      sendJson(connection, {
        type: 'error',
        code: 'INVALID_STATE',
        message: 'Devi prima entrare nella stanza.',
      });
      return;
    }

    const roomCodeBefore = this.safeGetRoomCode();
    let result: ControllerResult;
    switch (msg.type) {
      case 'update_settings':
        result = this.controller.handleUpdateSettings(playerId, msg.settings ?? {});
        break;
      case 'update_lobby_visibility':
        result = this.controller.handleUpdateLobbyVisibility(playerId, {
          visibility: msg.visibility,
          listed: msg.listed,
        });
        break;
      case 'add_bot':
        result = this.controller.handleAddBot(playerId);
        break;
      case 'set_bot_difficulty':
        if (typeof msg.botId !== 'string') {
          sendJson(connection, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'ID bot mancante.',
          });
          return;
        }
        result = this.controller.handleSetBotDifficulty(playerId, msg.botId, msg.difficulty);
        break;
      case 'remove_bot':
        if (typeof msg.botId !== 'string') {
          sendJson(connection, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'ID bot mancante.',
          });
          return;
        }
        result = this.controller.handleRemoveBot(playerId, msg.botId);
        break;
      case 'remove_disconnected':
        if (typeof msg.playerId !== 'string') {
          sendJson(connection, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'ID giocatore mancante.',
          });
          return;
        }
        result = this.controller.handleRemoveDisconnected(playerId, msg.playerId);
        break;
      case 'kick_player':
        if (typeof msg.targetPlayerId !== 'string') {
          sendJson(connection, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'ID giocatore mancante.',
          });
          return;
        }
        result = this.controller.handleKickPlayer(playerId, msg.targetPlayerId);
        break;
      case 'start_game':
        result = this.controller.handleStartGame(playerId);
        break;
      case 'submit_bid':
        result = this.controller.handleSubmitBid(playerId, msg.bid);
        break;
      case 'play_card':
        if (typeof msg.cardId !== 'string') {
          sendJson(connection, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'Carta mancante.',
          });
          return;
        }
        result = this.controller.handlePlayCard(playerId, msg.cardId, msg.aceChoice);
        break;
      case 'choose_blind_ace':
        result = this.controller.handleChooseBlindAce(playerId, msg.aceChoice);
        break;
      case 'advance_after_trick':
        result = this.controller.handleAdvanceAfterTrick(playerId);
        break;
      case 'ready_next_round':
        result = this.controller.handleReadyNextRound(playerId);
        break;
      case 'replace_disconnected_with_bot':
        if (typeof msg.playerId !== 'string') {
          sendJson(connection, {
            type: 'error',
            code: 'INVALID_MESSAGE',
            message: 'ID giocatore mancante.',
          });
          return;
        }
        result = this.controller.handleReplaceDisconnectedWithBot(playerId, msg.playerId);
        break;
      case 'return_to_lobby':
        result = this.controller.handleReturnToLobby(playerId);
        break;
      case 'leave_room': {
        const nextHostId = typeof msg.nextHostId === 'string' ? msg.nextHostId : undefined;
        result = this.controller.handleLeave(playerId, nextHostId);
        connection.setState({});
        break;
      }
      case 'chat_send':
        if (typeof msg.text !== 'string') {
          return;
        }
        result = this.controller.handleChatSend(playerId, msg.text);
        break;
      default:
        sendJson(connection, {
          type: 'error',
          code: 'INVALID_MESSAGE',
          message: 'Azione non riconosciuta.',
        });
        return;
    }

    if (result.error) {
      sendJson(connection, {
        type: 'error',
        code: result.error.code,
        message: result.error.message,
      });
      return;
    }

    if (
      !result.broadcast &&
      result.notices.length === 0 &&
      !result.chatMessage &&
      !result.kickedPlayer &&
      !result.shouldClearStorage
    ) {
      return;
    }

    await this.persistAndSyncAlarm(result.shouldClearStorage);
    await this.syncDirectory({
      unregister: Boolean(result.shouldClearStorage),
      roomCodeOverride: roomCodeBefore,
    });
    if (result.kickedPlayer) {
      this.kickPlayerConnections(result.kickedPlayer.playerId, result.kickedPlayer.reason);
    }
    this.broadcastResult(result);
  }

  override async onClose(connection: Connection<ConnState>): Promise<void> {
    const playerId = connection.state?.playerId;
    if (!playerId) return;

    if (this.hasOtherConnectionForPlayer(playerId, connection.id)) {
      return;
    }

    const roomCodeBefore = this.safeGetRoomCode();
    const result = this.controller.handleDisconnect(playerId);
    if (!result.broadcast && result.notices.length === 0 && !result.shouldClearStorage) return;

    await this.persistAndSyncAlarm(result.shouldClearStorage);
    await this.syncDirectory({
      unregister: Boolean(result.shouldClearStorage),
      roomCodeOverride: roomCodeBefore,
    });
    this.broadcastResult(result);
  }

  override async onAlarm(): Promise<void> {
    if (!this.controller.isInitialized()) {
      await this.ctx.storage.deleteAlarm();
      const staleCode = this.safeGetRoomCode();
      if (staleCode) {
        await this.syncDirectory({ unregister: true, roomCodeOverride: staleCode });
      }
      return;
    }

    const dueAt = this.controller.getNextAlarmMs();
    if (dueAt === null) {
      await this.ctx.storage.deleteAlarm();
      return;
    }

    // If woken slightly early beyond small clock jitter, re-arm accurately
    if (Date.now() + ALARM_EARLY_TOLERANCE_MS < dueAt) {
      await this.ctx.storage.setAlarm(dueAt);
      return;
    }

    const roomCodeBefore = this.safeGetRoomCode();
    const result = this.controller.handleAlarm({ allowEarlyMs: ALARM_EARLY_TOLERANCE_MS });
    await this.persistAndSyncAlarm(result.shouldClearStorage);
    await this.syncDirectory({
      unregister: Boolean(result.shouldClearStorage),
      roomCodeOverride: roomCodeBefore,
    });
    this.broadcastResult(result);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (
      request.method === 'OPTIONS' &&
      (url.pathname === '/health' || url.pathname.startsWith('/api/'))
    ) {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (url.pathname === '/health') {
      return jsonResponse({ ok: true, service: 'scommessata-server' });
    }

    if (url.pathname === '/api/lobbies' && request.method === 'GET') {
      const data = await getLobbyDirectoryStub(env).listLobbies();
      return jsonResponse(data, 200);
    }

    if (url.pathname === '/api/lobbies/verify-code' && request.method === 'POST') {
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_MESSAGE' satisfies RoomErrorCode,
            message: 'Richiesta JSON non valida.',
          },
          400,
        );
      }

      const obj = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
      const lobbyId = typeof obj?.lobbyId === 'string' ? obj.lobbyId : '';
      const roomCode = typeof obj?.roomCode === 'string' ? obj.roomCode : '';
      if (!lobbyId || !roomCode) {
        return jsonResponse(
          {
            ok: false,
            code: 'INVALID_MESSAGE' satisfies RoomErrorCode,
            message: 'Inserisci un codice stanza valido.',
          },
          400,
        );
      }

      const verification = await getLobbyDirectoryStub(env).verifyLobbyCode({
        lobbyId,
        roomCode,
      });

      if (verification.ok) {
        const roomStub = env.ScommessataRoom.get(
          env.ScommessataRoom.idFromName(verification.roomCode),
        );
        const roomStatus = await roomStub.getRoomExistence();
        if (!roomStatus.exists) {
          await getLobbyDirectoryStub(env).unregisterLobby(verification.roomCode);
          return jsonResponse(
            {
              ok: false,
              code: 'ROOM_NOT_FOUND' satisfies RoomErrorCode,
              message: 'Questa lobby non è più attiva.',
            },
            404,
          );
        }
        if (roomStatus.status === 'PLAYING') {
          return jsonResponse(
            {
              ok: false,
              code: 'GAME_ALREADY_STARTED' satisfies RoomErrorCode,
              message: 'La partita in questa lobby è già iniziata.',
            },
            409,
          );
        }
        return jsonResponse(verification, 200);
      }

      const status =
        verification.code === 'ROOM_NOT_FOUND'
          ? 404
          : verification.code === 'GAME_ALREADY_STARTED'
            ? 409
            : verification.code === 'WRONG_ROOM_CODE'
              ? 403
              : 400;
      return jsonResponse(verification, status);
    }

    const partyResponse = await routePartykitRequest(request, env, {
      cors: true,
      onBeforeConnect: (_req, lobby) => {
        if (lobby.party !== 'scommessata-room') {
          return new Response('Not Found', { status: 404 });
        }
        return undefined;
      },
      onBeforeRequest: (_req, lobby) => {
        if (lobby.party !== 'scommessata-room') {
          return new Response('Not Found', { status: 404 });
        }
        return undefined;
      },
    });
    if (partyResponse) return partyResponse;

    return new Response('Not Found', { status: 404, headers: CORS_HEADERS });
  },
} satisfies ExportedHandler<Env>;
