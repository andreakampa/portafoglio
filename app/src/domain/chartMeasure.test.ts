import { describe, expect, it } from 'vitest'
import { compoundBetween, hasFlows, lineChange, mainPct, periodChange, valueOn } from './chartMeasure'

const pts = (...vals: [string, number][]) => vals.map(([date, v]) => ({ date, v }))

describe('valueOn', () => {
  const s = pts(['2026-01-02', 10], ['2026-01-05', 20], ['2026-01-09', 30])
  it('giorno esatto o ultimo prima (weekend, festivi)', () => {
    expect(valueOn(s, '2026-01-05')?.v).toBe(20)
    expect(valueOn(s, '2026-01-07')?.v).toBe(20)
    expect(valueOn(s, '2026-02-01')?.v).toBe(30)
  })
  it('prima di tutti i giorni: il primo disponibile; serie vuota: niente', () => {
    expect(valueOn(s, '2025-12-31')?.date).toBe('2026-01-02')
    expect(valueOn([], '2026-01-01')).toBeUndefined()
  })
})

describe('periodChange (misura nella vista Valore)', () => {
  // 10.000 € che salgono del 10%, poi un versamento di 5.000 €, poi un altro +10%.
  const value = pts(['2026-03-02', 10_000], ['2026-03-10', 11_000], ['2026-03-11', 16_000], ['2026-03-20', 17_600])
  const base = pts(['2026-03-02', 10_000], ['2026-03-10', 10_000], ['2026-03-11', 15_000], ['2026-03-20', 15_000])
  const perf = pts(['2026-03-02', 0], ['2026-03-10', 10], ['2026-03-11', 10], ['2026-03-20', 21])

  it('variazione in €, giorni e % semplice', () => {
    const m = periodChange({ value }, '2026-03-02', '2026-03-20')!
    expect(m.from).toEqual({ date: '2026-03-02', v: 10_000 })
    expect(m.to).toEqual({ date: '2026-03-20', v: 17_600 })
    expect(m.change).toBe(7_600)
    expect(m.simplePct).toBeCloseTo(76)
    expect(m.days).toBe(18)
    expect(m.flows).toBeNull()
    expect(m.twrPct).toBeNull()
  })

  it('separa i versamenti dal guadagno e dà la % al netto dei versamenti (TWR)', () => {
    const m = periodChange({ value, base, perf }, '2026-03-02', '2026-03-20')!
    expect(m.flows).toBe(5_000)
    expect(m.gain).toBe(2_600)
    expect(m.twrPct).toBeCloseTo(21)
    expect(hasFlows(m)).toBe(true)
  })

  it('il TWR di un tratto che non parte dall\'inizio è composto, non una differenza', () => {
    const m = periodChange({ value, base, perf }, '2026-03-10', '2026-03-20')!
    expect(m.twrPct).toBeCloseTo(10)
    expect(m.flows).toBe(5_000)
    expect(m.gain).toBe(1_600)
  })

  it('gli estremi si possono dare al contrario (trascinando verso sinistra)', () => {
    expect(periodChange({ value }, '2026-03-20', '2026-03-02')!.change).toBe(7_600)
  })

  it('prelievi: flussi negativi', () => {
    const v = pts(['2026-01-01', 10_000], ['2026-01-31', 8_000])
    const b = pts(['2026-01-01', 10_000], ['2026-01-31', 7_000])
    const m = periodChange({ value: v, base: b }, '2026-01-01', '2026-01-31')!
    expect(m.flows).toBe(-3_000)
    expect(m.gain).toBe(1_000)
  })

  it('inizio a zero: niente % semplice; serie vuota: niente misura', () => {
    expect(periodChange({ value: pts(['2026-01-01', 0], ['2026-01-02', 100]) }, '2026-01-01', '2026-01-02')!.simplePct).toBeNull()
    expect(periodChange({ value: [] }, '2026-01-01', '2026-01-02')).toBeNull()
  })
})

describe('mainPct (scelta di Andrea: % al netto dei versamenti)', () => {
  const m = periodChange(
    { value: pts(['2026-01-01', 100], ['2026-01-02', 200]), base: pts(['2026-01-01', 100], ['2026-01-02', 190]), perf: pts(['2026-01-01', 0], ['2026-01-02', 5]) },
    '2026-01-01',
    '2026-01-02',
  )!
  it('twr: il rendimento della vista Performance, non il +100% dovuto al versamento', () => {
    expect(mainPct(m, 'twr')).toBeCloseTo(5)
    expect(mainPct(m, 'simple')).toBeCloseTo(100)
  })
  it('senza dati di performance si ripiega sulla % semplice', () => {
    expect(mainPct({ ...m, twrPct: null }, 'twr')).toBeCloseTo(100)
  })
  it('versamenti sotto 1 € non contano', () => {
    expect(hasFlows({ ...m, flows: 0.4 })).toBe(false)
    expect(hasFlows({ ...m, flows: null })).toBe(false)
  })
})

describe('lineChange (grafici di una sola linea)', () => {
  it('linea di rendimento in %: rendimento composto del tratto', () => {
    const r = pts(['2026-01-01', 10], ['2026-02-01', 21])
    const m = lineChange(r, '2026-01-01', '2026-02-01', 'return')!
    expect(m.twrPct).toBeCloseTo(10)
    expect(m.simplePct).toBeNull()
    expect(compoundBetween(-50, 0)).toBeCloseTo(100)
  })
  it('linea di valori: variazione e % semplice', () => {
    const m = lineChange(pts(['2026-01-01', 50], ['2026-02-01', 60]), '2026-01-01', '2026-02-01', 'value')!
    expect(m.change).toBe(10)
    expect(m.simplePct).toBeCloseTo(20)
  })
})

describe('periodChange con dividendi e interessi', () => {
  it('somma dividendi e interessi del tratto al guadagno e li mostra a parte', () => {
    const value = [{ date: '2026-01-01', v: 1000 }, { date: '2026-02-01', v: 1100 }]
    const base = [{ date: '2026-01-01', v: 1000 }, { date: '2026-02-01', v: 1050 }]
    const dividends = [{ date: '2026-01-01', v: 10 }, { date: '2026-02-01', v: 30 }]
    const interest = [{ date: '2026-01-01', v: -5 }, { date: '2026-02-01', v: -15 }]
    const m = periodChange({ value, base, dividends, interest }, '2026-01-01', '2026-02-01')!
    expect(m.income).toEqual({ dividends: 20, interest: -10 })
    expect(m.gain).toBe(100 - 50 + 20 - 10)
  })

  it('senza le serie non cambia nulla', () => {
    const m = periodChange({ value: [{ date: '2026-01-01', v: 1 }, { date: '2026-01-02', v: 2 }] }, '2026-01-01', '2026-01-02')!
    expect(m.income).toBeUndefined()
  })
})
