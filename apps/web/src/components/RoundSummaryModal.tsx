import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, EyeOff, Skull } from 'lucide-react';
import type { RoundSummary } from '@scommessata/engine';

interface RoundSummaryModalProps {
  summary: RoundSummary;
  humanId: string;
  onContinue: () => void;
}

export function RoundSummaryModal({
  summary,
  humanId,
  onContinue,
}: RoundSummaryModalProps) {
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="w-full max-w-lg rounded-2xl border border-amber-400/30 bg-[#0b1f1a]/95 text-amber-50 shadow-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-amber-300/80">
              Giro {summary.cycleNumber} · Manche {summary.roundNumber}
            </p>
            <h2 className="text-lg font-extrabold text-white flex items-center gap-2 mt-0.5">
              Riepilogo fine manche
              {summary.isBlindRound && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/20 text-sky-200 border border-sky-400/30">
                  <EyeOff className="w-3 h-3" />
                  Cieca
                </span>
              )}
            </h2>
          </div>
          <div className="px-3 py-1 rounded-full bg-white/5 border border-white/10 text-xs font-semibold text-amber-200">
            {summary.cardsInRound} {summary.cardsInRound === 1 ? 'carta' : 'carte'}
          </div>
        </div>

        <div className="p-4 sm:p-5 overflow-x-auto">
          <table className="w-full text-sm border-collapse">
            <thead>
              <tr className="text-[11px] uppercase tracking-wider text-amber-100/55 border-b border-white/10">
                <th className="text-left pb-2.5 pr-2 font-semibold">Giocatore</th>
                <th className="text-center pb-2.5 px-2 font-semibold">Scommessa</th>
                <th className="text-center pb-2.5 px-2 font-semibold">Prese</th>
                <th className="text-center pb-2.5 px-2 font-semibold">Scarto</th>
                <th className="text-right pb-2.5 pl-2 font-semibold">Vite</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {summary.players.map((row) => {
                const isHuman = row.playerId === humanId;
                const exact = row.livesLost === 0;
                return (
                  <tr
                    key={row.playerId}
                    className={isHuman ? 'bg-amber-400/10' : ''}
                  >
                    <td className="py-2.5 pr-2 font-semibold">
                      <span className="flex items-center gap-1.5">
                        <span className={isHuman ? 'text-amber-200' : 'text-white'}>
                          {row.name}
                        </span>
                        {exact && (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        )}
                        {row.eliminatedNow && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 text-[10px] font-bold">
                            <Skull className="w-3 h-3" />
                            KO
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-amber-100/90">
                      {row.bid}
                    </td>
                    <td className="py-2.5 px-2 text-center font-mono text-amber-100/90">
                      {row.tricksWon}
                    </td>
                    <td className="py-2.5 px-2 text-center font-bold">
                      {exact ? (
                        <span className="text-emerald-300">0</span>
                      ) : (
                        <span className="text-rose-300">-{row.livesLost}</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-bold tabular-nums">
                      <span className={row.livesAfter <= 0 ? 'text-rose-300' : 'text-white'}>
                        {row.livesAfter}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          <button
            type="button"
            onClick={onContinue}
            className="mt-5 w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 font-extrabold text-sm shadow-lg transition cursor-pointer"
          >
            Continua
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </motion.div>
    </div>
  );
}
