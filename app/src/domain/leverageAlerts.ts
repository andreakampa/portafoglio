// Notifiche sul telefono per la leva del conto IBKR (Worker ibkr-sync, ogni ora nei giorni di borsa).
// Funzioni pure: calcolo della leva coi prezzi di adesso e decisione su quali notifiche mandare.
// Ogni avviso parte una volta sola e si riarma quando la situazione torna normale (con un piccolo margine,
// così un prezzo che oscilla attorno alla soglia non manda una notifica ogni ora).

import { summarizeMargin, type MarginPortfolio } from './engine/margin.ts'
import { DEFAULT_MAINT_PCT, marginCallChangePct } from './engine/marginStress.ts'
import { computePortfolio } from './engine/portfolio.ts'
import { valuePositions, type QuoteLike } from './engine/valuation.ts'

/** Impostazioni salvate in users/{uid}/settings/leverageAlerts. */
export interface LeverageAlertSettings {
  /** Notifiche sul telefono accese (di base sì). */
  push?: boolean
  /** Avvisa se la margin call scatterebbe con un calo più piccolo di questa percentuale (di base 10). */
  callPct?: number
}
export const DEFAULT_CALL_PCT = 10

/** Avvisi già mandati (in alerts_state/leverage del Worker, non leggibile dall'app). */
export interface LeverageFired {
  near?: boolean
  over?: boolean
  call?: boolean
}

export interface LeverageNow {
  leverage: number | null
  /** Variazione del portafoglio (%) a cui scatta la margin call: negativa = calo. */
  callChangePct: number | null
  missingPrices: number
}

/** Leva e distanza dalla margin call coi prezzi di adesso (il costo storico non serve: contano quantità e prezzi). */
export function leverageNow(input: {
  portfolio: MarginPortfolio
  quotes: Record<string, QuoteLike>
  latestFx: Record<string, number>
  maintPct?: number | null
  year: number
}): LeverageNow | null {
  const p = input.portfolio
  const result = computePortfolio(p, () => 1)
  const rows = valuePositions(p.assets ?? {}, result.positions, input.quotes, input.latestFx)
  const m = summarizeMargin(p, rows, input.latestFx, input.year)
  if (!m) return null
  const call =
    m.leverage === null
      ? null
      : marginCallChangePct({ grossEur: m.grossEur, positionsEur: m.positionsEur, equityEur: m.equityEur, maintPct: input.maintPct ?? DEFAULT_MAINT_PCT })
  return { leverage: m.leverage, callChangePct: call, missingPrices: m.missingPrices }
}

export interface LeverageNotice {
  kind: 'near' | 'over' | 'call'
  title: string
  body: string
}

const x = (v: number) => `${v.toFixed(2).replace('.', ',')}x`
const pct = (v: number) => `${Math.abs(v).toFixed(0)}%`
/** Margine per riarmare: la leva deve scendere un 2% sotto la soglia, la margin call allontanarsi di 2 punti. */
const HYST = 0.02

/** Quali notifiche mandare adesso e il nuovo stato degli avvisi. */
export function checkLeverage(
  now: LeverageNow,
  maxLeverage: number | null,
  settings: LeverageAlertSettings | null | undefined,
  fired: LeverageFired | null | undefined,
): { notices: LeverageNotice[]; fired: LeverageFired } {
  const was = { near: !!fired?.near, over: !!fired?.over, call: !!fired?.call }
  const next = { ...was }
  const notices: LeverageNotice[] = []
  if (settings?.push === false || now.leverage === null) return { notices, fired: next }
  const lev = now.leverage
  const callTxt = now.callChangePct !== null && now.callChangePct < 0 ? ` La margin call scatterebbe con un calo del ${pct(now.callChangePct)} del portafoglio.` : ''

  if (maxLeverage !== null && maxLeverage >= 1) {
    const near = maxLeverage * 0.9
    if (lev > maxLeverage) {
      if (!was.over) notices.push({ kind: 'over', title: `🔴 Leva oltre la soglia: ${x(lev)}`, body: `Hai scelto massimo ${x(maxLeverage)}.${callTxt}` })
      next.over = true
      next.near = true // già avvisato del più grave: niente "vicina" subito dopo
    } else {
      if (lev <= maxLeverage * (1 - HYST)) next.over = false
      if (lev >= near) {
        if (!was.near) notices.push({ kind: 'near', title: `🟡 Leva vicina alla soglia: ${x(lev)}`, body: `Soglia ${x(maxLeverage)}.${callTxt}` })
        next.near = true
      } else if (lev < near * (1 - HYST)) next.near = false
    }
  }

  const limit = settings?.callPct != null && settings.callPct > 0 ? settings.callPct : DEFAULT_CALL_PCT
  const dist = now.callChangePct === null ? null : now.callChangePct >= 0 ? (now.callChangePct === 0 ? 0 : null) : -now.callChangePct
  if (dist !== null && dist < limit) {
    if (!was.call) {
      notices.push({
        kind: 'call',
        title: '🔴 Margin call vicina',
        body: dist === 0 ? 'Il conto è già sotto il margine di mantenimento: IBKR può vendere in qualsiasi momento.' : `Basta un calo del ${pct(dist)} del portafoglio perché IBKR inizi a vendere.`,
      })
    }
    next.call = true
  } else if (dist === null || dist >= limit + HYST * 100) next.call = false

  return { notices, fired: next }
}

/** Simboli Yahoo dei titoli aperti del portafoglio (per sapere quali prezzi scaricare). */
export function openSymbols(portfolio: MarginPortfolio): string[] {
  const result = computePortfolio(portfolio, () => 1)
  const out = new Set<string>()
  for (const [id, a] of Object.entries(portfolio.assets ?? {})) {
    if (Math.abs(result.positions[id]?.qty ?? 0) > 1e-9) out.add((a.ticker || a.nome || id).trim())
  }
  return [...out].sort()
}
