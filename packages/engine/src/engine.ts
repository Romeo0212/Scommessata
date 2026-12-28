import { createDeck, getCardPower, getSortPower, isAceOfDenari, ROUND_CARD_SEQUENCE, shuffleDeck } from './deck.js';
import type {
  AceChoice,
  BotDifficulty,
  Card,
  GameAction,
  GameConfig,
  GameState,
  PlayedCard,
  PlayerSetup,
  PlayerState,
  RngFn,
  RoundPlayerSummary,
  RoundSummary,
} from './types.js';

export const DEFAULT_GAME_CONFIG: GameConfig = {
  initialLives: 5,
  endMode: 'first_out',
  fixedCyclesCount: 2,
  botDifficulty: 'medium',
};

const DEALER_SKIP_MESSAGE =
  'Nuovo giro in 5 giocatori: il mazziere salta un posto per evitare ripetizioni.';

function sortHandDescending(hand: Card[]): Card[] {
  return [...hand].sort((a, b) => getSortPower(b) - getSortPower(a));
}

function resolveTrickWinner(trick: readonly PlayedCard[]): PlayedCard {
  if (trick.length === 0) {
    throw new Error('Impossibile determinare il vincitore di una presa vuota.');
  }
  let winner = trick[0];
  for (let i = 1; i < trick.length; i += 1) {
    if (trick[i].power > winner.power) {
      winner = trick[i];
    }
  }
  return winner;
}

function dealRound(
  players: readonly PlayerState[],
  cardsInRound: number,
  rng: RngFn,
): PlayerState[] {
  const deck = shuffleDeck(createDeck(), rng);
  let cursor = 0;

  return players.map((player) => {
    if (player.eliminated) {
      return {
        ...player,
        hand: [],
        bid: null,
        tricksWon: 0,
      };
    }

    const dealt = deck.slice(cursor, cursor + cardsInRound);
    cursor += cardsInRound;

    return {
      ...player,
      hand: sortHandDescending(dealt),
      bid: null,
      tricksWon: 0,
    };
  });
}

function getClockwiseActivePlayers(players: readonly PlayerState[], dealerSeatIndex: number): PlayerState[] {
  const sorted = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const startIdx = sorted.findIndex((p) => p.seatIndex === dealerSeatIndex);
  const ordered: PlayerState[] = [];
  for (let offset = 1; offset <= sorted.length; offset += 1) {
    const candidate = sorted[(startIdx + offset) % sorted.length];
    if (!candidate.eliminated) {
      ordered.push(candidate);
    }
  }
  return ordered;
}

function resolveBlindTrick(
  state: GameState,
  aceHolderId: string | null,
  aceChoice?: AceChoice,
): GameState {
  const orderedActive = getClockwiseActivePlayers(state.players, state.dealerSeatIndex);
  const trick: PlayedCard[] = orderedActive.map((player) => {
    const card = player.hand[0];
    if (!card) {
      throw new Error(`Il giocatore ${player.name} non ha carte nella manche alla cieca.`);
    }
    const isHolder = aceHolderId !== null && player.id === aceHolderId;
    const choice = isHolder ? aceChoice : undefined;
    return {
      playerId: player.id,
      card,
      ...(choice ? { aceChoice: choice } : {}),
      power: getCardPower(card, choice),
    };
  });

  const winner = resolveTrickWinner(trick);
  const updatedPlayers = state.players.map((player) => {
    if (player.eliminated) return player;
    return {
      ...player,
      hand: [],
      tricksWon: player.id === winner.playerId ? player.tricksWon + 1 : player.tricksWon,
    };
  });

  return {
    ...state,
    phase: 'TRICK_RESULT',
    players: updatedPlayers,
    currentTrick: trick,
    trickWinnerId: winner.playerId,
    turnPlayerId: null,
    blindAcePlayerId: null,
  };
}

function computeWinnersByMaxLives(players: readonly { id: string; lives: number }[]): string[] {
  if (players.length === 0) return [];
  let maxLives = players[0].lives;
  for (const player of players) {
    if (player.lives > maxLives) {
      maxLives = player.lives;
    }
  }
  return players.filter((p) => p.lives === maxLives).map((p) => p.id);
}

