import { useEffect, useState, type Ref } from 'react';
import { motion } from 'framer-motion';
import { isAceOfDenari, type AceChoice, type Card } from '@scommessata/engine';
import {
  getCardBackImagePath,
  getCardImagePath,
  SUIT_META,
  VALUE_LABELS,
  VALUE_SHORT,
} from '../config/cardsConfig';
import { SuitIcon } from './SuitIcon';

export type CardSize =
  | 'xs'
  | 'sm'
  | 'md'
  | 'lg'
  | 'hand'
  | 'trick'
  | 'trick-dense'
  | 'blind'
  | 'opp-blind'
  | 'opp-spectator'
  | 'opp-spectator-dense'
  | 'opp-mini';

const SIZE_CLASSES: Record<
  CardSize,
  { box: string; rank: string; suitSm: string; suitLg: string; label: string; pad: string }
> = {
  xs: {
    box: 'w-9 h-[58px] rounded-md',
    rank: 'text-[10px]',
    suitSm: 'w-2.5 h-2.5',
    suitLg: 'w-5 h-5',
    label: 'hidden',
    pad: 'p-0.5',
  },
  sm: {
    box: 'w-12 h-[78px] sm:w-14 sm:h-[90px] rounded-lg',
    rank: 'text-xs',
    suitSm: 'w-3 h-3',
    suitLg: 'w-7 h-7',
    label: 'text-[7px]',
    pad: 'p-1',
  },
  md: {
    box: 'w-[68px] h-[108px] sm:w-[78px] sm:h-[124px] rounded-xl',
    rank: 'text-sm sm:text-base',
    suitSm: 'w-3.5 h-3.5 sm:w-4 sm:h-4',
    suitLg: 'w-9 h-9 sm:w-11 sm:h-11',
    label: 'text-[9px] sm:text-[10px]',
    pad: 'p-1 sm:p-1.5',
  },
  lg: {
    box: 'w-[86px] h-[138px] sm:w-[104px] sm:h-[166px] rounded-xl',
    rank: 'text-base sm:text-lg',
    suitSm: 'w-4 h-4 sm:w-5 sm:h-5',
    suitLg: 'w-12 h-12 sm:w-14 sm:h-14',
    label: 'text-[10px] sm:text-[11px]',
    pad: 'p-1.5',
  },
  hand: {
    box: 'card-size-hand rounded-lg sm:rounded-xl',
    rank: 'text-xs sm:text-sm md:text-base',
    suitSm: 'w-3 h-3 sm:w-3.5 sm:h-3.5',
    suitLg: 'w-7 h-7 sm:w-9 sm:h-9 md:w-11 md:h-11',
    label: 'hidden sm:block text-[8px] md:text-[9px]',
    pad: 'p-1 sm:p-1.5',
  },
  trick: {
    box: 'card-size-trick rounded-lg sm:rounded-xl',
    rank: 'text-[11px] sm:text-xs md:text-sm',
    suitSm: 'w-2.5 h-2.5 sm:w-3.5 sm:h-3.5',
    suitLg: 'w-6 h-6 sm:w-8 sm:h-8',
    label: 'hidden sm:block text-[7px] md:text-[8px]',
    pad: 'p-0.5 sm:p-1',
  },
  'trick-dense': {
    box: 'card-size-trick-dense rounded-md sm:rounded-lg',
    rank: 'text-[10px] sm:text-[11px] md:text-xs',
    suitSm: 'w-2 h-2 sm:w-2.5 sm:h-2.5',
    suitLg: 'w-5 h-5 sm:w-6 sm:h-6',
    label: 'hidden md:block text-[6.5px]',
    pad: 'p-0.5 sm:p-1',
  },
  blind: {
    box: 'card-size-blind rounded-xl',
    rank: 'text-sm sm:text-base md:text-lg',
    suitSm: 'w-3.5 h-3.5 sm:w-4 sm:h-4',
    suitLg: 'w-9 h-9 sm:w-12 sm:h-12',
    label: 'text-[8px] sm:text-[10px]',
    pad: 'p-1 sm:p-1.5',
  },
  'opp-blind': {
    box: 'card-size-opp-blind rounded-md sm:rounded-lg',
    rank: 'text-[9px] sm:text-[10px]',
    suitSm: 'w-2 h-2 sm:w-2.5 sm:h-2.5',
    suitLg: 'w-4 h-4 sm:w-5 sm:h-5',
    label: 'hidden',
    pad: 'p-0.5',
  },
  'opp-spectator': {
    box: 'card-size-opp-spectator rounded-[6px] sm:rounded-md',
    rank: 'text-[11px] sm:text-[13px] md:text-sm',
    suitSm: 'w-2.5 h-2.5',
    suitLg: 'w-4 h-4 sm:w-5 sm:h-5 md:w-[22px] md:h-[22px]',
    label: 'hidden',
    pad: 'p-[2px] sm:p-0.5',
  },
  'opp-spectator-dense': {
    box: 'card-size-opp-spectator-dense rounded-[5px]',
    rank: 'text-[10px] sm:text-[11px]',
    suitSm: 'w-2 h-2',
    suitLg: 'w-3.5 h-3.5 sm:w-4 sm:h-4',
    label: 'hidden',
    pad: 'p-[2px]',
  },
  'opp-mini': {
    box: 'card-size-opp-mini rounded-[4px]',
    rank: 'text-[8px]',
    suitSm: 'w-2 h-2',
    suitLg: 'w-3 h-3',
    label: 'hidden',
    pad: 'p-[2px]',
  },
};

