# Scommessata — Specifica Tecnica e di Gioco

## 1. Obiettivo del Progetto
Web app responsiva (desktop e mobile) per giocare a **"Scommessata"**, gioco di carte italiano con mazzo da 40 carte.
Modalità supportate:
1. **Partita vs Bot** (eseguita interamente lato client, offline-ready, con 3 livelli di difficoltà).
2. **Lobby Privata Multiplayer** (codice/link invito, regole configurabili, possibilità di riempire i posti vuoti con bot).
3. **Accesso Ospite + Account Opzionale** (gioco immediato senza registrazione; account opzionale per salvare statistiche persistenti).

---

## 2. Architettura e Stack Tecnologico (Free Tier)
Monorepo TypeScript (npm/pnpm workspaces) per condividere motore, tipi e logica dei bot tra client e server:

- `packages/engine`: Motore di gioco puro in TypeScript (zero dipendenze DOM o di rete), Bot AI (3 livelli) e suite di unit test con **Vitest**.
- `apps/web`: Frontend in **React + Vite + TypeScript + Tailwind CSS + Framer Motion**, ospitabile gratuitamente su **Cloudflare Pages**.
- `apps/server` *(Milestone 2+)*: Backend multiplayer autorevole con **Cloudflare Workers + Durable Objects** (`partyserver` / `partysocket`) e **Cloudflare D1** *(Milestone 3)* per account e statistiche.

---

## 3. Regole Formali di Gioco

