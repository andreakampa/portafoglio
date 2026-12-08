import { describe, expect, it } from 'vitest'
import { closedReason, formatCountdown, nextSessionChange, sessionSegments, usSession } from './usSession.ts'

// Dicembre 2026: New York è a UTC−5.
const ny = (s: string) => new Date(`${s}-05:00`)

describe('fasi di negoziazione USA (23/5)', () => {
  it('una giornata normale', () => {
    expect(usSession(ny('2026-12-08T02:00'))).toBe('night')
    expect(usSession(ny('2026-12-08T04:00'))).toBe('pre')
    expect(usSession(ny('2026-12-08T09:29'))).toBe('pre')
    expect(usSession(ny('2026-12-08T09:30'))).toBe('regular')
    expect(usSession(ny('2026-12-08T16:00'))).toBe('post')
    expect(usSession(ny('2026-12-08T20:00'))).toBe('pause')
    expect(usSession(ny('2026-12-08T21:00'))).toBe('night')
  })
  it('fine settimana: chiuso da venerdì 20:00 a domenica 21:00', () => {
    expect(usSession(ny('2026-12-11T20:30'))).toBe('closed')
    expect(usSession(ny('2026-12-12T12:00'))).toBe('closed')
    expect(usSession(ny('2026-12-13T20:59'))).toBe('closed')
    expect(usSession(ny('2026-12-13T21:00'))).toBe('night')
    expect(closedReason(ny('2026-12-12T12:00'))).toBe('fine settimana')
  })
  it('festività: niente notte prima e niente sessioni il giorno stesso', () => {
    expect(usSession(ny('2026-12-24T21:30'))).toBe('closed')
    expect(closedReason(ny('2026-12-24T21:30'))).toBe('Natale')
    expect(usSession(ny('2026-12-25T10:00'))).toBe('closed')
    expect(closedReason(ny('2026-12-25T10:00'))).toBe('Natale')
  })
  it('chiusura anticipata (vigilia di Natale): seduta fino alle 13, after-market fino alle 17', () => {
    expect(usSession(ny('2026-12-24T12:59'))).toBe('regular')
    expect(usSession(ny('2026-12-24T13:00'))).toBe('post')
    expect(usSession(ny('2026-12-24T17:00'))).toBe('closed')
  })
  it('prossimo cambio di fase', () => {
    expect(nextSessionChange(ny('2026-12-08T08:10'))).toEqual({ at: ny('2026-12-08T09:30'), session: 'regular' })
    expect(nextSessionChange(ny('2026-12-12T12:00'))).toEqual({ at: ny('2026-12-13T21:00'), session: 'night' })
  })
  it('tratti di una giornata per la barra', () => {
    const segs = sessionSegments(ny('2026-12-08T00:00'))
    expect(segs.map(s => s.session)).toEqual(['night', 'pre', 'regular', 'post', 'pause', 'night'])
  })
  it('conto alla rovescia', () => {
    expect(formatCountdown(45 * 60000)).toBe('45 min')
    expect(formatCountdown(135 * 60000)).toBe('2 h 15 min')
    expect(formatCountdown(26 * 3600000)).toBe('1 g 2 h')
  })
})
