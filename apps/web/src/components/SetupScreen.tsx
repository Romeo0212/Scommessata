import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertCircle,
  BarChart3,
  BookOpen,
  Bot,
  Loader2,
  LogIn,
  Play,
  PlusCircle,
  Users,
} from 'lucide-react';
import {
  isValidRoomCode,
  normalizeRoomCode,
  ROOM_CODE_LENGTH,
  type BotDifficulty,
  type EndConditionMode,
} from '@scommessata/engine';
import { SuitIcon } from './SuitIcon';
import {
  buildBotDifficulties,
  type BotDifficultyPreset,
  type StoredMatchPreferences,
} from '../storage/statsStorage';

export type SetupTab = 'offline' | 'create' | 'join';

interface SetupScreenProps {
  initialPreferences: StoredMatchPreferences;
  initialTab?: SetupTab;
  initialRoomCode?: string;
  inviteBanner?: boolean;
  onlineLoading?: boolean;
  onlineError?: string | null;
  onClearOnlineError?: () => void;
  onStart: (prefs: StoredMatchPreferences) => void;
  onCreateLobby: (nickname: string) => void;
  onJoinLobby: (roomCode: string, nickname: string) => void;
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
  const [roomCodeInput, setRoomCodeInput] = useState(() => normalizeRoomCode(initialRoomCode));
  const [localError, setLocalError] = useState<string | null>(null);
  const tabRefs = useRef<Partial<Record<SetupTab, HTMLButtonElement | null>>>({});

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialRoomCode) {
      setRoomCodeInput(normalizeRoomCode(initialRoomCode));
    }
  }, [initialRoomCode]);

  const botCount = Math.max(1, prefs.playerCount - 1);
  const botPreset: BotDifficultyPreset = prefs.botPreset ?? prefs.botDifficulty;
  const botDifficulties: BotDifficulty[] =
    prefs.botDifficulties && prefs.botDifficulties.length === botCount
      ? prefs.botDifficulties
      : buildBotDifficulties(botCount, botPreset);

  const activeEndMode =
    END_MODE_OPTIONS.find((m) => m.value === prefs.endMode) ?? END_MODE_OPTIONS[0];

  const displayError = localError ?? onlineError;

  const switchTab = (next: SetupTab) => {
    setTab(next);
    setLocalError(null);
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
    setLocalError(null);
    onCreateLobby(prefs.nickname.trim() || 'Ospite');
  };

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const normalized = normalizeRoomCode(roomCodeInput);
    if (!isValidRoomCode(normalized)) {
      setLocalError(
        `Inserisci un codice stanza valido di ${ROOM_CODE_LENGTH} caratteri (es. K7M9P).`,
      );
      return;
    }
    setLocalError(null);
    onJoinLobby(normalized, prefs.nickname.trim() || 'Ospite');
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
            Mazzo italiano da 40 carte · Offline vs Bot o Lobby Private con Amici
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
                        onChange={(e) => setPrefs((p) => ({ ...p, nickname: e.target.value }))}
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

            {/* Tab 2: Create Private Lobby */}
            {tab === 'create' && (
              <form
                onSubmit={handleCreateSubmit}
                className="flex-1 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3.5">
                  <div className="space-y-1.5">
                    <label
                      htmlFor="create-nickname"
                      className="block text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                    >
                      Nickname
                    </label>
                    <input
                      id="create-nickname"
                      type="text"
                      autoComplete="nickname"
                      maxLength={20}
                      value={prefs.nickname}
                      onChange={(e) => setPrefs((p) => ({ ...p, nickname: e.target.value }))}
                      placeholder="Il tuo nome al tavolo"
                      className="w-full rounded-xl bg-black/30 border border-amber-200/20 px-3.5 py-2.5 text-sm font-semibold text-amber-50 placeholder:text-amber-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus:border-amber-300/70 transition shadow-inner"
                    />
                  </div>

                  <div className="rounded-2xl bg-black/25 border border-amber-200/12 p-3.5 space-y-1.5 text-xs text-amber-100/85 leading-relaxed">
                    <p className="font-bold text-amber-200">
                      Diventi l&apos;Host di una stanza privata fino a 8 giocatori
                    </p>
                    <p className="text-amber-100/80">
                      Nella sala d&apos;attesa potrai condividere codice o link invito, aggiungere bot con difficoltà personalizzabile singolarmente e configurare vite, modalità, timer per turno e pausa fine mano.
                    </p>
                  </div>

                  {displayError && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-xl bg-rose-950/60 border border-rose-400/40 px-3 py-2 text-xs text-rose-200"
                    >
                      <AlertCircle
                        aria-hidden="true"
                        className="w-4 h-4 shrink-0 mt-0.5 text-rose-300"
                      />
                      <span>{displayError}</span>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={onlineLoading}
                  className="w-full flex items-center justify-center gap-2 py-2.5 sm:py-3 rounded-xl bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 hover:from-amber-200 hover:to-amber-400 disabled:opacity-65 text-amber-950 font-extrabold text-sm sm:text-base shadow-[0_8px_24px_rgba(217,154,36,0.34),inset_0_1px_0_rgba(255,250,220,0.65)] transition cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18]"
                >
                  {onlineLoading ? (
                    <>
                      <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" />
                      Creazione stanza…
                    </>
                  ) : (
                    <>
                      <PlusCircle aria-hidden="true" className="w-4 h-4" />
                      Crea Stanza Privata
                    </>
                  )}
                </button>
              </form>
            )}

            {/* Tab 3: Join Private Lobby */}
            {tab === 'join' && (
              <form
                onSubmit={handleJoinSubmit}
                className="flex-1 flex flex-col justify-between gap-4"
              >
                <div className="space-y-3.5">
                  {inviteBanner && roomCodeInput && (
                    <div className="rounded-xl bg-emerald-900/45 border border-emerald-400/35 px-3.5 py-2 text-xs font-semibold text-emerald-100 text-center">
                      Sei stato invitato nella stanza{' '}
                      <span className="font-mono font-black tracking-widest text-amber-300">
                        {roomCodeInput}
                      </span>
                      : inserisci il nickname per entrare!
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="join-nickname"
                        className="block text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                      >
                        Nickname
                      </label>
                      <input
                        id="join-nickname"
                        type="text"
                        autoComplete="nickname"
                        maxLength={20}
                        value={prefs.nickname}
                        onChange={(e) => setPrefs((p) => ({ ...p, nickname: e.target.value }))}
                        placeholder="Il tuo nome al tavolo"
                        className="w-full rounded-xl bg-black/30 border border-amber-200/20 px-3.5 py-2.5 text-sm font-semibold text-amber-50 placeholder:text-amber-100/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus:border-amber-300/70 transition shadow-inner"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label
                        htmlFor="room-code"
                        className="block text-[11px] font-bold uppercase tracking-wider text-amber-200/85"
                      >
                        Codice Stanza
                      </label>
                      <input
                        id="room-code"
                        type="text"
                        maxLength={8}
                        autoCapitalize="characters"
                        autoCorrect="off"
                        spellCheck={false}
                        aria-invalid={Boolean(displayError)}
                        aria-describedby={
                          displayError ? 'join-room-error join-room-hint' : 'join-room-hint'
                        }
                        value={roomCodeInput}
                        onChange={(e) => {
                          setRoomCodeInput(
                            normalizeRoomCode(e.target.value).slice(0, ROOM_CODE_LENGTH),
                          );
                          setLocalError(null);
                          onClearOnlineError?.();
                        }}
                        placeholder="Es. K7M9P"
                        className="w-full rounded-xl bg-black/30 border border-amber-200/20 px-3.5 py-2.5 text-sm font-mono font-black tracking-[0.26em] uppercase text-amber-300 placeholder:text-amber-100/60 placeholder:tracking-normal placeholder:font-sans placeholder:font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus:border-amber-300/70 transition shadow-inner"
                      />
                    </div>
                  </div>

                  <div
                    id="join-room-hint"
                    className="rounded-2xl bg-black/25 border border-amber-200/12 p-3 text-xs text-amber-100/80 leading-relaxed"
                  >
                    Inserisci il codice da 5 caratteri condiviso dall&apos;host oppure apri direttamente il link d&apos;invito.
                  </div>

                  {displayError && (
                    <div
                      id="join-room-error"
                      role="alert"
                      className="flex items-start gap-2 rounded-xl bg-rose-950/60 border border-rose-400/40 px-3 py-2 text-xs text-rose-200"
                    >
                      <AlertCircle
                        aria-hidden="true"
                        className="w-4 h-4 shrink-0 mt-0.5 text-rose-300"
                      />
                      <span>{displayError}</span>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={onlineLoading}
                  className="w-full flex items-center justify-center gap-2 py-2.5 sm:py-3 rounded-xl bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 hover:from-amber-200 hover:to-amber-400 disabled:opacity-65 text-amber-950 font-extrabold text-sm sm:text-base shadow-[0_8px_24px_rgba(217,154,36,0.34),inset_0_1px_0_rgba(255,250,220,0.65)] transition cursor-pointer disabled:cursor-wait focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18]"
                >
                  {onlineLoading ? (
                    <>
                      <Loader2 aria-hidden="true" className="w-4 h-4 animate-spin" />
                      Ingresso in corso…
                    </>
                  ) : (
                    <>
                      <LogIn aria-hidden="true" className="w-4 h-4" />
                      Entra nella Stanza
                    </>
                  )}
                </button>
              </form>
            )}
          </div>

          {/* Bottom Secondary Buttons (Always visible on all tabs) */}
          <div className="grid grid-cols-2 gap-2 pt-0 sm:pt-0.5 shrink-0">
            <button
              type="button"
              onClick={onOpenStats}
              className="flex items-center justify-center gap-1.5 py-1.5 sm:py-2 rounded-xl bg-black/25 hover:bg-white/10 border border-amber-200/15 text-amber-100/90 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <BarChart3 aria-hidden="true" className="w-3.5 h-3.5 text-amber-300" />
              Statistiche
            </button>
            <button
              type="button"
              onClick={onOpenRules}
              className="flex items-center justify-center gap-1.5 py-1.5 sm:py-2 rounded-xl bg-black/25 hover:bg-white/10 border border-amber-200/15 text-amber-100/90 text-xs font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <BookOpen aria-hidden="true" className="w-3.5 h-3.5 text-emerald-300" />
              Regole rapide
            </button>
          </div>
        </main>
      </motion.div>
    </div>
  );
}
