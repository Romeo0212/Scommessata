import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  applyAction,
  createInitialState,
  getBotAction,
  getPlayerView,
} from '@scommessata/engine';
import type {
  AceChoice,
  CardId,
  GameState,
  PlayerSetup,
  PlayerView,
} from '@scommessata/engine';
import {
  recordGameResult,
  recordRoundStat,
  type StoredMatchPreferences,
} from '../storage/statsStorage';

export const HUMAN_PLAYER_ID = 'human';

const BOT_NAMES = [
  'Marco',
  'Giulia',
  'Lorenzo',
  'Chiara',
  'Matteo',
  'Sofia',
  'Davide',
  'Elena',
];

function randomDelay(minMs: number, maxMs: number): number {
  return Math.round(minMs + Math.random() * (maxMs - minMs));
}

function buildMatchPlayers(prefs: StoredMatchPreferences): PlayerSetup[] {
  const players: PlayerSetup[] = [
    {
      id: HUMAN_PLAYER_ID,
      name: prefs.nickname.trim() || 'Ospite',
      isBot: false,
    },
  ];

  const botCount = prefs.playerCount - 1;
  for (let i = 0; i < botCount; i += 1) {
    players.push({
      id: `bot_${i + 1}`,
      name: BOT_NAMES[i % BOT_NAMES.length],
      isBot: true,
      botDifficulty: prefs.botDifficulties?.[i] ?? prefs.botDifficulty,
    });
  }

  return players;
}

export interface UseOfflineGameOptions {
  /**
   * Auto-advance delay in ms for `TRICK_RESULT`.
   * - `null` (default offline): pause until manual click or Spacebar press.
   * - number >= 0: automatically advance after the configured ms (ready for Milestone 2 lobbies).
   */
  trickResultAutoAdvanceMs?: number | null;
}

export interface UseOfflineGameResult {
  view: PlayerView | null;
  lastPreferences: StoredMatchPreferences | null;
  skipToastMessage: string | null;
  dismissSkipToast: () => void;
  startMatch: (prefs: StoredMatchPreferences) => void;
  rematch: () => void;
  exitToMenu: () => void;
  submitBid: (bid: number) => void;
  playCard: (cardId: CardId, aceChoice?: AceChoice) => void;
  chooseBlindAce: (aceChoice: AceChoice) => void;
  advanceAfterTrick: () => void;
  advanceAfterRound: () => void;
}

