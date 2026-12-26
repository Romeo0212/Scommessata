# Scommessata

Web app responsive (desktop e mobile) per giocare al gioco di carte italiano **Scommessata** (mazzo da 40 carte) con interfaccia 2.5D, modalità offline contro bot e lobby private multiplayer in tempo reale.

**Demo live:** [scommessata.romeocalearo.workers.dev](https://scommessata.romeocalearo.workers.dev)

---

## Funzionalità principali

- **Modalità offline `Vs Bot`:** eseguita interamente lato client (da 2 a 8 giocatori), con **3 livelli di difficoltà** (*Facile*, *Medio*, *Difficile*), preset misto e possibilità di impostare la difficoltà **individualmente per ogni singolo bot**.
- **Lobby private multiplayer:** creazione e accesso tramite codice stanza a 5 caratteri o link di invito diretto (`?room=CODICE`), con possibilità di aggiungere bot configurabili per completare il tavolo.
- **Manche da 1 carta alla cieca con anti-cheat server-side:** durante la fase di scommessa nella manche da 1 carta, il server invia a ciascun client una vista proiettata (`getPlayerView`) che include le carte scoperte degli avversari ma nasconde (`null`) la propria carta fino alla rivelazione.
- **Timer e ritmo configurabili:** in lobby l'host può configurare il timer di turno (`Off`, `20s`, `30s`, `45s`) e la pausa a fine mano (`3s`, `5s` oppure avanzamento manuale dell'host), oltre a vite iniziali (`1–15`) e modalità di fine partita.
- **Riconnessione automatica (`sessionToken`):** gestione resiliente di ricaricamenti pagina e cadute di rete tramite token di sessione persistente (con isolamento multi-scheda tramite Web Locks API).
- **Gestione disconnessioni in partita:** l'host può sostituire un giocatore disconnesso con un bot senza interrompere la partita, oppure rimuovere i disconnessi in lobby.
- **UI 2.5D responsive:** tavolo in prospettiva, carte a ventaglio, animazioni fisiche con Framer Motion, flip 3D per la manche alla cieca, selettore immediato `MAX`/`MIN` per l'Asso di Denari e sistema drop-in per immagini personalizzate in `apps/web/public/cards/` con fallback vettoriale automatico.
- **Statistiche locali separate:** salvate in `localStorage` e suddivise tra **`Vs Bot`** e **`Amici`** (partite giocate, vittorie singole ed ex-aequo, precisione scommesse, media vite perse per manche e percentuale di successo nella manche alla cieca).

---

## Regole della Scommessata in breve