function evaluateGameOver(
  config: GameConfig,
  roundSequenceIndex: number,
  cycleNumber: number,
  players: readonly PlayerState[],
  lastRoundSummary: RoundSummary | null,
): { isGameOver: boolean; winnerIds: string[] } {
  const { endMode, fixedCyclesCount } = config;

  if (endMode === 'first_out') {
    if (players.some((p) => p.lives <= 0)) {
      return {
        isGameOver: true,
        winnerIds: computeWinnersByMaxLives(players),
      };
    }
    return { isGameOver: false, winnerIds: [] };
  }

  if (endMode === 'fixed_cycles') {
    const isLastRoundOfCycle = roundSequenceIndex === ROUND_CARD_SEQUENCE.length - 1;
    if (isLastRoundOfCycle && cycleNumber >= fixedCyclesCount) {
      return {
        isGameOver: true,
        winnerIds: computeWinnersByMaxLives(players),
      };
    }
    return { isGameOver: false, winnerIds: [] };
  }

  if (endMode === 'last_standing') {
    const alive = players.filter((p) => !p.eliminated);
    if (alive.length === 1) {
      return {
        isGameOver: true,
        winnerIds: [alive[0].id],
      };
    }
    if (alive.length === 0) {
      const lastParticipants = lastRoundSummary?.players ?? [];
      return {
        isGameOver: true,
        winnerIds: computeWinnersByMaxLives(
          lastParticipants.map((p) => ({ id: p.playerId, lives: p.livesAfter })),
        ),
      };
    }
  }

  return { isGameOver: false, winnerIds: [] };
}

/**
 * Computes the final standings:
 * 1. Winners first (when `winnerIds` is provided)
 * 2. Alive (non-eliminated) players ordered by descending lives
 * 3. Eliminated players ordered from latest to earliest elimination (`eliminatedAtRound` descending),
 *    using descending final `lives` only as a tiebreaker among players eliminated in the same round.
 */
export function getFinalRanking<
  T extends {
    id: string;
    lives: number;
    eliminated: boolean;
    eliminatedAtRound?: number | null;
  },
>(players: readonly T[], winnerIds: readonly string[] = []): T[] {
  const winnerSet = new Set(winnerIds);
  return [...players].sort((a, b) => {
    const aWin = winnerSet.has(a.id) ? 1 : 0;
    const bWin = winnerSet.has(b.id) ? 1 : 0;
    if (aWin !== bWin) return bWin - aWin;

    const aAlive = a.eliminated ? 0 : 1;
    const bAlive = b.eliminated ? 0 : 1;
    if (aAlive !== bAlive) return bAlive - aAlive;

    if (aAlive === 1) {
      return b.lives - a.lives;
    }

    const aRound = a.eliminatedAtRound ?? -1;
    const bRound = b.eliminatedAtRound ?? -1;
    if (aRound !== bRound) return bRound - aRound;

    return b.lives - a.lives;
  });
}

/**
 * Returns active (non-eliminated) players ordered by seat index.
 */
export function getActivePlayers(state: GameState): PlayerState[] {
  return [...state.players].filter((p) => !p.eliminated).sort((a, b) => a.seatIndex - b.seatIndex);
}

/**
 * Advances clockwise from `fromSeat` counting only non-eliminated players.
 */
export function getNextActiveSeatIndex(
  players: readonly PlayerState[],
  fromSeat: number,
  steps = 1,
): number {
  const sorted = [...players].sort((a, b) => a.seatIndex - b.seatIndex);
  const count = sorted.length;
  if (count === 0) {
    throw new Error('Nessun giocatore presente al tavolo.');
  }

  let currentIdx = sorted.findIndex((p) => p.seatIndex === fromSeat);
  if (currentIdx === -1) {
    throw new Error(`Posto mazziere non valido: ${fromSeat}`);
  }

  const activeCount = sorted.filter((p) => !p.eliminated).length;
  if (activeCount === 0) {
    throw new Error('Nessun giocatore attivo rimasto al tavolo.');
  }

  let remaining = steps;
  let guard = 0;
  while (remaining > 0 && guard < count * (steps + 2)) {
    currentIdx = (currentIdx + 1) % count;
    guard += 1;
    if (!sorted[currentIdx].eliminated) {
      remaining -= 1;
    }
  }

  return sorted[currentIdx].seatIndex;
}

/**
 * Returns the player currently holding the dealer token.
 */
export function getDealer(state: GameState): PlayerState {
  const dealer = state.players.find((p) => p.seatIndex === state.dealerSeatIndex);
  if (!dealer) {
    throw new Error(`Mazziere non trovato al posto ${state.dealerSeatIndex}.`);
  }
  return dealer;
}

