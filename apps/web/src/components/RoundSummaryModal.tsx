import { useRef } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Check, CheckCircle2, EyeOff, Skull } from 'lucide-react';
import type { RoundSummary } from '@scommessata/engine';
import { useDialogAccessibility } from '../hooks/useDialogAccessibility';
import { CountdownRing, type TimerWindow } from './CountdownRing';
import { ChatToggleButton, type RoomChatButtonControl } from './RoomChat';

export interface OnlineRoundReadyMeta {
  hasClickedReady: boolean;
  isActionPending?: boolean;
  readyCount: number;
  requiredCount: number;
  remainingSeconds: number | null;
  timer: TimerWindow | null;
  clockOffsetMs: number;
  isSpectator?: boolean;
}

interface RoundSummaryModalProps {
  summary: RoundSummary;
  humanId: string;
  onContinue: () => void;
  onlineReady?: OnlineRoundReadyMeta;
  chat?: RoomChatButtonControl;
}

export function RoundSummaryModal({
  summary,
  humanId,
  onContinue,
  onlineReady,
  chat,
}: RoundSummaryModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogAccessibility(dialogRef, { paused: Boolean(chat?.isOpen) });

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4 bg-black/65 backdrop-blur-sm">
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="round-summary-modal-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.94, y: 18 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        className="parlor-panel w-full max-w-lg rounded-2xl text-amber-50 overflow-hidden outline-none"
      >
        <div className="px-3.5 py-3 sm:px-5 sm:py-4 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] sm:text-[11px] font-bold uppercase tracking-widest text-amber-300/85">
              Giro {summary.cycleNumber} · Manche {summary.roundNumber}
            </p>
            <h2
              id="round-summary-modal-title"
              className="font-display text-base sm:text-lg font-bold text-amber-50 flex flex-wrap items-center gap-2 mt-0.5"
            >
              Riepilogo fine manche
              {summary.isBlindRound && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/20 text-sky-200 border border-sky-400/30 shrink-0">
                  <EyeOff aria-hidden="true" className="w-3 h-3" />
                  Cieca
                </span>
              )}
            </h2>
          </div>
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div className="px-2.5 sm:px-3 py-1 rounded-full bg-white/5 border border-white/10 text-[11px] sm:text-xs font-semibold text-amber-200 whitespace-nowrap shrink-0">
              {summary.cardsInRound} {summary.cardsInRound === 1 ? 'carta' : 'carte'}
            </div>
            {chat && (
              <ChatToggleButton
                isOpen={chat.isOpen}
                unreadCount={chat.unreadCount}
                onToggle={chat.onToggle}
                buttonRef={chat.buttonRef}
              />
            )}
          </div>
        </div>

        <div className="p-3 sm:p-5">
          <div className="-mx-2 sm:-mx-3">
            <table className="w-full text-xs sm:text-sm border-separate border-spacing-0 table-auto">
              <thead>
                <tr className="text-[10px] sm:text-[11px] uppercase tracking-wider text-amber-100/75">
                  <th
                    scope="col"
                    className="text-left pb-2 sm:pb-2.5 pl-2.5 sm:pl-3 pr-1.5 sm:pr-3 font-semibold border-b border-white/10"
                  >
                    <span className="sm:hidden" aria-hidden="true">Gioc.</span>
                    <span className="sr-only sm:not-sr-only">Giocatore</span>
                  </th>
                  <th
                    scope="col"
                    className="text-center pb-2 sm:pb-2.5 px-1.5 sm:px-3 font-semibold border-b border-white/10"
                  >
                    <span className="sm:hidden" aria-hidden="true">Dich.</span>
                    <span className="sr-only sm:not-sr-only">Scommessa</span>
                  </th>
                  <th
                    scope="col"
                    className="text-center pb-2 sm:pb-2.5 px-1.5 sm:px-3 font-semibold border-b border-white/10"
                  >
                    Mani
                  </th>
                  <th
                    scope="col"
                    className="text-center pb-2 sm:pb-2.5 px-1.5 sm:px-3 font-semibold border-b border-white/10"
                  >
                    Scarto
                  </th>
                  <th
                    scope="col"
                    className="text-right pb-2 sm:pb-2.5 pl-1.5 sm:pl-3 pr-2.5 sm:pr-3 font-semibold border-b border-white/10"
                  >
                    <span className="sm:hidden text-rose-300" aria-hidden="true">♥</span>
                    <span className="sr-only sm:not-sr-only">Vite</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {summary.players.map((row, idx) => {
                  const isHuman = row.playerId === humanId;
                  const exact = row.livesLost === 0;
                  const isLast = idx === summary.players.length - 1;
                  const cellBg = isHuman ? 'bg-amber-400/12' : '';
                  const cellBorder = !isLast && !isHuman ? 'border-b border-white/5' : '';
                  return (
                    <tr key={row.playerId}>
                      <td
                        className={`py-2 sm:py-2.5 pl-2.5 sm:pl-3 pr-1.5 sm:pr-3 font-semibold first:rounded-l-lg ${cellBg} ${cellBorder}`}
                      >
                        <span className="flex items-center gap-1 sm:gap-1.5 min-w-0">
                          <span
                            className={`truncate max-w-[85px] sm:max-w-none ${
                              isHuman ? 'text-amber-200' : 'text-white'
                            }`}
                          >
                            {row.name}
                          </span>
                          {exact && (
                            <>
                              <CheckCircle2
                                aria-hidden="true"
                                className="w-3 h-3 sm:w-3.5 sm:h-3.5 text-emerald-400 shrink-0"
                              />
                              <span className="sr-only">scommessa esatta</span>
                            </>
                          )}
                          {row.eliminatedNow && (
                            <span className="inline-flex items-center gap-0.5 px-1 sm:px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-200 text-[9px] sm:text-[10px] font-bold shrink-0">
                              <Skull aria-hidden="true" className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                              <span aria-hidden="true">KO</span>
                              <span className="sr-only">Eliminato</span>
                            </span>
                          )}
                        </span>
                      </td>
                      <td
                        className={`py-2 sm:py-2.5 px-1.5 sm:px-3 text-center font-mono tabular-nums text-amber-100/90 ${cellBg} ${cellBorder}`}
                      >
                        {row.bid}
                      </td>
                      <td
                        className={`py-2 sm:py-2.5 px-1.5 sm:px-3 text-center font-mono tabular-nums text-amber-100/90 ${cellBg} ${cellBorder}`}
                      >
                        {row.tricksWon}
                      </td>
                      <td
                        className={`py-2 sm:py-2.5 px-1.5 sm:px-3 text-center font-bold tabular-nums ${cellBg} ${cellBorder}`}
                      >
                        {exact ? (
                          <span className="text-emerald-300">0</span>
                        ) : (
                          <span className="text-rose-300">-{row.livesLost}</span>
                        )}
                      </td>
                      <td
                        className={`py-2 sm:py-2.5 pl-1.5 sm:pl-3 pr-2.5 sm:pr-3 text-right font-bold tabular-nums last:rounded-r-lg ${cellBg} ${cellBorder}`}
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

          {onlineReady ? (
            <div className="mt-4 sm:mt-5 flex items-center gap-3">
              {onlineReady.timer && (
                <CountdownRing
                  deadlineMs={onlineReady.timer.deadlineMs}
                  totalMs={onlineReady.timer.totalMs}
                  clockOffsetMs={onlineReady.clockOffsetMs}
                  size="md"
                  urgentThresholdSec={5}
                  title="Avanzamento automatico fine manche"
                />
              )}
              {onlineReady.isSpectator ? (
                <div className="flex-1 flex items-center justify-center gap-2 py-2.5 sm:py-3 px-3 rounded-xl bg-sky-950/55 border border-sky-400/30 text-sky-100 font-bold text-xs sm:text-sm text-center">
                  In attesa dei giocatori ({onlineReady.readyCount}/{onlineReady.requiredCount})…
                </div>
              ) : (
                <button
                  type="button"
                  disabled={onlineReady.hasClickedReady || onlineReady.isActionPending}
                  onClick={() => {
                    if (onlineReady.hasClickedReady || onlineReady.isActionPending) return;
                    onContinue();
                  }}
                  className={`flex-1 flex items-center justify-center gap-2 py-2.5 sm:py-3 rounded-xl font-extrabold text-sm shadow-lg transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18] ${
                    onlineReady.hasClickedReady
                      ? 'bg-emerald-800/60 border border-emerald-400/35 text-emerald-100 cursor-default'
                      : 'bg-amber-400 hover:bg-amber-300 text-amber-950 cursor-pointer'
                  }`}
                >
                  {onlineReady.hasClickedReady ? (
                    <>
                      <Check aria-hidden="true" className="w-4 h-4 text-emerald-300" />
                      Pronto · In attesa ({onlineReady.readyCount}/{onlineReady.requiredCount})
                    </>
                  ) : (
                    <>
                      Pronto ({onlineReady.readyCount}/{onlineReady.requiredCount})
                      <ArrowRight aria-hidden="true" className="w-4 h-4" />
                    </>
                  )}
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onContinue}
              className="mt-4 sm:mt-5 w-full flex items-center justify-center gap-2 py-2.5 sm:py-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 font-extrabold text-sm shadow-lg transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e1e18]"
            >
              Continua
              <ArrowRight aria-hidden="true" className="w-4 h-4" />
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
}
