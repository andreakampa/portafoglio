import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TickerTagInput } from './TickerTagInput'

vi.mock('../lib/proxy', () => ({
  logoUrl: (s: string) => `/__proxy/logo?s=${encodeURIComponent(s)}`,
  proxiedJson: vi.fn(async (url: string) => {
    const q = new URL(url).searchParams.get('q')
    if (q === 'zzz') throw new Error('offline')
    return {
      quotes: [
        { symbol: 'NVDA', shortname: 'NVIDIA Corporation', quoteType: 'EQUITY', exchDisp: 'NASDAQ', currency: 'USD' },
        { symbol: 'NVO', shortname: 'Novo Nordisk', quoteType: 'EQUITY', exchDisp: 'NYSE', currency: 'USD' },
      ],
    }
  }),
}))

function Harness({ start = [] as string[] }) {
  const [v, setV] = useState(start)
  return (
    <>
      <TickerTagInput value={v} onChange={setV} />
      <output data-testid="out">{v.join(',')}</output>
    </>
  )
}

const input = () => screen.getByRole('combobox')
const out = () => screen.getByTestId('out').textContent
async function type(text: string) {
  fireEvent.focus(input())
  fireEvent.change(input(), { target: { value: text } })
  await act(async () => {
    await vi.advanceTimersByTimeAsync(300)
  })
}

describe('TickerTagInput', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => { cleanup(); vi.useRealTimers() })

  it('mostra i suggerimenti dalle iniziali e aggiunge il titolo scelto come etichetta', async () => {
    render(<Harness />)
    await type('nv')
    expect(screen.getByText('NVIDIA Corporation')).toBeTruthy()
    fireEvent.click(screen.getByText('NVO'))
    expect(out()).toBe('NVO')
    expect(input()).toHaveProperty('value', '')
  })

  it('più titoli per nota; Invio prende il suggerimento evidenziato, quelli già scelti non si ripropongono', async () => {
    render(<Harness start={['RACE.MI']} />)
    await type('nv')
    fireEvent.keyDown(input(), { key: 'ArrowDown' })
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(out()).toBe('RACE.MI,NVO')
    await type('nv')
    expect(screen.queryByRole('option', { name: /NVO/ })).toBeNull()
    fireEvent.keyDown(input(), { key: 'Enter' })
    expect(out()).toBe('RACE.MI,NVO,NVDA')
  })

  it('si può aggiungere a mano un ticker scritto (virgola o uscita dalla casella) e togliere con × o Backspace', async () => {
    render(<Harness start={['AAPL']} />)
    await type('zzz')
    expect(screen.getByText(/Ricerca non riuscita/)).toBeTruthy()
    fireEvent.keyDown(input(), { key: ',' })
    expect(out()).toBe('AAPL,ZZZ')
    fireEvent.change(input(), { target: { value: 'msft' } })
    fireEvent.blur(input())
    expect(out()).toBe('AAPL,ZZZ,MSFT')
    fireEvent.click(screen.getByLabelText('Togli AAPL'))
    expect(out()).toBe('ZZZ,MSFT')
    fireEvent.keyDown(input(), { key: 'Backspace' })
    expect(out()).toBe('ZZZ')
  })
})
