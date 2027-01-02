import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Ban,
  BookOpen,
  Bot,
  Eye,
  EyeOff,
  Heart,
  Repeat2,
  Skull,
  Sparkles,
  WifiOff,
  X,
} from 'lucide-react';
import {
  isAceOfDenari,
  type AceChoice,
  type Card,
  type CardId,
  type EndConditionMode,
  type NextHostChoice,
  type PlayerView,
  type PlayerViewEntry,
  type RoomMember,
  type RoomNotice,
  type TrickPauseMode,
} from '@scommessata/engine';
import { CountdownRing, type TimerWindow } from './CountdownRing';
import { HostTransferModal } from './HostTransferModal';
import { PlayingCard } from './PlayingCard';
import { ChatToggleButton, type RoomChatButtonControl } from './RoomChat';

export interface OnlineTableMeta {
  roomCode: string;
  isHost: boolean;
  isActionPending?: boolean;
  connectionStatus: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  membersById: Record<string, RoomMember>;
  trickPauseMode: TrickPauseMode;
  hasTurnTimer: boolean;
  clockOffsetMs: number;
  turnTimer: TimerWindow | null;
  trickTimer: TimerWindow | null;
  notice: RoomNotice | null;
  chat: RoomChatButtonControl;
  onDismissNotice: () => void;
  onReplaceDisconnectedWithBot: (playerId: string) => void;
}

interface GameTableProps {
  view: PlayerView;
  humanId: string;
  skipToastMessage: string | null;
  isModalOpen: boolean;
  online?: OnlineTableMeta;
  onDismissSkipToast: () => void;
  onSubmitBid: (bid: number) => void;
  onPlayCard: (cardId: CardId, aceChoice?: AceChoice) => void;
  onChooseBlindAce: (aceChoice: AceChoice) => void;
  onAdvanceAfterTrick: () => void;
  onOpenRules: () => void;
  onExit: (nextHostId?: NextHostChoice) => void;
}

const END_MODE_LABELS: Record<EndConditionMode, string> = {
  first_out: 'Primo eliminato',
  fixed_cycles: 'Giri fissi',
  last_standing: 'Ultimo in piedi',
};

interface TableRadii {
  rxSeat: number; // % of table box width
  rySeat: number; // % of table box height
  rxCard: number; // % of felt width
  ryCard: number; // % of felt height
}

/**
 * Responsive elliptical radii for seats (outer wood rim) and played cards (inner felt ring).
 * Both rings share the exact same polar angle per player:
 *   angleDeg = 90 + (i * 360) / totalPlayers  (i = 0 is human at 6 o'clock, clockwise).
 */
function getTableRadii(
  totalPlayers: number,
  isMobile: boolean,
  isShortLandscape: boolean,
): TableRadii {
  if (isMobile) {
    if (totalPlayers >= 7) {
      return { rxSeat: 51.5, rySeat: 55, rxCard: 28.5, ryCard: 26.5 };
    }
    if (totalPlayers === 6) {
      return { rxSeat: 51.5, rySeat: 55, rxCard: 28, ryCard: 25.5 };
    }
    if (totalPlayers === 5) {
      return { rxSeat: 51.5, rySeat: 55, rxCard: 27, ryCard: 24.5 };
    }
    return { rxSeat: 51.5, rySeat: 55, rxCard: 26, ryCard: 23 };
  }

  // Landscape tablet / compact-height desktop (>= 640px wide, <= 760px tall)
  if (isShortLandscape) {
    if (totalPlayers >= 7) {
      return { rxSeat: 53.5, rySeat: 53.5, rxCard: 36, ryCard: 26 };
    }
    if (totalPlayers === 6) {
      return { rxSeat: 53.5, rySeat: 53.5, rxCard: 35, ryCard: 26.5 };
    }
    if (totalPlayers === 5) {
      return { rxSeat: 53.5, rySeat: 53.5, rxCard: 34, ryCard: 26.5 };
    }
    return { rxSeat: 53.5, rySeat: 53.5, rxCard: 33, ryCard: 25 };
  }

  // Standard Desktop (>= 640px, > 760px tall) — true horizontal oval
  if (totalPlayers >= 7) {
    return { rxSeat: 53.5, rySeat: 55, rxCard: 36, ryCard: 28.5 };
  }
  if (totalPlayers === 6) {
    return { rxSeat: 53.5, rySeat: 55, rxCard: 35, ryCard: 29 };
  }
  if (totalPlayers === 5) {
    return { rxSeat: 53.5, rySeat: 55, rxCard: 34, ryCard: 29 };
  }
  return { rxSeat: 53.5, rySeat: 55, rxCard: 33, ryCard: 25.5 };
}

