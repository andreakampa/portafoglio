import { describe, expect, it } from 'vitest'
import { backupStatus, driveStatus } from './backupStatus'

const NOW = new Date('2026-12-04T09:00:00Z')

describe('backupStatus', () => {
  it('copia di stanotte riuscita', () => {
    const s = backupStatus({ ok: true, at: '2026-12-04T02:30:00Z', bytes: 2.5 * 1024 * 1024 }, NOW)
    expect(s.tone).toBe('ok')
    expect(s.text).toContain('2,5 MB')
    expect(s.text).toContain('4 dicembre')
  })

  it('copia fallita', () => {
    const s = backupStatus({ ok: false, at: '2026-12-04T02:30:00Z', error: 'HTTP 503' }, NOW)
    expect(s.tone).toBe('bad')
    expect(s.text).toContain('HTTP 503')
  })

  it('copia vecchia di due giorni', () => {
    expect(backupStatus({ ok: true, at: '2026-12-02T02:30:00Z', bytes: 1 }, NOW).tone).toBe('warn')
  })

  it('nessuna copia ancora', () => {
    expect(backupStatus(null, NOW).tone).toBe('warn')
  })

  it('Drive: nessuna copia, riuscita, fallita, ferma da più di un mese', () => {
    expect(driveStatus({ ok: true, at: '2026-12-04T02:30:00Z' }, NOW).text).toContain('la prima arriva')
    const ok = driveStatus({ drive: { ok: true, at: '2026-12-01T02:30:00Z', bytes: 32510 } }, NOW)
    expect(ok.tone).toBe('ok')
    expect(ok.text).toContain('32 KB')
    expect(driveStatus({ drive: { ok: false, at: '2026-12-01T02:30:00Z', error: 'HTTP 401' } }, NOW).tone).toBe('bad')
    expect(driveStatus({ drive: { ok: true, at: '2026-10-01T02:30:00Z' } }, NOW).tone).toBe('warn')
  })
})
