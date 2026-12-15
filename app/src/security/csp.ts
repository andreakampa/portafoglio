// Content Security Policy della v2: l'elenco dei soli siti con cui la pagina può parlare.
// Se un giorno finisse nella pagina del codice estraneo, il browser non lo farebbe girare
// e non gli lascerebbe spedire dati altrove. GitHub Pages non permette di impostare
// intestazioni HTTP, quindi la regola va in un <meta> aggiunto da vite.config.ts solo alla
// build (in sviluppo Vite ha bisogno di script in linea per il ricaricamento a caldo).
//
// Quando si aggiunge una nuova fonte (un'API, un sito di immagini) va aggiunta qui,
// altrimenti il browser la blocca e nella console compare "Refused to ...".

/** Database Firebase (calcolo-pmc-default-rtdb): il server può spostare la connessione su altri nodi della stessa regione. */
const FIREBASE_DB_NODES = '*.europe-west1.firebasedatabase.app'

/** Emulatori Firebase (`firebase emulators:start`), usati solo su localhost con ptpro_emulator = '1'. */
const EMULATORS = ['http://127.0.0.1:9099', 'http://127.0.0.1:9000', 'ws://127.0.0.1:9000']

export const CSP_DIRECTIVES: Record<string, string[]> = {
  'default-src': ["'self'"],
  // Solo il codice dell'app: niente script in linea, niente eval, niente script da altri siti.
  // Unica eccezione: se il WebSocket è bloccato (alcune reti), Firebase ripiega su richieste
  // "long polling" caricate come script dai server del database.
  'script-src': ["'self'", `https://${FIREBASE_DB_NODES}`, 'http://127.0.0.1:9000'],
  'style-src': ["'self'"],
  'font-src': ["'self'"],
  // Loghi dei titoli dal nostro Worker (components/TickerLogo.tsx), mai direttamente da siti terzi;
  // data:/blob: per immagini generate nella pagina.
  'img-src': ["'self'", 'data:', 'blob:', 'https://finance-proxy.andrea-kampa.workers.dev'],
  'connect-src': [
    "'self'",
    // Proxy Cloudflare (lib/proxy.ts): prezzi, cambi, Banca d'Italia, assistente.
    'https://finance-proxy.andrea-kampa.workers.dev',
    // Firebase: login e rinnovo del token, poi database in tempo reale.
    'https://identitytoolkit.googleapis.com',
    'https://securetoken.googleapis.com',
    `https://${FIREBASE_DB_NODES}`,
    `wss://${FIREBASE_DB_NODES}`,
    ...EMULATORS,
  ],
  // Firebase Auth può usare una pagina nascosta del suo dominio; nient'altro va incorporato.
  'frame-src': ['https://calcolo-pmc.firebaseapp.com'],
  'worker-src': ["'self'"],
  'manifest-src': ["'self'"],
  'object-src': ["'none'"],
  'base-uri': ["'self'"],
  'form-action': ["'self'"],
}

export function buildCsp(directives: Record<string, string[]> = CSP_DIRECTIVES): string {
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(' ')}`)
    .join('; ')
}

/**
 * Intestazioni di sicurezza per Cloudflare Pages (file `_headers` creato alla build da vite.config.ts).
 * A differenza del <meta>, l'intestazione vera permette anche `frame-ancestors`: nessun altro sito può
 * mostrare Gruzzolo dentro una sua pagina (per farti cliccare dove non vuoi).
 */
export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': `${buildCsp()}; frame-ancestors 'none'`,
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  // Ai siti esterni (loghi, prezzi) non si dice da quale pagina arriva la richiesta.
  'Referrer-Policy': 'same-origin',
  // L'app non usa fotocamera, microfono, posizione, pagamenti né dispositivi USB.
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Cross-Origin-Opener-Policy': 'same-origin',
}

/** Da riscaricare sempre (il browser chiede al server se sono cambiati): la pagina, il service worker e ciò che carica. */
export const NO_CACHE = 'no-cache'
/** File con l'impronta nel nome (assets/index-AbC123.js): se cambiano cambia il nome, quindi si tengono un anno. */
export const IMMUTABLE = 'public, max-age=31536000, immutable'

/**
 * Regole di cache per la pubblicazione: senza queste il browser poteva tenersi index.html o sw.js vecchi
 * e servivano due caricamenti per vedere una versione nuova. `workbox-*.js` e `push-sw.js` li carica il service worker.
 */
export function cacheRules(base = '/'): [string, string][] {
  return [
    [base, NO_CACHE],
    [`${base}index.html`, NO_CACHE],
    [`${base}sw.js`, NO_CACHE],
    [`${base}manifest.webmanifest`, NO_CACHE],
    [`${base}push-sw.js`, NO_CACHE],
    [`${base}workbox-*`, NO_CACHE],
    [`${base}assets/*`, IMMUTABLE],
  ]
}

/** Contenuto del file `_headers` di Cloudflare Pages: le intestazioni di sicurezza su tutte le pagine, poi la cache. */
export function buildHeadersFile(headers: Record<string, string> = SECURITY_HEADERS, base = '/'): string {
  const security = ['/*', ...Object.entries(headers).map(([k, v]) => `  ${k}: ${v}`)]
  const cache = cacheRules(base).flatMap(([path, value]) => ['', path, `  Cache-Control: ${value}`])
  return [...security, ...cache].join('\n') + '\n'
}
