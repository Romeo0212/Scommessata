import { useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, Bot, Trash2, Users, X } from 'lucide-react';
import {
  computeDerivedStats,
  loadLocalStore,
  resetModeStats,
  type StatsModeKey,
} from '../storage/statsStorage';

interface StatsModalProps {
  onClose: () => void;
}

export function StatsModal({ onClose }: StatsModalProps) {
  const [tab, setTab] = useState<StatsModeKey>('vs_bot');
  const [store, setStore] = useState(() => loadLocalStore());
  const [confirmReset, setConfirmReset] = useState(false);

  const stats = store.stats[tab];
  const derived = computeDerivedStats(stats);

  const handleReset = () => {
    const next = resetModeStats(tab);
    setStore(next);
    setConfirmReset(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        className="parlor-panel w-full max-w-md rounded-2xl text-amber-50 overflow-hidden"
      >
        <div className="flex items-center justify-between px-4 py-3.5 sm:px-5 sm:py-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-amber-300" />
            <h2 className="font-display text-lg font-bold tracking-tight text-amber-100">
              Statistiche locali
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-amber-100/70 hover:text-amber-50 hover:bg-white/10 transition"
            aria-label="Chiudi statistiche"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 sm:space-y-5">
          {/* Tabs */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/30 border border-white/10">
            <button
              type="button"
              onClick={() => {
                setTab('vs_bot');
                setConfirmReset(false);
              }}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-semibold transition ${
                tab === 'vs_bot'
                  ? 'bg-emerald-700/80 text-white shadow'
                  : 'text-amber-100/65 hover:text-amber-50'
              }`}
            >
              <Bot className="w-4 h-4" />
              vs Bot
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('friends');
                setConfirmReset(false);
              }}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-semibold transition ${
                tab === 'friends'
                  ? 'bg-emerald-700/80 text-white shadow'
                  : 'text-amber-100/65 hover:text-amber-50'
              }`}
            >
              <Users className="w-4 h-4" />
              Amici
            </button>
          </div>

          {tab === 'friends' && stats.gamesPlayed === 0 && (
            <p className="text-xs text-center text-amber-100/65 bg-white/5 border border-white/10 rounded-xl px-3 py-2">
              Nessuna partita multiplayer registrata ancora. Crea o entra in una lobby privata per iniziare!
            </p>
          )}

          {/* Metric Cards */}
          <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
            <div className="min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/60">
                Partite giocate
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-white mt-1">{stats.gamesPlayed}</p>
            </div>

            <div className="min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/60">
                Vittorie
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-amber-300 mt-1">
                {derived.totalWins}
              </p>
              <p className="text-[10px] sm:text-[11px] text-amber-100/55 mt-0.5">
                {stats.winsSolo} singole · {stats.winsTie} ex-aequo
              </p>
            </div>

            <div className="min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/60">
                Precisione scommesse
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-emerald-300 mt-1">
                {derived.bidAccuracy}%
              </p>
              <p className="text-[10px] sm:text-[11px] text-amber-100/55 mt-0.5">
                {stats.exactBids}/{stats.roundsPlayed} manche esatte
              </p>
            </div>

            <div className="min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5">
              <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/60">
                Media vite perse
              </p>
              <p className="text-xl sm:text-2xl font-extrabold text-rose-300 mt-1">
                {derived.avgLivesLost.toFixed(2)}
              </p>
              <p className="text-[10px] sm:text-[11px] text-amber-100/55 mt-0.5">per manche</p>
            </div>

            <div className="col-span-2 min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/60">
                  Successo manche alla cieca (1 carta)
                </p>
                <p className="text-[10px] sm:text-[11px] text-amber-100/55 mt-0.5">
                  {stats.blindRoundsExact}/{stats.blindRoundsPlayed} indovinate
                </p>
              </div>
              <p className="text-xl sm:text-2xl font-extrabold text-sky-300 shrink-0">
                {derived.blindSuccess}%
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="flex items-center gap-1.5 text-xs text-rose-300/80 hover:text-rose-200 transition"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Azzera questa sezione
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-rose-200">Confermi?</span>
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 transition"
                >
                  Sì, azzera
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-1 rounded-lg text-xs text-amber-100/70 hover:text-white transition"
                >
                  Annulla
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-amber-400/90 text-amber-950 text-sm font-bold hover:bg-amber-300 transition"
            >
              Chiudi
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
