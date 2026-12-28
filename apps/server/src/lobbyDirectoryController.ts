import {
  isValidRoomCode,
  normalizeRoomCode,
  resolveLobbyListed,
  validateLobbyName,
  type LobbiesListResponse,
  type LobbyVisibility,
  type PublicLobbyEntry,
  type PublicLobbyStatus,
  type RoomErrorCode,
  type VerifyLobbyCodeResponse,
} from '@scommessata/engine';

export const LOBBY_WAITING_TTL_MS = 30 * 60 * 1000;
export const LOBBY_IN_GAME_TTL_MS = 2 * 60 * 60 * 1000;
export const LOBBY_NAME_TAKEN_MESSAGE =
  'Esiste già una lobby attiva con questo nome, scegline un altro.';

export interface StoredLobbyRecord {
  roomCode: string;
  id: string;
  name: string;
  nameKey: string;
  visibility: LobbyVisibility;
  listed: boolean;
  status: PublicLobbyStatus;
  humanCount: number;
  botCount: number;
  maxPlayers: number;
  hostName: string;
  createdAt: number;
  updatedAt: number;
}

export interface RegisterLobbyInput {
  roomCode: string;
  name: string;
  visibility: LobbyVisibility;
  listed?: boolean;
  status?: PublicLobbyStatus;
  humanCount: number;
  botCount: number;
  maxPlayers: number;
  hostName: string;
  createdAt?: number;
}

export type RegisterLobbyResult =
  | { ok: true; entry: PublicLobbyEntry }
  | { ok: false; code: RoomErrorCode; message: string };

export interface UpsertLobbyInput {
  roomCode: string;
  name: string;
  visibility: LobbyVisibility;
  listed?: boolean;
  status: PublicLobbyStatus;
  humanCount: number;
  botCount: number;
  maxPlayers: number;
  hostName: string;
  createdAt?: number;
}

export type UpsertLobbyResult =
  | { ok: true; entry: PublicLobbyEntry }
  | { ok: false; code: RoomErrorCode; message: string };

export interface LobbyDirectoryStorage {
  getByRoomCode(roomCode: string): StoredLobbyRecord | null;
  getById(id: string): StoredLobbyRecord | null;
  getByNameKey(nameKey: string): StoredLobbyRecord | null;
  listAll(): StoredLobbyRecord[];
  put(record: StoredLobbyRecord): void;
  deleteByRoomCode(roomCode: string): boolean;
  deleteExpired(waitingCutoffMs: number, inGameCutoffMs: number): number;
}

export type SqlScalarValue = ArrayBuffer | string | number | null;

export interface SqlCursorLike<T> {
  toArray(): T[];
}

export interface SqlStorageLike {
  exec<T extends Record<string, SqlScalarValue>>(
    query: string,
    ...bindings: unknown[]
  ): SqlCursorLike<T>;
}

type SqlLobbyRow = {
  room_code: string;
  id: string;
  name: string;
  name_key: string;
  visibility: string;
  listed?: number;
  status: string;
  human_count: number;
  bot_count: number;
  max_players: number;
  host_name: string;
  created_at: number;
  updated_at: number;
};

function rowToRecord(row: SqlLobbyRow): StoredLobbyRecord {
  const visibility: LobbyVisibility = row.visibility === 'public' ? 'public' : 'private';
  return {
    roomCode: row.room_code,
    id: row.id,
    name: row.name,
    nameKey: row.name_key,
    visibility,
    listed: resolveLobbyListed(
      visibility,
      row.listed === undefined ? true : Number(row.listed) !== 0,
    ),
    status: row.status === 'in_game' ? 'in_game' : 'waiting',
    humanCount: Number(row.human_count) || 0,
    botCount: Number(row.bot_count) || 0,
    maxPlayers: Number(row.max_players) || 8,
    hostName: row.host_name,
    createdAt: Number(row.created_at) || 0,
    updatedAt: Number(row.updated_at) || 0,
  };
}

/**
 * Cloudflare Durable Object SQLite-backed storage for LobbyDirectory.
 */
