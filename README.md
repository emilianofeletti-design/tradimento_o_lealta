# Tradimento o Lealtà

Gioco tattico di deduzione sociale **mobile-first**, **open source** e **100% gratuito**, ispirato al format *The Traitors*. Progettato per partite multiplayer simultanee da smartphone (ogni giocatore usa il proprio schermo privato) e per la modalità singola **offline** contro 6 archetipi PNG guidati da un motore deterministico avanzato senza alcuna API AI esterna.

---

## Caratteristiche principali

- **Schermo privato per ogni giocatore**: ruoli, voti di esilio, scelte della Prova del Tesoro e azioni nella Torre dei Traditori restano velati sul dispositivo fino al tocco.
- **Stanze Multiplayer con codice univoco**: un giocatore crea la stanza e condivide codice o link diretto; sincronizzazione in tempo reale via WebSocket + notifiche push di cambio turno.
- **Modalità Singola Offline (PWA installabile)**: funziona senza connessione con salvataggio locale istantaneo su `localStorage`, Service Worker e manifest compatibile con sottocartelle GitHub Pages (`./`).
- **Tattiche di gruppo personalizzabili**: preset rapidi o configurazione manuale per numero di Traditori, modalità Scudo (Segreto/Pubblico/Disattivo), spareggio in parità, reclutamento notturno e soglia Fuoco della Verità.
- **Minigiochi e sfide tra un turno e l'altro**: anagrammi, sequenze mnemoniche e cifrari che assegnano premi tattici (Scudo, bonus montepremi, perk Spia) o malus.
- **Chat pubblica, Sussurri segreti e Origliamento**: parla alla Tavola Rotonda, bisbiglia 1-a-1 nei corridoi con rischio che altri giocatori intercettino frammenti parziali del dialogo, oppure coordinati nella chat segreta della Torre dei Traditori.
- **Motore Deterministico 0-AI (NLU + NLG Combinatorio)**:
  - **Comprensione linguistica italiana (NLU)** su 18 intenzioni conversazionali (confronto tra due sospettati, domande mirate su un giocatore, negazioni come *"non mi fido di X"*, follow-up contestuali come *"Perché?"* / *"Sono d'accordo"* / *"Ti sbagli"*, accuse, difese, patti, scudo, sabotaggi e sussurri).
  - **Generatore combinatorio multi-strato (NLG)** con memoria anti-ripetizione: combina aperture per archetipo, presa di posizione, prove dinamiche lette dallo stato reale della partita (voti passati, sabotaggi, credibilità, pressione) e chiusure interattive per generare **oltre 100.000 combinazioni logicamente coerenti per i PNG** e **oltre 25.000 variazioni narrative per il Game Master**, in meno di 1 ms e senza alcun modello pesante da scaricare su mobile.
  - **6 Archetipi PNG con database relazionale**: *Analista, Manipolatore, Istintivo, Gregario, Osservatore, Protettore*, ciascuno con matrice di fiducia, sospetto, credibilità, calore e alleanze che evolve ad ogni mossa e messaggio.
- **Consigli e Segnalazione Bug integrati**: modulo dedicato nella Home e finestra rapida raggiungibile in qualsiasi momento da Lobby e partita (senza perdere il turno), con allegato opzionale del contesto tecnico (fase, giorno, schermo), salvataggio su server (`POST /api/feedback` in `data/feedback.jsonl`) e invio in un clic su **GitHub Issues** o copia Markdown in modalità statica GitHub Pages / offline.

---

## Avvio in locale

Requisiti: **Node.js 20+** e **npm**. Nessuna chiave API richiesta.

```bash
# 1. Clona il repository
git clone https://github.com/<tuo-utente>/tradimento-o-lealta.git
cd tradimento-o-lealta

# 2. Installa le dipendenze open-source
npm install

# 3. Avvia server multiplayer + frontend in sviluppo (porta 3000)
npm run dev
```

Apri `http://localhost:3000` dal browser o dallo smartphone sulla stessa rete locale.

### Build di produzione

```bash
npm run build
npm run lint
```

Per avviare il server multiplayer in produzione (servendo la cartella `dist/` + WebSocket):

```bash
npm run start
```

---

## Pubblicazione gratuita su GitHub Pages

Il progetto è già configurato con `base: './'` in `vite.config.ts` e percorsi relativi nel manifest PWA (`public/manifest.webmanifest`), quindi funziona correttamente anche pubblicato in una sottocartella del tipo `https://<tuo-utente>.github.io/<nome-repo>/` insieme ad altre app sul tuo account GitHub.

1. Esegui `npm run build` (oppure configura una GitHub Action con `actions/deploy-pages` che pubblica la cartella `dist/`).
2. **Nota su GitHub Pages**: GitHub Pages offre hosting statico gratuito e illimitato, perfetto per la **modalità singola offline / PWA installabile** (dove l'intero motore deterministico, i PNG e il Game Master girano direttamente sul telefono del giocatore).
3. Per le **stanze multiplayer online su dispositivi diversi**, è sufficiente ospitare il file `server.ts` (Express + WebSocket) su qualsiasi piano gratuito Node.js (es. Render, Fly.io, Railway o un tuo server locale/LAN).

---

## Stack 100% Free & Open Source

Tutte le librerie, i font e gli asset utilizzati in questo progetto sono gratuiti e open source, senza API a pagamento o servizi proprietari:

| Risorsa | Licenza | Ruolo |
| :--- | :--- | :--- |
| **React 19** & **React DOM** | MIT | Interfaccia utente reattiva |
| **TypeScript** | Apache-2.0 | Tipizzazione statica |
| **Vite** & **@vitejs/plugin-react** | MIT | Bundler frontend |
| **Tailwind CSS v4** | MIT | Design system mobile-first |
| **vite-plugin-pwa** | MIT | Service Worker, cache offline e installabilità PWA |
| **Lucide React** | ISC | Set icone vettoriali open source |
| **Motion** | MIT | Micro-animazioni fluide |
| **Express** & **ws** | MIT | Server opzionale per stanze multiplayer WebSocket |
| **Cinzel**, **Plus Jakarta Sans**, **JetBrains Mono** | SIL OFL 1.1 | Font tipografici open source (con fallback di sistema offline) |
| **Asset grafici inclusi nel repo** | Inclusi in `src/assets/` e `public/` | Sfondo castello, emblemi e icone PWA self-hosted |

---

## Licenza

Distribuito con licenza **MIT**. Consulta il file [`LICENSE`](./LICENSE) per i dettagli.
