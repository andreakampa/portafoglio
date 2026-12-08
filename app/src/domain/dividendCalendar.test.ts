import { describe, expect, it } from 'vitest'
import { dividendCalendar } from './dividendCalendar'
import type { RawAsset } from './engine/types'

const buy = (date: string, qty: number) => ({ id: date, date, type: 'buy' as const, qty, price: 10 })
const base = {
  symbolOf: (a: RawAsset, id: string) => a.ticker || id,
  regime: 'amministrato' as const,
  rateOf: (c: string) => (c === 'USD' ? 1.25 : undefined),
  today: '2026-12-08',
}

describe('calendario dei dividendi', () => {
  it('ripete i dividendi dell’ultimo anno per la quantità di oggi, netti, in 12 mesi', () => {
    const cal = dividendCalendar({
      ...base,
      assets: { msft: { nome: 'Microsoft', ticker: 'MSFT', valuta: 'USD', transactions: [buy('2020-01-02', 50)] } },
      yahoo: { MSFT: [
        { exDate: '2025-08-20', amount: 0.83 }, // un anno dopo è già passato
        { exDate: '2025-12-18', amount: 0.91 },
        { exDate: '2026-02-19', amount: 0.91 },
        { exDate: '2026-11-20', amount: 0.91 }, // novembre 2027 è l’ultima casella
      ] },
    })
    expect(cal.months.map(m => m.key)[0]).toBe('2026-12')
    expect(cal.months.at(-1)!.key).toBe('2027-11')
    expect(cal.rows.map(r => r.exDate)).toEqual(['2026-12-18', '2027-02-19', '2027-11-20'])
    const r = cal.rows[0]!
    // 50 × 0,91 $ / 1,25 = 36,40 € lordi; ritenuta 15% = 5,46; 26% su 30,94 = 8,04 → 22,90 netti
    expect(r.grossEur).toBeCloseTo(36.4)
    expect(r.netEur).toBeCloseTo(22.9, 1)
    expect(r.payDate).toBe('2027-01-08')
    expect(cal.next?.exDate).toBe('2026-12-18')
    expect(cal.titles).toBe(1)
    expect(cal.months[0]!.netEur).toBeCloseTo(r.netEur)
  })

  it('salta i titoli venduti e quelli senza cambio', () => {
    const cal = dividendCalendar({
      ...base,
      assets: {
        enel: { nome: 'Enel', ticker: 'ENEL.MI', valuta: 'EUR', transactions: [buy('2024-01-02', 100), { id: 's', date: '2026-06-01', type: 'sell', qty: 100, price: 7 }] },
        gbp: { ticker: 'X.L', valuta: 'GBP', transactions: [buy('2024-01-02', 10)] },
      },
      yahoo: { 'ENEL.MI': [{ exDate: '2026-01-20', amount: 0.23 }], 'X.L': [{ exDate: '2026-03-01', amount: 1 }] },
    })
    expect(cal.rows).toEqual([])
    expect(cal.totalNetEur).toBe(0)
    expect(cal.next).toBeNull()
  })

  it('dichiarativo: netto prima dell’imposta italiana', () => {
    const cal = dividendCalendar({
      ...base,
      regime: 'dichiarativo',
      assets: { etf: { nome: 'ETF', ticker: 'VWCE.DE', valuta: 'EUR', transactions: [buy('2024-01-02', 100)] } },
      yahoo: { 'VWCE.DE': [{ exDate: '2026-03-16', amount: 0.5 }] },
    })
    expect(cal.rows[0]!.netEur).toBeCloseTo(50)
  })
})
