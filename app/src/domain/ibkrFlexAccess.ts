// Scarico IBKR (Flex Web Service): configurazione degli invitati, scadenza del token e quando scaricare.
// Parte pura, usata dall'app (Impostazioni, Panoramica, scarico all'apertura) e dal Worker ibkr-sync (avvisi ad Andrea).
//
// Andrea: lo scarico lo fa il Worker ibkr-sync alle 06:00 UTC con il token nei secret di Cloudflare.
// Invitati: lo scarico lo fa la loro app, perché solo lì i dati si possono cifrare con la loro chiave.
// Token e numero della query stanno in users/{uid}/settings/ibkrFlex, cifrati come tutto il resto: Andrea non li legge.

/** users/{uid}/settings/ibkrFlex. Per Andrea c'è solo `tokenExpires` (il token è sul server). */
export interface FlexAccess {
  token?: string
  queryId?: string
  /** Portafoglio da aggiornare. */
  portfolioId?: string
  /** Scadenza del token, YYYY-MM-DD (IBKR non la comunica: si calcola da quando lo si inserisce). */
  tokenExpires?: string
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/

export function flexAccessFromDb(raw: unknown): FlexAccess {
  if (!raw || typeof raw !== 'object') return {}
  const r = raw as Record<string, unknown>
  const exp = str(r.tokenExpires)
  return { token: str(r.token), queryId: str(r.queryId), portfolioId: str(r.portfolioId), tokenExpires: exp && DAY_RE.test(exp) ? exp : undefined }
}

/** Token e numero della query come li accetta il proxy (stesso controllo del Worker finance-proxy). */
export const validToken = (t: string) => /^[A-Za-z0-9]{10,64}$/.test(t.trim())
export const validQueryId = (q: string) => /^[0-9]{1,20}$/.test(q.trim())

/** Scadenza del token che vale: quella scritta in Impostazioni, altrimenti quella che conosce il Worker (solo Andrea). */
export const effectiveExpiry = (access?: FlexAccess, sync?: { tokenExpires?: string } | null) => access?.tokenExpires ?? sync?.tokenExpires

export const isConnected = (a: FlexAccess) => !!(a.token && a.queryId && a.portfolioId)

/** Il token IBKR dura al massimo un anno: scadenza proposta quando lo si inserisce oggi. */
export function defaultExpiry(today: string): string {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number]
  const t = new Date(Date.UTC(y + 1, m - 1, d))
  // 29 febbraio → 28 febbraio dell'anno dopo, non 1° marzo
  if (t.getUTCMonth() !== m - 1) t.setUTCDate(0)
  return t.toISOString().slice(0, 10)
}

export const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

/** Quanto avvisare della scadenza del token: da 30 giorni prima. */
export const EXPIRY_WARN_DAYS = 30

export type ExpiryState = { level: 'ok' | 'soon' | 'expired'; days: number }

export function tokenExpiry(expires: string | undefined, today: string): ExpiryState | null {
  if (!expires || !DAY_RE.test(expires)) return null
  const days = daysBetween(today, expires)
  return { days, level: days < 0 ? 'expired' : days <= EXPIRY_WARN_DAYS ? 'soon' : 'ok' }
}

/** Giorni prima della scadenza in cui arriva la notifica sul telefono (Andrea, dal Worker). */
export const EXPIRY_PUSH_DAYS = [30, 14, 7, 3, 1, 0]

export function expiryText(e: ExpiryState): string {
  if (e.days < 0) return 'Il token IBKR è scaduto: lo scarico automatico è fermo finché non lo rinnovi.'
  if (e.days === 0) return 'Il token IBKR scade oggi.'
  if (e.days === 1) return 'Il token IBKR scade domani.'
  return `Il token IBKR scade fra ${e.days} giorni.`
}

/** Ora (locale) da cui si scarica: IBKR prepara i dati del giorno prima durante la notte. */
export const AUTO_SYNC_HOUR = 7
/** Dopo un errore si riprova al massimo ogni 3 ore (aprendo l'app), per non insistere con IBKR. */
export const RETRY_AFTER_MS = 3 * 3_600_000

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * Scarico all'apertura dell'app (invitati): una volta al giorno dopo le 7, se non è già stato fatto oggi
 * e se l'ultimo errore non è troppo recente. `auto` = interruttore «Scarica i movimenti da IBKR ogni mattina».
 */
export function autoSyncDue(p: { now: Date; auto: boolean; lastRun?: string; lastErrorAt?: string }): boolean {
  if (!p.auto || p.now.getHours() < AUTO_SYNC_HOUR) return false
  const today = localDay(p.now)
  if (p.lastRun && localDay(new Date(p.lastRun)) === today) return false
  if (p.lastErrorAt) {
    const at = Date.parse(p.lastErrorAt)
    if (Number.isFinite(at) && p.now.getTime() - at < RETRY_AFTER_MS) return false
  }
  return true
}

/** Codici di errore del Flex Web Service che vuol dire «controlla il token o la query» (non un problema passeggero). */
const ERRORS: Record<string, string> = {
  '1012': 'Il token IBKR è scaduto. Generane uno nuovo su IBKR e incollalo in Impostazioni.',
  '1015': 'Il token IBKR non è valido. Controlla di averlo copiato per intero.',
  '1011': 'Il servizio Flex non è attivo sul conto IBKR: attivalo in Flex Web Service Configuration.',
  '1013': 'IBKR accetta il token solo da un indirizzo IP: lascia vuoto il campo IP nella configurazione del token.',
  '1014': 'Il numero della Flex Query non è valido. Controllalo in Flex Queries.',
  '1016': 'Il conto IBKR non è valido per questo token.',
  '1020': 'IBKR non ha accettato la richiesta: controlla token e numero della query.',
}
/** Codici per cui IBKR dice «riprova fra poco» (report in preparazione, troppe richieste…). */
export const RETRIABLE_CODES = new Set(['1001', '1003', '1004', '1005', '1006', '1007', '1008', '1009', '1018', '1019', '1021'])

export const TOKEN_EXPIRED_CODE = '1012'

export function flexErrorText(code: string, ibkrMessage: string): string {
  return ERRORS[code] ?? `IBKR ha risposto con l'errore ${code}${ibkrMessage ? `: ${ibkrMessage}` : ''}. Riprova più tardi.`
}

/** Valore di un elemento XML semplice della risposta di IBKR (`<Status>…</Status>`). */
export const xmlTag = (xml: string, name: string) => (new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '').trim()
