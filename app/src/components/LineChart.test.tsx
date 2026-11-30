import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LineChart } from './LineChart'
import { periodChange } from '../domain/chartMeasure'

// 11 giorni da 100 a 200 (+10 al giorno). Larghezza del disegno 600 px, una sola linea: i giorni vanno da x=8 a x=588 (58 px l'uno).
const dates = Array.from({ length: 11 }, (_, i) => `2026-03-${String(i + 2).padStart(2, '0')}`)
const points = dates.map((date, i) => ({ date, v: 100 + i * 10 }))
const series = [{ key: 'v', name: 'Valore', color: 'red', points }]
const xOf = (i: number) => 8 + i * 58
const fmt = (v: number) => `${v.toFixed(0)} €`

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ left: 0, top: 0, width: 600, height: 220, right: 600, bottom: 220, x: 0, y: 0, toJSON() {} } as DOMRect)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const svg = (c: HTMLElement) => c.querySelector('svg')!
const drag = (el: Element, from: number, to: number, o: { pointerType?: string; shiftKey?: boolean } = {}) => {
  const base = { pointerId: 1, pointerType: o.pointerType ?? 'mouse', button: 0, shiftKey: !!o.shiftKey }
  fireEvent.pointerDown(el, { ...base, clientX: from })
  fireEvent.pointerMove(el, { ...base, clientX: to })
  fireEvent.pointerUp(el, { ...base, clientX: to })
}

describe('misura sul grafico', () => {
  it('Shift + trascina: fascia con inizio, fine e variazione, senza ingrandire', () => {
    const { container } = render(<LineChart series={series} format={fmt} label="g" />)
    drag(svg(container), xOf(2), xOf(7), { shiftKey: true })
    const box = container.querySelector('.chart-measure-box')!
    expect(box).toBeInTheDocument()
    expect(box.textContent).toContain('120 €')
    expect(box.textContent).toContain('170 €')
    expect(box.textContent).toContain('+50 €')
    expect(box.textContent).toContain('+41,67%')
    expect(box.textContent).toContain('5 giorni')
    expect(container.querySelector('.chart-measure-band')).toBeInTheDocument()
    expect(container.querySelector('.chart-measure.up')).toBeInTheDocument()
    expect(container.textContent).not.toContain('Ingrandito')
  })

  it('trascinare senza Shift continua a ingrandire, con la variazione del tratto visibile', () => {
    const { container } = render(<LineChart series={series} format={fmt} label="g" />)
    drag(svg(container), xOf(2), xOf(7))
    expect(container.querySelector('.chart-measure-box')).toBeNull()
    const zoom = container.querySelector('.chart-zoom')!.textContent!
    expect(zoom).toContain('Ingrandito')
    expect(zoom).toContain('+50 €')
    expect(zoom).toContain('(+41,67%)')
  })

  it('un clic normale toglie la misura, anche il pulsante ✕', () => {
    const { container } = render(<LineChart series={series} format={fmt} label="g" />)
    drag(svg(container), xOf(2), xOf(7), { shiftKey: true })
    fireEvent.click(screen.getByLabelText('Chiudi la misura'))
    expect(container.querySelector('.chart-measure-box')).toBeNull()
    drag(svg(container), xOf(2), xOf(7), { shiftKey: true })
    fireEvent.pointerDown(svg(container), { pointerId: 2, pointerType: 'mouse', button: 0, clientX: xOf(1) })
    fireEvent.pointerUp(svg(container), { pointerId: 2, pointerType: 'mouse', button: 0, clientX: xOf(1) })
    expect(container.querySelector('.chart-measure-box')).toBeNull()
  })

  it('modalità Misura: col dito si misura subito, anche trascinando verso sinistra (sempre dal giorno prima al dopo)', () => {
    const down = [{ ...series[0]!, points: dates.map((date, i) => ({ date, v: 200 - i * 10 })) }]
    const { container } = render(<LineChart series={down} format={fmt} label="g" measureMode />)
    drag(svg(container), xOf(8), xOf(3), { pointerType: 'touch' })
    expect(container.querySelector('.chart-measure-box')!.textContent).toContain('-50 €')
    expect(container.querySelector('.chart-measure.down')).toBeInTheDocument()
    expect(container.textContent).toContain('Misura attiva')
  })

  it('dito senza modalità Misura: misura solo dopo la pressione lunga', () => {
    vi.useFakeTimers()
    const { container } = render(<LineChart series={series} format={fmt} label="g" />)
    const el = svg(container)
    const t = { pointerId: 1, pointerType: 'touch', button: 0 }
    // Trascinamento subito: si leggono solo i valori.
    drag(el, xOf(2), xOf(7), { pointerType: 'touch' })
    expect(container.querySelector('.chart-measure-box')).toBeNull()
    // Dito fermo mezzo secondo, poi trascinato.
    fireEvent.pointerDown(el, { ...t, clientX: xOf(2) })
    act(() => { vi.advanceTimersByTime(520) })
    fireEvent.pointerMove(el, { ...t, clientX: xOf(6) })
    fireEvent.pointerUp(el, { ...t, clientX: xOf(6) })
    expect(container.querySelector('.chart-measure-box')!.textContent).toContain('+40 €')
  })

  it('il dito che si sposta prima del mezzo secondo non avvia la misura', () => {
    vi.useFakeTimers()
    const { container } = render(<LineChart series={series} format={fmt} label="g" />)
    const el = svg(container)
    const t = { pointerId: 1, pointerType: 'touch', button: 0 }
    fireEvent.pointerDown(el, { ...t, clientX: xOf(2) })
    fireEvent.pointerMove(el, { ...t, clientX: xOf(4) })
    act(() => { vi.advanceTimersByTime(600) })
    fireEvent.pointerUp(el, { ...t, clientX: xOf(4) })
    expect(container.querySelector('.chart-measure-box')).toBeNull()
  })

  it('con versamenti: % al netto dei versamenti e versamenti a parte (vista Valore)', () => {
    // Da 100 a 200 di cui 50 versati; rendimento vero del tratto +20%.
    const base = dates.map((date, i) => ({ date, v: i < 5 ? 100 : 150 }))
    const perf = dates.map((date, i) => ({ date, v: i * 2 }))
    const measure = (a: string, b: string) => periodChange({ value: points, base, perf }, a, b)
    const { container } = render(<LineChart series={series} format={fmt} label="g" measure={measure} />)
    drag(svg(container), xOf(0), xOf(10), { shiftKey: true })
    const box = container.querySelector('.chart-measure-box')!.textContent!
    expect(box).toContain('+100 €')
    expect(box).toContain('+20,00%')
    expect(box).not.toContain('+100,00%')
    expect(box).toContain('al netto dei versamenti')
    expect(box).toContain('Versati +50 €')
    expect(box).toContain('guadagno +50 €')
  })

  it('grafico in % (Performance) senza misura data: rendimento composto, senza euro', () => {
    const ret = [{ key: 'p', name: 'Perf', color: 'red', points: dates.map((date, i) => ({ date, v: i === 10 ? 21 : i === 0 ? 10 : 15 })) }]
    const { container } = render(<LineChart series={ret} format={v => `${v.toFixed(2)}%`} zero label="g" />)
    drag(svg(container), xOf(0), xOf(10), { shiftKey: true })
    const box = container.querySelector('.chart-measure-box')!.textContent!
    expect(box).toContain('+10,00%')
    expect(box).not.toContain('+11')
  })
})
