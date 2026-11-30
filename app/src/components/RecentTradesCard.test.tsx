import { fireEvent, render, screen } from '@testing-library/react'
import { cleanup } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { RecentTradesCard } from './RecentTradesCard'
import { localToday } from '../lib/today'
import { windowStart } from '../domain/recentTrades'

const today = localToday()
const buy = (days: number) => ({ date: windowStart(today, days), type: 'buy', qty: 1, price: 10 })
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const make = (txs: object[]): any => ({
  status: 'ready',
  portfolio: { name: 'Prova', assets: { a: { ticker: 'A', valuta: 'EUR', transactions: txs } } },
  fx: () => undefined, rows: [{ symbol: 'A', price: 11, currency: 'EUR' }], latestFx: {}, options: [], selectedId: '',
})
const c = make([buy(0), buy(5), buy(20)])

// jsdom non ha i <dialog> modali
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) { this.open = true }
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) { this.open = false }

afterEach(() => { cleanup(); localStorage.clear() })

describe('riquadro Operazioni recenti', () => {
  it('fuori mostra sempre gli ultimi 7 giorni, anche se nella finestra era stato scelto 30D', () => {
    localStorage.setItem('ptpro_v2_view_recentTrades', '30')
    render(<RecentTradesCard c={c} />)
    expect(screen.getByText(/ultimi 7 giorni · 2 operazioni/)).toBeTruthy()
  })

  it('la finestra offre 1D, 3D, 7D, 15D e 30D e di partenza apre 7D', () => {
    render(<RecentTradesCard c={c} />)
    fireEvent.click(screen.getByRole('button', { name: /Operazioni recenti/ }))
    const seg = screen.getByRole('group', { name: 'Periodo' })
    const buttons = Array.from(seg.querySelectorAll('button'))
    expect(buttons.map(b => b.textContent)).toEqual(['1D', '3D', '7D', '15D', '30D'])
    expect(buttons.find(b => b.getAttribute('aria-pressed') === 'true')?.textContent).toBe('7D')
    fireEvent.click(buttons[4]!)
    expect(screen.getAllByText(/ultimi 30 giorni/).length).toBeGreaterThan(0)
  })

  it('se gli ultimi 7 giorni sono vuoti, il riquadro passa agli ultimi 30 e la finestra apre 30D', () => {
    render(<RecentTradesCard c={make([buy(12), buy(20)])} />)
    expect(screen.getByText(/ultimi 30 giorni · 2 operazioni/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /Operazioni recenti/ }))
    const pressed = screen.getByRole('group', { name: 'Periodo' }).querySelector('[aria-pressed="true"]')
    expect(pressed?.textContent).toBe('30D')
  })

  it('nessuna operazione negli ultimi 30 giorni: il riquadro non compare', () => {
    const { container } = render(<RecentTradesCard c={make([buy(40)])} />)
    expect(container.innerHTML).toBe('')
  })
})
