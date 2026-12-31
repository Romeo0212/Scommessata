import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BarChart3,
  CheckCircle2,
  ChevronDown,
  EyeOff,
  Home,
  RotateCcw,
  Skull,
  Trophy,
} from 'lucide-react';
import { getFinalRanking, type PlayerView } from '@scommessata/engine';
import { useDialogAccessibility } from '../hooks/useDialogAccessibility';

export interface OnlineRematchMeta {
  isHost: boolean;
  hostName?: string;
}

interface GameOverModalProps {
  view: PlayerView;
  humanId: string;
  onRematch: () => void;
  onMenu: () => void;
  onOpenStats: () => void;
  onlineRematch?: OnlineRematchMeta;
}

export function GameOverModal({
  view,
  humanId,
  onRematch,
  onMenu,
  onOpenStats,
  onlineRematch,
}: GameOverModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [showLastRound, setShowLastRound] = useState(false);
  useDialogAccessibility(dialogRef);

  const winners = view.players.filter((p) => view.winnerIds.includes(p.id));
  const isTie = winners.length > 1;
  const humanWon = view.winnerIds.includes(humanId);
  const lastRound = view.lastRoundSummary;

  const ranking = getFinalRanking(view.players, view.winnerIds);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 backdrop-blur-sm">
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="game-over-modal-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.92, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="parlor-panel w-full max-w-md max-h-[92dvh] flex flex-col rounded-2xl text-amber-50 overflow-hidden outline-none"
      >
        <div className="shrink-0 px-6 pt-5 pb-4 text-center bg-gradient-to-b from-amber-400/15 to-transparent border-b border-white/10">
          <div
            aria-hidden="true"
            className="mx-auto w-14 h-14 rounded-2xl bg-amber-400/20 border border-amber-300/40 flex items-center justify-center mb-3 shadow-lg"
          >
            <Trophy className="w-8 h-8 text-amber-300" />
          </div>
          <p className="text-xs font-bold uppercase tracking-widest text-amber-300">
            Partita terminata
          </p>
          <h2
            id="game-over-modal-title"
            className="font-display text-2xl font-bold text-amber-50 mt-1"
          >
            {isTie
              ? 'Vittoria ex-aequo!'
              : humanWon
                ? 'Hai vinto!'
                : `Vince ${winners[0]?.name ?? ''}`}
          </h2>
          {isTie && (
            <p className="text-xs text-amber-100/80 mt-1">
              {winners.map((w) => w.name).join(' · ')}
            </p>
          )}
        </div>

        <div className="p-4 sm:p-5 space-y-3.5 overflow-y-auto parlor-scrollbar">
          <ol className="space-y-1.5 list-none p-0 m-0">
            {ranking.map((player, idx) => {
              const isWinner = view.winnerIds.includes(player.id);
              const isHuman = player.id === humanId;
              return (
                <li
                  key={player.id}
                  className={`flex items-center justify-between gap-2 px-3 sm:px-3.5 py-2 sm:py-2.5 rounded-xl border ${
                    isWinner
                      ? 'bg-amber-400/15 border-amber-400/40'
                      : isHuman
                        ? 'bg-white/10 border-white/20'
                        : 'bg-black/20 border-white/5'
                  }`}
                >
                  <div className="flex items-center gap-2 sm:gap-2.5 min-w-0">
                    <span className="w-5 sm:w-6 text-center text-xs font-black text-amber-200/85 shrink-0">
                      {isWinner ? '1°' : `${idx + 1}°`}
                    </span>
                    <span
                      className={`font-semibold text-xs sm:text-sm truncate ${
                        isHuman ? 'text-amber-200' : 'text-white'
                      }`}
                    >
                      {player.name}
                    </span>
                    {isWinner && isTie && (
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-amber-400/20 text-amber-200 shrink-0">
                        ex-aequo
                      </span>
                    )}
                  </div>
                  <span
                    className={`font-extrabold tabular-nums text-xs sm:text-sm shrink-0 whitespace-nowrap ${
                      player.lives <= 0 ? 'text-rose-300' : 'text-emerald-200'
                    }`}
                  >
                    {player.lives} {Math.abs(player.lives) === 1 ? 'vita' : 'vite'}
                  </span>
                </li>
              );
            })}
          </ol>

          {lastRound && lastRound.players.length > 0 && (
            <div className="rounded-xl bg-black/20 border border-white/10 overflow-hidden">
              <button
                type="button"
                aria-expanded={showLastRound}
                aria-controls="last-round-summary-panel"
                onClick={() => setShowLastRound((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 px-3 py-2 text-xs font-semibold text-amber-100/85 hover:text-amber-50 hover:bg-white/5 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-amber-400"
              >
                <span className="flex items-center gap-1.5 min-w-0">
                  <span>Vedi ultima manche</span>
                  <span className="text-[10px] font-medium text-amber-200/65">
                    (G{lastRound.cycleNumber} · M{lastRound.roundNumber} · {lastRound.cardsInRound}{' '}
                    {lastRound.cardsInRound === 1 ? 'carta' : 'carte'})
                  </span>
                  {lastRound.isBlindRound && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[9px] font-bold bg-sky-500/20 text-sky-200 border border-sky-400/30 shrink-0">
                      <EyeOff aria-hidden="true" className="w-2.5 h-2.5" />
                      Cieca
                    </span>
                  )}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={`w-4 h-4 text-amber-200/75 shrink-0 transition-transform ${
                    showLastRound ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {showLastRound && (
                <div
                  id="last-round-summary-panel"
                  className="px-2.5 pb-2.5 pt-1 border-t border-white/10"
                >
                  <table className="w-full text-[11px] sm:text-xs border-separate border-spacing-0 table-auto">
                    <thead>
                      <tr className="text-[10px] uppercase tracking-wider text-amber-100/65">
                        <th
                          scope="col"
                          className="text-left pb-1.5 pl-1.5 pr-1 font-semibold border-b border-white/10"
                        >
                          Gioc.
                        </th>
                        <th
                          scope="col"
                          className="text-center pb-1.5 px-1 font-semibold border-b border-white/10"
                        >
                          Dich.
                        </th>
                        <th
                          scope="col"
                          className="text-center pb-1.5 px-1 font-semibold border-b border-white/10"
                        >
                          Mani
                        </th>
                        <th
                          scope="col"
                          className="text-center pb-1.5 px-1 font-semibold border-b border-white/10"
                        >
                          Scarto
                        </th>
                        <th
                          scope="col"
                          className="text-right pb-1.5 pl-1 pr-1.5 font-semibold border-b border-white/10"
                        >
                          <span aria-hidden="true" className="text-rose-300">
                            ♥
                          </span>
                          <span className="sr-only">Vite</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {lastRound.players.map((row, idx) => {
                        const isHuman = row.playerId === humanId;
                        const exact = row.livesLost === 0;
                        const isLast = idx === lastRound.players.length - 1;
                        const cellBg = isHuman ? 'bg-amber-400/10' : '';
                        const cellBorder = !isLast && !isHuman ? 'border-b border-white/5' : '';
                        return (
                          <tr key={row.playerId}>
                            <td
                              className={`py-1.5 pl-1.5 pr-1 font-semibold first:rounded-l-md ${cellBg} ${cellBorder}`}
                            >
                              <span className="flex items-center gap-1 min-w-0">
                                <span
                                  className={`truncate max-w-[100px] sm:max-w-[130px] ${
                                    isHuman ? 'text-amber-200' : 'text-white'
                                  }`}
                                >
                                  {row.name}
                                </span>
                                {exact && (
                                  <CheckCircle2
                                    aria-hidden="true"
                                    className="w-3 h-3 text-emerald-400 shrink-0"
                                  />
                                )}
                                {row.eliminatedNow && (
                                  <span className="inline-flex items-center gap-0.5 px-1 py-0.5 rounded bg-rose-500/20 text-rose-200 text-[9px] font-bold shrink-0">
                                    <Skull aria-hidden="true" className="w-2.5 h-2.5" />
                                    KO
                                  </span>
                                )}
                              </span>
                            </td>
                            <td
                              className={`py-1.5 px-1 text-center font-mono tabular-nums text-amber-100/90 ${cellBg} ${cellBorder}`}
                            >
                              {row.bid}
                            </td>
                            <td
                              className={`py-1.5 px-1 text-center font-mono tabular-nums text-amber-100/90 ${cellBg} ${cellBorder}`}
                            >
                              {row.tricksWon}
                            </td>
                            <td
                              className={`py-1.5 px-1 text-center font-bold tabular-nums ${cellBg} ${cellBorder}`}
                            >
                              {exact ? (
                                <span className="text-emerald-300">0</span>
                              ) : (
                                <span className="text-rose-300">-{row.livesLost}</span>
                              )}
                            </td>
                            <td
                              className={`py-1.5 pl-1 pr-1.5 text-right font-bold tabular-nums last:rounded-r-md ${cellBg} ${cellBorder}`}
                            >
                              <span className={row.livesAfter <= 0 ? 'text-rose-300' : 'text-white'}>
                                {row.livesAfter}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            {onlineRematch ? (
              onlineRematch.isHost ? (
                <button
                  type="button"
                  onClick={onRematch}
                  className="col-span-2 flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 font-extrabold text-sm shadow-lg transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18]"
                >
                  <RotateCcw aria-hidden="true" className="w-4 h-4" />
                  Gioca ancora (Torna in Lobby)
                </button>
              ) : (
                <div className="col-span-2 py-3 px-3 rounded-xl bg-black/25 border border-amber-200/15 text-center text-xs font-semibold text-amber-100/80">
                  In attesa che l&apos;host ({onlineRematch.hostName ?? 'Host'}) torni in lobby
                  {view.isExternalSpectator ? ' · Entrerai nella prossima partita!' : '…'}
                </div>
              )
            ) : (
              <button
                type="button"
                onClick={onRematch}
                className="col-span-2 flex items-center justify-center gap-2 py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 font-extrabold text-sm shadow-lg transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18]"
              >
                <RotateCcw aria-hidden="true" className="w-4 h-4" />
                Rivincita
              </button>
            )}
            <button
              type="button"
              onClick={onOpenStats}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-amber-50 font-semibold text-xs transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <BarChart3 aria-hidden="true" className="w-4 h-4" />
              Statistiche
            </button>
            <button
              type="button"
              onClick={onMenu}
              className="flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/10 text-amber-50 font-semibold text-xs transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              <Home aria-hidden="true" className="w-4 h-4" />
              Menu
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