- **Mazzo:** 40 carte italiane (4 semi × valori da `1` Asso a `10` Re). Nessuna regola stile Briscola (il `3` vale `3`, l'Asso vale `1`) e nessun obbligo di rispondere al seme.
- **Gerarchia fissa dei semi:** `Denari > Coppe > Spade > Bastoni`. Vince sempre il seme più forte; a parità di seme, vince il valore numerico più alto.
- **Asso di Denari (`MAX` / `MIN`):** chi lo gioca (o lo rivela nella manche alla cieca) sceglie se farlo valere come **Massima** (batte anche il Re di Denari) oppure **Minima** (perde anche contro l'Asso di Bastoni).
- **Sequenza delle manche:** si distribuiscono ciclicamente **5 → 4 → 3 → 2 → 1 (alla cieca)** carte, rimescolando l'intero mazzo prima di ogni manche. Con esattamente 5 giocatori attivi, al passaggio dalla manche da `1` a quella da `5` il mazziere salta un posto per evitare che lo stesso giocatore dichiari sempre per ultimo sullo stesso numero di carte.
- **Scommesse e vincolo del mazziere:** a turno ciascuno dichiara quante mani conta di vincere (`0..C`). Il mazziere (ultimo a dichiarare) **non può** scegliere il numero che renderebbe la somma delle dichiarazioni uguale al numero di carte della manche (`C`).
- **Calcolo penalità e vittoria:** a fine manche ogni giocatore perde un numero di vite pari allo scarto `|scommessa - mani|`. La partita può terminare al primo giocatore che arriva a `<= 0` vite (`first_out`), dopo un numero fisso di giri completi (`fixed_cycles`) o a eliminazione fino all'ultimo rimasto (`last_standing`, con spettatori a carte scoperte). In caso di parità al primo posto la vittoria è sempre **ex-aequo**.

---

## Architettura e Tech Stack

Il repository è strutturato come **monorepo TypeScript** (npm workspaces) per condividere regole, tipi, bot AI e protocollo multiplayer tra frontend e backend:

```text
scommessata/
├── packages/
│   └── engine/      # Motore di gioco puro, Bot AI (3 livelli), anti-cheat view, protocollo e test Vitest
├── apps/
│   ├── server/      # Backend autorevole su Cloudflare Workers + Durable Objects SQLite (partyserver)
│   └── web/         # Frontend SPA 2.5D (React, Vite, Tailwind CSS, Framer Motion, partysocket)
├── SPEC.md          # Specifica tecnica e di gioco completa
└── package.json     # Script e configurazione workspaces
```

- **`packages/engine` (`@scommessata/engine`):** TypeScript puro senza dipendenze DOM o di rete; espone FSM di gioco, gerarchia carte, bot su 3 livelli, funzione di sanitizzazione `getPlayerView`, tipi del protocollo WebSocket e suite di test unitari con **Vitest**.
- **`apps/server` (`@scommessata/server`):** Cloudflare Worker con Durable Object SQLite (`ScommessataRoom`, via `partyserver`), WebSocket hibernation e Durable Object Alarms per timer di turno, pause di fine mano e turni dei bot; testato con **Vitest**.
- **`apps/web` (`@scommessata/web`):** React 19, TypeScript, Vite, Tailwind CSS v4, Framer Motion, Lucide React e `partysocket`. Supporta asset grafici personalizzati configurabili in `apps/web/src/config/cardsConfig.ts`.

---

## Sviluppo locale e Deploy

### Requisiti

- **Node.js `>= 22.19`** (e npm)

### Avvio e verifica in locale

```bash
# Installa tutte le dipendenze del monorepo
npm install

# Avvia in parallelo backend (porta 8787) e frontend Vite
npm run dev:all

# Esegue i test unitari (engine + server)
npm test

# Verifica i tipi TypeScript su tutto il workspace
npm run typecheck

# Compila engine, server (dry-run Wrangler) e bundle web
npm run build
```

Per avviare solo il frontend in modalità offline è disponibile anche `npm run dev`.

### Deploy su Cloudflare Workers

Il progetto è configurato per il deploy su Cloudflare Workers tramite Wrangler (`apps/server/wrangler.jsonc` e `apps/web/wrangler.jsonc`):

1. **Deploy del backend (`apps/server`):**
   ```bash
   npm --workspace=@scommessata/engine run build
   cd apps/server
   npx wrangler deploy
   ```
   Il Worker pubblica il Durable Object SQLite `ScommessataRoom` e l'endpoint `/health`.

2. **Build e deploy del frontend (`apps/web`):**
   Imposta la variabile d'ambiente `VITE_SERVER_HOST` sull'host del Worker server (senza prefisso `https://`, ad esempio `scommessata-server.<subdomain>.workers.dev`), quindi compila e pubblica gli asset statici:
   ```bash
   cd apps/web
   VITE_SERVER_HOST=scommessata-server.<subdomain>.workers.dev npm run build
   npx wrangler deploy
   ```

---

## Roadmap

- [x] **Milestone 1 — Core & Offline `Vs Bot`:** monorepo TypeScript, motore puro con unit test Vitest, bot a 3 livelli con difficoltà individuale, UI 2.5D responsive, fallback vettoriale carte e statistiche locali.
- [x] **Milestone 2 — Lobby Private Multiplayer:** backend autorevole su Cloudflare Workers + Durable Objects SQLite (`partyserver`), codici/link invito (`?room=`), stato sanitizzato anti-cheat, timer configurabili, riconnessione automatica con `sessionToken` e sostituzione disconnessi con bot.
- [ ] **Milestone 3 — Account, Cloud & Polish:**
  - Account opzionali e sincronizzazione statistiche su **Cloudflare D1**
  - Restyling grafico delle carte con mazzo illustrato dedicato
  - Effetti audio disattivabili e supporto PWA mobile
