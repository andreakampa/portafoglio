import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { MarginCard } from '../components/MarginCard'
import { PortfolioPicker } from '../components/PortfolioPicker'
import { useComputedPortfolio } from '../data/useComputedPortfolio'
import { interestByMonth, marginBuys, type InterestMonth, type MarginBuy, type MarginPortfolio } from '../domain/engine/margin'
import { buildMovements, marginInterest } from '../domain/engine/movements'
import { eur, money, qty } from '../lib/format'

const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('it-IT')
const month = (p: string) => new Date(p + '-15').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
const FIRST = 20

/** Tutto sul margine IBKR in un posto: numeri, soglia della leva, simulazione, acquisti fatti a margine e interessi. */
export function Margin() {
  const c = useComputedPortfolio()
  if (c.status === 'loading') return <section className="page"><h1>Margine</h1><div className="card skeleton" style={{ height: 240 }} /></section>
  if (c.status === 'error') return <section className="page"><h1>Margine</h1><div className="card error">{c.message}</div></section>
  if (c.status === 'empty') return <section className="page"><h1>Margine</h1><div className="card">Nessun portafoglio.</div></section>
  const p = c.portfolio as MarginPortfolio
  const hasMargin = !!(p.marginStatus || p.marginDaily?.length || p.marginInterest?.length)

  return (
    <section className="page margin-page">
      <header className="page-head">
        <h1>Margine</h1>
        <PortfolioPicker options={c.options} selectedId={c.selectedId} onSelect={c.select} />
      </header>
      {!hasMargin && (
        <div className="card">
          <p>Questo portafoglio non ha dati sul margine. Scegli il conto Interactive Brokers: i dati arrivano da soli con la sincronizzazione.</p>
        </div>
      )}
      <MarginCard c={c} />
      <div className="margin-cols">
        <MarginBuysCard c={c} />
        <InterestCard p={p} fx={c.latestFx} />
      </div>
    </section>
  )
}

type Ready = Extract<ReturnType<typeof useComputedPortfolio>, { status: 'ready' }>

function MarginBuysCard({ c }: { c: Ready }) {
  const [all, setAll] = useState(false)
  const buys = useMemo(() => marginBuys(c.portfolio as MarginPortfolio, buildMovements(c.portfolio, c.result)), [c.portfolio, c.result])
  const held = new Set(c.rows.filter(r => Math.abs(r.qty) > 1e-9).map(r => r.assetId))
  const shown = all ? buys : buys.slice(0, FIRST)
  return (
    <div className="card">
      <h2>Acquisti fatti a margine</h2>
      <p className="muted small">
        IBKR presta sul conto intero, non sul singolo titolo: qui trovi gli acquisti fatti mentre il conto era a debito (dallo storico IBKR) e quelli
        con la parte a margine scritta a mano.
      </p>
      {buys.length === 0 ? (
        <p className="muted">Nessun acquisto a margine nel periodo coperto dallo storico.</p>
      ) : (
        <>
          <ul className="plain-list">
            {shown.map(b => <BuyRow key={b.movement.key} b={b} held={held.has(b.movement.assetId)} />)}
          </ul>
          {buys.length > FIRST && (
            <button type="button" className="linklike" onClick={() => setAll(!all)}>{all ? 'Mostra meno' : `Mostra tutti (${buys.length})`}</button>
          )}
        </>
      )}
    </div>
  )
}

function BuyRow({ b, held }: { b: MarginBuy; held: boolean }) {
  const m = b.movement
  const debt = b.manual > 0
    ? `a margine ${money(b.manual, m.currency)}`
    : `conto a debito: ${b.day!.debts.map(d => money(-d.principal, d.currency)).join(' + ')}`
  return (
    <li>
      <span>
        <b>{m.symbol}</b> · {qty(m.qty)} × {money(m.price, m.currency)}
        {!held && <small className="muted"> · venduto</small>}
        <br />
        <small className="muted">{fmtDate(m.date)} · {debt}</small>
      </span>
      <b>{money(m.gross, m.currency)}</b>
    </li>
  )
}

function InterestCard({ p, fx }: { p: MarginPortfolio; fx: Record<string, number> }) {
  const months = interestByMonth(marginInterest(p), fx)
  const years = [...new Set(months.map(m => m.period.slice(0, 4)))]
  const detail = (m: InterestMonth) => (m.parts.length === 1 && m.parts[0]!.currency === 'EUR' ? null : m.parts.map(x => money(x.amount, x.currency)).join(' + '))
  return (
    <div className="card">
      <div className="row-head">
        <h2>Interessi pagati</h2>
        <Link to="/movimenti">Aggiungi a mano</Link>
      </div>
      {months.length === 0 ? (
        <p className="muted">Nessun interesse registrato.</p>
      ) : (
        years.map((y, i) => {
          const list = months.filter(m => m.period.startsWith(y))
          const total = list.some(m => m.eur === null) ? null : list.reduce((t, m) => t + m.eur!, 0)
          return (
            <details key={y} className="interest-year" open={i === 0}>
              <summary>
                <span>{y}</span>
                <b className="neg">{total === null ? 'cambio mancante' : eur(-total)}</b>
              </summary>
              <ul className="plain-list">
                {list.map(m => (
                  <li key={m.period}>
                    <span>
                      {month(m.period)}
                      {detail(m) && <><br /><small className="muted">{detail(m)}</small></>}
                    </span>
                    <b className="neg">{m.eur === null ? detail(m) : eur(-m.eur)}</b>
                  </li>
                ))}
              </ul>
            </details>
          )
        })
      )}
      <p className="muted small">Un mese per riga, in euro al cambio di oggi; sotto, gli importi addebitati da IBKR in ogni valuta.</p>
    </div>
  )
}
