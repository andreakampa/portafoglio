import { describe, expect, it } from 'vitest'
import { ASIA_TILES, FUTURES_TILES, FX_CRYPTO_TILES, INDEX_TILES, asiaMarketState, dayChange, formatTilePrice, futureStale, futuresOpen, openingSentiment, usMarketPhase, vixStatus } from './market.ts'

describe('VIX', () => {
  it('calmo sotto 20, nervoso fino a 25, paura (giallo) da 25 a 30, paura estrema (rosso) da 30', () => {
    expect(vixStatus(15)).toEqual({ key: 'good', label: 'calmo' })
    expect(vixStatus(22)).toEqual({ key: 'warning', label: 'nervoso' })
    expect(vixStatus(25)).toEqual({ key: 'warning', label: 'paura' })
    expect(vixStatus(29.9)).toEqual({ key: 'warning', label: 'paura' })
    expect(vixStatus(30)).toEqual({ key: 'critical', label: 'paura estrema' })
  })
})

describe('pannello Mercati', () => {
  it('ha gli indici e poi cambio euro/dollaro, Bitcoin ed Ethereum', () => {
    expect(INDEX_TILES.map(t => t.symbol)).toEqual(['^NDX', '^GSPC', '^VIX', '^VXN'])
    expect(FX_CRYPTO_TILES.map(t => t.symbol)).toEqual(['EURUSD=X', 'BTC-USD', 'ETH-USD'])
  })

  it('formatta i prezzi in italiano con i decimali del riquadro', () => {
    expect(formatTilePrice(1.05234, 4)).toBe('1,0523')
    expect(formatTilePrice(87432.7, 0)).toBe('87.433')
    expect(formatTilePrice(3012.456, 2)).toBe('3012,46') // come gli indici: separatore delle migliaia da 5 cifre
  })

  it('variazione del giorno sulla chiusura precedente', () => {
    expect(dayChange(110, 100)).toBeCloseTo(10)
    expect(dayChange(90, 100)).toBeCloseTo(-10)
    expect(dayChange(90, null)).toBeNull()
  })
})

describe('futures e fasi della borsa USA', () => {
  it('ci sono i futures principali', () => {
    expect(FUTURES_TILES.map(t => t.symbol)).toEqual(['ES=F', 'NQ=F', 'YM=F', 'RTY=F'])
    expect(INDEX_TILES.find(t => t.symbol === '^NDX')?.future).toBe('NQ=F')
  })

  it('fase secondo l\'ora di New York (novembre: UTC-5)', () => {
    expect(usMarketPhase(new Date('2026-11-25T13:00:00Z'))).toBe('pre') // mercoledì 08:00 NY
    expect(usMarketPhase(new Date('2026-11-25T15:00:00Z'))).toBe('regular') // 10:00
    expect(usMarketPhase(new Date('2026-11-25T22:00:00Z'))).toBe('closed') // 17:00, futures ancora su ieri
    expect(usMarketPhase(new Date('2026-11-26T00:00:00Z'))).toBe('post') // 19:00
    expect(usMarketPhase(new Date('2026-11-27T23:30:00Z'))).toBe('closed') // venerdì sera
    expect(usMarketPhase(new Date('2026-11-28T15:00:00Z'))).toBe('closed') // sabato
    expect(usMarketPhase(new Date('2026-11-29T23:30:00Z'))).toBe('pre') // domenica 18:30, riaprono i futures
  })

  it('sentiment di apertura dalla media dei futures', () => {
    expect(openingSentiment([0.5, 0.4, null])?.key).toBe('pos')
    expect(openingSentiment([-0.6, -0.2])?.key).toBe('neg')
    expect(openingSentiment([0.1, -0.1])?.key).toBe('flat')
    expect(openingSentiment([null])).toBeNull()
  })
})

