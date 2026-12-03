import { describe, expect, it } from 'vitest'
import { overviewKpis, topPositions } from './overview'
import type { PositionRow } from './engine/valuation'

const row = (p: Partial<PositionRow>): PositionRow => ({
  assetId: 'a', symbol: 'A', currency: 'EUR', qty: 1, isShort: false, pmcNative: 1, costEur: 100, costTodayFxEur: 100, price: 1,
  valueEur: 110, unrealizedEur: 10, unrealizedPct: 10, dayChangePct: 10, realizedEur: 0, ...p,
})

describe('numeri della Panoramica', () => {
  it('variazione di oggi da prezzi e chiusura di ieri, anche con gli short', () => {
    const k = overviewKpis(
      [row({}), row({ assetId: 'b', isShort: true, valueEur: -90, dayChangePct: 10 }), row({ assetId: 'c', dayChangePct: null })],
      { valueEur: 130, investedEur: 200, unrealizedEur: -5, missingPrices: 0 },
      [{ year: 2026, gainEur: 50, taxEur: 13 } as never, { year: 2025, gainEur: 999, taxEur: 1 } as never],
      2026,
    )
    // Long: 100 → 110 (+10). Short: il prezzo è sceso del 10% (da 100 a 90): +10 per chi è short.
    expect(k.dayEur).toBeCloseTo(20)
    expect(k.dayPct).toBeCloseTo(10)
    expect(k).toMatchObject({ valueEur: 130, realizedYearEur: 50, taxYearEur: 13 })
  })

  it('non realizzato al cambio di oggi come IBKR, quello fiscale a parte', () => {
    // Comprato a 100 $ quando 1 € = 1,25 $ (costo storico 80 €); oggi 1 € = 1,10 $: costo al cambio di oggi 90,91 €.
    // Il titolo vale ancora 100 $ = 90,91 €: per IBKR il risultato è 0, quello fiscale +10,91 € (solo effetto cambio).
    const r = row({ currency: 'USD', costEur: 80, costTodayFxEur: 100 / 1.1, valueEur: 100 / 1.1, unrealizedEur: 100 / 1.1 - 80 })
    const k = overviewKpis([r, row({ assetId: 's', isShort: true, costTodayFxEur: 50, valueEur: -40 })], { valueEur: 0, investedEur: 0, unrealizedEur: 10.91, missingPrices: 0 }, [], 2026)
    expect(k.unrealizedEur).toBeCloseTo(10) // 0 dal titolo in dollari + 10 dallo short
    expect(k.investedEur).toBeCloseTo(90.91)
    expect(k.unrealizedHistoricEur).toBeCloseTo(10.91)
  })

  it('patrimonio netto come IBKR: titoli meno prestito, % di oggi sul netto di ieri', () => {
    // Titoli 110 (ieri 100), prestito 50: netto 60, ieri 50 → +10 € = +20% (sul lordo sarebbe +10%).
    const k = overviewKpis([row({})], { valueEur: 110, investedEur: 100, unrealizedEur: 10, missingPrices: 0 }, [], 2026, -50)
    expect(k.netEur).toBeCloseTo(60)
    expect(k.dayEur).toBeCloseTo(10)
    expect(k.dayPct).toBeCloseTo(10)
    expect(k.netDayPct).toBeCloseTo(20)
    // Senza saldo di cassa il netto è il valore dei titoli.
    const s = overviewKpis([row({})], { valueEur: 110, investedEur: 100, unrealizedEur: 10, missingPrices: 0 }, [], 2026)
    expect(s).toMatchObject({ netEur: 110, cashEur: null })
    expect(s.netDayPct).toBeCloseTo(10)
  })

  it('posizioni più grandi, senza quelle chiuse', () => {
    const t = topPositions([row({ assetId: 'x', valueEur: 5 }), row({ assetId: 'y', valueEur: -50, isShort: true }), row({ assetId: 'z', qty: 0, valueEur: 0 })], 2)
    expect(t.map(r => r.assetId)).toEqual(['y', 'x'])
  })
})
