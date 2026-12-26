import { createDeck, getCardPower, isAceOfDenari } from './deck.js';
import { getPlayerView } from './view.js';
import type {
  AceChoice,
  BotDifficulty,
  Card,
  CardId,
  GameAction,
  GameState,
  PlayerView,
  RngFn,
} from './types.js';

function getViewerEntry(view: PlayerView) {
  const entry = view.players.find((p) => p.id === view.viewerId);
  if (!entry) {
    throw new Error(`Giocatore ${view.viewerId} non trovato nella vista.`);
  }
  return entry;
}

function getKnownHand(view: PlayerView): Card[] {
  return getViewerEntry(view).visibleHand.filter((c): c is Card => c !== null);
}

function getActiveCount(view: PlayerView): number {
  return view.players.filter((p) => !p.eliminated).length;
}

function clampToValidBids(target: number, validBids: readonly number[]): number {
  if (validBids.length === 0) {
    throw new Error('Nessuna scommessa valida disponibile.');
  }
  let best = validBids[0];
  let bestDist = Math.abs(best - target);
  for (let i = 1; i < validBids.length; i += 1) {
    const candidate = validBids[i];
    const dist = Math.abs(candidate - target);
    if (dist < bestDist) {
      best = candidate;
      bestDist = dist;
    }
  }
  return best;
}

function getCurrentTrickMaxPower(view: PlayerView): number {
  if (view.currentTrick.length === 0) return -1;
  let max = view.currentTrick[0].power;
  for (let i = 1; i < view.currentTrick.length; i += 1) {
    if (view.currentTrick[i].power > max) {
      max = view.currentTrick[i].power;
    }
  }
  return max;
}

function getUnseenCards(view: PlayerView, ownHand: readonly Card[]): Card[] {
  const knownIds = new Set<CardId>();
  for (const c of ownHand) knownIds.add(c.id);
  for (const played of view.playedCardsInRound) knownIds.add(played.card.id);
  for (const played of view.currentTrick) knownIds.add(played.card.id);
  return createDeck().filter((card) => !knownIds.has(card.id));
}

function cardStrengthProbability(card: Card, activeCount: number): number {
  if (isAceOfDenari(card)) return 0.96;
  const p = getCardPower(card) / 40;
  return Math.pow(Math.max(0.01, Math.min(1, p)), Math.max(1, activeCount - 1));
}

function getBlindVisibleOpponentInfo(view: PlayerView): {
  maxPower: number;
  hasAceOfDenari: boolean;
  strongCount: number;
} {
  let maxPower = -1;
  let hasAceOfDenari = false;
  let strongCount = 0;

  for (const player of view.players) {
    if (player.eliminated || player.id === view.viewerId) continue;
    const card = player.visibleHand[0];
    if (!card) continue;
    if (isAceOfDenari(card)) {
      hasAceOfDenari = true;
      if (player.bid === 1 || player.bid === null) {
        maxPower = Math.max(maxPower, 41);
      }
      strongCount += 1;
      continue;
    }
    const power = getCardPower(card);
    if (power > maxPower) maxPower = power;
    if (power >= 32) strongCount += 1;
  }

  return { maxPower, hasAceOfDenari, strongCount };
}

function chooseEasyBid(view: PlayerView, rng: RngFn): number {
  const valid = view.validBids;
  if (view.isBlindRound) {
    const info = getBlindVisibleOpponentInfo(view);
    const guess = info.hasAceOfDenari || info.maxPower >= 35 ? 0 : rng() < 0.45 ? 1 : 0;
    return clampToValidBids(guess, valid);
  }

  const hand = getKnownHand(view);
  let roughWins = 0;
  for (const card of hand) {
    if (isAceOfDenari(card)) {
      roughWins += 0.9;
    } else if (card.suit === 'DENARI') {
      roughWins += card.value >= 5 ? 0.85 : 0.55;
    } else if (card.suit === 'COPPE' && card.value >= 7) {
      roughWins += 0.5;
    }
  }
  const noise = (rng() - 0.5) * 1.4;
  return clampToValidBids(Math.round(roughWins + noise), valid);
}

