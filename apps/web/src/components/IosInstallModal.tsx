import { useRef } from 'react';
import { motion } from 'framer-motion';
import { PlusSquare, Share, Smartphone, X } from 'lucide-react';
import { useDialogAccessibility } from '../hooks/useDialogAccessibility';

interface IosInstallModalProps {
  onClose: () => void;
}

export function IosInstallModal({ onClose }: IosInstallModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogAccessibility(dialogRef, { onClose });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ios-install-modal-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        className="parlor-panel w-full max-w-sm flex flex-col rounded-2xl text-amber-50 overflow-hidden outline-none"
      >
        <div className="flex items-center justify-between px-4 py-3 border-b border-white/10 shrink-0">
          <div className="flex items-center gap-2">
            <Smartphone aria-hidden="true" className="w-4 h-4 text-amber-300" />
            <h2
              id="ios-install-modal-title"
              className="font-display text-base font-bold tracking-tight text-amber-100"
            >
              Installa Scommessata
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-amber-100/80 hover:text-amber-50 hover:bg-white/10 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            aria-label="Chiudi istruzioni di installazione"
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 space-y-3 text-xs leading-relaxed text-amber-50/90">
          <p className="text-amber-100/85">
            Aggiungi Scommessata alla schermata Home per giocarci a tutto schermo, anche offline in
            modalità <strong className="font-semibold text-amber-200">Vs Bot</strong>.
          </p>

          <ol className="space-y-2.5 list-none p-0 m-0">
            <li className="flex items-start gap-2.5 rounded-xl bg-black/25 border border-amber-200/15 p-2.5">
              <span
                aria-hidden="true"
                className="w-5 h-5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5"
              >
                1
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-amber-100 flex items-center gap-1.5">
                  <span>Tocca Condividi</span>
                  <Share aria-hidden="true" className="w-3.5 h-3.5 text-sky-300 shrink-0" />
                </p>
                <p className="text-[11px] text-amber-100/75 mt-0.5">
                  Premi l&apos;icona di condivisione nella barra di Safari.
                </p>
              </div>
            </li>

            <li className="flex items-start gap-2.5 rounded-xl bg-black/25 border border-amber-200/15 p-2.5">
              <span
                aria-hidden="true"
                className="w-5 h-5 rounded-full bg-amber-400/20 border border-amber-300/40 text-amber-200 font-bold text-[11px] flex items-center justify-center shrink-0 mt-0.5"
              >
                2
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-amber-100 flex items-center gap-1.5">
                  <span>Aggiungi alla schermata Home</span>
                  <PlusSquare aria-hidden="true" className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                </p>
                <p className="text-[11px] text-amber-100/75 mt-0.5">
                  Scorri il menu, seleziona <strong className="text-amber-200">Aggiungi alla schermata Home</strong> e conferma con <strong className="text-amber-200">Aggiungi</strong>.
                </p>
              </div>
            </li>
          </ol>

          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 rounded-xl bg-amber-400/20 hover:bg-amber-400/30 border border-amber-300/35 text-amber-100 font-bold text-xs transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
          >
            Ho capito
          </button>
        </div>
      </motion.div>
    </div>
  );
}
