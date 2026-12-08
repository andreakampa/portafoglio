// Fasi di negoziazione delle borse USA (Nasdaq, NYSE Arca: 23 ore su 5 dal 6/12/2026). Funzioni pure.
//
// Ora di New York:
//   notte 21:00–04:00 (appartiene al giorno di borsa successivo) · pre-market 04:00–09:30 · seduta 09:30–16:00
//   after-market 16:00–20:00 · pausa 20:00–21:00 · fine settimana: chiuso da venerdì 20:00 a domenica 21:00.
// Giorni di chiusura anticipata: seduta fino alle 13:00 e after-market fino alle 17:00.

/** Festività di NYSE e Nasdaq (calendario ufficiale NYSE 2026–2028). Da aggiornare a fine 2028. */
export const US_HOLIDAYS: Record<string, string> = {
  '2026-01-01': 'Capodanno', '2026-01-19': 'Martin Luther King Day', '2026-02-16': 'Presidents Day', '2026-04-03': 'Venerdì Santo',
  '2026-05-25': 'Memorial Day', '2026-06-19': 'Juneteenth', '2026-07-03': 'Festa dell\'Indipendenza', '2026-09-07': 'Labor Day',
  '2026-11-26': 'Thanksgiving', '2026-12-25': 'Natale',
  '2027-01-01': 'Capodanno', '2027-01-18': 'Martin Luther King Day', '2027-02-15': 'Presidents Day', '2027-03-26': 'Venerdì Santo',
  '2027-05-31': 'Memorial Day', '2027-06-18': 'Juneteenth', '2027-07-05': 'Festa dell\'Indipendenza', '2027-09-06': 'Labor Day',
  '2027-11-25': 'Thanksgiving', '2027-12-24': 'Natale',
  '2028-01-17': 'Martin Luther King Day', '2028-02-21': 'Presidents Day', '2028-04-14': 'Venerdì Santo', '2028-05-29': 'Memorial Day',
  '2028-06-19': 'Juneteenth', '2028-07-04': 'Festa dell\'Indipendenza', '2028-09-04': 'Labor Day', '2028-11-23': 'Thanksgiving',
  '2028-12-25': 'Natale',
}

/** Giorni con chiusura anticipata della seduta alle 13:00 (after-market fino alle 17:00). */
export const US_EARLY_CLOSE = new Set(['2026-11-27', '2026-12-24', '2027-11-26', '2028-07-03', '2028-11-24'])

export type UsSession = 'night' | 'pre' | 'regular' | 'post' | 'pause' | 'closed'

export const SESSION_LABEL: Record<UsSession, string> = {
  night: 'Notte', pre: 'Pre-market', regular: 'Seduta', post: 'After-market', pause: 'Pausa', closed: 'Chiuso',
}

const NY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** Data (AAAA-MM-GG) e minuti dalla mezzanotte a New York. */
function nyParts(d: Date): { date: string; min: number } {
  const p = Object.fromEntries(NY.formatToParts(d).map(x => [x.type, x.value]))
  return { date: `${p.year}-${p.month}-${p.day}`, min: Number(p.hour) * 60 + Number(p.minute) }
}

function addDays(date: string, n: number): string {
  const t = new Date(date + 'T12:00:00Z')
  t.setUTCDate(t.getUTCDate() + n)
  return t.toISOString().slice(0, 10)
}

/** Giorno di borsa: dal lunedì al venerdì, festività escluse. */
export function isUsTradingDay(date: string): boolean {
  const wd = new Date(date + 'T12:00:00Z').getUTCDay()
  return wd >= 1 && wd <= 5 && !US_HOLIDAYS[date]
}

/** Fase di negoziazione USA in un certo istante. */
export function usSession(d: Date): UsSession {
  const { date, min } = nyParts(d)
  if (min >= 21 * 60) return isUsTradingDay(addDays(date, 1)) ? 'night' : 'closed'
  if (!isUsTradingDay(date)) return 'closed'
  const early = US_EARLY_CLOSE.has(date)
  if (min < 4 * 60) return 'night'
  if (min < 9 * 60 + 30) return 'pre'
  if (min < (early ? 13 : 16) * 60) return 'regular'
  if (min < (early ? 17 : 20) * 60) return 'post'
  return isUsTradingDay(addDays(date, 1)) ? 'pause' : 'closed'
}

/** Motivo della chiusura (festività o fine settimana), per il pannello. */
export function closedReason(d: Date): string | null {
  if (usSession(d) !== 'closed') return null
  const { date, min } = nyParts(d)
  // Dalle 20:00 la chiusura riguarda il giorno di borsa successivo (niente notte prima di una festività).
  return US_HOLIDAYS[min >= 20 * 60 ? addDays(date, 1) : date] ?? 'fine settimana'
}

const STEP = 15 * 60 * 1000

/** Prossimo cambio di fase (i cambi cadono sempre su un quarto d'ora). Cerca al massimo 6 giorni avanti. */
export function nextSessionChange(d: Date): { at: Date; session: UsSession } | null {
  const now = usSession(d)
  let t = Math.floor(d.getTime() / STEP) * STEP + STEP
  for (let i = 0; i < 6 * 96; i++, t += STEP) {
    const s = usSession(new Date(t))
    if (s !== now) return { at: new Date(t), session: s }
  }
  return null
}

/** Tratti di una giornata (da `from` a `from` + 24 ore) con la loro fase, per la barra del pannello. */
export function sessionSegments(from: Date): { start: Date; end: Date; session: UsSession }[] {
  const out: { start: Date; end: Date; session: UsSession }[] = []
  const end = from.getTime() + 24 * 3600 * 1000
  for (let t = from.getTime(); t < end; t += STEP) {
    const s = usSession(new Date(t))
    const last = out.at(-1)
    if (last && last.session === s) last.end = new Date(t + STEP)
    else out.push({ start: new Date(t), end: new Date(t + STEP), session: s })
  }
  return out
}

/** "2 h 15 min", "45 min" */
export function formatCountdown(ms: number): string {
  const m = Math.max(0, Math.round(ms / 60000))
  const days = Math.floor(m / 1440)
  const h = Math.floor((m % 1440) / 60)
  const mm = m % 60
  if (days) return `${days} g ${h} h`
  return h ? `${h} h${mm ? ` ${mm} min` : ''}` : `${mm} min`
}
