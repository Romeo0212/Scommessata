import { getForbiddenBid, getValidBids } from './engine.js';
import type { GameState, PlayerView, PlayerViewEntry } from './types.js';

/**
 * Pure projection function that sanitizes hidden card information for a given viewer.
 * Designed so the same function runs locally (Milestone 1) and server-side (Milestone 2+).
 */
export function getPlayerView(state: GameState, viewerPlayerId: string): PlayerView {
  const viewer = state.players.find((p) => p.id === viewerPlayerId);
  const isExternalSpectator = !viewer;
  const isEliminatedSpectator = Boolean(viewer?.eliminated);
  const isSpectator = isExternalSpectator || isEliminatedSpectator;
  const hideOwnInBlind =
    state.isBlindRound && (state.phase === 'DEALING' || state.phase === 'BIDDING');

  const players: PlayerViewEntry[] = state.players.map((player) => {
    const isSelf = player.id === viewerPlayerId;
    let showCards: boolean;

    if (isEliminatedSpectator || state.phase === 'GAME_OVER' || state.phase === 'ROUND_SUMMARY') {
      showCards = true;
    } else if (isExternalSpectator) {
      // Anti-ghosting: external spectators never see unplayed hands (not even in blind bidding).
      // Only after bidding ends in a blind round (when all cards are publicly flipped) are they revealed.
      showCards =
        state.isBlindRound &&
        (state.phase === 'BLIND_REVEAL' || state.phase === 'BLIND_ACE_CHOICE');
    } else if (state.isBlindRound) {
      showCards = hideOwnInBlind ? !isSelf : true;
    } else {
      showCards = isSelf;
    }

    return {
      id: player.id,
      name: player.name,
      seatIndex: player.seatIndex,
      isBot: player.isBot,
      ...(player.botDifficulty ? { botDifficulty: player.botDifficulty } : {}),
      lives: player.lives,
      eliminated: player.eliminated,
      eliminatedAtRound: player.eliminatedAtRound ?? null,
      cardCount: player.hand.length,
      visibleHand: showCards ? [...player.hand] : player.hand.map(() => null),
      bid: player.bid,
      tricksWon: player.tricksWon,
    };
  });

  const isViewerBidding = state.phase === 'BIDDING' && state.turnPlayerId === viewerPlayerId;

  return {
    viewerId: viewerPlayerId,
    isSpectator,
    isExternalSpectator,
    phase: state.phase,
    config: { ...state.config },
    players,
    roundNumber: state.roundNumber,
    cycleNumber: state.cycleNumber,
    roundSequenceIndex: state.roundSequenceIndex,
    cardsInRound: state.cardsInRound,
    isBlindRound: state.isBlindRound,
    dealerSeatIndex: state.dealerSeatIndex,
    dealerSkipTriggered: state.dealerSkipTriggered,
    dealerSkipMessage: state.dealerSkipMessage,
    turnPlayerId: state.turnPlayerId,
    trickNumber: state.trickNumber,
    trickLeaderId: state.trickLeaderId,
    currentTrick: state.currentTrick.map((t) => ({ ...t })),
    trickWinnerId: state.trickWinnerId,
    playedCardsInRound: state.playedCardsInRound.map((t) => ({ ...t })),
    blindAcePlayerId: state.blindAcePlayerId,
    lastRoundSummary: state.lastRoundSummary
      ? {
          ...state.lastRoundSummary,
          players: state.lastRoundSummary.players.map((p) => ({ ...p })),
        }
      : null,
    winnerIds: [...state.winnerIds],
    validBids: isViewerBidding ? getValidBids(state, viewerPlayerId) : [],
    forbiddenBid: isViewerBidding ? getForbiddenBid(state, viewerPlayerId) : null,
  };
}
