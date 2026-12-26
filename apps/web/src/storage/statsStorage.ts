import type { BotDifficulty, EndConditionMode } from '@scommessata/engine';

export type StatsModeKey = 'vs_bot' | 'friends';

export type BotDifficultyPreset = BotDifficulty | 'mixed';

export const MIXED_BOT_PATTERN: readonly BotDifficulty[] = [
  'easy',
  'medium',
  'hard',
  'medium',
  'hard',
  'easy',
  'hard',
];

export function buildBotDifficulties(
  count: number,
  preset: BotDifficultyPreset,
): BotDifficulty[] {
  const safeCount = Math.max(1, Math.min(7, Math.round(count)));
  if (preset === 'mixed') {
    return Array.from({ length: safeCount }, (_, i) => MIXED_BOT_PATTERN[i % MIXED_BOT_PATTERN.length]);
  }
  return Array.from({ length: safeCount }, () => preset);
}

export interface ModeStats {
  gamesPlayed: number;
  winsSolo: number;
  winsTie: number;
  roundsPlayed: number;
  exactBids: number;
  totalLivesLost: number;
  blindRoundsPlayed: number;
  blindRoundsExact: number;
}

export interface StoredMatchPreferences {
  nickname: string;
  playerCount: number;
  botDifficulty: BotDifficulty;
  botPreset?: BotDifficultyPreset;
  botDifficulties?: BotDifficulty[];
  initialLives: number;
  endMode: EndConditionMode;
  fixedCyclesCount: number;
}

export interface LocalStoreData {
  preferences: StoredMatchPreferences;
  stats: Record<StatsModeKey, ModeStats>;
}

const STORAGE_KEY = 'scommessata_local_v1';

export const DEFAULT_PREFERENCES: StoredMatchPreferences = {
  nickname: 'Ospite',
  playerCount: 4,
  botDifficulty: 'medium',
  botPreset: 'medium',
  botDifficulties: ['medium', 'medium', 'medium'],
  initialLives: 5,
  endMode: 'first_out',
  fixedCyclesCount: 2,
};

export function createEmptyModeStats(): ModeStats {
  return {
    gamesPlayed: 0,
    winsSolo: 0,
    winsTie: 0,
    roundsPlayed: 0,
    exactBids: 0,
    totalLivesLost: 0,
    blindRoundsPlayed: 0,
    blindRoundsExact: 0,
  };
}

function createDefaultStore(): LocalStoreData {
  return {
    preferences: { ...DEFAULT_PREFERENCES },
    stats: {
      vs_bot: createEmptyModeStats(),
      friends: createEmptyModeStats(),
    },
  };
}

function sanitizeModeStats(raw: unknown): ModeStats {
  const empty = createEmptyModeStats();
  if (!raw || typeof raw !== 'object') return empty;
  const obj = raw as Record<string, unknown>;
  const num = (key: keyof ModeStats) =>
    typeof obj[key] === 'number' && Number.isFinite(obj[key]) && (obj[key] as number) >= 0
      ? (obj[key] as number)
      : 0;
  return {
    gamesPlayed: num('gamesPlayed'),
    winsSolo: num('winsSolo'),
    winsTie: num('winsTie'),
    roundsPlayed: num('roundsPlayed'),
    exactBids: num('exactBids'),
    totalLivesLost: num('totalLivesLost'),
    blindRoundsPlayed: num('blindRoundsPlayed'),
    blindRoundsExact: num('blindRoundsExact'),
  };
}

