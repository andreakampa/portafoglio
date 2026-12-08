import { describe, expect, it } from 'vitest'
import { downsample, parseYahoo } from './prices.ts'

describe('parseYahoo', () => {
  it('prezzo, chiusura di ieri, 52 settimane e prezzi del giorno (senza buchi)', () => {
    const q = parseYahoo({
      chart: {
        result: [{
          meta: { symbol: 'GOOGL', regularMarketPrice: 282.1, chartPreviousClose: 265.29, currency: 'USD', regularMarketTime: 10, fiftyTwoWeekLow: 264.22, fiftyTwoWeekHigh: 408.61 },
          indicators: { quote: [{ close: [280.3349914550781, null, 277.5] }] },
        }],
      },
    })
    expect(q).toMatchObject({ symbol: 'GOOGL', price: 282.1, previousClose: 265.29, low52: 264.22, high52: 408.61, time: 10000 })
    expect(q?.spark).toEqual([280.335, 277.5])
  })
  it('riduce le serie lunghe tenendo primo e ultimo punto', () => {
    const xs = Array.from({ length: 79 }, (_, i) => i)
    const d = downsample(xs, 40)
    expect(d).toHaveLength(40)
    expect(d[0]).toBe(0)
    expect(d[39]).toBe(78)
  })
})

describe('pre-market e after-market', () => {
  const period = { pre: { start: 100, end: 200 }, regular: { start: 200, end: 300 }, post: { start: 300, end: 400 } }
  const chart = (timestamp: number[], close: (number | null)[]) => ({
    chart: { result: [{
      meta: { symbol: 'AMZN', regularMarketPrice: 200, chartPreviousClose: 190, currency: 'USD', currentTradingPeriod: period },
      timestamp, indicators: { quote: [{ close }] },
    }] },
  })
  it('after-market: ultimo prezzo dopo la chiusura, variazione sul prezzo della seduta', () => {
    const q = parseYahoo(chart([210, 250, 290, 310, 350], [198, 199, 200, 202, 204]))
    expect(q?.ext).toEqual({ kind: 'post', price: 204, pct: 2 })
    expect(q?.spark).toEqual([198, 199, 200]) // il grafichino resta sulla seduta normale
  })
  it('pre-market: ultimo prezzo prima dell\'apertura', () => {
    const q = parseYahoo(chart([110, 150], [195, 190]))
    expect(q?.ext).toEqual({ kind: 'pre', price: 190, pct: -5 })
  })
  it("asta di chiusura (borse europee, esattamente all'orario di chiusura): seduta normale", () => {
    const q = parseYahoo(chart([210, 300], [198, 201]))
    expect(q?.ext).toBeNull()
    expect(q?.spark).toEqual([198, 201])
  })
  it('sessione notturna (dal 6/12/2026): dopo la fine dell\'after-market', () => {
    const q = parseYahoo(chart([250, 350, 450], [199, 202, 206]))
    expect(q?.ext).toEqual({ kind: 'night', price: 206, pct: 3 })
    expect(q?.price).toBe(200) // la chiusura ufficiale resta quella delle 16:00
  })
  it('sessione notturna prima del pre-market: non diventa il prezzo della seduta', () => {
    const q = parseYahoo({ chart: { result: [{
      meta: { symbol: 'AMZN', regularMarketPrice: 200, chartPreviousClose: 190, currency: 'USD', regularMarketTime: 20, currentTradingPeriod: period },
      timestamp: [50, 60], indicators: { quote: [{ close: [201, 210] }] },
    }] } })
    expect(q?.ext).toEqual({ kind: 'night', price: 210, pct: 5 })
    expect(q).toMatchObject({ price: 200, time: 20000 })
  })
  it('borse senza pre e post veri: niente sessione notturna', () => {
    const eu = { pre: { start: 200, end: 200 }, regular: { start: 200, end: 300 }, post: { start: 300, end: 300 } }
    const q = parseYahoo({ chart: { result: [{
      meta: { symbol: 'ENI.MI', regularMarketPrice: 14, currency: 'EUR', currentTradingPeriod: eu },
      timestamp: [350], indicators: { quote: [{ close: [14.2] }] },
    }] } })
    expect(q?.ext?.kind).not.toBe('night')
  })
  it('durante la seduta, o senza orari: niente fuori orario', () => {
    expect(parseYahoo(chart([150, 250], [195, 201]))?.ext).toBeNull()
    expect(parseYahoo({ chart: { result: [{ meta: { symbol: 'ENI.MI', regularMarketPrice: 14 }, indicators: { quote: [{ close: [14] }] } }] } })?.ext).toBeNull()
  })
})

describe('futures alla riapertura (domenica sera)', () => {
  // Caso vero del 29/11/2026: ES=F riaperto alle 18:00 di New York, Yahoo ferma il prezzo alla chiusura di venerdì.
  const friday = 1795813200 // venerdì 27/11 16:00 NY
  const sunday = 1795993200 // domenica 29/11 18:00 NY
  const period = { regular: { start: sunday, end: sunday + 23 * 3600 } }
  const meta = { symbol: 'ES=F', regularMarketPrice: 7308.25, previousClose: 7308.25, currency: 'USD', regularMarketTime: friday, currentTradingPeriod: period }
  it('se le barre da 5 minuti sono più nuove del prezzo ufficiale, vale l\'ultima barra', () => {
    const q = parseYahoo({ chart: { result: [{ meta, timestamp: [sunday, sunday + 300], indicators: { quote: [{ close: [7318, 7312] }] } }] } })
    expect(q).toMatchObject({ price: 7312, previousClose: 7308.25, time: (sunday + 300) * 1000, ext: null })
  })
  it('senza barre nuove resta il prezzo di Yahoo (e la sua ora)', () => {
    const q = parseYahoo({ chart: { result: [{ meta, timestamp: [], indicators: { quote: [{ close: [] }] } }] } })
    expect(q).toMatchObject({ price: 7308.25, time: friday * 1000 })
  })
})
