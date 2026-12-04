# Gruzzolo

App (PWA, telefono e PC) per seguire uno o più portafogli di investimento (azioni, ETF, obbligazioni, opzioni, crypto),
con prezzo medio di carico, plus/minusvalenze, cassetto fiscale e dichiarazione secondo le regole italiane.

- Indirizzo: https://miogruzzolo.pages.dev (Cloudflare Pages, si ripubblica a ogni unione su `main`)
- Accesso riservato: account Firebase, registrazione solo con codice invito; i dati degli invitati sono cifrati sul dispositivo
- Il vecchio sito su GitHub Pages (`/portafoglio/`) è stato chiuso il 04/12/2026: lì resta solo una pagina che rimanda a Gruzzolo

Stato del lavoro: [docs/stato-progetto.md](docs/stato-progetto.md). Regole fiscali: [docs/regole-fiscali.md](docs/regole-fiscali.md).

## App (`app/`)

Vite + React + TypeScript. Motore puro con test in `src/domain/`, schermate in `src/pages/`.

```
cd app
npm install
npm run dev        # http://localhost:5173/portafoglio/v2/
npm run check      # tipi + linter + test (da lanciare prima di ogni commit)
```

Sicurezza della pagina: `src/security/csp.ts` (Content Security Policy nel `<meta>` e, per Cloudflare Pages, nel file `_headers`
creato alla build insieme alle altre intestazioni di sicurezza). Le librerie le controlla GitHub ogni settimana (`.github/dependabot.yml`).

## Regole del database

`database.rules.json`, test sugli emulatori (serve Java):

```
npm run test:rules
```

Pubblicazione delle regole: `firebase deploy --only database`.

Prove con gli emulatori: `firebase emulators:start --only auth,database`, poi su `localhost` nella console
`localStorage.ptpro_emulator = '1'` e ricaricare la pagina.

## Cloudflare Worker (`workers/`, piano gratuito)

**`finance-proxy`** → `https://finance-proxy.andrea-kampa.workers.dev`, risponde solo a `https://miogruzzolo.pages.dev`
- `?url=<indirizzo>` → proxy CORS, solo verso i domini in `ALLOWED_HOSTS` (Yahoo Finance, cambi, Banca d'Italia)
- `/chat` → inoltra a Gemini la domanda con la chiave dell'utente (header `X-Gemini-Key`), senza conservarla

**`ibkr-sync`** (solo cron, nessun indirizzo pubblico)
- 06:00 UTC: report Flex IBKR → portafoglio IBKR su Firebase
- ogni 15 minuti: soglie delle watchlist → notifiche push
- 02:30 UTC: copia dei dati dell'amministratore (`users/<uid admin>`, `admins`, `notice`; niente amici invitati) nel KV `BACKUPS`
  (giornaliere per 31 giorni, quella del primo del mese per 400 giorni);
  l'esito è in `backup_state` e si vede in Impostazioni (solo amministratore)
  - il primo del mese la stessa copia, compressa e cifrata, va anche su Google Drive (cartella «Gruzzolo - copie di sicurezza», ultime 12):
    si apre con `node tools/decifra-backup.mjs <file.grz>` (chiave in `.backup/backup-key.txt`)

Pubblicazione: `npx wrangler@4 deploy -c workers/<nome>/wrangler.jsonc`. Test: `npm run test:workers`.

Ripristino di una copia (dal PC, con wrangler autenticato):

```
npx wrangler@4 kv key list --binding BACKUPS --remote -c workers/ibkr-sync/wrangler.jsonc
npx wrangler@4 kv key get "giornaliero/2026-12-04.json" --binding BACKUPS --remote -c workers/ibkr-sync/wrangler.jsonc > .backup/ripristino.json
```

La copia ha la forma `{ admins, notice, users: { <uid>: … } }`. Poi, solo con l'OK di Andrea e dopo un backup (`node tools/backup.mjs`),
si rimette **solo** la parte che serve, per esempio `users/<uid>` (estratta dal file in `.backup/utente.json`):
`firebase database:set /users/<uid> .backup/utente.json`. **Mai** `database:set /` o `database:update /` con la copia intera:
cancellerebbe i dati degli amici, che nella copia non ci sono.
