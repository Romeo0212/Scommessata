import { describe, expect, it } from 'vitest';
import {
  applyAction,
  buildDefaultLobbyName,
  createInitialState,
  generateRoomCode,
  getSuggestedAction,
  isValidRoomCode,
  LOBBY_NAME_MAX_LENGTH,
  normalizeLobbyName,
  normalizeLobbyNameKey,
  normalizeRoomCode,
  replacePlayerWithBot,
  resolveLobbyListed,
  restoreBotToHuman,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  validateLobbyName,
} from '../src/index.js';
import type {
  Card,
  ClientMessage,
  GameState,
  JoinMode,
  RoomErrorCode,
  ServerMessage,
} from '../src/index.js';

function card(id: Card['id']): Card {
  const [v, suit] = id.split('_');
  return { id, suit: suit as Card['suit'], value: Number(v) as Card['value'] };
}

describe('multiplayer engine helpers', () => {
  it('generates and validates 5-char unambiguous room codes without O/0/I/1', () => {
    for (let i = 0; i < 40; i += 1) {
      const code = generateRoomCode();
      expect(code).toHaveLength(ROOM_CODE_LENGTH);
      expect(isValidRoomCode(code)).toBe(true);
      expect(code).not.toMatch(/[01IO]/);
      for (const ch of code) {
        expect(ROOM_CODE_ALPHABET.includes(ch)).toBe(true);
      }
    }

    expect(normalizeRoomCode(' k7-m9 p ')).toBe('K7M9P');
    expect(isValidRoomCode('K7M9P')).toBe(true);
    expect(isValidRoomCode('K7M9O')).toBe(false);
    expect(isValidRoomCode('K7M90')).toBe(false);
    expect(isValidRoomCode('K7M9I')).toBe(false);
    expect(isValidRoomCode('K7M91')).toBe(false);
    expect(isValidRoomCode('K7M9')).toBe(false);
    expect(isValidRoomCode('K7M9PP')).toBe(false);
  });

  it('suggests legal actions for human players across bidding, playing, and blind ace choice', () => {
    const base = createInitialState([
      { id: 'h1', name: 'Alice', isBot: false },
      { id: 'h2', name: 'Bob', isBot: false },
    ]);
    let state = applyAction(base, { type: 'START_GAME' }, () => 0.9); // h2 dealer, h1 leads
    state = applyAction(state, { type: 'FINISH_DEALING' });

    // Human bidding
    const bidAction = getSuggestedAction(state, 'h1', 'medium');
    expect(bidAction?.type).toBe('SUBMIT_BID');
    state = applyAction(state, bidAction!);

    // Dealer forbidden bid respected
    const dealerBid = getSuggestedAction(state, 'h2', 'hard');
    expect(dealerBid?.type).toBe('SUBMIT_BID');
    state = applyAction(state, dealerBid!);
    expect(state.phase).toBe('PLAYING_TRICK');

    // Human card play including Ace of Denari requires aceChoice
    const aceState: GameState = {
      ...state,
      turnPlayerId: 'h1',
      currentTrick: [],
      players: [
        { ...state.players[0], bid: 1, tricksWon: 0, hand: [card('1_DENARI')] },
        { ...state.players[1], bid: 0, tricksWon: 0, hand: [card('3_BASTONI')] },
      ],
    };
    const playAction = getSuggestedAction(aceState, 'h1', 'medium');
    expect(playAction).toEqual({
      type: 'PLAY_CARD',
      playerId: 'h1',
      cardId: '1_DENARI',
      aceChoice: 'HIGH',
    });

    // Blind Ace choice
    const blindAceState: GameState = {
      ...aceState,
      phase: 'BLIND_ACE_CHOICE',
      isBlindRound: true,
      cardsInRound: 1,
      blindAcePlayerId: 'h1',
      turnPlayerId: 'h1',
      players: [
        { ...aceState.players[0], bid: 0, hand: [card('1_DENARI')] },
        { ...aceState.players[1], bid: 1, hand: [card('10_DENARI')] },
      ],
    };
    expect(getSuggestedAction(blindAceState, 'h1', 'medium')).toEqual({
      type: 'CHOOSE_BLIND_ACE',
      playerId: 'h1',
      aceChoice: 'LOW',
    });
  });

  it('replaces a player with a bot and restores human control cleanly', () => {
    const base = createInitialState([
      { id: 'p1', name: 'Alice', isBot: false },
      { id: 'p2', name: 'Bob', isBot: false },
    ]);

    const replaced = replacePlayerWithBot(base, 'p2', 'hard');
    expect(replaced.players[1].isBot).toBe(true);
    expect(replaced.players[1].botDifficulty).toBe('hard');
    expect(base.players[1].isBot).toBe(false);

    const restored = restoreBotToHuman(replaced, 'p2');
    expect(restored.players[1].isBot).toBe(false);
    expect(restored.players[1].botDifficulty).toBeUndefined();
    expect(() => replacePlayerWithBot(base, 'missing', 'easy')).toThrow();
    expect(() => restoreBotToHuman(base, 'missing')).toThrow();
  });

  it('uses individual botDifficulty with config.botDifficulty as fallback', () => {
    const state = createInitialState(
      [
        { id: 'b1', name: 'Bot Easy', isBot: true, botDifficulty: 'easy' },
        { id: 'b2', name: 'Bot Fallback', isBot: true },
        { id: 'b3', name: 'Bot Hard', isBot: true, botDifficulty: 'hard' },
      ],
      { botDifficulty: 'hard' },
    );

    expect(state.config.botDifficulty).toBe('hard');
    expect(state.players[0].botDifficulty).toBe('easy');
    expect(state.players[1].botDifficulty).toBeUndefined();
    expect(state.players[2].botDifficulty).toBe('hard');

    let running = applyAction(state, { type: 'START_GAME' }, () => 0.1);
    running = applyAction(running, { type: 'FINISH_DEALING' });

    // Every bot produces a valid action via getSuggestedAction using its own or fallback difficulty
    for (let step = 0; step < 3; step += 1) {
      const turnId = running.turnPlayerId!;
      const action = getSuggestedAction(running, turnId);
      expect(action?.type).toBe('SUBMIT_BID');
      running = applyAction(running, action!);
    }
    expect(running.phase).toBe('PLAYING_TRICK');
  });

  it('normalizes and validates lobby names (2-32 chars, collapsed spaces, case-insensitive key)', () => {
    expect(normalizeLobbyName('  Tavolo   degli\tAmici\n ')).toBe('Tavolo degli Amici');
    expect(normalizeLobbyNameKey('  TAVOLO   Degli Amici ')).toBe('tavolo degli amici');

    const ok = validateLobbyName('  Serata   Carte  ');
    expect(ok).toEqual({ ok: true, name: 'Serata Carte', key: 'serata carte' });

    const tooShort = validateLobbyName('  A  ');
    expect(tooShort.ok).toBe(false);
    if (!tooShort.ok) {
      expect(tooShort.code).toBe('INVALID_LOBBY_NAME');
    }

    const tooLong = validateLobbyName('x'.repeat(LOBBY_NAME_MAX_LENGTH + 1));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.code).toBe('INVALID_LOBBY_NAME');
    }

    expect(buildDefaultLobbyName('Mario')).toBe('Tavolo di Mario');
    expect(buildDefaultLobbyName('   ')).toBe('Tavolo Scommessata');
    expect(buildDefaultLobbyName('A'.repeat(40)).length).toBeLessThanOrEqual(LOBBY_NAME_MAX_LENGTH);
  });

  it('resolves lobby listed flag (always true for public, defaults to true for private)', () => {
    expect(resolveLobbyListed('public')).toBe(true);
    expect(resolveLobbyListed('public', true)).toBe(true);
    expect(resolveLobbyListed('public', false)).toBe(true);
    expect(resolveLobbyListed('private')).toBe(true);
    expect(resolveLobbyListed('private', true)).toBe(true);
    expect(resolveLobbyListed('private', false)).toBe(false);
  });

  it('exposes joinMode, clientId, kick_player, kicked event, and dedicated error codes in protocol types', () => {
    const publicMode: JoinMode = 'public_list';
    const codeMode: JoinMode = 'code';

    const joinMsg: ClientMessage = {
      type: 'join',
      sessionToken: 'tok_1234',
      nickname: 'Alice',
      clientId: 'cid_1234',
      joinMode: publicMode,
      intent: 'join',
    };
    const kickMsg: ClientMessage = {
      type: 'kick_player',
      targetPlayerId: 'p_2',
    };
    const kickedEvent: ServerMessage = {
      type: 'kicked',
      reason: "Sei stato rimosso dalla lobby dall'host.",
    };
    const errCodes: RoomErrorCode[] = ['LOBBY_NOW_PRIVATE', 'PLAYER_KICKED'];

    expect(joinMsg.joinMode).toBe('public_list');
    expect(codeMode).toBe('code');
    expect(joinMsg.clientId).toBe('cid_1234');
    expect(kickMsg.targetPlayerId).toBe('p_2');
    expect(kickedEvent.type).toBe('kicked');
    expect(errCodes).toEqual(['LOBBY_NOW_PRIVATE', 'PLAYER_KICKED']);
  });
});
