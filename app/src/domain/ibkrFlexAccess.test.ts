import { describe, expect, it } from 'vitest'
import {
  autoSyncDue, defaultExpiry, effectiveExpiry, expiryText, flexAccessFromDb, flexErrorText, isConnected, tokenExpiry, validQueryId, validToken,
} from './ibkrFlexAccess'

describe('configurazione IBKR', () => {
  it('legge solo campi validi', () => {
    expect(flexAccessFromDb({ token: ' abc ', queryId: '123', portfolioId: 'p1', tokenExpires: '2027-12-18' })).toEqual({
      token: 'abc', queryId: '123', portfolioId: 'p1', tokenExpires: '2027-12-18',
    })
    expect(flexAccessFromDb({ tokenExpires: '18/12/2027', token: 5 })).toEqual({ token: undefined, queryId: undefined, portfolioId: undefined, tokenExpires: undefined })
    expect(flexAccessFromDb(null)).toEqual({})
  })
  it('collegato solo con token, query e portafoglio', () => {
    expect(isConnected({ token: 't', queryId: '1', portfolioId: 'p' })).toBe(true)
    expect(isConnected({ tokenExpires: '2027-12-18' })).toBe(false)
  })
  it('controlla token e numero come il proxy', () => {
    expect(validToken('123456789012345678901234')).toBe(true)
    expect(validToken('12345&q=1')).toBe(false)
    expect(validQueryId('987654')).toBe(true)
    expect(validQueryId('98a')).toBe(false)
  })
  it('scadenza in Impostazioni prima di quella del Worker', () => {
    expect(effectiveExpiry({ tokenExpires: '2028-01-01' }, { tokenExpires: '2027-12-18' })).toBe('2028-01-01')
    expect(effectiveExpiry({}, { tokenExpires: '2027-12-18' })).toBe('2027-12-18')
    expect(effectiveExpiry(undefined, null)).toBeUndefined()
  })
})

describe('scadenza del token', () => {
  it('un anno dopo, anche dal 29 febbraio', () => {
    expect(defaultExpiry('2026-12-18')).toBe('2027-12-18')
    expect(defaultExpiry('2028-02-29')).toBe('2029-02-28')
  })
  it('avvisa da 30 giorni prima', () => {
    expect(tokenExpiry('2027-12-18', '2027-11-17')).toEqual({ days: 31, level: 'ok' })
    expect(tokenExpiry('2027-12-18', '2027-11-18')).toEqual({ days: 30, level: 'soon' })
    expect(tokenExpiry('2027-12-18', '2027-12-18')).toEqual({ days: 0, level: 'soon' })
    expect(tokenExpiry('2027-12-18', '2027-12-19')).toEqual({ days: -1, level: 'expired' })
    expect(tokenExpiry(undefined, '2027-12-19')).toBeNull()
  })
  it('testi', () => {
    expect(expiryText({ days: 21, level: 'soon' })).toBe('Il token IBKR scade fra 21 giorni.')
    expect(expiryText({ days: 1, level: 'soon' })).toBe('Il token IBKR scade domani.')
    expect(expiryText({ days: -3, level: 'expired' })).toMatch(/scaduto/)
  })
})

describe('scarico all\'apertura', () => {
  const at = (h: number, day = 18) => new Date(2026, 11, day, h, 0)
  it('una volta al giorno dopo le 7', () => {
    expect(autoSyncDue({ now: at(6), auto: true })).toBe(false)
    expect(autoSyncDue({ now: at(8), auto: true })).toBe(true)
    expect(autoSyncDue({ now: at(8), auto: true, lastRun: at(7, 18).toISOString() })).toBe(false)
    expect(autoSyncDue({ now: at(8), auto: true, lastRun: at(22, 17).toISOString() })).toBe(true)
  })
  it('in pausa non scarica', () => {
    expect(autoSyncDue({ now: at(9), auto: false })).toBe(false)
  })
  it('dopo un errore aspetta 3 ore', () => {
    expect(autoSyncDue({ now: at(9), auto: true, lastErrorAt: at(8).toISOString() })).toBe(false)
    expect(autoSyncDue({ now: at(12), auto: true, lastErrorAt: at(8).toISOString() })).toBe(true)
  })
})

describe('errori di IBKR', () => {
  it('spiega token scaduto e query sbagliata', () => {
    expect(flexErrorText('1012', 'Token has expired.')).toMatch(/scaduto/)
    expect(flexErrorText('1014', '')).toMatch(/Flex Query/)
    expect(flexErrorText('1099', 'boh')).toMatch(/1099: boh/)
  })
})
