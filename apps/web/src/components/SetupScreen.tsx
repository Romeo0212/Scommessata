import { useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, BookOpen, Play, Sparkles } from 'lucide-react';
import type { BotDifficulty, EndConditionMode } from '@scommessata/engine';
import { SuitIcon } from './SuitIcon';
import type { StoredMatchPreferences } from '../storage/statsStorage';

interface SetupScreenProps {
  initialPreferences: StoredMatchPreferences;
  onStart: (prefs: StoredMatchPreferences) => void;
  onOpenStats: () => void;
  onOpenRules: () => void;
}

const DIFFICULTY_OPTIONS: Array<{ value: BotDifficulty; label: string; hint: string }> = [
  { value: 'easy', label: 'Facile', hint: 'Relax' },
  { value: 'medium', label: 'Medio', hint: 'Equilibrato' },
  { value: 'hard', label: 'Difficile', hint: 'Strategico' },
];

const END_MODE_OPTIONS: Array<{ value: EndConditionMode; label: string; desc: string }> = [
  {
    value: 'first_out',
    label: 'Primo eliminato',
    desc: 'Termina appena qualcuno scende a ≤ 0 vite.',
  },
  {
    value: 'fixed_cycles',
    label: 'Giri fissi',
    desc: 'Numero prefissato di giri completi 5-4-3-2-1.',
  },
  {
    value: 'last_standing',
    label: 'Ultimo in piedi',
    desc: 'Chi arriva a ≤ 0 vite esce; vince l’ultimo rimasto.',
  },
];

