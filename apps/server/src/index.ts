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
  type ServerMessage,
} from '@scommessata/engine';
import {
  RoomController,
  type ControllerResult,
  type RoomInternalState,
} from './roomController.js';

export interface Env {
  ScommessataRoom: DurableObjectNamespace<ScommessataRoom>;
}

interface ConnState {
  playerId?: string;
}

const STORAGE_KEY = 'room_state';
const ALARM_EARLY_TOLERANCE_MS = 50;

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
 * Authoritative Cloudflare Durable Object managing a single private Scommessata room.
 * Uses SQLite-backed Durable Objects (`new_sqlite_classes` in wrangler.jsonc) for Free Tier support.
 */
export class ScommessataRoom extends Server<Env> {
  static options = {
    hibernate: true,
  };

  private controller!: RoomController;

  /**
   * Resolves the room code safely across all DO wake-up paths.
   * Crucially, when waking from hibernation via `alarm()`, partyserver has NOT yet
   * populated `this.#_name` during `onStart()`, so reading `this.name` directly throws.
   * We prefer persisted `saved.roomCode` and hibernated WebSocket metadata first.
   */
  private safeGetRoomCode(saved?: RoomInternalState | null): string {
    if (saved?.roomCode) {
      return normalizeRoomCode(saved.roomCode);
    }
    for (const conn of this.getConnections<ConnState>()) {
      if (conn.server) {
        return normalizeRoomCode(conn.server);
      }
    }
    try {
      return normalizeRoomCode(this.name);
    } catch {
      return '';
    }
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
      }

      // Ensure a pending scheduled task always has an armed DO alarm (never runs handleAlarm
      // inside onStart so it cannot race with onMessage or double-fire with onAlarm).
      const nextAlarmMs = this.controller.getNextAlarmMs();
      if (nextAlarmMs !== null) {
        const existingAlarm = await this.ctx.storage.getAlarm();
        if (existingAlarm === null) {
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

      const result = this.controller.handleJoin({
        sessionToken: msg.sessionToken,
        nickname: msg.nickname,
        intent: msg.intent,
      });

      if (result.error || !result.joinedPlayerId) {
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

    let result: ControllerResult;
    switch (msg.type) {
      case 'update_settings':
        result = this.controller.handleUpdateSettings(playerId, msg.settings ?? {});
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
      case 'leave_room':
        result = this.controller.handleLeave(playerId);
        connection.setState({});
        break;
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
      !result.shouldClearStorage
    ) {
      return;
    }

    await this.persistAndSyncAlarm(result.shouldClearStorage);
    this.broadcastResult(result);
  }

  override async onClose(connection: Connection<ConnState>): Promise<void> {
    const playerId = connection.state?.playerId;
    if (!playerId) return;

    if (this.hasOtherConnectionForPlayer(playerId, connection.id)) {
      return;
    }

    const result = this.controller.handleDisconnect(playerId);
    if (!result.broadcast && result.notices.length === 0) return;

    await this.persistAndSyncAlarm(result.shouldClearStorage);
    this.broadcastResult(result);
  }

  override async onAlarm(): Promise<void> {
    if (!this.controller.isInitialized()) return;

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

    const result = this.controller.handleAlarm({ allowEarlyMs: ALARM_EARLY_TOLERANCE_MS });
    await this.persistAndSyncAlarm(result.shouldClearStorage);
    this.broadcastResult(result);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/health') {
      return new Response(
        JSON.stringify({ ok: true, service: 'scommessata-server' }),
        {
          headers: {
            'content-type': 'application/json',
            'access-control-allow-origin': '*',
          },
        },
      );
    }

    const partyResponse = await routePartykitRequest(request, env, { cors: true });
    if (partyResponse) return partyResponse;

    return new Response('Not Found', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
