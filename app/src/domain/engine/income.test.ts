import { describe, expect, it } from 'vitest'
import { incomeBetween, incomeByDate } from './income'

describe('incomeByDate', () => {
  const fx = (c: string) => (c === 'USD' ? 1.25 : undefined)

  it('somma dividendi netti e interessi per giorno, in euro', () => {
    const inc = incomeByDate(
      [{ date: '2026-03-02', netEur: 10 }, { date: '2026-03-02', netEur: 5 }],
      [
        { date: '2026-03-02', kind: 'margin-interest', currency: 'USD', amount: -25 },
        { date: '2026-03-03', kind: 'lending', currency: 'EUR', amount: 2 },
        { date: '2026-03-03', kind: 'credit-interest', currency: 'USD', amount: 5, exchangeRate: 1 },
        { date: '2026-03-03', kind: 'fee', currency: 'EUR', amount: -10 },
        { date: '2026-03-03', kind: 'dividend', currency: 'EUR', amount: 99 },
      ],
      fx,
    )
    expect(inc['2026-03-02']).toEqual({ dividends: 15, interest: -20 })
    expect(inc['2026-03-03']).toEqual({ dividends: 0, interest: 7 })
  })

  it('salta gli interessi senza cambio', () => {
    expect(incomeByDate([], [{ date: '2026-03-02', kind: 'margin-interest', currency: 'CHF', amount: -5 }], fx)).toEqual({})
  })

  it('incomeBetween conta i giorni inclusi', () => {
    const inc = { '2026-01-01': { dividends: 1, interest: -1 }, '2026-02-01': { dividends: 2, interest: -3 }, '2026-03-01': { dividends: 4, interest: 0 } }
    expect(incomeBetween(inc, '2026-02-01', '2026-03-01')).toEqual({ dividends: 6, interest: -3 })
  })
})
