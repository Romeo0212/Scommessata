import { motion } from 'framer-motion';
import { Loader2, RefreshCw, X } from 'lucide-react';

interface PwaUpdateBannerProps {
  isUpdating: boolean;
  onUpdate: () => void;
  onDismiss: () => void;
}

export function PwaUpdateBanner({
  isUpdating,
  onUpdate,
  onDismiss,
}: PwaUpdateBannerProps) {
  return (
    <div className="fixed inset-x-3 bottom-[calc(0.75rem+env(safe-area-inset-bottom))] sm:inset-x-auto sm:right-[calc(1rem+env(safe-area-inset-right))] sm:bottom-[calc(1rem+env(safe-area-inset-bottom))] z-[60] flex justify-center sm:justify-end pointer-events-none">
      <motion.div
        role="status"
        aria-live="polite"
        aria-atomic="true"
        initial={{ opacity: 0, y: 12, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 12, scale: 0.98 }}
        transition={{ duration: 0.2, ease: 'easeOut' }}
        className="pointer-events-auto flex items-center gap-2 sm:gap-2.5 max-w-full px-3 py-2 rounded-2xl bg-[#10261e]/95 border border-amber-300/45 text-amber-50 shadow-[0_14px_36px_rgba(0,0,0,0.65)] backdrop-blur-md"
      >
        <RefreshCw aria-hidden="true" className="w-4 h-4 text-amber-300 shrink-0" />
        <span className="text-xs sm:text-[13px] font-semibold text-amber-50 leading-snug">
          Nuova versione disponibile
        </span>
        <button
          type="button"
          disabled={isUpdating}
          aria-busy={isUpdating}
          onClick={onUpdate}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-300 disabled:bg-amber-400/75 text-amber-950 font-extrabold text-xs leading-none shadow transition cursor-pointer disabled:cursor-wait shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300 focus-visible:ring-offset-2 focus-visible:ring-offset-[#10261e]"
        >
          {isUpdating ? (
            <>
              <Loader2 aria-hidden="true" className="w-3.5 h-3.5 animate-spin" />
              <span>Aggiorno…</span>
            </>
          ) : (
            <span>Aggiorna</span>
          )}
        </button>
        <button
          type="button"
          disabled={isUpdating}
          onClick={onDismiss}
          aria-label="Chiudi avviso aggiornamento"
          title="Chiudi avviso aggiornamento"
          className="p-1.5 -mr-1 rounded-lg text-amber-200/85 hover:text-amber-50 hover:bg-white/10 disabled:opacity-45 disabled:cursor-not-allowed transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <X aria-hidden="true" className="w-3.5 h-3.5" />
        </button>
      </motion.div>
    </div>
  );
}
