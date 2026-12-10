import { afterEach, describe, expect, it, vi } from 'vitest'
import { decideUpdate, FRESH_MS, isEditing, reloadOnce } from './swUpdate'

describe('aggiornamento dopo una pubblicazione', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    sessionStorage.clear()
  })

  it('app aperta da poco e nessuno scrive: ricarica da sola', () => {
    expect(decideUpdate({ now: 10_000, openedAt: 0, editing: false })).toBe('reload')
  })

  it('aperta da più di 20 secondi o con un campo in uso: banner', () => {
    expect(decideUpdate({ now: FRESH_MS + 1, openedAt: 0, editing: false })).toBe('banner')
    expect(decideUpdate({ now: 1_000, openedAt: 0, editing: true })).toBe('banner')
  })

  it('il cursore in un campo di testo conta come "sta scrivendo", un pulsante no', () => {
    document.body.innerHTML = '<input id="q" type="text"><button id="b">ok</button>'
    ;(document.getElementById('b') as HTMLButtonElement).focus()
    expect(isEditing()).toBe(false)
    ;(document.getElementById('q') as HTMLInputElement).focus()
    expect(isEditing()).toBe(true)
  })

  it('non ricarica due volte di fila (niente giri infiniti)', () => {
    const reload = vi.fn()
    expect(reloadOnce(sessionStorage, 100_000, reload)).toBe(true)
    expect(reloadOnce(sessionStorage, 110_000, reload)).toBe(false)
    expect(reload).toHaveBeenCalledTimes(1)
    expect(reloadOnce(sessionStorage, 200_000, reload)).toBe(true)
  })
})
