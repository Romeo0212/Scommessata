import { Fragment, useRef } from 'react';
import { motion } from 'framer-motion';
import { ChevronRight, EyeOff, ListOrdered, Repeat2, Sparkles, X } from 'lucide-react';
import { useDialogAccessibility } from '../hooks/useDialogAccessibility';
import { SuitIcon } from './SuitIcon';

interface RulesModalProps {
  onClose: () => void;
}

export function RulesModal({ onClose }: RulesModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogAccessibility(dialogRef, { onClose });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 bg-black/70 backdrop-blur-sm">
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-modal-title"
        tabIndex={-1}
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        className="parlor-panel w-full max-w-lg sm:max-w-2xl max-h-[calc(100dvh-1.25rem)] sm:max-h-[90dvh] flex flex-col rounded-2xl text-amber-50 overflow-hidden outline-none"
      >
        <div className="flex items-center justify-between px-3.5 py-2.5 sm:px-5 sm:py-3.5 border-b border-white/10 shrink-0">
          <h2
            id="rules-modal-title"
            className="font-display text-base sm:text-lg font-bold tracking-tight text-amber-100"
          >
            Regole rapide
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-amber-100/80 hover:text-amber-50 hover:bg-white/10 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
            aria-label="Chiudi regole"
          >
            <X aria-hidden="true" className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto parlor-scrollbar p-3 sm:p-5 space-y-2.5 sm:space-y-3 text-amber-50/90">
          <p className="text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-amber-50/90">
            In ogni <strong className="font-semibold text-amber-200">manche</strong> si giocano tante{' '}
            <strong className="font-semibold text-amber-200">mani</strong> quante sono le carte
            distribuite (1 carta a testa per{' '}
            <strong className="font-semibold text-amber-200">mano</strong>: la più forte la vince e
            apre la successiva). Prima di iniziare dichiari quante{' '}
            <strong className="font-semibold text-amber-200">mani</strong> pensi di vincere:
            l&apos;obiettivo è indovinare il numero esatto per non perdere vite.
          </p>

          <section className="space-y-1.5 sm:space-y-2">
            <h3 className="text-[11px] sm:text-xs font-bold uppercase tracking-wider text-amber-300">
              Gerarchia semi (nessun obbligo di risposta)
            </h3>
            <div className="flex items-center justify-between sm:justify-around gap-1 bg-black/25 rounded-xl px-2.5 py-2 sm:px-4 sm:py-2.5 border border-white/10">
              {(['DENARI', 'COPPE', 'SPADE', 'BASTONI'] as const).map((suit, idx) => (
                <Fragment key={suit}>
                  <div className="flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 min-w-0">
                    <SuitIcon suit={suit} className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
                    <span className="font-semibold text-[10px] sm:text-xs leading-none tracking-wide">
                      {suit}
                    </span>
                  </div>
                  {idx < 3 && (
                    <ChevronRight
                      aria-hidden="true"
                      className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-300/90 shrink-0"
                    />
                  )}
                </Fragment>
              ))}
            </div>
            <p className="text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-amber-100/85">
              Vince sempre il seme più forte; a parità di seme vince il numero più alto (Asso=1, 2..7, Fante=8, Cavallo=9, Re=10). Nessuna regola di Briscola.
            </p>
          </section>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
            <section className="flex gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-xl bg-amber-500/10 border border-amber-400/25">
              <Sparkles aria-hidden="true" className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h3 className="font-bold text-amber-200 text-[11px] sm:text-xs uppercase tracking-wider">
                  Asso di Denari
                </h3>
                <p className="text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-amber-50/90 mt-0.5">
                  Quando lo giochi (o dopo la rivelazione nella manche alla cieca) scegli se farlo
                  valere come <strong>carta più forte del mazzo</strong> (sopra il Re di Denari) o{' '}
                  <strong>più debole</strong> (sotto l&apos;Asso di Bastoni).
                </p>
              </div>
            </section>

            <section className="flex gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-xl bg-white/5 border border-white/10">
              <ListOrdered aria-hidden="true" className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300/90 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h3 className="font-bold text-amber-300 text-[11px] sm:text-xs uppercase tracking-wider">
                  Scommesse e vincolo del mazziere
                </h3>
                <p className="text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-amber-50/90 mt-0.5">
                  Sequenza <strong>5 → 4 → 3 → 2 → 1 (alla cieca)</strong>, rimescolando a ogni manche.
                  Il mazziere (ultimo a dichiarare) non può scegliere un numero tale che la somma delle scommesse uguagli le carte della manche.
                </p>
              </div>
            </section>

            <section className="flex gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-xl bg-white/5 border border-white/10">
              <EyeOff aria-hidden="true" className="w-4 h-4 sm:w-5 sm:h-5 text-sky-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h3 className="font-bold text-sky-200 text-[11px] sm:text-xs uppercase tracking-wider">
                  Manche da 1 carta alla cieca
                </h3>
                <p className="text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-amber-50/90 mt-0.5">
                  Vedi le carte di tutti gli avversari ma non la tua. Dopo le scommesse le carte si girano insieme; chi ha l&apos;Asso di Denari decide se giocarlo MAX o MIN.
                </p>
              </div>
            </section>

            <section className="flex gap-2.5 sm:gap-3 p-2.5 sm:p-3 rounded-xl bg-white/5 border border-white/10">
              <Repeat2 aria-hidden="true" className="w-4 h-4 sm:w-5 sm:h-5 text-emerald-300 shrink-0 mt-0.5" />
              <div className="min-w-0">
                <h3 className="font-bold text-emerald-200 text-[11px] sm:text-xs uppercase tracking-wider">
                  Vite e punteggio
                </h3>
                <p className="text-[11px] sm:text-xs leading-snug sm:leading-relaxed text-amber-50/90 mt-0.5">
                  A fine manche perdi <strong>1 vita</strong> per ogni mano di scarto (in più o in
                  meno rispetto alla scommessa). La fine partita dipende dalla modalità scelta. Con
                  5 giocatori attivi a inizio giro, il mazziere salta un posto.
                </p>
              </div>
            </section>
          </div>

          <p className="pt-2 border-t border-white/10 text-[10px] sm:text-[11px] leading-snug text-amber-100/75">
            <strong className="font-semibold text-amber-200">Privacy:</strong> nessun cookie di
            profilazione o tracker. Nickname e statistiche restano salvati solo nel tuo browser; le
            stanze multiplayer girano temporaneamente su Cloudflare.
          </p>
        </div>
      </motion.div>
    </div>
  );
}