describe("futures fermi alla riapertura", () => {
  it("orari del CME (ora di New York)", () => {
    expect(futuresOpen(new Date("2026-11-29T22:30:00Z"))).toBe(false) // domenica 17:30
    expect(futuresOpen(new Date("2026-11-29T23:15:00Z"))).toBe(true) // domenica 18:15 (00:15 in Italia)
    expect(futuresOpen(new Date("2026-11-25T22:30:00Z"))).toBe(false) // mercoledì 17:30, pausa
    expect(futuresOpen(new Date("2026-11-25T15:00:00Z"))).toBe(true)
    expect(futuresOpen(new Date("2026-11-27T22:30:00Z"))).toBe(false) // venerdì sera
    expect(futuresOpen(new Date("2026-11-28T15:00:00Z"))).toBe(false) // sabato
  })
  it("prezzo di venerdì a mercato riaperto: fermo; prezzo recente o mercato chiuso: no", () => {
    const fridayClose = Date.parse("2026-11-27T22:00:00Z")
    expect(futureStale(fridayClose, new Date("2026-11-29T23:15:00Z"))).toBe(true)
    expect(futureStale(fridayClose, new Date("2026-11-28T15:00:00Z"))).toBe(false)
    expect(futureStale(Date.parse("2026-11-29T23:05:00Z"), new Date("2026-11-29T23:15:00Z"))).toBe(false)
    expect(futureStale(0, new Date("2026-11-29T23:15:00Z"))).toBe(false)
  })
})

describe('borse asiatiche', () => {
  const nikkei = ASIA_TILES.find(t => t.symbol === '^N225')!
  const hsi = ASIA_TILES.find(t => t.symbol === '^HSI')!
  const kospi = ASIA_TILES.find(t => t.symbol === '^KS11')!
  // Martedì 15/12/2026: Tokyo è UTC+9, Hong Kong UTC+8.
  const utc = (h: number, m = 0, d = 15) => new Date(Date.UTC(2026, 11, d, h, m))

  it('tutti gli indici asiatici hanno bandiera e orari', () => {
    expect(ASIA_TILES.map(t => t.flag)).toEqual(['JP', 'HK', 'CN', 'KR'])
    for (const t of ASIA_TILES) expect(t.sessions.length).toBeGreaterThan(0)
  })

  it('Tokyo: prima, durante, pausa pranzo e dopo la seduta', () => {
    expect(asiaMarketState(nikkei, utc(23, 30, 14))).toEqual({ kind: 'before', at: utc(0) }) // 08:30 a Tokyo
    expect(asiaMarketState(nikkei, utc(1))).toEqual({ kind: 'open', at: utc(2, 30) }) // 10:00, pausa alle 11:30
    expect(asiaMarketState(nikkei, utc(3))).toEqual({ kind: 'lunch', at: utc(3, 30) }) // 12:00, riprende 12:30
    expect(asiaMarketState(nikkei, utc(5))).toEqual({ kind: 'open', at: utc(6, 30) }) // 14:00, chiude 15:30
    expect(asiaMarketState(nikkei, utc(6, 45))).toEqual({ kind: 'after', at: utc(6, 30) })
  })

  it('Hong Kong chiude alle 16 locali, Seul non ha pausa pranzo', () => {
    expect(asiaMarketState(hsi, utc(7, 30))).toEqual({ kind: 'open', at: utc(8) })
    expect(asiaMarketState(kospi, utc(3))).toEqual({ kind: 'open', at: utc(6, 30) })
  })

  it('fine settimana in ora locale: sabato mattina a Tokyo è ancora venerdì sera in Italia', () => {
    expect(asiaMarketState(nikkei, utc(23, 30, 18)).kind).toBe('weekend') // sab 19/12 08:30 a Tokyo
    expect(asiaMarketState(nikkei, utc(12, 0, 20)).kind).toBe('weekend') // dom 20/12
  })

  it('festività: a borsa aperta da oltre 30 minuti il prezzo è ancora di ieri', () => {
    const yesterday = utc(6, 30, 14).getTime()
    expect(asiaMarketState(nikkei, utc(1), yesterday).kind).toBe('holiday')
    expect(asiaMarketState(nikkei, utc(0, 10), yesterday).kind).toBe('open') // appena aperta: Yahoo può essere in ritardo
    expect(asiaMarketState(nikkei, utc(1), utc(0, 55).getTime()).kind).toBe('open')
    expect(asiaMarketState(nikkei, utc(7), utc(6, 30).getTime()).kind).toBe('after')
  })
})
