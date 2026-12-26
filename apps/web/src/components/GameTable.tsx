import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  BookOpen,
  Eye,
  EyeOff,
  Heart,
  Repeat2,
  Skull,
  Sparkles,
  X,
} from 'lucide-react';
import {
  isAceOfDenari,
  type AceChoice,
  type Card,
  type CardId,
  type EndConditionMode,
  type PlayerView,
  type PlayerViewEntry,
} from '@scommessata/engine';
import { PlayingCard } from './PlayingCard';

interface GameTableProps {
  view: PlayerView;
  humanId: string;
  skipToastMessage: string | null;
  isModalOpen: boolean;
  onDismissSkipToast: () => void;
  onSubmitBid: (bid: number) => void;
  onPlayCard: (cardId: CardId, aceChoice?: AceChoice) => void;
  onChooseBlindAce: (aceChoice: AceChoice) => void;
  onAdvanceAfterTrick: () => void;
  onOpenRules: () => void;
  onExit: () => void;
}

const END_MODE_LABELS: Record<EndConditionMode, string> = {
  first_out: 'Primo eliminato',
  fixed_cycles: 'Giri fissi',
  last_standing: 'Ultimo in piedi',
};

interface SeatAnchor {
  x: number; // percentage 0..100
  y: number; // percentage 0..100
}

/**
 * Clockwise seat coordinates around the oval table perimeter
 * (human sits at bottom center: { x: 50, y: 98 }).
 * Order: left -> upper-left -> top -> upper-right -> right.
 */
const OPPONENT_LAYOUTS: Record<number, SeatAnchor[]> = {
  1: [{ x: 50, y: 6 }],
  2: [
    { x: 20, y: 12 },
    { x: 80, y: 12 },
  ],
  3: [
    { x: 8, y: 48 },
    { x: 50, y: 6 },
    { x: 92, y: 48 },
  ],
  4: [
    { x: 8, y: 54 },
    { x: 27, y: 9 },
    { x: 73, y: 9 },
    { x: 92, y: 54 },
  ],
  5: [
    { x: 8, y: 58 },
    { x: 18, y: 15 },
    { x: 50, y: 5 },
    { x: 82, y: 15 },
    { x: 92, y: 58 },
  ],
  6: [
    { x: 8, y: 63 },
    { x: 12, y: 21 },
    { x: 35, y: 6 },
    { x: 65, y: 6 },
    { x: 88, y: 21 },
    { x: 92, y: 63 },
  ],
  7: [
    { x: 8, y: 65 },
    { x: 11, y: 26 },
    { x: 29, y: 7 },
    { x: 50, y: 4 },
    { x: 71, y: 7 },
    { x: 89, y: 26 },
    { x: 92, y: 65 },
  ],
};

/** Deterministic micro-rotation in [-4°, +4°] for physical card placement feel. */
function getDeterministicRotation(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return (Math.abs(hash) % 9) - 4;
}

function getClockwiseFirstActiveId(view: PlayerView): string | null {
  const sorted = [...view.players].sort((a, b) => a.seatIndex - b.seatIndex);
  const startIdx = sorted.findIndex((p) => p.seatIndex === view.dealerSeatIndex);
  if (startIdx === -1) return null;
  for (let offset = 1; offset <= sorted.length; offset += 1) {
    const candidate = sorted[(startIdx + offset) % sorted.length];
    if (!candidate.eliminated) return candidate.id;
  }
  return null;
}

function ThinkingDots() {
  return (
    <span className="inline-flex items-center gap-0.5" aria-label="Sta pensando">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="w-1 h-1 rounded-full bg-amber-300"
          animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
          transition={{ duration: 0.9, repeat: Infinity, delay: i * 0.18 }}
        />
      ))}
    </span>
  );
}

