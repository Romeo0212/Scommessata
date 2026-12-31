import { describe, expect, it } from 'vitest';
import { applyAction } from '@scommessata/engine';
import {
  InMemoryLobbyDirectoryStorage,
  LOBBY_IN_GAME_TTL_MS,
  LOBBY_NAME_TAKEN_MESSAGE,
  LOBBY_WAITING_TTL_MS,
  LobbyDirectoryController,
  SqlLobbyDirectoryStorage,
  type SqlScalarValue,
  type SqlStorageLike,
} from '../src/lobbyDirectoryController.js';
import {
  ABANDONED_ROOM_TIMEOUT_MS,
  MAX_PLAYERS,
  RoomController,
} from '../src/roomController.js';

function createClock(start = 1_000_000) {
  let current = start;
  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms;
    },
    set: (ms: number) => {
      current = ms;
    },
  };
}

describe('LobbyDirectoryController', () => {
  it('enforces case-insensitive & whitespace-collapsed lobby name uniqueness and validates name length', () => {
    const clock = createClock(10_000);
    let seq = 1;
    const dir = new LobbyDirectoryController(new InMemoryLobbyDirectoryStorage(), {
      now: clock.now,
      generateId: () => `lob_${seq++}`,
    });

    // Invalid names rejected
    const tooShort = dir.registerLobby({
      roomCode: 'K7M9P',
      name: '  A  ',
      visibility: 'public',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Alice',
    });
    expect(tooShort.ok).toBe(false);
    if (!tooShort.ok) expect(tooShort.code).toBe('INVALID_LOBBY_NAME');

    const tooLong = dir.registerLobby({
      roomCode: 'K7M9P',
      name: 'X'.repeat(33),
      visibility: 'public',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Alice',
    });
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.code).toBe('INVALID_LOBBY_NAME');

    // First registration succeeds with normalized display name
    const reg1 = dir.registerLobby({
      roomCode: 'K7M9P',
      name: '  Tavolo   degli   Amici  ',
      visibility: 'public',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Alice',
    });
    expect(reg1.ok).toBe(true);
    if (reg1.ok) {
      expect(reg1.entry.name).toBe('Tavolo degli Amici');
      expect(reg1.entry.roomCode).toBe('K7M9P');
    }

    // Duplicate name with different casing & extra spaces is rejected
    const dup = dir.registerLobby({
      roomCode: 'H3N8Q',
      name: 'TAVOLO degli   amici',
      visibility: 'private',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Bob',
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) {
      expect(dup.code).toBe('LOBBY_NAME_TAKEN');
      expect(dup.message).toBe(LOBBY_NAME_TAKEN_MESSAGE);
    }

    // Unregistering frees the name immediately
    expect(dir.unregisterLobby('K7M9P')).toEqual({ removed: true });
    const reused = dir.registerLobby({
      roomCode: 'H3N8Q',
      name: 'tavolo degli amici',
      visibility: 'private',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Bob',
    });
    expect(reused.ok).toBe(true);
  });

  it('masks roomCode for private lobbies, exposes it only for public lobbies, and verifies private codes strictly', () => {
    const clock = createClock(50_000);
    let seq = 1;
    const dir = new LobbyDirectoryController(new InMemoryLobbyDirectoryStorage(), {
      now: clock.now,
      generateId: () => `lob_opaque_${seq++}`,
    });

    const pub = dir.registerLobby({
      roomCode: 'PUB23',
      name: 'Tavolo Aperto',
      visibility: 'public',
      humanCount: 2,
      botCount: 1,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Alice',
    });
    expect(pub.ok).toBe(true);

    clock.advance(1_000);
    const priv = dir.registerLobby({
      roomCode: 'PRV78',
      name: 'Club Segreto',
      visibility: 'private',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Bob',
    });
    expect(priv.ok).toBe(true);

    const list = dir.listLobbies();
    expect(list.lobbies).toHaveLength(2);

    const privateEntry = list.lobbies.find((l) => l.name === 'Club Segreto')!;
    const publicEntry = list.lobbies.find((l) => l.name === 'Tavolo Aperto')!;

    // Public lobby includes roomCode
    expect(publicEntry.roomCode).toBe('PUB23');

    // Private lobby NEVER exposes roomCode anywhere in its entry
    expect(privateEntry.roomCode).toBeUndefined();
    expect('roomCode' in privateEntry).toBe(false);
    expect(privateEntry.id).not.toContain('PRV78');
    expect(JSON.stringify(privateEntry)).not.toContain('PRV78');

    // Verifying wrong code (even another active lobby's valid code!) fails with WRONG_ROOM_CODE
    const wrongOtherRoom = dir.verifyLobbyCode({ lobbyId: privateEntry.id, roomCode: 'PUB23' });
    expect(wrongOtherRoom).toEqual({
      ok: false,
      code: 'WRONG_ROOM_CODE',
      message: 'Codice stanza errato per questa lobby.',
    });

    const malformed = dir.verifyLobbyCode({ lobbyId: privateEntry.id, roomCode: '123' });
    expect(malformed.ok).toBe(false);
    if (!malformed.ok) expect(malformed.code).toBe('WRONG_ROOM_CODE');

    // Matching code (case-insensitive / with spaces) succeeds
    const valid = dir.verifyLobbyCode({ lobbyId: privateEntry.id, roomCode: ' prv-78 ' });
    expect(valid).toEqual({ ok: true, roomCode: 'PRV78' });

    // Unknown lobby id returns ROOM_NOT_FOUND
    const missing = dir.verifyLobbyCode({ lobbyId: 'lob_missing', roomCode: 'PRV78' });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.code).toBe('ROOM_NOT_FOUND');

    // Once private lobby moves to in_game, verifyLobbyCode still succeeds for valid code (allows spectating)
    dir.upsertLobby({
      roomCode: 'PRV78',
      name: 'Club Segreto',
      visibility: 'private',
      status: 'in_game',
      humanCount: 2,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Bob',
    });
    const inGameCheck = dir.verifyLobbyCode({ lobbyId: privateEntry.id, roomCode: 'PRV78' });
    expect(inGameCheck).toEqual({ ok: true, roomCode: 'PRV78' });
  });

  it('orders waiting lobbies ahead of in_game lobbies and expires stale ghost lobbies via TTL', () => {
    const clock = createClock(1_000_000);
    let seq = 1;
    const dir = new LobbyDirectoryController(new InMemoryLobbyDirectoryStorage(), {
      now: clock.now,
      generateId: () => `lob_${seq++}`,
    });

    dir.registerLobby({
      roomCode: 'AAA22',
      name: 'In Corso Uno',
      visibility: 'public',
      status: 'in_game',
      humanCount: 3,
      botCount: 1,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Luca',
    });

    clock.advance(5_000);
    dir.registerLobby({
      roomCode: 'BBB33',
      name: 'Attesa Vecchia',
      visibility: 'private',
      status: 'waiting',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Marco',
    });

    clock.advance(5_000);
    dir.registerLobby({
      roomCode: 'CCC44',
      name: 'Attesa Nuova',
      visibility: 'public',
      status: 'waiting',
      humanCount: 2,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Sara',
    });

    // Ordering: waiting (newest first) -> in_game
    const ordered = dir.listLobbies().lobbies.map((l) => l.name);
    expect(ordered).toEqual(['Attesa Nuova', 'Attesa Vecchia', 'In Corso Uno']);

    // Heartbeat on CCC44 halfway through waiting TTL keeps it alive while BBB33 expires
    clock.advance(LOBBY_WAITING_TTL_MS - 10_000);
    dir.upsertLobby({
      roomCode: 'CCC44',
      name: 'Attesa Nuova',
      visibility: 'public',
      status: 'waiting',
      humanCount: 2,
      botCount: 1,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Sara',
    });

    // Advance past BBB33's waiting TTL -> BBB33 pruned, CCC44 and in_game AAA22 remain
    clock.advance(15_000);
    const afterWaitingExpiry = dir.listLobbies().lobbies.map((l) => l.name);
    expect(afterWaitingExpiry).toEqual(['Attesa Nuova', 'In Corso Uno']);

    // Expired ghost lobby name 'Attesa Vecchia' can now be claimed by a brand new room
    const reclaim = dir.registerLobby({
      roomCode: 'DDD55',
      name: 'Attesa Vecchia',
      visibility: 'public',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Elena',
    });
    expect(reclaim.ok).toBe(true);

    // Advance past in_game TTL -> AAA22 (and inactive waiting entries) pruned, nextExpiry becomes null
    clock.advance(LOBBY_IN_GAME_TTL_MS + 1_000);
    const prune = dir.pruneExpired();
    expect(prune.removedCount).toBe(3);
    expect(prune.nextExpiryMs).toBeNull();
    expect(dir.listLobbies().lobbies).toHaveLength(0);
  });
});