### 3.1 Mazzo e Gerarchia delle Carte
- Mazzo italiano da **40 carte**: 4 semi × 10 valori (`1` = Asso, `2..7`, `8` = Fante, `9` = Cavallo, `10` = Re). Nessuna regola stile Briscola (il 3 vale 3; l'Asso vale sempre 1).
- **Ordine dei semi** (dal più forte al più debole): `DENARI > COPPE > SPADE > BASTONI`.
- **Confronto tra carte:** NON esiste obbligo di rispondere al seme e NON esiste briscola variabile. Vince sempre il **seme più forte**, e a parità di seme il **numero più alto**.
- **Valore numerico univoco (`power`):**
  - `BASTONI`: 1 (Asso) .. 10 (Re)
  - `SPADE`: 11 (Asso) .. 20 (Re)
  - `COPPE`: 21 (Asso) .. 30 (Re)
  - `DENARI`: 32 (Due) .. 40 (Re)
- **Carta speciale — Asso di Denari (`1_DENARI`):**
  - Quando viene giocato (o rivelato nella mano alla cieca), il proprietario sceglie se farlo valere come **Massima** (`power = 41`, sopra il Re di Denari) o **Minima** (`power = 0`, sotto l'Asso di Bastoni).

### 3.2 Giocatori e Configurazione Partita / Lobby
- Numero giocatori: da **2 a 8** (max 8 perché 40 carte / 5 carte a testa = 8).
- **Vite iniziali:** default `5`, configurabile (`1..15`).
- **Modalità di fine partita (configurabile):**
  1. `first_out` *(default)*: la partita termina a fine manche appena almeno un giocatore scende a `<= 0` vite. Vince chi ha più vite rimaste.
  2. `fixed_cycles`: numero prefissato di giri completi 5-4-3-2-1 (es. `1`, `2`, `3`). Nessuno viene eliminato anche andando `<= 0`; vince chi ha il punteggio vite più alto alla fine.
  3. `last_standing`: chi arriva a `<= 0` vite viene eliminato e resta come spettatore (vede tutte le carte scoperte). Vince l'ultimo rimasto.
- **Gestione parità:** in tutte le modalità, la parità al primo posto è sempre **ex-aequo** (nessuno spareggio).
- **Timer turni e fine presa (solo Multiplayer):** tempo massimo per scommessa/giocata e pausa fine presa configurabile dall'host in creazione lobby.

### 3.3 Flusso delle Manche e Rotazione del Mazziere
- Sequenza delle carte distribuite: **5 → 4 → 3 → 2 → 1 (alla cieca)**, poi si ricomincia da 5.
- **Rimescolamento:** l'intero mazzo da 40 carte viene rimescolato prima di **ogni singola manche** (Fisher-Yates).
- **Mazziere (Dealer):** scelto casualmente alla prima manche, poi ruota in senso orario di `1` posto a ogni manche successiva.
- **Regola anti-ripetizione in 5 giocatori:** quando si completa un giro (passaggio dalla manche da `1` carta alla nuova manche da `5` carte) e il numero di giocatori attivi al tavolo è esattamente `5`, il mazziere **salta un posto** (avanza di `2` invece di `1`) in modo che nessuno resti bloccato come ultimo dichiarante sullo stesso numero di carte nei giri successivi. Mostrare un breve toast/notifica in UI quando accade.
- **Ordine di turno:** il primo a dichiarare e a giocare la prima carta della manche è il giocatore subito dopo il mazziere. Nelle prese successive della stessa manche inizia chi ha vinto la presa precedente.

### 3.4 Fase di Scommessa (Bidding)
- Ogni giocatore attivo dichiara `bid` intero compreso tra `0` e `cardsInRound`.
- **Vincolo del mazziere (ultimo a dichiarare):** sia `S` la somma delle dichiarazioni precedenti e `C` il numero di carte della manche. Il mazziere **non può** dichiarare `forbidden = C - S` se `0 <= forbidden <= C`. La UI deve disabilitare il numero vietato spiegandone chiaramente il motivo.

### 3.5 Svolgimento della Mano
- **Manche normali (5, 4, 3, 2 carte):**
  - Ogni giocatore vede solo le proprie carte.
  - A turno ciascuno gioca una carta scoperta sul tavolo. Se gioca l'Asso di Denari, invia contestualmente la scelta `HIGH | LOW`.
  - Completato il giro, vince la presa chi ha giocato il `power` più alto (`tricksWon += 1`).
- **Manche alla cieca (1 carta):**
  - Ogni giocatore vede le carte scoperte di tutti gli avversari, ma **NON vede la propria** (mostrata di dorso).
  - Si svolge la fase di scommessa (`0` o `1`) con il vincolo del mazziere.
  - Finite le scommesse, tutte le carte si rivelano contemporaneamente con flip 3D.
  - **Asso di Denari alla cieca:** se un giocatore ha l'Asso di Denari, si entra nello stato `BLIND_ACE_CHOICE` per permettergli di scegliere `HIGH` o `LOW` dopo aver visto la propria carta (i bot scelgono automaticamente `bid === 1 ? 'HIGH' : 'LOW'`).
  - Risolta la scelta, si assegna la presa al `power` più alto.

### 3.6 Calcolo Vite a Fine Manche
- Per ogni giocatore attivo: `livesLost = Math.abs(bid - tricksWon)`.
- `lives = lives - livesLost`.
- Breve schermata/overlay di riepilogo fine manche (scommessa vs prese vs vite perse) prima di procedere alla manche successiva.

---

## 4. Macchina a Stati (FSM) e Sicurezza Multiplayer
Stati principali:
`LOBBY` → `DEALING` → `BIDDING` → `PLAYING_TRICK` → `TRICK_RESULT` → (loop prese oppure `BLIND_REVEAL` → `BLIND_ACE_CHOICE`) → `ROUND_SUMMARY` → `GAME_OVER`.

**Anti-Cheat (progettato fin da Milestone 1 tramite funzione di proiezione `getPlayerView(state, playerId)`):**
- Nelle manche `5, 4, 3, 2`: il client riceve solo le proprie carte e il conteggio (`cardCount`) per gli avversari.
- Nella manche `1` durante `BIDDING`: il client riceve le carte scoperte altrui e `null` per la propria.
- Gli spettatori eliminati (in `last_standing`) ricevono tutte le carte scoperte.

---

## 5. Logica Bot (3 Livelli di Difficoltà)
Implementata in `packages/engine` così da funzionare identica offline e su server:
1. **Facile:** stima grossolana della mano (conta Denari e Coppe alte) con leggero rumore casuale; gioca una carta alta se deve fare prese, bassa se ha raggiunto la scommessa.
2. **Medio:** calcola la forza di ogni carta tramite percentile `power / 40` pesato sul numero di giocatori; nella mano alla cieca valuta il massimo `power` visibile tra gli avversari; usa l'Asso di Denari in modo ottimale.
3. **Difficile:** traccia le carte già uscite nella manche corrente per individuare vincenti sicure; adatta la scommessa tenendo conto delle dichiarazioni precedenti; gestisce l'ordine di uscita per proteggere lo `0` o minimizzare lo scarto `|bid - tricksWon|` se è già saltato.

---

## 6. Asset Carte e Stile Visivo (UI Semi-3D / 2.5D)

### 6.1 Gestione Asset Carte (Drop-in locale)
- Le immagini delle 40 carte e del dorso verranno inserite manualmente dall'utente nella cartella `apps/web/public/cards/`.
- Centralizzare configurazione ed estensione in un unico file `apps/web/src/config/cardsConfig.ts`:
  - Convenzione nomi file: `{suit}_{value}.{ext}` (es. `denari_1.png` .. `denari_10.png`, `coppe_1.png` .. `bastoni_10.png`, più `back.png`), con estensione facilmente modificabile (`.png`, `.svg`, `.webp`).
- **Fallback automatico obbligatorio:** il componente `<PlayingCard />` deve gestire `onError` sull'immagine mostrando automaticamente una carta vettoriale pulita e leggibile (colore seme + simbolo + numero/figura) finché i file non vengono copiati in `public/cards/`. In questo modo il gioco è subito testabile e funzionante.

### 6.2 Direzione Artistica 2.5D
- **Tavolo in prospettiva:** superficie in panno scuro (verde smeraldo profondo o blu notte) con leggera prospettiva CSS 3D, illuminazione radiale al centro e cornice in legno scuro stilizzata. Responsive su mobile e desktop.
- **Animazioni fluide (Framer Motion):**
  - Carte in mano disposte a ventaglio leggero, che si sollevano con ombra morbida all'hover/selezione.
  - Carte giocate sul tavolo con animazione `spring` e micro-rotazione casuale deterministica (`-4°..+4°`) per un effetto fisico naturale.
  - **Flip 3D reale** (`transform-style: preserve-3d`, `rotateY(180deg)`) per rivelare la propria carta nella mano alla cieca.
- **Micro-interazione e bagliore Asso di Denari:**
  - Selezionando l'Asso di Denari compare un selettore immediato sopra la carta: **"Massima (+)"** / **"Minima (-)"**.
  - Una volta giocato sul tavolo: se `HIGH` mostra un **bagliore dorato caldo** e badge `MAX`; se `LOW` mostra un **effetto scuro/attenuato** con bordo freddo e badge `MIN`, così tutti al tavolo leggono la scelta a colpo d'occhio.

---

## 7. Utenti Ospiti, Account Opzionali e Statistiche
- **Ospite (default, Milestone 1):** si inserisce solo il nickname e si gioca subito. Le statistiche locali vengono salvate in `localStorage`.
- **Account Opzionale (Milestone 3):** login opzionale (es. Google OAuth tramite Better Auth + Cloudflare D1) per sincronizzare il profilo tra dispositivi.
- **Metriche tracciate (separate per modalità `vs Bot` e `Amici`):**
  - Partite giocate
  - Vittorie (singole ed ex-aequo)
  - Precisione scommesse (`%` di manche con `bid === tricksWon`)
  - Media vite perse per manche
  - Percentuale di successo nella mano alla cieca (`1` carta)

---

## 8. Piano di Sviluppo Incrementale
- **Milestone 1 (Core + Offline vs Bot):** monorepo completo, `packages/engine` con unit test Vitest, bot 3 livelli, frontend React 2.5D giocabile contro i bot, sistema drop-in carte con fallback, statistiche Guest in `localStorage`.
- **Milestone 2 (Lobby Private Multiplayer):** backend `apps/server` su Cloudflare Workers + Durable Objects (`partyserver`), creazione/ingresso stanza con codice e link, stato sanitizzato anti-cheat, gestione disconnessioni e sostituzione con bot.
- **Milestone 3 (Account, Statistiche Cloud & Polish):** login opzionale + Cloudflare D1 per statistiche persistenti, suoni disattivabili, PWA mobile, deploy su dominio personalizzato.