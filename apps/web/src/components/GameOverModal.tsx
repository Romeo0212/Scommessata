import { useRef } from 'react';
import { motion } from 'framer-motion';
import { BarChart3, Home, RotateCcw, Trophy } from 'lucide-react';
import type { PlayerView } from '@scommessata/engine';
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
  useDialogAccessibility(dialogRef);

  const winners = view.players.filter((p) => view.winnerIds.includes(p.id));
  const isTie = winners.length > 1;
  const humanWon = view.winnerIds.includes(humanId);

  const ranking = [...view.players].sort((a, b) => {
    const aWin = view.winnerIds.includes(a.id) ? 1 : 0;
    const bWin = view.winnerIds.includes(b.id) ? 1 : 0;
    if (aWin !== bWin) return bWin - aWin;
    return b.lives - a.lives;
  });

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
        className="parlor-panel w-full max-w-md rounded-2xl text-amber-50 overflow-hidden outline-none"
      >
        <div className="px-6 pt-6 pb-4 text-center bg-gradient-to-b from-amber-400/15 to-transparent border-b border-white/10">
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
          <p className="text-xs text-amber-100/80 mt-1">
            {winners.map((w) => w.name).join(' · ')}
          </p>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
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
                    <span className={`font-semibold text-xs sm:text-sm truncate ${isHuman ? 'text-amber-200' : 'text-white'}`}>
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
                  In attesa che l&apos;host ({onlineRematch.hostName ?? 'Host'}) torni in lobby…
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
