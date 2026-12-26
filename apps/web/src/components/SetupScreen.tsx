import { useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, BookOpen, Play } from 'lucide-react';
import type { BotDifficulty, EndConditionMode } from '@scommessata/engine';
import { SuitIcon } from './SuitIcon';
import type { StoredMatchPreferences } from '../storage/statsStorage';

interface SetupScreenProps {
  initialPreferences: StoredMatchPreferences;
  onStart: (prefs: StoredMatchPreferences) => void;
  onOpenStats: () => void;
  onOpenRules: () => void;
}

const DIFFICULTY_OPTIONS: Array<{ value: BotDifficulty; label: string }> = [
  { value: 'easy', label: 'Facile' },
  { value: 'medium', label: 'Medio' },
  { value: 'hard', label: 'Difficile' },
];

const END_MODE_OPTIONS: Array<{ value: EndConditionMode; label: string; desc: string }> = [
  {
    value: 'first_out',
    label: 'Primo eliminato',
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

export function SetupScreen({
  initialPreferences,
  onStart,
  onOpenStats,
  onOpenRules,
}: SetupScreenProps) {
  const [prefs, setPrefs] = useState<StoredMatchPreferences>(initialPreferences);

  const activeEndMode =
    END_MODE_OPTIONS.find((m) => m.value === prefs.endMode) ?? END_MODE_OPTIONS[0];

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart({
      ...prefs,
      nickname: prefs.nickname.trim() || 'Ospite',
    });
  };

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col items-center justify-center px-3 sm:px-6 py-2.5 sm:py-4 relative">
      {/* Warm lamp ambient halo */}
      <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[540px] h-[300px] rounded-full bg-amber-300/10 blur-3xl" />

      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="relative w-full max-w-2xl flex flex-col items-center gap-3 sm:gap-4"
      >
        {/* Elegant Parlor Title Header */}
        <header className="text-center flex flex-col items-center gap-1.5 sm:gap-2">
          <h1 className="font-display text-4xl sm:text-5xl font-bold tracking-tight text-amber-50 drop-shadow-[0_2px_12px_rgba(0,0,0,0.55)] leading-none">
            Scommessata
          </h1>
          <div className="flex items-center gap-3 w-48 sm:w-56">
            <span className="h-px flex-1 bg-gradient-to-r from-transparent to-amber-300/50" />
            <div className="flex items-center gap-2">
              <SuitIcon suit="DENARI" className="w-4 h-4" />
              <SuitIcon suit="COPPE" className="w-4 h-4" />
              <SuitIcon suit="SPADE" className="w-4 h-4" />
              <SuitIcon suit="BASTONI" className="w-4 h-4" />
            </div>
            <span className="h-px flex-1 bg-gradient-to-l from-transparent to-amber-300/50" />
          </div>
          <p className="text-[11px] sm:text-xs font-medium text-amber-100/65 tracking-wide">
            Mazzo italiano da 40 carte · Tavolo contro i bot
          </p>
        </header>

        {/* Compact Parlor Form */}
        <form
          onSubmit={handleSubmit}
          className="parlor-panel w-full rounded-3xl p-4 sm:p-6 space-y-3.5 sm:space-y-4"
        >
          {/* 2-Column Balanced Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-x-5 sm:gap-y-4">
            {/* Nickname */}
            <div className="space-y-1.5">
              <label
                htmlFor="nickname"
                className="block text-[11px] font-bold uppercase tracking-wider text-amber-200/80"
              >
                Nickname
              </label>
              <input
                id="nickname"
                type="text"
                maxLength={20}
                value={prefs.nickname}
                onChange={(e) => setPrefs((p) => ({ ...p, nickname: e.target.value }))}
                placeholder="Il tuo nome al tavolo"
                className="w-full rounded-xl bg-black/30 border border-amber-200/20 px-3.5 py-2 text-sm font-semibold text-amber-50 placeholder:text-amber-100/35 focus:outline-none focus:border-amber-300/70 transition shadow-inner"
              />
            </div>

            {/* Players Count */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">
                  Giocatori
                </span>
                <span className="text-xs font-extrabold text-amber-300 tabular-nums">
                  {prefs.playerCount} al tavolo
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, playerCount: n }))}
                    className={`h-9 rounded-lg text-xs font-bold transition cursor-pointer ${
                      prefs.playerCount === n
                        ? 'bg-gradient-to-b from-amber-300 to-amber-500 text-amber-950 shadow-md'
                        : 'bg-black/25 text-amber-100/75 border border-amber-100/12 hover:bg-white/10'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            {/* Initial Lives */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">
                  Vite iniziali
                </span>
                <span className="text-xs font-extrabold text-amber-300 tabular-nums">
                  {prefs.initialLives} {prefs.initialLives === 1 ? 'vita' : 'vite'}
                </span>
              </div>
              <div className="pt-1">
                <input
                  type="range"
                  min={1}
                  max={15}
                  value={prefs.initialLives}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, initialLives: Number(e.target.value) }))
                  }
                  className="w-full accent-amber-400 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-amber-100/45 font-medium -mt-0.5">
                  <span>1</span>
                  <span>5</span>
                  <span>10</span>
                  <span>15</span>
                </div>
              </div>
            </div>

            {/* Bot Difficulty (segmented) */}
            <div className="space-y-1.5">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-amber-200/80">
                Difficoltà Bot
              </span>
              <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/30 border border-amber-100/12">
                {DIFFICULTY_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, botDifficulty: opt.value }))}
                    className={`py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                      prefs.botDifficulty === opt.value
                        ? 'bg-emerald-700/90 text-amber-50 border border-amber-300/35 shadow'
                        : 'text-amber-100/70 hover:text-amber-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* End Mode — Single Compact Segmented Row + 1 Dynamic Description Line */}
          <div className="space-y-2 pt-0.5 border-t border-amber-200/12">
            <span className="block text-[11px] font-bold uppercase tracking-wider text-amber-200/80 pt-2.5">
              Modalità di fine partita
            </span>
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-black/30 border border-amber-100/12">
              {END_MODE_OPTIONS.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  onClick={() => setPrefs((p) => ({ ...p, endMode: mode.value }))}
                  className={`py-2 px-1.5 rounded-lg text-[11px] sm:text-xs font-bold transition cursor-pointer leading-tight ${
                    prefs.endMode === mode.value
                      ? 'bg-gradient-to-b from-amber-300/95 to-amber-500/90 text-amber-950 shadow'
                      : 'text-amber-100/70 hover:text-amber-50 hover:bg-white/5'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 min-h-[28px] px-1">
              <p className="text-[11px] sm:text-xs text-amber-100/70 leading-snug">
                {activeEndMode.desc}
              </p>
              {prefs.endMode === 'fixed_cycles' && (
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-[10px] font-bold uppercase text-amber-200/70 mr-0.5">
                    Giri:
                  </span>
                  {[1, 2, 3, 4].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setPrefs((p) => ({ ...p, fixedCyclesCount: c }))}
                      className={`w-7 h-7 rounded-lg text-xs font-bold transition cursor-pointer ${
                        prefs.fixedCyclesCount === c
                          ? 'bg-amber-400 text-amber-950 shadow'
                          : 'bg-black/30 text-amber-100/75 border border-amber-100/15 hover:bg-white/10'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="space-y-2 pt-0.5">
            <button
              type="submit"
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-extrabold text-sm sm:text-base shadow-[0_8px_24px_rgba(217,154,36,0.34),inset_0_1px_0_rgba(255,250,220,0.65)] transition cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              Inizia Partita
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onOpenStats}
                className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-black/25 hover:bg-white/10 border border-amber-200/15 text-amber-100/90 text-xs font-semibold transition cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5 text-amber-300" />
                Statistiche
              </button>
              <button
                type="button"
                onClick={onOpenRules}
                className="flex items-center justify-center gap-1.5 py-2 rounded-xl bg-black/25 hover:bg-white/10 border border-amber-200/15 text-amber-100/90 text-xs font-semibold transition cursor-pointer"
              >
                <BookOpen className="w-3.5 h-3.5 text-emerald-300" />
                Regole rapide
              </button>
            </div>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
