import { describe, expect, it } from 'vitest'
import type { DividendRow } from './engine/dividends.ts'
import { dividendList, dividendsCsv, nameDividends } from './dividendList.ts'

const row = (date: string, symbol: string, gross: number, extra: Partial<DividendRow> = {}): DividendRow => ({
  key: `${symbol}#${date}`, date, year: Number(date.slice(0, 4)), symbol, currency: 'USD',
  grossEur: gross, withholdingEur: gross * 0.15, taxEur: gross * 0.26, netEur: gross * 0.85, source: 'ibkr', ...extra,
})

const assets = {
  a1: { ticker: 'KO', nome: 'Coca-Cola', valuta: 'USD', transactions: [] },
  a2: { ticker: 'ENEL.MI', nome: 'Enel', valuta: 'EUR', isin: 'IT0003128367', transactions: [] },
}

describe('nameDividends', () => {
  it('trova il titolo per ISIN, simbolo senza borsa, altrimenti tiene il simbolo', () => {
    const named = nameDividends([row('2026-04-01', 'KO', 10), row('2026-05-01', 'XX', 5, { isin: 'IT0003128367' }), row('2026-06-01', 'ENEL', 3), row('2026-07-01', 'ZZZ', 1)], assets)
    expect(named.map(r => [r.name, r.titleKey])).toEqual([
      ['Coca-Cola', 'a1'], ['Enel', 'a2'], ['Enel', 'a2'], ['ZZZ', 'sym:ZZZ'],
    ])
  })
})

describe('dividendList', () => {
  const all = nameDividends([
    row('2025-12-15', 'KO', 20),
    row('2026-01-10', 'KO', 10),
    row('2026-03-05', 'ENEL', 30, { currency: 'EUR', withholdingEur: 0, netEur: 30 }),
    row('2026-03-20', 'KO', 12),
    row('2023-06-01', 'KO', 4),
  ], assets)

  it('anno scelto: righe dalla più recente, totali e i 12 mesi', () => {
    const l = dividendList(all, { year: 2026, title: 'all' })
    expect(l.years).toEqual([2026, 2025, 2023])
    expect(l.rows.map(r => r.date)).toEqual(['2026-03-20', '2026-03-05', '2026-01-10'])
    expect(l.totals.count).toBe(3)
    expect(l.totals.grossEur).toBeCloseTo(52)
    expect(l.buckets).toHaveLength(12)
    expect(l.buckets[0]!.grossEur).toBeCloseTo(10)
    expect(l.buckets[2]!.count).toBe(2)
    expect(l.buckets[2]!.label).toBe('mar')
    expect(l.last?.date).toBe('2026-03-20')
  })

  it('tutti gli anni: un elemento per anno, anche quelli vuoti in mezzo', () => {
    const l = dividendList(all, { year: 'all', title: 'all' })
    expect(l.buckets.map(b => [b.key, b.count])).toEqual([['2023', 1], ['2024', 0], ['2025', 1], ['2026', 3]])
  })

  it('per titolo: somma e ordine dal netto più alto; filtro sul titolo', () => {
    const l = dividendList(all, { year: 'all', title: 'all' })
    expect(l.byTitle.map(t => [t.name, t.count])).toEqual([['Coca-Cola', 4], ['Enel', 1]])
    expect(l.byTitle[0]!.lastDate).toBe('2026-03-20')
    expect(l.titles.map(t => t.name)).toEqual(['Coca-Cola', 'Enel'])
    const only = dividendList(all, { year: 'all', title: 'a2' })
    expect(only.rows).toHaveLength(1)
    expect(only.totals.netEur).toBeCloseTo(30)
  })

  it('nessun dividendo: liste vuote', () => {
    const l = dividendList([], { year: 'all', title: 'all' })
    expect(l.rows).toEqual([])
    expect(l.buckets).toEqual([])
    expect(l.last).toBeNull()
  })
})

describe('dividendsCsv', () => {
  it('punto e virgola, virgola decimale, nomi con ; tra virgolette', () => {
    const [r] = nameDividends([row('2026-01-10', 'KO', 10)], { a1: { ...assets.a1, nome: 'Coca;Cola' } })
    const csv = dividendsCsv([r!]).split('\n')
    expect(csv[0]).toMatch(/^Data;Titolo/)
    expect(csv[1]).toBe('2026-01-10;"Coca;Cola";KO;USD;10,00;1,50;2,60;8,50;IBKR')
  })
})
