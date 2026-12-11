import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FADE_MS, MIN_VISIBLE_MS, holdBoot, releaseBoot, resetBootForTests } from './boot'

function boot() {
  return document.getElementById('boot')
}

describe('schermata di avvio', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    resetBootForTests()
    document.body.innerHTML = '<div id="boot" class="boot"></div>'
    vi.spyOn(performance, 'now').mockReturnValue(MIN_VISIBLE_MS + 1000)
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('sparisce quando nessuna schermata di caricamento la tiene più', () => {
    holdBoot()
    releaseBoot()
    expect(boot()?.classList.contains('boot-out')).toBe(false)
    vi.advanceTimersByTime(60)
    expect(boot()?.classList.contains('boot-out')).toBe(true)
    vi.advanceTimersByTime(FADE_MS)
    expect(boot()).toBeNull()
  })

  it('resta se un caricamento passa il testimone al successivo', () => {
    holdBoot()
    releaseBoot()
    holdBoot()
    vi.advanceTimersByTime(1000)
    expect(boot()?.classList.contains('boot-out')).toBe(false)
    releaseBoot()
    vi.advanceTimersByTime(60)
    expect(boot()?.classList.contains('boot-out')).toBe(true)
  })

  it('si vede almeno per il tempo minimo anche se l\'app è velocissima', () => {
    vi.spyOn(performance, 'now').mockReturnValue(100)
    holdBoot()
    releaseBoot()
    vi.advanceTimersByTime(60)
    expect(boot()?.classList.contains('boot-out')).toBe(false)
    vi.advanceTimersByTime(MIN_VISIBLE_MS - 100)
    expect(boot()?.classList.contains('boot-out')).toBe(true)
  })
})
