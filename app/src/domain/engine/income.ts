// Entrate e uscite di cassa che il grafico Andamento può contare nel rendimento (scelta di Andrea, 05/12/2026):
// dividendi netti (come nella scheda Dividendi: veri da IBKR o stimati da Yahoo) e interessi
// (interessi del prestito IBKR, interessi attivi, prestito titoli SYEP). Le commissioni restano fuori.
// Funzioni pure, senza rete.

import { num } from './fx.ts'
import type { CashflowLike } from './dividends.ts'

export interface IncomeDay {
  /** Dividendi netti del giorno in euro (positivi). */
  dividends: number
  /** Interessi del giorno in euro: negativi quelli pagati sul prestito, positivi quelli incassati. */
  interest: number
}

export const INTEREST_KINDS = ['margin-interest', 'credit-interest', 'lending'] as const

/**
 * Somma per giorno di dividendi netti e interessi, in euro.
 * `fx`: unità di valuta per 1 EUR in quel giorno (o l'ultimo prima); il cambio salvato sul movimento ha la precedenza.
 */
export function incomeByDate(
  dividends: { date: string; netEur: number }[],
  cashflows: CashflowLike[] | undefined,
  fx: (currency: string, date: string) => number | undefined,
): Record<string, IncomeDay> {
  const out: Record<string, IncomeDay> = {}
  const day = (d: string) => (out[d] ??= { dividends: 0, interest: 0 })
  for (const r of dividends) if (r?.date && Number.isFinite(r.netEur)) day(r.date).dividends += r.netEur
  for (const f of cashflows ?? []) {
    if (!f?.date || !(INTEREST_KINDS as readonly string[]).includes(f.kind ?? '')) continue
    const currency = (f.currency || 'EUR').toUpperCase()
    const saved = num(f.exchangeRate)
    const rate = currency === 'EUR' ? 1 : saved > 0 ? saved : fx(currency, f.date)
    if (!rate || rate <= 0) continue
    day(f.date).interest += num(f.amount) / rate
  }
  return out
}

/** Somma di dividendi e interessi fra due giorni (inclusi). */
export function incomeBetween(income: Record<string, IncomeDay>, from: string, to: string): IncomeDay {
  const s = { dividends: 0, interest: 0 }
  for (const [d, v] of Object.entries(income)) {
    if (d < from || d > to) continue
    s.dividends += v.dividends
    s.interest += v.interest
  }
  return s
}