function OpponentSeat({
  player,
  isDealer,
  isFirstOfHand,
  isActiveTurn,
  isTrickWinner,
  isBlindRound,
  isSpectator,
  dense,
}: {
  player: PlayerViewEntry;
  isDealer: boolean;
  isFirstOfHand: boolean;
  isActiveTurn: boolean;
  isTrickWinner: boolean;
  isBlindRound: boolean;
  isSpectator: boolean;
  dense: boolean;
}) {
  const showOpenCards = isBlindRound || isSpectator;
  const miniCardLimit = Math.min(player.cardCount, 5);

  return (
    <div
      className={`relative flex flex-col items-center gap-1 rounded-2xl border backdrop-blur-md transition-all ${
        dense
          ? 'px-1.5 py-1 sm:px-2.5 sm:py-1.5 min-w-[66px] sm:min-w-[90px] max-w-[84px] sm:max-w-[116px]'
          : 'px-2 py-1.5 sm:px-3 sm:py-2 min-w-[78px] sm:min-w-[104px] max-w-[104px] sm:max-w-[132px]'
      } ${
        player.eliminated
          ? 'bg-black/45 border-white/10 opacity-50'
          : isTrickWinner
            ? 'bg-amber-950/85 border-amber-300 ring-2 ring-amber-300/80 shadow-[0_0_24px_rgba(251,191,36,0.55)]'
            : isActiveTurn
              ? 'bg-[#103025]/92 border-amber-300 ring-2 ring-amber-300/85 shadow-[0_0_22px_rgba(251,191,36,0.48)] scale-[1.04]'
              : 'bg-[#0b1b15]/88 border-amber-200/20 shadow-[0_8px_18px_rgba(0,0,0,0.45)]'
      }`}
    >
      {/* Dealer Chip (M) */}
      {isDealer && (
        <span
          title="Mazziere"
          className="absolute -top-2 -right-2 z-10 w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-gradient-to-b from-amber-200 to-amber-500 text-amber-950 font-black text-[9px] sm:text-[10px] flex items-center justify-center shadow border border-amber-100"
        >
          M
        </span>
      )}

      {/* First-of-hand badge (1°) */}
      {isFirstOfHand && !player.eliminated && (
        <span
          title="Primo di mano"
          className="absolute -top-2 -left-2 z-10 px-1 h-4 sm:h-5 rounded-full bg-emerald-700 text-amber-100 font-extrabold text-[8px] sm:text-[9px] flex items-center justify-center shadow border border-amber-200/40"
        >
          1°
        </span>
      )}

      {/* Name */}
      <p className="w-full text-center text-[10px] sm:text-xs font-bold text-amber-50 truncate leading-tight">
        {player.name}
      </p>

      {/* Lives + Tricks/Bid */}
      <div className="flex items-center justify-center gap-1 sm:gap-1.5 text-[9px] sm:text-[11px] font-bold leading-none">
        {player.eliminated ? (
          <span className="inline-flex items-center gap-0.5 text-rose-300">
            <Skull className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            KO
          </span>
        ) : (
          <>
            <span className="inline-flex items-center gap-0.5 text-rose-300 tabular-nums">
              <Heart className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-current" />
              {player.lives}
            </span>
            <span className="text-amber-100/25">|</span>
            <span className="text-amber-200 tabular-nums" title="Prese / Scommessa">
              {player.tricksWon}/{player.bid ?? '–'}
            </span>
          </>
        )}
      </div>

      {/* Thinking indicator for active bot */}
      {isActiveTurn && player.isBot && !player.eliminated && (
        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-amber-400/15 border border-amber-300/35">
          <ThinkingDots />
          <span className="hidden sm:inline text-[9px] font-semibold text-amber-200 leading-none">
            Pensa…
          </span>
        </div>
      )}

      {/* Cards preview */}
      {!player.eliminated && player.cardCount > 0 && (
        <div className="flex items-center justify-center -space-x-2.5 sm:-space-x-2 pt-0.5">
          {showOpenCards
            ? player.visibleHand.slice(0, miniCardLimit).map((card, i) => (
                <PlayingCard
                  key={card ? card.id : `hidden_${player.id}_${i}`}
                  card={card}
                  faceDown={card === null}
                  size={isBlindRound ? 'opp-blind' : 'opp-mini'}
                />
              ))
            : Array.from({ length: miniCardLimit }, (_, i) => (
                <PlayingCard
                  key={`back_${player.id}_${i}`}
                  card={null}
                  faceDown
                  size="opp-mini"
                />
              ))}
        </div>
      )}
    </div>
  );
}