/**
 * Returns the forbidden bid for the dealer once all preceding active players have bid,
 * or `null` if no constraint applies.
 */
export function getForbiddenBid(state: GameState, playerId: string): number | null {
  if (state.phase !== 'BIDDING') return null;

  const dealer = getDealer(state);
  if (playerId !== dealer.id) return null;

  const activePlayers = getActivePlayers(state);
  const others = activePlayers.filter((p) => p.id !== dealer.id);
  if (others.some((p) => p.bid === null)) {
    return null;
  }

  const sumOthers = others.reduce((acc, p) => acc + (p.bid ?? 0), 0);
  const forbidden = state.cardsInRound - sumOthers;
  if (forbidden >= 0 && forbidden <= state.cardsInRound) {
    return forbidden;
  }
  return null;
}

/**
 * Returns the legal bid values for `playerId` in the current state.
 */
export function getValidBids(state: GameState, playerId: string): number[] {
  if (state.phase !== 'BIDDING' || state.turnPlayerId !== playerId) {
    return [];
  }
  const forbidden = getForbiddenBid(state, playerId);
  const bids: number[] = [];
  for (let bid = 0; bid <= state.cardsInRound; bid += 1) {
    if (bid !== forbidden) {
      bids.push(bid);
    }
  }
  return bids;
}

/**
 * Creates a fresh game state in the LOBBY phase.
 */
export function createInitialState(
  players: readonly PlayerSetup[],
  config?: Partial<GameConfig>,
): GameState {
  if (players.length < 2 || players.length > 8) {
    throw new Error('Il numero di giocatori deve essere compreso tra 2 e 8.');
  }

  const seenIds = new Set<string>();
  for (const p of players) {
    if (seenIds.has(p.id)) {
      throw new Error(`ID giocatore duplicato: ${p.id}`);
    }
    seenIds.add(p.id);
  }

  const mergedConfig: GameConfig = {
    ...DEFAULT_GAME_CONFIG,
    ...config,
  };

  if (
    !Number.isInteger(mergedConfig.initialLives) ||
    mergedConfig.initialLives < 1 ||
    mergedConfig.initialLives > 15
  ) {
    throw new Error('Le vite iniziali devono essere un intero compreso tra 1 e 15.');
  }

  if (!Number.isInteger(mergedConfig.fixedCyclesCount) || mergedConfig.fixedCyclesCount < 1) {
    throw new Error('Il numero di giri fissi deve essere almeno 1.');
  }

  const initialPlayers: PlayerState[] = players.map((p, seatIndex) => ({
    id: p.id,
    name: p.name,
    seatIndex,
    isBot: p.isBot,
    ...(p.botDifficulty ? { botDifficulty: p.botDifficulty } : {}),
    lives: mergedConfig.initialLives,
    eliminated: false,
    eliminatedAtRound: null,
    hand: [],
    bid: null,
    tricksWon: 0,
  }));

  return {
    phase: 'LOBBY',
    config: mergedConfig,
    players: initialPlayers,
    roundNumber: 0,
    cycleNumber: 0,
    roundSequenceIndex: 0,
    cardsInRound: ROUND_CARD_SEQUENCE[0],
    isBlindRound: false,
    dealerSeatIndex: 0,
    dealerSkipTriggered: false,
    dealerSkipMessage: null,
    turnPlayerId: null,
    trickNumber: 0,
    trickLeaderId: null,
    currentTrick: [],
    trickWinnerId: null,
    playedCardsInRound: [],
    blindAcePlayerId: null,
    lastRoundSummary: null,
    winnerIds: [],
  };
}

/**
 * Pure finite-state-machine reducer advancing the game state.
 */