export class SqlLobbyDirectoryStorage implements LobbyDirectoryStorage {
  constructor(private readonly sql: SqlStorageLike) {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS lobbies (
        room_code TEXT PRIMARY KEY,
        id TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL UNIQUE,
        visibility TEXT NOT NULL,
        listed INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL,
        human_count INTEGER NOT NULL,
        bot_count INTEGER NOT NULL,
        max_players INTEGER NOT NULL,
        host_name TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      )
    `);
    const columns = this.sql.exec<{ name: string }>('PRAGMA table_info(lobbies)').toArray();
    if (!columns.some((c) => c.name === 'listed')) {
      this.sql.exec('ALTER TABLE lobbies ADD COLUMN listed INTEGER NOT NULL DEFAULT 1');
    }
    this.sql.exec(`
      CREATE INDEX IF NOT EXISTS idx_lobbies_updated_at ON lobbies (updated_at)
    `);
  }

  getByRoomCode(roomCode: string): StoredLobbyRecord | null {
    const rows = this.sql
      .exec<SqlLobbyRow>('SELECT * FROM lobbies WHERE room_code = ? LIMIT 1', roomCode)
      .toArray();
    return rows.length > 0 ? rowToRecord(rows[0]) : null;
  }

  getById(id: string): StoredLobbyRecord | null {
    const rows = this.sql
      .exec<SqlLobbyRow>('SELECT * FROM lobbies WHERE id = ? LIMIT 1', id)
      .toArray();
    return rows.length > 0 ? rowToRecord(rows[0]) : null;
  }

  getByNameKey(nameKey: string): StoredLobbyRecord | null {
    const rows = this.sql
      .exec<SqlLobbyRow>('SELECT * FROM lobbies WHERE name_key = ? LIMIT 1', nameKey)
      .toArray();
    return rows.length > 0 ? rowToRecord(rows[0]) : null;
  }

  listAll(): StoredLobbyRecord[] {
    const rows = this.sql.exec<SqlLobbyRow>('SELECT * FROM lobbies').toArray();
    return rows.map(rowToRecord);
  }

  put(record: StoredLobbyRecord): void {
    this.sql.exec(
      `INSERT INTO lobbies (
        room_code, id, name, name_key, visibility, listed, status,
        human_count, bot_count, max_players, host_name, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(room_code) DO UPDATE SET
        name = excluded.name,
        name_key = excluded.name_key,
        visibility = excluded.visibility,
        listed = excluded.listed,
        status = excluded.status,
        human_count = excluded.human_count,
        bot_count = excluded.bot_count,
        max_players = excluded.max_players,
        host_name = excluded.host_name,
        updated_at = excluded.updated_at`,
      record.roomCode,
      record.id,
      record.name,
      record.nameKey,
      record.visibility,
      record.listed ? 1 : 0,
      record.status,
      record.humanCount,
      record.botCount,
      record.maxPlayers,
      record.hostName,
      record.createdAt,
      record.updatedAt,
    );
  }

  deleteByRoomCode(roomCode: string): boolean {
    const existing = this.getByRoomCode(roomCode);
    if (!existing) return false;
    this.sql.exec('DELETE FROM lobbies WHERE room_code = ?', roomCode);
    return true;
  }

  deleteExpired(waitingCutoffMs: number, inGameCutoffMs: number): number {
    const rows = this.sql
      .exec<{ count: number }>(
        `SELECT COUNT(*) AS count FROM lobbies
         WHERE (status = 'waiting' AND updated_at <= ?)
            OR (status = 'in_game' AND updated_at <= ?)`,
        waitingCutoffMs,
        inGameCutoffMs,
      )
      .toArray();
    const count = Number(rows[0]?.count ?? 0);
    if (count > 0) {
      this.sql.exec(
        `DELETE FROM lobbies
         WHERE (status = 'waiting' AND updated_at <= ?)
            OR (status = 'in_game' AND updated_at <= ?)`,
        waitingCutoffMs,
        inGameCutoffMs,
      );
    }
    return count;
  }
}

/**
 * In-memory storage backend for deterministic unit tests.
 */
export class InMemoryLobbyDirectoryStorage implements LobbyDirectoryStorage {
  private readonly byRoomCode = new Map<string, StoredLobbyRecord>();

  getByRoomCode(roomCode: string): StoredLobbyRecord | null {
    const rec = this.byRoomCode.get(roomCode);
    return rec ? { ...rec } : null;
  }

  getById(id: string): StoredLobbyRecord | null {
    for (const rec of this.byRoomCode.values()) {
      if (rec.id === id) return { ...rec };
    }
    return null;
  }

  getByNameKey(nameKey: string): StoredLobbyRecord | null {
    for (const rec of this.byRoomCode.values()) {
      if (rec.nameKey === nameKey) return { ...rec };
    }
    return null;
  }

  listAll(): StoredLobbyRecord[] {
    return Array.from(this.byRoomCode.values(), (rec) => ({ ...rec }));
  }

  put(record: StoredLobbyRecord): void {
    const existing = this.byRoomCode.get(record.roomCode);
    if (existing) {
      this.byRoomCode.set(record.roomCode, {
        ...record,
        id: existing.id,
        createdAt: existing.createdAt,
      });
    } else {
      this.byRoomCode.set(record.roomCode, { ...record });
    }
  }

  deleteByRoomCode(roomCode: string): boolean {
    return this.byRoomCode.delete(roomCode);
  }

  deleteExpired(waitingCutoffMs: number, inGameCutoffMs: number): number {
    let removed = 0;
    for (const [code, rec] of this.byRoomCode.entries()) {
      const cutoff = rec.status === 'in_game' ? inGameCutoffMs : waitingCutoffMs;
      if (rec.updatedAt <= cutoff) {
        this.byRoomCode.delete(code);
        removed += 1;
      }
    }
    return removed;
  }
}

export function toPublicLobbyEntry(record: StoredLobbyRecord): PublicLobbyEntry {
  const entry: PublicLobbyEntry = {
    id: record.id,
    name: record.name,
    visibility: record.visibility,
    listed: record.listed,
    status: record.status,
    humanCount: record.humanCount,
    botCount: record.botCount,
    maxPlayers: record.maxPlayers,
    hostName: record.hostName,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
  if (record.visibility === 'public') {
    entry.roomCode = record.roomCode;
  }
  return entry;
}

function defaultGenerateOpaqueId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `lob_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  return `lob_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function sanitizeCount(value: number, min = 0, max = 8): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function sanitizeHostName(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 20);
  return cleaned.length > 0 ? cleaned : 'Host';
}

export interface LobbyDirectoryOptions {
  now?: () => number;
  generateId?: () => string;
  waitingTtlMs?: number;
  inGameTtlMs?: number;
}

/**
 * Pure controller backing the singleton `LobbyDirectory` Durable Object.
 * Guarantees case-insensitive lobby name uniqueness, masks private room codes,
 * orders waiting lobbies ahead of in-game ones, and cleans up stale entries via TTL.
 */
export class LobbyDirectoryController {
  private readonly now: () => number;
  private readonly generateId: () => string;
  private readonly waitingTtlMs: number;
  private readonly inGameTtlMs: number;

  constructor(
    private readonly storage: LobbyDirectoryStorage,
    options: LobbyDirectoryOptions = {},
  ) {
    this.now = options.now ?? (() => Date.now());
    this.generateId = options.generateId ?? defaultGenerateOpaqueId;
    this.waitingTtlMs = options.waitingTtlMs ?? LOBBY_WAITING_TTL_MS;
    this.inGameTtlMs = options.inGameTtlMs ?? LOBBY_IN_GAME_TTL_MS;
  }

  private getRecordExpiryMs(record: StoredLobbyRecord): number {
    const ttl = record.status === 'in_game' ? this.inGameTtlMs : this.waitingTtlMs;
    return record.updatedAt + ttl;
  }

  public pruneExpired(): { removedCount: number; nextExpiryMs: number | null } {
    const nowMs = this.now();
    const removedCount = this.storage.deleteExpired(
      nowMs - this.waitingTtlMs,
      nowMs - this.inGameTtlMs,
    );
    return {
      removedCount,
      nextExpiryMs: this.getNextExpiryMs(),
    };
  }

  public getNextExpiryMs(): number | null {
    const all = this.storage.listAll();
    if (all.length === 0) return null;
    let earliest = Number.POSITIVE_INFINITY;
    for (const rec of all) {
      const expiry = this.getRecordExpiryMs(rec);
      if (expiry < earliest) earliest = expiry;
    }
    return Number.isFinite(earliest) ? earliest : null;
  }

  public registerLobby(input: RegisterLobbyInput): RegisterLobbyResult {
    this.pruneExpired();

    const roomCode = normalizeRoomCode(input.roomCode);
    if (!isValidRoomCode(roomCode)) {
      return {
        ok: false,
        code: 'INVALID_MESSAGE',
        message: 'Codice stanza non valido.',
      };
    }

    if (input.visibility !== 'public' && input.visibility !== 'private') {
      return {
        ok: false,
        code: 'INVALID_MESSAGE',
        message: 'Visibilità lobby non valida.',
      };
    }

    if (input.listed !== undefined && typeof input.listed !== 'boolean') {
      return {
        ok: false,
        code: 'INVALID_MESSAGE',
        message: 'Opzione di elenco lobby non valida.',
      };
    }

    const nameCheck = validateLobbyName(input.name);
    if (!nameCheck.ok) {
      return {
        ok: false,
        code: nameCheck.code,
        message: nameCheck.message,
      };
    }

    const conflict = this.storage.getByNameKey(nameCheck.key);
    if (conflict && conflict.roomCode !== roomCode) {
      return {
        ok: false,
        code: 'LOBBY_NAME_TAKEN',
        message: LOBBY_NAME_TAKEN_MESSAGE,
      };
    }

    const nowMs = this.now();
    const existing = this.storage.getByRoomCode(roomCode);
    const maxPlayers = sanitizeCount(input.maxPlayers, 2, 8);
    const record: StoredLobbyRecord = {
      roomCode,
      id: existing?.id ?? this.generateId(),
      name: nameCheck.name,
      nameKey: nameCheck.key,
      visibility: input.visibility,
      listed: resolveLobbyListed(input.visibility, input.listed),
      status: input.status === 'in_game' ? 'in_game' : 'waiting',
      humanCount: sanitizeCount(input.humanCount, 0, maxPlayers),
      botCount: sanitizeCount(input.botCount, 0, maxPlayers),
      maxPlayers,
      hostName: sanitizeHostName(input.hostName),
      createdAt: existing?.createdAt ?? input.createdAt ?? nowMs,
      updatedAt: nowMs,
    };

    this.storage.put(record);
    return {
      ok: true,
      entry: toPublicLobbyEntry(record),
    };
  }

  public upsertLobby(input: UpsertLobbyInput): UpsertLobbyResult {
    this.pruneExpired();

    const roomCode = normalizeRoomCode(input.roomCode);
    if (!isValidRoomCode(roomCode)) {
      return {
        ok: false,
        code: 'INVALID_MESSAGE',
        message: 'Codice stanza non valido.',
      };
    }

    if (input.listed !== undefined && typeof input.listed !== 'boolean') {
      return {
        ok: false,
        code: 'INVALID_MESSAGE',
        message: 'Opzione di elenco lobby non valida.',
      };
    }

    const existing = this.storage.getByRoomCode(roomCode);
    const nameCheck = validateLobbyName(input.name);
    if (!nameCheck.ok) {
      return {
        ok: false,
        code: nameCheck.code,
        message: nameCheck.message,
      };
    }

    const conflict = this.storage.getByNameKey(nameCheck.key);
    if (conflict && conflict.roomCode !== roomCode) {
      return {
        ok: false,
        code: 'LOBBY_NAME_TAKEN',
        message: LOBBY_NAME_TAKEN_MESSAGE,
      };
    }

    const nowMs = this.now();
    const maxPlayers = sanitizeCount(input.maxPlayers, 2, 8);
    const visibility: LobbyVisibility = input.visibility === 'public' ? 'public' : 'private';
    const record: StoredLobbyRecord = {
      roomCode,
      id: existing?.id ?? this.generateId(),
      name: nameCheck.name,
      nameKey: nameCheck.key,
      visibility,
      listed: resolveLobbyListed(visibility, input.listed ?? existing?.listed),
      status: input.status === 'in_game' ? 'in_game' : 'waiting',
      humanCount: sanitizeCount(input.humanCount, 0, maxPlayers),
      botCount: sanitizeCount(input.botCount, 0, maxPlayers),
      maxPlayers,
      hostName: sanitizeHostName(input.hostName),
      createdAt: existing?.createdAt ?? input.createdAt ?? nowMs,
      updatedAt: nowMs,
    };

    this.storage.put(record);
    return {
      ok: true,
      entry: toPublicLobbyEntry(record),
    };
  }

  public unregisterLobby(rawRoomCode: string): { removed: boolean } {
    const roomCode = normalizeRoomCode(rawRoomCode);
    if (!roomCode) return { removed: false };
    return { removed: this.storage.deleteByRoomCode(roomCode) };
  }

  public listLobbies(): LobbiesListResponse {
    this.pruneExpired();
    const records = this.storage.listAll().filter((rec) => rec.listed);
    records.sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === 'waiting' ? -1 : 1;
      }
      if (a.createdAt !== b.createdAt) {
        return b.createdAt - a.createdAt;
      }
      return a.nameKey.localeCompare(b.nameKey);
    });

    return {
      lobbies: records.map(toPublicLobbyEntry),
      serverNowMs: this.now(),
    };
  }

  public verifyLobbyCode(input: {
    lobbyId: string;
    roomCode: string;
  }): VerifyLobbyCodeResponse {
    this.pruneExpired();

    const lobbyId = input.lobbyId.trim();
    if (!lobbyId) {
      return {
        ok: false,
        code: 'INVALID_MESSAGE',
        message: 'Lobby non specificata.',
      };
    }

    const record = this.storage.getById(lobbyId);
    if (!record) {
      return {
        ok: false,
        code: 'ROOM_NOT_FOUND',
        message: 'Questa lobby non è più attiva.',
      };
    }

    if (record.status === 'in_game') {
      return {
        ok: false,
        code: 'GAME_ALREADY_STARTED',
        message: 'La partita in questa lobby è già iniziata.',
      };
    }

    const normalizedCode = normalizeRoomCode(input.roomCode);
    if (!isValidRoomCode(normalizedCode) || normalizedCode !== record.roomCode) {
      return {
        ok: false,
        code: 'WRONG_ROOM_CODE',
        message: 'Codice stanza errato per questa lobby.',
      };
    }

    return {
      ok: true,
      roomCode: record.roomCode,
    };
  }
}