export function SetupScreen({
  initialPreferences,
  onStart,
  onOpenStats,
  onOpenRules,
}: SetupScreenProps) {
  const [prefs, setPrefs] = useState<StoredMatchPreferences>(initialPreferences);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onStart({
      ...prefs,
      nickname: prefs.nickname.trim() || 'Ospite',
    });
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-4 py-8 relative overflow-hidden">
      {/* Subtle decorative ambient glow */}
      <div className="pointer-events-none absolute -top-32 left-1/2 -translate-x-1/2 w-[560px] h-[360px] rounded-full bg-emerald-500/15 blur-3xl" />

      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4 }}
        className="relative w-full max-w-xl"
      >
        {/* Header */}
        <div className="text-center mb-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-400/10 border border-amber-300/25 text-amber-200 text-xs font-semibold mb-3">
            <Sparkles className="w-3.5 h-3.5" />
            Mazzo italiano 40 carte · Offline vs Bot
          </div>
          <h1 className="text-4xl sm:text-5xl font-black tracking-tight text-white drop-shadow">
            Scommessata
          </h1>
          <div className="flex items-center justify-center gap-2.5 mt-3 opacity-90">
            <SuitIcon suit="DENARI" className="w-5 h-5" />
            <SuitIcon suit="COPPE" className="w-5 h-5" />
            <SuitIcon suit="SPADE" className="w-5 h-5" />
            <SuitIcon suit="BASTONI" className="w-5 h-5" />
          </div>
        </div>

        {/* Config Card */}
        <form
          onSubmit={handleSubmit}
          className="rounded-3xl border border-amber-400/25 bg-[#0b1f1a]/90 backdrop-blur-md p-5 sm:p-7 shadow-2xl space-y-5"
        >
          {/* Nickname */}
          <div className="space-y-1.5">
            <label
              htmlFor="nickname"
              className="block text-xs font-bold uppercase tracking-wider text-amber-200/85"
            >
              Nickname (Ospite)
            </label>
            <input
              id="nickname"
              type="text"
              maxLength={20}
              value={prefs.nickname}
              onChange={(e) => setPrefs((p) => ({ ...p, nickname: e.target.value }))}
              placeholder="Il tuo nome al tavolo"
              className="w-full rounded-xl bg-black/35 border border-white/15 px-4 py-2.5 text-sm font-semibold text-white placeholder:text-amber-100/35 focus:outline-none focus:border-amber-400/70 transition"
            />
          </div>

          {/* Players & Initial Lives */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-200/85">
                  Giocatori
                </span>
                <span className="text-sm font-black text-amber-300 tabular-nums">
                  {prefs.playerCount}
                </span>
              </div>
              <div className="grid grid-cols-7 gap-1">
                {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, playerCount: n }))}
                    className={`py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                      prefs.playerCount === n
                        ? 'bg-amber-400 text-amber-950 shadow'
                        : 'bg-black/30 text-amber-100/75 border border-white/10 hover:bg-white/10'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-amber-200/85">
                  Vite iniziali
                </span>
                <span className="text-sm font-black text-emerald-300 tabular-nums">
                  {prefs.initialLives}
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={15}
                value={prefs.initialLives}
                onChange={(e) =>
                  setPrefs((p) => ({ ...p, initialLives: Number(e.target.value) }))
                }
                className="w-full accent-amber-400 cursor-pointer mt-2"
              />
              <div className="flex justify-between text-[10px] text-amber-100/45 font-mono">
                <span>1</span>
                <span>5</span>
                <span>10</span>
                <span>15</span>
              </div>
            </div>
          </div>

          {/* Bot Difficulty */}
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-wider text-amber-200/85">
              Difficoltà Bot
            </span>
            <div className="grid grid-cols-3 gap-2">
              {DIFFICULTY_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setPrefs((p) => ({ ...p, botDifficulty: opt.value }))}
                  className={`py-2.5 px-2 rounded-xl border text-center transition cursor-pointer ${
                    prefs.botDifficulty === opt.value
                      ? 'bg-emerald-700/80 border-emerald-400/70 text-white shadow'
                      : 'bg-black/25 border-white/10 text-amber-100/75 hover:bg-white/10'
                  }`}
                >
                  <div className="text-xs font-bold">{opt.label}</div>
                  <div className="text-[10px] opacity-70 mt-0.5">{opt.hint}</div>
                </button>
              ))}
            </div>
          </div>

          {/* End Mode */}
          <div className="space-y-2">
            <span className="block text-xs font-bold uppercase tracking-wider text-amber-200/85">
              Modalità di fine partita
            </span>
            <div className="space-y-1.5">
              {END_MODE_OPTIONS.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  onClick={() => setPrefs((p) => ({ ...p, endMode: mode.value }))}
                  className={`w-full text-left px-3.5 py-2.5 rounded-xl border transition cursor-pointer flex items-center justify-between gap-3 ${
                    prefs.endMode === mode.value
                      ? 'bg-amber-400/15 border-amber-400/50 text-white'
                      : 'bg-black/25 border-white/10 text-amber-100/75 hover:bg-white/5'
                  }`}
                >
                  <div>
                    <div className="text-xs font-bold">{mode.label}</div>
                    <div className="text-[11px] opacity-70 mt-0.5">{mode.desc}</div>
                  </div>
                  <span
                    className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${
                      prefs.endMode === mode.value
                        ? 'border-amber-300 bg-amber-400'
                        : 'border-white/25'
                    }`}
                  >
                    {prefs.endMode === mode.value && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-950" />
                    )}
                  </span>
                </button>
              ))}
            </div>

            {prefs.endMode === 'fixed_cycles' && (
              <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-black/25 border border-white/10">
                <span className="text-xs text-amber-100/80 font-medium">
                  Numero di giri completi (5→1)
                </span>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4].map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setPrefs((p) => ({ ...p, fixedCyclesCount: c }))}
                      className={`w-8 h-8 rounded-lg text-xs font-bold transition cursor-pointer ${
                        prefs.fixedCyclesCount === c
                          ? 'bg-amber-400 text-amber-950'
                          : 'bg-white/10 text-amber-100/75 hover:bg-white/15'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Primary Action */}
          <button
            type="submit"
            className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-300 hover:from-amber-300 hover:to-amber-200 text-amber-950 font-black text-base shadow-[0_8px_28px_rgba(245,158,11,0.35)] transition cursor-pointer"
          >
            <Play className="w-5 h-5 fill-current" />
            Inizia Partita
          </button>

          {/* Secondary actions */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onOpenStats}
              className="flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-amber-100 text-xs font-semibold transition cursor-pointer"
            >
              <BarChart3 className="w-4 h-4 text-amber-300" />
              Statistiche locali
            </button>
            <button
              type="button"
              onClick={onOpenRules}
              className="flex items-center justify-center gap-2 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-amber-100 text-xs font-semibold transition cursor-pointer"
            >
              <BookOpen className="w-4 h-4 text-emerald-300" />
              Regole rapide
            </button>
          </div>
        </form>
      </motion.div>
    </div>
  );
}
