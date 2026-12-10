// Aggiornamento automatico dopo una pubblicazione.
//
// Prima: il service worker nuovo si installava al primo caricamento ma la pagina restava quella
// vecchia (servita dalla cache): serviva un secondo caricamento. Ora:
// 1. il service worker nuovo prende subito il controllo (skipWaiting + clientsClaim, da vite.config.ts);
// 2. la versione nuova si cerca anche quando l'app torna in primo piano e ogni 30 minuti;
// 3. quando la versione nuova è attiva: se l'app è stata aperta (o riaperta) da meno di 20 secondi
//    e nessuno sta scrivendo, la pagina si ricarica da sola una volta; altrimenti compare in alto
//    il banner "È pronta una nuova versione · Aggiorna" (components/UpdateBanner.tsx);
// 4. se una pagina vecchia non trova più un file JS (tolto dalla pubblicazione), ricarica una volta sola.

/** Entro quanti secondi dall'apertura (o dal ritorno in primo piano) si può ricaricare senza chiedere. */
export const FRESH_MS = 20_000
/** Ogni quanto cercare una versione nuova con l'app aperta. */
export const CHECK_EVERY_MS = 30 * 60_000
/** Due ricariche automatiche più vicine di così = qualcosa non va: ci si ferma (niente giri infiniti). */
const RELOAD_GUARD_MS = 30_000
const RELOAD_KEY = 'gruzzolo_auto_reload_at'

/** Decide cosa fare quando la versione nuova è attiva. */
export function decideUpdate(opts: { now: number; openedAt: number; editing: boolean }): 'reload' | 'banner' {
  return opts.now - opts.openedAt < FRESH_MS && !opts.editing ? 'reload' : 'banner'
}

/** Campi in cui si scrive (non pulsanti, caselle o cursori). */
const TEXT_INPUT = /^(text|search|email|number|tel|url|password|date|datetime-local|month|time|week)$/

function isEditable(el: Element | null): boolean {
  if (!el) return false
  if (el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) return true
  if (el instanceof HTMLInputElement) return TEXT_INPUT.test(el.type)
  return el instanceof HTMLElement && el.isContentEditable
}

/** Campi toccati dall'utente: se ne resta uno ancora nella pagina e non vuoto, c'è qualcosa da non perdere. */
const touched = new Set<Element>()

/** Qualcuno sta scrivendo: il cursore è in un campo, o c'è un campo compilato a mano non ancora inviato. */
export function isEditing(doc: Document = document): boolean {
  if (isEditable(doc.activeElement)) return true
  for (const el of touched) {
    if (!el.isConnected) {
      touched.delete(el)
      continue
    }
    const value = (el as HTMLInputElement).value ?? el.textContent ?? ''
    if (String(value).trim() !== '') return true
  }
  return false
}

/** Ricarica, ma non due volte di fila in pochi secondi. Restituisce false se si è fermata. */
export function reloadOnce(storage: Storage = sessionStorage, now = Date.now(), reload = () => location.reload()): boolean {
  const last = Number(storage.getItem(RELOAD_KEY) ?? 0)
  if (now - last < RELOAD_GUARD_MS) return false
  storage.setItem(RELOAD_KEY, String(now))
  reload()
  return true
}

// --- Stato del banner (letto da UpdateBanner con useSyncExternalStore) ---
let updateReady = false
const listeners = new Set<() => void>()
export const subscribeUpdate = (fn: () => void) => {
  listeners.add(fn)
  return () => listeners.delete(fn)
}
export const isUpdateReady = () => updateReady
function showBanner() {
  if (updateReady) return
  updateReady = true
  listeners.forEach(fn => fn())
}
/** Pulsante "Aggiorna" del banner: qui la ricarica la chiede l'utente, quindi niente freno. */
export const applyUpdate = () => location.reload()

/** Registra il service worker e attiva l'aggiornamento automatico. Solo nella versione pubblicata. */
export function setupAutoUpdate(): void {
  if (!('serviceWorker' in navigator)) return
  const sw = navigator.serviceWorker
  let openedAt = Date.now()
  // Senza un service worker già al comando questa è la prima installazione: niente da ricaricare.
  let hadController = !!sw.controller
  let pendingUpdate = false

  document.addEventListener('input', e => {
    if (e.target instanceof Element && isEditable(e.target)) touched.add(e.target)
  }, true)

  const onNewVersion = () => {
    if (document.visibilityState === 'hidden') {
      // Pagina in secondo piano: si decide quando torna davanti (e conterà come "riaperta").
      pendingUpdate = true
      return
    }
    pendingUpdate = false
    if (decideUpdate({ now: Date.now(), openedAt, editing: isEditing() }) === 'reload' && reloadOnce()) return
    showBanner()
  }

  sw.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true
      return
    }
    onNewVersion()
  })

  sw.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL })
    .then(reg => {
      const check = () => {
        if (navigator.onLine !== false) reg.update().catch(() => {})
      }
      setInterval(check, CHECK_EVERY_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return
        openedAt = Date.now()
        if (pendingUpdate) onNewVersion()
        else check()
      })
    })
    .catch(() => {})
}

/** Una pagina aperta prima della pubblicazione chiede un file JS che non esiste più: ricarica una volta. */
export function setupPreloadRecovery(): void {
  window.addEventListener('vite:preloadError', e => {
    if (reloadOnce()) e.preventDefault()
  })
}
