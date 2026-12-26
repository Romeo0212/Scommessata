import type { Suit } from '@scommessata/engine';

interface SuitIconProps {
  suit: Suit;
  className?: string;
}

export function SuitIcon({ suit, className = 'w-6 h-6' }: SuitIconProps) {
  switch (suit) {
    case 'DENARI':
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
          <circle cx="32" cy="32" r="26" fill="#f59e0b" stroke="#92400e" strokeWidth="3.5" />
          <circle cx="32" cy="32" r="19" fill="#fde68a" stroke="#b45309" strokeWidth="2" />
          <path
            d="M32 14 L35.8 25.2 L47.5 22 L39.5 31.2 L49 38.5 L37 39.2 L35.2 50.5 L32 40 L28.8 50.5 L27 39.2 L15 38.5 L24.5 31.2 L16.5 22 L28.2 25.2 Z"
            fill="#b45309"
          />
          <circle cx="32" cy="32" r="4.5" fill="#fef3c7" />
        </svg>
      );
    case 'COPPE':
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
          <path
            d="M16 14 H48 C48 29 41 36 32 37 C23 36 16 29 16 14 Z"
            fill="#dc2626"
            stroke="#7f1d1d"
            strokeWidth="3"
          />
          <path d="M21 18 H43 C43 26 38 31 32 32 C26 31 21 26 21 18 Z" fill="#fca5a5" opacity="0.55" />
          <rect x="27" y="36" width="10" height="12" rx="2" fill="#f59e0b" stroke="#7f1d1d" strokeWidth="2.5" />
          <path d="M20 48 H44 L47 54 H17 Z" fill="#b91c1c" stroke="#7f1d1d" strokeWidth="2.5" />
        </svg>
      );
    case 'SPADE':
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
          <path
            d="M32 6 L39 18 L36 42 H28 L25 18 Z"
            fill="#2563eb"
            stroke="#1e3a8a"
            strokeWidth="2.5"
            strokeLinejoin="round"
          />
          <line x1="32" y1="10" x2="32" y2="41" stroke="#bfdbfe" strokeWidth="2.5" />
          <rect x="18" y="40" width="28" height="6" rx="3" fill="#f59e0b" stroke="#1e3a8a" strokeWidth="2.5" />
          <rect x="28.5" y="46" width="7" height="10" rx="2" fill="#1e3a8a" />
          <circle cx="32" cy="57" r="4" fill="#f59e0b" stroke="#1e3a8a" strokeWidth="2" />
        </svg>
      );
    case 'BASTONI':
      return (
        <svg viewBox="0 0 64 64" className={className} aria-hidden="true" focusable="false">
          <path
            d="M32 8 C39 8 43 13 42 20 L38 40 L39 54 C39 56 36 58 32 58 C28 58 25 56 25 54 L26 40 L22 20 C21 13 25 8 32 8 Z"
            fill="#15803d"
            stroke="#14532d"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <path d="M27 22 C31 20 35 20 38 22" stroke="#86efac" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <path d="M27 33 C31 31 35 31 37 33" stroke="#86efac" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          <circle cx="29" cy="14" r="2.2" fill="#fef08a" />
          <circle cx="35" cy="17" r="2" fill="#bbf7d0" />
        </svg>
      );
  }
}
