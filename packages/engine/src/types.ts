export type Suit = 'DENARI' | 'COPPE' | 'SPADE' | 'BASTONI';

export type CardValue = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10;

export type CardId = `${CardValue}_${Suit}`;

export interface Card {
  readonly id: CardId;
  readonly suit: Suit;
  readonly value: CardValue;
}

export type AceChoice = 'HIGH' | 'LOW';

export type EndConditionMode = 'first_out' | 'fixed_cycles' | 'last_standing';

export type BotDifficulty = 'easy' | 'medium' | 'hard';

export type GamePhase =
  | 'LOBBY'
  | 'DEALING'
  | 'BIDDING'
  | 'PLAYING_TRICK'
  | 'TRICK_RESULT'
  | 'BLIND_REVEAL'
  | 'BLIND_ACE_CHOICE'
  | 'ROUND_SUMMARY'
  | 'GAME_OVER';

export interface GameConfig {
  initialLives: number;
  endMode: EndConditionMode;
  fixedCyclesCount: number;
  botDifficulty?: BotDifficulty;
}

export interface PlayerSetup {
  id: string;
  name: string;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
}

export interface PlayerState {
  id: string;
  name: string;
  seatIndex: number;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  lives: number;
  eliminated: boolean;
  eliminatedAtRound: number | null;
  hand: Card[];
  bid: number | null;
  tricksWon: number;
}

export interface PlayedCard {
  playerId: string;
  card: Card;
  aceChoice?: AceChoice;
  power: number;
}

export interface RoundPlayerSummary {
  playerId: string;
  name: string;
  bid: number;
  tricksWon: number;
  livesLost: number;
  livesBefore: number;
  livesAfter: number;
  eliminatedNow: boolean;
}

export interface RoundSummary {
  roundNumber: number;
  cycleNumber: number;
  cardsInRound: number;
  isBlindRound: boolean;
  players: RoundPlayerSummary[];
}

export interface GameState {
  phase: GamePhase;
  config: GameConfig;
  players: PlayerState[];
  roundNumber: number;
  cycleNumber: number;
  roundSequenceIndex: number;
  cardsInRound: number;
  isBlindRound: boolean;
  dealerSeatIndex: number;
  dealerSkipTriggered: boolean;
  dealerSkipMessage: string | null;
  turnPlayerId: string | null;
  trickNumber: number;
  trickLeaderId: string | null;
  currentTrick: PlayedCard[];
  trickWinnerId: string | null;
  playedCardsInRound: PlayedCard[];
  blindAcePlayerId: string | null;
  lastRoundSummary: RoundSummary | null;
  winnerIds: string[];
}

export interface PlayerViewEntry {
  id: string;
  name: string;
  seatIndex: number;
  isBot: boolean;
  botDifficulty?: BotDifficulty;
  lives: number;
  eliminated: boolean;
  eliminatedAtRound: number | null;
  cardCount: number;
  visibleHand: Array<Card | null>;
  bid: number | null;
  tricksWon: number;
}

export interface PlayerView {
  viewerId: string;
  isSpectator: boolean;
  isExternalSpectator: boolean;
  phase: GamePhase;
  config: GameConfig;
  players: PlayerViewEntry[];
  roundNumber: number;
  cycleNumber: number;
  roundSequenceIndex: number;
  cardsInRound: number;
  isBlindRound: boolean;
  dealerSeatIndex: number;
  dealerSkipTriggered: boolean;
  dealerSkipMessage: string | null;
  turnPlayerId: string | null;
  trickNumber: number;
  trickLeaderId: string | null;
  currentTrick: PlayedCard[];
  trickWinnerId: string | null;
  playedCardsInRound: PlayedCard[];
  blindAcePlayerId: string | null;
  lastRoundSummary: RoundSummary | null;
  winnerIds: string[];
  validBids: number[];
  forbiddenBid: number | null;
}

export type GameAction =
  | { type: 'START_GAME' }
  | { type: 'FINISH_DEALING' }
  | { type: 'SUBMIT_BID'; playerId: string; bid: number }
  | { type: 'PLAY_CARD'; playerId: string; cardId: CardId; aceChoice?: AceChoice }
  | { type: 'RESOLVE_BLIND_REVEAL' }
  | { type: 'CHOOSE_BLIND_ACE'; playerId: string; aceChoice: AceChoice }
  | { type: 'ADVANCE_AFTER_TRICK' }
  | { type: 'ADVANCE_AFTER_ROUND' };

export type RngFn = () => number;
