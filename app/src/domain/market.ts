// Indicatori di mercato: soglia del VIX e stato del mercato. Funzioni pure.

/** Soglia di attenzione del VIX scelta da Andrea. */
export const VIX_ALERT = 25

/** Oltre questo valore il VIX indica paura estrema (lancetta e fascia rosse). */
export const VIX_EXTREME = 30

/** Fasce colorate della lancetta: verde fino a 20, giallo fino a 30, rosso oltre. */
export const VIX_BANDS: { from: number; to: number; key: 'good' | 'warning' | 'critical' }[] = [
  { from: 0, to: 20, key: 'good' },
  { from: 20, to: VIX_EXTREME, key: 'warning' },
  { from: VIX_EXTREME, to: 50, key: 'critical' },
]

/**
 * Stato del mercato secondo il VIX: sotto 20 calmo, fino alla soglia nervoso,
 * dalla soglia a 30 paura (giallo), da 30 paura estrema (rosso).
 */
export function vixStatus(v: number): { key: 'good' | 'warning' | 'critical'; label: string } {
  if (v >= VIX_EXTREME) return { key: 'critical', label: 'paura estrema' }
  if (v >= VIX_ALERT) return { key: 'warning', label: 'paura' }
  if (v >= 20) return { key: 'warning', label: 'nervoso' }
  return { key: 'good', label: 'calmo' }
}

/**
 * Un riquadro del pannello Mercati: simbolo Yahoo, nome e cifre decimali del prezzo.
 * `future`: il future che anticipa l'indice fuori orario (pre e post mercato).
 */
export interface MarketTile { symbol: string; name: string; decimals: number; future?: string; flag?: FlagCode }

/** Bandiera del paese della borsa (disegnata, perché su Windows le emoji delle bandiere non si vedono). */
export type FlagCode = 'US' | 'JP' | 'HK' | 'CN' | 'KR'

/** Indici azionari e di volatilità (prima riga del pannello). */
export const INDEX_TILES: MarketTile[] = [
  { symbol: '^NDX', name: 'Nasdaq 100', decimals: 2, future: 'NQ=F', flag: 'US' },
  { symbol: '^GSPC', name: 'S&P 500', decimals: 2, future: 'ES=F', flag: 'US' },
  { symbol: '^VIX', name: 'VIX', decimals: 2, flag: 'US' },
  { symbol: '^VXN', name: 'VXN', decimals: 2, flag: 'US' },
]

/** Cambio euro/dollaro e crypto (in dollari), quotati 24 ore su 24 o quasi. */
export const FX_CRYPTO_TILES: MarketTile[] = [
  { symbol: 'EURUSD=X', name: 'EUR/USD', decimals: 4 },
  { symbol: 'BTC-USD', name: 'BTC ($)', decimals: 0 },
  { symbol: 'ETH-USD', name: 'ETH ($)', decimals: 2 },
]

