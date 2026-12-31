import { describe, expect, it } from 'vitest';
import {
  applyAction,
  createInitialState,
  getDealer,
  getFinalRanking,
  getForbiddenBid,
  getPlayerView,
  getValidBids,
} from '../src/index.js';
import type { Card, GameState, PlayerSetup } from '../src/index.js';

function makePlayers(count: number): PlayerSetup[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    isBot: false,
  }));
}

function card(id: Card['id']): Card {
  const [v, suit] = id.split('_');
  return { id, suit: suit as Card['suit'], value: Number(v) as Card['value'] };
}

function startWithDealer(count: number, dealerSeat: number, config?: Parameters<typeof createInitialState>[1]): GameState {
  const state = createInitialState(makePlayers(count), config);
  const rngForDealer = () => (dealerSeat + 0.01) / count;
  const dealt = applyAction(state, { type: 'START_GAME' }, rngForDealer);
  return applyAction(dealt, { type: 'FINISH_DEALING' });
}

describe('game rules & FSM', () => {
  it('enforces the dealer forbidden bid when 0 <= C - S <= C and removes it when S > C', () => {
    let state = startWithDealer(3, 2); // dealer is p3, order p1 -> p2 -> p3, C=5
    state = applyAction(state, { type: 'SUBMIT_BID', playerId: 'p1', bid: 2 });
    state = applyAction(state, { type: 'SUBMIT_BID', playerId: 'p2', bid: 1 });

    expect(state.turnPlayerId).toBe('p3');
    expect(getForbiddenBid(state, 'p3')).toBe(2);
    expect(getValidBids(state, 'p3')).toEqual([0, 1, 3, 4, 5]);
    expect(() => applyAction(state, { type: 'SUBMIT_BID', playerId: 'p3', bid: 2 })).toThrow();

    // Case S > C: no forbidden bid
    let state2 = startWithDealer(3, 2);
    state2 = applyAction(state2, { type: 'SUBMIT_BID', playerId: 'p1', bid: 4 });
    state2 = applyAction(state2, { type: 'SUBMIT_BID', playerId: 'p2', bid: 3 });

    expect(getForbiddenBid(state2, 'p3')).toBeNull();
    expect(getValidBids(state2, 'p3')).toEqual([0, 1, 2, 3, 4, 5]);
    state2 = applyAction(state2, { type: 'SUBMIT_BID', playerId: 'p3', bid: 0 });
    expect(state2.phase).toBe('PLAYING_TRICK');
  });

  it('resolves normal trick with Ace of Denari HIGH beating 10_DENARI and LOW losing to 1_BASTONI', () => {
    let state = startWithDealer(2, 1); // p1 leads, p2 is dealer
    state = {
      ...state,
      phase: 'PLAYING_TRICK',
      cardsInRound: 2,
      trickNumber: 1,
      trickLeaderId: 'p1',
      turnPlayerId: 'p1',
      players: state.players.map((p) => {
        if (p.id === 'p1') return { ...p, bid: 1, hand: [card('1_DENARI'), card('10_DENARI')] };
        return { ...p, bid: 1, hand: [card('10_DENARI'), card('1_BASTONI')] };
      }),
    };

    // Trick 1: 1_DENARI HIGH vs 10_DENARI -> p1 wins
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 'p1', cardId: '1_DENARI', aceChoice: 'HIGH' });
    state = applyAction(state, { type: 'PLAY_CARD', playerId: 'p2', cardId: '10_DENARI' });
    expect(state.phase).toBe('TRICK_RESULT');
    expect(state.trickWinnerId).toBe('p1');

    // Trick 2: 1_DENARI LOW vs 1_BASTONI -> p2 wins
    let lowState: GameState = {
      ...state,
      phase: 'PLAYING_TRICK',
      trickNumber: 2,
      currentTrick: [],
      trickWinnerId: null,
      turnPlayerId: 'p1',
      players: state.players.map((p) => {
        if (p.id === 'p1') return { ...p, hand: [card('1_DENARI')], tricksWon: 0 };
        return { ...p, hand: [card('1_BASTONI')], tricksWon: 0 };
      }),
    };
    lowState = applyAction(lowState, { type: 'PLAY_CARD', playerId: 'p1', cardId: '1_DENARI', aceChoice: 'LOW' });
    lowState = applyAction(lowState, { type: 'PLAY_CARD', playerId: 'p2', cardId: '1_BASTONI' });
    expect(lowState.phase).toBe('TRICK_RESULT');
    expect(lowState.trickWinnerId).toBe('p2');
  });

  it('handles blind 1-card round visibility and BLIND_ACE_CHOICE for HIGH and LOW', () => {
    const base = startWithDealer(3, 2);
    const blindBidding: GameState = {
      ...base,
      phase: 'BIDDING',
      roundNumber: 5,
      roundSequenceIndex: 4,
      cardsInRound: 1,
      isBlindRound: true,
      turnPlayerId: 'p1',
      players: base.players.map((p) => {
        if (p.id === 'p1') return { ...p, hand: [card('1_DENARI')], bid: null, tricksWon: 0 };
        if (p.id === 'p2') return { ...p, hand: [card('1_BASTONI')], bid: null, tricksWon: 0 };
        return { ...p, hand: [card('10_DENARI')], bid: null, tricksWon: 0 };
      }),
    };

    // During BIDDING in blind round: p1 sees opponents' cards, NOT own card
    const p1View = getPlayerView(blindBidding, 'p1');
    expect(p1View.players[0].visibleHand).toEqual([null]);
    expect(p1View.players[1].visibleHand[0]?.id).toBe('1_BASTONI');
    expect(p1View.players[2].visibleHand[0]?.id).toBe('10_DENARI');

    // Finish bidding (valid for dealer p3: 1 - (1+0) = 0 forbidden -> bids 1)
    let state = applyAction(blindBidding, { type: 'SUBMIT_BID', playerId: 'p1', bid: 1 });
    state = applyAction(state, { type: 'SUBMIT_BID', playerId: 'p2', bid: 0 });
    state = applyAction(state, { type: 'SUBMIT_BID', playerId: 'p3', bid: 1 });
    expect(state.phase).toBe('BLIND_REVEAL');

    // After reveal, own card is visible
    expect(getPlayerView(state, 'p1').players[0].visibleHand[0]?.id).toBe('1_DENARI');

    // Resolve reveal -> enters BLIND_ACE_CHOICE for p1
    state = applyAction(state, { type: 'RESOLVE_BLIND_REVEAL' });
    expect(state.phase).toBe('BLIND_ACE_CHOICE');
    expect(state.blindAcePlayerId).toBe('p1');

    // HIGH: p1 beats 10_DENARI
    const highResult = applyAction(state, { type: 'CHOOSE_BLIND_ACE', playerId: 'p1', aceChoice: 'HIGH' });
    expect(highResult.phase).toBe('TRICK_RESULT');
    expect(highResult.trickWinnerId).toBe('p1');

    // LOW: p1 loses to 1_BASTONI, 10_DENARI wins
    const lowResult = applyAction(state, { type: 'CHOOSE_BLIND_ACE', playerId: 'p1', aceChoice: 'LOW' });
    expect(lowResult.phase).toBe('TRICK_RESULT');
    expect(lowResult.trickWinnerId).toBe('p3');
  });

  it('skips BLIND_ACE_CHOICE when no Ace of Denari is in the blind round', () => {
    const base = startWithDealer(2, 1);
    let state: GameState = {
      ...base,
      phase: 'BLIND_REVEAL',
      roundNumber: 5,
      roundSequenceIndex: 4,
      cardsInRound: 1,
      isBlindRound: true,
      turnPlayerId: null,
      players: base.players.map((p) => {
        if (p.id === 'p1') return { ...p, hand: [card('9_COPPE')], bid: 0, tricksWon: 0 };
        return { ...p, hand: [card('2_DENARI')], bid: 0, tricksWon: 0 };
      }),
    };

    state = applyAction(state, { type: 'RESOLVE_BLIND_REVEAL' });
    expect(state.phase).toBe('TRICK_RESULT');
    expect(state.trickWinnerId).toBe('p2');
  });

  it('triggers dealer skip (+2) when wrapping 1 -> 5 with exactly 5 active players, and not with 4 or 6', () => {
    const makeRoundSummary = (count: number, dealerSeat: number, eliminatedSeats: number[] = []): GameState => {
      const base = createInitialState(makePlayers(count), {
        initialLives: 10,
        endMode: eliminatedSeats.length > 0 ? 'last_standing' : 'fixed_cycles',
        fixedCyclesCount: 3,
      });
      return {
        ...base,
        phase: 'ROUND_SUMMARY',
        roundNumber: 5,
        cycleNumber: 1,
        roundSequenceIndex: 4,
        cardsInRound: 1,
        isBlindRound: true,
        dealerSeatIndex: dealerSeat,
        players: base.players.map((p) => ({
          ...p,
          eliminated: eliminatedSeats.includes(p.seatIndex),
          lives: eliminatedSeats.includes(p.seatIndex) ? 0 : 10,
        })),
      };
    };

    // 5 players: seat 1 -> seat 3 (+2)
    const next5 = applyAction(makeRoundSummary(5, 1), { type: 'ADVANCE_AFTER_ROUND' });
    expect(next5.cardsInRound).toBe(5);
    expect(next5.cycleNumber).toBe(2);
    expect(next5.dealerSkipTriggered).toBe(true);
    expect(next5.dealerSeatIndex).toBe(3);
    expect(getDealer(next5).id).toBe('p4');

    // 4 players: seat 1 -> seat 2 (+1)
    const next4 = applyAction(makeRoundSummary(4, 1), { type: 'ADVANCE_AFTER_ROUND' });
    expect(next4.dealerSkipTriggered).toBe(false);
    expect(next4.dealerSeatIndex).toBe(2);

    // 6 players: seat 1 -> seat 2 (+1)
    const next6 = applyAction(makeRoundSummary(6, 1), { type: 'ADVANCE_AFTER_ROUND' });
    expect(next6.dealerSkipTriggered).toBe(false);
    expect(next6.dealerSeatIndex).toBe(2);

    // 6 players with 1 eliminated -> 5 active! From seat 1, skipping seat 2 (eliminated) and seat 3 -> seat 4
    const next6to5 = applyAction(makeRoundSummary(6, 1, [2]), { type: 'ADVANCE_AFTER_ROUND' });
    expect(next6to5.dealerSkipTriggered).toBe(true);
    expect(next6to5.dealerSeatIndex).toBe(4);
  });

  it('calculates lives lost as |bid - tricksWon|, transitions directly to GAME_OVER when ended, and supports all 3 end modes + ex-aequo ties', () => {
    // 1) first_out with ex-aequo tie -> transitions directly to GAME_OVER on ADVANCE_AFTER_TRICK
    let s1 = createInitialState(makePlayers(3), { initialLives: 5, endMode: 'first_out' });
    s1 = {
      ...s1,
      phase: 'TRICK_RESULT',
      roundNumber: 1,
      cycleNumber: 1,
      roundSequenceIndex: 0,
      cardsInRound: 1,
      trickNumber: 1,
      trickWinnerId: 'p1',
      players: [
        { ...s1.players[0], bid: 1, tricksWon: 1, lives: 5 }, // loss 0 -> 5
        { ...s1.players[1], bid: 1, tricksWon: 1, lives: 5 }, // loss 0 -> 5
        { ...s1.players[2], bid: 5, tricksWon: 0, lives: 5 }, // loss 5 -> 0
      ],
    };
    s1 = applyAction(s1, { type: 'ADVANCE_AFTER_TRICK' });
    expect(s1.phase).toBe('GAME_OVER');
    expect(s1.players[0].lives).toBe(5);
    expect(s1.players[2].lives).toBe(0);
    expect(s1.lastRoundSummary?.players[2].livesLost).toBe(5);
    expect(s1.winnerIds).toEqual(['p1', 'p2']);

    // 2) fixed_cycles on final round of final cycle -> transitions directly to GAME_OVER with negative ex-aequo tie
    let s2 = createInitialState(makePlayers(2), { initialLives: 1, endMode: 'fixed_cycles', fixedCyclesCount: 1 });
    s2 = {
      ...s2,
      phase: 'TRICK_RESULT',
      roundNumber: 5,
      cycleNumber: 1,
      roundSequenceIndex: 4,
      cardsInRound: 1,
      trickNumber: 1,
      trickWinnerId: 'p1',
      players: [
        { ...s2.players[0], bid: 3, tricksWon: 1, lives: 1 }, // loss 2 -> -1
        { ...s2.players[1], bid: 2, tricksWon: 0, lives: 1 }, // loss 2 -> -1
      ],
    };
    s2 = applyAction(s2, { type: 'ADVANCE_AFTER_TRICK' });
    expect(s2.phase).toBe('GAME_OVER');
    expect(s2.lastRoundSummary?.roundNumber).toBe(5);
    expect(s2.winnerIds).toEqual(['p1', 'p2']);

    // 3) last_standing: simultaneous elimination results in direct GAME_OVER + ex-aequo tie
    let s3 = createInitialState(makePlayers(2), { initialLives: 2, endMode: 'last_standing' });
    s3 = {
      ...s3,
      phase: 'TRICK_RESULT',
      roundNumber: 1,
      cycleNumber: 1,
      roundSequenceIndex: 0,
      cardsInRound: 1,
      trickNumber: 1,
      trickWinnerId: 'p1',
      players: [
        { ...s3.players[0], bid: 3, tricksWon: 1, lives: 2 }, // loss 2 -> 0
        { ...s3.players[1], bid: 2, tricksWon: 0, lives: 2 }, // loss 2 -> 0
      ],
    };
    s3 = applyAction(s3, { type: 'ADVANCE_AFTER_TRICK' });
    expect(s3.phase).toBe('GAME_OVER');
    expect(s3.lastRoundSummary?.players.every((p) => p.eliminatedNow)).toBe(true);
    expect(s3.winnerIds).toEqual(['p1', 'p2']);
  });

  it('ranks last_standing players by elimination order (later -1 life beats earlier 0 lives) with lives tiebreaker within the same round', () => {
    let state = createInitialState(makePlayers(4), { initialLives: 3, endMode: 'last_standing' });

    // Round 2: p2 is eliminated with 0 lives (p1, p3, p4 stay alive) -> ROUND_SUMMARY
    state = {
      ...state,
      phase: 'TRICK_RESULT',
      roundNumber: 2,
      cycleNumber: 1,
      roundSequenceIndex: 1,
      cardsInRound: 1,
      trickNumber: 1,
      trickWinnerId: 'p1',
      players: [
        { ...state.players[0], bid: 1, tricksWon: 1, lives: 3 }, // stays 3
        { ...state.players[1], bid: 3, tricksWon: 0, lives: 3 }, // drops to 0 -> eliminated at round 2
        { ...state.players[2], bid: 0, tricksWon: 0, lives: 2 }, // stays 2
        { ...state.players[3], bid: 0, tricksWon: 0, lives: 2 }, // stays 2
      ],
    };
    state = applyAction(state, { type: 'ADVANCE_AFTER_TRICK' });
    expect(state.phase).toBe('ROUND_SUMMARY');
    expect(state.players[1].eliminated).toBe(true);
    expect(state.players[1].eliminatedAtRound).toBe(2);

    // Round 5: p3 (lives -1) and p4 (lives -2) are both eliminated, p1 survives with 1 life -> direct GAME_OVER
    state = {
      ...state,
      phase: 'TRICK_RESULT',
      roundNumber: 5,
      cycleNumber: 1,
      roundSequenceIndex: 4,
      cardsInRound: 1,
      trickNumber: 1,
      trickWinnerId: 'p1',
      players: [
        { ...state.players[0], bid: 3, tricksWon: 1, lives: 3 }, // drops to 1 (alive)
        state.players[1], // already eliminated at round 2 with 0 lives
        { ...state.players[2], bid: 3, tricksWon: 0, lives: 2 }, // drops to -1 -> eliminated at round 5
        { ...state.players[3], bid: 4, tricksWon: 0, lives: 2 }, // drops to -2 -> eliminated at round 5
      ],
    };
    state = applyAction(state, { type: 'ADVANCE_AFTER_TRICK' });
    expect(state.phase).toBe('GAME_OVER');
    expect(state.winnerIds).toEqual(['p1']);
    expect(state.players[2].eliminatedAtRound).toBe(5);
    expect(state.players[3].eliminatedAtRound).toBe(5);
    expect(state.lastRoundSummary?.roundNumber).toBe(5);

    // Final ranking: p1 (alive, 1) > p3 (round 5, -1) > p4 (round 5, -2) > p2 (round 2, 0)
    const view = getPlayerView(state, 'p1');
    const ranking = getFinalRanking(view.players, view.winnerIds);
    expect(ranking.map((p) => p.id)).toEqual(['p1', 'p3', 'p4', 'p2']);
  });

  it('reveals all players cards to eliminated spectators in last_standing', () => {
    const base = createInitialState(makePlayers(3), { initialLives: 5, endMode: 'last_standing' });
    const state: GameState = {
      ...base,
      phase: 'PLAYING_TRICK',
      cardsInRound: 2,
      isBlindRound: false,
      turnPlayerId: 'p1',
      players: [
        { ...base.players[0], hand: [card('5_DENARI'), card('2_BASTONI')] },
        { ...base.players[1], hand: [card('8_COPPE'), card('3_SPADE')] },
        { ...base.players[2], hand: [], lives: 0, eliminated: true },
      ],
    };

    const p1View = getPlayerView(state, 'p1');
    expect(p1View.isSpectator).toBe(false);
    expect(p1View.isExternalSpectator).toBe(false);
    expect(p1View.players[0].visibleHand.every((c) => c !== null)).toBe(true);
    expect(p1View.players[1].visibleHand.every((c) => c === null)).toBe(true);

    const spectatorView = getPlayerView(state, 'p3');
    expect(spectatorView.isSpectator).toBe(true);
    expect(spectatorView.isExternalSpectator).toBe(false);
    expect(spectatorView.players[0].visibleHand.map((c) => c?.id)).toEqual(['5_DENARI', '2_BASTONI']);
    expect(spectatorView.players[1].visibleHand.map((c) => c?.id)).toEqual(['8_COPPE', '3_SPADE']);
  });

  it('hides all players cards from external spectators (including blind bidding) to prevent ghosting', () => {
    const base = createInitialState(makePlayers(3), { initialLives: 5, endMode: 'last_standing' });

    // 1. Normal round PLAYING_TRICK: external spectator sees NO player cards
    const normalState: GameState = {
      ...base,
      phase: 'PLAYING_TRICK',
      cardsInRound: 2,
      isBlindRound: false,
      turnPlayerId: 'p1',
      players: [
        { ...base.players[0], hand: [card('5_DENARI'), card('2_BASTONI')] },
        { ...base.players[1], hand: [card('8_COPPE'), card('3_SPADE')] },
        { ...base.players[2], hand: [card('9_DENARI'), card('4_COPPE')] },
      ],
    };

    const extNormal = getPlayerView(normalState, 'ext_spectator');
    expect(extNormal.isSpectator).toBe(true);
    expect(extNormal.isExternalSpectator).toBe(true);
    expect(extNormal.validBids).toEqual([]);
    expect(extNormal.forbiddenBid).toBeNull();
    for (const p of extNormal.players) {
      expect(p.cardCount).toBe(2);
      expect(p.visibleHand).toEqual([null, null]);
    }

    // 2. Blind round BIDDING: active players see opponents' cards, but external spectator sees NONE
    const blindBidding: GameState = {
      ...base,
      phase: 'BIDDING',
      cardsInRound: 1,
      isBlindRound: true,
      turnPlayerId: 'p1',
      players: [
        { ...base.players[0], hand: [card('1_DENARI')] },
        { ...base.players[1], hand: [card('10_COPPE')] },
        { ...base.players[2], hand: [card('7_SPADE')] },
      ],
    };

    const extBlindBid = getPlayerView(blindBidding, 'ext_spectator');
    expect(extBlindBid.isSpectator).toBe(true);
    expect(extBlindBid.isExternalSpectator).toBe(true);
    for (const p of extBlindBid.players) {
      expect(p.visibleHand).toEqual([null]);
    }

    // 3. Blind round BLIND_REVEAL: bidding is finished and all cards are publicly flipped -> visible
    const blindReveal: GameState = {
      ...blindBidding,
      phase: 'BLIND_REVEAL',
      turnPlayerId: null,
    };
    const extBlindReveal = getPlayerView(blindReveal, 'ext_spectator');
    expect(extBlindReveal.players.map((p) => p.visibleHand[0]?.id)).toEqual([
      '1_DENARI',
      '10_COPPE',
      '7_SPADE',
    ]);
  });
});
