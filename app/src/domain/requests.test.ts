import { describe, expect, it } from 'vitest'
import { allRequests, cleanText, myRequests, REQUEST_MAX, unanswered } from './requests'

describe('richieste ad Andrea', () => {
  it('pulisce il testo e rifiuta vuoti o troppo lunghi', () => {
    expect(cleanText('  ciao \n')).toBe('ciao')
    expect(cleanText('   ')).toBeNull()
    expect(cleanText('x'.repeat(REQUEST_MAX + 1))).toBeNull()
    expect(cleanText('x'.repeat(REQUEST_MAX))).toHaveLength(REQUEST_MAX)
  })

  it('le mie richieste dalla più recente, ignorando voci rotte', () => {
    const r = myRequests({ a: { text: 'vecchia', at: 1 }, b: { text: 'nuova', at: 5 }, c: { at: 9 } as never })
    expect(r.map(x => x.id)).toEqual(['b', 'a'])
    expect(myRequests(null)).toEqual([])
  })

  it('per l\'admin prima quelle senza risposta', () => {
    const rows = allRequests({
      u1: { r1: { text: 'risposta', at: 10, reply: 'ok', repliedAt: 11 } },
      u2: { r2: { text: 'aperta vecchia', at: 2 }, r3: { text: 'aperta nuova', at: 8 } },
    })
    expect(rows.map(r => r.id)).toEqual(['r3', 'r2', 'r1'])
    expect(rows[0]!.uid).toBe('u2')
    expect(unanswered(rows)).toBe(2)
  })
})