export function applyAction(
  state: GameState,
  action: GameAction,
  rng: RngFn = Math.random,
): GameState {
  switch (action.type) {
    case 'START_GAME': {
      if (state.phase !== 'LOBBY') {
        throw new Error(`Impossibile avviare la partita dallo stato ${state.phase}.`);
      }

      const active = getActivePlayers(state);
      const randomDealerIdx = Math.floor(rng() * active.length);
      const dealerSeatIndex = active[randomDealerIdx].seatIndex;
      const cardsInRound = ROUND_CARD_SEQUENCE[0];
      const dealtPlayers = dealRound(state.players, cardsInRound, rng);

      return {
        ...state,
        phase: 'DEALING',
        players: dealtPlayers,
        roundNumber: 1,
        cycleNumber: 1,
        roundSequenceIndex: 0,
        cardsInRound,
        isBlindRound: false,
        dealerSeatIndex,
        dealerSkipTriggered: false,
        dealerSkipMessage: null,
        turnPlayerId: null,
        trickNumber: 0,
        trickLeaderId: null,
        currentTrick: [],
        trickWinnerId: null,
        playedCardsInRound: [],
        blindAcePlayerId: null,
        lastRoundSummary: null,
        winnerIds: [],
      };
    }

    case 'FINISH_DEALING': {
      if (state.phase !== 'DEALING') {
        throw new Error(`FINISH_DEALING non valido nello stato ${state.phase}.`);
      }

      const firstSeat = getNextActiveSeatIndex(state.players, state.dealerSeatIndex, 1);
      const firstPlayer = state.players.find((p) => p.seatIndex === firstSeat);
      if (!firstPlayer) {
        throw new Error('Impossibile trovare il primo giocatore a dichiarare.');
      }

      return {
        ...state,
        phase: 'BIDDING',
        turnPlayerId: firstPlayer.id,
      };
    }

    case 'SUBMIT_BID': {
      if (state.phase !== 'BIDDING') {
        throw new Error(`SUBMIT_BID non valido nello stato ${state.phase}.`);
      }
      if (state.turnPlayerId !== action.playerId) {
        throw new Error(`Non e' il turno di ${action.playerId} per scommettere.`);
      }
      if (
        !Number.isInteger(action.bid) ||
        action.bid < 0 ||
        action.bid > state.cardsInRound
      ) {
        throw new Error(
          `Scommessa non valida (${action.bid}): deve essere un intero tra 0 e ${state.cardsInRound}.`,
        );
      }

      const forbidden = getForbiddenBid(state, action.playerId);
      if (forbidden !== null && action.bid === forbidden) {
        throw new Error(`Il mazziere non puo' dichiarare ${forbidden}.`);
      }

      const updatedPlayers = state.players.map((p) =>
        p.id === action.playerId ? { ...p, bid: action.bid } : p,
      );

      const remaining = updatedPlayers.filter((p) => !p.eliminated && p.bid === null);
      if (remaining.length > 0) {
        const currentPlayer = updatedPlayers.find((p) => p.id === action.playerId)!;
        const nextSeat = getNextActiveSeatIndex(updatedPlayers, currentPlayer.seatIndex, 1);
        const nextPlayer = updatedPlayers.find((p) => p.seatIndex === nextSeat)!;
        return {
          ...state,
          players: updatedPlayers,
          turnPlayerId: nextPlayer.id,
        };
      }

      const firstSeat = getNextActiveSeatIndex(updatedPlayers, state.dealerSeatIndex, 1);
      const firstPlayer = updatedPlayers.find((p) => p.seatIndex === firstSeat)!;

      if (state.cardsInRound === 1) {
        return {
          ...state,
          phase: 'BLIND_REVEAL',
          players: updatedPlayers,
          trickNumber: 1,
          trickLeaderId: firstPlayer.id,
          turnPlayerId: null,
          currentTrick: [],
          trickWinnerId: null,
        };
      }

      return {
        ...state,
        phase: 'PLAYING_TRICK',
        players: updatedPlayers,
        trickNumber: 1,
        trickLeaderId: firstPlayer.id,
        turnPlayerId: firstPlayer.id,
        currentTrick: [],
        trickWinnerId: null,
      };
    }

    case 'RESOLVE_BLIND_REVEAL': {
      if (state.phase !== 'BLIND_REVEAL') {
        throw new Error(`RESOLVE_BLIND_REVEAL non valido nello stato ${state.phase}.`);
      }

      const aceHolder = getActivePlayers(state).find(
        (player) => player.hand.length > 0 && isAceOfDenari(player.hand[0]),
      );

      if (aceHolder) {
        return {
          ...state,
          phase: 'BLIND_ACE_CHOICE',
          blindAcePlayerId: aceHolder.id,
          turnPlayerId: aceHolder.id,
        };
      }

      return resolveBlindTrick(state, null);
    }

    case 'CHOOSE_BLIND_ACE': {
      if (state.phase !== 'BLIND_ACE_CHOICE') {
        throw new Error(`CHOOSE_BLIND_ACE non valido nello stato ${state.phase}.`);
      }
      if (action.playerId !== state.blindAcePlayerId) {
        throw new Error(`Il giocatore ${action.playerId} non possiede l'Asso di Denari.`);
      }
      if (action.aceChoice !== 'HIGH' && action.aceChoice !== 'LOW') {
        throw new Error(`Scelta Asso di Denari non valida: ${String(action.aceChoice)}`);
      }

      return resolveBlindTrick(state, action.playerId, action.aceChoice);
    }

    case 'PLAY_CARD': {
      if (state.phase !== 'PLAYING_TRICK') {
        throw new Error(`PLAY_CARD non valido nello stato ${state.phase}.`);
      }
      if (state.turnPlayerId !== action.playerId) {
        throw new Error(`Non e' il turno di ${action.playerId} per giocare una carta.`);
      }

      const player = state.players.find((p) => p.id === action.playerId);
      if (!player || player.eliminated) {
        throw new Error(`Giocatore ${action.playerId} non attivo.`);
      }

      const cardIndex = player.hand.findIndex((c) => c.id === action.cardId);
      if (cardIndex === -1) {
        throw new Error(`Carta ${action.cardId} non presente nella mano di ${player.name}.`);
      }

      const card = player.hand[cardIndex];
      const power = getCardPower(card, action.aceChoice);
      const playedCard: PlayedCard = {
        playerId: player.id,
        card,
        ...(isAceOfDenari(card) ? { aceChoice: action.aceChoice } : {}),
        power,
      };

      const nextHand = [...player.hand.slice(0, cardIndex), ...player.hand.slice(cardIndex + 1)];
      const updatedPlayers = state.players.map((p) =>
        p.id === player.id ? { ...p, hand: nextHand } : p,
      );
      const nextTrick = [...state.currentTrick, playedCard];
      const activeCount = updatedPlayers.filter((p) => !p.eliminated).length;

      if (nextTrick.length < activeCount) {
        const nextSeat = getNextActiveSeatIndex(updatedPlayers, player.seatIndex, 1);
        const nextPlayer = updatedPlayers.find((p) => p.seatIndex === nextSeat)!;
        return {
          ...state,
          players: updatedPlayers,
          currentTrick: nextTrick,
          turnPlayerId: nextPlayer.id,
        };
      }

      const winner = resolveTrickWinner(nextTrick);
      const playersWithTrick = updatedPlayers.map((p) =>
        p.id === winner.playerId ? { ...p, tricksWon: p.tricksWon + 1 } : p,
      );

      return {
        ...state,
        phase: 'TRICK_RESULT',
        players: playersWithTrick,
        currentTrick: nextTrick,
        trickWinnerId: winner.playerId,
        turnPlayerId: null,
      };
    }

    case 'ADVANCE_AFTER_TRICK': {
      if (state.phase !== 'TRICK_RESULT') {
        throw new Error(`ADVANCE_AFTER_TRICK non valido nello stato ${state.phase}.`);
      }

      const playedCardsInRound = [...state.playedCardsInRound, ...state.currentTrick];

      if (state.trickNumber < state.cardsInRound) {
        return {
          ...state,
          phase: 'PLAYING_TRICK',
          trickNumber: state.trickNumber + 1,
          trickLeaderId: state.trickWinnerId,
          turnPlayerId: state.trickWinnerId,
          trickWinnerId: null,
          currentTrick: [],
          playedCardsInRound,
        };
      }

      const summaryPlayers: RoundPlayerSummary[] = [];
      const updatedPlayers = state.players.map((player) => {
        if (player.eliminated) return player;

        const bid = player.bid ?? 0;
        const tricksWon = player.tricksWon;
        const livesLost = Math.abs(bid - tricksWon);
        const livesBefore = player.lives;
        const livesAfter = livesBefore - livesLost;
        const eliminatedNow = state.config.endMode === 'last_standing' && livesAfter <= 0;

        summaryPlayers.push({
          playerId: player.id,
          name: player.name,
          bid,
          tricksWon,
          livesLost,
          livesBefore,
          livesAfter,
          eliminatedNow,
        });

        return {
          ...player,
          lives: livesAfter,
          eliminated: eliminatedNow ? true : player.eliminated,
          eliminatedAtRound: eliminatedNow ? state.roundNumber : player.eliminatedAtRound,
        };
      });

      const lastRoundSummary: RoundSummary = {
        roundNumber: state.roundNumber,
        cycleNumber: state.cycleNumber,
        cardsInRound: state.cardsInRound,
        isBlindRound: state.isBlindRound,
        players: summaryPlayers,
      };

      const { isGameOver, winnerIds } = evaluateGameOver(
        state.config,
        state.roundSequenceIndex,
        state.cycleNumber,
        updatedPlayers,
        lastRoundSummary,
      );

      if (isGameOver) {
        return {
          ...state,
          phase: 'GAME_OVER',
          players: updatedPlayers,
          currentTrick: [],
          trickWinnerId: null,
          turnPlayerId: null,
          playedCardsInRound,
          lastRoundSummary,
          winnerIds,
          dealerSkipTriggered: false,
          dealerSkipMessage: null,
        };
      }

      return {
        ...state,
        phase: 'ROUND_SUMMARY',
        players: updatedPlayers,
        currentTrick: [],
        trickWinnerId: null,
        turnPlayerId: null,
        playedCardsInRound,
        lastRoundSummary,
      };
    }

    case 'ADVANCE_AFTER_ROUND': {
      if (state.phase !== 'ROUND_SUMMARY') {
        throw new Error(`ADVANCE_AFTER_ROUND non valido nello stato ${state.phase}.`);
      }

      const { isGameOver, winnerIds } = evaluateGameOver(
        state.config,
        state.roundSequenceIndex,
        state.cycleNumber,
        state.players,
        state.lastRoundSummary,
      );

      if (isGameOver) {
        return {
          ...state,
          phase: 'GAME_OVER',
          winnerIds,
          turnPlayerId: null,
          dealerSkipTriggered: false,
          dealerSkipMessage: null,
        };
      }

      const nextRoundSequenceIndex = (state.roundSequenceIndex + 1) % ROUND_CARD_SEQUENCE.length;
      const isNewCycle = nextRoundSequenceIndex === 0;
      const nextCycleNumber = isNewCycle ? state.cycleNumber + 1 : state.cycleNumber;
      const cardsInRound = ROUND_CARD_SEQUENCE[nextRoundSequenceIndex];
      const activeCount = getActivePlayers(state).length;
      const shouldSkipDealer = isNewCycle && activeCount === 5;
      const dealerSteps = shouldSkipDealer ? 2 : 1;
      const nextDealerSeat = getNextActiveSeatIndex(state.players, state.dealerSeatIndex, dealerSteps);
      const dealtPlayers = dealRound(state.players, cardsInRound, rng);

      return {
        ...state,
        phase: 'DEALING',
        players: dealtPlayers,
        roundNumber: state.roundNumber + 1,
        cycleNumber: nextCycleNumber,
        roundSequenceIndex: nextRoundSequenceIndex,
        cardsInRound,
        isBlindRound: cardsInRound === 1,
        dealerSeatIndex: nextDealerSeat,
        dealerSkipTriggered: shouldSkipDealer,
        dealerSkipMessage: shouldSkipDealer ? DEALER_SKIP_MESSAGE : null,
        turnPlayerId: null,
        trickNumber: 0,
        trickLeaderId: null,
        currentTrick: [],
        trickWinnerId: null,
        playedCardsInRound: [],
        blindAcePlayerId: null,
        winnerIds: [],
      };
    }

    default: {
      const exhaustive: never = action;
      throw new Error(`Azione sconosciuta: ${JSON.stringify(exhaustive)}`);
    }
  }
}

/**
 * Pure helper to convert a player (e.g. a disconnected human) into a bot mid-game.
 */
export function replacePlayerWithBot(
  state: GameState,
  playerId: string,
  botDifficulty: BotDifficulty,
): GameState {
  const exists = state.players.some((p) => p.id === playerId);
  if (!exists) {
    throw new Error(`Giocatore non trovato: ${playerId}`);
  }
  return {
    ...state,
    players: state.players.map((p) =>
      p.id === playerId ? { ...p, isBot: true, botDifficulty } : p,
    ),
  };
}

/**
 * Pure helper to restore human control when a player previously replaced by a bot reconnects.
 */
export function restoreBotToHuman(state: GameState, playerId: string): GameState {
  const exists = state.players.some((p) => p.id === playerId);
  if (!exists) {
    throw new Error(`Giocatore non trovato: ${playerId}`);
  }
  return {
    ...state,
    players: state.players.map((p) => {
      if (p.id !== playerId) return p;
      const { botDifficulty: _removed, ...rest } = p;
      return { ...rest, isBot: false };
    }),
  };
}
