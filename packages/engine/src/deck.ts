import type { AceChoice, Card, CardId, CardValue, RngFn, Suit } from './types.js';

/** Weakest to strongest suit order. */
export const SUIT_ORDER: readonly Suit[] = ['BASTONI', 'SPADE', 'COPPE', 'DENARI'];

/** Round card counts per cycle. */
export const ROUND_CARD_SEQUENCE = [5, 4, 3, 2, 1] as const;

const SUIT_OFFSET: Record<Suit, number> = {
  BASTONI: 0,
  SPADE: 10,
  COPPE: 20,
  DENARI: 30,
};

const ALL_VALUES: readonly CardValue[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

export function isAceOfDenari(card: Card): boolean {
  return card.suit === 'DENARI' && card.value === 1;
}

/**
 * Returns the unique numeric strength of a card.
 * - BASTONI: 1..10
 * - SPADE: 11..20
 * - COPPE: 21..30
 * - DENARI: 32..40 (2..10)
 * - 1_DENARI: 41 when 'HIGH', 0 when 'LOW'
 */
export function getCardPower(card: Card, aceChoice?: AceChoice): number {
  if (isAceOfDenari(card)) {
    if (aceChoice === 'HIGH') return 41;
    if (aceChoice === 'LOW') return 0;
    throw new Error("La scelta HIGH o LOW e' obbligatoria per l'Asso di Denari (1_DENARI).");
  }
  return SUIT_OFFSET[card.suit] + card.value;
}

/**
 * Sort key for displaying cards in hand (keeps 1_DENARI at the top as 41).
 */
export function getSortPower(card: Card): number {
  return isAceOfDenari(card) ? 41 : getCardPower(card);
}

/**
 * Creates a fresh ordered 40-card Italian deck.
 */
export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUIT_ORDER) {
    for (const value of ALL_VALUES) {
      deck.push({
        id: `${value}_${suit}` as CardId,
        suit,
        value,
      });
    }
  }
  return deck;
}

/**
 * Returns a new array shuffled using Fisher-Yates without mutating the input.
 */
export function shuffleDeck(deck: readonly Card[], rng: RngFn = Math.random): Card[] {
  const result = [...deck];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = result[i];
    result[i] = result[j];
    result[j] = tmp;
  }
  return result;
}