function chooseMediumBid(view: PlayerView): number {
  const valid = view.validBids;
  const activeCount = getActiveCount(view);

  if (view.isBlindRound) {
    const info = getBlindVisibleOpponentInfo(view);
    if (info.hasAceOfDenari) {
      return clampToValidBids(0, valid);
    }
    // Count how many unseen cards beat the highest visible opponent card.
    const visibleCards: Card[] = [];
    for (const p of view.players) {
      if (p.eliminated || p.id === view.viewerId) continue;
      const c = p.visibleHand[0];
      if (c) visibleCards.push(c);
    }
    const visibleIds = new Set(visibleCards.map((c) => c.id));
    const candidates = createDeck().filter((c) => !visibleIds.has(c.id));
    let winning = 0;
    for (const c of candidates) {
      if (isAceOfDenari(c) || getCardPower(c) > info.maxPower) {
        winning += 1;
      }
    }
    const winProb = winning / Math.max(1, candidates.length);
    return clampToValidBids(winProb >= 0.5 ? 1 : 0, valid);
  }

  const hand = getKnownHand(view);
  const expected = hand.reduce((sum, card) => sum + cardStrengthProbability(card, activeCount), 0);
  return clampToValidBids(Math.round(expected), valid);
}

function chooseHardBid(view: PlayerView): number {
  const valid = view.validBids;
  const activeCount = getActiveCount(view);

  if (view.isBlindRound) {
    const visibleCards: Card[] = [];
    let opponentWithAceBid: number | null | undefined;
    let opponentAceVisible = false;
    let maxNonAcePower = -1;
    let opponentsHighBidders = 0;

    for (const p of view.players) {
      if (p.eliminated || p.id === view.viewerId) continue;
      const c = p.visibleHand[0];
      if (!c) continue;
      visibleCards.push(c);
      if (p.bid === 1) opponentsHighBidders += 1;
      if (isAceOfDenari(c)) {
        opponentAceVisible = true;
        opponentWithAceBid = p.bid;
      } else {
        const power = getCardPower(c);
        if (power > maxNonAcePower) maxNonAcePower = power;
      }
    }

    // If an opponent has Ace of Denari and bid 0, they intend to play LOW!
    const effectiveMaxPower =
      opponentAceVisible && opponentWithAceBid !== 0 ? 41 : maxNonAcePower;

    const visibleIds = new Set(visibleCards.map((c) => c.id));
    const candidates = createDeck().filter((c) => !visibleIds.has(c.id));
    let winning = 0;
    for (const c of candidates) {
      if (isAceOfDenari(c) || getCardPower(c) > effectiveMaxPower) {
        winning += 1;
      }
    }
    let winProb = winning / Math.max(1, candidates.length);

    // Subtle table-signal adjustment: if nobody else wants the trick and max is moderate, slightly favor 1
    if (opponentsHighBidders === 0 && effectiveMaxPower < 34) {
      winProb += 0.08;
    } else if (opponentsHighBidders >= 2) {
      winProb -= 0.08;
    }

    return clampToValidBids(winProb >= 0.48 ? 1 : 0, valid);
  }

  const hand = getKnownHand(view);
  const unseen = getUnseenCards(view, hand);
  const otherPlayers = activeCount - 1;

  // Estimate expected tricks with exact unseen-card ranking per card
  let expected = 0;
  for (const card of hand) {
    if (isAceOfDenari(card)) {
      expected += 0.98;
      continue;
    }
    const power = getCardPower(card);
    const lowerOrEqual = unseen.filter((u) => !isAceOfDenari(u) && getCardPower(u) < power).length;
    const ratio = lowerOrEqual / Math.max(1, unseen.length);
    const winProb = Math.pow(ratio, Math.max(1, otherPlayers));
    expected += winProb;
  }

  // Adjust mildly based on total bids already placed at the table
  const bidsPlaced = view.players.filter((p) => !p.eliminated && p.bid !== null);
  if (bidsPlaced.length > 0) {
    const sumBids = bidsPlaced.reduce((acc, p) => acc + (p.bid ?? 0), 0);
    const expectedFromOthers = (stateShare(view.cardsInRound, activeCount)) * bidsPlaced.length;
    const tableBias = sumBids - expectedFromOthers;
    if (tableBias >= 1.2) {
      expected -= 0.25;
    } else if (tableBias <= -1.2) {
      expected += 0.25;
    }
  }

  return clampToValidBids(Math.round(expected), valid);
}

function stateShare(cardsInRound: number, activeCount: number): number {
  return cardsInRound / Math.max(1, activeCount);
}

/**
 * Chooses a legal bid for a bot using only information visible in `view`.
 */
export function chooseBotBid(
  view: PlayerView,
  difficulty: BotDifficulty,
  rng: RngFn = Math.random,
): number {
  if (difficulty === 'easy') return chooseEasyBid(view, rng);
  if (difficulty === 'medium') return chooseMediumBid(view);
  return chooseHardBid(view);
}

/**
 * Optimal choice for the Ace of Denari in the blind 1-card round.
 */
