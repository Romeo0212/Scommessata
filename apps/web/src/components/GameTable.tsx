import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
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
  onDismissSkipToast: () => void;
  onSubmitBid: (bid: number) => void;
  onPlayCard: (cardId: CardId, aceChoice?: AceChoice) => void;
  onChooseBlindAce: (aceChoice: AceChoice) => void;
  onOpenRules: () => void;
  onExit: () => void;
}

const END_MODE_LABELS: Record<EndConditionMode, string> = {
  first_out: 'Primo eliminato',
  fixed_cycles: 'Giri fissi',
  last_standing: 'Ultimo in piedi',
};

/** Deterministic micro-rotation in [-4°, +4°] for physical card placement feel. */
function getDeterministicRotation(seed: string): number {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const normalized = (Math.abs(hash) % 9) - 4;
  return normalized;
}

function OpponentSeat({
  player,
  isDealer,
  isActiveTurn,
  isTrickWinner,
  isBlindRound,
  isSpectator,
}: {
  player: PlayerViewEntry;
  isDealer: boolean;
  isActiveTurn: boolean;
  isTrickWinner: boolean;
  isBlindRound: boolean;
  isSpectator: boolean;
}) {
  const showOpenCards = isBlindRound || isSpectator;
  const miniCardLimit = Math.min(player.cardCount, 5);

  return (
    <div
      className={`relative flex flex-col items-center gap-1.5 rounded-2xl px-2.5 py-2 border backdrop-blur-sm transition-all min-w-[92px] max-w-[132px] sm:min-w-[108px] ${
        player.eliminated
          ? 'bg-black/45 border-white/10 opacity-55'
          : isTrickWinner
            ? 'bg-amber-400/20 border-amber-300 shadow-[0_0_20px_rgba(251,191,36,0.45)]'
            : isActiveTurn
              ? 'bg-emerald-800/75 border-amber-300/80 shadow-[0_0_16px_rgba(251,191,36,0.3)]'
              : 'bg-[#081a15]/80 border-white/15'
      }`}
    >
      {/* Dealer Chip */}
      {isDealer && (
        <span
          title="Mazziere"
          className="absolute -top-2.5 -right-2 w-5 h-5 rounded-full bg-amber-400 text-amber-950 font-black text-[10px] flex items-center justify-center shadow border border-amber-100"
        >
          M
        </span>
      )}

      {/* Name */}
      <div className="w-full text-center">
        <p className="text-[11px] sm:text-xs font-bold text-white truncate leading-tight">
          {player.name}
        </p>
      </div>

      {/* Lives + Tricks/Bid */}
      <div className="flex items-center justify-center gap-1.5 text-[10px] sm:text-[11px] font-bold">
        {player.eliminated ? (
          <span className="inline-flex items-center gap-0.5 text-rose-300">
            <Skull className="w-3 h-3" />
            KO
          </span>
        ) : (
          <>
            <span className="inline-flex items-center gap-0.5 text-rose-300 tabular-nums">
              <Heart className="w-3 h-3 fill-current" />
              {player.lives}
            </span>
            <span className="text-white/25">|</span>
            <span className="text-amber-200 tabular-nums" title="Prese / Scommessa">
              {player.tricksWon}/{player.bid ?? '–'}
            </span>
          </>
        )}
      </div>

      {/* Cards Preview */}
      {!player.eliminated && player.cardCount > 0 && (
        <div className="flex items-center justify-center -space-x-4 pt-0.5">
          {showOpenCards
            ? player.visibleHand.slice(0, miniCardLimit).map((card, i) => (
                <PlayingCard
                  key={card ? card.id : `hidden_${player.id}_${i}`}
                  card={card}
                  faceDown={card === null}
                  size={isBlindRound ? 'sm' : 'xs'}
                />
              ))
            : Array.from({ length: miniCardLimit }, (_, i) => (
                <PlayingCard
                  key={`back_${player.id}_${i}`}
                  card={null}
                  faceDown
                  size="xs"
                />
              ))}
        </div>
      )}
    </div>
  );
}

