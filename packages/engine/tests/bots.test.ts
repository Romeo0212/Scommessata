import { describe, expect, it } from 'vitest';
import {
  applyAction,
  chooseBotBlindAce,
  chooseBotCard,
  createInitialState,
  getBotAction,
  getPlayerView,
} from '../src/index.js';
import type { BotDifficulty, Card, EndConditionMode, GameState, PlayerSetup } from '../src/index.js';

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function card(id: Card['id']): Card {
  const [v, suit] = id.split('_');
  return { id, suit: suit as Card['suit'], value: Number(v) as Card['value'] };
}

function simulateBotGame(
  playerCount: number,
  difficulty: BotDifficulty,
  endMode: EndConditionMode,
  seed: number,
): GameState {
  const rng = makeSeededRng(seed);
  const players: PlayerSetup[] = Array.from({ length: playerCount }, (_, i) => ({
    id: `bot_${i + 1}`,
    name: `Bot ${i + 1}`,
    isBot: true,
    botDifficulty: difficulty,
  }));

  let state = createInitialState(players, {
    initialLives: endMode === 'last_standing' ? 4 : 5,
    endMode,
    fixedCyclesCount: 2,
  });
  state = applyAction(state, { type: 'START_GAME' }, rng);

  let steps = 0;
  const maxSteps = 5000;
  while (state.phase !== 'GAME_OVER') {
    steps += 1;
    if (steps > maxSteps) {
      throw new Error(`Simulation stalled at phase=${state.phase}, round=${state.roundNumber}`);
    }

    if (state.phase === 'DEALING') {
      state = applyAction(state, { type: 'FINISH_DEALING' }, rng);
    } else if (state.phase === 'BLIND_REVEAL') {
      state = applyAction(state, { type: 'RESOLVE_BLIND_REVEAL' }, rng);
    } else if (state.phase === 'TRICK_RESULT') {
      state = applyAction(state, { type: 'ADVANCE_AFTER_TRICK' }, rng);
    } else if (state.phase === 'ROUND_SUMMARY') {
      state = applyAction(state, { type: 'ADVANCE_AFTER_ROUND' }, rng);
    } else if (state.phase === 'BLIND_ACE_CHOICE' && state.blindAcePlayerId) {
      const action = getBotAction(state, state.blindAcePlayerId, rng);
      if (!action) throw new Error('Expected bot action for BLIND_ACE_CHOICE');
      state = applyAction(state, action, rng);
    } else if (state.turnPlayerId) {
      const action = getBotAction(state, state.turnPlayerId, rng);
      if (!action) throw new Error(`Expected bot action for phase=${state.phase}`);
      state = applyAction(state, action, rng);
    } else {
      throw new Error(`Unhandled state phase=${state.phase}`);
    }
  }

  return state;
}

describe('bots', () => {
  const playerCounts = [2, 4, 5, 8];
  const difficulties: BotDifficulty[] = ['easy', 'medium', 'hard'];
  const modes: EndConditionMode[] = ['first_out', 'fixed_cycles', 'last_standing'];

  it('completes full games without stalls across 2, 4, 5, 8 players, all difficulties, and all end modes', () => {
    let seed = 100;
    for (const count of playerCounts) {
      for (const difficulty of difficulties) {
        for (const mode of modes) {
          seed += 17;
          const finalState = simulateBotGame(count, difficulty, mode, seed);
          expect(finalState.phase).toBe('GAME_OVER');
          expect(finalState.winnerIds.length).toBeGreaterThanOrEqual(1);
          expect(finalState.winnerIds.length).toBeLessThanOrEqual(count);
        }
      }
    }
  });

  it('chooses HIGH when bid === 1 and LOW when bid === 0 in blind Ace choice', () => {
    const base = createInitialState(
      [
        { id: 'b1', name: 'Bot 1', isBot: true, botDifficulty: 'hard' },
        { id: 'b2', name: 'Bot 2', isBot: true, botDifficulty: 'hard' },
      ],
      { initialLives: 5 },
    );

    const stateBid1: GameState = {
      ...base,
      phase: 'BLIND_ACE_CHOICE',
      isBlindRound: true,
      cardsInRound: 1,
      blindAcePlayerId: 'b1',
      players: [
        { ...base.players[0], hand: [card('1_DENARI')], bid: 1 },
        { ...base.players[1], hand: [card('5_COPPE')], bid: 0 },
      ],
    };
    expect(chooseBotBlindAce(getPlayerView(stateBid1, 'b1'))).toBe('HIGH');

    const stateBid0: GameState = {
      ...stateBid1,
      players: [
        { ...base.players[0], hand: [card('1_DENARI')], bid: 0 },
        { ...base.players[1], hand: [card('5_COPPE')], bid: 1 },
      ],
    };
    expect(chooseBotBlindAce(getPlayerView(stateBid0, 'b1'))).toBe('LOW');
  });

  it('hard bot plays Ace of Denari LOW to dodge winning when bid === tricksWon', () => {
    const base = createInitialState(
      [
        { id: 'b1', name: 'Bot 1', isBot: true, botDifficulty: 'hard' },
        { id: 'b2', name: 'Bot 2', isBot: true, botDifficulty: 'hard' },
      ],
      { initialLives: 5 },
    );

    const state: GameState = {
      ...base,
      phase: 'PLAYING_TRICK',
      cardsInRound: 1,
      trickNumber: 1,
      turnPlayerId: 'b2',
      currentTrick: [{ playerId: 'b1', card: card('2_BASTONI'), power: 2 }],
      players: [
        { ...base.players[0], hand: [], bid: 1, tricksWon: 0 },
        { ...base.players[1], hand: [card('1_DENARI')], bid: 0, tricksWon: 0 },
      ],
    };

    const decision = chooseBotCard(getPlayerView(state, 'b2'), 'hard');
    expect(decision).toEqual({ cardId: '1_DENARI', aceChoice: 'LOW' });
  });
});
