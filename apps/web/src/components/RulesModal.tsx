import { motion } from 'framer-motion';
import { EyeOff, Repeat2, Sparkles, X } from 'lucide-react';
import { SuitIcon } from './SuitIcon';

interface RulesModalProps {
  onClose: () => void;
}

export function RulesModal({ onClose }: RulesModalProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.94, y: 12 }}
        className="w-full max-w-lg rounded-2xl border border-amber-400/25 bg-[#0c201b] text-amber-50 shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <h2 className="text-lg font-bold tracking-tight text-amber-200">Regole rapide</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-amber-100/70 hover:text-amber-50 hover:bg-white/10 transition"
            aria-label="Chiudi regole"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-sm leading-relaxed text-amber-50/90 max-h-[75vh] overflow-y-auto">
          <section className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
              Gerarchia semi (nessun obbligo di risposta)
            </h3>
            <div className="flex flex-wrap items-center gap-2 bg-black/25 rounded-xl p-3 border border-white/10">
              {(['DENARI', 'COPPE', 'SPADE', 'BASTONI'] as const).map((suit, idx) => (
                <div key={suit} className="flex items-center gap-1.5">
                  <SuitIcon suit={suit} className="w-5 h-5" />
                  <span className="font-semibold text-xs">{suit}</span>
                  {idx < 3 && <span className="text-amber-300 font-bold ml-1">&gt;</span>}
                </div>
              ))}
            </div>
            <p className="text-xs text-amber-100/75">
              Vince sempre il seme più forte; a parità di seme vince il numero più alto (Asso=1, 2..7, Fante=8, Cavallo=9, Re=10). Nessuna regola di Briscola.
            </p>
          </section>

          <section className="flex gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-400/25">
            <Sparkles className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-amber-200 text-xs uppercase tracking-wider">
                Asso di Denari
              </h3>
              <p className="text-xs text-amber-50/85 mt-0.5">
                Quando lo giochi (o dopo la rivelazione nella mano alla cieca) scegli se vale come{' '}
                <strong>Massima (41)</strong> sopra il Re di Denari o{' '}
                <strong>Minima (0)</strong> sotto l&apos;Asso di Bastoni.
              </p>
            </div>
          </section>

          <section className="space-y-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-amber-300">
              Scommesse e vincolo del mazziere
            </h3>
            <p className="text-xs text-amber-50/85">
              Si gioca con sequenza <strong>5 → 4 → 3 → 2 → 1 (alla cieca)</strong>, rimescolando a ogni manche.
              Il mazziere (ultimo a dichiarare) non può scegliere un numero tale che la somma delle scommesse uguagli il numero di carte della manche.
            </p>
          </section>

          <section className="flex gap-3 p-3 rounded-xl bg-white/5 border border-white/10">
            <EyeOff className="w-5 h-5 text-sky-300 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-sky-200 text-xs uppercase tracking-wider">
                Manche da 1 carta alla cieca
              </h3>
              <p className="text-xs text-amber-50/85 mt-0.5">
                Vedi le carte di tutti gli avversari ma non la tua. Dopo le scommesse le carte si girano insieme; chi ha l&apos;Asso di Denari decide se giocarlo MAX o MIN.
              </p>
            </div>
          </section>

          <section className="flex gap-3 p-3 rounded-xl bg-white/5 border border-white/10">
            <Repeat2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-bold text-emerald-200 text-xs uppercase tracking-wider">
                Vite e regola dei 5 giocatori
              </h3>
              <p className="text-xs text-amber-50/85 mt-0.5">
                A fine manche perdi <strong>|scommessa − prese|</strong> vite. Se riparti da 5 carte con esattamente 5 giocatori attivi, il mazziere salta un posto (+2) per evitare ripetizioni.
              </p>
            </div>
          </section>
        </div>
      </motion.div>
    </div>
  );
}