export function loadLocalStore(): LocalStoreData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultStore();
    const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
    const prefs = parsed.preferences ?? DEFAULT_PREFERENCES;
    const sanitizedPlayerCount =
      typeof prefs.playerCount === 'number' && prefs.playerCount >= 2 && prefs.playerCount <= 8
        ? Math.round(prefs.playerCount)
        : DEFAULT_PREFERENCES.playerCount;
    const sanitizedBotDifficulty: BotDifficulty =
      prefs.botDifficulty === 'easy' ||
      prefs.botDifficulty === 'medium' ||
      prefs.botDifficulty === 'hard'
        ? prefs.botDifficulty
        : DEFAULT_PREFERENCES.botDifficulty;
    const sanitizedBotPreset: BotDifficultyPreset =
      prefs.botPreset === 'easy' ||
      prefs.botPreset === 'medium' ||
      prefs.botPreset === 'hard' ||
      prefs.botPreset === 'mixed'
        ? prefs.botPreset
        : sanitizedBotDifficulty;
    const botCount = sanitizedPlayerCount - 1;
    const fallbackList = buildBotDifficulties(botCount, sanitizedBotPreset);
    const sanitizedBotDifficulties: BotDifficulty[] = Array.isArray(prefs.botDifficulties)
      ? Array.from({ length: botCount }, (_, i) => {
          const item = prefs.botDifficulties?.[i];
          return item === 'easy' || item === 'medium' || item === 'hard'
            ? item
            : fallbackList[i];
        })
      : fallbackList;

    return {
      preferences: {
        nickname:
          typeof prefs.nickname === 'string' && prefs.nickname.trim().length > 0
            ? prefs.nickname.slice(0, 20)
            : DEFAULT_PREFERENCES.nickname,
        playerCount: sanitizedPlayerCount,
        botDifficulty: sanitizedBotDifficulty,
        botPreset: sanitizedBotPreset,
        botDifficulties: sanitizedBotDifficulties,
        initialLives:
          typeof prefs.initialLives === 'number' &&
          prefs.initialLives >= 1 &&
          prefs.initialLives <= 15
            ? Math.round(prefs.initialLives)
            : DEFAULT_PREFERENCES.initialLives,
        endMode:
          prefs.endMode === 'first_out' ||
          prefs.endMode === 'fixed_cycles' ||
          prefs.endMode === 'last_standing'
            ? prefs.endMode
            : DEFAULT_PREFERENCES.endMode,
        fixedCyclesCount:
          typeof prefs.fixedCyclesCount === 'number' &&
          prefs.fixedCyclesCount >= 1 &&
          prefs.fixedCyclesCount <= 5
            ? Math.round(prefs.fixedCyclesCount)
            : DEFAULT_PREFERENCES.fixedCyclesCount,
      },
      stats: {
        vs_bot: sanitizeModeStats(parsed.stats?.vs_bot),
        friends: sanitizeModeStats(parsed.stats?.friends),
      },
    };
  } catch {
    return createDefaultStore();
  }
}

export function saveLocalStore(data: LocalStoreData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota or privacy-mode errors gracefully
  }
}

export function savePreferences(preferences: StoredMatchPreferences): LocalStoreData {
  const store = loadLocalStore();
  const updated: LocalStoreData = { ...store, preferences };
  saveLocalStore(updated);
  return updated;
}

export function recordRoundStat(
  mode: StatsModeKey,
  payload: { livesLost: number; isBlindRound: boolean },
): void {
  const store = loadLocalStore();
  const current = store.stats[mode];
  const isExact = payload.livesLost === 0;
  const next: ModeStats = {
    ...current,
    roundsPlayed: current.roundsPlayed + 1,
    exactBids: current.exactBids + (isExact ? 1 : 0),
    totalLivesLost: current.totalLivesLost + payload.livesLost,
    blindRoundsPlayed: current.blindRoundsPlayed + (payload.isBlindRound ? 1 : 0),
    blindRoundsExact: current.blindRoundsExact + (payload.isBlindRound && isExact ? 1 : 0),
  };
  saveLocalStore({ ...store, stats: { ...store.stats, [mode]: next } });
}

export function recordGameResult(
  mode: StatsModeKey,
  outcome: 'solo_win' | 'tie_win' | 'loss',
): void {
  const store = loadLocalStore();
  const current = store.stats[mode];
  const next: ModeStats = {
    ...current,
    gamesPlayed: current.gamesPlayed + 1,
    winsSolo: current.winsSolo + (outcome === 'solo_win' ? 1 : 0),
    winsTie: current.winsTie + (outcome === 'tie_win' ? 1 : 0),
  };
  saveLocalStore({ ...store, stats: { ...store.stats, [mode]: next } });
}

export function resetModeStats(mode: StatsModeKey): LocalStoreData {
  const store = loadLocalStore();
  const updated: LocalStoreData = {
    ...store,
    stats: { ...store.stats, [mode]: createEmptyModeStats() },
  };
  saveLocalStore(updated);
  return updated;
}

export function computeDerivedStats(stats: ModeStats) {
  const bidAccuracy =
    stats.roundsPlayed > 0 ? Math.round((stats.exactBids / stats.roundsPlayed) * 100) : 0;
  const avgLivesLost =
    stats.roundsPlayed > 0 ? stats.totalLivesLost / stats.roundsPlayed : 0;
  const blindSuccess =
    stats.blindRoundsPlayed > 0
      ? Math.round((stats.blindRoundsExact / stats.blindRoundsPlayed) * 100)
      : 0;
  const totalWins = stats.winsSolo + stats.winsTie;
  return { bidAccuracy, avgLivesLost, blindSuccess, totalWins };
}
