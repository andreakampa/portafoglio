import { describe, expect, it } from 'vitest'
import type { MarginPortfolio } from './engine/margin'
import { checkLeverage, leverageNow, openSymbols, type LeverageNow } from './leverageAlerts'

// 100 azioni da 100 € (10.000 €) con 4.000 € di prestito: patrimonio 6.000 €, leva 1,67x.
const portfolio: MarginPortfolio = {
  assets: {
    a: { ticker: 'AAA', valuta: 'EUR', tipoAsset: 'stock', transactions: [{ id: '1', date: '2026-01-02', type: 'buy', qty: 100, price: 80 }] },
    z: { ticker: 'ZZZ', valuta: 'EUR', tipoAsset: 'stock', transactions: [{ id: '2', date: '2026-01-02', type: 'buy', qty: 5, price: 10 }, { id: '3', date: '2026-02-02', type: 'sell', qty: 5, price: 12 }] },
  },
  marginStatus: { date: '2026-12-03', baseCurrency: 'EUR', baseCash: -4000, balances: [{ currency: 'EUR', endingCash: -4000, accrued: 0, ratePct: 5 }] },
}
const quote = (price: number) => ({ price, previousClose: null, currency: 'EUR' })
const lv = (leverage: number | null, callChangePct: number | null = -50): LeverageNow => ({ leverage, callChangePct, missingPrices: 0 })

describe('leva coi prezzi di adesso', () => {
  it('calcola leva e margin call', () => {
    const r = leverageNow({ portfolio, quotes: { AAA: quote(100) }, latestFx: {}, maintPct: 25, year: 2026 })!
    expect(r.leverage).toBeCloseTo(10000 / 6000, 3)
    // 6000 + x·10000 = 0,25·10000·(1+x) → x = −46,7%
    expect(r.callChangePct).toBeCloseTo(-46.7, 1)
  })

  it('solo i titoli aperti servono', () => {
    expect(openSymbols(portfolio)).toEqual(['AAA'])
  })

  it('senza dati di margine non calcola nulla', () => {
    expect(leverageNow({ portfolio: { assets: portfolio.assets }, quotes: {}, latestFx: {}, year: 2026 })).toBeNull()
  })
})

describe('notifiche della leva', () => {
  it('oltre la soglia: una notifica rossa, una volta sola', () => {
    const a = checkLeverage(lv(1.62, -18), 1.5, null, null)
    expect(a.notices.map(n => n.kind)).toEqual(['over'])
    expect(a.notices[0]!.title).toBe('🔴 Leva oltre la soglia: 1,62x')
    expect(a.notices[0]!.body).toContain('calo del 18%')
    expect(checkLeverage(lv(1.65), 1.5, null, a.fired).notices).toEqual([])
  })

  it('vicina alla soglia (dal 90%) e riarmo solo quando scende davvero', () => {
    const a = checkLeverage(lv(1.36), 1.5, null, null)
    expect(a.notices.map(n => n.kind)).toEqual(['near'])
    const b = checkLeverage(lv(1.34), 1.5, null, a.fired) // appena sotto 1,35: non si riarma ancora
    expect(b.fired.near).toBe(true)
    const c = checkLeverage(lv(1.2), 1.5, null, b.fired)
    expect(c.fired.near).toBe(false)
    expect(checkLeverage(lv(1.4), 1.5, null, c.fired).notices.map(n => n.kind)).toEqual(['near'])
  })

  it('dopo "oltre" non manda "vicina" quando torna appena sotto', () => {
    const a = checkLeverage(lv(1.6), 1.5, null, null)
    const b = checkLeverage(lv(1.45), 1.5, null, a.fired)
    expect(b.notices).toEqual([])
    expect(b.fired.over).toBe(false)
  })

  it('margin call vicina: sotto la percentuale scelta', () => {
    const a = checkLeverage(lv(1.2, -9), null, { callPct: 10 }, null)
    expect(a.notices.map(n => n.kind)).toEqual(['call'])
    expect(a.notices[0]!.body).toContain('calo del 9%')
    expect(checkLeverage(lv(1.2, -11), null, { callPct: 10 }, a.fired).fired.call).toBe(true) // 11 < 10 + 2
    expect(checkLeverage(lv(1.2, -13), null, { callPct: 10 }, a.fired).fired.call).toBe(false)
  })

  it('notifiche spente o leva non calcolabile: niente', () => {
    expect(checkLeverage(lv(2), 1.5, { push: false }, null).notices).toEqual([])
    expect(checkLeverage(lv(null), 1.5, null, null).notices).toEqual([])
  })
})
