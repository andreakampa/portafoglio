import { describe, expect, it } from 'vitest'
import { computePortfolio, type RawPortfolio } from './engine/portfolio'
import type { PositionRow } from './engine/valuation'
import { daysLeftInYear, expiringLossPlan, expiringLosses, expiringSaleOps, showExpiringNotice } from './expiringLosses'

const TODAY = '2026-12-04'
const noFx = () => undefined

// Minus del 2022 (a mano, 500 €) che scade il 31/12/2026; tre titoli in guadagno e un ETF in guadagno.
const portfolio = (manual = 500): RawPortfolio => ({
  taxRegime: 'amministrato',
  fiscal: { manualLosses: manual ? [{ amount: manual, date: '2022-06-01', title: 'Minus 2022' }] : [] },
  assets: {
    a: { nome: 'Alfa', ticker: 'ALFA', valuta: 'EUR', tipoAsset: 'stock', transactions: [{ id: 'a1', date: '2025-01-10', type: 'buy', qty: 10, price: 100 }] },
    b: { nome: 'Beta', ticker: 'BETA', valuta: 'EUR', tipoAsset: 'stock', transactions: [{ id: 'b1', date: '2025-01-10', type: 'buy', qty: 100, price: 10 }] },
    e: { nome: 'Un ETF', ticker: 'ETF', valuta: 'EUR', tipoAsset: 'etf', transactions: [{ id: 'e1', date: '2025-01-10', type: 'buy', qty: 10, price: 100 }] },
  },
})
const prices: Record<string, number> = { a: 140, b: 13, e: 200 } // Alfa +400, Beta +300, ETF +1000

function rowsOf(p: RawPortfolio): PositionRow[] {
  const r = computePortfolio(p, noFx)
  return Object.entries(r.positions).map(([id, pos]) => ({
    assetId: id, symbol: p.assets![id]!.ticker!, currency: 'EUR', qty: pos.qty, isShort: false, pmcNative: pos.pmcNative,
    costEur: pos.costEur, costTodayFxEur: pos.costEur, price: prices[id]!, valueEur: pos.qty * prices[id]!,
    unrealizedEur: pos.qty * prices[id]! - pos.costEur, unrealizedPct: null, dayChangePct: null, realizedEur: 0,
  }))
}
const plan = (p: RawPortfolio) => expiringLossPlan({ portfolio: p, fiscal: computePortfolio(p, noFx).fiscal, rows: rowsOf(p), fx: noFx, latestFx: {}, today: TODAY })

describe('minus in scadenza', () => {
  it('trova le minus che scadono quest’anno', () => {
    expect(expiringLosses(computePortfolio(portfolio(), noFx).fiscal, 2026)).toEqual({ eur: 500, fromYears: [2022] })
    expect(expiringLosses(computePortfolio(portfolio(), noFx).fiscal, 2025).eur).toBe(0)
  })

  it('niente in scadenza: nessun piano', () => {
    expect(plan(portfolio(0))).toBeNull()
  })

  it('vende prima il titolo con più guadagno, poi solo la parte che serve; salta gli ETF', () => {
    const p = plan(portfolio())!
    expect(p.expiringEur).toBe(500)
    expect(p.sales.map(s => s.symbol)).toEqual(['ALFA', 'BETA'])
    expect(p.sales[0]).toMatchObject({ qty: 10, gainEur: 400, lossesUsedEur: 400, taxSavedEur: 104 })
    // Beta: servono 100 € di plus, 3 € a pezzo → 34 pezzi (per eccesso).
    expect(p.sales[1]).toMatchObject({ qty: 34, qtyHeld: 100, gainEur: 102, lossesUsedEur: 100 })
    expect(p.coveredEur).toBe(500)
    expect(p.taxSavedEur).toBe(130)
  })

  it('se i guadagni non bastano copre quello che può', () => {
    const p = plan(portfolio(2000))!
    expect(p.sales).toHaveLength(2)
    expect(p.coveredEur).toBe(700)
  })

  it('operazioni per il carrello del Simulatore', () => {
    let n = 0
    const ops = expiringSaleOps(plan(portfolio())!.sales, () => `id${++n}`)
    expect(ops).toEqual([
      { id: 'id1', assetId: 'a', type: 'sell', qty: 10, price: 140, commissionEur: 0 },
      { id: 'id2', assetId: 'b', type: 'sell', qty: 34, price: 13, commissionEur: 0 },
    ])
  })

  it('giorni che restano e periodo dell’avviso', () => {
    expect(daysLeftInYear('2026-12-04')).toBe(28)
    expect(daysLeftInYear('2026-12-31')).toBe(1)
    expect(showExpiringNotice('2026-11-01')).toBe(true)
    expect(showExpiringNotice('2026-10-31')).toBe(false)
  })
})
