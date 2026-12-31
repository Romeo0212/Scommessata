import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import {
  isValidRoomCode,
  normalizeRoomCode,
  type JoinMode,
  type LobbyVisibility,
  type RoomMember,
} from '@scommessata/engine';
import { GameOverModal } from './components/GameOverModal';
import { GameTable } from './components/GameTable';
import { LobbyScreen } from './components/LobbyScreen';
import { PwaUpdateBanner } from './components/PwaUpdateBanner';
import { RoomChatOverlay, useRoomChatState } from './components/RoomChat';
import { RoundSummaryModal } from './components/RoundSummaryModal';
import { RulesModal } from './components/RulesModal';
import { SetupScreen, type SetupTab } from './components/SetupScreen';
import { StatsModal } from './components/StatsModal';
import { HUMAN_PLAYER_ID, useOfflineGame } from './hooks/useOfflineGame';
import { useOnlineGame } from './hooks/useOnlineGame';
import { usePwaUpdate } from './hooks/usePwaUpdate';
import { loadActiveOnlineSession } from './online/sessionToken';
import {
  loadLocalStore,
  savePreferences,
  type StoredMatchPreferences,
} from './storage/statsStorage';

function getInitialRoomFromUrl(): string {
  try {
    const param = new URLSearchParams(window.location.search).get('room');
    if (!param) return '';
    const normalized = normalizeRoomCode(param);
    return isValidRoomCode(normalized) ? normalized : '';
  } catch {
    return '';
  }
}

