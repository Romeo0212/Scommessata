import { useCallback, useEffect, useRef, useState } from 'react';
import PartySocket from 'partysocket';
import {
  CHAT_HISTORY_LIMIT,
  generateRoomCode,
  isValidRoomCode,
  normalizeRoomCode,
  type AceChoice,
  type BotDifficulty,
  type CardId,
  type ChatMessage,
  type ClientMessage,
  type JoinMode,
  type LobbySettings,
  type LobbyVisibility,
  type NextHostChoice,
  type PlayerView,
  type RoomErrorCode,
  type RoomNotice,
  type RoomSnapshot,
  type ServerMessage,
} from '@scommessata/engine';
import type { TimerWindow } from '../components/CountdownRing';
import { recordGameResult, recordRoundStat } from '../storage/statsStorage';
import {
  clearActiveOnlineSession,
  getClientId,
  getServerHost,
  resolveSessionToken,
  saveActiveOnlineSession,
} from '../online/sessionToken';

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'disconnected';

interface ActiveConnectionTarget {
  roomCode: string;
  nickname: string;
  intent: 'create' | 'join';
  joinMode?: JoinMode;
  lobbyName?: string;
  visibility?: LobbyVisibility;
  listed?: boolean;
}

export interface CreateRoomParams {
  nickname: string;
  lobbyName: string;
  visibility: LobbyVisibility;
  listed?: boolean;
}

export interface UseOnlineGameResult {
  // Same core gameplay interface as useOfflineGame
  view: PlayerView | null;
  skipToastMessage: string | null;
  dismissSkipToast: () => void;
  submitBid: (bid: number) => void;
  playCard: (cardId: CardId, aceChoice?: AceChoice) => void;
  chooseBlindAce: (aceChoice: AceChoice) => void;
  advanceAfterTrick: () => void;
  advanceAfterRound: () => void;
  rematch: () => void;
  exitToMenu: (nextHostId?: NextHostChoice) => void;

  // Online-specific state and controls
  room: RoomSnapshot | null;
  playerId: string | null;
  isHost: boolean;
  isActionPending: boolean;
  connectionStatus: ConnectionStatus;
  errorMessage: string | null;
  errorCode: RoomErrorCode | null;
  clearError: () => void;
  notice: RoomNotice | null;
  dismissNotice: () => void;
  turnRemainingSeconds: number | null;
  trickRemainingSeconds: number | null;
  roundSummaryRemainingSeconds: number | null;
  clockOffsetMs: number;
  turnTimer: TimerWindow | null;
  trickTimer: TimerWindow | null;
  roundSummaryTimer: TimerWindow | null;
  createRoom: (params: CreateRoomParams) => void;
  joinRoom: (roomCode: string, nickname: string, joinMode?: JoinMode) => void;
  updateSettings: (settings: Partial<LobbySettings>) => void;
  updateLobbyVisibility: (visibility: LobbyVisibility, listed?: boolean) => void;
  addBot: () => void;
  removeBot: (botId: string) => void;
  setBotDifficulty: (botId: string, difficulty: BotDifficulty) => void;
  removeDisconnected: (playerId: string) => void;
  kickPlayer: (targetPlayerId: string) => void;
  startGame: () => void;
  replaceDisconnectedWithBot: (playerId: string) => void;
  chatMessages: ChatMessage[];
  chatError: string | null;
  sendChatMessage: (text: string) => void;
  clearChatError: () => void;
}

function setUrlRoomParam(roomCode: string | null): void {
  try {
    const url = new URL(window.location.href);
    if (roomCode) {
      url.searchParams.set('room', roomCode);
    } else {
      url.searchParams.delete('room');
    }
    window.history.replaceState({}, '', url.toString());
  } catch {
    // Ignore history API errors
  }
}

const ACTION_LOCK_TIMEOUT_MS = 4500;
const IN_GAME_ERROR_DISMISS_MS = 4500;