export function chooseBotBlindAce(view: PlayerView): AceChoice {
  const me = getViewerEntry(view);
  return me.bid === 1 ? 'HIGH' : 'LOW';
}

function sortByPowerAsc(hand: readonly Card[]): Card[] {
  return [...hand].sort((a, b) => {
    const pa = isAceOfDenari(a) ? 41 : getCardPower(a);
    const pb = isAceOfDenari(b) ? 41 : getCardPower(b);
    return pa - pb;
  });
}

function wrapCardChoice(card: Card, aceChoice?: AceChoice): { cardId: CardId; aceChoice?: AceChoice } {
  if (isAceOfDenari(card)) {
    return { cardId: card.id, aceChoice: aceChoice ?? 'HIGH' };
  }
  return { cardId: card.id };
}

function chooseEasyCard(view: PlayerView): { cardId: CardId; aceChoice?: AceChoice } {
  const me = getViewerEntry(view);
  const hand = sortByPowerAsc(getKnownHand(view));
  const need = (me.bid ?? 0) - me.tricksWon;

  if (need > 0) {
    const chosen = hand[hand.length - 1];
    return wrapCardChoice(chosen, 'HIGH');
  }

  const chosen = hand[0];
  return wrapCardChoice(chosen, 'LOW');
}

function chooseMediumCard(view: PlayerView): { cardId: CardId; aceChoice?: AceChoice } {
  const me = getViewerEntry(view);
  const hand = sortByPowerAsc(getKnownHand(view));
  const nonAce = hand.filter((c) => !isAceOfDenari(c));
  const ace = hand.find(isAceOfDenari);
  const need = (me.bid ?? 0) - me.tricksWon;
  const maxOnTable = getCurrentTrickMaxPower(view);
  const isLast = view.currentTrick.length === getActiveCount(view) - 1;

  if (need > 0) {
    // Try to win with the cheapest card that beats the table
    const beating = nonAce.filter((c) => getCardPower(c) > maxOnTable);
    if (isLast) {
      if (beating.length > 0) {
        return wrapCardChoice(beating[0]);
      }
      if (ace) {
        return wrapCardChoice(ace, 'HIGH');
      }
      return wrapCardChoice(nonAce[0]);
    }
    // Not last: play strongest non-ace if strong, or ace if desperate
    if (hand.length <= need && ace) {
      return wrapCardChoice(ace, 'HIGH');
    }
    if (beating.length > 0) {
      return wrapCardChoice(beating[beating.length - 1]);
    }
    if (ace) {
      return wrapCardChoice(ace, 'HIGH');
    }
    return wrapCardChoice(nonAce[0]);
  }

  // Need === 0 (or already overshot): dodge winning!
  const losing = nonAce.filter((c) => getCardPower(c) < maxOnTable);
  if (losing.length > 0) {
    // Shed the highest safe losing card
    return wrapCardChoice(losing[losing.length - 1]);
  }
  if (ace) {
    return wrapCardChoice(ace, 'LOW');
  }
  return wrapCardChoice(nonAce[0]);
}

