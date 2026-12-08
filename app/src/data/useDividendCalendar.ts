import { useMemo } from 'react'
import { dividendCalendar, type DividendCalendar } from '../domain/dividendCalendar'
import type { RawPortfolio } from '../domain/engine/portfolio'
import type { FxLookup } from '../domain/engine/types'
import { symbolOf } from '../domain/engine/valuation'
import { localToday } from '../lib/today'
import { useYahooDividends } from './useYahooDividends'

/** Calendario dei prossimi 12 mesi del portafoglio: storico Yahoo (cache 24 ore) e cambi di oggi. null finché carica. */
export function useDividendCalendar(portfolio: RawPortfolio, fx: FxLookup, latestFx: Record<string, number>): DividendCalendar | null {
  const assets = useMemo(() => portfolio.assets ?? {}, [portfolio])
  const symbols = useMemo(() => Object.entries(assets).map(([id, a]) => symbolOf(a, id)), [assets])
  const yahoo = useYahooDividends(symbols)
  const loaded = symbols.length === 0 || Object.keys(yahoo).length > 0
  const regime = portfolio.taxRegime === 'dichiarativo' ? 'dichiarativo' : 'amministrato'
  return useMemo(() => {
    if (!loaded) return null
    const today = localToday()
    return dividendCalendar({ assets, yahoo, symbolOf, regime, today, rateOf: c => latestFx[c] ?? fx(c, today) })
  }, [loaded, assets, yahoo, regime, latestFx, fx])
}