const failedCardImageUrls = new Set<string>();

function CardFaceContent({ card, size }: { card: Card; size: CardSize }) {
  const src = getCardImagePath(card);
  const [imgFailed, setImgFailed] = useState(() => failedCardImageUrls.has(src));
  const meta = SUIT_META[card.suit];
  const aceDenari = isAceOfDenari(card);
  const s = SIZE_CLASSES[size];

  useEffect(() => {
    setImgFailed(failedCardImageUrls.has(src));
  }, [src]);

  if (!imgFailed) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden="true"
        onError={() => {
          failedCardImageUrls.add(src);
          setImgFailed(true);
        }}
        draggable={false}
        className="w-full h-full object-cover rounded-[inherit] select-none"
      />
    );
  }

  if (size === 'opp-spectator' || size === 'opp-spectator-dense') {
    return (
      <div
        aria-hidden="true"
        className={`relative w-full h-full rounded-[inherit] parchment-card flex flex-col items-center justify-between ${s.pad} select-none border ${
          aceDenari ? 'border-amber-500 ring-1 ring-amber-400/50' : 'border-stone-400/85'
        }`}
      >
        <div
          className="pointer-events-none absolute inset-[1.5px] rounded-[inherit] border opacity-35"
          style={{ borderColor: aceDenari ? '#d97706' : meta.primaryColor }}
        />
        <span
          className={`relative font-black tracking-tight leading-none pt-[1px] ${s.rank}`}
          style={{ color: meta.primaryColor }}
        >
          {VALUE_SHORT[card.value]}
        </span>
        <div
          className="relative rounded-full p-[2px] flex items-center justify-center my-auto"
          style={{ backgroundColor: meta.bgTint }}
        >
          <SuitIcon suit={card.suit} className={s.suitLg} />
        </div>
      </div>
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative w-full h-full rounded-[inherit] parchment-card flex flex-col justify-between ${s.pad} select-none border ${
        aceDenari ? 'border-amber-500/95' : 'border-stone-400/80'
      }`}
    >
      {/* Subtle decorative inner frame */}
      <div
        className="pointer-events-none absolute inset-[2px] sm:inset-[3px] rounded-[inherit] border opacity-45"
        style={{ borderColor: aceDenari ? '#d97706' : meta.primaryColor }}
      />

      {/* Top corner */}
      <div className="relative flex items-center justify-between leading-none px-0.5 pt-0.5">
        <span
          className={`font-extrabold tracking-tight ${s.rank}`}
          style={{ color: meta.primaryColor }}
        >
          {VALUE_SHORT[card.value]}
        </span>
        <SuitIcon suit={card.suit} className={s.suitSm} />
      </div>

      {/* Center artwork */}
      <div className="relative flex flex-col items-center justify-center my-auto gap-0.5">
        <div
          className="rounded-full p-0.5 sm:p-1 flex items-center justify-center"
          style={{ backgroundColor: meta.bgTint }}
        >
          <SuitIcon suit={card.suit} className={s.suitLg} />
        </div>
        <span
          className={`font-bold uppercase tracking-wider leading-none ${s.label}`}
          style={{ color: meta.primaryColor }}
        >
          {card.value >= 8 || card.value === 1 ? VALUE_LABELS[card.value] : meta.label}
        </span>
      </div>

      {/* Bottom corner (rotated) */}
      <div className="relative flex items-center justify-between leading-none px-0.5 pb-0.5 rotate-180">
        <span
          className={`font-extrabold tracking-tight ${s.rank}`}
          style={{ color: meta.primaryColor }}
        >
          {VALUE_SHORT[card.value]}
        </span>
        <SuitIcon suit={card.suit} className={s.suitSm} />
      </div>
    </div>
  );
}

function CardBackContent({ compact = false }: { compact?: boolean }) {
  const src = getCardBackImagePath();
  const [imgFailed, setImgFailed] = useState(() => failedCardImageUrls.has(src));

  useEffect(() => {
    setImgFailed(failedCardImageUrls.has(src));
  }, [src]);

  if (!imgFailed) {
    return (
      <img
        src={src}
        alt=""
        aria-hidden="true"
        onError={() => {
          failedCardImageUrls.add(src);
          setImgFailed(true);
        }}
        draggable={false}
        className="w-full h-full object-cover rounded-[inherit] select-none"
      />
    );
  }

  return (
    <div
      aria-hidden="true"
      className={`relative w-full h-full rounded-[inherit] card-back-pattern border border-amber-300/60 flex items-center justify-center select-none ${
        compact ? 'p-[2px]' : 'p-1'
      }`}
    >
      <div className="w-full h-full rounded-[inherit] border border-amber-400/50 flex items-center justify-center bg-[#0f1d3a]/35">
        {!compact && (
          <div className="w-4 h-4 sm:w-5 sm:h-5 rounded-full border border-amber-300/75 rotate-45 flex items-center justify-center bg-amber-400/10">
            <div className="w-1.5 h-1.5 rounded-full bg-amber-300/80" />
          </div>
        )}
      </div>
    </div>
  );
}

export interface PlayingCardProps {
  card: Card | null;
  size?: CardSize;
  faceDown?: boolean;
  /** When true, uses a real 3D rotateY flip animation between back and face. */
  flip3D?: boolean;
  aceChoice?: AceChoice;
  highlightWinner?: boolean;
  selected?: boolean;
  interactive?: boolean;
  disabled?: boolean;
  /** Hide purely decorative mini card backs from assistive technologies. */
  decorative?: boolean;
  ariaLabel?: string;
  ariaExpanded?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  className?: string;
  onClick?: () => void;
}

export function PlayingCard({
  card,
  size = 'md',
  faceDown = false,
  flip3D = false,
  aceChoice,
  highlightWinner = false,
  selected = false,
  interactive = false,
  disabled = false,
  decorative = false,
  ariaLabel,
  ariaExpanded,
  buttonRef,
  className = '',
  onClick,
}: PlayingCardProps) {
  const sizeClass = SIZE_CLASSES[size].box;
  const compactBack = size === 'xs' || size === 'opp-mini';
  const showBack = faceDown || card === null;
  const isSpecialAce = card !== null && isAceOfDenari(card);

  const aceEffectClass =
    isSpecialAce && aceChoice === 'HIGH'
      ? 'ace-glow-high'
      : isSpecialAce && aceChoice === 'LOW'
        ? 'ace-glow-low'
        : '';

  const ringClass = highlightWinner
    ? 'ring-2 ring-amber-300 shadow-[0_0_24px_rgba(251,191,36,0.72)]'
    : selected
      ? 'ring-2 ring-amber-300 shadow-[0_14px_28px_rgba(0,0,0,0.58)]'
      : 'shadow-[0_6px_16px_rgba(0,0,0,0.48)]';

  const interactiveClass =
    interactive && !disabled
      ? 'cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0c1b15]'
      : disabled
        ? 'cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400'
        : '';

  const cardInner =
    flip3D && card !== null ? (
      <div className="card-3d-scene w-full h-full">
        <motion.div
          className="card-3d-inner relative w-full h-full rounded-[inherit]"
          initial={false}
          animate={{ rotateY: showBack ? 0 : 180 }}
          transition={{ duration: 0.65, type: 'spring', stiffness: 150, damping: 18 }}
        >
          <div className="card-3d-face absolute inset-0 rounded-[inherit]">
            <CardBackContent compact={compactBack} />
          </div>
          <div className="card-3d-face card-3d-front absolute inset-0 rounded-[inherit]">
            <CardFaceContent card={card} size={size} />
          </div>
        </motion.div>
      </div>
    ) : showBack || card === null ? (
      <CardBackContent compact={compactBack} />
    ) : (
      <CardFaceContent card={card} size={size} />
    );

  const badges = (
    <>
      {isSpecialAce && aceChoice === 'HIGH' && !showBack && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 z-20 px-1.5 py-0.5 rounded-full text-[9px] font-black tracking-wider bg-amber-400 text-amber-950 shadow-md border border-amber-200"
        >
          MAX
        </span>
      )}
      {isSpecialAce && aceChoice === 'LOW' && !showBack && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 z-20 px-1.5 py-0.5 rounded-full text-[9px] font-black tracking-wider bg-slate-800 text-slate-200 shadow-md border border-slate-500"
        >
          MIN
        </span>
      )}
      {isSpecialAce && aceChoice === 'LOW' && !showBack && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[inherit] bg-slate-950/35 mix-blend-multiply"
        />
      )}
    </>
  );

  const baseCardName =
    showBack || !card ? 'Carta coperta' : `${VALUE_LABELS[card.value]} di ${SUIT_META[card.suit].label}`;

  if (onClick) {
    const buttonAriaLabel =
      ariaLabel ??
      (showBack || !card
        ? 'Carta coperta'
        : interactive && !disabled
          ? `Gioca ${baseCardName}`
          : baseCardName);

    return (
      <button
        ref={buttonRef}
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={buttonAriaLabel}
        aria-expanded={ariaExpanded}
        className={`relative block shrink-0 ${sizeClass} ${aceEffectClass || ringClass} ${interactiveClass} transition-transform ${className}`}
      >
        {cardInner}
        {badges}
      </button>
    );
  }

  const staticAriaLabel =
    ariaLabel ??
    (showBack || !card
      ? 'Carta coperta'
      : isSpecialAce && aceChoice === 'HIGH'
        ? `${baseCardName}, valore massimo`
        : isSpecialAce && aceChoice === 'LOW'
          ? `${baseCardName}, valore minimo`
          : baseCardName);

  return (
    <div
      role={decorative ? undefined : 'img'}
      aria-label={decorative ? undefined : staticAriaLabel}
      aria-hidden={decorative ? true : undefined}
      className={`relative shrink-0 ${sizeClass} ${aceEffectClass || ringClass} ${className}`}
    >
      {cardInner}
      {badges}
    </div>
  );
}