function chooseHardCard(view: PlayerView): { cardId: CardId; aceChoice?: AceChoice } {
  const me = getViewerEntry(view);
  const hand = sortByPowerAsc(getKnownHand(view));
  const nonAce = hand.filter((c) => !isAceOfDenari(c));
  const ace = hand.find(isAceOfDenari);
  const need = (me.bid ?? 0) - me.tricksWon;
  const maxOnTable = getCurrentTrickMaxPower(view);
  const activeCount = getActiveCount(view);
  const remainingPlayersAfterMe = activeCount - 1 - view.currentTrick.length;
  const isLast = remainingPlayersAfterMe === 0;
  const unseen = getUnseenCards(view, hand);

  const countHigherUnseen = (card: Card): number => {
    const power = getCardPower(card);
    return unseen.filter((u) => (isAceOfDenari(u) ? 41 : getCardPower(u)) > power).length;
  };

  if (need > 0) {
    // Save the Ace of Denari as a flexible tool unless we're last or running out of tricks
    const beating = nonAce.filter((c) => getCardPower(c) > maxOnTable);
    const guaranteedWinners = beating.filter((c) => countHigherUnseen(c) === 0);

    if (isLast) {
      if (beating.length > 0) {
        // Win as cheaply as possible
        return wrapCardChoice(beating[0]);
      }
      if (ace) {
        return wrapCardChoice(ace, 'HIGH');
      }
      // Cannot win this trick: dump lowest card to preserve stronger ones
      return wrapCardChoice(nonAce[0]);
    }

    // Play a guaranteed non-ace winner if we need wins
    if (guaranteedWinners.length > 0) {
      return wrapCardChoice(guaranteedWinners[0]);
    }

    // If every remaining trick must be won and we have the Ace, play it HIGH now
    if (hand.length <= need && ace) {
      return wrapCardChoice(ace, 'HIGH');
    }

    // When leading or mid-trick, play the strongest beating card if likely to win
    if (beating.length > 0) {
      const top = beating[beating.length - 1];
      const higherCount = countHigherUnseen(top);
      if (higherCount <= 2 || hand.length <= need + 1) {
        return wrapCardChoice(top);
      }
    }

    // Otherwise preserve high cards / Ace and dump lowest losing card
    if (nonAce.length > 0) {
      return wrapCardChoice(nonAce[0]);
    }
    return wrapCardChoice(ace!, 'HIGH');
  }

  // Need <= 0: avoid taking tricks to protect 0 or minimize |bid - tricksWon|
  const safeLosers = nonAce.filter((c) => getCardPower(c) < maxOnTable);
  if (safeLosers.length > 0) {
    // Shed the most dangerous card that is guaranteed to lose right now
    return wrapCardChoice(safeLosers[safeLosers.length - 1]);
  }

  // If leading or nothing beats current table:
  if (isLast && ace) {
    // Last to play and every non-ace would win -> guaranteed dodge with LOW Ace!
    return wrapCardChoice(ace, 'LOW');
  }

  if (nonAce.length > 0) {
    // Prefer shedding the card with the most higher cards still unseen (least likely to win)
    const safest = [...nonAce].sort((a, b) => {
      const diff = countHigherUnseen(b) - countHigherUnseen(a);
      if (diff !== 0) return diff;
      return getCardPower(a) - getCardPower(b);
    })[0];

    // On the last trick or if all non-aces are likely winners and we hold Ace, play Ace LOW
    if (ace && countHigherUnseen(safest) === 0) {
      return wrapCardChoice(ace, 'LOW');
    }
    return wrapCardChoice(safest);
  }

  return wrapCardChoice(ace!, 'LOW');
}

/**
 * Chooses a card (and Ace of Denari choice if applicable) for a bot from its sanitized view.
 */
export function chooseBotCard(
  view: PlayerView,
  difficulty: BotDifficulty,
  _rng: RngFn = Math.random,
): { cardId: CardId; aceChoice?: AceChoice } {
  if (difficulty === 'easy') return chooseEasyCard(view);
  if (difficulty === 'medium') return chooseMediumCard(view);
  return chooseHardCard(view);
}

/**
 * Returns the next legal GameAction suggested by the bot AI for any non-eliminated player
 * (human or bot). Uses `difficulty` if explicitly given, otherwise falls back to the
 * player's own `botDifficulty`, then `state.config.botDifficulty`, then `'medium'`.
 */
export function getSuggestedAction(
  state: GameState,
  playerId: string,
  difficulty?: BotDifficulty,
  rng: RngFn = Math.random,
): GameAction | null {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || player.eliminated) {
    return null;
  }

  const resolvedDifficulty: BotDifficulty =
    difficulty ?? player.botDifficulty ?? state.config.botDifficulty ?? 'medium';
  const view = getPlayerView(state, playerId);

  if (view.phase === 'BIDDING' && view.turnPlayerId === playerId) {
    return {
      type: 'SUBMIT_BID',
      playerId,
      bid: chooseBotBid(view, resolvedDifficulty, rng),
    };
  }

  if (view.phase === 'PLAYING_TRICK' && view.turnPlayerId === playerId) {
    const decision = chooseBotCard(view, resolvedDifficulty, rng);
    return {
      type: 'PLAY_CARD',
      playerId,
      cardId: decision.cardId,
      ...(decision.aceChoice ? { aceChoice: decision.aceChoice } : {}),
    };
  }

  if (view.phase === 'BLIND_ACE_CHOICE' && view.blindAcePlayerId === playerId) {
    return {
      type: 'CHOOSE_BLIND_ACE',
      playerId,
      aceChoice: chooseBotBlindAce(view),
    };
  }

  return null;
}

/**
 * Returns the next GameAction for the given bot if it is currently required to act, or `null`.
 */
export function getBotAction(
  state: GameState,
  botId: string,
  rng: RngFn = Math.random,
): GameAction | null {
  const player = state.players.find((p) => p.id === botId);
  if (!player || !player.isBot || player.eliminated) {
    return null;
  }

  const difficulty: BotDifficulty =
    player.botDifficulty ?? state.config.botDifficulty ?? 'medium';
  return getSuggestedAction(state, botId, difficulty, rng);
}
