import { useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import { GameOverModal } from './components/GameOverModal';
import { GameTable } from './components/GameTable';
import { RoundSummaryModal } from './components/RoundSummaryModal';
import { RulesModal } from './components/RulesModal';
import { SetupScreen } from './components/SetupScreen';
import { StatsModal } from './components/StatsModal';
import { HUMAN_PLAYER_ID, useOfflineGame } from './hooks/useOfflineGame';
import {
  loadLocalStore,
  savePreferences,
  type StoredMatchPreferences,
} from './storage/statsStorage';

export function App() {
  const [preferences, setPreferences] = useState<StoredMatchPreferences>(
    () => loadLocalStore().preferences,
  );
  const [showStats, setShowStats] = useState(false);
  const [showRules, setShowRules] = useState(false);

  // Offline mode pauses manually on TRICK_RESULT (click or Spacebar).
  // Milestone 2 multiplayer lobbies can pass a numeric auto-advance timer here.
  const game = useOfflineGame({ trickResultAutoAdvanceMs: null });

  const handleStartMatch = (prefs: StoredMatchPreferences) => {
    setPreferences(prefs);
    savePreferences(prefs);
    game.startMatch(prefs);
  };

  return (
    <div className="h-[100dvh] w-full overflow-hidden text-amber-50">
      {!game.view ? (
        <SetupScreen
          initialPreferences={preferences}
          onStart={handleStartMatch}
          onOpenStats={() => setShowStats(true)}
          onOpenRules={() => setShowRules(true)}
        />
      ) : (
        <GameTable
          view={game.view}
          humanId={HUMAN_PLAYER_ID}
          skipToastMessage={game.skipToastMessage}
          isModalOpen={showStats || showRules}
          onDismissSkipToast={game.dismissSkipToast}
          onSubmitBid={game.submitBid}
          onPlayCard={game.playCard}
          onChooseBlindAce={game.chooseBlindAce}
          onAdvanceAfterTrick={game.advanceAfterTrick}
          onOpenRules={() => setShowRules(true)}
          onExit={game.exitToMenu}
        />
      )}

      {/* Round Summary Modal */}
      {game.view && game.view.phase === 'ROUND_SUMMARY' && game.view.lastRoundSummary && (
        <RoundSummaryModal
          summary={game.view.lastRoundSummary}
          humanId={HUMAN_PLAYER_ID}
          onContinue={game.advanceAfterRound}
        />
      )}

      {/* Game Over Modal */}
      {game.view && game.view.phase === 'GAME_OVER' && (
        <GameOverModal
          view={game.view}
          humanId={HUMAN_PLAYER_ID}
          onRematch={game.rematch}
          onMenu={game.exitToMenu}
          onOpenStats={() => setShowStats(true)}
        />
      )}

      {/* Stats Modal */}
      <AnimatePresence>
        {showStats && <StatsModal onClose={() => setShowStats(false)} />}
      </AnimatePresence>

      {/* Rules Modal */}
      <AnimatePresence>
        {showRules && <RulesModal onClose={() => setShowRules(false)} />}
      </AnimatePresence>
    </div>
  );
}
