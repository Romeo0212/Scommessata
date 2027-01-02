import { useEffect, useRef, useState } from 'react';

export interface TimerWindow {
  deadlineMs: number;
  totalMs: number;
}

export interface CountdownRingProps {
  deadlineMs: number;
  totalMs: number;
  clockOffsetMs?: number;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  urgentThresholdSec?: number;
  className?: string;
  title?: string;
}

const SIZE_CONFIG = {
  xs: { box: 26, radius: 10, stroke: 2.5, textClass: 'text-[9px]' },
  sm: { box: 34, radius: 13.5, stroke: 3, textClass: 'text-[10px]' },
  md: { box: 44, radius: 18, stroke: 3.5, textClass: 'text-xs' },
  lg: { box: 54, radius: 22.5, stroke: 4, textClass: 'text-sm' },
} as const;

type Tone = 'emerald' | 'amber' | 'rose';

const TONE_STYLES: Record<Tone, { stroke: string; text: string; glow: string }> = {
  emerald: {
    stroke: '#34d399',
    text: 'text-emerald-200',
    glow: 'drop-shadow-[0_0_6px_rgba(52,211,153,0.6)]',
  },
  amber: {
    stroke: '#fbbf24',
    text: 'text-amber-200',
    glow: 'drop-shadow-[0_0_6px_rgba(251,191,36,0.65)]',
  },
  rose: {
    stroke: '#fb7185',
    text: 'text-rose-200',
    glow: 'drop-shadow-[0_0_8px_rgba(244,63,94,0.85)]',
  },
};

/**
 * Circular SVG countdown indicator whose luminous border shrinks smoothly at 60fps
 * via requestAnimationFrame + stroke-dashoffset, shifting emerald -> amber -> rose
 * in the final seconds.
 */
export function CountdownRing({
  deadlineMs,
  totalMs,
  clockOffsetMs = 0,
  size = 'md',
  urgentThresholdSec = 5,
  className = '',
  title = 'Tempo rimasto',
}: CountdownRingProps) {
  const cfg = SIZE_CONFIG[size];
  const circumference = 2 * Math.PI * cfg.radius;
  const circleRef = useRef<SVGCircleElement | null>(null);

  const computeState = () => {
    const serverNow = Date.now() + clockOffsetMs;
    const remainingMs = Math.max(0, deadlineMs - serverNow);
    const effectiveTotal = Math.max(totalMs, 1);
    const progress = Math.max(0, Math.min(1, remainingMs / effectiveTotal));
    const seconds = Math.ceil(remainingMs / 1000);
    let tone: Tone;
    if (urgentThresholdSec > 0 && seconds <= urgentThresholdSec) {
      tone = 'rose';
    } else if (progress <= 0.45) {
      tone = 'amber';
    } else {
      tone = 'emerald';
    }
    return { progress, seconds, tone };
  };

  const initial = computeState();
  const [seconds, setSeconds] = useState(initial.seconds);
  const [tone, setTone] = useState<Tone>(initial.tone);

  useEffect(() => {
    let frameId = 0;
    let lastSeconds = -1;
    let lastTone: Tone | null = null;

    const tick = () => {
      const serverNow = Date.now() + clockOffsetMs;
      const remainingMs = Math.max(0, deadlineMs - serverNow);
      const effectiveTotal = Math.max(totalMs, 1);
      const progress = Math.max(0, Math.min(1, remainingMs / effectiveTotal));
      const sec = Math.ceil(remainingMs / 1000);

      if (circleRef.current) {
        circleRef.current.style.strokeDashoffset = `${circumference * (1 - progress)}`;
      }

      let nextTone: Tone;
      if (urgentThresholdSec > 0 && sec <= urgentThresholdSec) {
        nextTone = 'rose';
      } else if (progress <= 0.45) {
        nextTone = 'amber';
      } else {
        nextTone = 'emerald';
      }

      if (sec !== lastSeconds) {
        lastSeconds = sec;
        setSeconds(sec);
      }
      if (nextTone !== lastTone) {
        lastTone = nextTone;
        setTone(nextTone);
      }

      if (remainingMs > 0) {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [deadlineMs, totalMs, clockOffsetMs, circumference, urgentThresholdSec]);

  const styles = TONE_STYLES[tone];
  const isUrgent = tone === 'rose';

  return (
    <div
      role="img"
      title={title}
      aria-label={`${title}: ${seconds} ${seconds === 1 ? 'secondo' : 'secondi'}`}
      style={{ width: cfg.box, height: cfg.box }}
      className={`relative inline-flex items-center justify-center rounded-full bg-[#091812]/90 shrink-0 select-none ${
        isUrgent ? 'animate-pulse' : ''
      } ${className}`}
    >
      <svg
        width={cfg.box}
        height={cfg.box}
        viewBox={`0 0 ${cfg.box} ${cfg.box}`}
        aria-hidden="true"
        focusable="false"
        className={`-rotate-90 ${styles.glow}`}
      >
        <circle
          cx={cfg.box / 2}
          cy={cfg.box / 2}
          r={cfg.radius}
          fill="none"
          stroke="rgba(255, 244, 214, 0.14)"
          strokeWidth={cfg.stroke}
        />
        <circle
          ref={circleRef}
          cx={cfg.box / 2}
          cy={cfg.box / 2}
          r={cfg.radius}
          fill="none"
          stroke={styles.stroke}
          strokeWidth={cfg.stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - initial.progress)}
        />
      </svg>
      <span
        aria-hidden="true"
        className={`absolute inset-0 flex items-center justify-center font-extrabold tabular-nums leading-none ${cfg.textClass} ${styles.text}`}
      >
        {seconds}s
      </span>
    </div>
  );
}