function getActionStateKey(snapshot: RoomSnapshot | null): string {
  if (!snapshot) return 'none';
  const view = snapshot.gameView;
  const isReady = snapshot.yourPlayerId
    ? snapshot.readyHumanIds.includes(snapshot.yourPlayerId)
    : false;
  if (!view) {
    return `${snapshot.status}:nogame:${isReady ? '1' : '0'}`;
  }
  return [
    snapshot.status,
    view.cycleNumber,
    view.roundNumber,
    view.trickNumber,
    view.phase,
    view.turnPlayerId ?? '',
    view.blindAcePlayerId ?? '',
    view.trickWinnerId ?? '',
    view.currentTrick.length,
    isReady ? '1' : '0',
  ].join('|');
}

function computeRemainingSeconds(
  deadlineMs: number | null,
  clockOffsetMs: number,
): number | null {
  if (deadlineMs === null) return null;
  const serverNow = Date.now() + clockOffsetMs;
  return Math.max(0, Math.ceil((deadlineMs - serverNow) / 1000));
}

export function useOnlineGame(): UseOnlineGameResult {
  const [target, setTarget] = useState<ActiveConnectionTarget | null>(null);
  const [room, setRoom] = useState<RoomSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<RoomErrorCode | null>(null);
  const [notice, setNotice] = useState<RoomNotice | null>(null);
  const [skipToastMessage, setSkipToastMessage] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [chatError, setChatError] = useState<string | null>(null);
  const [isActionPending, setIsActionPending] = useState(false);

  const [turnRemainingSeconds, setTurnRemainingSeconds] = useState<number | null>(null);
  const [trickRemainingSeconds, setTrickRemainingSeconds] = useState<number | null>(null);
  const [roundSummaryRemainingSeconds, setRoundSummaryRemainingSeconds] = useState<number | null>(
    null,
  );
  const [clockOffsetMs, setClockOffsetMs] = useState(0);

  const socketRef = useRef<PartySocket | null>(null);
  const intentRef = useRef<'create' | 'join'>('join');
  const hasJoinedOnceRef = useRef(false);
  const clockOffsetRef = useRef(0);
  const noticeTimerRef = useRef<number | null>(null);
  const noticeIsErrorRef = useRef(false);
  const errorTimerRef = useRef<number | null>(null);
  const chatErrorTimerRef = useRef<number | null>(null);
  const skipToastRoundRef = useRef<number | null>(null);
  const actionPendingRef = useRef(false);
  const actionLockTimerRef = useRef<number | null>(null);
  const currentActionStateKeyRef = useRef<string>('none');
  const pendingActionStateKeyRef = useRef<string | null>(null);

  // Stats deduplication keyed by roomCode + match lifecycle
  const statsSessionIdRef = useRef<string>('');
  const recordedRoundsRef = useRef<Set<string>>(new Set());
  const recordedGameOverRef = useRef<boolean>(false);

  const releaseActionLock = useCallback(() => {
    if (actionLockTimerRef.current !== null) {
      window.clearTimeout(actionLockTimerRef.current);
      actionLockTimerRef.current = null;
    }
    actionPendingRef.current = false;
    pendingActionStateKeyRef.current = null;
    setIsActionPending(false);
  }, []);

  const send = useCallback((message: ClientMessage): boolean => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }, []);

  const sendGameplayAction = useCallback(
    (message: ClientMessage): boolean => {
      if (actionPendingRef.current) return false;
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) return false;

      actionPendingRef.current = true;
      pendingActionStateKeyRef.current = currentActionStateKeyRef.current;
      setIsActionPending(true);

      if (actionLockTimerRef.current !== null) {
        window.clearTimeout(actionLockTimerRef.current);
      }
      actionLockTimerRef.current = window.setTimeout(() => {
        actionLockTimerRef.current = null;
        actionPendingRef.current = false;
        pendingActionStateKeyRef.current = null;
        setIsActionPending(false);
      }, ACTION_LOCK_TIMEOUT_MS);

      socket.send(JSON.stringify(message));
      return true;
    },
    [],
  );

  const clearError = useCallback(() => {
    if (errorTimerRef.current !== null) {
      window.clearTimeout(errorTimerRef.current);
      errorTimerRef.current = null;
    }
    setErrorMessage(null);
    setErrorCode(null);
  }, []);

  const clearChatError = useCallback(() => {
    if (chatErrorTimerRef.current !== null) {
      window.clearTimeout(chatErrorTimerRef.current);
      chatErrorTimerRef.current = null;
    }
    setChatError(null);
  }, []);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
      if (errorTimerRef.current !== null) {
        window.clearTimeout(errorTimerRef.current);
      }
      if (chatErrorTimerRef.current !== null) {
        window.clearTimeout(chatErrorTimerRef.current);
      }
      if (actionLockTimerRef.current !== null) {
        window.clearTimeout(actionLockTimerRef.current);
      }
    };
  }, []);

  const dismissNotice = useCallback(() => {
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    const wasErrorNotice = noticeIsErrorRef.current;
    noticeIsErrorRef.current = false;
    setNotice(null);
    if (wasErrorNotice) {
      clearError();
    }
  }, [clearError]);

  const dismissSkipToast = useCallback(() => {
    setSkipToastMessage(null);
  }, []);

  const resetMatchStatsTracking = useCallback((roomCode: string) => {
    statsSessionIdRef.current = `${roomCode}_${Date.now()}`;
    recordedRoundsRef.current = new Set();
    recordedGameOverRef.current = false;
    skipToastRoundRef.current = null;
  }, []);

  const createRoom = useCallback(
    ({ nickname, lobbyName, visibility, listed }: CreateRoomParams) => {
      const code = generateRoomCode();
      const safeName = nickname.trim() || 'Ospite';
      releaseActionLock();
      currentActionStateKeyRef.current = 'none';
      clearError();
      setNotice(null);
      setRoom(null);
      setSkipToastMessage(null);
      setChatMessages([]);
      clearChatError();
      intentRef.current = 'create';
      hasJoinedOnceRef.current = false;
      resetMatchStatsTracking(code);
      setConnectionStatus('connecting');
      setTarget({
        roomCode: code,
        nickname: safeName,
        intent: 'create',
        lobbyName,
        visibility,
        listed,
      });
    },
    [resetMatchStatsTracking, clearChatError, clearError, releaseActionLock],
  );

  const joinRoom = useCallback(
    (rawCode: string, nickname: string, joinMode: JoinMode = 'code') => {
      const code = normalizeRoomCode(rawCode);
      if (!isValidRoomCode(code)) {
        clearError();
        setErrorCode('WRONG_ROOM_CODE');
        setErrorMessage('Codice stanza non valido (5 caratteri, senza O/0 o I/1).');
        return;
      }
      const safeName = nickname.trim() || 'Ospite';
      releaseActionLock();
      currentActionStateKeyRef.current = 'none';
      clearError();
      setNotice(null);
      setRoom(null);
      setSkipToastMessage(null);
      setChatMessages([]);
      clearChatError();
      intentRef.current = 'join';
      hasJoinedOnceRef.current = false;
      resetMatchStatsTracking(code);
      setConnectionStatus('connecting');
      setTarget({ roomCode: code, nickname: safeName, intent: 'join', joinMode });
    },
    [resetMatchStatsTracking, clearChatError, clearError, releaseActionLock],
  );

  const exitToMenu = useCallback(
    (nextHostId?: NextHostChoice) => {
      const safeNextHostId = typeof nextHostId === 'string' ? nextHostId : undefined;
      send({
        type: 'leave_room',
        ...(safeNextHostId ? { nextHostId: safeNextHostId } : {}),
      });
      releaseActionLock();
      currentActionStateKeyRef.current = 'none';
      clearActiveOnlineSession();
      setUrlRoomParam(null);
      hasJoinedOnceRef.current = false;
      setRoom(null);
      setTarget(null);
      setConnectionStatus('idle');
      setNotice(null);
      setSkipToastMessage(null);
      clearError();
      setChatMessages([]);
      clearChatError();
      setTurnRemainingSeconds(null);
      setTrickRemainingSeconds(null);
      setRoundSummaryRemainingSeconds(null);
    },
    [send, clearChatError, clearError, releaseActionLock],
  );

  // Connect & maintain PartySocket lifecycle (React 19 StrictMode safe: never sends leave_room on cleanup!)
  useEffect(() => {
    if (!target) return undefined;

    let cancelled = false;
    let socket: PartySocket | null = null;
    let tokenValue = '';
    const clientIdValue = getClientId();

    const handleOpen = () => {
      if (cancelled || !socket) return;
      setConnectionStatus('connected');
      const activeIntent = hasJoinedOnceRef.current ? 'join' : intentRef.current;
      const activeJoinMode: JoinMode = hasJoinedOnceRef.current
        ? 'code'
        : (target.joinMode ?? 'code');
      socket.send(
        JSON.stringify({
          type: 'join',
          sessionToken: tokenValue,
          nickname: target.nickname,
          clientId: clientIdValue,
          intent: activeIntent,
          ...(activeIntent === 'join' ? { joinMode: activeJoinMode } : {}),
          ...(activeIntent === 'create'
            ? {
                lobbyName: target.lobbyName,
                visibility: target.visibility,
                ...(target.listed !== undefined ? { listed: target.listed } : {}),
              }
            : {}),
        } satisfies ClientMessage),
      );
    };

    const handleMessage = (event: MessageEvent) => {
      if (cancelled || typeof event.data !== 'string') return;
      let data: ServerMessage;
      try {
        data = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }

      if (data.type === 'room_state') {
        const snapshot = data.snapshot;
        const nextActionStateKey = getActionStateKey(snapshot);
        currentActionStateKeyRef.current = nextActionStateKey;
        if (
          actionPendingRef.current &&
          (pendingActionStateKeyRef.current === null ||
            nextActionStateKey !== pendingActionStateKeyRef.current)
        ) {
          releaseActionLock();
        }
        const offset = snapshot.serverNowMs - Date.now();
        clockOffsetRef.current = offset;
        setClockOffsetMs(offset);
        hasJoinedOnceRef.current = true;
        intentRef.current = 'join';
        clearError();
        setRoom(snapshot);
        const incomingChat = snapshot.chatHistory ?? [];
        setChatMessages((prev) => {
          if (
            prev.length === incomingChat.length &&
            prev.every((msg, idx) => msg.id === incomingChat[idx]?.id)
          ) {
            return prev;
          }
          return incomingChat;
        });
        saveActiveOnlineSession({
          roomCode: snapshot.roomCode,
          nickname: target.nickname,
        });
        setUrlRoomParam(snapshot.roomCode);

        // Reset game-over stat guard when returning to lobby for a rematch
        if (snapshot.status === 'LOBBY') {
          recordedGameOverRef.current = false;
          recordedRoundsRef.current = new Set();
          skipToastRoundRef.current = null;
        }
        return;
      }

      if (data.type === 'chat_message') {
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === data.message.id)) return prev;
          const next = [...prev, data.message];
          return next.length > CHAT_HISTORY_LIMIT ? next.slice(-CHAT_HISTORY_LIMIT) : next;
        });
        return;
      }

      if (data.type === 'notice') {
        noticeIsErrorRef.current = false;
        setNotice(data.notice);
        if (noticeTimerRef.current !== null) {
          window.clearTimeout(noticeTimerRef.current);
        }
        noticeTimerRef.current = window.setTimeout(() => {
          noticeIsErrorRef.current = false;
          setNotice(null);
          noticeTimerRef.current = null;
        }, 4500);
        return;
      }

      if (data.type === 'kicked') {
        cancelled = true;
        releaseActionLock();
        currentActionStateKeyRef.current = 'none';
        clearActiveOnlineSession();
        setUrlRoomParam(null);
        hasJoinedOnceRef.current = false;
        if (socket) {
          socket.removeEventListener('open', handleOpen);
          socket.removeEventListener('message', handleMessage);
          socket.removeEventListener('close', handleClose);
          socket.removeEventListener('error', handleError);
          socket.close(1000, 'Kicked');
          if (socketRef.current === socket) {
            socketRef.current = null;
          }
        }
        setRoom(null);
        setTarget(null);
        setConnectionStatus('idle');
        setNotice(null);
        setSkipToastMessage(null);
        setChatMessages([]);
        clearChatError();
        setTurnRemainingSeconds(null);
        setTrickRemainingSeconds(null);
        setRoundSummaryRemainingSeconds(null);
        setErrorCode('PLAYER_KICKED');
        setErrorMessage(data.reason || "Sei stato rimosso dalla lobby dall'host.");
        return;
      }

      if (data.type === 'error') {
        if (data.code === 'CHAT_RATE_LIMITED') {
          setChatError(data.message);
          if (chatErrorTimerRef.current !== null) {
            window.clearTimeout(chatErrorTimerRef.current);
          }
          chatErrorTimerRef.current = window.setTimeout(() => {
            setChatError(null);
            chatErrorTimerRef.current = null;
          }, 3500);
          return;
        }

        releaseActionLock();

        const fatalBeforeJoin = !hasJoinedOnceRef.current;

        if (errorTimerRef.current !== null) {
          window.clearTimeout(errorTimerRef.current);
          errorTimerRef.current = null;
        }
        setErrorMessage(data.message);
        setErrorCode(data.code);
        if (fatalBeforeJoin) {
          clearActiveOnlineSession();
          setUrlRoomParam(null);
          setRoom(null);
          setConnectionStatus('idle');
          setTarget(null);
        } else {
          noticeIsErrorRef.current = true;
          setNotice({
            id: `err_${Date.now()}`,
            message: data.message,
            kind: 'warning',
            createdAt: Date.now(),
          });
          if (noticeTimerRef.current !== null) {
            window.clearTimeout(noticeTimerRef.current);
          }
          noticeTimerRef.current = window.setTimeout(() => {
            noticeIsErrorRef.current = false;
            setNotice(null);
            noticeTimerRef.current = null;
          }, IN_GAME_ERROR_DISMISS_MS);
          errorTimerRef.current = window.setTimeout(() => {
            setErrorMessage(null);
            setErrorCode(null);
            errorTimerRef.current = null;
          }, IN_GAME_ERROR_DISMISS_MS);
        }
      }
    };

    const handleClose = (event: CloseEvent) => {
      if (cancelled) return;
      releaseActionLock();
      // 4000 = Superseded by another connection for the same playerId
      // 4001 = Kicked by host (do not auto-reconnect)
      if (event.code === 4000 || event.code === 4001) {
        setConnectionStatus(event.code === 4001 ? 'idle' : 'disconnected');
        socket?.close();
        return;
      }
      setConnectionStatus(hasJoinedOnceRef.current ? 'reconnecting' : 'disconnected');
    };

    const handleError = () => {
      if (cancelled) return;
      if (!hasJoinedOnceRef.current) {
        setErrorMessage(
          `Impossibile connettersi al server (${getServerHost()}). Verifica che il server sia avviato.`,
        );
      }
    };

    resolveSessionToken()
      .then((token) => {
        if (cancelled) return;
        tokenValue = token;
        socket = new PartySocket({
          host: getServerHost(),
          party: 'scommessata-room',
          room: target.roomCode,
        });
        socketRef.current = socket;
        socket.addEventListener('open', handleOpen);
        socket.addEventListener('message', handleMessage);
        socket.addEventListener('close', handleClose);
        socket.addEventListener('error', handleError);
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMessage('Errore durante la creazione della sessione locale.');
          setConnectionStatus('idle');
          setTarget(null);
        }
      });

    return () => {
      cancelled = true;
      releaseActionLock();
      if (socket) {
        socket.removeEventListener('open', handleOpen);
        socket.removeEventListener('message', handleMessage);
        socket.removeEventListener('close', handleClose);
        socket.removeEventListener('error', handleError);
        socket.close();
      }
      if (socketRef.current === socket) {
        socketRef.current = null;
      }
    };
  }, [target]);

  // Countdown tick driven solely when at least one server deadline is active
  useEffect(() => {
    const turnDeadline = room?.turnDeadlineMs ?? null;
    const trickDeadline = room?.trickAdvanceDeadlineMs ?? null;
    const roundDeadline = room?.roundSummaryDeadlineMs ?? null;

    const update = () => {
      setTurnRemainingSeconds(computeRemainingSeconds(turnDeadline, clockOffsetRef.current));
      setTrickRemainingSeconds(computeRemainingSeconds(trickDeadline, clockOffsetRef.current));
      setRoundSummaryRemainingSeconds(
        computeRemainingSeconds(roundDeadline, clockOffsetRef.current),
      );
    };

    update();
    if (turnDeadline === null && trickDeadline === null && roundDeadline === null) {
      return undefined;
    }

    const timer = window.setInterval(update, 250);
    return () => window.clearInterval(timer);
  }, [
    room?.turnDeadlineMs,
    room?.trickAdvanceDeadlineMs,
    room?.roundSummaryDeadlineMs,
  ]);

  // Dealer 5-player skip toast
  useEffect(() => {
    const view = room?.gameView;
    if (!view) return undefined;
    if (
      view.dealerSkipTriggered &&
      view.dealerSkipMessage &&
      skipToastRoundRef.current !== view.roundNumber
    ) {
      skipToastRoundRef.current = view.roundNumber;
      setSkipToastMessage(view.dealerSkipMessage);
      const timer = window.setTimeout(() => {
        setSkipToastMessage(null);
      }, 5500);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [room?.gameView]);

  // Persist local multiplayer stats separately under 'friends' with deduplication
  useEffect(() => {
    const view = room?.gameView;
    const myId = room?.yourPlayerId;
    if (!view || !myId || view.isExternalSpectator) return;

    if (
      (view.phase === 'ROUND_SUMMARY' || view.phase === 'GAME_OVER') &&
      view.lastRoundSummary
    ) {
      const key = `${statsSessionIdRef.current}_r${view.lastRoundSummary.roundNumber}`;
      if (!recordedRoundsRef.current.has(key)) {
        recordedRoundsRef.current.add(key);
        const me = view.lastRoundSummary.players.find((p) => p.playerId === myId);
        if (me) {
          recordRoundStat('friends', {
            livesLost: me.livesLost,
            isBlindRound: view.lastRoundSummary.isBlindRound,
          });
        }
      }
    }

    if (view.phase === 'GAME_OVER' && !recordedGameOverRef.current) {
      recordedGameOverRef.current = true;
      const didWin = view.winnerIds.includes(myId);
      if (didWin) {
        recordGameResult('friends', view.winnerIds.length > 1 ? 'tie_win' : 'solo_win');
      } else {
        recordGameResult('friends', 'loss');
      }
    }
  }, [room?.gameView, room?.yourPlayerId]);

  // Gameplay actions (protected by synchronous in-flight lock to prevent duplicate WebSocket sends)
  const submitBid = useCallback(
    (bid: number) => {
      sendGameplayAction({ type: 'submit_bid', bid });
    },
    [sendGameplayAction],
  );
  const playCard = useCallback(
    (cardId: CardId, aceChoice?: AceChoice) => {
      sendGameplayAction({
        type: 'play_card',
        cardId,
        ...(aceChoice ? { aceChoice } : {}),
      });
    },
    [sendGameplayAction],
  );
  const chooseBlindAce = useCallback(
    (aceChoice: AceChoice) => {
      sendGameplayAction({ type: 'choose_blind_ace', aceChoice });
    },
    [sendGameplayAction],
  );
  const advanceAfterTrick = useCallback(() => {
    sendGameplayAction({ type: 'advance_after_trick' });
  }, [sendGameplayAction]);
  const advanceAfterRound = useCallback(() => {
    sendGameplayAction({ type: 'ready_next_round' });
  }, [sendGameplayAction]);
  const rematch = useCallback(() => send({ type: 'return_to_lobby' }), [send]);

  // Lobby & host actions
  const updateSettings = useCallback(
    (settings: Partial<LobbySettings>) => send({ type: 'update_settings', settings }),
    [send],
  );
  const updateLobbyVisibility = useCallback(
    (visibility: LobbyVisibility, listed?: boolean) =>
      send({
        type: 'update_lobby_visibility',
        visibility,
        ...(listed !== undefined ? { listed } : {}),
      }),
    [send],
  );
  const addBot = useCallback(() => send({ type: 'add_bot' }), [send]);
  const removeBot = useCallback((botId: string) => send({ type: 'remove_bot', botId }), [send]);
  const setBotDifficulty = useCallback(
    (botId: string, difficulty: BotDifficulty) =>
      send({ type: 'set_bot_difficulty', botId, difficulty }),
    [send],
  );
  const removeDisconnected = useCallback(
    (playerId: string) => send({ type: 'remove_disconnected', playerId }),
    [send],
  );
  const kickPlayer = useCallback(
    (targetPlayerId: string) => send({ type: 'kick_player', targetPlayerId }),
    [send],
  );
  const startGame = useCallback(() => send({ type: 'start_game' }), [send]);
  const replaceDisconnectedWithBot = useCallback(
    (playerId: string) => send({ type: 'replace_disconnected_with_bot', playerId }),
    [send],
  );
  const sendChatMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      clearChatError();
      send({ type: 'chat_send', text: trimmed });
    },
    [send, clearChatError],
  );

  const playerId = room?.yourPlayerId ?? null;
  const isHost = Boolean(room && playerId && room.hostId === playerId);

  const turnTimer: TimerWindow | null =
    room && room.turnDeadlineMs !== null
      ? {
          deadlineMs: room.turnDeadlineMs,
          totalMs: room.turnTotalMs ?? (room.settings.turnTimerSeconds ?? 5) * 1000,
        }
      : null;

  const trickTimer: TimerWindow | null =
    room && room.trickAdvanceDeadlineMs !== null
      ? {
          deadlineMs: room.trickAdvanceDeadlineMs,
          totalMs:
            room.trickAdvanceTotalMs ?? (room.settings.trickPauseMode === '5s' ? 5000 : 3000),
        }
      : null;

  const roundSummaryTimer: TimerWindow | null =
    room && room.roundSummaryDeadlineMs !== null
      ? {
          deadlineMs: room.roundSummaryDeadlineMs,
          totalMs: room.roundSummaryTotalMs ?? 15000,
        }
      : null;

  return {
    view: room?.status === 'PLAYING' ? room.gameView : null,
    skipToastMessage,
    dismissSkipToast,
    submitBid,
    playCard,
    chooseBlindAce,
    advanceAfterTrick,
    advanceAfterRound,
    rematch,
    exitToMenu,

    room,
    playerId,
    isHost,
    isActionPending,
    connectionStatus,
    errorMessage,
    errorCode,
    clearError,
    notice,
    dismissNotice,
    turnRemainingSeconds,
    trickRemainingSeconds,
    roundSummaryRemainingSeconds,
    clockOffsetMs,
    turnTimer,
    trickTimer,
    roundSummaryTimer,
    createRoom,
    joinRoom,
    updateSettings,
    updateLobbyVisibility,
    addBot,
    removeBot,
    setBotDifficulty,
    removeDisconnected,
    kickPlayer,
    startGame,
    replaceDisconnectedWithBot,
    chatMessages,
    chatError,
    sendChatMessage,
    clearChatError,
  };
}
