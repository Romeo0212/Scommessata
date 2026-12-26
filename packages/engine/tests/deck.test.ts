import { describe, expect, it } from 'vitest';
import { createDeck, getCardPower, isAceOfDenari, shuffleDeck, SUIT_ORDER } from '../src/index.js';
import type { Card } from '../src/index.js';

function makeSeededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

describe('deck & power hierarchy', () => {
  it('creates exactly 40 unique cards across 4 suits and values 1..10', () => {
    const deck = createDeck();
    expect(deck).toHaveLength(40);
    expect(new Set(deck.map((c) => c.id)).size).toBe(40);

    for (const suit of SUIT_ORDER) {
      const suitCards = deck.filter((c) => c.suit === suit);
      expect(suitCards).toHaveLength(10);
      expect(suitCards.map((c) => c.value)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    }
  });

  it('computes exact power values for all suits and numbers', () => {
    const card = (id: string): Card => {
      const [v, suit] = id.split('_');
      return { id: id as Card['id'], suit: suit as Card['suit'], value: Number(v) as Card['value'] };
    };

    expect(getCardPower(card('1_BASTONI'))).toBe(1);
    expect(getCardPower(card('3_BASTONI'))).toBe(3); // no Briscola rule
    expect(getCardPower(card('10_BASTONI'))).toBe(10);

    expect(getCardPower(card('1_SPADE'))).toBe(11);
    expect(getCardPower(card('10_SPADE'))).toBe(20);

    expect(getCardPower(card('1_COPPE'))).toBe(21);
    expect(getCardPower(card('10_COPPE'))).toBe(30);

    expect(getCardPower(card('2_DENARI'))).toBe(32);
    expect(getCardPower(card('10_DENARI'))).toBe(40);

    // Strictly increasing across suit boundaries
    expect(getCardPower(card('10_BASTONI'))).toBeLessThan(getCardPower(card('1_SPADE')));
    expect(getCardPower(card('10_SPADE'))).toBeLessThan(getCardPower(card('1_COPPE')));
    expect(getCardPower(card('10_COPPE'))).toBeLessThan(getCardPower(card('2_DENARI')));
  });

  it('handles Ace of Denari dynamically (HIGH=41, LOW=0, throws if omitted)', () => {
    const ace: Card = { id: '1_DENARI', suit: 'DENARI', value: 1 };
    expect(isAceOfDenari(ace)).toBe(true);
    expect(getCardPower(ace, 'HIGH')).toBe(41);
    expect(getCardPower(ace, 'LOW')).toBe(0);
    expect(() => getCardPower(ace)).toThrow();
    expect(getCardPower(ace, 'HIGH')).toBeGreaterThan(getCardPower({ id: '10_DENARI', suit: 'DENARI', value: 10 }));
    expect(getCardPower(ace, 'LOW')).toBeLessThan(getCardPower({ id: '1_BASTONI', suit: 'BASTONI', value: 1 }));
  });

  it('shuffles cleanly without mutating the original deck', () => {
    const original = createDeck();
    const originalIds = original.map((c) => c.id);
    const shuffled = shuffleDeck(original, makeSeededRng(42));

    expect(original.map((c) => c.id)).toEqual(originalIds);
    expect(shuffled).toHaveLength(40);
    expect(new Set(shuffled.map((c) => c.id)).size).toBe(40);
    expect(shuffled.map((c) => c.id)).not.toEqual(originalIds);
  });
});
