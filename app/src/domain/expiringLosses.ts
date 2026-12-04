// Minus che scadono il 31/12 di quest'anno: quanto ne resta e quali titoli in guadagno vendere per usarle.
// Le cifre vengono dal motore vero (simulate): stesso regime (costo medio o LIFO), cambi storici e cassetto
// dei numeri reali. Funzione pura, senza rete.

import { BOND_WEIGHT, plusNotCompensable, type FiscalResult } from './engine/fiscal.ts'
import type { RawPortfolio } from './engine/portfolio.ts'
import type { FxLookup } from './engine/types.ts'
import type { PositionRow } from './engine/valuation.ts'
import { simulate, type SimOp } from './simulation.ts'

/** Aliquota sulla base imponibile: una minus usata fa risparmiare il 26% di sé stessa (anche sui titoli di Stato, già pesati al 48,08%). */
const TAX_RATE = 0.26
/** Quanti titoli provare al massimo (ognuno è un ricalcolo del portafoglio). */
const MAX_CANDIDATES = 15

export interface ExpiringSale {
  assetId: string
  symbol: string
  name: string
  /** Plus non realizzata del titolo (vista del broker, al cambio di oggi). */
  unrealizedEur: number
  qtyHeld: number
  /** Quantità da vendere (tutta o una parte) e prezzo di oggi nella valuta del titolo. */
  qty: number
  price: number
  /** Plus fiscale che si realizza vendendo `qty`, minus usate e tasse risparmiate (26% delle minus usate). */
  gainEur: number
  lossesUsedEur: number
  taxSavedEur: number
}

export interface ExpiringPlan {
  year: number
  /** Minus che scadono il 31/12 di `year` e non sono ancora state usate. */
  expiringEur: number
  /** Anni in cui sono nate. */
  fromYears: number[]
  sales: ExpiringSale[]
  /** Minus in scadenza coperte dalle vendite proposte e tasse risparmiate in tutto. */
  coveredEur: number
  taxSavedEur: number
}

const round = (x: number, d = 2) => Math.round(x * 10 ** d) / 10 ** d

/** Minus in scadenza quest'anno (solo "strumenti": quelle delle crypto compensano solo crypto). */
export function expiringLosses(fiscal: FiscalResult, year: number): { eur: number; fromYears: number[] } {
  const b = fiscal.buckets.filter(x => x.category === 'strumenti' && x.expiresYear === year && x.remainingEur > 0.005)
  return { eur: round(b.reduce((s, x) => s + x.remainingEur, 0)), fromYears: b.map(x => x.year).sort() }
}

/** Giorni dal giorno `today` (AAAA-MM-GG) al 31/12 dello stesso anno, compreso. */
export function daysLeftInYear(today: string): number {
  const d = new Date(`${today}T00:00:00Z`)
  const end = Date.UTC(d.getUTCFullYear(), 11, 31)
  return Math.round((end - d.getTime()) / 86400000) + 1
}

/** L'avviso in Panoramica si mostra a novembre e dicembre. */
export const showExpiringNotice = (today: string) => Number(today.slice(5, 7)) >= 11

/**
 * Piano di vendite per usare le minus in scadenza: prima i titoli con più guadagno, finché le minus sono coperte.
 * Esclusi ETF e fondi (plus non compensabili), crypto (altro cassetto) e short. null se non c'è nulla in scadenza.
 */
export function expiringLossPlan(input: {
  portfolio: RawPortfolio
  fiscal: FiscalResult
  rows: PositionRow[]
  fx: FxLookup
  latestFx: Record<string, number>
  today: string
}): ExpiringPlan | null {
  const { portfolio, fiscal, rows, fx, latestFx, today } = input
  const year = Number(today.slice(0, 4))
  const { eur: expiringEur, fromYears } = expiringLosses(fiscal, year)
  if (expiringEur <= 0) return null

  const assets = portfolio.assets ?? {}
  const candidates = rows
    .filter(r => {
      const type = assets[r.assetId]?.tipoAsset
      return r.qty > 0 && !r.isShort && r.price != null && r.price > 0 && (r.unrealizedEur ?? 0) > 0 && !plusNotCompensable(type) && type !== 'crypto'
    })
    .sort((a, b) => (b.unrealizedEur ?? 0) - (a.unrealizedEur ?? 0))
    .slice(0, MAX_CANDIDATES)

  const sim = (ops: SimOp[]) => simulate({ portfolio, fx, latestFx, ops, today })
  const op = (r: PositionRow, qty: number): SimOp => ({ id: `scad-${r.assetId}`, assetId: r.assetId, type: 'sell', qty, price: r.price!, commissionEur: 0 })

  const picked: { row: PositionRow; qty: number }[] = []
  let left = expiringEur
  for (const r of candidates) {
    if (left <= 0.005) break
    // Plus fiscale vendendo tutto (costo storico, LIFO o medio): può essere diversa dal non realizzato del broker.
    const full = sim([op(r, r.qty)]).gainEur
    if (!(full > 0.005)) continue
    const weight = assets[r.assetId]?.tipoAsset === 'bond' ? BOND_WEIGHT : 1
    const capacity = full * weight
    let qty = r.qty
    if (capacity > left) {
      // Ne basta una parte: stima proporzionale, arrotondata per eccesso (a pezzi interi se lo è la posizione).
      const raw = (left / capacity) * r.qty
      const whole = Number.isInteger(r.qty)
      qty = Math.min(r.qty, whole ? Math.ceil(raw) : Math.ceil(raw * 10000) / 10000)
    }
    picked.push({ row: r, qty })
    left -= Math.min(capacity, (capacity * qty) / r.qty)
  }
  if (!picked.length) return { year, expiringEur, fromYears, sales: [], coveredEur: 0, taxSavedEur: 0 }

  // Ricalcolo con tutte le vendite insieme: minus usate davvero (prima le più vecchie, cioè quelle in scadenza).
  const all = sim(picked.map(p => op(p.row, p.qty)))
  const coveredEur = round(Math.min(expiringEur, all.lossesUsedEur))
  // Ripartizione per titolo: in ordine, ogni vendita usa le minus in scadenza che restano.
  let pool = coveredEur
  const sales: ExpiringSale[] = picked.map(p => {
    const res = all.ops.find(o => o.op.assetId === p.row.assetId)
    const gainEur = round(res?.gainEur ?? 0)
    const weight = assets[p.row.assetId]?.tipoAsset === 'bond' ? BOND_WEIGHT : 1
    const used = round(Math.max(0, Math.min(pool, gainEur * weight)))
    pool -= used
    const a = assets[p.row.assetId]
    return {
      assetId: p.row.assetId,
      symbol: p.row.symbol,
      name: (a?.nome || p.row.symbol).trim(),
      unrealizedEur: round(p.row.unrealizedEur ?? 0),
      qtyHeld: p.row.qty,
      qty: p.qty,
      price: p.row.price!,
      gainEur,
      lossesUsedEur: used,
      taxSavedEur: round(used * TAX_RATE),
    }
  })
  return { year, expiringEur, fromYears, sales, coveredEur, taxSavedEur: round(coveredEur * TAX_RATE) }
}

/** Operazioni da mettere nel carrello del Simulatore (id nuovi, per non sostituire quelle già presenti). */
export function expiringSaleOps(sales: ExpiringSale[], newId: () => string): SimOp[] {
  return sales.map(s => ({ id: newId(), assetId: s.assetId, type: 'sell', qty: s.qty, price: s.price, commissionEur: 0 }))
}
