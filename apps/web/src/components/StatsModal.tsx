import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, Bot, Trash2, Users, X } from 'lucide-react';
import { useDialogAccessibility } from '../hooks/useDialogAccessibility';
import {
  computeDerivedStats,
  loadLocalStore,
  resetModeStats,
  type StatsModeKey,
} from '../storage/statsStorage';

interface StatsModalProps {
  onClose: () => void;
}

const STATS_TABS: readonly StatsModeKey[] = ['vs_bot', 'friends'];

export function StatsModal({ onClose }: StatsModalProps) {
  const [tab, setTab] = useState<StatsModeKey>('vs_bot');
  const [store, setStore] = useState(() => loadLocalStore());
  const [confirmReset, setConfirmReset] = useState(false);

  const dialogRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Partial<Record<StatsModeKey, HTMLButtonElement | null>>>({});

  useDialogAccessibility(dialogRef, { onClose });

  const stats = store.stats[tab];
  const derived = computeDerivedStats(stats);

  const selectTab = (next: StatsModeKey) => {
    setTab(next);
    setConfirmReset(false);
  };

  const handleTabKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    const currentIdx = STATS_TABS.indexOf(tab);
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') {
      nextIdx = (currentIdx + 1) % STATS_TABS.length;
    } else if (e.key === 'ArrowLeft') {
      nextIdx = (currentIdx - 1 + STATS_TABS.length) % STATS_TABS.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = STATS_TABS.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const nextTab = STATS_TABS[nextIdx];
      selectTab(nextTab);
      tabRefs.current[nextTab]?.focus();
    }
  };

  const handleReset = () => {
    const next = resetModeStats(tab);
    setStore(next);
    setConfirmReset(false);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm">
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="stats-modal-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        className="parlor-panel w-full max-w-md rounded-2xl text-amber-50 overflow-hidden outline-none"
      >
        <div className="flex items-center justify-between px-4 py-3.5 sm:px-5 sm:py-4 border-b border-white/10">
          <div className="flex items-center gap-2">
            <BarChart3 aria-hidden="true" className="w-5 h-5 text-amber-300" />
            <h2
              id="stats-modal-title"
              className="font-display text-lg font-bold tracking-tight text-amber-100"
            >
              Statistiche locali
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-amber-100/80 hover:text-amber-50 hover:bg-white/10 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            aria-label="Chiudi statistiche"
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 sm:space-y-5">
          {/* Tabs */}
          <div
            role="tablist"
            aria-label="Categoria statistiche"
            className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-black/30 border border-white/10"
          >
            <button
              ref={(el) => {
                tabRefs.current.vs_bot = el;
              }}
              id="stats-tab-vs_bot"
              type="button"
              role="tab"
              aria-selected={tab === 'vs_bot'}
              aria-controls="stats-tabpanel-vs_bot"
              tabIndex={tab === 'vs_bot' ? 0 : -1}
              onClick={() => selectTab('vs_bot')}
              onKeyDown={handleTabKeyDown}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                tab === 'vs_bot'
                  ? 'bg-emerald-700/80 text-white shadow'
                  : 'text-amber-100/80 hover:text-amber-50'
              }`}
            >
              <Bot aria-hidden="true" className="w-4 h-4" />
              vs Bot
            </button>
            <button
              ref={(el) => {
                tabRefs.current.friends = el;
              }}
              id="stats-tab-friends"
              type="button"
              role="tab"
              aria-selected={tab === 'friends'}
              aria-controls="stats-tabpanel-friends"
              tabIndex={tab === 'friends' ? 0 : -1}
              onClick={() => selectTab('friends')}
              onKeyDown={handleTabKeyDown}
              className={`flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-semibold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                tab === 'friends'
                  ? 'bg-emerald-700/80 text-white shadow'
                  : 'text-amber-100/80 hover:text-amber-50'
              }`}
            >
              <Users aria-hidden="true" className="w-4 h-4" />
              Amici
            </button>
          </div>

          <div
            role="tabpanel"
            id={`stats-tabpanel-${tab}`}
            aria-labelledby={`stats-tab-${tab}`}
            className="space-y-4 sm:space-y-5"
          >
            {tab === 'friends' && stats.gamesPlayed === 0 && (
              <p className="text-xs text-center text-amber-100/80 bg-white/5 border border-white/10 rounded-xl px-3 py-2">
                Nessuna partita multiplayer registrata ancora. Crea o entra in una lobby privata per iniziare!
              </p>
            )}

            {/* Metric Cards */}
            <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
              <div className="min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/75">
                  Partite giocate
                </p>
                <p className="text-xl sm:text-2xl font-extrabold text-white mt-1">{stats.gamesPlayed}</p>
              </div>

              <div className="min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/75">
                  Vittorie
                </p>
                <p className="text-xl sm:text-2xl font-extrabold text-amber-300 mt-1">
                  {derived.totalWins}
                </p>
                <p className="text-[10px] sm:text-[11px] text-amber-100/70 mt-0.5">
                  {stats.winsSolo} singole · {stats.winsTie} ex-aequo
                </p>
              </div>

              <div className="min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/75">
                  Precisione scommesse
                </p>
                <p className="text-xl sm:text-2xl font-extrabold text-emerald-300 mt-1">
                  {derived.bidAccuracy}%
                </p>
                <p className="text-[10px] sm:text-[11px] text-amber-100/70 mt-0.5">
                  {stats.exactBids}/{stats.roundsPlayed} manche esatte
                </p>
              </div>

              <div className="min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5">
                <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/75">
                  Media vite perse
                </p>
                <p className="text-xl sm:text-2xl font-extrabold text-rose-300 mt-1">
                  {derived.avgLivesLost.toFixed(2)}
                </p>
                <p className="text-[10px] sm:text-[11px] text-amber-100/70 mt-0.5">per manche</p>
              </div>

              <div className="col-span-2 min-w-0 rounded-xl bg-black/25 border border-white/10 p-3 sm:p-3.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/75">
                    Successo manche alla cieca (1 carta)
                  </p>
                  <p className="text-[10px] sm:text-[11px] text-amber-100/70 mt-0.5">
                    {stats.blindRoundsExact}/{stats.blindRoundsPlayed} indovinate
                  </p>
                </div>
                <p className="text-xl sm:text-2xl font-extrabold text-sky-300 shrink-0">
                  {derived.blindSuccess}%
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-xs text-rose-300/90 hover:text-rose-200 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              >
                <Trash2 aria-hidden="true" className="w-3.5 h-3.5" />
                Azzera questa sezione
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <span className="text-xs text-rose-200">Confermi?</span>
                <button
                  type="button"
                  onClick={handleReset}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-500 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  Sì, azzera
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-1 rounded-lg text-xs text-amber-100/80 hover:text-white transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  Annulla
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-amber-400/90 text-amber-950 text-sm font-bold hover:bg-amber-300 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18]"
            >
              Chiudi
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
