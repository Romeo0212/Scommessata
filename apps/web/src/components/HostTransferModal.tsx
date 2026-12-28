import { useRef } from 'react';
import { motion } from 'framer-motion';
import { Crown, Shuffle, User, X } from 'lucide-react';
import type { NextHostChoice } from '@scommessata/engine';
import { useDialogAccessibility } from '../hooks/useDialogAccessibility';

export interface HostTransferCandidate {
  id: string;
  name: string;
}

interface HostTransferModalProps {
  candidates: HostTransferCandidate[];
  context: 'lobby' | 'game';
  onSelectHost: (nextHostId: NextHostChoice) => void;
  onCancel: () => void;
}

export function HostTransferModal({
  candidates,
  context,
  onSelectHost,
  onCancel,
}: HostTransferModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogAccessibility(dialogRef, { onClose: onCancel });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onCancel();
        }
      }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="host-transfer-modal-title"
        aria-describedby="host-transfer-modal-desc"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        className="parlor-panel w-full max-w-sm rounded-2xl text-amber-50 overflow-hidden outline-none shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/10">
          <div className="flex items-center gap-2 min-w-0">
            <Crown aria-hidden="true" className="w-4 h-4 text-amber-300 shrink-0" />
            <h2
              id="host-transfer-modal-title"
              className="font-display text-base font-bold tracking-tight text-amber-100 leading-tight"
            >
              A chi vuoi passare il ruolo di Host?
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Chiudi scelta nuovo Host"
            className="p-1.5 rounded-lg text-amber-100/80 hover:text-amber-50 hover:bg-white/10 transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            <X aria-hidden="true" className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <p
            id="host-transfer-modal-desc"
            className="text-xs text-amber-100/80 leading-relaxed"
          >
            {context === 'lobby'
              ? 'Seleziona il giocatore che erediterà il ruolo di Host prima di uscire dalla lobby.'
              : 'Uscendo dalla partita il tuo posto passerà a un bot. Seleziona chi erediterà il ruolo di Host.'}
          </p>

          <ul
            aria-label="Giocatori umani connessi"
            className="space-y-1.5 max-h-52 overflow-y-auto parlor-scrollbar list-none p-0 m-0"
          >
            {candidates.map((candidate) => (
              <li key={candidate.id}>
                <button
                  type="button"
                  onClick={() => onSelectHost(candidate.id)}
                  className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-black/30 hover:bg-amber-400/18 border border-amber-200/20 hover:border-amber-300/55 text-left transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <User aria-hidden="true" className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-amber-50 truncate">
                      {candidate.name}
                    </span>
                  </span>
                  <span className="text-[11px] font-bold text-amber-300 shrink-0">
                    Passa ed esci
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <div className="pt-2 border-t border-white/10 flex flex-col gap-2">
            <button
              type="button"
              onClick={() => onSelectHost('random')}
              className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl bg-gradient-to-b from-amber-300/95 to-amber-500/90 hover:from-amber-200 hover:to-amber-400 text-amber-950 font-extrabold text-xs sm:text-sm shadow transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
            >
              <Shuffle aria-hidden="true" className="w-3.5 h-3.5" />
              Scegli a caso ed esci
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="w-full py-2 px-3 rounded-xl bg-black/30 hover:bg-white/10 border border-amber-200/18 text-amber-100 text-xs font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            >
              Annulla
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