describe('RoomController + LobbyDirectory lifecycle integration', () => {
  it('syncs metadata across creation, bots, waiting -> in_game -> waiting, reconnect during game, and name release on destroy', () => {
    const clock = createClock(2_000_000);
    const dir = new LobbyDirectoryController(new InMemoryLobbyDirectoryStorage(), {
      now: clock.now,
    });
    const ctrl = new RoomController('PUB99', null, { now: clock.now, rng: () => 0.1 });

    // 1. Validate create metadata & reserve name in directory
    const prep = ctrl.prepareCreateMetadata({
      sessionToken: 'tok_alice',
      nickname: 'Alice',
      lobbyName: '  Tavolo del Venerdì  ',
      visibility: 'public',
    });
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;

    const reg = dir.registerLobby({
      roomCode: prep.roomCode,
      name: prep.name,
      visibility: prep.visibility,
      status: 'waiting',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: prep.hostName,
      createdAt: prep.createdAt,
    });
    expect(reg.ok).toBe(true);

    const join1 = ctrl.handleJoin({
      sessionToken: 'tok_alice',
      nickname: 'Alice',
      intent: 'create',
      lobbyName: prep.name,
      visibility: prep.visibility,
    });
    expect(join1.error).toBeUndefined();
    const p1 = join1.joinedPlayerId!;

    // Snapshot propagates lobbyName and visibility
    const snap1 = ctrl.getSnapshotForPlayer(p1)!;
    expect(snap1.lobbyName).toBe('Tavolo del Venerdì');
    expect(snap1.visibility).toBe('public');

    // 2. Second human joins + bot added -> sync to directory
    const p2 = ctrl.handleJoin({
      sessionToken: 'tok_bob',
      nickname: 'Bob',
      intent: 'join',
    }).joinedPlayerId!;
    ctrl.handleAddBot(p1);
    dir.upsertLobby(ctrl.getDirectoryMetadata()!);

    let entry = dir.listLobbies().lobbies[0];
    expect(entry.status).toBe('waiting');
    expect(entry.humanCount).toBe(2);
    expect(entry.botCount).toBe(1);
    expect(entry.hostName).toBe('Alice');
    expect(entry.roomCode).toBe('PUB99');

    // 3. Start game -> status transitions to in_game
    expect(ctrl.handleStartGame(p1).error).toBeUndefined();
    dir.upsertLobby(ctrl.getDirectoryMetadata()!);

    entry = dir.listLobbies().lobbies[0];
    expect(entry.status).toBe('in_game');

    // While in_game with < 8 players, newcomers can join as external spectators (hidden cards)
    const lateNewcomer = ctrl.handleJoin({
      sessionToken: 'tok_carla',
      nickname: 'Carla',
      intent: 'join',
    });
    expect(lateNewcomer.error).toBeUndefined();
    const carlaId = lateNewcomer.joinedPlayerId!;
    const carlaSnap = ctrl.getSnapshotForPlayer(carlaId)!;
    expect(carlaSnap.members.find((m) => m.id === carlaId)?.isSpectator).toBe(true);
    expect(carlaSnap.gameView?.isExternalSpectator).toBe(true);
    expect(
      carlaSnap.gameView?.players.every((p) => p.visibleHand.every((c) => c === null)),
    ).toBe(true);

    // ...and existing players with a valid sessionToken CAN disconnect and rejoin seamlessly
    ctrl.handleDisconnect(p2);
    const bobReconnect = ctrl.handleJoin({
      sessionToken: 'tok_bob',
      nickname: 'Bob',
      intent: 'join',
    });
    expect(bobReconnect.error).toBeUndefined();
    expect(bobReconnect.joinedPlayerId).toBe(p2);

    // 4. Finish game -> host returns to lobby -> status transitions back to waiting and Carla becomes a player!
    const gameOver = applyAction(
      {
        ...ctrl.getState().gameState!,
        phase: 'ROUND_SUMMARY',
        config: { initialLives: 5, endMode: 'first_out', fixedCyclesCount: 1 },
        players: ctrl.getState().gameState!.players.map((p) =>
          p.id === p1 ? { ...p, lives: 5 } : { ...p, lives: 0 },
        ),
      },
      { type: 'ADVANCE_AFTER_ROUND' },
    );
    ctrl.getState().gameState = gameOver;
    expect(ctrl.handleReturnToLobby(p1).error).toBeUndefined();
    dir.upsertLobby(ctrl.getDirectoryMetadata()!);

    entry = dir.listLobbies().lobbies[0];
    expect(entry.status).toBe('waiting');

    const newcomerAfterRematch = ctrl.handleJoin({
      sessionToken: 'tok_carla',
      nickname: 'Carla',
      intent: 'join',
    });
    expect(newcomerAfterRematch.error).toBeUndefined();
    const p3 = newcomerAfterRematch.joinedPlayerId!;

    // 5. All humans leave -> room clears storage and unregisters -> lobby name immediately freed
    ctrl.handleLeave(p3);
    ctrl.handleLeave(p2);
    const lastLeave = ctrl.handleLeave(p1);
    expect(lastLeave.shouldClearStorage).toBe(true);
    expect(ctrl.getDirectoryMetadata()).toBeNull();
    dir.unregisterLobby('PUB99');

    expect(dir.listLobbies().lobbies).toHaveLength(0);
    const reuse = dir.registerLobby({
      roomCode: 'NEW23',
      name: 'tavolo del venerdì',
      visibility: 'private',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'NuovoHost',
    });
    expect(reuse.ok).toBe(true);
  });

  it('auto-cleans abandoned empty lobby after timeout so ghost rooms free their name', () => {
    const clock = createClock(3_000_000);
    const dir = new LobbyDirectoryController(new InMemoryLobbyDirectoryStorage(), {
      now: clock.now,
    });
    const ctrl = new RoomController('GHT55', null, { now: clock.now, rng: () => 0.1 });

    const p1 = ctrl.handleJoin({
      sessionToken: 'tok_ghost',
      nickname: 'GhostHost',
      intent: 'create',
      lobbyName: 'Stanza Abbandonata',
      visibility: 'public',
    }).joinedPlayerId!;
    dir.registerLobby({
      ...ctrl.getDirectoryMetadata()!,
      status: 'waiting',
    });

    // Host closes browser tab without clicking leave -> abandoned cleanup alarm armed
    ctrl.handleDisconnect(p1);
    const cleanupAt = ctrl.getNextAlarmMs();
    expect(cleanupAt).toBe(clock.now() + ABANDONED_ROOM_TIMEOUT_MS);

    // If host reconnects before timeout, cleanup alarm is cancelled
    clock.advance(30_000);
    ctrl.handleJoin({ sessionToken: 'tok_ghost', nickname: 'GhostHost', intent: 'join' });
    expect(ctrl.getNextAlarmMs()).toBeNull();

    // Disconnect again and let the abandoned timeout fire -> storage cleared & directory unregistered
    ctrl.handleDisconnect(p1);
    const finalCleanupAt = ctrl.getNextAlarmMs()!;
    clock.set(finalCleanupAt);
    const alarmRes = ctrl.handleAlarm();
    expect(alarmRes.shouldClearStorage).toBe(true);
    expect(ctrl.isInitialized()).toBe(false);
    dir.unregisterLobby('GHT55');
    expect(dir.listLobbies().lobbies).toHaveLength(0);
  });

  it('keeps hidden private lobbies (listed=false) out of listLobbies while reserving their name and supporting live visibility toggles', () => {
    const clock = createClock(4_000_000);
    let seq = 1;
    const dir = new LobbyDirectoryController(new InMemoryLobbyDirectoryStorage(), {
      now: clock.now,
      generateId: () => `lob_vis_${seq++}`,
    });

    // Public lobby ignores listed=false and stays listed=true with roomCode exposed
    const pub = dir.registerLobby({
      roomCode: 'PUB44',
      name: 'Sala Pubblica',
      visibility: 'public',
      listed: false,
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Alice',
    });
    expect(pub.ok).toBe(true);
    if (pub.ok) {
      expect(pub.entry.listed).toBe(true);
      expect(pub.entry.roomCode).toBe('PUB44');
    }

    // Hidden private lobby (listed=false) is registered internally but omitted from listLobbies()
    const hidden = dir.registerLobby({
      roomCode: 'H7D88',
      name: 'Tavolo Segreto',
      visibility: 'private',
      listed: false,
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Bob',
    });
    expect(hidden.ok).toBe(true);
    if (hidden.ok) {
      expect(hidden.entry.listed).toBe(false);
      expect(hidden.entry.roomCode).toBeUndefined();
    }

    expect(dir.listLobbies().lobbies.map((l) => l.name)).toEqual(['Sala Pubblica']);

    // Hidden lobby's name is still reserved against conflicts
    const dup = dir.registerLobby({
      roomCode: 'KTH99',
      name: '  tavolo   segreto ',
      visibility: 'public',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Carla',
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.code).toBe('LOBBY_NAME_TAKEN');

    // Host toggles hidden private lobby to listed private -> appears in listLobbies WITHOUT roomCode
    const listedPrivate = dir.upsertLobby({
      roomCode: 'H7D88',
      name: 'Tavolo Segreto',
      visibility: 'private',
      listed: true,
      status: 'waiting',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Bob',
    });
    expect(listedPrivate.ok).toBe(true);
    let visible = dir.listLobbies().lobbies;
    expect(visible).toHaveLength(2);
    const secretAsListed = visible.find((l) => l.name === 'Tavolo Segreto')!;
    expect(secretAsListed.visibility).toBe('private');
    expect(secretAsListed.listed).toBe(true);
    expect(secretAsListed.roomCode).toBeUndefined();

    // Host toggles to public -> roomCode is now exposed in listLobbies
    dir.upsertLobby({
      roomCode: 'H7D88',
      name: 'Tavolo Segreto',
      visibility: 'public',
      listed: true,
      status: 'waiting',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Bob',
    });
    visible = dir.listLobbies().lobbies;
    const secretAsPublic = visible.find((l) => l.name === 'Tavolo Segreto')!;
    expect(secretAsPublic.visibility).toBe('public');
    expect(secretAsPublic.listed).toBe(true);
    expect(secretAsPublic.roomCode).toBe('H7D88');

    // Host hides it again -> immediately disappears from listLobbies while keeping name reserved
    dir.upsertLobby({
      roomCode: 'H7D88',
      name: 'Tavolo Segreto',
      visibility: 'private',
      listed: false,
      status: 'waiting',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Bob',
    });
    expect(dir.listLobbies().lobbies.map((l) => l.name)).toEqual(['Sala Pubblica']);
  });

  it('auto-heals stale directory entries on ROOM_NOT_FOUND and preserves roomCode across hibernation alarm cleanup', () => {
    const clock = createClock(5_000_000);
    const dir = new LobbyDirectoryController(new InMemoryLobbyDirectoryStorage(), {
      now: clock.now,
    });

    // Scenario A: Hibernated room wakes up via alarm (roomCode restored from persisted state, empty ctor arg)
    let ctrl = new RoomController('RRGQX', null, { now: clock.now, rng: () => 0.1 });
    const hostId = ctrl.handleJoin({
      sessionToken: 'tok_rrgqx',
      nickname: 'Romeo',
      intent: 'create',
      lobbyName: 'Tavolo di Romeo',
      visibility: 'public',
    }).joinedPlayerId!;
    dir.registerLobby({ ...ctrl.getDirectoryMetadata()!, status: 'waiting' });

    ctrl.handleDisconnect(hostId);
    const alarmAt = ctrl.getNextAlarmMs()!;

    // Simulate cold hibernation wake-up (partyserver has no this.name on alarm!)
    const persisted = structuredClone(ctrl.getState());
    ctrl = new RoomController('', persisted, { now: clock.now, rng: () => 0.1 });
    expect(ctrl.getState().roomCode).toBe('RRGQX');

    clock.set(alarmAt);
    const codeBeforeAlarm = ctrl.getState().roomCode;
    const alarmRes = ctrl.handleAlarm();
    expect(alarmRes.shouldClearStorage).toBe(true);
    expect(codeBeforeAlarm).toBe('RRGQX');
    // Unregistering with the preserved roomCode removes RRGQX from LobbyDirectory cleanly
    expect(dir.unregisterLobby(codeBeforeAlarm)).toEqual({ removed: true });
    expect(dir.listLobbies().lobbies).toHaveLength(0);

    // Scenario B: Stale ghost entry exists in directory while RoomController storage is empty
    dir.registerLobby({
      roomCode: 'STALE',
      name: 'Ghost Room',
      visibility: 'public',
      status: 'waiting',
      humanCount: 1,
      botCount: 0,
      maxPlayers: MAX_PLAYERS,
      hostName: 'Ghost',
    });
    expect(dir.listLobbies().lobbies).toHaveLength(1);

    const emptyRoom = new RoomController('STALE', null, { now: clock.now });
    const joinAttempt = emptyRoom.handleJoin({
      sessionToken: 'tok_joiner',
      nickname: 'Alice',
      intent: 'join',
    });
    expect(joinAttempt.error?.code).toBe('ROOM_NOT_FOUND');

    // Auto-heal removes stale directory entry immediately upon ROOM_NOT_FOUND
    if (joinAttempt.error?.code === 'ROOM_NOT_FOUND') {
      dir.unregisterLobby(emptyRoom.getState().roomCode);
    }
    expect(dir.listLobbies().lobbies).toHaveLength(0);
  });

  it('migrates legacy SqlLobbyDirectoryStorage tables by adding the listed column when missing', () => {
    const executedQueries: string[] = [];
    const fakeSql: SqlStorageLike = {
      exec<T extends Record<string, SqlScalarValue>>(query: string) {
        executedQueries.push(query.trim());
        if (query.trim().startsWith('PRAGMA table_info(lobbies)')) {
          return {
            toArray: () =>
              [
                { name: 'room_code' },
                { name: 'id' },
                { name: 'name' },
                { name: 'name_key' },
                { name: 'visibility' },
                { name: 'status' },
              ] as unknown as T[],
          };
        }
        return { toArray: () => [] };
      },
    };

    new SqlLobbyDirectoryStorage(fakeSql);
    expect(
      executedQueries.some((q) =>
        q.includes('ALTER TABLE lobbies ADD COLUMN listed INTEGER NOT NULL DEFAULT 1'),
      ),
    ).toBe(true);
  });
});
