// Pagina "Dividendi": tutti i dividendi del portafoglio in una lista (come il riquadro Dividendi del sito vecchio),
// con filtro per anno e per titolo, totali, somma per mese (o per anno) e per titolo.
import type { DividendRow } from './engine/dividends.ts'
import type { RawAsset } from './engine/types.ts'

export interface DividendListRow extends DividendRow {
  /** Nome del titolo nel portafoglio (se lo trova), altrimenti il simbolo. */
  name: string
  /** Chiave del titolo per il filtro: id nel portafoglio o simbolo. */
  titleKey: string
}

export interface DividendTotals {
  count: number
  grossEur: number
  withholdingEur: number
  taxEur: number
  netEur: number
}

export interface DividendBucket extends DividendTotals {
  /** "2026-03" per i mesi, "2026" per gli anni. */
  key: string
  label: string
}

export interface DividendTitle extends DividendTotals {
  titleKey: string
  name: string
  symbol: string
  lastDate: string
}

export interface DividendList {
  years: number[]
  titles: { titleKey: string; name: string }[]
  rows: DividendListRow[]
  totals: DividendTotals
  /** Anno scelto: i 12 mesi. "Tutti": un elemento per anno, dal più vecchio. */
  buckets: DividendBucket[]
  byTitle: DividendTitle[]
  last: DividendListRow | null
}

const MONTHS = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic']
const base = (s: string) => s.trim().toUpperCase().split('.')[0]!
const zero = (): DividendTotals => ({ count: 0, grossEur: 0, withholdingEur: 0, taxEur: 0, netEur: 0 })
const add = (t: DividendTotals, r: DividendRow) => {
  t.count++
  t.grossEur += r.grossEur
  t.withholdingEur += r.withholdingEur
  t.taxEur += r.taxEur
  t.netEur += r.netEur
}

/** Collega ogni dividendo al titolo del portafoglio (ISIN, poi simbolo senza borsa, poi nome). */
export function nameDividends(rows: DividendRow[], assets: Record<string, RawAsset & { isin?: string }>): DividendListRow[] {
  const entries = Object.entries(assets)
  return rows.map(r => {
    const sym = base(r.symbol || '')
    const hit =
      (r.isin && entries.find(([, a]) => a.isin === r.isin)) ||
      (sym && entries.find(([id, a]) => base(a.ticker || id) === sym)) ||
      (sym && entries.find(([, a]) => base(a.nome || '') === sym))
    const name = hit ? hit[1].nome || hit[1].ticker || r.symbol : r.symbol || 'Dividendo'
    return { ...r, name, titleKey: hit ? hit[0] : `sym:${sym || r.key}` }
  })
}

export function dividendList(all: DividendListRow[], filter: { year: number | 'all'; title: string | 'all' }): DividendList {
  const years = [...new Set(all.map(r => r.year))].sort((a, b) => b - a)
  const titleMap = new Map<string, string>()
  for (const r of all) if (!titleMap.has(r.titleKey)) titleMap.set(r.titleKey, r.name)
  const titles = [...titleMap].map(([titleKey, name]) => ({ titleKey, name })).sort((a, b) => a.name.localeCompare(b.name, 'it'))

  const rows = all
    .filter(r => (filter.year === 'all' || r.year === filter.year) && (filter.title === 'all' || r.titleKey === filter.title))
    .sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, 'it'))

  const totals = zero()
  for (const r of rows) add(totals, r)

  let buckets: DividendBucket[]
  if (filter.year === 'all') {
    const ys = [...new Set(rows.map(r => r.year))].sort((a, b) => a - b)
    const from = ys[0]
    const to = ys[ys.length - 1]
    buckets = []
    if (from !== undefined && to !== undefined) for (let y = from; y <= to; y++) buckets.push({ key: String(y), label: String(y), ...zero() })
    for (const r of rows) add(buckets.find(b => b.key === String(r.year))!, r)
  } else {
    const y = filter.year
    buckets = MONTHS.map((label, i) => ({ key: `${y}-${String(i + 1).padStart(2, '0')}`, label, ...zero() }))
    for (const r of rows) add(buckets[Number(r.date.slice(5, 7)) - 1]!, r)
  }

  const byTitleMap = new Map<string, DividendTitle>()
  for (const r of rows) {
    const t = byTitleMap.get(r.titleKey) ?? { titleKey: r.titleKey, name: r.name, symbol: r.symbol, lastDate: r.date, ...zero() }
    add(t, r)
    if (r.date > t.lastDate) t.lastDate = r.date
    byTitleMap.set(r.titleKey, t)
  }
  const byTitle = [...byTitleMap.values()].sort((a, b) => b.netEur - a.netEur)

  return { years, titles, rows, totals, buckets, byTitle, last: rows[0] ?? null }
}

/** CSV con punto e virgola e virgola decimale (si apre bene in Excel italiano). */
export function dividendsCsv(rows: DividendListRow[]): string {
  const n = (x: number) => x.toFixed(2).replace('.', ',')
  const head = 'Data;Titolo;Simbolo;Valuta;Lordo €;Ritenuta estera €;Imposta 26% €;Netto €;Fonte'
  const esc = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s)
  return [head, ...rows.map(r => [r.date, esc(r.name), esc(r.symbol), r.currency, n(r.grossEur), n(r.withholdingEur), n(r.taxEur), n(r.netEur), r.source === 'ibkr' ? 'IBKR' : 'stima'].join(';'))].join('\n')
}
