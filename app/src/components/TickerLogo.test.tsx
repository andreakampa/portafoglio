import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { logoUrl } from '../lib/proxy'
import { TickerLogo } from './TickerLogo'

describe('TickerLogo', () => {
  it('chiede il logo al nostro Worker, mai a siti terzi', () => {
    const { container } = render(<TickerLogo symbol="aapl" />)
    const src = container.querySelector('img')!.getAttribute('src')!
    expect(src).toBe(logoUrl('AAPL'))
    expect(src).toMatch(/\/logo\?s=AAPL$/)
    expect(src).not.toMatch(/parqet|eodhd|financialmodelingprep/)
  })

  it('usa solo la parte base del simbolo (ENI.MI → ENI)', () => {
    const { container } = render(<TickerLogo symbol="ENI.MI" />)
    expect(container.querySelector('img')!.getAttribute('src')).toMatch(/s=ENI$/)
  })

  it('se il logo non c’è mostra le iniziali', () => {
    const { container } = render(<TickerLogo symbol="MSFT" />)
    fireEvent.error(container.querySelector('img')!)
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toBe('MSF')
  })
})
