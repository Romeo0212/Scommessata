import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Bot,
  Download,
  Eye,
  Globe,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  Play,
  PlusCircle,
  RefreshCw,
  Search,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import {
  buildDefaultLobbyName,
  isValidRoomCode,
  LOBBY_NAME_MAX_LENGTH,
  normalizeLobbyName,
  normalizeLobbyNameKey,
  normalizeRoomCode,
  ROOM_CODE_LENGTH,
  validateLobbyName,
  type BotDifficulty,
  type EndConditionMode,
  type JoinMode,
  type LobbyVisibility,
  type PublicLobbyEntry,
  type RoomErrorCode,
} from '@scommessata/engine';
import { useLobbyBrowser } from '../hooks/useLobbyBrowser';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import { usePwaInstall } from '../hooks/usePwaInstall';
import { verifyPrivateLobbyCode } from '../online/lobbyApi';
import { IosInstallModal } from './IosInstallModal';
import { SuitIcon } from './SuitIcon';
import {
  buildBotDifficulties,
  type BotDifficultyPreset,
  type StoredMatchPreferences,
} from '../storage/statsStorage';

export type SetupTab = 'offline' | 'create' | 'join';

export interface CreateLobbySubmitPayload {
  nickname: string;
  lobbyName: string;
  visibility: LobbyVisibility;
  listed: boolean;
}

interface SetupScreenProps {
  initialPreferences: StoredMatchPreferences;
  initialTab?: SetupTab;
  initialRoomCode?: string;
  inviteBanner?: boolean;
  onlineLoading?: boolean;
  onlineError?: string | null;
  onlineErrorCode?: RoomErrorCode | null;
  onClearOnlineError?: () => void;
  onStart: (prefs: StoredMatchPreferences) => void;
  onCreateLobby: (payload: CreateLobbySubmitPayload) => void;
  onJoinLobby: (roomCode: string, nickname: string, joinMode: JoinMode) => void;
  onOpenStats: () => void;
  onOpenRules: () => void;
}

const SETUP_TABS: readonly SetupTab[] = ['offline', 'create', 'join'];

const PRESET_OPTIONS: Array<{ value: BotDifficultyPreset; label: string }> = [
  { value: 'easy', label: 'Facile' },
  { value: 'medium', label: 'Medio' },
  { value: 'hard', label: 'Difficile' },
  { value: 'mixed', label: 'Mista' },
];

const DIFFICULTY_CYCLE: readonly BotDifficulty[] = ['easy', 'medium', 'hard'];

const DIFFICULTY_CHIP: Record<
  BotDifficulty,
  { short: string; label: string; className: string }
> = {
  easy: {
    short: 'Fac',
    label: 'Facile',
    className:
      'bg-emerald-500/18 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/28',
  },
  medium: {
    short: 'Med',
    label: 'Medio',
    className: 'bg-amber-400/18 border-amber-300/45 text-amber-200 hover:bg-amber-400/28',
  },
  hard: {
    short: 'Dif',
    label: 'Difficile',
    className: 'bg-rose-500/18 border-rose-400/45 text-rose-200 hover:bg-rose-500/28',
  },
};

const END_MODE_OPTIONS: Array<{
  value: EndConditionMode;
  label: string;
  shortLabel?: string;
  desc: string;
}> = [
  {
    value: 'first_out',
    label: 'Primo eliminato',
    shortLabel: '1° eliminato',
    desc: 'La partita finisce appena un giocatore scende a ≤ 0 vite.',
  },
  {
    value: 'fixed_cycles',
    label: 'Giri fissi',
    desc: 'Si giocano un numero prefissato di giri completi (5→4→3→2→1).',
  },
  {
    value: 'last_standing',
    label: 'Ultimo in piedi',
    desc: 'Chi arriva a ≤ 0 vite diventa spettatore; vince l’ultimo rimasto.',
  },
];

function inferPresetFromList(list: readonly BotDifficulty[]): BotDifficultyPreset {
  if (list.length === 0) return 'medium';
  const first = list[0];
  return list.every((d) => d === first) ? first : 'mixed';
}

function resizeBotDifficulties(
  current: readonly BotDifficulty[],
  nextCount: number,
  preset: BotDifficultyPreset,
): BotDifficulty[] {
  const defaults = buildBotDifficulties(nextCount, preset);
  return Array.from({ length: nextCount }, (_, i) => current[i] ?? defaults[i]);
}

function nextDifficulty(current: BotDifficulty): BotDifficulty {
  const idx = DIFFICULTY_CYCLE.indexOf(current);
  return DIFFICULTY_CYCLE[(idx + 1) % DIFFICULTY_CYCLE.length];
}