export function useOfflineGame(options: UseOfflineGameOptions = {}): UseOfflineGameResult {
  const { trickResultAutoAdvanceMs = null } = options;

  const [state, setState] = useState<GameState | null>(null);
  const [lastPreferences, setLastPreferences] = useState<StoredMatchPreferences | null>(null);
  const [skipToastMessage, setSkipToastMessage] = useState<string | null>(null);
  const recordedRoundsRef = useRef<Set<number>>(new Set());
  const recordedGameOverRef = useRef(false);
  const lastToastRoundRef = useRef<number | null>(null);

  const view = useMemo(
    () => (state ? getPlayerView(state, HUMAN_PLAYER_ID) : null),
    [state],
  );

  const startMatch = useCallback((prefs: StoredMatchPreferences) => {
    const initial = createInitialState(buildMatchPlayers(prefs), {
      initialLives: prefs.initialLives,
      endMode: prefs.endMode,
      fixedCyclesCount: prefs.fixedCyclesCount,
      botDifficulty: prefs.botDifficulty,
    });
    recordedRoundsRef.current = new Set();
    recordedGameOverRef.current = false;
    lastToastRoundRef.current = null;
    setSkipToastMessage(null);
    setLastPreferences(prefs);
    setState(applyAction(initial, { type: 'START_GAME' }));
  }, []);

  const rematch = useCallback(() => {
    if (lastPreferences) {
      startMatch(lastPreferences);
    }
  }, [lastPreferences, startMatch]);

  const exitToMenu = useCallback(() => {
    setState(null);
    setSkipToastMessage(null);
    lastToastRoundRef.current = null;
  }, []);

  const dismissSkipToast = useCallback(() => {
    setSkipToastMessage(null);
  }, []);

  const submitBid = useCallback((bid: number) => {
    setState((prev) => {
      if (!prev || prev.phase !== 'BIDDING' || prev.turnPlayerId !== HUMAN_PLAYER_ID) {
        return prev;
      }
      return applyAction(prev, { type: 'SUBMIT_BID', playerId: HUMAN_PLAYER_ID, bid });
    });
  }, []);

  const playCard = useCallback((cardId: CardId, aceChoice?: AceChoice) => {
    setState((prev) => {
      if (!prev || prev.phase !== 'PLAYING_TRICK' || prev.turnPlayerId !== HUMAN_PLAYER_ID) {
        return prev;
      }
      return applyAction(prev, {
        type: 'PLAY_CARD',
        playerId: HUMAN_PLAYER_ID,
        cardId,
        ...(aceChoice ? { aceChoice } : {}),
      });
    });
  }, []);

  const chooseBlindAce = useCallback((aceChoice: AceChoice) => {
    setState((prev) => {
      if (
        !prev ||
        prev.phase !== 'BLIND_ACE_CHOICE' ||
        prev.blindAcePlayerId !== HUMAN_PLAYER_ID
      ) {
        return prev;
      }
      return applyAction(prev, {
        type: 'CHOOSE_BLIND_ACE',
        playerId: HUMAN_PLAYER_ID,
        aceChoice,
      });
    });
  }, []);

  const advanceAfterTrick = useCallback(() => {
    setState((prev) => {
      if (!prev || prev.phase !== 'TRICK_RESULT') return prev;
      return applyAction(prev, { type: 'ADVANCE_AFTER_TRICK' });
    });
  }, []);

  const advanceAfterRound = useCallback(() => {
    setState((prev) => {
      if (!prev || prev.phase !== 'ROUND_SUMMARY') return prev;
      return applyAction(prev, { type: 'ADVANCE_AFTER_ROUND' });
    });
  }, []);

  // Show discreet toast notification when the 5-player dealer skip triggers
  useEffect(() => {
    if (!state) return;
    if (
      state.dealerSkipTriggered &&
      state.dealerSkipMessage &&
      lastToastRoundRef.current !== state.roundNumber
    ) {
      lastToastRoundRef.current = state.roundNumber;
      setSkipToastMessage(state.dealerSkipMessage);
      const timer = window.setTimeout(() => {
        setSkipToastMessage(null);
      }, 5500);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [state]);

  // Persist local stats once per completed round and once per completed game
  useEffect(() => {
    if (!state) return;

    if (
      (state.phase === 'ROUND_SUMMARY' || state.phase === 'GAME_OVER') &&
      state.lastRoundSummary
    ) {
      const roundKey = state.lastRoundSummary.roundNumber;
      if (!recordedRoundsRef.current.has(roundKey)) {
        const humanEntry = state.lastRoundSummary.players.find(
          (p) => p.playerId === HUMAN_PLAYER_ID,
        );
        recordedRoundsRef.current.add(roundKey);
        if (humanEntry) {
          recordRoundStat('vs_bot', {
            livesLost: humanEntry.livesLost,
            isBlindRound: state.lastRoundSummary.isBlindRound,
          });
        }
      }
    }

    if (state.phase === 'GAME_OVER' && !recordedGameOverRef.current) {
      recordedGameOverRef.current = true;
      const didWin = state.winnerIds.includes(HUMAN_PLAYER_ID);
      if (didWin) {
        recordGameResult('vs_bot', state.winnerIds.length > 1 ? 'tie_win' : 'solo_win');
      } else {
        recordGameResult('vs_bot', 'loss');
      }
    }
  }, [state]);

  // Automated FSM progression for dealing, human-paced bot turns, blind reveal,
  // and optional auto-advance on TRICK_RESULT
  useEffect(() => {
    if (!state) return undefined;

    if (state.phase === 'DEALING') {
      const delay = state.isBlindRound ? 750 : 650;
      const timer = window.setTimeout(() => {
        setState((prev) =>
          prev && prev.phase === 'DEALING'
            ? applyAction(prev, { type: 'FINISH_DEALING' })
            : prev,
        );
      }, delay);
      return () => window.clearTimeout(timer);
    }

    if (state.phase === 'BLIND_REVEAL') {
      const timer = window.setTimeout(() => {
        setState((prev) =>
          prev && prev.phase === 'BLIND_REVEAL'
            ? applyAction(prev, { type: 'RESOLVE_BLIND_REVEAL' })
            : prev,
        );
      }, 1450);
      return () => window.clearTimeout(timer);
    }

    if (state.phase === 'TRICK_RESULT') {
      if (trickResultAutoAdvanceMs !== null && trickResultAutoAdvanceMs >= 0) {
        const timer = window.setTimeout(() => {
          setState((prev) =>
            prev && prev.phase === 'TRICK_RESULT'
              ? applyAction(prev, { type: 'ADVANCE_AFTER_TRICK' })
              : prev,
          );
        }, trickResultAutoAdvanceMs);
        return () => window.clearTimeout(timer);
      }
      return undefined;
    }

    if (state.phase === 'BLIND_ACE_CHOICE' && state.blindAcePlayerId) {
      const acePlayer = state.players.find((p) => p.id === state.blindAcePlayerId);
      if (acePlayer?.isBot) {
        const timer = window.setTimeout(() => {
          setState((prev) => {
            if (!prev || prev.phase !== 'BLIND_ACE_CHOICE' || !prev.blindAcePlayerId) {
              return prev;
            }
            const action = getBotAction(prev, prev.blindAcePlayerId);
            return action ? applyAction(prev, action) : prev;
          });
        }, randomDelay(850, 1150));
        return () => window.clearTimeout(timer);
      }
      return undefined;
    }

    if (
      (state.phase === 'BIDDING' || state.phase === 'PLAYING_TRICK') &&
      state.turnPlayerId
    ) {
      const current = state.players.find((p) => p.id === state.turnPlayerId);
      if (current?.isBot) {
        const delay =
          state.phase === 'BIDDING' ? randomDelay(650, 1050) : randomDelay(700, 1050);
        const timer = window.setTimeout(() => {
          setState((prev) => {
            if (!prev || !prev.turnPlayerId) return prev;
            if (prev.phase !== 'BIDDING' && prev.phase !== 'PLAYING_TRICK') return prev;
            const action = getBotAction(prev, prev.turnPlayerId);
            return action ? applyAction(prev, action) : prev;
          });
        }, delay);
        return () => window.clearTimeout(timer);
      }
    }

    return undefined;
  }, [state, trickResultAutoAdvanceMs]);

  return {
    view,
    lastPreferences,
    skipToastMessage,
    dismissSkipToast,
    startMatch,
    rematch,
    exitToMenu,
    submitBid,
    playCard,
    chooseBlindAce,
    advanceAfterTrick,
    advanceAfterRound,
  };
}