export function App() {
  const [preferences, setPreferences] = useState<StoredMatchPreferences>(
    () => loadLocalStore().preferences,
  );
  const [showStats, setShowStats] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const chatButtonRef = useRef<HTMLButtonElement | null>(null);
  const roundSummaryChatButtonRef = useRef<HTMLButtonElement | null>(null);

  const initialUrlRoom = useMemo(() => getInitialRoomFromUrl(), []);

  // Offline mode pauses manually on TRICK_RESULT (click or Spacebar).
  const offline = useOfflineGame({ trickResultAutoAdvanceMs: null });
  const online = useOnlineGame();
  const pwaUpdate = usePwaUpdate();

  const initialSetupTab: SetupTab =
    initialUrlRoom || online.errorCode === 'PLAYER_KICKED' ? 'join' : 'offline';

  // Seamless F5 reload reconnect into the active online room (if any)
  const autoReconnectDoneRef = useRef(false);
  useEffect(() => {
    if (autoReconnectDoneRef.current) return;
    autoReconnectDoneRef.current = true;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    const activeSession = loadActiveOnlineSession();
    if (activeSession && isValidRoomCode(activeSession.roomCode)) {
      online.joinRoom(activeSession.roomCode, activeSession.nickname, 'code');
    }
  }, [online.joinRoom]);

  const handleStartOffline = (prefs: StoredMatchPreferences) => {
    setPreferences(prefs);
    savePreferences(prefs);
    offline.startMatch(prefs);
  };

  const handleCreateLobby = ({
    nickname,
    lobbyName,
    visibility,
    listed,
  }: {
    nickname: string;
    lobbyName: string;
    visibility: LobbyVisibility;
    listed: boolean;
  }) => {
    const safeName = nickname.trim() || 'Ospite';
    const nextPrefs = { ...preferences, nickname: safeName };
    setPreferences(nextPrefs);
    savePreferences(nextPrefs);
    online.createRoom({ nickname: safeName, lobbyName, visibility, listed });
  };

  const handleJoinLobby = (
    roomCode: string,
    nickname: string,
    joinMode: JoinMode = 'code',
  ) => {
    const safeName = nickname.trim() || 'Ospite';
    const nextPrefs = { ...preferences, nickname: safeName };
    setPreferences(nextPrefs);
    savePreferences(nextPrefs);
    online.joinRoom(roomCode, safeName, joinMode);
  };

  const isOnlineLobby = online.room?.status === 'LOBBY';
  const isOnlinePlaying = Boolean(online.room?.status === 'PLAYING' && online.view);
  const isOnlineActive = Boolean((isOnlineLobby || isOnlinePlaying) && online.room && online.playerId);
  const isOfflinePlaying = Boolean(offline.view);
  const isPlaying = isOnlinePlaying || isOfflinePlaying;
  const isHomeScreen = !isOnlineLobby && !isOnlinePlaying && !isOfflinePlaying;
  const isOfflineGameOver = Boolean(isOfflinePlaying && offline.view?.phase === 'GAME_OVER');
  const isOnlineGameOver = Boolean(isOnlinePlaying && online.view?.phase === 'GAME_OVER');
  const canShowPwaUpdateBanner =
    pwaUpdate.needRefresh &&
    !pwaUpdate.dismissed &&
    (isHomeScreen || isOnlineLobby || isOfflineGameOver || isOnlineGameOver);

  useEffect(() => {
    if (!isOnlineActive) {
      setIsChatOpen(false);
    }
  }, [isOnlineActive]);

  const roomChat = useRoomChatState({
    roomCode: isOnlineActive ? (online.room?.roomCode ?? null) : null,
    messages: online.chatMessages,
    playerId: online.playerId,
    isOpen: isChatOpen,
  });

  const handleToggleChat = useCallback(() => {
    setIsChatOpen((prev) => !prev);
  }, []);

  const handleCloseChat = useCallback(() => {
    setIsChatOpen(false);
  }, []);

  const isOnlineRoundSummary = Boolean(
    isOnlinePlaying && online.view?.phase === 'ROUND_SUMMARY' && online.view.lastRoundSummary,
  );

  const chatControl = useMemo(
    () => ({
      isOpen: isChatOpen,
      unreadCount: roomChat.unreadCount,
      onToggle: handleToggleChat,
      buttonRef: chatButtonRef,
      elevatedWhenOpen: !isOnlineRoundSummary,
    }),
    [isChatOpen, roomChat.unreadCount, handleToggleChat, isOnlineRoundSummary],
  );

  const roundSummaryChatControl = useMemo(
    () => ({
      isOpen: isChatOpen,
      unreadCount: roomChat.unreadCount,
      onToggle: handleToggleChat,
      buttonRef: roundSummaryChatButtonRef,
    }),
    [isChatOpen, roomChat.unreadCount, handleToggleChat],
  );

  const hasBlockingModal =
    showStats ||
    showRules ||
    Boolean(isOnlinePlaying && online.view && online.view.phase === 'GAME_OVER');

  const onlineMembersById = useMemo(() => {
    const map: Record<string, RoomMember> = {};
    for (const m of online.room?.members ?? []) {
      map[m.id] = m;
    }
    return map;
  }, [online.room?.members]);

  const onlineHostName = online.room?.hostId
    ? onlineMembersById[online.room.hostId]?.name
    : undefined;

  const onlineLoading =
    !online.room &&
    (online.connectionStatus === 'connecting' || online.connectionStatus === 'reconnecting');

  return (
    <MotionConfig reducedMotion="user">
      <div
        className={
          isPlaying
            ? 'h-[100dvh] w-full overflow-hidden text-amber-50'
            : 'min-h-[100dvh] w-full overflow-x-hidden text-amber-50'
        }
      >
      {!isOnlineLobby && !isOnlinePlaying && !isOfflinePlaying && (
        <SetupScreen
          initialPreferences={preferences}
          initialTab={initialSetupTab}
          initialRoomCode={initialUrlRoom}
          inviteBanner={Boolean(initialUrlRoom)}
          onlineLoading={onlineLoading}
          onlineError={online.errorMessage}
          onlineErrorCode={online.errorCode}
          onClearOnlineError={online.clearError}
          onStart={handleStartOffline}
          onCreateLobby={handleCreateLobby}
          onJoinLobby={handleJoinLobby}
          onOpenStats={() => setShowStats(true)}
          onOpenRules={() => setShowRules(true)}
        />
      )}

      {isOnlineLobby && online.room && (
        <LobbyScreen
          room={online.room}
          playerId={online.playerId}
          isHost={online.isHost}
          connectionStatus={
            online.connectionStatus === 'idle' ? 'disconnected' : online.connectionStatus
          }
          notice={online.notice}
          chat={chatControl}
          onDismissNotice={online.dismissNotice}
          onUpdateSettings={online.updateSettings}
          onUpdateLobbyVisibility={online.updateLobbyVisibility}
          onAddBot={online.addBot}
          onRemoveBot={online.removeBot}
          onSetBotDifficulty={online.setBotDifficulty}
          onKickPlayer={online.kickPlayer}
          onStartGame={online.startGame}
          onOpenRules={() => setShowRules(true)}
          onLeave={online.exitToMenu}
        />
      )}

      {isOfflinePlaying && offline.view && (
        <GameTable
          view={offline.view}
          humanId={HUMAN_PLAYER_ID}
          skipToastMessage={offline.skipToastMessage}
          isModalOpen={showStats || showRules}
          onDismissSkipToast={offline.dismissSkipToast}
          onSubmitBid={offline.submitBid}
          onPlayCard={offline.playCard}
          onChooseBlindAce={offline.chooseBlindAce}
          onAdvanceAfterTrick={offline.advanceAfterTrick}
          onOpenRules={() => setShowRules(true)}
          onExit={offline.exitToMenu}
        />
      )}

      {isOnlinePlaying && online.room && online.view && online.playerId && (
        <GameTable
          view={online.view}
          humanId={online.playerId}
          skipToastMessage={online.skipToastMessage}
          isModalOpen={showStats || showRules}
          online={{
            roomCode: online.room.roomCode,
            isHost: online.isHost,
            isActionPending: online.isActionPending,
            connectionStatus:
              online.connectionStatus === 'idle' ? 'disconnected' : online.connectionStatus,
            membersById: onlineMembersById,
            trickPauseMode: online.room.settings.trickPauseMode,
            hasTurnTimer: online.room.settings.turnTimerSeconds !== null,
            clockOffsetMs: online.clockOffsetMs,
            turnTimer: online.turnTimer,
            trickTimer: online.trickTimer,
            notice: online.notice,
            chat: chatControl,
            onDismissNotice: online.dismissNotice,
            onReplaceDisconnectedWithBot: online.replaceDisconnectedWithBot,
          }}
          onDismissSkipToast={online.dismissSkipToast}
          onSubmitBid={online.submitBid}
          onPlayCard={online.playCard}
          onChooseBlindAce={online.chooseBlindAce}
          onAdvanceAfterTrick={online.advanceAfterTrick}
          onOpenRules={() => setShowRules(true)}
          onExit={online.exitToMenu}
        />
      )}

      {/* Offline Round Summary */}
      {isOfflinePlaying &&
        offline.view &&
        offline.view.phase === 'ROUND_SUMMARY' &&
        offline.view.lastRoundSummary && (
          <RoundSummaryModal
            summary={offline.view.lastRoundSummary}
            humanId={HUMAN_PLAYER_ID}
            onContinue={offline.advanceAfterRound}
          />
        )}

      {/* Online Round Summary */}
      {isOnlinePlaying &&
        online.room &&
        online.view &&
        online.playerId &&
        online.view.phase === 'ROUND_SUMMARY' &&
        online.view.lastRoundSummary && (
          <RoundSummaryModal
            summary={online.view.lastRoundSummary}
            humanId={online.playerId}
            onContinue={online.advanceAfterRound}
            chat={roundSummaryChatControl}
            onlineReady={{
              hasClickedReady: online.room.readyHumanIds.includes(online.playerId),
              isActionPending: online.isActionPending,
              readyCount: online.room.readyHumanIds.length,
              requiredCount: online.room.requiredReadyHumanIds.length,
              remainingSeconds: online.roundSummaryRemainingSeconds,
              timer: online.roundSummaryTimer,
              clockOffsetMs: online.clockOffsetMs,
              isSpectator: online.view.isExternalSpectator,
            }}
          />
        )}

      {/* Offline Game Over */}
      {isOfflinePlaying && offline.view && offline.view.phase === 'GAME_OVER' && (
        <GameOverModal
          view={offline.view}
          humanId={HUMAN_PLAYER_ID}
          onRematch={offline.rematch}
          onMenu={offline.exitToMenu}
          onOpenStats={() => setShowStats(true)}
        />
      )}

      {/* Online Game Over */}
      {isOnlinePlaying && online.view && online.playerId && online.view.phase === 'GAME_OVER' && (
        <GameOverModal
          view={online.view}
          humanId={online.playerId}
          onRematch={online.rematch}
          onMenu={() => online.exitToMenu()}
          onOpenStats={() => setShowStats(true)}
          onlineRematch={{
            isHost: online.isHost,
            hostName: onlineHostName,
          }}
        />
      )}

      {/* Online Room Chat Overlay (only in multiplayer online, never offline) */}
      {isOnlineActive && online.room && online.playerId && (
        <RoomChatOverlay
          isOpen={isChatOpen}
          messages={online.chatMessages}
          playerId={online.playerId}
          connectionStatus={
            online.connectionStatus === 'idle' ? 'disconnected' : online.connectionStatus
          }
          chatError={online.chatError}
          previewMessages={roomChat.previewMessages}
          mutePreviews={roomChat.mutePreviews}
          hasBlockingModal={hasBlockingModal}
          triggerRef={isOnlineRoundSummary ? roundSummaryChatButtonRef : chatButtonRef}
          onClose={handleCloseChat}
          onSendMessage={online.sendChatMessage}
          onToggleMutePreviews={roomChat.toggleMutePreviews}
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

      {/* Discreet PWA update banner (only in safe non-active-match states) */}
      <AnimatePresence>
        {canShowPwaUpdateBanner && (
          <PwaUpdateBanner
            isUpdating={pwaUpdate.isUpdating}
            onUpdate={() => {
              void pwaUpdate.applyUpdate();
            }}
            onDismiss={pwaUpdate.dismissUpdate}
          />
        )}
      </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
