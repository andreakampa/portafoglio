import { useEffect, useMemo, useState } from 'react'
import { buildHistory, type Closes, type History, type HistoryInput } from '../domain/engine/history.ts'
import type { IncomeDay } from '../domain/engine/income.ts'
import { marginDebtByDate, type MarginPortfolio } from '../domain/engine/margin.ts'
import type { MarginDayRow } from '../domain/ibkr/sync.ts'
import type { RawPortfolio } from '../domain/engine/portfolio.ts'
import { symbolOf } from '../domain/engine/valuation.ts'
import { loadCloses } from '../lib/priceHistory.ts'
import { mapLimit } from '../lib/proxy.ts'
import { localToday } from '../lib/today'

/** Indici di confronto (simbolo Yahoo, nome, valuta) e la loro versione con dividendi reinvestiti (total return). */
export const BENCHMARKS = [
  { symbol: '^GSPC', name: 'S&P 500', currency: 'USD', totalReturn: '^SP500TR' },
  { symbol: '^NDX', name: 'Nasdaq 100', currency: 'USD', totalReturn: '^XNDX' },
] as const

const TODAY = localToday()

// Le chiusure storiche cambiano solo una volta al giorno: cache in memoria per la sessione.
const memory = new Map<string, Promise<Closes>>()
function closesOf(symbol: string, range: '2y' | '5y' | '10y'): Promise<Closes> {
  const key = `${symbol}|${range}`
  let p = memory.get(key)
  if (!p) {
    p = loadCloses(symbol, range).catch(() => {
      memory.delete(key)
      return {}
    })
    memory.set(key, p)
  }
  return p
}

export interface HistoryState {
  status: 'loading' | 'ready'
  history: History | null
  /** Chiusure degli indici (anche le versioni total return) e cambio USD per 1 EUR (per riportarli in euro). */
  benchmarks: Record<string, Closes>
  eurUsd: Closes
  /** Debito sul margine in euro per ogni giorno dello storico; null se il portafoglio non ha dati sul margine. */
  debt: Map<string, number> | null
}

interface Loaded {
  for: RawPortfolio
  assets: HistoryInput['assets']
  closes: Record<string, Closes>
  fx: Record<string, Closes>
  benchmarks: Record<string, Closes>
}

/**
 * Storico del valore del portafoglio scelto e degli indici di confronto (Yahoo, via Worker).
 * `income` (facoltativo): dividendi netti e interessi per giorno, per il rendimento "con dividendi e interessi";
 * cambiarlo ricalcola lo storico senza scaricare di nuovo i prezzi.
 */
export function useHistory(portfolio: RawPortfolio | undefined, income?: Record<string, IncomeDay>): HistoryState {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const today = TODAY

  const assets = useMemo(
    () =>
      Object.entries(portfolio?.assets ?? {})
        .filter(([, a]) => (a.transactions ?? []).length)
        .map(([id, a]) => ({ symbol: symbolOf(a, id), currency: (a.valuta || 'EUR').toUpperCase(), transactions: a.transactions })),
    [portfolio],
  )

  useEffect(() => {
    if (!portfolio) return
    let alive = true
    const first = assets.flatMap(a => (a.transactions ?? []).map(t => t.date)).filter(Boolean).sort()[0] ?? today
    const years = (Date.parse(today) - Date.parse(first)) / (365 * 86400000)
    const range = years > 4.5 ? '10y' : years > 1.8 ? '5y' : '2y'
    const mp = portfolio as MarginPortfolio
    const marginRows: Partial<MarginDayRow>[] = Array.isArray(mp.marginDaily) ? mp.marginDaily : Object.values((mp.marginDaily ?? {}) as Record<string, MarginDayRow>)
    const marginCurrencies = marginRows.map(r => (r?.currency || 'EUR').toUpperCase())
    const currencies = [...new Set(assets.map(a => a.currency).concat(marginCurrencies).filter(c => c !== 'EUR').concat('USD'))]
    ;(async () => {
      const closes: Record<string, Closes> = {}
      await mapLimit([...new Set(assets.map(a => a.symbol))], 5, async s => void (closes[s] = await closesOf(s, range)))
      const fx: Record<string, Closes> = {}
      await mapLimit(currencies, 4, async c => void (fx[c] = await closesOf(`EUR${c}=X`, range)))
      const benchmarks: Record<string, Closes> = {}
      const indexSymbols = BENCHMARKS.flatMap(b => [b.symbol, b.totalReturn])
      await mapLimit(indexSymbols, 2, async s => void (benchmarks[s] = await closesOf(s, range)))
      if (alive) setLoaded({ for: portfolio, assets, closes, fx, benchmarks })
    })()
    return () => {
      alive = false
    }
  }, [portfolio, assets, today])

  // Durante il caricamento di un altro portafoglio resta visibile lo storico precedente (stato 'loading').
  const isCurrent = !!loaded && loaded.for === portfolio
  const incomeNow = isCurrent ? income : undefined
  const computed = useMemo(() => {
    if (!loaded) return null
    const history = buildHistory({ assets: loaded.assets, closes: loaded.closes, fx: loaded.fx, to: today, ...(incomeNow ? { income: incomeNow } : {}) })
    const debt = marginDebtByDate(loaded.for as MarginPortfolio, history.points.map(p => p.date), loaded.fx)
    return { history, debt }
  }, [loaded, today, incomeNow])

  if (!loaded || !computed) return { status: 'loading', history: null, benchmarks: {}, eurUsd: {}, debt: null }
  return { status: isCurrent ? 'ready' : 'loading', history: computed.history, benchmarks: loaded.benchmarks, eurUsd: loaded.fx.USD ?? {}, debt: computed.debt }
}