function useViewportLayout(): { isMobile: boolean; isShortLandscape: boolean } {
  const [layout, setLayout] = useState(() => {
    if (typeof window === 'undefined') {
      return { isMobile: false, isShortLandscape: false };
    }
    return {
      isMobile: window.matchMedia('(max-width: 639px)').matches,
      isShortLandscape: window.matchMedia('(min-width: 640px) and (max-height: 760px)').matches,
    };
  });

  useEffect(() => {
    const mobileMq = window.matchMedia('(max-width: 639px)');
    const shortMq = window.matchMedia('(min-width: 640px) and (max-height: 760px)');
    const update = () =>
      setLayout({
        isMobile: mobileMq.matches,
        isShortLandscape: shortMq.matches,
      });
    update();
    mobileMq.addEventListener('change', update);
    shortMq.addEventListener('change', update);
    return () => {
      mobileMq.removeEventListener('change', update);
      shortMq.removeEventListener('change', update);
    };
  }, []);

  return layout;
}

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
  const shouldReduceMotion = useReducedMotion();
  return (
    <span className="inline-flex items-center justify-center gap-1" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <motion.span
          key={i}
          className="block w-1 h-1 rounded-full bg-amber-300"
          animate={
            shouldReduceMotion
              ? { opacity: 0.85, scale: 1 }
              : { opacity: [0.3, 1, 0.3], scale: [0.75, 1.15, 0.75] }
          }
          transition={
            shouldReduceMotion
              ? { duration: 0 }
              : { duration: 1.05, repeat: Infinity, ease: 'easeInOut', delay: i * 0.18 }
          }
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
  canSeeAllCards,
  spectatorDense,
  dense,
  isMobile,
  isOnline,
  isDisconnected,
  canReplaceWithBot,
  turnTimer,
  clockOffsetMs,
  onReplaceWithBot,
}: {
  player: PlayerViewEntry;
  isDealer: boolean;
  isFirstOfHand: boolean;
  isActiveTurn: boolean;
  isTrickWinner: boolean;
  isBlindRound: boolean;
  canSeeAllCards: boolean;
  spectatorDense: boolean;
  dense: boolean;
  isMobile?: boolean;
  isOnline?: boolean;
  isDisconnected?: boolean;
  canReplaceWithBot?: boolean;
  turnTimer?: TimerWindow | null;
  clockOffsetMs?: number;
  onReplaceWithBot?: () => void;
}) {
  const showOpenCards = player.visibleHand.some((card) => card !== null);
  const showSpectatorHand =
    canSeeAllCards && !isBlindRound && !player.eliminated && player.cardCount > 0;
  const miniCardLimit = Math.min(player.cardCount, 5);

  return (
    <div
      className={`relative flex flex-col items-center rounded-2xl border backdrop-blur-md transition-all ${
        showSpectatorHand ? 'gap-[1px] sm:gap-1' : 'gap-0.5 sm:gap-1'
      } ${
        showSpectatorHand
          ? spectatorDense
            ? 'px-1 py-0.5 sm:px-2 sm:py-1.5 w-max min-w-[64px] sm:min-w-[96px]'
            : 'px-1.5 py-0.5 sm:px-2.5 sm:py-1.5 w-max min-w-[72px] sm:min-w-[116px]'
          : dense
            ? 'px-1.5 py-0.5 sm:px-2.5 sm:py-1.5 min-w-[60px] sm:min-w-[90px] max-w-[78px] sm:max-w-[116px]'
            : 'px-1.5 py-1 sm:px-3 sm:py-2 min-w-[70px] sm:min-w-[104px] max-w-[88px] sm:max-w-[132px]'
      } ${
        player.eliminated
          ? 'bg-black/45 border-white/10 opacity-50'
          : isTrickWinner
            ? 'bg-amber-950/85 border-amber-300 ring-2 ring-amber-300/80 shadow-[0_0_24px_rgba(251,191,36,0.55)]'
            : isDisconnected
              ? 'bg-rose-950/70 border-rose-400/55 shadow-[0_8px_18px_rgba(0,0,0,0.45)]'
              : isActiveTurn
                ? 'bg-[#103025]/92 border-amber-300 ring-2 ring-amber-300/85 shadow-[0_0_22px_rgba(251,191,36,0.48)] scale-[1.04]'
                : 'bg-[#0b1b15]/88 border-amber-200/20 shadow-[0_8px_18px_rgba(0,0,0,0.45)]'
      }`}
    >
      {/* Dealer Chip (M) */}
      {isDealer && (
        <span
          title="Mazziere"
          className="absolute -top-2 right-0.5 sm:-right-2 z-10 w-4 h-4 sm:w-5 sm:h-5 rounded-full bg-gradient-to-b from-amber-200 to-amber-500 text-amber-950 font-black text-[9px] sm:text-[10px] flex items-center justify-center shadow border border-amber-100"
        >
          <span aria-hidden="true">M</span>
          <span className="sr-only">Mazziere</span>
        </span>
      )}

      {/* First-of-hand badge (1°) */}
      {isFirstOfHand && !player.eliminated && (
        <span
          title="Primo di mano"
          className="absolute -top-2 left-0.5 sm:-left-2 z-10 px-1 h-4 sm:h-5 rounded-full bg-emerald-700 text-amber-100 font-extrabold text-[8px] sm:text-[9px] flex items-center justify-center shadow border border-amber-200/40"
        >
          <span aria-hidden="true">1°</span>
          <span className="sr-only">Primo di mano</span>
        </span>
      )}

      {/* Name */}
      <p
        className={`w-full text-center text-[10px] sm:text-xs font-bold text-amber-50 truncate leading-tight flex items-center justify-center gap-0.5 ${
          showSpectatorHand ? 'max-w-[88px] sm:max-w-[144px]' : ''
        }`}
      >
        {isOnline && player.isBot && (
          <>
            <Bot aria-hidden="true" className="w-2.5 h-2.5 text-emerald-300 shrink-0" />
            <span className="sr-only">Bot</span>
          </>
        )}
        <span className="truncate">{player.name}</span>
      </p>

      {/* Disconnected status + discreet host-only bot replacement button */}
      {isDisconnected && !player.eliminated && (
        <div className="flex flex-col items-center gap-0.5">
          <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[8px] sm:text-[9px] font-bold leading-tight">
            <WifiOff aria-hidden="true" className="w-2.5 h-2.5 shrink-0" />
            Disconnesso
          </span>
          {canReplaceWithBot && onReplaceWithBot && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onReplaceWithBot();
              }}
              aria-label={`Sostituisci ${player.name} disconnesso con un bot`}
              title="Sostituisci disconnesso con un bot"
              className="px-1.5 py-[1px] rounded-full bg-amber-400/90 hover:bg-amber-300 text-amber-950 font-extrabold text-[8px] sm:text-[9px] leading-tight shadow transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              → Bot
            </button>
          )}
        </div>
      )}

      {/* Lives + Tricks/Bid */}
      <div className="flex items-center justify-center gap-1 sm:gap-1.5 text-[9px] sm:text-[11px] font-bold leading-none">
        {player.eliminated ? (
          <span className="inline-flex items-center gap-0.5 text-rose-300">
            <Skull aria-hidden="true" className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
            <span aria-hidden="true">KO</span>
            <span className="sr-only">Eliminato</span>
          </span>
        ) : (
          <>
            <span className="inline-flex items-center gap-0.5 text-rose-300 tabular-nums">
              <Heart aria-hidden="true" className="w-2.5 h-2.5 sm:w-3 sm:h-3 fill-current" />
              {player.lives}
              <span className="sr-only"> {player.lives === 1 ? 'vita' : 'vite'}</span>
            </span>
            <span aria-hidden="true" className="text-amber-100/25">|</span>
            <span className="text-amber-200 tabular-nums" title="Mani / Scommessa">
              <span aria-hidden="true">{player.tricksWon}/{player.bid ?? '–'}</span>
              <span className="sr-only">
                Mani vinte {player.tricksWon}, scommessa {player.bid ?? 'nessuna'}
              </span>
            </span>
          </>
        )}
      </div>

      {/* Thinking indicator for active bot */}
      {isActiveTurn && player.isBot && !player.eliminated && (
        <div className="inline-flex items-center justify-center gap-1.5 px-2 py-1 rounded-full bg-amber-400/15 border border-amber-300/35">
          <ThinkingDots />
          <span className="sr-only sm:not-sr-only text-[9px] font-semibold text-amber-200 leading-none">
            Pensa…
          </span>
        </div>
      )}

      {/* Countdown ring badge for active human opponent in online mode */}
      {isActiveTurn && !player.isBot && !player.eliminated && turnTimer && (
        <CountdownRing
          deadlineMs={turnTimer.deadlineMs}
          totalMs={turnTimer.totalMs}
          clockOffsetMs={clockOffsetMs}
          size={dense || isMobile ? 'sm' : 'md'}
          urgentThresholdSec={5}
          className="ring-1 ring-amber-300/45 shadow-[0_0_12px_rgba(0,0,0,0.6)]"
          title={`Tempo rimasto per ${player.name}`}
        />
      )}

      {/* Cards preview */}
      {!player.eliminated && player.cardCount > 0 && (
        <div
          className={
            showSpectatorHand
              ? spectatorDense
                ? 'flex flex-wrap sm:flex-nowrap items-center justify-center gap-[1.5px] sm:gap-[3px] pt-0 sm:pt-0.5 max-w-[66px] sm:max-w-none'
                : 'flex flex-wrap sm:flex-nowrap items-center justify-center gap-[2px] sm:gap-0.5 md:gap-1 pt-0 sm:pt-0.5 max-w-[72px] sm:max-w-none'
              : isBlindRound
                ? 'flex items-center justify-center pt-0.5'
                : 'flex items-center justify-center -space-x-2.5 sm:-space-x-2 pt-0.5'
          }
        >
          {showOpenCards ? (
            player.visibleHand.slice(0, miniCardLimit).map((card, i) => (
              <PlayingCard
                key={card ? card.id : `hidden_${player.id}_${i}`}
                card={card}
                faceDown={card === null}
                size={
                  isBlindRound
                    ? 'opp-blind'
                    : spectatorDense
                      ? 'opp-spectator-dense'
                      : 'opp-spectator'
                }
              />
            ))
          ) : (
            <>
              <span className="sr-only">
                {player.cardCount} {player.cardCount === 1 ? 'carta coperta' : 'carte coperte'}
              </span>
              {Array.from({ length: miniCardLimit }, (_, i) => (
                <PlayingCard
                  key={`back_${player.id}_${i}`}
                  card={null}
                  faceDown
                  decorative
                  size="opp-mini"
                />
              ))}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Subtle etched clockwise flow ring with distortion-free cardinal arrowheads. */
function ClockwiseWatermark() {
  const arrowClass = 'w-3 h-3 sm:w-3.5 sm:h-3.5 text-[#e8c274]';
  const arrowPath = 'M 5 3 L 11 8 L 5 13';

  return (
    <div
      className="pointer-events-none absolute inset-5 sm:inset-8 rounded-[44%] sm:rounded-[50%] border border-dashed border-[#e8c274]/20 opacity-80"
      aria-hidden="true"
    >
      {/* 12 o'clock -> clockwise right (0°) */}
      <span className="absolute top-0 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#16553e]/75 px-0.5 rounded-full">
        <svg viewBox="0 0 16 16" fill="none" className={arrowClass}>
          <path
            d={arrowPath}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>

      {/* 3 o'clock -> clockwise down (90°) */}
      <span className="absolute right-0 top-1/2 translate-x-1/2 -translate-y-1/2 bg-[#114431]/75 py-0.5 rounded-full">
        <svg viewBox="0 0 16 16" fill="none" className={`${arrowClass} rotate-90`}>
          <path
            d={arrowPath}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>

      {/* 6 o'clock -> clockwise left (180°) */}
      <span className="absolute bottom-0 left-1/2 -translate-x-1/2 translate-y-1/2 bg-[#0f3d2c]/75 px-0.5 rounded-full">
        <svg viewBox="0 0 16 16" fill="none" className={`${arrowClass} rotate-180`}>
          <path
            d={arrowPath}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>

      {/* 9 o'clock -> clockwise up (270°) */}
      <span className="absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-[#114431]/75 py-0.5 rounded-full">
        <svg viewBox="0 0 16 16" fill="none" className={`${arrowClass} -rotate-90`}>
          <path
            d={arrowPath}
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
    </div>
  );
}

export function GameTable({
  view,
  humanId,
  skipToastMessage,
  isModalOpen,
  online,
  onDismissSkipToast,
  onSubmitBid,
  onPlayCard,
  onChooseBlindAce,
  onAdvanceAfterTrick,
  onOpenRules,
  onExit,
}: GameTableProps) {
  const [selectedAceCardId, setSelectedAceCardId] = useState<CardId | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');
  const [showHostTransferModal, setShowHostTransferModal] = useState(false);
  const [showSpectatorsPopover, setShowSpectatorsPopover] = useState(false);
  const aceCardButtonRef = useRef<HTMLButtonElement | null>(null);
  const aceHighButtonRef = useRef<HTMLButtonElement | null>(null);
  const spectatorsPopoverRef = useRef<HTMLDivElement | null>(null);
  const lastPhaseKeyRef = useRef('');
  const lastBlindRoundRef = useRef<number | null>(null);
  const lastNoticeIdRef = useRef<string | null>(null);
  const lastSkipToastRef = useRef<string | null>(null);
  const prevConnStatusRef = useRef<OnlineTableMeta['connectionStatus'] | null>(null);
  const { isMobile, isShortLandscape } = useViewportLayout();

  const humanPlayer = view.players.find((p) => p.id === humanId);
  const isExternalSpectator = view.isExternalSpectator || !humanPlayer;
  const isEliminatedSpectator = view.isSpectator && !isExternalSpectator;
  const canSeeAllCards = isEliminatedSpectator;
  const dealer = view.players.find((p) => p.seatIndex === view.dealerSeatIndex);
  const isHumanDealer = Boolean(humanPlayer && humanPlayer.seatIndex === view.dealerSeatIndex);
  const isHumanBidding = view.phase === 'BIDDING' && view.turnPlayerId === humanId;
  const isHumanPlaying = view.phase === 'PLAYING_TRICK' && view.turnPlayerId === humanId;
  const isHumanBlindAce =
    view.phase === 'BLIND_ACE_CHOICE' && view.blindAcePlayerId === humanId;
  const isActionPending = Boolean(online?.isActionPending);

  const activeTurnPlayer = view.players.find((p) => p.id === view.turnPlayerId);
  const blindAcePlayer = view.players.find((p) => p.id === view.blindAcePlayerId);
  const trickWinnerPlayer = view.players.find((p) => p.id === view.trickWinnerId);
  const activeActingPlayerId =
    view.phase === 'BLIND_ACE_CHOICE' ? view.blindAcePlayerId : view.turnPlayerId;
  const showDesktopDockTimer = Boolean((isHumanPlaying || isHumanBlindAce) && online?.turnTimer);

  const firstOfHandId = useMemo(() => {
    if (view.phase === 'PLAYING_TRICK' || view.phase === 'TRICK_RESULT') {
      return view.trickLeaderId;
    }
    return getClockwiseFirstActiveId(view);
  }, [view]);

  // Seated players rendered around the oval perimeter:
  // - Seated player: opponents ordered clockwise starting right after human seat
  // - External spectator: all seated players ordered clockwise by seatIndex
  const orderedOpponents = useMemo(() => {
    if (!humanPlayer) {
      return [...view.players].sort((a, b) => a.seatIndex - b.seatIndex);
    }
    const others = view.players.filter((p) => p.id !== humanId);
    return others.sort((a, b) => {
      const da = (a.seatIndex - humanPlayer.seatIndex + view.players.length) % view.players.length;
      const db = (b.seatIndex - humanPlayer.seatIndex + view.players.length) % view.players.length;
      return da - db;
    });
  }, [view.players, humanId, humanPlayer]);

  const totalPlayers = view.players.length;

  // Pure mathematical polar angles: i = 0 at 90° (6 o'clock), proceeding clockwise
  const playerPolarMap = useMemo(() => {
    const map = new Map<string, { cos: number; sin: number }>();
    if (humanPlayer) {
      const humanAngleRad = Math.PI / 2;
      map.set(humanId, { cos: Math.cos(humanAngleRad), sin: Math.sin(humanAngleRad) });
      orderedOpponents.forEach((opp, idx) => {
        const i = idx + 1;
        const angleDeg = 90 + (i * 360) / totalPlayers;
        const angleRad = (angleDeg * Math.PI) / 180;
        map.set(opp.id, { cos: Math.cos(angleRad), sin: Math.sin(angleRad) });
      });
    } else {
      orderedOpponents.forEach((player, idx) => {
        const angleDeg = 90 + (idx * 360) / totalPlayers;
        const angleRad = (angleDeg * Math.PI) / 180;
        map.set(player.id, { cos: Math.cos(angleRad), sin: Math.sin(angleRad) });
      });
    }
    return map;
  }, [humanId, humanPlayer, orderedOpponents, totalPlayers]);

  // Reset inline Ace picker whenever turn/phase changes
  useEffect(() => {
    if (!isHumanPlaying) {
      setSelectedAceCardId(null);
    }
  }, [isHumanPlaying, view.trickNumber, view.roundNumber]);

  // Focus first Ace option when inline picker opens
  useEffect(() => {
    if (selectedAceCardId && isHumanPlaying) {
      const rafId = window.requestAnimationFrame(() => {
        aceHighButtonRef.current?.focus({ preventScroll: true });
      });
      return () => window.cancelAnimationFrame(rafId);
    }
    return undefined;
  }, [selectedAceCardId, isHumanPlaying]);

  const canAdvanceTrickManually = !online || (online.trickPauseMode === 'host' && online.isHost);

  const otherConnectedHumans = useMemo(() => {
    if (!online) return [];
    const members = Object.values(online.membersById);
    const playing = members.filter(
      (m) => !m.isBot && !m.isSpectator && m.connected && m.id !== humanId,
    );
    const pool =
      playing.length > 0
        ? playing
        : members.filter((m) => !m.isBot && m.connected && m.id !== humanId);
    return pool.map((m) => ({ id: m.id, name: m.name }));
  }, [online, humanId]);

  const externalSpectators = useMemo(() => {
    if (!online) return [];
    return Object.values(online.membersById).filter(
      (m) => !m.isBot && m.isSpectator && m.connected,
    );
  }, [online]);

  const selfSpectatorMember = isExternalSpectator ? online?.membersById[humanId] : undefined;

  useEffect(() => {
    if (showSpectatorsPopover && externalSpectators.length === 0) {
      setShowSpectatorsPopover(false);
    }
  }, [showSpectatorsPopover, externalSpectators.length]);

  useEffect(() => {
    if (!showSpectatorsPopover) return undefined;
    const onPointerDown = (e: MouseEvent | TouchEvent) => {
      const target = e.target as Node | null;
      if (target && spectatorsPopoverRef.current?.contains(target)) return;
      setShowSpectatorsPopover(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setShowSpectatorsPopover(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('touchstart', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('touchstart', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [showSpectatorsPopover]);

  useEffect(() => {
    if (showHostTransferModal && (!online?.isHost || otherConnectedHumans.length < 2)) {
      setShowHostTransferModal(false);
    }
  }, [showHostTransferModal, online?.isHost, otherConnectedHumans.length]);

  const handleExitClick = () => {
    if (online?.isHost && otherConnectedHumans.length >= 2) {
      setShowHostTransferModal(true);
      return;
    }
    onExit();
  };

  // Concise, non-noisy polite screen reader announcements for key table events
  useEffect(() => {
    const phaseKey = `${view.cycleNumber}:${view.roundNumber}:${view.trickNumber}:${view.phase}:${view.turnPlayerId ?? ''}:${view.blindAcePlayerId ?? ''}:${view.trickWinnerId ?? ''}`;
    if (lastPhaseKeyRef.current === phaseKey) return;
    lastPhaseKeyRef.current = phaseKey;

    let msg = '';
    const blindIntroNeeded =
      view.isBlindRound && lastBlindRoundRef.current !== view.roundNumber;

    if (view.phase === 'DEALING' && blindIntroNeeded) {
      lastBlindRoundRef.current = view.roundNumber;
      msg = `Manche ${view.roundNumber} alla cieca: 1 carta ciascuno, vedi le carte avversarie ma non la tua.`;
    } else if (view.phase === 'BIDDING') {
      const blindPrefix = blindIntroNeeded
        ? `Manche ${view.roundNumber} alla cieca. `
        : '';
      if (blindIntroNeeded) {
        lastBlindRoundRef.current = view.roundNumber;
      }
      if (isHumanBidding) {
        const forbiddenNote =
          view.forbiddenBid !== null
            ? ` Scommessa ${view.forbiddenBid} vietata per il mazziere.`
            : '';
        msg = `${blindPrefix}Tocca a te scommettere (${view.cardsInRound} ${view.cardsInRound === 1 ? 'carta' : 'carte'}).${forbiddenNote}`;
      } else if (activeTurnPlayer) {
        msg = `${blindPrefix}Turno di scommessa di ${activeTurnPlayer.name}.`;
      }
    } else if (view.phase === 'PLAYING_TRICK') {
      if (isHumanPlaying) {
        msg = `Mano ${view.trickNumber}: tocca a te giocare una carta.`;
      } else if (activeTurnPlayer) {
        msg = `Mano ${view.trickNumber}: turno di ${activeTurnPlayer.name}.`;
      }
    } else if (view.phase === 'BLIND_REVEAL') {
      msg = 'Manche alla cieca: carte rivelate.';
    } else if (view.phase === 'BLIND_ACE_CHOICE') {
      if (isHumanBlindAce) {
        msg = "Hai l'Asso di Denari alla cieca: scegli valore massimo o minimo.";
      } else if (blindAcePlayer) {
        msg = `${blindAcePlayer.name} sceglie il valore dell'Asso di Denari.`;
      }
    } else if (view.phase === 'TRICK_RESULT' && trickWinnerPlayer) {
      const winnerPart =
        trickWinnerPlayer.id === humanId
          ? 'Hai vinto la mano'
          : `${trickWinnerPlayer.name} vince la mano`;
      msg = canAdvanceTrickManually
        ? `${winnerPart}. Premi Spazio o attiva Avanti per continuare.`
        : `${winnerPart}.`;
    }

    if (msg) {
      setLiveAnnouncement(msg);
    }
  }, [
    view.cycleNumber,
    view.roundNumber,
    view.trickNumber,
    view.phase,
    view.turnPlayerId,
    view.blindAcePlayerId,
    view.trickWinnerId,
    view.isBlindRound,
    view.cardsInRound,
    view.forbiddenBid,
    isHumanBidding,
    isHumanPlaying,
    isHumanBlindAce,
    activeTurnPlayer,
    blindAcePlayer,
    trickWinnerPlayer,
    humanId,
    canAdvanceTrickManually,
  ]);

  // Announce 5-player dealer skip toast
  useEffect(() => {
    if (skipToastMessage && skipToastMessage !== lastSkipToastRef.current) {
      lastSkipToastRef.current = skipToastMessage;
      setLiveAnnouncement(skipToastMessage);
    }
  }, [skipToastMessage]);

  // Announce online room notices/errors & connection status transitions
  useEffect(() => {
    const notice = online?.notice;
    if (notice && notice.id !== lastNoticeIdRef.current) {
      lastNoticeIdRef.current = notice.id;
      setLiveAnnouncement(notice.message);
    }
  }, [online?.notice]);

  useEffect(() => {
    const status = online?.connectionStatus ?? null;
    const prev = prevConnStatusRef.current;
    prevConnStatusRef.current = status;
    if (!status || status === prev) return;
    if (status === 'reconnecting') {
      setLiveAnnouncement('Connessione persa, riconnessione alla stanza in corso.');
    } else if (status === 'disconnected') {
      setLiveAnnouncement('Disconnesso dalla stanza.');
    } else if (status === 'connected' && (prev === 'reconnecting' || prev === 'disconnected')) {
      setLiveAnnouncement('Connessione alla stanza ripristinata.');
    }
  }, [online?.connectionStatus]);

  // Spacebar advances manual TRICK_RESULT pause (or Host confirmation in online mode)
  useEffect(() => {
    if (
      view.phase !== 'TRICK_RESULT' ||
      isModalOpen ||
      showHostTransferModal ||
      !canAdvanceTrickManually ||
      isActionPending
    ) {
      return undefined;
    }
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
  }, [
    view.phase,
    isModalOpen,
    showHostTransferModal,
    canAdvanceTrickManually,
    isActionPending,
    onAdvanceAfterTrick,
  ]);

  const handleHandCardClick = (card: Card) => {
    if (!isHumanPlaying || isActionPending) return;
    if (isAceOfDenari(card)) {
      setSelectedAceCardId((prev) => (prev === card.id ? null : card.id));
      return;
    }
    setSelectedAceCardId(null);
    onPlayCard(card.id);
  };

  const handlePlayAceChoice = (cardId: CardId, choice: AceChoice) => {
    if (!isHumanPlaying || isActionPending) return;
    setSelectedAceCardId(null);
    onPlayCard(cardId, choice);
  };

  const sumOtherBids = view.players
    .filter((p) => !p.eliminated && p.id !== humanId && p.bid !== null)
    .reduce((acc, p) => acc + (p.bid ?? 0), 0);

  let statusText = '';
  let mobileStatusText = '';
  if (view.phase === 'DEALING') {
    statusText = view.isBlindRound
      ? 'Distribuzione manche alla cieca…'
      : `Distribuzione ${view.cardsInRound} carte…`;
    mobileStatusText = view.isBlindRound ? 'Manche alla cieca…' : 'Distribuzione…';
  } else if (view.phase === 'BIDDING' && !isHumanBidding) {
    const name = activeTurnPlayer?.name ?? '…';
    statusText = `Scommessa di ${name}`;
    mobileStatusText = `Scommette ${name}`;
  } else if (view.phase === 'PLAYING_TRICK') {
    const name = activeTurnPlayer?.name ?? '…';
    statusText = isHumanPlaying ? 'Tocca a te: gioca una carta' : `Turno di ${name}`;
    mobileStatusText = isHumanPlaying ? 'Tocca a te' : `Turno di ${name}`;
  } else if (view.phase === 'BLIND_REVEAL') {
    statusText = 'Rivelazione carte alla cieca!';
    mobileStatusText = 'Carte rivelate!';
  } else if (view.phase === 'BLIND_ACE_CHOICE' && !isHumanBlindAce) {
    const name = blindAcePlayer?.name ?? '…';
    statusText = `${name} sceglie l’Asso di Denari…`;
    mobileStatusText = `Asso: ${name}`;
  }

  const blindOwnCard =
    humanPlayer && view.isBlindRound && humanPlayer.cardCount > 0
      ? humanPlayer.visibleHand[0]
      : null;
  const blindOwnFaceDown = Boolean(
    humanPlayer &&
      view.isBlindRound &&
      humanPlayer.cardCount > 0 &&
      (view.phase === 'DEALING' || view.phase === 'BIDDING') &&
      !view.isSpectator,
  );

  const activeOpponentsCount = orderedOpponents.filter((p) => !p.eliminated).length;
  const spectatorDense = activeOpponentsCount >= 5;
  const isDenseTable = orderedOpponents.length >= 5;
  const useDenseTrickCards = totalPlayers >= 6;
  const isCompactTrickTable = totalPlayers >= 7;
  const radii = getTableRadii(totalPlayers, isMobile, isShortLandscape);
  const bidOptionsCount = view.cardsInRound + 1;
  const useMobileBidGrid = bidOptionsCount >= 5;

  return (
    <div className="h-[100dvh] w-full overflow-hidden flex flex-col justify-between px-2 sm:px-5 py-1.5 sm:py-2.5 max-w-[1360px] mx-auto select-none">
      {/* Live region for screen readers */}
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </div>

      {/* Compact Top HUD */}
      <header className="shrink-0 flex items-center justify-between gap-2 h-9 sm:h-10">
        <h1 className="sr-only">Tavolo di gioco Scommessata</h1>
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
          <button
            type="button"
            onClick={handleExitClick}
            aria-label="Torna al menu"
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-black/30 hover:bg-white/10 border border-amber-200/18 text-[11px] sm:text-xs font-semibold text-amber-100 transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <ArrowLeft aria-hidden="true" className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Menu</span>
          </button>

          <div className="flex items-center gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1 rounded-xl bg-black/35 border border-amber-200/15 text-[11px] sm:text-xs whitespace-nowrap">
            <span className="font-bold text-amber-300">
              <span aria-hidden="true">G{view.cycleNumber}</span>
              <span className="sr-only">Giro {view.cycleNumber}</span>
            </span>
            <span aria-hidden="true" className="text-amber-100/25">·</span>
            <span className="font-semibold text-amber-50">
              <span aria-hidden="true">M{view.roundNumber}</span>
              <span className="sr-only">Manche {view.roundNumber}</span>
            </span>
            <span aria-hidden="true" className="text-amber-100/25">·</span>
            <span className="text-emerald-200 font-bold">
              {view.cardsInRound} {view.cardsInRound === 1 ? 'carta' : 'carte'}
            </span>
            {view.isBlindRound && (
              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-500/20 text-sky-200 border border-sky-400/30 text-[9px] sm:text-[10px] font-bold">
                <EyeOff aria-hidden="true" className="w-2.5 h-2.5 sm:w-3 sm:h-3" />
                Cieca
              </span>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {online && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-black/35 border border-amber-300/30 text-[10px] sm:text-xs font-mono font-black tracking-widest text-amber-300">
              <span className="sr-only">Stanza </span>
              {online.roomCode}
            </span>
          )}
          {online && externalSpectators.length > 0 && (
            <div ref={spectatorsPopoverRef} className="relative">
              <button
                type="button"
                onClick={() => setShowSpectatorsPopover((prev) => !prev)}
                aria-expanded={showSpectatorsPopover}
                aria-controls="spectators-list-popover"
                aria-label={
                  externalSpectators.length === 1
                    ? '1 spettatore in attesa: mostra elenco'
                    : `${externalSpectators.length} spettatori in attesa: mostra elenco`
                }
                title={`Spettatori in attesa: ${externalSpectators.map((s) => s.name).join(', ')}`}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-xl border text-[10px] sm:text-xs font-bold tabular-nums transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300 ${
                  showSpectatorsPopover
                    ? 'bg-sky-500/25 border-sky-300/65 text-sky-50'
                    : 'bg-sky-950/70 hover:bg-sky-900/75 border-sky-400/35 text-sky-200'
                }`}
              >
                <Eye aria-hidden="true" className="w-3 h-3 text-sky-300 shrink-0" />
                <span>{externalSpectators.length}</span>
              </button>

              <AnimatePresence>
                {showSpectatorsPopover && (
                  <motion.div
                    id="spectators-list-popover"
                    role="region"
                    aria-label="Spettatori in attesa"
                    initial={{ opacity: 0, y: -4, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.96 }}
                    transition={{ duration: 0.14 }}
                    className="absolute right-0 top-full mt-1.5 z-50 w-52 max-w-[calc(100vw-1.5rem)] rounded-2xl bg-[#0a1d16]/96 border border-sky-400/40 p-2.5 shadow-[0_14px_34px_rgba(0,0,0,0.7)] backdrop-blur-md text-amber-50"
                  >
                    <div className="flex items-center justify-between gap-2 pb-1.5 mb-1.5 border-b border-sky-300/20">
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-sky-200">
                        <Eye aria-hidden="true" className="w-3 h-3 text-sky-300 shrink-0" />
                        Spettatori ({externalSpectators.length})
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowSpectatorsPopover(false)}
                        aria-label="Chiudi elenco spettatori"
                        className="p-0.5 rounded text-sky-200/75 hover:text-white hover:bg-white/10 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                      >
                        <X aria-hidden="true" className="w-3 h-3" />
                      </button>
                    </div>
                    <ul className="space-y-1 max-h-40 overflow-y-auto parlor-scrollbar list-none p-0 m-0">
                      {externalSpectators.map((spec) => (
                        <li
                          key={spec.id}
                          className="flex items-center justify-between gap-1.5 px-2 py-1 rounded-lg bg-black/30 border border-sky-300/15 text-xs font-semibold text-amber-50"
                        >
                          <span className="truncate">{spec.name}</span>
                          {spec.id === humanId && (
                            <span className="text-[10px] font-bold text-emerald-300 shrink-0">
                              Tu
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                    <p className="mt-1.5 text-[10px] text-amber-100/70 leading-snug">
                      Entreranno automaticamente come giocatori alla prossima partita.
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          )}
          {online && online.connectionStatus !== 'connected' && (
            <span className="inline-flex items-center gap-1 px-2 py-1 rounded-xl bg-rose-950/75 border border-rose-400/50 text-[10px] font-bold text-rose-200 animate-pulse">
              <WifiOff aria-hidden="true" className="w-3 h-3" />
              <span className="sr-only sm:not-sr-only">Riconnessione…</span>
            </span>
          )}
          <span className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-black/28 border border-amber-200/12 text-[11px] text-amber-100/80">
            {END_MODE_LABELS[view.config.endMode]}
            {view.config.endMode === 'fixed_cycles' ? ` (${view.config.fixedCyclesCount})` : ''}
            {dealer && (
              <>
                <span aria-hidden="true" className="text-amber-100/25">·</span>
                <span>
                  Mazziere: <strong className="text-amber-200">{dealer.name}</strong>
                </span>
              </>
            )}
          </span>
          {online && (
            <ChatToggleButton
              isOpen={online.chat.isOpen}
              unreadCount={online.chat.unreadCount}
              onToggle={online.chat.onToggle}
              buttonRef={online.chat.buttonRef}
              elevatedWhenOpen={online.chat.elevatedWhenOpen}
            />
          )}
          <button
            type="button"
            onClick={onOpenRules}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-black/30 hover:bg-white/10 border border-amber-200/18 text-[11px] sm:text-xs font-semibold text-amber-100 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            aria-label="Regole rapide"
          >
            <BookOpen aria-hidden="true" className="w-3.5 h-3.5 text-amber-300" />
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
            <Repeat2 aria-hidden="true" className="w-4 h-4 text-amber-300 shrink-0" />
            <p className="text-xs font-semibold leading-snug flex-1">{skipToastMessage}</p>
            <button
              type="button"
              onClick={onDismissSkipToast}
              className="p-1 rounded-lg hover:bg-white/10 text-amber-200/80 hover:text-white transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              aria-label="Chiudi avviso"
            >
              <X aria-hidden="true" className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Online Notice Toast (timeouts, disconnects, bot substitutions, host transfer) */}
      <AnimatePresence>
        {online?.notice && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className={`fixed ${
              skipToastMessage ? 'top-24' : 'top-12'
            } left-1/2 -translate-x-1/2 z-40 max-w-md w-[92vw] flex items-center gap-2 px-3.5 py-1.5 rounded-2xl border shadow-2xl backdrop-blur-md ${
              online.notice.kind === 'warning' || online.notice.kind === 'timeout'
                ? 'bg-rose-950/92 border-rose-400/50 text-rose-100'
                : 'bg-[#10261e]/95 border-amber-300/45 text-amber-100'
            }`}
          >
            <p className="text-xs font-semibold leading-snug flex-1">{online.notice.message}</p>
            <button
              type="button"
              onClick={online.onDismissNotice}
              className="p-1 rounded-lg hover:bg-white/10 text-amber-200/80 hover:text-white transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
              aria-label="Chiudi avviso"
            >
              <X aria-hidden="true" className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Floating Spectator Badge (eliminated KO or external waiting spectator) */}
      {view.isSpectator && (
        <div className="fixed top-11 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 px-3 py-1 rounded-full bg-sky-950/90 border border-sky-400/40 text-sky-100 text-[11px] font-semibold shadow-lg whitespace-nowrap">
          <Eye aria-hidden="true" className="w-3.5 h-3.5 text-sky-300 shrink-0" />
          {canSeeAllCards
            ? 'Modalità spettatore · Carte scoperte'
            : 'Modalità spettatore · Carte coperte'}
        </div>
      )}

      {/* Oval Table Stage — Pure Polar Clockwise Layout */}
      <main
        className={`relative flex-1 min-h-0 flex items-center justify-center my-0.5 sm:my-1 ${
          view.isSpectator ? 'pt-6 sm:pt-7' : ''
        }`}
      >
        {/* Oval Table + Perimeter Seats Wrapper (shared coordinate space so seats hug the wood rail) */}
        <div
          className={`relative w-[74%] sm:w-[76%] md:w-[72%] ${
            isShortLandscape ? 'h-[72%] mt-3' : 'h-[74%] sm:h-[76%] mt-2.5 sm:mt-0'
          } max-w-[780px] max-h-[450px]`}
        >
          {/* Oval Wooden-Bezel Table */}
          <div className="table-wood-rail relative w-full h-full rounded-[46%] sm:rounded-[50%] transition-shadow">
            <div className="table-felt-surface w-full h-full rounded-[44%] sm:rounded-[50%] flex items-center justify-center">
              {/* Inner Brass Inlay Line */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-2.5 sm:inset-4 rounded-[44%] sm:rounded-[50%] table-inlay-ring"
              />

              {/* Subtle Clockwise Direction Watermark */}
              <ClockwiseWatermark />

              {/* Center Content Layer */}
              <div
                className={`relative z-10 w-full h-full flex items-center justify-center ${
                  isCompactTrickTable ? 'table-trick-78' : ''
                }`}
              >
                {/* Full-felt pointer convenience target during TRICK_RESULT (keyboard/SR use the centered z-30 button) */}
                {view.phase === 'TRICK_RESULT' && canAdvanceTrickManually && (
                  <button
                    type="button"
                    tabIndex={-1}
                    aria-hidden="true"
                    disabled={isActionPending}
                    onClick={() => {
                      if (!isActionPending) onAdvanceAfterTrick();
                    }}
                    className="absolute inset-0 z-[11] rounded-[inherit] bg-transparent border-0 cursor-pointer"
                  />
                )}
                {/* Centered Phase Status Pill & Empty-Felt Round Marker (always in the open center, never under 12 o'clock) */}
                {!isHumanBidding &&
                  !isHumanBlindAce &&
                  (view.currentTrick.length === 0 || Boolean(statusText)) && (
                    <div
                      className={`pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-20 flex flex-col items-center justify-center gap-1.5 ${
                        view.currentTrick.length > 0
                          ? 'max-w-[44%] sm:max-w-[54%]'
                          : 'max-w-[74%] sm:max-w-[64%]'
                      }`}
                    >
                      {view.currentTrick.length === 0 && (
                        <span className="px-2.5 py-0.5 rounded-full bg-black/35 text-[10px] sm:text-xs font-semibold uppercase tracking-[0.2em] text-amber-100/85 whitespace-nowrap">
                          {view.cardsInRound > 1
                            ? `Mano ${Math.max(1, view.trickNumber)} / ${view.cardsInRound}`
                            : 'Manche alla cieca'}
                        </span>
                      )}
                      {statusText && (
                        <div className="px-2 sm:px-3 py-0.5 sm:py-1 rounded-full bg-black/45 border border-amber-200/20 text-[10px] sm:text-xs font-semibold text-amber-100 whitespace-nowrap shadow backdrop-blur-xs max-w-full truncate">
                          <span className="sm:hidden">{mobileStatusText}</span>
                          <span className="hidden sm:inline">{statusText}</span>
                        </div>
                      )}
                    </div>
                  )}

              {/* Bidding Overlay Directly Inside Empty Center of Felt */}
              <AnimatePresence>
                {isHumanBidding && (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.94 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.94 }}
                    className="relative z-20 w-[78%] max-w-[206px] sm:w-fit sm:max-w-[400px] sm:min-w-[280px] rounded-2xl bg-[#0a1c15]/92 border border-amber-300/45 px-3 py-3 sm:px-5 sm:py-4 shadow-[0_14px_38px_rgba(0,0,0,0.62)] backdrop-blur-md text-center space-y-2.5"
                  >
                    <div className="flex items-center justify-center gap-2.5">
                      <p
                        id="bid-prompt-title"
                        className="font-display text-sm sm:text-lg font-bold text-amber-100 leading-snug"
                      >
                        Quante mani pensi di vincere?
                      </p>
                      {online?.turnTimer && (
                        <CountdownRing
                          deadlineMs={online.turnTimer.deadlineMs}
                          totalMs={online.turnTimer.totalMs}
                          clockOffsetMs={online.clockOffsetMs}
                          size="md"
                          urgentThresholdSec={5}
                          title="Tempo per scommettere"
                        />
                      )}
                    </div>
                    <div
                      role="group"
                      aria-labelledby="bid-prompt-title"
                      className={
                        useMobileBidGrid
                          ? 'grid grid-cols-3 gap-2 w-fit mx-auto sm:flex sm:flex-nowrap sm:items-center sm:justify-center sm:gap-2'
                          : 'flex flex-nowrap items-center justify-center gap-1.5 sm:gap-2'
                      }
                    >
                      {Array.from({ length: bidOptionsCount }, (_, bid) => {
                        const forbidden = view.forbiddenBid === bid;
                        return (
                          <button
                            key={bid}
                            type="button"
                            disabled={forbidden || isActionPending}
                            onClick={() => {
                              if (!isHumanBidding || isActionPending) return;
                              onSubmitBid(bid);
                            }}
                            aria-label={
                              forbidden
                                ? `Scommessa ${bid} vietata per vincolo del mazziere`
                                : `Scommetti ${bid} ${bid === 1 ? 'mano' : 'mani'}`
                            }
                            title={
                              forbidden
                                ? `Vietato per il mazziere: somma ${sumOtherBids} + ${bid} = ${view.cardsInRound}`
                                : `Dichiara ${bid}`
                            }
                            className={`shrink-0 ${
                              useMobileBidGrid
                                ? 'min-w-[44px] h-10 sm:min-w-0 sm:w-11 sm:h-11'
                                : 'w-9 h-10 min-[380px]:w-10 sm:w-11 sm:h-11'
                            } rounded-xl font-extrabold text-base transition border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a1c15] ${
                              forbidden
                                ? 'bg-rose-950/60 border-rose-400/40 text-rose-200/85 line-through cursor-not-allowed'
                                : 'bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 border-amber-100/70 text-amber-950 shadow-md cursor-pointer'
                            }`}
                          >
                            {bid}
                          </button>
                        );
                      })}
                    </div>
                    {isHumanDealer && view.forbiddenBid !== null && (
                      <p className="inline-flex items-center justify-center gap-1 text-[10px] sm:text-[11px] font-semibold text-rose-200 leading-tight">
                        <Ban aria-hidden="true" className="w-3 h-3 shrink-0" />
                        <span>
                          Vincolo mazziere: <strong>{view.forbiddenBid}</strong> vietato ({sumOtherBids} + {view.forbiddenBid} = {view.cardsInRound})
                        </span>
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
                  >
                    <div className="flex items-center justify-center gap-2 text-amber-300 font-display font-bold text-sm sm:text-base">
                      <Sparkles aria-hidden="true" className="w-4 h-4 shrink-0" />
                      <span id="blind-ace-title">Asso di Denari alla cieca</span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-amber-100/85">
                      Scommessa: <strong>{humanPlayer?.bid}</strong> · Scegli il valore:
                    </p>
                    <div
                      role="group"
                      aria-labelledby="blind-ace-title"
                      className="grid grid-cols-2 gap-2"
                    >
                      <button
                        type="button"
                        disabled={isActionPending}
                        onClick={() => {
                          if (!isHumanBlindAce || isActionPending) return;
                          onChooseBlindAce('HIGH');
                        }}
                        className="py-2 px-2.5 rounded-xl bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-black text-xs sm:text-sm shadow-[0_0_20px_rgba(245,158,11,0.42)] transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a1c15]"
                      >
                        Massima (+)
                        <span className="block text-[9px] sm:text-[10px] font-bold opacity-85">
                          41 · Vince su tutto
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={isActionPending}
                        onClick={() => {
                          if (!isHumanBlindAce || isActionPending) return;
                          onChooseBlindAce('LOW');
                        }}
                        className="py-2 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-500/70 font-black text-xs sm:text-sm transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0a1c15]"
                      >
                        Minima (−)
                        <span className="block text-[9px] sm:text-[10px] font-bold opacity-85">
                          0 · Perde con tutto
                        </span>
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Spatially Oriented Played Cards — Exact Polar Ellipse */}
              <AnimatePresence>
                {view.currentTrick.map((played) => {
                  const owner = view.players.find((p) => p.id === played.playerId);
                  const polar = playerPolarMap.get(played.playerId) ?? { cos: 0, sin: 0 };
                  const isWinner =
                    view.phase === 'TRICK_RESULT' && view.trickWinnerId === played.playerId;
                  const rotation = getDeterministicRotation(
                    `${played.playerId}_${played.card.id}_${view.trickNumber}`,
                  );
                  const targetLeft = 50 + radii.rxCard * polar.cos;
                  const topSeatPull =
                    polar.sin <= -0.95 ? (isMobile ? 1.5 : isShortLandscape ? 2 : 2.5) : 0;
                  const targetTop = 50 + (radii.ryCard - topSeatPull) * polar.sin;
                  const entryX = Math.round(polar.cos * (isMobile ? 52 : 68));
                  const entryY = Math.round(polar.sin * (isMobile ? 42 : 54));

                  return (
                    <div
                      key={`${played.playerId}_${played.card.id}`}
                      style={{
                        position: 'absolute',
                        left: `${targetLeft}%`,
                        top: `${targetTop}%`,
                        transform: 'translate(-50%, -50%)',
                        zIndex: isWinner ? 25 : 12,
                      }}
                      className="pointer-events-none"
                    >
                      <motion.div
                        initial={{
                          opacity: 0,
                          x: entryX,
                          y: entryY,
                          scale: 0.72,
                          rotate: rotation * 1.5,
                        }}
                        animate={{
                          opacity: 1,
                          x: 0,
                          y: 0,
                          scale: isWinner ? (isCompactTrickTable ? 1.06 : 1.09) : 1,
                          rotate: rotation,
                        }}
                        exit={{
                          opacity: 0,
                          scale: 0.75,
                          transition: { duration: 0.18, ease: 'easeIn' },
                        }}
                        transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                        className="flex flex-col items-center gap-0.5"
                      >
                        <PlayingCard
                          card={played.card}
                          size={useDenseTrickCards ? 'trick-dense' : 'trick'}
                          aceChoice={played.aceChoice}
                          highlightWinner={isWinner}
                        />
                        <span
                          className={`font-bold rounded-full truncate shadow leading-tight ${
                            useDenseTrickCards
                              ? 'text-[8px] sm:text-[9px] px-1.5 py-[1px] max-w-[54px] sm:max-w-[66px]'
                              : 'text-[9px] sm:text-[10px] px-1.5 py-0.5 max-w-[74px]'
                          } ${
                            isWinner
                              ? 'bg-amber-400 text-amber-950 border border-amber-100'
                              : 'bg-black/65 text-amber-50/90 border border-white/10'
                          }`}
                        >
                          {owner?.id === humanId ? 'Tu' : (owner?.name ?? '')}
                        </span>
                      </motion.div>
                    </div>
                  );
                })}
              </AnimatePresence>
              </div>
            </div>
          </div>

          {/* TRICK_RESULT Banner — Centered in the Open Eye of the Card Ring */}
          <AnimatePresence>
            {view.phase === 'TRICK_RESULT' && trickWinnerPlayer && (
              <div className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 z-30 flex justify-center w-max max-w-[min(92vw,320px)] sm:max-w-[56%]">
                {canAdvanceTrickManually ? (
                  <motion.button
                    type="button"
                    disabled={isActionPending}
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    onClick={() => {
                      if (!isActionPending) onAdvanceAfterTrick();
                    }}
                    className="pointer-events-auto flex items-center justify-center gap-1.5 px-2.5 sm:px-4 py-1 sm:py-2 rounded-2xl sm:rounded-full bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-extrabold text-[10px] sm:text-xs shadow-[0_8px_28px_rgba(0,0,0,0.65),0_0_22px_rgba(251,191,36,0.45)] border border-amber-100 max-w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b3022]"
                  >
                    <span className="hidden sm:inline-flex items-center gap-1.5 truncate">
                      <span className="truncate">
                        {trickWinnerPlayer.name} vince la mano · Clicca qui o premi Spazio
                      </span>
                      <ArrowRight aria-hidden="true" className="w-3.5 h-3.5 shrink-0" />
                    </span>
                    <span className="sm:hidden flex flex-col items-center leading-tight">
                      <span className="text-center [overflow-wrap:anywhere] line-clamp-2">
                        {trickWinnerPlayer.name} vince
                      </span>
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-bold opacity-85">
                        Avanti
                        <ArrowRight aria-hidden="true" className="w-2.5 h-2.5 shrink-0" />
                      </span>
                    </span>
                  </motion.button>
                ) : (
                  <motion.div
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    className="flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-4 py-1 sm:py-1.5 rounded-2xl sm:rounded-full bg-[#0a1c15]/94 border border-amber-300/60 text-amber-200 font-extrabold text-[10px] sm:text-xs shadow-[0_8px_28px_rgba(0,0,0,0.65)] max-w-full"
                  >
                    {online?.trickTimer && (
                      <CountdownRing
                        deadlineMs={online.trickTimer.deadlineMs}
                        totalMs={online.trickTimer.totalMs}
                        clockOffsetMs={online.clockOffsetMs}
                        size={isMobile ? 'xs' : 'sm'}
                        urgentThresholdSec={0}
                        title="Prossima mano"
                      />
                    )}
                    <span className="text-center leading-tight [overflow-wrap:anywhere] line-clamp-2 sm:truncate sm:text-left sm:line-clamp-none">
                      {trickWinnerPlayer.name} vince
                      {online?.trickPauseMode === 'host' ? ' · Attesa Host' : ''}
                    </span>
                  </motion.div>
                )}
              </div>
            )}
          </AnimatePresence>

          {/* Opponents Positioned Around Wooden Oval Perimeter (Exact Same Polar Angles) */}
          {orderedOpponents.map((player) => {
            const polar = playerPolarMap.get(player.id) ?? { cos: 0, sin: -1 };
            const seatLeft = 50 + radii.rxSeat * polar.cos;
            const seatTop = 50 + radii.rySeat * polar.sin;
            const seatTranslateY =
              polar.sin < 0
                ? -50 + polar.sin * (isShortLandscape ? 14 : 10)
                : isExternalSpectator && polar.sin > 0.7
                  ? -50 + polar.sin * 8
                  : -50;
            const member = online?.membersById[player.id];
            const isDisconnected = Boolean(online && member && !member.isBot && !member.connected);
            const canReplaceWithBot = Boolean(online?.isHost && isDisconnected);
            const isOpponentActiveTurn = activeActingPlayerId === player.id;
            return (
              <div
                key={player.id}
                style={{
                  position: 'absolute',
                  left: `${seatLeft}%`,
                  top: `${seatTop}%`,
                  transform: `translate(-50%, ${seatTranslateY.toFixed(1)}%)`,
                  zIndex: isOpponentActiveTurn ? 26 : 18,
                }}
              >
                <OpponentSeat
                  player={player}
                  isDealer={player.seatIndex === view.dealerSeatIndex}
                  isFirstOfHand={firstOfHandId === player.id}
                  isActiveTurn={isOpponentActiveTurn}
                  isTrickWinner={view.trickWinnerId === player.id}
                  isBlindRound={view.isBlindRound}
                  canSeeAllCards={canSeeAllCards}
                  spectatorDense={spectatorDense}
                  dense={isDenseTable}
                  isMobile={isMobile}
                  isOnline={Boolean(online)}
                  isDisconnected={isDisconnected}
                  canReplaceWithBot={canReplaceWithBot}
                  turnTimer={isOpponentActiveTurn ? online?.turnTimer : null}
                  clockOffsetMs={online?.clockOffsetMs}
                  onReplaceWithBot={
                    canReplaceWithBot
                      ? () => online?.onReplaceDisconnectedWithBot(player.id)
                      : undefined
                  }
                />
              </div>
            );
          })}
        </div>
      </main>

      {/* Human Player Dock or External Spectator Waiting Bar */}
      {isExternalSpectator || !humanPlayer ? (
        <footer className="shrink-0 relative z-20 pt-1">
          <div className="rounded-2xl bg-[#0c1b15]/92 border border-sky-400/30 px-3 sm:px-4 py-2 sm:py-2.5 shadow-[0_-6px_28px_rgba(0,0,0,0.45)] flex flex-wrap items-center justify-between gap-2 text-[11px] sm:text-xs">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/40 text-sky-200 font-bold text-[10px] shrink-0">
                <Eye aria-hidden="true" className="w-3 h-3 shrink-0" />
                Spettatore
              </span>
              {selfSpectatorMember?.name && (
                <span className="font-extrabold text-amber-50 truncate">
                  {selfSpectatorMember.name}
                </span>
              )}
            </div>
            <p className="text-amber-100/85 font-medium leading-snug">
              Partita in corso · Entrerai automaticamente come giocatore a fine partita.
            </p>
          </div>
        </footer>
      ) : (
      <footer className="shrink-0 relative z-20 overflow-visible pt-1">
        <div
          className={`rounded-2xl bg-[#0c1b15]/92 border px-2.5 sm:px-4 py-1.5 sm:py-2 shadow-[0_-6px_28px_rgba(0,0,0,0.45)] flex flex-col items-center gap-1 sm:gap-1.5 overflow-visible transition-all ${
            isHumanBidding || isHumanPlaying || isHumanBlindAce
              ? 'border-amber-300/65 shadow-[0_0_24px_rgba(251,191,36,0.22)]'
              : 'border-amber-200/18'
          }`}
        >
          {/* Compact Info Strip */}
          <div
            className={`w-full flex items-center justify-between gap-2 text-[11px] sm:text-xs ${
              online?.hasTurnTimer ? 'min-h-[34px] sm:min-h-0' : ''
            }`}
          >
            <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
              <span className="font-extrabold text-amber-50 truncate">{humanPlayer.name}</span>
              {isHumanDealer && (
                <span
                  title="Mazziere"
                  className="px-1.5 py-0.5 rounded-full bg-amber-400 text-amber-950 font-black text-[9px] uppercase leading-none"
                >
                  <span aria-hidden="true">M</span>
                  <span className="sr-only">Mazziere</span>
                </span>
              )}
              {firstOfHandId === humanId && !humanPlayer.eliminated && (
                <span
                  title="Primo di mano"
                  className="px-1.5 py-0.5 rounded-full bg-emerald-700 text-amber-100 border border-amber-200/35 font-extrabold text-[9px] leading-none"
                >
                  <span aria-hidden="true">1°</span>
                  <span className="sr-only">Primo di mano</span>
                </span>
              )}
              {(isHumanBidding || isHumanPlaying || isHumanBlindAce) && (
                <span className="px-2 py-0.5 rounded-full bg-amber-400/20 text-amber-200 border border-amber-300/45 font-bold text-[10px] leading-none">
                  Il tuo turno
                </span>
              )}
              {(isHumanPlaying || isHumanBlindAce) && online?.turnTimer && (
                <CountdownRing
                  deadlineMs={online.turnTimer.deadlineMs}
                  totalMs={online.turnTimer.totalMs}
                  clockOffsetMs={online.clockOffsetMs}
                  size="sm"
                  urgentThresholdSec={5}
                  className="sm:hidden"
                  title="Il tuo tempo rimasto"
                />
              )}
            </div>
            <div className="flex items-center gap-2 sm:gap-3 font-bold shrink-0">
              <span className="inline-flex items-center gap-1 text-rose-300 tabular-nums">
                <Heart aria-hidden="true" className="w-3.5 h-3.5 fill-current" />
                {humanPlayer.lives}
                <span className="sr-only"> {humanPlayer.lives === 1 ? 'vita' : 'vite'}</span>
              </span>
              <span aria-hidden="true" className="text-amber-100/25">|</span>
              <span className="text-amber-200 tabular-nums">
                <span aria-hidden="true">
                  {humanPlayer.tricksWon} / {humanPlayer.bid ?? '–'}
                </span>
                <span aria-hidden="true" className="hidden sm:inline font-medium text-amber-100/75 ml-1">
                  mani
                </span>
                <span className="sr-only">
                  Mani vinte {humanPlayer.tricksWon}, scommessa {humanPlayer.bid ?? 'nessuna'}
                </span>
              </span>
            </div>
          </div>

          {/* Human Cards — ZERO Scrollbars, Responsive Fan Overlap */}
          {(view.isBlindRound && humanPlayer.cardCount > 0 && !humanPlayer.eliminated) ||
          humanPlayer.visibleHand.length > 0 ? (
            <div className="relative w-full flex items-center justify-center sm:grid sm:grid-cols-[1fr_auto_1fr] sm:items-center overflow-visible">
              {/* Desktop Turn Timer — large 54px ring beside the left side of the hand */}
              <div className="hidden sm:flex items-center justify-end pr-4 md:pr-6">
                {showDesktopDockTimer && online?.turnTimer && (
                  <CountdownRing
                    deadlineMs={online.turnTimer.deadlineMs}
                    totalMs={online.turnTimer.totalMs}
                    clockOffsetMs={online.clockOffsetMs}
                    size="lg"
                    urgentThresholdSec={5}
                    className="ring-1 ring-amber-300/40 shadow-[0_0_18px_rgba(0,0,0,0.55)]"
                    title="Il tuo tempo rimasto"
                  />
                )}
              </div>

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
                  <span className="text-[10px] font-medium text-amber-100/75">
                    {blindOwnFaceDown
                      ? 'Coperta finché tutti non scommettono'
                      : 'Carta rivelata!'}
                  </span>
                </div>
              ) : (
                <div className="relative flex items-end justify-center pt-1.5 pb-0.5 overflow-visible">
                  <div
                    role="group"
                    aria-label="Le tue carte in mano"
                    className="flex items-end justify-center -space-x-3 sm:-space-x-2 md:-space-x-1 overflow-visible"
                  >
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
                            isHumanPlaying && !isActionPending
                              ? { y: -14, rotate: 0, scale: 1.06, zIndex: 40 }
                              : undefined
                          }
                          transition={{ type: 'spring', stiffness: 280, damping: 22 }}
                          className="relative overflow-visible"
                        >
                          <PlayingCard
                            card={card}
                            size="hand"
                            interactive={isHumanPlaying && !isActionPending}
                            disabled={!isHumanPlaying || isActionPending}
                            selected={isSelectedAce}
                            ariaExpanded={isAce && isHumanPlaying ? isSelectedAce : undefined}
                            buttonRef={isAce ? aceCardButtonRef : undefined}
                            onClick={() => handleHandCardClick(card)}
                          />

                          {/* Inline Ace of Denari Choice Popover (placed after trigger for natural Tab order) */}
                          <AnimatePresence>
                            {isAce && isSelectedAce && isHumanPlaying && (
                              <motion.div
                                role="group"
                                aria-label="Scegli il valore dell'Asso di Denari"
                                onKeyDown={(e) => {
                                  if (e.key === 'Escape') {
                                    e.preventDefault();
                                    setSelectedAceCardId(null);
                                    aceCardButtonRef.current?.focus({ preventScroll: true });
                                  }
                                }}
                                initial={{ opacity: 0, y: 6, scale: 0.92 }}
                                animate={{ opacity: 1, y: 0, scale: 1 }}
                                exit={{ opacity: 0, y: 6, scale: 0.92 }}
                                className="absolute -top-[74px] left-1/2 -translate-x-1/2 z-50 flex flex-col gap-1 p-1.5 rounded-xl bg-[#0d221a]/96 border border-amber-300/75 shadow-2xl min-w-[120px]"
                              >
                                <button
                                  ref={aceHighButtonRef}
                                  type="button"
                                  disabled={isActionPending}
                                  onClick={() => handlePlayAceChoice(card.id, 'HIGH')}
                                  className="px-2.5 py-1.5 rounded-lg bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-black text-[11px] transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-200 focus-visible:ring-offset-1 focus-visible:ring-offset-[#0d221a]"
                                >
                                  Massima (+)
                                </button>
                                <button
                                  type="button"
                                  disabled={isActionPending}
                                  onClick={() => handlePlayAceChoice(card.id, 'LOW')}
                                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-500/70 font-black text-[11px] transition cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-1 focus-visible:ring-offset-[#0d221a]"
                                >
                                  Minima (−)
                                </button>
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </motion.div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Right spacer to keep the card fan mathematically centered on desktop */}
              <div className="hidden sm:block" aria-hidden="true" />
            </div>
          ) : (
            <div
              className={`w-full flex items-center justify-center text-xs text-amber-100/75 font-medium ${
                humanPlayer.eliminated ? 'py-3' : 'hand-dock-empty-slot'
              }`}
            >
              {humanPlayer.eliminated
                ? 'Sei stato eliminato in questa partita.'
                : 'Nessuna carta rimasta in mano.'}
            </div>
          )}
        </div>
      </footer>
      )}

      <AnimatePresence>
        {showHostTransferModal && (
          <HostTransferModal
            candidates={otherConnectedHumans}
            context="game"
            onSelectHost={(nextHostId) => {
              setShowHostTransferModal(false);
              onExit(nextHostId);
            }}
            onCancel={() => setShowHostTransferModal(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