/** Prezzo con le cifre decimali del riquadro, in formato italiano (es. 1,0523 o 87.432). */
export function formatTilePrice(v: number, decimals: number): string {
  return v.toLocaleString('it-IT', { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
}

/** Variazione % del giorno rispetto alla chiusura precedente, null se manca. */
export function dayChange(price: number, previousClose: number | null | undefined): number | null {
  return previousClose ? ((price - previousClose) / previousClose) * 100 : null
}

/** Futures principali delle borse USA (seconda pagina del pannello): anticipano l'apertura. */
export const FUTURES_TILES: MarketTile[] = [
  { symbol: 'ES=F', name: 'S&P 500 fut.', decimals: 2, flag: 'US' },
  { symbol: 'NQ=F', name: 'Nasdaq 100 fut.', decimals: 2, flag: 'US' },
  { symbol: 'YM=F', name: 'Dow Jones fut.', decimals: 0, flag: 'US' },
  { symbol: 'RTY=F', name: 'Russell 2000 fut.', decimals: 2, flag: 'US' },
]

/**
 * Fase della borsa USA (ora di New York, festività escluse):
 * - `pre`: prima dell'apertura (00:00–09:30 dal lunedì al venerdì, e la domenica sera quando riaprono i futures);
 * - `regular`: seduta (09:30–16:00);
 * - `post`: sera dopo la chiusura (18:00–24:00 dal lunedì al giovedì), quando la chiusura di riferimento dei futures
 *   è già quella di oggi;
 * - `closed`: 16:00–18:00 (i futures si confrontano ancora con ieri) e il fine settimana.
 */
export type UsPhase = 'pre' | 'regular' | 'post' | 'closed'
export function usMarketPhase(d: Date): UsPhase {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const day = get('weekday') // Mon..Sun
  const min = Number(get('hour')) * 60 + Number(get('minute'))
  const weekday = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].includes(day)
  if (day === 'Sun') return min >= 18 * 60 ? 'pre' : 'closed'
  if (!weekday) return 'closed'
  if (min < 9 * 60 + 30) return 'pre'
  if (min < 16 * 60) return 'regular'
  if (min >= 18 * 60 && day !== 'Fri') return 'post'
  return 'closed'
}

/** Sentiment di apertura: media delle variazioni dei futures; oltre ±0,3% positivo o negativo. */
export function openingSentiment(changes: (number | null)[]): { key: 'pos' | 'neg' | 'flat'; label: string; avg: number } | null {
  const xs = changes.filter((c): c is number => c !== null && Number.isFinite(c))
  if (!xs.length) return null
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length
  if (avg > 0.3) return { key: 'pos', label: 'positivo', avg }
  if (avg < -0.3) return { key: 'neg', label: 'negativo', avg }
  return { key: 'flat', label: 'neutro', avg }
}

/** Il mercato dei futures CME è aperto? Domenica 18:00 – venerdì 17:00 (ora di New York), con la pausa 17:00–18:00. */
export function futuresOpen(d: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const get = (t: string) => parts.find(p => p.type === t)?.value ?? ''
  const day = get('weekday')
  const min = Number(get('hour')) * 60 + Number(get('minute'))
  if (day === 'Sat') return false
  if (day === 'Sun') return min >= 18 * 60
  if (day === 'Fri') return min < 17 * 60
  return min < 17 * 60 || min >= 18 * 60
}

/** Yahoo dà i futures con circa 10 minuti di ritardo: oltre 20 minuti a mercato aperto il prezzo è fermo. */
export const FUTURES_STALE_MS = 20 * 60 * 1000

/**
 * Prezzo del future fermo: mercato aperto ma l'ultimo prezzo è più vecchio di 20 minuti (succede alla riapertura,
 * la domenica sera e dopo la pausa delle 17, quando Yahoo non ha ancora i nuovi prezzi).
 * In quel caso lo «0,00%» non è una variazione vera: meglio dirlo e non contarlo nel sentiment.
 */
export function futureStale(quoteTimeMs: number, now: Date): boolean {
  if (!quoteTimeMs || !futuresOpen(now)) return false
  return now.getTime() - quoteTimeMs > FUTURES_STALE_MS
}

/**
 * Borse asiatiche (terza pagina del pannello Mercati): si muovono durante la notte italiana.
 * Indici (non futures): quando in Italia è mattina la seduta è chiusa o quasi, e l'indice dice com'è andata la notte.
 * `utcOffset`: ore rispetto a UTC (Giappone, Corea, Cina e Hong Kong non hanno l'ora legale).
 * `sessions`: orari di negoziazione in ora locale, in minuti dalla mezzanotte (la pausa pranzo è il buco fra due sessioni).
 */
export interface AsiaTile extends MarketTile { city: string; utcOffset: number; sessions: [number, number][] }
const hm = (h: number, m = 0) => h * 60 + m
export const ASIA_TILES: AsiaTile[] = [
  { symbol: '^N225', name: 'Nikkei 225', decimals: 2, flag: 'JP', city: 'Tokyo', utcOffset: 9, sessions: [[hm(9), hm(11, 30)], [hm(12, 30), hm(15, 30)]] },
  { symbol: '^HSI', name: 'Hang Seng', decimals: 2, flag: 'HK', city: 'Hong Kong', utcOffset: 8, sessions: [[hm(9, 30), hm(12)], [hm(13), hm(16)]] },
  { symbol: '000001.SS', name: 'Shanghai', decimals: 2, flag: 'CN', city: 'Shanghai', utcOffset: 8, sessions: [[hm(9, 30), hm(11, 30)], [hm(13), hm(15)]] },
  { symbol: '^KS11', name: 'Kospi', decimals: 2, flag: 'KR', city: 'Seul', utcOffset: 9, sessions: [[hm(9), hm(15, 30)]] },
]

/**
 * Stato di una borsa asiatica adesso:
 * - `open`: seduta in corso, `at` = fine della seduta (o inizio della pausa pranzo);
 * - `lunch`: pausa pranzo, `at` = ripresa;
 * - `before`: giorno di borsa non ancora iniziato, `at` = apertura;
 * - `after`: seduta di oggi finita, `at` = chiusura;
 * - `weekend`: sabato o domenica (ora locale);
 * - `holiday`: giorno feriale ma l'ultimo prezzo non è di oggi a più di 30 minuti dall'apertura (festività locale).
 */
export type AsiaStateKind = 'open' | 'lunch' | 'before' | 'after' | 'weekend' | 'holiday'
export interface AsiaState { kind: AsiaStateKind; at?: Date }
export function asiaMarketState(tile: AsiaTile, now: Date, quoteTimeMs?: number): AsiaState {
  const offMs = tile.utcOffset * 3600 * 1000
  const local = new Date(now.getTime() + offMs) // campi UTC = ora locale della borsa
  const day = local.getUTCDay()
  if (day === 0 || day === 6) return { kind: 'weekend' }
  const min = local.getUTCHours() * 60 + local.getUTCMinutes()
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - offMs
  const at = (m: number) => new Date(midnight + m * 60 * 1000)
  const first = tile.sessions[0]![0]
  const last = tile.sessions.at(-1)![1]
  if (min < first) return { kind: 'before', at: at(first) }
  // Festività: a borsa (teoricamente) aperta da più di 30 minuti, l'ultimo prezzo è di un altro giorno.
  if (quoteTimeMs && min >= first + 30) {
    const qDay = new Date(quoteTimeMs + offMs).toISOString().slice(0, 10)
    if (qDay !== local.toISOString().slice(0, 10)) return { kind: 'holiday' }
  }
  if (min >= last) return { kind: 'after', at: at(last) }
  const open = tile.sessions.find(([a, b]) => min >= a && min < b)
  if (open) return { kind: 'open', at: at(open[1]) }
  const next = tile.sessions.find(([a]) => a > min)!
  return { kind: 'lunch', at: at(next[0]) }
}