export function SetupScreen({
  initialPreferences,
  initialTab = 'offline',
  initialRoomCode = '',
  inviteBanner = false,
  onlineLoading = false,
  onlineError = null,
  onlineErrorCode = null,
  onClearOnlineError,
  onStart,
  onCreateLobby,
  onJoinLobby,
  onOpenStats,
  onOpenRules,
}: SetupScreenProps) {
  const [tab, setTab] = useState<SetupTab>(initialTab);
  const [prefs, setPrefs] = useState<StoredMatchPreferences>(() => {
    const botCount = Math.max(1, initialPreferences.playerCount - 1);
    const preset: BotDifficultyPreset =
      initialPreferences.botPreset ?? initialPreferences.botDifficulty;
    const list =
      initialPreferences.botDifficulties && initialPreferences.botDifficulties.length === botCount
        ? [...initialPreferences.botDifficulties]
        : buildBotDifficulties(botCount, preset);
    return {
      ...initialPreferences,
      botPreset: preset,
      botDifficulties: list,
    };
  });

  // Create Lobby form state
  const [lobbyNameInput, setLobbyNameInput] = useState(() =>
    buildDefaultLobbyName(initialPreferences.nickname || 'Ospite'),
  );
  const [hasCustomLobbyName, setHasCustomLobbyName] = useState(false);
  const [lobbyVisibility, setLobbyVisibility] = useState<LobbyVisibility>('public');
  const [lobbyListed, setLobbyListed] = useState(true);
  const [lobbyNameError, setLobbyNameError] = useState<string | null>(null);

  // Join / Lobby Browser state
  const [roomCodeInput, setRoomCodeInput] = useState(() => normalizeRoomCode(initialRoomCode));
  const [localError, setLocalError] = useState<string | null>(null);
  const [lobbySearchQuery, setLobbySearchQuery] = useState('');
  const [selectedPrivateLobbyId, setSelectedPrivateLobbyId] = useState<string | null>(null);
  const [privateCodeInput, setPrivateCodeInput] = useState('');
  const [privateCodeError, setPrivateCodeError] = useState<string | null>(null);
  const [verifyingPrivateCode, setVerifyingPrivateCode] = useState(false);
  const [browserStatusAnnouncement, setBrowserStatusAnnouncement] = useState('');
  const [showIosInstallModal, setShowIosInstallModal] = useState(false);

  const isOnline = useOnlineStatus();
  const { canInstall, installMethod, promptInstall } = usePwaInstall();

  const tabRefs = useRef<Partial<Record<SetupTab, HTMLButtonElement | null>>>({});
  const joinNicknameInputRef = useRef<HTMLInputElement | null>(null);
  const privateCodeInputRef = useRef<HTMLInputElement | null>(null);
  const manualRefreshPendingRef = useRef(false);
  const lastPublicJoinLobbyIdRef = useRef<string | null>(null);
  const pendingAutoExpandPrivateLobbyIdRef = useRef<string | null>(null);

  const lobbyBrowser = useLobbyBrowser({ enabled: tab === 'join' && isOnline });
  const { refresh: refreshLobbies } = lobbyBrowser;

  useEffect(() => {
    if (!manualRefreshPendingRef.current || lobbyBrowser.isRefreshing) return;
    manualRefreshPendingRef.current = false;
    if (lobbyBrowser.error) {
      setBrowserStatusAnnouncement(lobbyBrowser.error);
    } else {
      const count = lobbyBrowser.lobbies.length;
      setBrowserStatusAnnouncement(
        count === 1
          ? 'Elenco aggiornato: 1 lobby attiva.'
          : `Elenco aggiornato: ${count} lobby attive.`,
      );
    }
  }, [lobbyBrowser.isRefreshing, lobbyBrowser.error, lobbyBrowser.lobbies.length]);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCodeInput(normalizeRoomCode(initialRoomCode));
    }
  }, [initialRoomCode]);

  // Focus inline private code input when expanding a private lobby row
  useEffect(() => {
    if (selectedPrivateLobbyId) {
      privateCodeInputRef.current?.focus();
    }
  }, [selectedPrivateLobbyId]);

  // Auto-heal lobby list immediately when a join attempt discovers a stale/missing/started/now-private room
  useEffect(() => {
    if (
      tab === 'join' &&
      (onlineErrorCode === 'ROOM_NOT_FOUND' ||
        onlineErrorCode === 'GAME_ALREADY_STARTED' ||
        onlineErrorCode === 'ROOM_FULL' ||
        onlineErrorCode === 'LOBBY_NOW_PRIVATE')
    ) {
      if (onlineErrorCode === 'LOBBY_NOW_PRIVATE' && lastPublicJoinLobbyIdRef.current) {
        pendingAutoExpandPrivateLobbyIdRef.current = lastPublicJoinLobbyIdRef.current;
        lastPublicJoinLobbyIdRef.current = null;
      }
      refreshLobbies();
    }
  }, [tab, onlineErrorCode, refreshLobbies]);

  // After refreshing due to LOBBY_NOW_PRIVATE, auto-expand the inline code form if still listed as private
  useEffect(() => {
    if (tab !== 'join' || lobbyBrowser.isRefreshing) return;
    const targetId = pendingAutoExpandPrivateLobbyIdRef.current;
    if (!targetId) return;
    pendingAutoExpandPrivateLobbyIdRef.current = null;

    const target = lobbyBrowser.lobbies.find((l) => l.id === targetId);
    if (
      target &&
      target.visibility === 'private' &&
      target.humanCount < target.maxPlayers
    ) {
      setSelectedPrivateLobbyId(target.id);
      setPrivateCodeInput('');
      setPrivateCodeError(null);
    }
  }, [tab, lobbyBrowser.isRefreshing, lobbyBrowser.lobbies]);

  // Focus join nickname input when server reports duplicate nickname
  useEffect(() => {
    if (tab === 'join' && onlineErrorCode === 'NICKNAME_TAKEN') {
      joinNicknameInputRef.current?.focus();
    }
  }, [tab, onlineErrorCode]);

  // Collapse private code panel if that lobby disappeared or became full of real humans
  useEffect(() => {
    if (!selectedPrivateLobbyId) return;
    const current = lobbyBrowser.lobbies.find((l) => l.id === selectedPrivateLobbyId);
    if (!current || current.humanCount >= current.maxPlayers) {
      setSelectedPrivateLobbyId(null);
      setPrivateCodeInput('');
      setPrivateCodeError(null);
    }
  }, [lobbyBrowser.lobbies, selectedPrivateLobbyId]);

  const botCount = Math.max(1, prefs.playerCount - 1);
  const botPreset: BotDifficultyPreset = prefs.botPreset ?? prefs.botDifficulty;
  const botDifficulties: BotDifficulty[] =
    prefs.botDifficulties && prefs.botDifficulties.length === botCount
      ? prefs.botDifficulties
      : buildBotDifficulties(botCount, botPreset);

  const activeEndMode =
    END_MODE_OPTIONS.find((m) => m.value === prefs.endMode) ?? END_MODE_OPTIONS[0];

  const isServerLobbyNameError =
    onlineErrorCode === 'LOBBY_NAME_TAKEN' || onlineErrorCode === 'INVALID_LOBBY_NAME';
  const isNicknameTakenError = onlineErrorCode === 'NICKNAME_TAKEN';
  const activeLobbyNameError =
    lobbyNameError ?? (isServerLobbyNameError ? onlineError : null);
  const otherCreateError = isServerLobbyNameError ? localError : (localError ?? onlineError);
  const displayJoinNicknameError = isNicknameTakenError ? onlineError : null;
  const displayJoinError = isNicknameTakenError ? localError : (localError ?? onlineError);

  const filteredLobbies = useMemo(() => {
    const queryKey = normalizeLobbyNameKey(lobbySearchQuery);
    if (!queryKey) return lobbyBrowser.lobbies;
    return lobbyBrowser.lobbies.filter((entry) =>
      normalizeLobbyNameKey(entry.name).includes(queryKey),
    );
  }, [lobbyBrowser.lobbies, lobbySearchQuery]);

  const handleNicknameChange = (nextNickname: string) => {
    setPrefs((p) => ({ ...p, nickname: nextNickname }));
    if (isNicknameTakenError) {
      onClearOnlineError?.();
    }
    if (!hasCustomLobbyName) {
      setLobbyNameInput(buildDefaultLobbyName(nextNickname || 'Ospite'));
      setLobbyNameError(null);
      if (isServerLobbyNameError) {
        onClearOnlineError?.();
      }
    }
  };

  const switchTab = (next: SetupTab) => {
    setTab(next);
    setLocalError(null);
    setLobbyNameError(null);
    setSelectedPrivateLobbyId(null);
    setPrivateCodeInput('');
    setPrivateCodeError(null);
    lastPublicJoinLobbyIdRef.current = null;
    pendingAutoExpandPrivateLobbyIdRef.current = null;
    onClearOnlineError?.();
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const currentIdx = SETUP_TABS.indexOf(tab);
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % SETUP_TABS.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + SETUP_TABS.length) % SETUP_TABS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = SETUP_TABS.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const nextTab = SETUP_TABS[nextIdx];
      switchTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  const handlePlayerCountChange = (nextCount: number) => {
    setPrefs((p) => {
      const nextBotCount = Math.max(1, nextCount - 1);
      const currentPreset: BotDifficultyPreset = p.botPreset ?? p.botDifficulty;
      const currentList = p.botDifficulties ?? buildBotDifficulties(p.playerCount - 1, currentPreset);
      const resized = resizeBotDifficulties(currentList, nextBotCount, currentPreset);
      return {
        ...p,
        playerCount: nextCount,
        botDifficulties: resized,
        botPreset: currentPreset === 'mixed' ? 'mixed' : inferPresetFromList(resized),
      };
    });
  };

  const handlePresetChange = (preset: BotDifficultyPreset) => {
    setPrefs((p) => {
      const count = Math.max(1, p.playerCount - 1);
      return {
        ...p,
        botPreset: preset,
        botDifficulty: preset === 'mixed' ? p.botDifficulty : preset,
        botDifficulties: buildBotDifficulties(count, preset),
      };
    });
  };

  const handleCycleBotDifficulty = (botIndex: number) => {
    setPrefs((p) => {
      const count = Math.max(1, p.playerCount - 1);
      const currentPreset: BotDifficultyPreset = p.botPreset ?? p.botDifficulty;
      const base =
        p.botDifficulties && p.botDifficulties.length === count
          ? [...p.botDifficulties]
          : buildBotDifficulties(count, currentPreset);
      base[botIndex] = nextDifficulty(base[botIndex]);
      const inferred = inferPresetFromList(base);
      return {
        ...p,
        botDifficulties: base,
        botPreset: inferred,
        botDifficulty: inferred === 'mixed' ? p.botDifficulty : inferred,
      };
    });
  };

  const handleOfflineSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart({
      ...prefs,
      nickname: prefs.nickname.trim() || 'Ospite',
      botPreset,
      botDifficulties,
    });
  };

  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) return;
    setLocalError(null);
    setLobbyNameError(null);

    const check = validateLobbyName(lobbyNameInput);
    if (!check.ok) {
      setLobbyNameError(check.message);
      return;
    }

    onClearOnlineError?.();
    onCreateLobby({
      nickname: prefs.nickname.trim() || 'Ospite',
      lobbyName: check.name,
      visibility: lobbyVisibility,
      listed: lobbyVisibility === 'public' ? true : lobbyListed,
    });
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOnline) return;
    const normalized = normalizeRoomCode(roomCodeInput);
    if (!isValidRoomCode(normalized)) {
      setLocalError(
        `Inserisci un codice stanza valido di ${ROOM_CODE_LENGTH} caratteri (es. K7M9P).`,
      );
      return;
    }
    setLocalError(null);
    lastPublicJoinLobbyIdRef.current = null;
    pendingAutoExpandPrivateLobbyIdRef.current = null;
    onJoinLobby(normalized, prefs.nickname.trim() || 'Ospite', 'code');
  };

  const handleJoinPublicLobby = (entry: PublicLobbyEntry) => {
    if (!isOnline || !entry.roomCode || entry.humanCount >= entry.maxPlayers) {
      return;
    }
    setLocalError(null);
    lastPublicJoinLobbyIdRef.current = entry.id;
    pendingAutoExpandPrivateLobbyIdRef.current = null;
    onClearOnlineError?.();
    onJoinLobby(entry.roomCode, prefs.nickname.trim() || 'Ospite', 'public_list');
  };

  const handleTogglePrivateLobby = (lobbyId: string) => {
    if (selectedPrivateLobbyId === lobbyId) {
      setSelectedPrivateLobbyId(null);
      setPrivateCodeInput('');
      setPrivateCodeError(null);
      return;
    }
    setSelectedPrivateLobbyId(lobbyId);
    setPrivateCodeInput('');
    setPrivateCodeError(null);
    setLocalError(null);
    lastPublicJoinLobbyIdRef.current = null;
    pendingAutoExpandPrivateLobbyIdRef.current = null;
    onClearOnlineError?.();
  };

  const handlePrivateCodeSubmit = async (e: React.FormEvent, entry: PublicLobbyEntry) => {
    e.preventDefault();
    if (!isOnline) return;
    const normalized = normalizeRoomCode(privateCodeInput);
    if (!isValidRoomCode(normalized)) {
      setPrivateCodeError(
        `Inserisci un codice stanza valido di ${ROOM_CODE_LENGTH} caratteri.`,
      );
      return;
    }

    setVerifyingPrivateCode(true);
    setPrivateCodeError(null);
    try {
      const res = await verifyPrivateLobbyCode(entry.id, normalized);
      if (res.ok) {
        setSelectedPrivateLobbyId(null);
        setPrivateCodeInput('');
        onJoinLobby(res.roomCode, prefs.nickname.trim() || 'Ospite', 'code');
      } else {
        setPrivateCodeError(res.message);
        if (res.code === 'ROOM_NOT_FOUND' || res.code === 'GAME_ALREADY_STARTED') {
          lobbyBrowser.refresh();
        }
      }
    } finally {
      setVerifyingPrivateCode(false);
    }
  };

  const handleManualRefresh = () => {
    if (!isOnline) return;
    manualRefreshPendingRef.current = true;
    setBrowserStatusAnnouncement('Aggiornamento elenco lobby in corso.');
    lobbyBrowser.refresh();
  };

  const handleInstallClick = () => {
    if (installMethod === 'native') {
      void promptInstall();
    } else if (installMethod === 'ios') {
      setShowIosInstallModal(true);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full overflow-y-auto overflow-x-hidden flex flex-col items-center justify-start pt-2 sm:pt-7 md:pt-9 pb-2 sm:pb-4 px-2.5 sm:px-6 relative">
      {/* Warm lamp ambient halo */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[540px] h-[300px] rounded-full bg-amber-300/10 blur-3xl"
      />

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.3 }}
        className="relative w-full max-w-2xl flex flex-col items-center gap-1.5 sm:gap-3"
      >
        {/* Fixed-Position Parlor Title Header */}
        <header className="text-center flex flex-col items-center gap-0.5 sm:gap-1.5 shrink-0">
          <h1 className="font-display text-[26px] sm:text-5xl font-bold tracking-tight text-amber-50 drop-shadow-[0_2px_12px_rgba(0,0,0,0.55)] leading-none">
            Scommessata
          </h1>
          <div aria-hidden="true" className="flex items-center gap-2.5 sm:gap-3 w-40 sm:w-56">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-300/50" />
            <div className="flex items-center gap-2">
              <SuitIcon suit="DENARI" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <SuitIcon suit="COPPE" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <SuitIcon suit="SPADE" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <SuitIcon suit="BASTONI" className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
            </div>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent to-amber-300/50" />
          </div>
          <p className="text-[10px] sm:text-xs font-medium text-amber-100/80 tracking-normal sm:tracking-wide leading-tight">
            Mazzo italiano da 40 carte · Offline vs Bot o Lobby Pubbliche e Private
          </p>
        </header>

        {/* Compact Parlor Card with Stationary Top Tabs & Consistent Body Height */}
        <main className="parlor-panel w-full rounded-2xl sm:rounded-3xl p-2.5 sm:p-5 flex flex-col gap-2 sm:gap-3">
          {/* 3-Tab Mode Selector */}
          <div
            role="tablist"
            aria-label="Modalità di gioco"
            className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/35 border border-amber-200/15 shrink-0"
          >
            <button
              ref={(el) => {
                tabRefs.current.offline = el;
              }}
              id="setup-tab-offline"
              type="button"
              role="tab"
              aria-selected={tab === 'offline'}
              aria-controls="setup-tabpanel-offline"
              tabIndex={tab === 'offline' ? 0 : -1}
              onClick={() => switchTab('offline')}
              onKeyDown={handleTabKeyDown}
              className={`flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                tab === 'offline'
                  ? 'bg-gradient-to-b from-amber-300/95 to-amber-500/90 text-amber-950 shadow'
                  : 'text-amber-100/80 hover:text-amber-50 hover:bg-white/5'
              }`}
            >
              <Bot aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              <span>Vs Bot</span>
            </button>
            <button
              ref={(el) => {
                tabRefs.current.create = el;
              }}
              id="setup-tab-create"
              type="button"
              role="tab"
              aria-selected={tab === 'create'}
              aria-controls="setup-tabpanel-create"
              tabIndex={tab === 'create' ? 0 : -1}
              onClick={() => switchTab('create')}
              onKeyDown={handleTabKeyDown}
              className={`flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                tab === 'create'
                  ? 'bg-gradient-to-b from-amber-300/95 to-amber-500/90 text-amber-950 shadow'
                  : 'text-amber-100/80 hover:text-amber-50 hover:bg-white/5'
              }`}
            >
              <PlusCircle aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              <span>Crea Lobby</span>
            </button>
            <button
              ref={(el) => {
                tabRefs.current.join = el;
              }}
              id="setup-tab-join"
              type="button"
              role="tab"
              aria-selected={tab === 'join'}
              aria-controls="setup-tabpanel-join"
              tabIndex={tab === 'join' ? 0 : -1}
              onClick={() => switchTab('join')}
              onKeyDown={handleTabKeyDown}
              className={`flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                tab === 'join'
                  ? 'bg-gradient-to-b from-amber-300/95 to-amber-500/90 text-amber-950 shadow'
                  : 'text-amber-100/80 hover:text-amber-50 hover:bg-white/5'
              }`}
            >
              <Users aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
              <span>Unisciti</span>
            </button>
          </div>

          {/* Tab Content Area — Consistent Height Across All 3 Tabs on Desktop */}
          <div
            role="tabpanel"
            id={`setup-tabpanel-${tab}`}
            aria-labelledby={`setup-tab-${tab}`}
            className="min-h-0 sm:min-h-[366px] flex flex-col"
          >
            {/* Tab 1: Offline vs Bot */}
            {tab === 'offline' && (
              <form
                onSubmit={handleOfflineSubmit}
                className="flex-1 flex flex-col justify-between gap-2 sm:gap-3"
              >
                <div className="space-y-1.5 sm:space-y-3">
                  {/* Row 1: Nickname + Players Count */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-x-5">
                    <div className="space-y-0.5 sm:space-y-1">
                      <label
                        htmlFor="nickname"
                        className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                      >
                        Nickname
                      </label>
                      <input
                        id="nickname"
                        type="text"
                        autoComplete="nickname"
                        maxLength={20}
                        value={prefs.nickname}
                        onChange={(e) => handleNicknameChange(e.target.value)}
                        placeholder="Il tuo nome al tavolo"
                        className="w-full rounded-xl bg-black/30 border border-amber-200/20 px-3 py-1 sm:py-2 text-xs sm:text-sm font-semibold text-amber-50 placeholder:text-amber-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus:border-amber-300/70 transition shadow-inner"
                      />
                    </div>

                    <div className="space-y-0.5 sm:space-y-1">
                      <div className="flex items-center justify-between">
                        <span
                          id="setup-players-label"
                          className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                        >
                          Giocatori
                        </span>
                        <span
                          aria-hidden="true"
                          className="text-[11px] sm:text-xs font-extrabold text-amber-300 tabular-nums"
                        >
                          {prefs.playerCount} al tavolo
                        </span>
                      </div>
                      <div
                        role="group"
                        aria-labelledby="setup-players-label"
                        className="grid grid-cols-7 gap-1"
                      >
                        {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                          <button
                            key={n}
                            type="button"
                            aria-pressed={prefs.playerCount === n}
                            aria-label={`${n} giocatori`}
                            onClick={() => handlePlayerCountChange(n)}
                            className={`h-7 sm:h-9 rounded-lg text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                              prefs.playerCount === n
                                ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-md'
                                : 'bg-black/25 text-amber-100/80 border border-amber-100/12 hover:bg-white/10'
                            }`}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Row 2: Initial Lives + Bot Difficulty Preset (Facile / Medio / Difficile / Mista) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 sm:gap-x-5">
                    <div className="space-y-0.5 sm:space-y-1">
                      <div className="flex items-center justify-between">
                        <label
                          htmlFor="setup-initial-lives"
                          className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                        >
                          Vite iniziali
                        </label>
                        <span
                          aria-hidden="true"
                          className="text-[11px] sm:text-xs font-extrabold text-amber-300 tabular-nums"
                        >
                          {prefs.initialLives} {prefs.initialLives === 1 ? 'vita' : 'vite'}
                        </span>
                      </div>
                      <div>
                        <input
                          id="setup-initial-lives"
                          type="range"
                          min={1}
                          max={15}
                          value={prefs.initialLives}
                          aria-valuetext={`${prefs.initialLives} ${prefs.initialLives === 1 ? 'vita' : 'vite'}`}
                          onChange={(e) =>
                            setPrefs((p) => ({ ...p, initialLives: Number(e.target.value) }))
                          }
                          className="w-full h-4 sm:h-auto rounded accent-amber-400 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        />
                        <div
                          aria-hidden="true"
                          className="flex justify-between text-[9px] sm:text-[10px] text-amber-100/70 font-medium -mt-0.5 sm:-mt-1 leading-none"
                        >
                          <span>1</span>
                          <span>5</span>
                          <span>10</span>
                          <span>15</span>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-0.5 sm:space-y-1">
                      <span
                        id="setup-bot-preset-label"
                        className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                      >
                        Difficoltà Bot
                      </span>
                      <div
                        role="group"
                        aria-labelledby="setup-bot-preset-label"
                        className="grid grid-cols-4 gap-0.5 p-0.5 rounded-xl bg-black/30 border border-amber-100/12"
                      >
                        {PRESET_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            aria-pressed={botPreset === opt.value}
                            onClick={() => handlePresetChange(opt.value)}
                            className={`py-1 sm:py-1.5 px-1 rounded-lg text-[10px] sm:text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                              botPreset === opt.value
                                ? 'bg-emerald-700/90 text-amber-50 border border-amber-300/35 shadow'
                                : 'text-amber-100/80 hover:text-amber-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Row 3: Individual Clickable Bot Chips */}
                  <div
                    role="group"
                    aria-label="Difficoltà individuale dei bot"
                    className="flex flex-nowrap items-center justify-center gap-1 sm:gap-1.5 w-full"
                  >
                    {botDifficulties.map((diff, idx) => {
                      const chip = DIFFICULTY_CHIP[diff];
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleCycleBotDifficulty(idx)}
                          aria-label={`Bot ${idx + 1}: ${chip.label}. Premi per cambiare difficoltà`}
                          title={`Bot ${idx + 1}: ${chip.label} (clicca per cambiare)`}
                          className={`flex-1 max-w-[82px] min-w-0 flex flex-col items-center justify-center px-1 py-0.5 sm:py-1 rounded-lg border transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${chip.className}`}
                        >
                          <span className="text-[9px] sm:text-[10px] leading-tight opacity-85 font-bold">
                            <span className="sm:hidden">B{idx + 1}</span>
                            <span className="hidden sm:inline">Bot {idx + 1}</span>
                          </span>
                          <span className="w-full text-center text-[10px] sm:text-[11px] font-semibold leading-tight truncate">
                            <span className="sm:hidden">{chip.short}</span>
                            <span className="hidden sm:inline">{chip.label}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Row 4: End Mode */}
                  <div className="space-y-1 sm:space-y-1.5 pt-1.5 sm:pt-2 border-t border-amber-200/12">
                    <span
                      id="setup-end-mode-label"
                      className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                    >
                      Modalità di fine partita
                    </span>
                    <div
                      role="group"
                      aria-labelledby="setup-end-mode-label"
                      aria-describedby="setup-end-mode-desc"
                      className="flex items-center gap-1 p-0.5 sm:p-1 rounded-xl bg-black/30 border border-amber-100/12"
                    >
                      {END_MODE_OPTIONS.map((mode) => (
                        <button
                          key={mode.value}
                          type="button"
                          aria-pressed={prefs.endMode === mode.value}
                          aria-label={mode.label}
                          onClick={() => setPrefs((p) => ({ ...p, endMode: mode.value }))}
                          className={`flex-auto h-7 sm:h-9 px-2 sm:px-3 rounded-lg whitespace-nowrap text-[11px] min-[380px]:text-xs font-bold transition cursor-pointer flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                            prefs.endMode === mode.value
                              ? 'bg-gradient-to-b from-amber-300/95 to-amber-500/90 text-amber-950 shadow'
                              : 'text-amber-100/80 hover:text-amber-50 hover:bg-white/5'
                          }`}
                        >
                          {mode.shortLabel ? (
                            <>
                              <span className="min-[360px]:hidden">{mode.shortLabel}</span>
                              <span className="hidden min-[360px]:inline">{mode.label}</span>
                            </>
                          ) : (
                            mode.label
                          )}
                        </button>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 min-h-[18px] sm:min-h-[24px] px-0.5">
                      <p
                        id="setup-end-mode-desc"
                        className="text-[10px] sm:text-xs text-amber-100/80 leading-snug"
                      >
                        {activeEndMode.desc}
                      </p>
                      {prefs.endMode === 'fixed_cycles' && (
                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            id="setup-cycles-label"
                            className="text-[10px] font-bold uppercase text-amber-200/80 mr-0.5"
                          >
                            Giri:
                          </span>
                          <div
                            role="group"
                            aria-labelledby="setup-cycles-label"
                            className="flex items-center gap-1"
                          >
                            {[1, 2, 3, 4].map((c) => (
                              <button
                                key={c}
                                type="button"
                                aria-pressed={prefs.fixedCyclesCount === c}
                                aria-label={`${c} ${c === 1 ? 'giro' : 'giri'}`}
                                onClick={() => setPrefs((p) => ({ ...p, fixedCyclesCount: c }))}
                                className={`w-6 h-6 rounded-md text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                                  prefs.fixedCyclesCount === c
                                    ? 'bg-amber-400 text-amber-950 shadow'
                                    : 'bg-black/30 text-amber-100/80 border border-amber-100/15 hover:bg-white/10'
                                }`}
                              >
                                {c}
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full flex items-center justify-center gap-2 py-2 sm:py-3 rounded-xl bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-extrabold text-sm sm:text-base shadow-[0_8px_24px_rgba(217,154,36,0.34),inset_0_1px_0_rgba(255,250,220,0.65)] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18]"
                >
                  <Play aria-hidden="true" className="w-4 h-4 fill-current" />
                  Inizia Partita
                </button>
              </form>
            )}

            {/* Tab 2: Create Lobby (Public or Private) */}
            {tab === 'create' && (
              <form
                onSubmit={handleCreateSubmit}
                className="flex-1 flex flex-col justify-between gap-3 sm:gap-4"
              >
                <div className="space-y-2.5 sm:space-y-3">
                  {/* Row 1: Nickname + Lobby Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 sm:gap-4">
                    <div className="space-y-1">
                      <label
                        htmlFor="create-nickname"
                        className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                      >
                        Nickname
                      </label>
                      <input
                        id="create-nickname"
                        type="text"
                        autoComplete="nickname"
                        maxLength={20}
                        value={prefs.nickname}
                        onChange={(e) => handleNicknameChange(e.target.value)}
                        placeholder="Il tuo nome al tavolo"
                        className="w-full rounded-xl bg-black/30 border border-amber-200/20 px-3 py-2 text-xs sm:text-sm font-semibold text-amber-50 placeholder:text-amber-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus:border-amber-300/70 transition shadow-inner"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <label
                          htmlFor="create-lobby-name"
                          className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                        >
                          Nome lobby
                        </label>
                        <span
                          aria-hidden="true"
                          className="text-[10px] font-semibold text-amber-100/65 tabular-nums"
                        >
                          {normalizeLobbyName(lobbyNameInput).length}/{LOBBY_NAME_MAX_LENGTH}
                        </span>
                      </div>
                      <input
                        id="create-lobby-name"
                        type="text"
                        maxLength={LOBBY_NAME_MAX_LENGTH}
                        aria-invalid={Boolean(activeLobbyNameError)}
                        aria-describedby={
                          activeLobbyNameError ? 'create-lobby-name-error' : undefined
                        }
                        value={lobbyNameInput}
                        onChange={(e) => {
                          setHasCustomLobbyName(true);
                          setLobbyNameInput(e.target.value);
                          setLobbyNameError(null);
                          if (isServerLobbyNameError) {
                            onClearOnlineError?.();
                          }
                        }}
                        placeholder="Es. Tavolo degli Amici"
                        className={`w-full rounded-xl bg-black/30 border px-3 py-2 text-xs sm:text-sm font-semibold text-amber-50 placeholder:text-amber-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition shadow-inner ${
                          activeLobbyNameError
                            ? 'border-rose-400/70 focus:border-rose-400'
                            : 'border-amber-200/20 focus:border-amber-300/70'
                        }`}
                      />
                      {activeLobbyNameError && (
                        <p
                          id="create-lobby-name-error"
                          role="alert"
                          className="flex items-start gap-1.5 text-[11px] font-semibold text-rose-200 leading-snug pt-0.5"
                        >
                          <AlertCircle
                            aria-hidden="true"
                            className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-300"
                          />
                          <span>{activeLobbyNameError}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Row 2: Visibility Selector (Pubblica / Privata) */}
                  <div className="space-y-1.5">
                    <span
                      id="create-visibility-label"
                      className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                    >
                      Visibilità
                    </span>
                    <div
                      role="group"
                      aria-labelledby="create-visibility-label"
                      aria-describedby="create-visibility-hint"
                      className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-black/30 border border-amber-100/12"
                    >
                      <button
                        type="button"
                        aria-pressed={lobbyVisibility === 'public'}
                        onClick={() => setLobbyVisibility('public')}
                        className={`flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-2 rounded-lg text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                          lobbyVisibility === 'public'
                            ? 'bg-emerald-700/90 text-amber-50 border border-amber-300/40 shadow'
                            : 'text-amber-100/80 hover:text-amber-50 hover:bg-white/5'
                        }`}
                      >
                        <Globe aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                        <span>Pubblica</span>
                      </button>
                      <button
                        type="button"
                        aria-pressed={lobbyVisibility === 'private'}
                        onClick={() => setLobbyVisibility('private')}
                        className={`flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-2 rounded-lg text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                          lobbyVisibility === 'private'
                            ? 'bg-gradient-to-b from-amber-300/95 to-amber-500/90 text-amber-950 shadow'
                            : 'text-amber-100/80 hover:text-amber-50 hover:bg-white/5'
                        }`}
                      >
                        <Lock aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                        <span>Privata</span>
                      </button>
                    </div>
                    {lobbyVisibility === 'private' && (
                      <label
                        htmlFor="create-lobby-listed"
                        className="flex items-center justify-between gap-2.5 rounded-xl bg-black/25 border border-amber-200/15 px-3 py-1.5 cursor-pointer select-none"
                      >
                        <span className="text-[11px] sm:text-xs font-semibold text-amber-100/90">
                          Mostra nella lista Unisciti
                        </span>
                        <input
                          id="create-lobby-listed"
                          type="checkbox"
                          checked={lobbyListed}
                          onChange={(e) => setLobbyListed(e.target.checked)}
                          className="w-4 h-4 rounded accent-amber-400 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        />
                      </label>
                    )}
                    <p
                      id="create-visibility-hint"
                      className="text-[11px] text-amber-100/80 leading-snug px-0.5"
                    >
                      {lobbyVisibility === 'public'
                        ? 'Pubblica: ingresso libero dalla lista Unisciti; puoi comunque condividere codice o link.'
                        : lobbyListed
                          ? 'Privata: visibile in lista come protetta, ingresso solo tramite codice stanza o link d’invito.'
                          : 'Privata nascosta: non appare nella lista Unisciti, accessibile solo tramite codice diretto o link d’invito.'}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-black/25 border border-amber-200/12 p-3 space-y-1 text-[11px] sm:text-xs text-amber-100/85 leading-relaxed">
                    <p className="font-bold text-amber-200">
                      Diventi l&apos;Host di un tavolo fino a 8 giocatori
                    </p>
                    <p className="text-amber-100/80">
                      Nella sala d&apos;attesa potrai aggiungere bot con difficoltà singola, configurare vite, modalità, timer turno e pausa fine mano.
                    </p>
                  </div>

                  {!isOnline && (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-xl bg-amber-950/55 border border-amber-400/35 px-3 py-2 text-xs text-amber-100"
                    >
                      <WifiOff
                        aria-hidden="true"
                        className="w-4 h-4 shrink-0 mt-0.5 text-amber-300"
                      />
                      <span>
                        Sei offline: la modalità{' '}
                        <button
                          type="button"
                          onClick={() => switchTab('offline')}
                          className="font-bold text-amber-300 underline hover:text-amber-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"
                        >
                          Vs Bot
                        </button>{' '}
                        è disponibile, per le lobby online riconnettiti a internet.
                      </span>
                    </div>
                  )}

                  {isOnline && otherCreateError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl bg-rose-950/60 border border-rose-400/40 px-3 py-2 text-xs text-rose-200"
                    >
                      <AlertCircle
                        aria-hidden="true"
                        className="w-4 h-4 shrink-0 mt-0.5 text-rose-300"
                      />
                      <span>{otherCreateError}</span>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={onlineLoading || !isOnline}
                  className="w-full flex items-center justify-center gap-2 py-2.5 sm:py-3 rounded-xl bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 hover:from-amber-200 hover:to-amber-400 disabled:opacity-55 text-amber-950 font-extrabold text-sm sm:text-base shadow-[0_8px_24px_rgba(217,154,36,0.34),inset_0_1px_0_rgba(255,250,220,0.65)] transition cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18]"
                >
                  {onlineLoading ? (
                    <>
                      <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" />
                      Creazione lobby…
                    </>
                  ) : (
                    <>
                      <PlusCircle aria-hidden="true" className="w-4 h-4" />
                      {lobbyVisibility === 'public'
                        ? 'Crea Lobby Pubblica'
                        : 'Crea Lobby Privata'}
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Tab 3: Join Lobby (Direct Code + Active Lobbies Browser) */}
            {tab === 'join' && (
              <div className="flex-1 flex flex-col gap-2.5 sm:gap-3 min-h-0">
                <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
                  {browserStatusAnnouncement}
                </div>

                {!isOnline && (
                  <div
                    role="status"
                    className="flex items-start gap-2 rounded-xl bg-amber-950/55 border border-amber-400/35 px-3 py-2 text-xs text-amber-100 shrink-0"
                  >
                    <WifiOff
                      aria-hidden="true"
                      className="w-4 h-4 shrink-0 mt-0.5 text-amber-300"
                    />
                    <span>
                      Sei offline: la modalità{' '}
                      <button
                        type="button"
                        onClick={() => switchTab('offline')}
                        className="font-bold text-amber-300 underline hover:text-amber-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"
                      >
                        Vs Bot
                      </button>{' '}
                      è disponibile, per le lobby online riconnettiti a internet.
                    </span>
                  </div>
                )}

                {inviteBanner && roomCodeInput && (
                  <div className="rounded-xl bg-emerald-900/45 border border-emerald-400/35 px-3 py-1.5 text-xs font-semibold text-emerald-100 text-center">
                    Invito per la stanza{' '}
                    <span className="font-mono font-black tracking-widest text-amber-300">
                      {roomCodeInput}
                    </span>
                    : inserisci il nickname e premi Entra!
                  </div>
                )}

                {/* Direct Nickname + Room Code Quick Entry */}
                <form onSubmit={handleJoinSubmit} className="space-y-1.5 shrink-0">
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 sm:gap-2.5">
                    <div className="sm:col-span-5 space-y-1">
                      <label
                        htmlFor="join-nickname"
                        className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                      >
                        Nickname
                      </label>
                      <input
                        ref={joinNicknameInputRef}
                        id="join-nickname"
                        type="text"
                        autoComplete="nickname"
                        maxLength={20}
                        aria-invalid={Boolean(displayJoinNicknameError)}
                        aria-describedby={
                          displayJoinNicknameError ? 'join-nickname-error' : undefined
                        }
                        value={prefs.nickname}
                        onChange={(e) => handleNicknameChange(e.target.value)}
                        placeholder="Il tuo nome al tavolo"
                        className={`w-full rounded-xl bg-black/30 border px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-semibold text-amber-50 placeholder:text-amber-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 transition shadow-inner ${
                          displayJoinNicknameError
                            ? 'border-rose-400/75 focus:border-rose-400'
                            : 'border-amber-200/20 focus:border-amber-300/70'
                        }`}
                      />
                    </div>

                    <div className="sm:col-span-7 space-y-1">
                      <label
                        htmlFor="room-code"
                        className="block text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                      >
                        Codice stanza diretto
                      </label>
                      <div className="flex items-stretch gap-1.5">
                        <input
                          id="room-code"
                          type="text"
                          maxLength={8}
                          autoCapitalize="characters"
                          autoCorrect="off"
                          spellCheck={false}
                          aria-invalid={Boolean(displayJoinError)}
                          aria-describedby={displayJoinError ? 'join-room-error' : undefined}
                          value={roomCodeInput}
                          onChange={(e) => {
                            setRoomCodeInput(
                              normalizeRoomCode(e.target.value).slice(0, ROOM_CODE_LENGTH),
                            );
                            setLocalError(null);
                            onClearOnlineError?.();
                          }}
                          placeholder="Es. K7M9P"
                          className="flex-1 min-w-0 rounded-xl bg-black/30 border border-amber-200/20 px-3 py-1.5 sm:py-2 text-xs sm:text-sm font-mono font-black tracking-[0.22em] uppercase text-amber-300 placeholder:text-amber-100/60 placeholder:tracking-normal placeholder:font-sans placeholder:font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus:border-amber-300/70 transition shadow-inner"
                        />
                        <button
                          type="submit"
                          disabled={onlineLoading || !isOnline}
                          className="shrink-0 inline-flex items-center justify-center gap-1.5 px-3 sm:px-4 rounded-xl bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 hover:from-amber-200 hover:to-amber-400 disabled:opacity-55 text-amber-950 font-extrabold text-xs sm:text-sm shadow transition cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                        >
                          {onlineLoading ? (
                            <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <LogIn aria-hidden="true" className="w-3.5 h-3.5" />
                          )}
                          <span>Entra</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {displayJoinNicknameError && (
                    <div
                      id="join-nickname-error"
                      role="alert"
                      className="flex items-start gap-2 rounded-xl bg-rose-950/60 border border-rose-400/45 px-3 py-1.5 text-xs text-rose-200"
                    >
                      <AlertCircle
                        aria-hidden="true"
                        className="w-4 h-4 shrink-0 mt-0.5 text-rose-300"
                      />
                      <span>{displayJoinNicknameError}</span>
                    </div>
                  )}

                  {displayJoinError && (
                    <div
                      id="join-room-error"
                      role="alert"
                      className="flex items-start gap-2 rounded-xl bg-rose-950/60 border border-rose-400/40 px-3 py-1.5 text-xs text-rose-200"
                    >
                      <AlertCircle
                        aria-hidden="true"
                        className="w-4 h-4 shrink-0 mt-0.5 text-rose-300"
                      />
                      <span>{displayJoinError}</span>
                    </div>
                  )}
                </form>

                {/* Active Lobbies Browser */}
                <section
                  aria-labelledby="lobby-browser-heading"
                  className="flex-1 flex flex-col gap-2 pt-2 border-t border-amber-200/12 min-h-0"
                >
                  {/* Toolbar: Heading + Search + Refresh */}
                  <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2 shrink-0">
                    <div className="flex items-center gap-1.5">
                      <h2
                        id="lobby-browser-heading"
                        className="text-[10px] sm:text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                      >
                        Lobby attive
                      </h2>
                      <span
                        aria-label={`${lobbyBrowser.lobbies.length} lobby attive`}
                        className="px-1.5 py-0.5 rounded-md bg-black/35 border border-amber-200/18 text-[10px] font-bold text-amber-200 tabular-nums leading-none"
                      >
                        {lobbyBrowser.lobbies.length}
                      </span>
                    </div>

                    <div className="flex items-center gap-1.5 flex-1 sm:flex-initial justify-end min-w-0">
                      <div className="relative flex-1 sm:flex-initial sm:w-44 min-w-[120px]">
                        <Search
                          aria-hidden="true"
                          className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-amber-200/65"
                        />
                        <input
                          id="lobby-search"
                          type="text"
                          value={lobbySearchQuery}
                          onChange={(e) => setLobbySearchQuery(e.target.value)}
                          aria-label="Cerca lobby per nome"
                          placeholder="Cerca per nome…"
                          className="w-full rounded-lg bg-black/30 border border-amber-200/18 pl-7 pr-6 py-1 text-xs font-medium text-amber-50 placeholder:text-amber-100/55 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus:border-amber-300/60 transition"
                        />
                        {lobbySearchQuery && (
                          <button
                            type="button"
                            onClick={() => setLobbySearchQuery('')}
                            aria-label="Azzera ricerca lobby"
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 rounded text-amber-200/75 hover:text-amber-50 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                          >
                            <X aria-hidden="true" className="w-3 h-3" />
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={handleManualRefresh}
                        disabled={lobbyBrowser.isRefreshing || !isOnline}
                        aria-label="Aggiorna elenco lobby"
                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-black/30 hover:bg-white/10 disabled:opacity-55 border border-amber-200/18 text-[11px] font-bold text-amber-100 transition cursor-pointer disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                      >
                        <RefreshCw
                          aria-hidden="true"
                          className={`w-3 h-3 text-amber-300 ${lobbyBrowser.isRefreshing ? 'animate-spin' : ''}`}
                        />
                        <span className="hidden min-[380px]:inline">Aggiorna</span>
                      </button>
                    </div>
                  </div>

                  {isOnline && lobbyBrowser.error && lobbyBrowser.lobbies.length > 0 && (
                    <div
                      role="alert"
                      className="flex items-center justify-between gap-2 rounded-lg bg-rose-950/50 border border-rose-400/35 px-2.5 py-1 text-[11px] text-rose-200 shrink-0"
                    >
                      <span className="truncate">{lobbyBrowser.error}</span>
                      <button
                        type="button"
                        onClick={handleManualRefresh}
                        className="shrink-0 font-bold underline hover:text-white cursor-pointer"
                      >
                        Riprova
                      </button>
                    </div>
                  )}

                  {/* Controlled-Scroll Lobby List */}
                  <div className="max-h-[196px] sm:max-h-[214px] overflow-y-auto parlor-scrollbar pr-0.5">
                    {!isOnline ? (
                      <div className="flex flex-col items-center justify-center gap-1.5 py-6 px-3 rounded-xl bg-black/20 border border-amber-200/10 text-center">
                        <WifiOff aria-hidden="true" className="w-5 h-5 text-amber-300/80" />
                        <p className="text-xs font-semibold text-amber-100/90">
                          Connessione assente
                        </p>
                        <p className="text-[11px] text-amber-100/70">
                          Le lobby online richiedono internet. Nel frattempo puoi giocare{' '}
                          <button
                            type="button"
                            onClick={() => switchTab('offline')}
                            className="font-bold text-amber-300 underline hover:text-amber-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"
                          >
                            Vs Bot offline
                          </button>
                          .
                        </p>
                      </div>
                    ) : lobbyBrowser.isLoading && !lobbyBrowser.hasLoadedOnce ? (
                      <div
                        role="status"
                        className="flex items-center justify-center gap-2 py-8 rounded-xl bg-black/20 border border-amber-200/10 text-xs font-medium text-amber-100/80"
                      >
                        <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin text-amber-300" />
                        <span>Caricamento lobby attive…</span>
                      </div>
                    ) : lobbyBrowser.error && lobbyBrowser.lobbies.length === 0 ? (
                      <div
                        role="alert"
                        className="flex flex-col items-center justify-center gap-2 py-6 px-3 rounded-xl bg-rose-950/35 border border-rose-400/30 text-center"
                      >
                        <p className="text-xs text-rose-200">{lobbyBrowser.error}</p>
                        <button
                          type="button"
                          onClick={handleManualRefresh}
                          className="px-3 py-1 rounded-lg bg-black/35 hover:bg-white/10 border border-rose-300/35 text-xs font-bold text-rose-100 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                        >
                          Riprova
                        </button>
                      </div>
                    ) : lobbyBrowser.lobbies.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-1 py-7 px-3 rounded-xl bg-black/20 border border-amber-200/10 text-center">
                        <p className="text-xs font-semibold text-amber-100/85">
                          Nessuna lobby attiva al momento.
                        </p>
                        <p className="text-[11px] text-amber-100/65">
                          Creane una dalla scheda{' '}
                          <button
                            type="button"
                            onClick={() => switchTab('create')}
                            className="font-bold text-amber-300 underline hover:text-amber-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"
                          >
                            Crea Lobby
                          </button>{' '}
                          o usa un codice diretto.
                        </p>
                      </div>
                    ) : filteredLobbies.length === 0 ? (
                      <div className="flex flex-col items-center justify-center gap-1.5 py-6 px-3 rounded-xl bg-black/20 border border-amber-200/10 text-center">
                        <p className="text-xs text-amber-100/80">
                          Nessuna lobby trovata per &laquo;{lobbySearchQuery.trim()}&raquo;.
                        </p>
                        <button
                          type="button"
                          onClick={() => setLobbySearchQuery('')}
                          className="text-[11px] font-bold text-amber-300 underline hover:text-amber-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded"
                        >
                          Mostra tutte le lobby
                        </button>
                      </div>
                    ) : (
                      <ul
                        aria-label="Elenco lobby attive"
                        className="space-y-1.5 list-none p-0 m-0"
                      >
                        {filteredLobbies.map((entry) => {
                          const isInGame = entry.status === 'in_game';
                          const isFull = entry.humanCount >= entry.maxPlayers;
                          const isPrivate = entry.visibility === 'private';
                          const isPrivateExpanded =
                            isPrivate &&
                            !isFull &&
                            selectedPrivateLobbyId === entry.id;

                          return (
                            <li
                              key={entry.id}
                              className={`rounded-xl border px-2.5 py-2 transition ${
                                isFull
                                  ? 'bg-black/20 border-amber-100/10 opacity-75'
                                  : isPrivateExpanded
                                    ? 'bg-black/38 border-amber-300/45'
                                    : 'bg-black/28 border-amber-200/15 hover:border-amber-300/30'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className="text-xs sm:text-[13px] font-bold text-amber-50 truncate"
                                      title={entry.name}
                                    >
                                      {entry.name}
                                    </span>
                                    <span
                                      className={`shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold leading-none ${
                                        isPrivate
                                          ? 'bg-amber-400/15 border-amber-300/35 text-amber-200'
                                          : 'bg-emerald-500/16 border-emerald-400/35 text-emerald-200'
                                      }`}
                                    >
                                      {isPrivate ? (
                                        <Lock aria-hidden="true" className="w-2.5 h-2.5 shrink-0" />
                                      ) : (
                                        <Globe aria-hidden="true" className="w-2.5 h-2.5 shrink-0" />
                                      )}
                                      <span>{isPrivate ? 'Privata' : 'Pubblica'}</span>
                                    </span>
                                  </div>

                                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-amber-100/80 leading-tight">
                                    <span
                                      className={`inline-flex items-center gap-1 font-semibold ${
                                        isInGame ? 'text-amber-300/90' : 'text-emerald-300'
                                      }`}
                                    >
                                      <span
                                        aria-hidden="true"
                                        className={`w-1.5 h-1.5 rounded-full ${
                                          isInGame ? 'bg-amber-400' : 'bg-emerald-400'
                                        }`}
                                      />
                                      {isInGame ? 'In corso' : 'In attesa'}
                                    </span>

                                    <span
                                      className="inline-flex items-center gap-0.5 tabular-nums font-bold text-amber-100/90"
                                      title={`${entry.humanCount} giocatori umani su ${entry.maxPlayers}`}
                                    >
                                      <Users
                                        aria-hidden="true"
                                        className="w-3 h-3 text-amber-300/85 shrink-0"
                                      />
                                      <span>
                                        {entry.humanCount}/{entry.maxPlayers}
                                      </span>
                                      <span className="sr-only"> giocatori umani</span>
                                    </span>

                                    {entry.botCount > 0 && (
                                      <span className="inline-flex items-center gap-0.5 text-amber-100/75">
                                        <Bot
                                          aria-hidden="true"
                                          className="w-3 h-3 text-emerald-300/85"
                                        />
                                        {entry.botCount} bot
                                      </span>
                                    )}

                                    <span className="hidden min-[420px]:inline text-amber-100/65 truncate max-w-[130px]">
                                      Host: {entry.hostName}
                                    </span>
                                  </div>
                                </div>

                                <div className="shrink-0">
                                  {isFull ? (
                                    <button
                                      type="button"
                                      disabled
                                      aria-label={`${entry.name}: lobby piena`}
                                      className="px-2.5 py-1.5 rounded-lg bg-black/35 border border-white/10 text-[11px] font-bold text-amber-100/55 cursor-not-allowed"
                                    >
                                      Piena
                                    </button>
                                  ) : !isPrivate ? (
                                    <button
                                      type="button"
                                      disabled={onlineLoading}
                                      onClick={() => handleJoinPublicLobby(entry)}
                                      aria-label={
                                        isInGame
                                          ? `Osserva la partita in corso nella lobby pubblica ${entry.name}`
                                          : `Entra nella lobby pubblica ${entry.name}`
                                      }
                                      className={
                                        isInGame
                                          ? 'inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-300/45 disabled:opacity-60 text-sky-100 text-[11px] font-bold shadow transition cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300'
                                          : 'px-3 py-1.5 rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 disabled:opacity-60 text-amber-950 text-[11px] font-extrabold shadow transition cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300'
                                      }
                                    >
                                      {isInGame && (
                                        <Eye
                                          aria-hidden="true"
                                          className="w-3 h-3 text-sky-300 shrink-0"
                                        />
                                      )}
                                      <span>{isInGame ? 'Osserva' : 'Entra'}</span>
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      disabled={onlineLoading}
                                      aria-expanded={isPrivateExpanded}
                                      aria-controls={`private-lobby-form-${entry.id}`}
                                      aria-label={
                                        isPrivateExpanded
                                          ? `Chiudi richiesta codice per ${entry.name}`
                                          : isInGame
                                            ? `Inserisci codice per osservare la lobby privata ${entry.name}`
                                            : `Inserisci codice per la lobby privata ${entry.name}`
                                      }
                                      onClick={() => handleTogglePrivateLobby(entry.id)}
                                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition cursor-pointer disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 ${
                                        isInGame
                                          ? 'bg-sky-500/18 hover:bg-sky-500/28 border-sky-300/45 text-sky-100 focus-visible:ring-sky-300'
                                          : 'bg-amber-400/18 hover:bg-amber-400/28 border-amber-300/45 text-amber-100 focus-visible:ring-amber-400'
                                      }`}
                                    >
                                      <KeyRound
                                        aria-hidden="true"
                                        className={`w-3 h-3 ${isInGame ? 'text-sky-300' : 'text-amber-300'}`}
                                      />
                                      <span>
                                        {isPrivateExpanded
                                          ? 'Chiudi'
                                          : isInGame
                                            ? 'Osserva'
                                            : 'Entra'}
                                      </span>
                                    </button>
                                  )}
                                </div>
                              </div>

                              {/* Inline Private Lobby Code Prompt */}
                              {isPrivateExpanded && (
                                <form
                                  id={`private-lobby-form-${entry.id}`}
                                  onSubmit={(e) => void handlePrivateCodeSubmit(e, entry)}
                                  className="mt-2 pt-2 border-t border-amber-200/15 space-y-1.5"
                                >
                                  <label
                                    htmlFor={`private-code-input-${entry.id}`}
                                    className="block text-[11px] font-semibold text-amber-200/90"
                                  >
                                    {isInGame
                                      ? `Inserisci il codice stanza per osservare «${entry.name}»`
                                      : `Inserisci il codice stanza per «${entry.name}»`}
                                  </label>
                                  <div className="flex items-stretch gap-1.5">
                                    <input
                                      ref={privateCodeInputRef}
                                      id={`private-code-input-${entry.id}`}
                                      type="text"
                                      maxLength={8}
                                      autoCapitalize="characters"
                                      autoCorrect="off"
                                      spellCheck={false}
                                      aria-invalid={Boolean(privateCodeError)}
                                      aria-describedby={
                                        privateCodeError
                                          ? `private-code-error-${entry.id}`
                                          : undefined
                                      }
                                      value={privateCodeInput}
                                      onChange={(e) => {
                                        setPrivateCodeInput(
                                          normalizeRoomCode(e.target.value).slice(
                                            0,
                                            ROOM_CODE_LENGTH,
                                          ),
                                        );
                                        setPrivateCodeError(null);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Escape') {
                                          e.preventDefault();
                                          handleTogglePrivateLobby(entry.id);
                                        }
                                      }}
                                      placeholder="Codice (es. K7M9P)"
                                      className="flex-1 min-w-0 rounded-lg bg-black/35 border border-amber-200/25 px-2.5 py-1.5 text-xs font-mono font-black tracking-[0.22em] uppercase text-amber-300 placeholder:text-amber-100/55 placeholder:tracking-normal placeholder:font-sans placeholder:font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                                    />
                                    <button
                                      type="submit"
                                      disabled={verifyingPrivateCode || onlineLoading}
                                      className="shrink-0 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 disabled:opacity-65 text-amber-950 text-[11px] font-extrabold shadow transition cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
                                    >
                                      {verifyingPrivateCode ? (
                                        <Loader2
                                          aria-hidden="true"
                                          className="w-3 h-3 animate-spin"
                                        />
                                      ) : null}
                                      <span>Conferma</span>
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleTogglePrivateLobby(entry.id)}
                                      aria-label="Annulla inserimento codice"
                                      className="shrink-0 p-1.5 rounded-lg bg-black/30 hover:bg-white/10 border border-amber-200/18 text-amber-200/80 hover:text-amber-50 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                                    >
                                      <X aria-hidden="true" className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                  {privateCodeError && (
                                    <p
                                      id={`private-code-error-${entry.id}`}
                                      role="alert"
                                      className="flex items-start gap-1.5 text-[11px] font-semibold text-rose-200 leading-snug"
                                    >
                                      <AlertCircle
                                        aria-hidden="true"
                                        className="w-3.5 h-3.5 shrink-0 mt-0.5 text-rose-300"
                                      />
                                      <span>{privateCodeError}</span>
                                    </p>
                                  )}
                                </form>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </section>
              </div>
            )}
          </div>

          {/* Bottom Secondary Buttons (Always visible on all tabs) */}
          <div
            className={`grid gap-2 pt-0 sm:pt-0.5 shrink-0 ${
              canInstall ? 'grid-cols-3' : 'grid-cols-2'
            }`}
          >
            <button
              type="button"
              onClick={onOpenStats}
              className="flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-1.5 rounded-xl bg-black/25 hover:bg-white/10 border border-amber-200/15 text-amber-100/90 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <BarChart3 aria-hidden="true" className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span className="truncate">Statistiche</span>
            </button>
            <button
              type="button"
              onClick={onOpenRules}
              className="flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-1.5 rounded-xl bg-black/25 hover:bg-white/10 border border-amber-200/15 text-amber-100/90 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <BookOpen aria-hidden="true" className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
              <span className="truncate">Regole rapide</span>
            </button>
            {canInstall && (
              <button
                type="button"
                onClick={handleInstallClick}
                className="flex items-center justify-center gap-1.5 py-1.5 sm:py-2 px-1.5 rounded-xl bg-black/25 hover:bg-white/10 border border-amber-200/15 text-amber-100/90 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <Download aria-hidden="true" className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                <span className="truncate">Installa app</span>
              </button>
            )}
          </div>
        </main>
      </motion.div>

      <AnimatePresence>
        {showIosInstallModal && (
          <IosInstallModal onClose={() => setShowIosInstallModal(false)} />
        )}
      </AnimatePresence>
    </div>
  );
}