/** Subtle etched clockwise flow ring inside the oval felt. */
function ClockwiseWatermark() {
  return (
    <svg
      viewBox="0 0 260 150"
      className="pointer-events-none absolute inset-0 w-full h-full opacity-[0.13]"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M 48 118 A 96 58 0 0 1 124 18"
        stroke="#e8c274"
        strokeWidth="1.5"
        strokeDasharray="4 6"
      />
      <path d="M 118 14 L 126 18 L 119 23" stroke="#e8c274" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />

      <path
        d="M 136 18 A 96 58 0 0 1 212 118"
        stroke="#e8c274"
        strokeWidth="1.5"
        strokeDasharray="4 6"
      />
      <path d="M 207 113 L 213 119 L 216 111" stroke="#e8c274" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function GameTable({
  view,
  humanId,
  skipToastMessage,
  isModalOpen,
  onDismissSkipToast,
  onSubmitBid,
  onPlayCard,
  onChooseBlindAce,
  onAdvanceAfterTrick,
  onOpenRules,
  onExit,
}: GameTableProps) {
  const [selectedAceCardId, setSelectedAceCardId] = useState<CardId | null>(null);

  const humanPlayer = view.players.find((p) => p.id === humanId)!;
  const dealer = view.players.find((p) => p.seatIndex === view.dealerSeatIndex);
  const isHumanDealer = humanPlayer.seatIndex === view.dealerSeatIndex;
  const isHumanBidding = view.phase === 'BIDDING' && view.turnPlayerId === humanId;
  const isHumanPlaying = view.phase === 'PLAYING_TRICK' && view.turnPlayerId === humanId;
  const isHumanBlindAce =
    view.phase === 'BLIND_ACE_CHOICE' && view.blindAcePlayerId === humanId;

  const activeTurnPlayer = view.players.find((p) => p.id === view.turnPlayerId);
  const blindAcePlayer = view.players.find((p) => p.id === view.blindAcePlayerId);
  const trickWinnerPlayer = view.players.find((p) => p.id === view.trickWinnerId);

  const firstOfHandId = useMemo(() => {
    if (view.phase === 'PLAYING_TRICK' || view.phase === 'TRICK_RESULT') {
      return view.trickLeaderId;
    }
    return getClockwiseFirstActiveId(view);
  }, [view]);

  // Opponents ordered clockwise starting right after human seat
  const orderedOpponents = useMemo(() => {
    const others = view.players.filter((p) => p.id !== humanId);
    return others.sort((a, b) => {
      const da = (a.seatIndex - humanPlayer.seatIndex + view.players.length) % view.players.length;
      const db = (b.seatIndex - humanPlayer.seatIndex + view.players.length) % view.players.length;
      return da - db;
    });
  }, [view.players, humanId, humanPlayer.seatIndex]);

  const opponentAnchors = OPPONENT_LAYOUTS[orderedOpponents.length] ?? OPPONENT_LAYOUTS[3];

  // Normalized directional vector (dx, dy) from table center (50, 50) to each player
  const playerDirectionMap = useMemo(() => {
    const map = new Map<string, { dx: number; dy: number }>();
    map.set(humanId, { dx: 0, dy: 1 });
    orderedOpponents.forEach((opp, idx) => {
      const anchor = opponentAnchors[idx];
      const vx = anchor.x - 50;
      const vy = anchor.y - 50;
      const len = Math.hypot(vx, vy) || 1;
      map.set(opp.id, { dx: vx / len, dy: vy / len });
    });
    return map;
  }, [humanId, orderedOpponents, opponentAnchors]);

  // Reset inline Ace picker whenever turn/phase changes
  useEffect(() => {
    if (!isHumanPlaying) {
      setSelectedAceCardId(null);
    }
  }, [isHumanPlaying, view.trickNumber, view.roundNumber]);

  // Spacebar advances manual TRICK_RESULT pause
  useEffect(() => {
    if (view.phase !== 'TRICK_RESULT' || isModalOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      if ((e.code === 'Space' || e.key === ' ') && !e.repeat) {
        e.preventDefault();
        onAdvanceAfterTrick();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view.phase, isModalOpen, onAdvanceAfterTrick]);

  const handleHandCardClick = (card: Card) => {
    if (!isHumanPlaying) return;
    if (isAceOfDenari(card)) {
      setSelectedAceCardId((prev) => (prev === card.id ? null : card.id));
      return;
    }
    setSelectedAceCardId(null);
    onPlayCard(card.id);
  };

  const handlePlayAceChoice = (cardId: CardId, choice: AceChoice) => {
    setSelectedAceCardId(null);
    onPlayCard(cardId, choice);
  };

  const sumOtherBids = view.players
    .filter((p) => !p.eliminated && p.id !== humanId && p.bid !== null)
    .reduce((acc, p) => acc + (p.bid ?? 0), 0);

  let statusText = '';
  if (view.phase === 'DEALING') {
    statusText = view.isBlindRound
      ? 'Distribuzione mano alla cieca…'
      : `Distribuzione ${view.cardsInRound} carte…`;
  } else if (view.phase === 'BIDDING' && !isHumanBidding) {
    statusText = `Scommessa di ${activeTurnPlayer?.name ?? '…'}`;
  } else if (view.phase === 'PLAYING_TRICK') {
    statusText = isHumanPlaying
      ? 'Tocca a te: gioca una carta'
      : `Turno di ${activeTurnPlayer?.name ?? '…'}`;
  } else if (view.phase === 'BLIND_REVEAL') {
    statusText = 'Rivelazione carte alla cieca!';
  } else if (view.phase === 'BLIND_ACE_CHOICE' && !isHumanBlindAce) {
    statusText = `${blindAcePlayer?.name ?? '…'} sceglie l’Asso di Denari…`;
  }

  const blindOwnCard =
    view.isBlindRound && humanPlayer.cardCount > 0 ? humanPlayer.visibleHand[0] : null;
  const blindOwnFaceDown =
    view.isBlindRound &&
    humanPlayer.cardCount > 0 &&
    (view.phase === 'DEALING' || view.phase === 'BIDDING') &&
    !view.isSpectator;

  const isDenseTable = orderedOpponents.length >= 5;
  const spreadX = view.currentTrick.length >= 6 ? 34 : 30;
  const spreadY = view.currentTrick.length >= 6 ? 27 : 24;

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col justify-between px-2 sm:px-5 py-1.5 sm:py-2.5 max-w-[1360px] mx-auto select-none">
      {/* Compact Top HUD */}
      <header className="shrink-0 flex items-center justify-between gap-2 h-9 sm:h-10">
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={onExit}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-black/30 hover:bg-white/10 border border-amber-200/18 text-[11px] sm:text-xs font-semibold text-amber-100 transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Menu</span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-xl bg-black/35 border border-amber-200/15 text-[11px] sm:text-xs whitespace-nowrap">
            <span className="font-bold text-amber-300">G{view.cycleNumber}</span>
            <span className="text-amber-100/25">·</span>
            <span className="font-semibold text-amber-50">M{view.roundNumber}</span>
            <span className="text-amber-100/25">·</span>
            <span className="text-emerald-200 font-bold">
              {view.cardsInRound} {view.cardsInRound === 1 ? 'carta' : 'carte'}
            </span>
            {view.isBlindRound && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/30 text-[9px] sm:text-[10px] font-bold">
                <EyeOff className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                Cieca
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/28 border border-amber-200/12 text-[11px] text-amber-100/75">
            {END_MODE_LABELS[view.config.endMode]}
            {view.config.endMode === 'fixed_cycles' ? ` (${view.config.fixedCyclesCount})` : ''}
            {dealer && (
              <>
                <span className="text-amber-100/25">·</span>
                <span>
                  Mazziere: <strong className="text-amber-200">{dealer.name}</strong>
                </span>
              </>
            )}
          </span>
          <button
            type="button"
            onClick={onOpenRules}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-black/30 hover:bg-white/10 border border-amber-200/18 text-[11px] sm:text-xs font-semibold text-amber-100 transition cursor-pointer"
            aria-label="Regole rapide"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline">Regole</span>
          </button>
        </div>
      </header>

      {/* Floating 5-player Dealer Skip Toast */}
      <AnimatePresence>
        {skipToastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -14 }}
            className="fixed top-12 left-1/2 -translate-x-1/2 z-40 max-w-md w-[92vw] flex items-center gap-2.5 px-4 py-2 rounded-2xl bg-[#10261e]/95 border border-amber-400/50 text-amber-100 shadow-2xl backdrop-blur-md"
          >
            <Repeat2 className="w-4 h-4 text-amber-300 shrink-0" />
            <p className="text-xs font-semibold leading-snug flex-1">{skipToastMessage}</p>
            <button
              type="button"
              onClick={onDismissSkipToast}
              className="p-1 rounded-lg hover:bg-white/10 text-amber-200/70 hover:text-white transition"
              aria-label="Chiudi avviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Spectator Badge (last_standing) */}
      {view.isSpectator && (
        <div className="fixed top-12 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-950/90 border border-sky-400/40 text-sky-100 text-[11px] font-semibold shadow-lg">
          <Eye className="w-3.5 h-3.5 text-sky-300" />
          Modalità spettatore · Carte scoperte
        </div>
      )}

      {/* Oval Table Stage — Circular Clockwise Layout */}
      <main className="relative flex-1 min-h-0 flex items-center justify-center my-0.5 sm:my-1">
        {/* Oval Wooden-Bezel Table */}
        <div
          className={`table-wood-rail relative w-[86%] sm:w-[78%] md:w-[74%] h-[78%] sm:h-[82%] max-w-[840px] max-h-[440px] rounded-[3.2rem] sm:rounded-[999px] transition-shadow ${
            view.phase === 'TRICK_RESULT' ? 'cursor-pointer' : ''
          }`}
          onClick={view.phase === 'TRICK_RESULT' ? onAdvanceAfterTrick : undefined}
        >
          <div className="table-felt-surface w-full h-full rounded-[2.6rem] sm:rounded-[999px] flex items-center justify-center">
            {/* Inner Brass Inlay Line */}
            <div className="pointer-events-none absolute inset-3 sm:inset-5 rounded-[2.1rem] sm:rounded-[999px] table-inlay-ring" />

            {/* Subtle Clockwise Direction Watermark */}
            <ClockwiseWatermark />

            {/* Center Content Layer */}
            <div className="relative z-10 w-full h-full flex items-center justify-center">
              {/* Phase Status Pill (top of felt) */}
              {statusText && !isHumanBidding && !isHumanBlindAce && (
                <div className="absolute top-3 sm:top-5 left-1/2 -translate-x-1/2 z-20 px-3 py-1 rounded-full bg-black/40 border border-amber-200/20 text-[11px] sm:text-xs font-semibold text-amber-100 whitespace-nowrap shadow">
                  {statusText}
                </div>
              )}

              {/* Bidding Overlay Directly Inside Empty Center of Felt */}
              <AnimatePresence>
                {isHumanBidding && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    className="relative z-20 w-[92%] max-w-[400px] rounded-2xl bg-[#0a1c15]/92 border border-amber-300/45 px-3.5 py-3 sm:px-5 sm:py-4 shadow-[0_14px_38px_rgba(0,0,0,0.62)] backdrop-blur-md text-center space-y-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <p className="font-display text-base sm:text-lg font-bold text-amber-100 leading-tight">
                      Quante prese pensi di fare?
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
                      {Array.from({ length: view.cardsInRound + 1 }, (_, bid) => {
                        const forbidden = view.forbiddenBid === bid;
                        return (
                          <button
                            key={bid}
                            type="button"
                            disabled={forbidden}
                            onClick={() => onSubmitBid(bid)}
                            title={
                              forbidden
                                ? `Vietato per il mazziere: somma ${sumOtherBids} + ${bid} = ${view.cardsInRound}`
                                : `Dichiara ${bid}`
                            }
                            className={`w-10 h-10 sm:w-11 sm:h-11 rounded-xl font-extrabold text-sm sm:text-base transition border ${
                              forbidden
                                ? 'bg-rose-950/60 border-rose-400/40 text-rose-300/60 line-through cursor-not-allowed'
                                : 'bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 border-amber-100/70 text-amber-950 shadow-md cursor-pointer'
                            }`}
                          >
                            {bid}
                          </button>
                        );
                      })}
                    </div>
                    {isHumanDealer && view.forbiddenBid !== null && (
                      <p className="inline-flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-semibold text-rose-300 leading-tight">
                        <Ban className="w-3 h-3 shrink-0" />
                        Vincolo mazziere: <strong>{view.forbiddenBid}</strong> vietato ({sumOtherBids} + {view.forbiddenBid} = {view.cardsInRound})
                      </p>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Blind Ace Choice Overlay Centered on Felt */}
              <AnimatePresence>
                {isHumanBlindAce && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    className="relative z-20 w-[92%] max-w-[360px] rounded-2xl bg-[#0a1c15]/95 border border-amber-300/60 p-3.5 sm:p-4 shadow-2xl text-center space-y-2.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-center gap-1.5 text-amber-300 font-display font-bold text-sm sm:text-base">
                      <Sparkles className="w-4 h-4 shrink-0" />
                      Asso di Denari alla cieca
                    </div>
                    <p className="text-[11px] sm:text-xs text-amber-100/80">
                      Scommessa: <strong>{humanPlayer.bid}</strong> · Scegli il valore:
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => onChooseBlindAce('HIGH')}
                        className="py-2 px-2.5 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-black text-xs sm:text-sm shadow-[0_0_20px_rgba(245,158,11,0.42)] transition cursor-pointer"
                      >
                        Massima (+)
                        <span className="block text-[9px] sm:text-[10px] font-bold opacity-80">
                          41 · Vince su tutto
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onChooseBlindAce('LOW')}
                        className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-500/70 font-black text-xs sm:text-sm transition cursor-pointer"
                      >
                        Minima (−)
                        <span className="block text-[9px] sm:text-[10px] font-bold opacity-75">
                          0 · Perde con tutto
                        </span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Empty trick subtle round marker */}
              {!isHumanBidding && !isHumanBlindAce && view.currentTrick.length === 0 && (
                <span className="text-[11px] sm:text-xs font-semibold uppercase tracking-[0.2em] text-amber-200/25 pointer-events-none">
                  {view.cardsInRound > 1
                    ? `Presa ${Math.max(1, view.trickNumber)} / ${view.cardsInRound}`
                    : 'Manche alla cieca'}
                </span>
              )}

              {/* Spatially Oriented Played Cards */}
              <AnimatePresence>
                {view.currentTrick.map((played) => {
                  const owner = view.players.find((p) => p.id === played.playerId);
                  const dir = playerDirectionMap.get(played.playerId) ?? { dx: 0, dy: 0 };
                  const isWinner =
                    view.phase === 'TRICK_RESULT' && view.trickWinnerId === played.playerId;
                  const rotation = getDeterministicRotation(
                    `${played.playerId}_${played.card.id}_${view.trickNumber}`,
                  );
                  const targetLeft = 50 + dir.dx * spreadX;
                  const targetTop = 50 + dir.dy * spreadY;

                  return (
                    <motion.div
                      key={`${played.playerId}_${played.card.id}`}
                      style={{
                        position: 'absolute',
                        left: `${targetLeft}%`,
                        top: `${targetTop}%`,
                        zIndex: isWinner ? 25 : 12,
                      }}
                      initial={{
                        opacity: 0,
                        x: `calc(-50% + ${Math.round(dir.dx * 85)}px)`,
                        y: `calc(-50% + ${Math.round(dir.dy * 65)}px)`,
                        scale: 0.65,
                        rotate: rotation * 2,
                      }}
                      animate={{
                        opacity: 1,
                        x: '-50%',
                        y: isWinner ? 'calc(-50% - 6px)' : '-50%',
                        scale: isWinner ? 1.1 : 1,
                        rotate: rotation,
                      }}
                      exit={{ opacity: 0, scale: 0.7 }}
                      transition={{ type: 'spring', stiffness: 250, damping: 22 }}
                      className="flex flex-col items-center gap-0.5 pointer-events-none"
                    >
                      <PlayingCard
                        card={played.card}
                        size="trick"
                        aceChoice={played.aceChoice}
                        highlightWinner={isWinner}
                      />
                      <span
                        className={`text-[9px] sm:text-[10px] font-bold px-1.5 py-0.5 rounded-full truncate max-w-[74px] shadow ${
                          isWinner
                            ? 'bg-amber-400 text-amber-950 border border-amber-100'
                            : 'bg-black/60 text-amber-50/90 border border-white/10'
                        }`}
                      >
                        {owner?.id === humanId ? 'Tu' : (owner?.name ?? '')}
                      </span>
                    </motion.div>
                  );
                })}
              </AnimatePresence>

              {/* Manual TRICK_RESULT Continue Banner */}
              <AnimatePresence>
                {view.phase === 'TRICK_RESULT' && trickWinnerPlayer && (
                  <motion.button
                    type="button"
                    initial={{ opacity: 0, y: 12, scale: 0.95 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: 10 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onAdvanceAfterTrick();
                    }}
                    className="absolute bottom-2.5 sm:bottom-4 left-1/2 -translate-x-1/2 z-30 flex items-center gap-2 px-3.5 sm:px-5 py-2 rounded-full bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-extrabold text-[11px] sm:text-xs shadow-[0_8px_28px_rgba(0,0,0,0.6),0_0_22px_rgba(251,191,36,0.45)] border border-amber-100 whitespace-nowrap cursor-pointer"
                  >
                    <span className="hidden sm:inline">
                      {trickWinnerPlayer.name} vince la presa · Clicca qui o premi Spazio per continuare
                    </span>
                    <span className="sm:hidden">
                      {trickWinnerPlayer.name} vince · Tocca o premi Spazio
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </motion.button>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* Opponents Positioned Around Oval Perimeter (Clockwise) */}
        {orderedOpponents.map((player, idx) => {
          const anchor = opponentAnchors[idx];
          return (
            <div
              key={player.id}
              style={{
                position: 'absolute',
                left: `${anchor.x}%`,
                top: `${anchor.y}%`,
                transform: 'translate(-50%, -50%)',
                zIndex: view.turnPlayerId === player.id ? 26 : 18,
              }}
            >
              <OpponentSeat
                player={player}
                isDealer={player.seatIndex === view.dealerSeatIndex}
                isFirstOfHand={firstOfHandId === player.id}
                isActiveTurn={view.turnPlayerId === player.id}
                isTrickWinner={view.trickWinnerId === player.id}
                isBlindRound={view.isBlindRound}
                isSpectator={view.isSpectator}
                dense={isDenseTable}
              />
            </div>
          );
        })}
      </main>

      {/* Human Player Dock — STRICTLY overflow-visible, zero scrollbars */}
      <footer className="shrink-0 relative z-20 overflow-visible pt-1">
        <div
          className={`rounded-2xl bg-[#0c1b15]/92 border px-2.5 sm:px-4 py-1.5 sm:py-2 shadow-[0_-6px_28px_rgba(0,0,0,0.45)] flex flex-col items-center gap-1 sm:gap-1.5 overflow-visible transition-all ${
            isHumanBidding || isHumanPlaying || isHumanBlindAce
              ? 'border-amber-300/65 shadow-[0_0_24px_rgba(251,191,36,0.22)]'
              : 'border-amber-200/18'
          }`}
        >
          {/* Compact Info Strip */}
          <div className="w-full flex items-center justify-between gap-2 text-[11px] sm:text-xs">
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="font-extrabold text-amber-50 truncate">{humanPlayer.name}</span>
              {isHumanDealer && (
                <span
                  title="Mazziere"
                  className="px-1.5 py-0.5 rounded-full bg-amber-400 text-amber-950 font-black text-[9px] uppercase leading-none"
                >
                  M
                </span>
              )}
              {firstOfHandId === humanId && !humanPlayer.eliminated && (
                <span
                  title="Primo di mano"
                  className="px-1.5 py-0.5 rounded-full bg-emerald-700 text-amber-100 border border-amber-200/35 font-extrabold text-[9px] leading-none"
                >
                  1°
                </span>
              )}
              {(isHumanBidding || isHumanPlaying || isHumanBlindAce) && (
                <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-300/45 font-bold text-[10px] leading-none">
                  Il tuo turno
                </span>
              )}
            </div>
            <div className="flex items-center gap-2 sm:gap-3 font-bold shrink-0">
              <span className="inline-flex items-center gap-1 text-rose-300 tabular-nums">
                <Heart className="w-3.5 h-3.5 fill-current" />
                {humanPlayer.lives}
              </span>
              <span className="text-amber-100/25">|</span>
              <span className="text-amber-200 tabular-nums">
                {humanPlayer.tricksWon} / {humanPlayer.bid ?? '–'}
                <span className="hidden sm:inline font-medium text-amber-100/55 ml-1">
                  prese
                </span>
              </span>
            </div>
          </div>

          {/* Human Cards — ZERO Scrollbars, Responsive Fan Overlap */}
          {view.isBlindRound && humanPlayer.cardCount > 0 && !humanPlayer.eliminated ? (
            <div className="flex flex-col items-center gap-1 py-0.5 overflow-visible">
              <PlayingCard
                card={blindOwnCard}
                faceDown={blindOwnFaceDown}
                flip3D={blindOwnCard !== null}
                size="blind"
                aceChoice={
                  view.phase === 'TRICK_RESULT'
                    ? view.currentTrick.find((c) => c.playerId === humanId)?.aceChoice
                    : undefined
                }
              />
              <span className="text-[10px] font-medium text-amber-100/65">
                {blindOwnFaceDown
                  ? 'Coperta finché tutti non scommettono'
                  : 'Carta rivelata!'}
              </span>
            </div>
          ) : humanPlayer.visibleHand.length > 0 ? (
            <div className="relative w-full flex items-end justify-center pt-1.5 pb-0.5 overflow-visible">
              <div className="flex items-end justify-center -space-x-3 sm:-space-x-2 md:-space-x-1 overflow-visible">
                {humanPlayer.visibleHand.map((card, idx) => {
                  if (!card) {
                    return (
                      <PlayingCard
                        key={`human_hidden_${idx}`}
                        card={null}
                        faceDown
                        size="hand"
                      />
                    );
                  }
                  const total = humanPlayer.visibleHand.length;
                  const middle = (total - 1) / 2;
                  const offset = idx - middle;
                  const angle = offset * 3.5;
                  const liftY = Math.abs(offset) * 3.5;
                  const isSelectedAce = selectedAceCardId === card.id;
                  const isAce = isAceOfDenari(card);

                  return (
                    <motion.div
                      key={card.id}
                      layout
                      initial={{ opacity: 0, y: 20, scale: 0.92 }}
                      animate={{
                        opacity: 1,
                        y: isSelectedAce ? -12 : liftY,
                        rotate: isSelectedAce ? 0 : angle,
                        scale: isSelectedAce ? 1.05 : 1,
                        zIndex: isSelectedAce ? 35 : idx + 1,
                      }}
                      whileHover={
                        isHumanPlaying
                          ? { y: -14, rotate: 0, scale: 1.06, zIndex: 40 }
                          : undefined
                      }
                      transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                      className="relative overflow-visible"
                    >
                      {/* Inline Ace of Denari Choice Popover */}
                      <AnimatePresence>
                        {isAce && isSelectedAce && isHumanPlaying && (
                          <motion.div
                            initial={{ opacity: 0, y: 6, scale: 0.92 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 6, scale: 0.92 }}
                            className="absolute -top-[74px] left-1/2 -translate-x-1/2 z-50 flex flex-col gap-1 p-1.5 rounded-xl bg-[#0d221a]/96 border border-amber-300/75 shadow-2xl min-w-[120px]"
                          >
                            <button
                              type="button"
                              onClick={() => handlePlayAceChoice(card.id, 'HIGH')}
                              className="px-2.5 py-1.5 rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-black text-[11px] transition cursor-pointer whitespace-nowrap"
                            >
                              Massima (+)
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePlayAceChoice(card.id, 'LOW')}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-500/70 font-black text-[11px] transition cursor-pointer whitespace-nowrap"
                            >
                              Minima (−)
                            </button>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <PlayingCard
                        card={card}
                        size="hand"
                        interactive={isHumanPlaying}
                        selected={isSelectedAce}
                        onClick={() => handleHandCardClick(card)}
                      />
                    </motion.div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="py-3 text-xs text-amber-100/50 font-medium">
              {humanPlayer.eliminated
                ? 'Sei stato eliminato in questa partita.'
                : 'Nessuna carta rimasta in mano.'}
            </div>
          )}
        </div>
      </footer>
    </div>
  );
}
