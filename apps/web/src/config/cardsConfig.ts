import type { Card, CardValue, Suit } from '@scommessata/engine';

export type CardImageExtension = 'png' | 'svg' | 'webp' | 'jpg';

/**
 * Configurazione centralizzata degli asset delle carte.
 *
 * Inserisci le immagini nella cartella `apps/web/public/cards/` usando i nomi:
 * - Dorso: `back.png`
 * - Denari: `denari_1.png` .. `denari_10.png`
 * - Coppe: `coppe_1.png` .. `coppe_10.png`
 * - Spade: `spade_1.png` .. `spade_10.png`
 * - Bastoni: `bastoni_1.png` .. `bastoni_10.png`
 *
 * Se usi un formato diverso (es. `.svg` o `.webp`), cambia `extension` qui sotto.
 * Se un file non e' presente, `<PlayingCard />` mostra automaticamente il fallback vettoriale.
 */
export const CARDS_CONFIG: {
  basePath: string;
  extension: CardImageExtension;
} = {
  basePath: '/cards',
  extension: 'png',
};

export const SUIT_FILE_NAMES: Record<Suit, string> = {
  DENARI: 'denari',
  COPPE: 'coppe',
  SPADE: 'spade',
  BASTONI: 'bastoni',
};

export interface SuitMeta {
  label: string;
  shortLabel: string;
  primaryColor: string;
  secondaryColor: string;
  bgTint: string;
  rankOrder: string;
}

export const SUIT_META: Record<Suit, SuitMeta> = {
  DENARI: {
    label: 'Denari',
    shortLabel: 'D',
    primaryColor: '#b45309',
    secondaryColor: '#f59e0b',
    bgTint: 'rgba(245, 158, 11, 0.14)',
    rankOrder: '1° (più forte)',
  },
  COPPE: {
    label: 'Coppe',
    shortLabel: 'C',
    primaryColor: '#b91c1c',
    secondaryColor: '#ef4444',
    bgTint: 'rgba(239, 68, 68, 0.12)',
    rankOrder: '2°',
  },
  SPADE: {
    label: 'Spade',
    shortLabel: 'S',
    primaryColor: '#1e3a8a',
    secondaryColor: '#3b82f6',
    bgTint: 'rgba(59, 130, 246, 0.12)',
    rankOrder: '3°',
  },
  BASTONI: {
    label: 'Bastoni',
    shortLabel: 'B',
    primaryColor: '#166534',
    secondaryColor: '#22c55e',
    bgTint: 'rgba(34, 197, 94, 0.12)',
    rankOrder: '4° (più debole)',
  },
};

export const VALUE_LABELS: Record<CardValue, string> = {
  1: 'Asso',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: 'Fante',
  9: 'Cavallo',
  10: 'Re',
};

export const VALUE_SHORT: Record<CardValue, string> = {
  1: 'A',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: 'F',
  9: 'C',
  10: 'R',
};

export function getCardImagePath(card: Pick<Card, 'suit' | 'value'>): string {
  return `${CARDS_CONFIG.basePath}/${SUIT_FILE_NAMES[card.suit]}_${card.value}.${CARDS_CONFIG.extension}`;
}

export function getCardBackImagePath(): string {
  return `${CARDS_CONFIG.basePath}/back.${CARDS_CONFIG.extension}`;
}
