import { describe, expect, it } from 'vitest';
import {
  applyAction,
  CHAT_HISTORY_LIMIT,
  CHAT_MAX_LENGTH,
  createInitialState,
  type Card,
  type GameState,
} from '@scommessata/engine';
import {
  BOT_TURN_MAX_MS,
  BOT_TURN_MIN_MS,
  CHAT_RATE_LIMIT_MAX_MESSAGES,
  CHAT_RATE_LIMIT_WINDOW_MS,
  DISCONNECTED_FIRST_TURN_FALLBACK_MS,
  DISCONNECTED_GRACE_MS,
  RoomController,
  ROUND_SUMMARY_TIMEOUT_MS,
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

function card(id: Card['id']): Card {
  const [v, suit] = id.split('_');
  return { id, suit: suit as Card['suit'], value: Number(v) as Card['value'] };
}

function injectGameState(ctrl: RoomController, gameState: GameState): void {
  const state = ctrl.getState();
  state.gameState = gameState;
}

describe('RoomController', () => {
  it('handles create vs join-nonexistent, room full (max 8), and join after start', () => {
    const clock = createClock();
    const ctrl = new RoomController('K7M9P', null, { now: clock.now, rng: () => 0.2 });

    // Joining an uninitialized room with intent='join' fails with ROOM_NOT_FOUND
    const missing = ctrl.handleJoin({ sessionToken: 'tok_a', nickname: 'Alice', intent: 'join' });
    expect(missing.error?.code).toBe('ROOM_NOT_FOUND');

    // Creating initializes the room and sets the first player as Host
    const hostJoin = ctrl.handleJoin({ sessionToken: 'tok_a', nickname: 'Alice', intent: 'create' });
    expect(hostJoin.error).toBeUndefined();
    const hostId = hostJoin.joinedPlayerId!;
    expect(ctrl.getHostId()).toBe(hostId);

    // Fill up to 8 players (1 human + 7 bots)
    for (let i = 0; i < 7; i += 1) {
      const res = ctrl.handleAddBot(hostId);
      expect(res.error).toBeUndefined();
    }
    expect(ctrl.getSnapshotForPlayer(hostId)?.members).toHaveLength(8);
    expect(ctrl.handleAddBot(hostId).error?.code).toBe('ROOM_FULL');
    expect(
      ctrl.handleJoin({ sessionToken: 'tok_b', nickname: 'Bob', intent: 'join' }).error?.code,
    ).toBe('ROOM_FULL');

    // Start game and verify late joiner gets GAME_ALREADY_STARTED
    expect(ctrl.handleRemoveBot(hostId, ctrl.getSnapshotForPlayer(hostId)!.members[7].id).error).toBeUndefined();
    expect(ctrl.handleStartGame(hostId).error).toBeUndefined();
    expect(
      ctrl.handleJoin({ sessionToken: 'tok_c', nickname: 'Carla', intent: 'join' }).error?.code,
    ).toBe('GAME_ALREADY_STARTED');
  });

  it('transfers Host role when host leaves/disconnects in lobby and protects host-only settings', () => {
    const ctrl = new RoomController('AB234', null, { rng: () => 0.1 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;

    // Guest cannot update settings or add bots
    expect(ctrl.handleUpdateSettings(p2, { initialLives: 8 }).error?.code).toBe('NOT_HOST');
    expect(ctrl.handleAddBot(p2).error?.code).toBe('NOT_HOST');

    // Host updates settings
    expect(
      ctrl.handleUpdateSettings(p1, {
        initialLives: 7,
        endMode: 'fixed_cycles',
        fixedCyclesCount: 3,
        botDifficulty: 'hard',
        turnTimerSeconds: 20,
        trickPauseMode: '5s',
      }).error,
    ).toBeUndefined();

    // Host disconnects -> Bob becomes Host
    const disc = ctrl.handleDisconnect(p1);
    expect(disc.broadcast).toBe(true);
    expect(ctrl.getHostId()).toBe(p2);
    expect(disc.notices.some((n) => n.message.includes('Bob'))).toBe(true);

    // Bob now has host permissions
    expect(ctrl.handleAddBot(p2).error).toBeUndefined();

    // Bob leaves, Alice leaves -> room clears
    ctrl.handleLeave(p2);
    const empty = ctrl.handleLeave(p1);
    expect(empty.shouldClearStorage).toBe(true);
    expect(ctrl.isInitialized()).toBe(false);
  });

  it('validates turns, dealer forbidden bid, cards in hand, and Ace of Denari HIGH/LOW strictly', () => {
    const clock = createClock();
    const ctrl = new RoomController('VAL56', null, { now: clock.now, rng: () => 0.01 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;

    ctrl.handleStartGame(p1);
    clock.advance(700);
    ctrl.handleAlarm(); // FINISH_DEALING

    // rng 0.01 => dealer is p1 (seat 0), first to act is p2 (seat 1)
    const snapBefore = ctrl.getSnapshotForPlayer(p1)!;
    expect(snapBefore.gameView?.phase).toBe('BIDDING');
    expect(snapBefore.gameView?.turnPlayerId).toBe(p2);

    // Wrong turn rejected
    expect(ctrl.handleSubmitBid(p1, 1).error?.code).toBe('INVALID_ACTION');

    // Out-of-range bid rejected
    expect(ctrl.handleSubmitBid(p2, 6).error?.code).toBe('INVALID_ACTION');
    expect(ctrl.handleSubmitBid(p2, 2).error).toBeUndefined();

    // Dealer forbidden bid (5 - 2 = 3) rejected
    expect(ctrl.handleSubmitBid(p1, 3).error?.code).toBe('INVALID_ACTION');

    // Inject known hands for PLAYING_TRICK checks
    const base = ctrl.getState().gameState!;
    injectGameState(ctrl, {
      ...base,
      phase: 'PLAYING_TRICK',
      cardsInRound: 2,
      trickNumber: 1,
      trickLeaderId: p2,
      turnPlayerId: p2,
      currentTrick: [],
      players: base.players.map((p) =>
        p.id === p2
          ? { ...p, bid: 1, hand: [card('1_DENARI'), card('2_BASTONI')] }
          : { ...p, bid: 1, hand: [card('9_COPPE'), card('4_SPADE')] },
      ),
    });

    // Wrong player cannot play
    expect(ctrl.handlePlayCard(p1, '9_COPPE').error?.code).toBe('INVALID_ACTION');
    // Card not in hand rejected
    expect(ctrl.handlePlayCard(p2, '9_COPPE').error?.code).toBe('INVALID_ACTION');
    // Ace of Denari without aceChoice rejected
    expect(ctrl.handlePlayCard(p2, '1_DENARI').error?.code).toBe('INVALID_ACTION');
    // Non-ace with aceChoice rejected
    expect(ctrl.handlePlayCard(p2, '2_BASTONI', 'HIGH').error?.code).toBe('INVALID_ACTION');
    // Valid Ace of Denari play succeeds
    expect(ctrl.handlePlayCard(p2, '1_DENARI', 'HIGH').error).toBeUndefined();
  });

  it('sanitizes gameView anti-cheat in normal and blind 1-card rounds and hides sessionTokens', () => {
    const ctrl = new RoomController('SEC78', null, { rng: () => 0.1 });
    const p1 = ctrl.handleJoin({ sessionToken: 'secret_token_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'secret_token_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    ctrl.handleStartGame(p1);

    const normalSnap = ctrl.getSnapshotForPlayer(p1)!;
    expect(JSON.stringify(normalSnap)).not.toContain('secret_token');
    expect(normalSnap.gameView!.players.find((p) => p.id === p1)!.visibleHand.every((c) => c !== null)).toBe(true);
    expect(normalSnap.gameView!.players.find((p) => p.id === p2)!.visibleHand.every((c) => c === null)).toBe(true);

    // Blind 1-card round during BIDDING: own card MUST be null, opponent card visible
    const base = createInitialState([
      { id: p1, name: 'Alice', isBot: false },
      { id: p2, name: 'Bob', isBot: false },
    ]);
    const blindBidding: GameState = {
      ...base,
      phase: 'BIDDING',
      roundNumber: 5,
      roundSequenceIndex: 4,
      cardsInRound: 1,
      isBlindRound: true,
      dealerSeatIndex: 1,
      turnPlayerId: p1,
      players: [
        { ...base.players[0], hand: [card('1_DENARI')] },
        { ...base.players[1], hand: [card('10_DENARI')] },
      ],
    };
    injectGameState(ctrl, blindBidding);

    const p1Blind = ctrl.getSnapshotForPlayer(p1)!.gameView!;
    expect(p1Blind.players.find((p) => p.id === p1)!.visibleHand).toEqual([null]);
    expect(p1Blind.players.find((p) => p.id === p2)!.visibleHand[0]?.id).toBe('10_DENARI');

    // Finish bidding -> BLIND_REVEAL reveals own card
    ctrl.handleSubmitBid(p1, 1);
    ctrl.handleSubmitBid(p2, 1);
    const p1Reveal = ctrl.getSnapshotForPlayer(p1)!.gameView!;
    expect(p1Reveal.phase).toBe('BLIND_REVEAL');
    expect(p1Reveal.players.find((p) => p.id === p1)!.visibleHand[0]?.id).toBe('1_DENARI');
  });

  it('executes bot turns with 700-1000ms delay and human turn timeouts with notice', () => {
    const clock = createClock(500_000);
    const ctrl = new RoomController('TMR99', null, { now: clock.now, rng: () => 0.5 });
    const humanId = ctrl.handleJoin({ sessionToken: 'tok_h', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    ctrl.handleAddBot(humanId);
    ctrl.handleUpdateSettings(humanId, { turnTimerSeconds: 20, trickPauseMode: '3s' });
    ctrl.handleStartGame(humanId);

    // Finish dealing
    clock.advance(700);
    ctrl.handleAlarm();

    const firstTurnId = ctrl.getSnapshotForPlayer(humanId)!.gameView!.turnPlayerId!;
    const botId = ctrl.getSnapshotForPlayer(humanId)!.members.find((m) => m.isBot)!.id;

    if (firstTurnId === botId) {
      const alarmDelay = ctrl.getNextAlarmMs()! - clock.now();
      expect(alarmDelay).toBeGreaterThanOrEqual(BOT_TURN_MIN_MS);
      expect(alarmDelay).toBeLessThanOrEqual(BOT_TURN_MAX_MS);
      clock.advance(alarmDelay);
      ctrl.handleAlarm();
    }

    // Now it's the human's turn with a 20s deadline
    expect(ctrl.getSnapshotForPlayer(humanId)!.gameView!.turnPlayerId).toBe(humanId);
    const deadline = ctrl.getSnapshotForPlayer(humanId)!.turnDeadlineMs!;
    expect(deadline - clock.now()).toBe(20_000);

    // Expire timer -> server auto-plays using bot AI and emits timeout notice
    clock.set(deadline);
    const timeoutRes = ctrl.handleAlarm();
    expect(timeoutRes.notices.some((n) => n.kind === 'timeout')).toBe(true);
    expect(ctrl.getSnapshotForPlayer(humanId)!.gameView!.players.find((p) => p.id === humanId)?.bid).not.toBeNull();
  });

  it('supports trick auto-advance (3s), host-only advance, and round summary ready + 15s safety timeout', () => {
    const clock = createClock(100_000);
    const ctrl = new RoomController('ADV42', null, { now: clock.now, rng: () => 0.2 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    ctrl.handleUpdateSettings(p1, { trickPauseMode: 'host' });
    ctrl.handleStartGame(p1);

    // Inject TRICK_RESULT with host pause
    let g = ctrl.getState().gameState!;
    g = {
      ...g,
      phase: 'TRICK_RESULT',
      cardsInRound: 1,
      trickNumber: 1,
      trickWinnerId: p1,
      players: g.players.map((p) => ({ ...p, bid: 1, tricksWon: p.id === p1 ? 1 : 0, hand: [] })),
    };
    injectGameState(ctrl, g);

    // Guest cannot advance
    expect(ctrl.handleAdvanceAfterTrick(p2).error?.code).toBe('NOT_HOST');
    // Host advances to ROUND_SUMMARY
    expect(ctrl.handleAdvanceAfterTrick(p1).error).toBeUndefined();
    expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.phase).toBe('ROUND_SUMMARY');

    // Only p1 ready -> waits
    ctrl.handleReadyNextRound(p1);
    expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.phase).toBe('ROUND_SUMMARY');

    // p2 ready -> immediately advances to next round (DEALING)
    ctrl.handleReadyNextRound(p2);
    expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.phase).toBe('DEALING');

    // Test 15s safety timeout on ROUND_SUMMARY
    clock.advance(700);
    ctrl.handleAlarm(); // FINISH_DEALING
    const summaryState: GameState = {
      ...ctrl.getState().gameState!,
      phase: 'ROUND_SUMMARY',
      roundNumber: 2,
      cardsInRound: 4,
    };
    injectGameState(ctrl, summaryState);
    ctrl.getState().readyHumanIds = [];
    ctrl.getState().scheduledTask = {
      kind: 'round_summary_timeout',
      dueAtMs: clock.now() + ROUND_SUMMARY_TIMEOUT_MS,
      durationMs: ROUND_SUMMARY_TIMEOUT_MS,
    };

    clock.advance(ROUND_SUMMARY_TIMEOUT_MS);
    ctrl.handleAlarm();
    expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.phase).toBe('DEALING');
  });

  it('reconnects by sessionToken, lets host replace disconnected player with bot, and returns to lobby after GAME_OVER', () => {
    const clock = createClock(200_000);
    const ctrl = new RoomController('REC55', null, { now: clock.now, rng: () => 0.1 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_alice', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_bob', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    ctrl.handleStartGame(p1);
    clock.advance(700);
    ctrl.handleAlarm(); // FINISH_DEALING

    const bobHandBefore = ctrl.getSnapshotForPlayer(p2)!.gameView!.players.find((p) => p.id === p2)!.visibleHand;

    // Bob disconnects and reconnects with same token -> keeps seat and hand
    ctrl.handleDisconnect(p2);
    expect(ctrl.getSnapshotForPlayer(p1)!.members.find((m) => m.id === p2)!.connected).toBe(false);
    const rejoin = ctrl.handleJoin({ sessionToken: 'tok_bob', nickname: 'Bob', intent: 'join' });
    expect(rejoin.joinedPlayerId).toBe(p2);
    expect(ctrl.getSnapshotForPlayer(p2)!.gameView!.players.find((p) => p.id === p2)!.visibleHand).toEqual(bobHandBefore);

    // Bob disconnects again and host replaces Bob with a bot
    ctrl.handleDisconnect(p2);
    expect(ctrl.handleReplaceDisconnectedWithBot(p2, p2).error?.code).toBe('NOT_HOST');
    expect(ctrl.handleReplaceDisconnectedWithBot(p1, p2).error).toBeUndefined();
    const afterReplace = ctrl.getSnapshotForPlayer(p1)!;
    expect(afterReplace.members.find((m) => m.id === p2)!.isBot).toBe(true);
    expect(afterReplace.members.find((m) => m.id === p2)!.replacedByBot).toBe(true);

    // Bot immediately takes Bob's turn when alarm fires
    const alarmDue = ctrl.getNextAlarmMs();
    if (alarmDue !== null) {
      clock.set(alarmDue);
      ctrl.handleAlarm();
      expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.players.find((p) => p.id === p2)!.bid).not.toBeNull();
    }

    // Force GAME_OVER -> Host returns everyone to lobby (substitute bot removed)
    const endGame = applyAction(
      {
        ...ctrl.getState().gameState!,
        phase: 'ROUND_SUMMARY',
        config: { initialLives: 5, endMode: 'first_out', fixedCyclesCount: 1 },
        players: ctrl.getState().gameState!.players.map((p) =>
          p.id === p1 ? { ...p, lives: 4 } : { ...p, lives: 0 },
        ),
      },
      { type: 'ADVANCE_AFTER_ROUND' },
    );
    injectGameState(ctrl, endGame);
    expect(ctrl.handleReturnToLobby(p2).error?.code).toBe('NOT_HOST');
    expect(ctrl.handleReturnToLobby(p1).error).toBeUndefined();
    const lobbySnap = ctrl.getSnapshotForPlayer(p1)!;
    expect(lobbySnap.status).toBe('LOBBY');
    expect(lobbySnap.gameView).toBeNull();
    expect(lobbySnap.members.map((m) => m.id)).toEqual([p1]);
  });

  it('auto-drives chained bot turns, human turn timeouts, trick advance, and round advance strictly via alarms without external input (including cold hibernation restore)', () => {
    const clock = createClock(1_000_000);
    let ctrl = new RoomController('ALM88', null, { now: clock.now, rng: () => 0.35 });
    const hostId = ctrl.handleJoin({ sessionToken: 'tok_host', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    ctrl.handleAddBot(hostId);
    ctrl.handleAddBot(hostId);
    ctrl.handleUpdateSettings(hostId, {
      initialLives: 5,
      turnTimerSeconds: 20,
      trickPauseMode: '3s',
    });
    ctrl.handleStartGame(hostId);

    let sawBotAction = false;
    let sawTimeoutNotice = false;
    let sawTrickResult = false;
    let sawRoundSummary = false;
    let reachedRound2 = false;

    for (let tick = 0; tick < 80; tick += 1) {
      const nextAlarm = ctrl.getNextAlarmMs();
      expect(nextAlarm).not.toBeNull();

      // Simulate hibernation reload before every alarm with empty roomCode (as when partyserver wakes without this.name)
      const persisted = structuredClone(ctrl.getState());
      ctrl = new RoomController('', persisted, { now: clock.now, rng: () => 0.35 });
      expect(ctrl.getState().roomCode).toBe('ALM88');

      // Also test small early wakeup jitter (20ms early) accepted cleanly via allowEarlyMs
      clock.set(nextAlarm! - 20);
      const taskKind = ctrl.getState().scheduledTask?.kind;
      const res = ctrl.handleAlarm({ allowEarlyMs: 50 });

      expect(res.broadcast).toBe(true);
      if (taskKind === 'bot_turn') sawBotAction = true;
      if (res.notices.some((n) => n.kind === 'timeout')) sawTimeoutNotice = true;

      const view = ctrl.getSnapshotForPlayer(hostId)!.gameView!;
      if (view.phase === 'TRICK_RESULT') sawTrickResult = true;
      if (view.phase === 'ROUND_SUMMARY') sawRoundSummary = true;
      if (view.roundNumber >= 2) {
        reachedRound2 = true;
        break;
      }
    }

    expect(sawBotAction).toBe(true);
    expect(sawTimeoutNotice).toBe(true);
    expect(sawTrickResult).toBe(true);
    expect(sawRoundSummary).toBe(true);
    expect(reachedRound2).toBe(true);

    // Late/stale ready_next_round after ROUND_SUMMARY already advanced is silently ignored (no red error!)
    const staleReady = ctrl.handleReadyNextRound(hostId);
    expect(staleReady.error).toBeUndefined();
    expect(staleReady.broadcast).toBe(false);
  });

  it('uses safety fallback on 1st disconnected turn when turn timer is disabled, then 5s grace and temporary bot on 2nd consecutive turn while preserving reconnect', () => {
    const clock = createClock(300_000);
    const ctrl = new RoomController('GRC22', null, { now: clock.now, rng: () => 0.01 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    // Turn timer disabled ("Nessuno"), with custom lobby botDifficulty='hard'
    ctrl.handleUpdateSettings(p1, {
      turnTimerSeconds: null,
      trickPauseMode: '3s',
      botDifficulty: 'hard',
    });
    ctrl.handleStartGame(p1);
    clock.advance(700);
    ctrl.handleAlarm(); // FINISH_DEALING -> p2 leads (rng 0.01 => p1 is dealer)

    expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.turnPlayerId).toBe(p2);
    expect(ctrl.getNextAlarmMs()).toBeNull(); // no timer while connected

    // Bob disconnects on his 1st turn -> safety fallback timeout (not 5s) armed immediately
    ctrl.handleDisconnect(p2);
    const fallbackDeadline = ctrl.getSnapshotForPlayer(p1)!.turnDeadlineMs!;
    expect(fallbackDeadline - clock.now()).toBe(DISCONNECTED_FIRST_TURN_FALLBACK_MS);
    expect(ctrl.getSnapshotForPlayer(p1)!.turnTotalMs).toBe(DISCONNECTED_FIRST_TURN_FALLBACK_MS);

    // Missed turn 1/2 -> auto move plays, consecutiveDisconnectedTimeouts=1, Bob still human
    clock.set(fallbackDeadline);
    const miss1 = ctrl.handleAlarm();
    expect(miss1.notices.some((n) => n.message.includes('1/2'))).toBe(true);
    const bobAfterMiss1 = ctrl.getState().members.find((m) => m.id === p2)!;
    expect(bobAfterMiss1.isBot).toBe(false);
    expect(bobAfterMiss1.consecutiveDisconnectedTimeouts).toBe(1);
    expect(bobAfterMiss1.sessionToken).toBe('tok_2');

    // Alice bids so turn returns to Bob for trick 1 play
    const validAliceBid = ctrl.getSnapshotForPlayer(p1)!.gameView!.validBids[0];
    ctrl.handleSubmitBid(p1, validAliceBid);
    expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.turnPlayerId).toBe(p2);

    // 2nd consecutive disconnected turn -> short 5s grace timer applies
    const graceDeadline2 = ctrl.getSnapshotForPlayer(p1)!.turnDeadlineMs!;
    expect(graceDeadline2 - clock.now()).toBe(DISCONNECTED_GRACE_MS);
    expect(ctrl.getSnapshotForPlayer(p1)!.turnTotalMs).toBe(DISCONNECTED_GRACE_MS);

    // Missed turn 2/2 -> auto move plays AND Bob is auto-converted into a temporary bot with lobby difficulty & intact sessionToken
    clock.set(graceDeadline2);
    const miss2 = ctrl.handleAlarm();
    expect(miss2.notices.some((n) => n.kind === 'warning')).toBe(true);
    const bobAsBot = ctrl.getState().members.find((m) => m.id === p2)!;
    expect(bobAsBot.isBot).toBe(true);
    expect(bobAsBot.replacedByBot).toBe(true);
    expect(bobAsBot.botDifficulty).toBe('hard');
    expect(bobAsBot.sessionToken).toBe('tok_2');
    expect(ctrl.getState().gameState!.players.find((p) => p.id === p2)!.botDifficulty).toBe('hard');

    // Bob later reconnects via sessionToken -> reclaims human seat and resets consecutiveDisconnectedTimeouts
    const rejoin = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' });
    expect(rejoin.joinedPlayerId).toBe(p2);
    const bobRestored = ctrl.getState().members.find((m) => m.id === p2)!;
    expect(bobRestored.isBot).toBe(false);
    expect(bobRestored.replacedByBot).toBe(false);
    expect(bobRestored.connected).toBe(true);
    expect(bobRestored.consecutiveDisconnectedTimeouts).toBe(0);
    expect(ctrl.getState().gameState!.players.find((p) => p.id === p2)!.isBot).toBe(false);
  });

  it('keeps full configured turn timer on 1st disconnected turn, uses 5s grace on 2nd consecutive turn, and resets counter on reconnect', () => {
    const clock = createClock(400_000);
    const ctrl = new RoomController('TMR22', null, { now: clock.now, rng: () => 0.01 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    ctrl.handleUpdateSettings(p1, {
      turnTimerSeconds: 30,
      trickPauseMode: '3s',
      botDifficulty: 'easy',
    });
    ctrl.handleStartGame(p1);
    clock.advance(700);
    ctrl.handleAlarm(); // FINISH_DEALING -> p2 leads (rng 0.01 => p1 is dealer)

    expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.turnPlayerId).toBe(p2);
    const firstTurnDeadline = ctrl.getSnapshotForPlayer(p1)!.turnDeadlineMs!;
    expect(firstTurnDeadline - clock.now()).toBe(30_000);

    // Bob disconnects 5s into his 1st turn -> keeps full 30s turn deadline (25s remaining), NOT cut to 5s
    clock.advance(5_000);
    ctrl.handleDisconnect(p2);
    const snapAfterDisc = ctrl.getSnapshotForPlayer(p1)!;
    expect(snapAfterDisc.turnDeadlineMs).toBe(firstTurnDeadline);
    expect(snapAfterDisc.turnDeadlineMs! - clock.now()).toBe(25_000);
    expect(snapAfterDisc.turnTotalMs).toBe(30_000);

    // 5s later (still 20s left on turn), alarm must NOT fire yet
    clock.advance(5_000);
    expect(ctrl.handleAlarm().broadcast).toBe(false);

    // Expire the full 30s turn while still disconnected -> auto-move and consecutiveDisconnectedTimeouts = 1
    clock.set(firstTurnDeadline);
    const miss1 = ctrl.handleAlarm();
    expect(miss1.notices.some((n) => n.message.includes('1/2'))).toBe(true);
    expect(ctrl.getState().members.find((m) => m.id === p2)!.consecutiveDisconnectedTimeouts).toBe(1);
    expect(ctrl.getState().members.find((m) => m.id === p2)!.isBot).toBe(false);

    // Alice bids -> 2nd consecutive disconnected turn for Bob starts
    const validAliceBid = ctrl.getSnapshotForPlayer(p1)!.gameView!.validBids[0];
    ctrl.handleSubmitBid(p1, validAliceBid);
    expect(ctrl.getSnapshotForPlayer(p1)!.gameView!.turnPlayerId).toBe(p2);

    // 2nd consecutive disconnected turn uses 5s grace timer instead of 30s
    const secondTurnSnap = ctrl.getSnapshotForPlayer(p1)!;
    expect(secondTurnSnap.turnDeadlineMs! - clock.now()).toBe(DISCONNECTED_GRACE_MS);
    expect(secondTurnSnap.turnTotalMs).toBe(DISCONNECTED_GRACE_MS);

    // Expire 5s grace -> auto-move and temporary bot conversion with sessionToken intact and lobby botDifficulty
    clock.set(secondTurnSnap.turnDeadlineMs!);
    const miss2 = ctrl.handleAlarm();
    expect(miss2.notices.some((n) => n.kind === 'warning')).toBe(true);
    const bobBot = ctrl.getState().members.find((m) => m.id === p2)!;
    expect(bobBot.isBot).toBe(true);
    expect(bobBot.replacedByBot).toBe(true);
    expect(bobBot.botDifficulty).toBe('easy');
    expect(bobBot.sessionToken).toBe('tok_2');

    // Bob reconnects -> restored to human and consecutiveDisconnectedTimeouts reset to 0
    const rejoin = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' });
    expect(rejoin.joinedPlayerId).toBe(p2);
    const bobHuman = ctrl.getState().members.find((m) => m.id === p2)!;
    expect(bobHuman.isBot).toBe(false);
    expect(bobHuman.replacedByBot).toBe(false);
    expect(bobHuman.connected).toBe(true);
    expect(bobHuman.consecutiveDisconnectedTimeouts).toBe(0);
  });

  it('converts a player who explicitly clicks leave_room mid-game immediately into a bot and supports per-bot difficulty in lobby', () => {
    const ctrl = new RoomController('BOT77', null, { rng: () => 0.1 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    ctrl.handleAddBot(p1);
    const botId = ctrl.getSnapshotForPlayer(p1)!.members.find((m) => m.isBot)!.id;

    // Guest cannot change individual bot difficulty
    expect(ctrl.handleSetBotDifficulty(p2, botId, 'hard').error?.code).toBe('NOT_HOST');
    // Host sets bot difficulty individually
    expect(ctrl.handleSetBotDifficulty(p1, botId, 'hard').error).toBeUndefined();
    expect(ctrl.getSnapshotForPlayer(p1)!.members.find((m) => m.id === botId)!.botDifficulty).toBe('hard');

    // Start game -> bot keeps its individual difficulty
    ctrl.handleStartGame(p1);
    expect(ctrl.getState().gameState!.players.find((p) => p.id === botId)!.botDifficulty).toBe('hard');

    // Voluntary leave_room mid-game immediately turns Bob into a bot (connected=true, isBot=true)
    const leaveRes = ctrl.handleLeave(p2);
    expect(leaveRes.broadcast).toBe(true);
    const bobMember = ctrl.getSnapshotForPlayer(p1)!.members.find((m) => m.id === p2)!;
    expect(bobMember.isBot).toBe(true);
    expect(bobMember.connected).toBe(true);
    expect(bobMember.replacedByBot).toBe(true);
  });

  it('preserves original turnDeadlineMs across disconnect and reconnect (F5 refresh) without granting extra seconds', () => {
    const clock = createClock(500_000);
    const ctrl = new RoomController('REF33', null, { now: clock.now, rng: () => 0.01 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    ctrl.handleUpdateSettings(p1, { turnTimerSeconds: 20, trickPauseMode: '3s' });
    ctrl.handleStartGame(p1);

    clock.advance(700);
    ctrl.handleAlarm(); // FINISH_DEALING -> p2 leads (rng 0.01 => p1 is dealer)

    expect(ctrl.getSnapshotForPlayer(p2)!.gameView!.turnPlayerId).toBe(p2);
    const originalDeadline = ctrl.getSnapshotForPlayer(p2)!.turnDeadlineMs!;
    expect(originalDeadline).toBe(clock.now() + 20_000);
    expect(ctrl.getSnapshotForPlayer(p2)!.turnTotalMs).toBe(20_000);

    // 8 seconds pass into Bob's turn (12s remaining) -> Bob refreshes (disconnects)
    // On 1st disconnection with configured turn timer, originalDeadline is preserved (NOT cut to 5s)
    clock.advance(8_000);
    ctrl.handleDisconnect(p2);
    const disconnectedSnap = ctrl.getSnapshotForPlayer(p1)!;
    expect(disconnectedSnap.turnDeadlineMs).toBe(originalDeadline);
    expect(disconnectedSnap.turnTotalMs).toBe(20_000);

    // 2 seconds later (10s elapsed total, 10s left on original deadline), Bob reconnects
    clock.advance(2_000);
    const rejoin = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' });
    expect(rejoin.joinedPlayerId).toBe(p2);

    const reconnectedSnap = ctrl.getSnapshotForPlayer(p2)!;
    expect(reconnectedSnap.turnDeadlineMs).toBe(originalDeadline);
    expect(reconnectedSnap.turnTotalMs).toBe(20_000);
    expect(reconnectedSnap.turnDeadlineMs! - clock.now()).toBe(10_000);

    // Refresh again without prior disconnect (new socket supersedes old) -> still exact original deadline
    clock.advance(3_000);
    ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' });
    expect(ctrl.getSnapshotForPlayer(p2)!.turnDeadlineMs).toBe(originalDeadline);

    // Disconnect with only 2s left on original timer -> grace must NOT extend past originalDeadline
    clock.advance(5_000); // 18s elapsed, 2s left
    ctrl.handleDisconnect(p2);
    expect(ctrl.getSnapshotForPlayer(p1)!.turnDeadlineMs).toBe(originalDeadline);

    // Reconnect after originalDeadline has already expired -> auto-move triggers immediately
    clock.advance(2_500); // 20.5s elapsed
    const lateRejoin = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' });
    expect(lateRejoin.notices.some((n) => n.kind === 'timeout')).toBe(true);
    expect(ctrl.getSnapshotForPlayer(p2)!.gameView!.players.find((p) => p.id === p2)!.bid).not.toBeNull();
  });

  it('transitions directly from TRICK_RESULT to GAME_OVER without stopping on ROUND_SUMMARY or scheduling a 15s timer', () => {
    const clock = createClock(600_000);
    const ctrl = new RoomController('END99', null, { now: clock.now, rng: () => 0.2 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    ctrl.handleUpdateSettings(p1, {
      initialLives: 2,
      endMode: 'last_standing',
      trickPauseMode: '3s',
    });
    ctrl.handleStartGame(p1);

    const g = ctrl.getState().gameState!;
    injectGameState(ctrl, {
      ...g,
      phase: 'TRICK_RESULT',
      roundNumber: 3,
      cardsInRound: 1,
      trickNumber: 1,
      trickWinnerId: p1,
      players: g.players.map((p) =>
        p.id === p1
          ? { ...p, bid: 1, tricksWon: 1, lives: 2, hand: [] }
          : { ...p, bid: 2, tricksWon: 0, lives: 2, hand: [] },
      ),
    });
    ctrl.getState().scheduledTask = {
      kind: 'trick_advance',
      dueAtMs: clock.now() + 3_000,
      durationMs: 3_000,
    };

    clock.advance(3_000);
    const res = ctrl.handleAlarm();
    expect(res.broadcast).toBe(true);
    expect(res.notices.some((n) => n.message.includes('Partita terminata'))).toBe(true);

    const snap = ctrl.getSnapshotForPlayer(p1)!;
    expect(snap.gameView?.phase).toBe('GAME_OVER');
    expect(snap.gameView?.winnerIds).toEqual([p1]);
    expect(snap.gameView?.players.find((p) => p.id === p2)?.eliminatedAtRound).toBe(3);
    expect(snap.gameView?.lastRoundSummary?.roundNumber).toBe(3);
    expect(snap.roundSummaryDeadlineMs).toBeNull();
    expect(ctrl.getNextAlarmMs()).toBeNull();
  });

  it('handles chat send/broadcast, trimming, 160-char max length, non-member/empty filtering, and spectator tag', () => {
    const clock = createClock(700_000);
    const ctrl = new RoomController('CHT11', null, { now: clock.now, rng: () => 0.2 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    ctrl.handleAddBot(p1);
    const botId = ctrl.getSnapshotForPlayer(p1)!.members.find((m) => m.isBot)!.id;

    // Non-members, bots, and whitespace-only messages are silently ignored
    expect(ctrl.handleChatSend('stranger', 'Ciao').chatMessage).toBeUndefined();
    expect(ctrl.handleChatSend('stranger', 'Ciao').error).toBeUndefined();
    expect(ctrl.handleChatSend(botId, 'Beep').chatMessage).toBeUndefined();
    expect(ctrl.handleChatSend(p1, '   \n\t  ').chatMessage).toBeUndefined();
    expect(ctrl.handleChatSend(p1, '   ').error).toBeUndefined();

    // Valid lobby message is trimmed and returned for broadcast with isSpectator=false
    const res1 = ctrl.handleChatSend(p1, '  Ciao a tutti!\nPronti?  ');
    expect(res1.error).toBeUndefined();
    expect(res1.broadcast).toBe(false);
    expect(res1.chatMessage).toEqual({
      id: 'c_1',
      senderId: p1,
      senderName: 'Alice',
      text: 'Ciao a tutti! Pronti?',
      timestamp: 700_000,
      isSpectator: false,
    });

    // Long message is clamped to CHAT_MAX_LENGTH (160 chars)
    const longInput = `  ${'A'.repeat(220)}  `;
    const resLong = ctrl.handleChatSend(p2, longInput);
    expect(resLong.error).toBeUndefined();
    expect(resLong.chatMessage?.text).toHaveLength(CHAT_MAX_LENGTH);
    expect(resLong.chatMessage?.text).toBe('A'.repeat(CHAT_MAX_LENGTH));

    // Boundary emoji (UTF-16 surrogate pair) is never split into a broken code unit
    const emojiBoundary = `${'x'.repeat(CHAT_MAX_LENGTH - 1)}👏`;
    const resEmoji = ctrl.handleChatSend(p2, emojiBoundary);
    expect(resEmoji.chatMessage?.text).toBe('x'.repeat(CHAT_MAX_LENGTH - 1));

    // Start game and eliminate Bob -> Bob's chat messages are flagged isSpectator=true
    ctrl.handleStartGame(p1);
    const g = ctrl.getState().gameState!;
    injectGameState(ctrl, {
      ...g,
      players: g.players.map((p) => (p.id === p2 ? { ...p, lives: 0, eliminated: true } : p)),
    });

    clock.advance(5_000);
    const activeRes = ctrl.handleChatSend(p1, 'Bella mano!');
    const spectatorRes = ctrl.handleChatSend(p2, 'Tifo da fuori!');
    expect(activeRes.chatMessage?.isSpectator).toBe(false);
    expect(spectatorRes.chatMessage?.isSpectator).toBe(true);
  });

  it('caps chat history to last 50 messages, persists across snapshot & hibernation, and clears on room destruction', () => {
    const clock = createClock(800_000);
    let ctrl = new RoomController('CHT50', null, { now: clock.now, rng: () => 0.2 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;

    // Send 60 messages spaced outside the rate-limit window
    for (let i = 1; i <= 60; i += 1) {
      clock.advance(2_000);
      const res = ctrl.handleChatSend(p1, `Msg #${i}`);
      expect(res.error).toBeUndefined();
      expect(res.chatMessage?.text).toBe(`Msg #${i}`);
    }

    // Snapshot exposes strictly the latest 50 messages (#11..#60)
    const snap1 = ctrl.getSnapshotForPlayer(p1)!;
    expect(snap1.chatHistory).toHaveLength(CHAT_HISTORY_LIMIT);
    expect(snap1.chatHistory[0].text).toBe('Msg #11');
    expect(snap1.chatHistory[CHAT_HISTORY_LIMIT - 1].text).toBe('Msg #60');

    // Simulate Durable Object hibernation restore + new player joining
    const persisted = structuredClone(ctrl.getState());
    ctrl = new RoomController('', persisted, { now: clock.now, rng: () => 0.2 });
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;
    const bobSnap = ctrl.getSnapshotForPlayer(p2)!;
    expect(bobSnap.chatHistory).toHaveLength(CHAT_HISTORY_LIMIT);
    expect(bobSnap.chatHistory[0].text).toBe('Msg #11');
    expect(bobSnap.chatHistory[CHAT_HISTORY_LIMIT - 1].text).toBe('Msg #60');

    // Destroy room (all humans leave) -> chat history wiped and storage cleared
    ctrl.handleLeave(p2);
    const destroyRes = ctrl.handleLeave(p1);
    expect(destroyRes.shouldClearStorage).toBe(true);
    expect(ctrl.getState().chatHistory).toEqual([]);
  });

  it('enforces per-player chat rate limit without affecting other players and recovers after window expires', () => {
    const clock = createClock(900_000);
    const ctrl = new RoomController('CHT99', null, { now: clock.now, rng: () => 0.2 });
    const p1 = ctrl.handleJoin({ sessionToken: 'tok_1', nickname: 'Alice', intent: 'create' }).joinedPlayerId!;
    const p2 = ctrl.handleJoin({ sessionToken: 'tok_2', nickname: 'Bob', intent: 'join' }).joinedPlayerId!;

    // First 4 messages within 4s succeed
    for (let i = 1; i <= CHAT_RATE_LIMIT_MAX_MESSAGES; i += 1) {
      const res = ctrl.handleChatSend(p1, `Spam ${i}`);
      expect(res.error).toBeUndefined();
      expect(res.chatMessage?.text).toBe(`Spam ${i}`);
      clock.advance(500);
    }

    // 5th message within the 4s window is rejected with CHAT_RATE_LIMITED
    const blocked = ctrl.handleChatSend(p1, 'Spam 5');
    expect(blocked.error?.code).toBe('CHAT_RATE_LIMITED');
    expect(blocked.chatMessage).toBeUndefined();

    // Another player is completely unaffected by p1's rate limit
    const bobRes = ctrl.handleChatSend(p2, 'Io posso scrivere!');
    expect(bobRes.error).toBeUndefined();
    expect(bobRes.chatMessage?.text).toBe('Io posso scrivere!');

    // Once the first timestamp ages past CHAT_RATE_LIMIT_WINDOW_MS, p1 can send again
    clock.set(900_000 + CHAT_RATE_LIMIT_WINDOW_MS);
    const recovered = ctrl.handleChatSend(p1, 'Di nuovo attivo');
    expect(recovered.error).toBeUndefined();
    expect(recovered.chatMessage?.text).toBe('Di nuovo attivo');
  });
});