export function GameTable({
  view,
  humanId,
  skipToastMessage,
  onDismissSkipToast,
  onSubmitBid,
  onPlayCard,
  onChooseBlindAce,
  onOpenRules,
  onExit,
}: GameTableProps) {
  const [selectedAceCardId, setSelectedAceCardId] = useState<CardId | null>(null);

  const humanPlayer = view.players.find((p) => p.id === humanId)!;
  const opponents = view.players.filter((p) => p.id !== humanId);
  const dealer = view.players.find((p) => p.seatIndex === view.dealerSeatIndex);
  const isHumanDealer = humanPlayer.seatIndex === view.dealerSeatIndex;
  const isHumanBidding = view.phase === 'BIDDING' && view.turnPlayerId === humanId;
  const isHumanPlaying = view.phase === 'PLAYING_TRICK' && view.turnPlayerId === humanId;
  const isHumanBlindAce =
    view.phase === 'BLIND_ACE_CHOICE' && view.blindAcePlayerId === humanId;

  const activeTurnPlayer = view.players.find((p) => p.id === view.turnPlayerId);
  const blindAcePlayer = view.players.find((p) => p.id === view.blindAcePlayerId);
  const trickWinnerPlayer = view.players.find((p) => p.id === view.trickWinnerId);

  // Order opponents clockwise starting after the human player
  const orderedOpponents = [...opponents].sort((a, b) => {
    const da = (a.seatIndex - humanPlayer.seatIndex + view.players.length) % view.players.length;
    const db = (b.seatIndex - humanPlayer.seatIndex + view.players.length) % view.players.length;
    return da - db;
  });

  // Reset inline Ace picker whenever turn/phase changes
  useEffect(() => {
    if (!isHumanPlaying) {
      setSelectedAceCardId(null);
    }
  }, [isHumanPlaying, view.trickNumber, view.roundNumber]);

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
      ? 'Distribuzione mano alla cieca (1 carta)...'
      : `Distribuzione ${view.cardsInRound} carte...`;
  } else if (view.phase === 'BIDDING') {
    statusText = isHumanBidding
      ? 'Tocca a te scommettere'
      : `Dichiarazione di ${activeTurnPlayer?.name ?? '...'}`;
  } else if (view.phase === 'PLAYING_TRICK') {
    statusText = isHumanPlaying
      ? 'Gioca una carta'
      : `Turno di ${activeTurnPlayer?.name ?? '...'}`;
  } else if (view.phase === 'BLIND_REVEAL') {
    statusText = 'Rivelazione carte alla cieca!';
  } else if (view.phase === 'BLIND_ACE_CHOICE') {
    statusText = isHumanBlindAce
      ? 'Hai l’Asso di Denari: scegli Massima o Minima!'
      : `${blindAcePlayer?.name ?? '...'} sta scegliendo l’Asso di Denari...`;
  } else if (view.phase === 'TRICK_RESULT') {
    statusText = `Presa vinta da ${trickWinnerPlayer?.name ?? ''}!`;
  }

  const blindOwnCard =
    view.isBlindRound && humanPlayer.cardCount > 0 ? humanPlayer.visibleHand[0] : null;
  const blindOwnFaceDown =
    view.isBlindRound &&
    humanPlayer.cardCount > 0 &&
    (view.phase === 'DEALING' || view.phase === 'BIDDING') &&
    !view.isSpectator;

  return (
    <div className="min-h-screen flex flex-col justify-between px-2.5 sm:px-5 py-2.5 sm:py-3.5 max-w-6xl mx-auto">
      {/* Top HUD Bar */}
      <header className="flex flex-wrap items-center justify-between gap-2 pb-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExit}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-amber-100 transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Menu</span>
          </button>
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl bg-black/35 border border-white/10 text-xs">
            <span className="font-bold text-amber-300">Giro {view.cycleNumber}</span>
            <span className="text-white/25">·</span>
            <span className="font-semibold text-white">Manche {view.roundNumber}</span>
            <span className="text-white/25">·</span>
            <span className="text-emerald-200 font-bold">
              {view.cardsInRound} {view.cardsInRound === 1 ? 'carta' : 'carte'}
            </span>
            {view.isBlindRound && (
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/30 text-[10px] font-bold">
                <EyeOff className="w-3 h-3" />
                Cieca
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-black/25 border border-white/10 text-[11px] text-amber-100/75">
            {END_MODE_LABELS[view.config.endMode]}
            {view.config.endMode === 'fixed_cycles' ? ` (${view.config.fixedCyclesCount})` : ''}
            {dealer && (
              <>
                <span className="text-white/25">·</span>
                <span>Mazziere: <strong className="text-amber-200">{dealer.name}</strong></span>
              </>
            )}
          </span>
          <button
            type="button"
            onClick={onOpenRules}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-semibold text-amber-100 transition cursor-pointer"
            aria-label="Regole rapide"
          >
            <BookOpen className="w-3.5 h-3.5 text-amber-300" />
            <span className="hidden sm:inline">Regole</span>
          </button>
        </div>
      </header>

      {/* Discreet 5-player Dealer Skip Toast */}
      <AnimatePresence>
        {skipToastMessage && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className="fixed top-14 left-1/2 -translate-x-1/2 z-40 max-w-md w-[92vw] flex items-center gap-2.5 px-4 py-2.5 rounded-2xl bg-[#102d25]/95 border border-amber-400/50 text-amber-100 shadow-2xl backdrop-blur-md"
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

      {/* Spectator banner in last_standing */}
      {view.isSpectator && (
        <div className="mb-2 flex items-center justify-center gap-2 px-4 py-2 rounded-xl bg-sky-500/15 border border-sky-400/30 text-sky-100 text-xs font-semibold">
          <Eye className="w-4 h-4 text-sky-300" />
          Modalità spettatore: vedi tutte le carte scoperte fino alla fine della partita.
        </div>
      )}

      {/* Main 2.5D Table Stage */}
      <main className="flex-1 flex flex-col justify-center gap-3 sm:gap-4 my-1">
        {/* Opponents Arc */}
        <div className="flex flex-wrap items-end justify-center gap-2 sm:gap-3.5 px-1">
          {orderedOpponents.map((player) => (
            <OpponentSeat
              key={player.id}
              player={player}
              isDealer={player.seatIndex === view.dealerSeatIndex}
              isActiveTurn={view.turnPlayerId === player.id}
              isTrickWinner={view.trickWinnerId === player.id}
              isBlindRound={view.isBlindRound}
              isSpectator={view.isSpectator}
            />
          ))}
        </div>

        {/* Felt Table Surface in 2.5D Perspective */}
        <div className="table-perspective-stage w-full">
          <div className="table-surface-25d felt-pattern relative rounded-[2.25rem] sm:rounded-[3.5rem] px-3 sm:px-8 py-6 sm:py-9 min-h-[210px] sm:min-h-[260px] flex flex-col items-center justify-center gap-4">
            {/* Status pill */}
            {statusText && (
              <div className="px-3.5 py-1 rounded-full bg-black/35 border border-white/15 text-xs font-bold tracking-wide text-amber-100 shadow-inner text-center">
                {statusText}
              </div>
            )}

            {/* Center Played Trick Area */}
            <div className="flex flex-wrap items-center justify-center gap-2.5 sm:gap-4 min-h-[118px] sm:min-h-[140px] w-full">
              <AnimatePresence mode="popLayout">
                {view.currentTrick.length > 0 ? (
                  view.currentTrick.map((played) => {
                    const owner = view.players.find((p) => p.id === played.playerId);
                    const isWinner =
                      view.phase === 'TRICK_RESULT' && view.trickWinnerId === played.playerId;
                    const rotation = getDeterministicRotation(
                      `${played.playerId}_${played.card.id}_${view.trickNumber}`,
                    );
                    return (
                      <motion.div
                        key={`${played.playerId}_${played.card.id}`}
                        initial={{ opacity: 0, scale: 0.65, y: 24, rotate: rotation * 2 }}
                        animate={{
                          opacity: 1,
                          scale: isWinner ? 1.07 : 1,
                          y: isWinner ? -6 : 0,
                          rotate: rotation,
                        }}
                        exit={{ opacity: 0, scale: 0.7, y: -16 }}
                        transition={{ type: 'spring', stiffness: 260, damping: 22 }}
                        className="flex flex-col items-center gap-1"
                      >
                        <PlayingCard
                          card={played.card}
                          size="md"
                          aceChoice={played.aceChoice}
                          highlightWinner={isWinner}
                        />
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full truncate max-w-[82px] ${
                            isWinner
                              ? 'bg-amber-400 text-amber-950'
                              : 'bg-black/45 text-amber-50/90'
                          }`}
                        >
                          {owner?.name ?? ''}
                        </span>
                      </motion.div>
                    );
                  })
                ) : (
                  <div className="text-[11px] font-semibold uppercase tracking-widest text-emerald-100/35">
                    {view.cardsInRound > 1
                      ? `Presa ${Math.max(1, view.trickNumber)} / ${view.cardsInRound}`
                      : 'Manche alla cieca'}
                  </div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>
      </main>

      {/* Human Controls & Hand Dock */}
      <footer className="relative pt-2 pb-1 space-y-2.5">
        {/* BLIND_ACE_CHOICE Prompt for Human */}
        <AnimatePresence>
          {isHumanBlindAce && (
            <motion.div
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.96 }}
              className="mx-auto max-w-md rounded-2xl bg-[#102922]/95 border border-amber-400/60 p-4 shadow-2xl text-center space-y-3"
            >
              <div className="flex items-center justify-center gap-2 text-amber-300 font-extrabold text-sm">
                <Sparkles className="w-4 h-4" />
                Hai pescato l’Asso di Denari alla cieca!
              </div>
              <p className="text-xs text-amber-100/80">
                La tua scommessa è <strong>{humanPlayer.bid}</strong>. Vuoi farlo valere come:
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onChooseBlindAce('HIGH')}
                  className="py-2.5 px-3 rounded-xl bg-amber-400 hover:bg-amber-300 text-amber-950 font-black text-sm shadow-[0_0_20px_rgba(245,158,11,0.4)] transition cursor-pointer"
                >
                  Massima (+)
                  <span className="block text-[10px] font-bold opacity-80">41 · Vince su tutto</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChooseBlindAce('LOW')}
                  className="py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-500/70 font-black text-sm transition cursor-pointer"
                >
                  Minima (-)
                  <span className="block text-[10px] font-bold opacity-75">0 · Perde con tutto</span>
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bidding Bar */}
        <AnimatePresence>
          {isHumanBidding && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              className="mx-auto max-w-xl rounded-2xl bg-[#0b211b]/95 border border-amber-400/40 px-4 py-3 shadow-2xl space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-amber-200">
                  Quante prese pensi di fare?
                </span>
                {isHumanDealer && view.forbiddenBid !== null && (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-300">
                    <Ban className="w-3.5 h-3.5" />
                    Mazziere: <strong>{view.forbiddenBid}</strong> vietato (somma {sumOtherBids} + {view.forbiddenBid} = {view.cardsInRound})
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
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
                          ? `Vietato per il mazziere: la somma totale sarebbe ${view.cardsInRound}`
                          : `Dichiara ${bid}`
                      }
                      className={`min-w-[46px] h-11 rounded-xl font-black text-base transition border ${
                        forbidden
                          ? 'bg-rose-950/50 border-rose-500/40 text-rose-300/60 line-through cursor-not-allowed'
                          : 'bg-amber-400 hover:bg-amber-300 border-amber-200 text-amber-950 shadow cursor-pointer'
                      }`}
                    >
                      {bid}
                    </button>
                  );
                })}
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Human Info Strip + Hand */}
        <div className="rounded-3xl bg-[#071914]/90 border border-white/10 px-3 sm:px-5 py-3 shadow-2xl flex flex-col items-center gap-3">
          {/* Info Strip */}
          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-extrabold text-white text-sm">{humanPlayer.name}</span>
              {isHumanDealer && (
                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-amber-950 font-black text-[10px] uppercase">
                  Mazziere
                </span>
              )}
              {(isHumanBidding || isHumanPlaying || isHumanBlindAce) && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/35 font-bold text-[10px]">
                  Il tuo turno
                </span>
              )}
            </div>
            <div className="flex items-center gap-3 font-bold">
              <span className="inline-flex items-center gap-1 text-rose-300 tabular-nums">
                <Heart className="w-4 h-4 fill-current" />
                {humanPlayer.lives} {Math.abs(humanPlayer.lives) === 1 ? 'vita' : 'vite'}
              </span>
              <span className="text-white/20">|</span>
              <span className="text-amber-200 tabular-nums">
                Prese: <strong>{humanPlayer.tricksWon}</strong> / Scommessa:{' '}
                <strong>{humanPlayer.bid ?? '–'}</strong>
              </span>
            </div>
          </div>

          {/* Human Cards */}
          {view.isBlindRound && humanPlayer.cardCount > 0 && !humanPlayer.eliminated ? (
            <div className="py-1 flex flex-col items-center gap-1.5">
              <PlayingCard
                card={blindOwnCard}
                faceDown={blindOwnFaceDown}
                flip3D={blindOwnCard !== null}
                size="lg"
                aceChoice={
                  view.phase === 'TRICK_RESULT'
                    ? view.currentTrick.find((c) => c.playerId === humanId)?.aceChoice
                    : undefined
                }
              />
              <span className="text-[11px] font-medium text-amber-100/70">
                {blindOwnFaceDown
                  ? 'La tua carta è coperta finché tutti non scommettono'
                  : 'Carta rivelata!'}
              </span>
            </div>
          ) : humanPlayer.visibleHand.length > 0 ? (
            <div className="relative flex items-end justify-center pt-3 pb-1 px-2 min-h-[146px] sm:min-h-[172px] w-full overflow-x-auto overflow-y-visible">
              <div className="flex items-end justify-center -space-x-3 sm:-space-x-2">
                {humanPlayer.visibleHand.map((card, idx) => {
                  if (!card) {
                    return (
                      <PlayingCard
                        key={`human_hidden_${idx}`}
                        card={null}
                        faceDown
                        size="md"
                      />
                    );
                  }
                  const total = humanPlayer.visibleHand.length;
                  const middle = (total - 1) / 2;
                  const offset = idx - middle;
                  const angle = offset * 4;
                  const liftY = Math.abs(offset) * 5;
                  const isSelectedAce = selectedAceCardId === card.id;
                  const isAce = isAceOfDenari(card);

                  return (
                    <motion.div
                      key={card.id}
                      layout
                      initial={{ opacity: 0, y: 26, scale: 0.9 }}
                      animate={{
                        opacity: 1,
                        y: isSelectedAce ? -14 : liftY,
                        rotate: isSelectedAce ? 0 : angle,
                        scale: isSelectedAce ? 1.05 : 1,
                        zIndex: isSelectedAce ? 30 : idx + 1,
                      }}
                      whileHover={
                        isHumanPlaying
                          ? { y: -16, rotate: 0, scale: 1.06, zIndex: 40 }
                          : undefined
                      }
                      transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                      className="relative"
                    >
                      {/* Inline Ace of Denari selector above the card */}
                      <AnimatePresence>
                        {isAce && isSelectedAce && isHumanPlaying && (
                          <motion.div
                            initial={{ opacity: 0, y: 8, scale: 0.9 }}
                            animate={{ opacity: 1, y: 0, scale: 1 }}
                            exit={{ opacity: 0, y: 8, scale: 0.9 }}
                            className="absolute -top-20 left-1/2 -translate-x-1/2 z-50 flex flex-col gap-1 p-1.5 rounded-xl bg-[#0d241e]/95 border border-amber-400/70 shadow-2xl min-w-[132px]"
                          >
                            <button
                              type="button"
                              onClick={() => handlePlayAceChoice(card.id, 'HIGH')}
                              className="px-2.5 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-amber-950 font-black text-xs transition cursor-pointer whitespace-nowrap"
                            >
                              Massima (+)
                            </button>
                            <button
                              type="button"
                              onClick={() => handlePlayAceChoice(card.id, 'LOW')}
                              className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-500/70 font-black text-xs transition cursor-pointer whitespace-nowrap"
                            >
                              Minima (-)
                            </button>
                          </motion.div>
                        )}
                      </AnimatePresence>

                      <PlayingCard
                        card={card}
                        size="lg"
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
            <div className="py-4 text-xs text-amber-100/50 font-medium">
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
