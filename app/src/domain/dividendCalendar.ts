// Calendario dei dividendi dei prossimi 12 mesi (scelta di Andrea, 08/12/2026, mockup approvato).
// Stima: ogni dividendo dell'ultimo anno (Yahoo) si ripete un anno dopo, stesso importo per azione,
// per la quantità posseduta oggi. Netto come nella scheda Dividendi (ritenuta 15% sui titoli in USD, 26%).
// Funzioni pure, senza rete.

import { qtyBefore, taxFor, US_WITHHOLDING_RATE, type YahooDividend } from './engine/dividends.ts'
import type { RawAsset, TaxRegime } from './engine/types.ts'

/** Giorni fra lo stacco e l'accredito, di solito. */
export const CALENDAR_PAY_DELAY_DAYS = 21

export interface UpcomingDividend {
  key: string
  assetId: string
  name: string
  symbol: string
  currency: string
  /** Data di stacco stimata (YYYY-MM-DD). */
  exDate: string
  /** Accredito stimato. */
  payDate: string
  qty: number
  /** Importo per azione, nella valuta del titolo. */
  perShare: number
  grossEur: number
  netEur: number
}

export interface CalendarMonth {
  /** YYYY-MM */
  key: string
  netEur: number
  rows: UpcomingDividend[]
}

export interface DividendCalendar {
  months: CalendarMonth[]
  rows: UpcomingDividend[]
  totalNetEur: number
  titles: number
  next: UpcomingDividend | null
}

const addDays = (d: string, n: number) => new Date(Date.parse(d + 'T12:00:00Z') + n * 86400000).toISOString().slice(0, 10)
const plusYears = (d: string, n: number) => {
  const [y, m, day] = d.split('-').map(Number) as [number, number, number]
  // 29 febbraio → 28 febbraio negli anni non bisestili.
  const last = new Date(Date.UTC(y + n, m, 0)).getUTCDate()
  return `${y + n}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`
}
const monthKey = (d: string) => d.slice(0, 7)
const addMonths = (ym: string, n: number) => {
  const [y, m] = ym.split('-').map(Number) as [number, number]
  const t = y * 12 + (m - 1) + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

/**
 * Prossimi dividendi, dal mese di oggi agli 11 mesi dopo (12 caselle).
 * `rateOf`: unità di valuta per 1 EUR, cambio di oggi.
 */
export function dividendCalendar(input: {
  assets: Record<string, RawAsset>
  yahoo: Record<string, YahooDividend[]>
  symbolOf: (asset: RawAsset, id: string) => string
  regime: TaxRegime
  rateOf: (currency: string) => number | undefined
  today: string
}): DividendCalendar {
  const { today } = input
  const first = monthKey(today)
  const keys = Array.from({ length: 12 }, (_, i) => addMonths(first, i))
  const lastKey = keys[11]!
  const rows: UpcomingDividend[] = []
  for (const [id, a] of Object.entries(input.assets)) {
    const qty = qtyBefore(a.transactions ?? [], addDays(today, 1))
    if (qty <= 0) continue
    const symbol = input.symbolOf(a, id)
    const currency = (a.valuta || 'EUR').toUpperCase()
    const rate = currency === 'EUR' ? 1 : input.rateOf(currency)
    if (!rate || rate <= 0) continue
    for (const d of input.yahoo[symbol] ?? []) {
      const exDate = plusYears(d.exDate, 1)
      if (exDate <= today || monthKey(exDate) > lastKey || !(d.amount > 0)) continue
      const grossEur = (qty * d.amount) / rate
      const withholdingEur = currency === 'USD' ? grossEur * US_WITHHOLDING_RATE : 0
      const netEur = grossEur - withholdingEur - (input.regime === 'dichiarativo' ? 0 : taxFor(input.regime, grossEur, withholdingEur))
      rows.push({
        key: `${id}#${exDate}`, assetId: id, name: a.nome || a.ticker || symbol, symbol, currency,
        exDate, payDate: addDays(exDate, CALENDAR_PAY_DELAY_DAYS), qty, perShare: d.amount, grossEur, netEur,
      })
    }
  }
  rows.sort((x, y) => x.exDate.localeCompare(y.exDate) || x.name.localeCompare(y.name))
  const months = keys.map(key => {
    const r = rows.filter(x => monthKey(x.exDate) === key)
    return { key, rows: r, netEur: r.reduce((s, x) => s + x.netEur, 0) }
  })
  return {
    months,
    rows,
    totalNetEur: rows.reduce((s, x) => s + x.netEur, 0),
    titles: new Set(rows.map(r => r.assetId)).size,
    next: rows[0] ?? null,
  }
}
