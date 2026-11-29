import { useState } from 'react'
import { Link } from 'react-router'
import { useMaintMarginPct } from '../data/maintMargin'
import { parseLeverage, useMaxLeverage } from '../data/maxLeverage'
import type { Computed } from '../data/useComputedPortfolio'
import { leverageAlert, summarizeMargin, type MarginPortfolio, type MarginSummary } from '../domain/engine/margin'
import { DEFAULT_MAINT_PCT, marginCallChangePct } from '../domain/engine/marginStress'
import { eur, money, THIS_YEAR } from '../lib/format'
import { MarginStress } from './MarginStress'
import { Kpi } from './PortfolioPicker'

type Ready = Extract<Computed, { status: 'ready' }>

const x = (v: number | null) => (v === null ? '—' : `${v.toFixed(2).replace('.', ',')}x`)

/**
 * Margine usato, leva e interessi del conto IBKR, con avviso se la leva supera la soglia scelta. Non compare senza dati di margine.
 * compact (Panoramica, Posizioni): solo i numeri e a quale calo scatta la margin call; soglia e simulazione sono nella pagina Margine.
 */
export function MarginCard({ c, compact = false }: { c: Ready; compact?: boolean }) {
  const [max, setMax] = useMaxLeverage()

  const m = summarizeMargin(c.portfolio as MarginPortfolio, c.rows, c.latestFx, THIS_YEAR)
  if (!m) return null
  const alert = leverageAlert(m.leverage, max)
  const date = new Date(m.date + 'T12:00:00').toLocaleDateString('it-IT')
  const debts = m.balances.filter(b => b.cash < 0)
  const tone = alert === 'over' ? ' error' : alert === 'near' ? ' warn' : ''

  if (compact)
    return (
      <div className={`card margin-compact${tone}`} role={alert === 'over' ? 'alert' : undefined}>
        <div className="row-head">
          <h2>Margine</h2>
          <Link to="/margine">Dettagli e simulazione</Link>
        </div>
        {alert === 'over' && <p className="small"><b>Leva sopra la soglia</b> di {x(max)}.</p>}
        {alert === 'near' && <p className="small"><b>Leva vicina</b> al massimo di {x(max)}.</p>}
        <div className="kpis">
          <Kpi label="Margine usato" value={eur(m.usedEur)} />
          <Kpi label="Leva" value={x(m.leverage)} hint={max === null ? undefined : `massimo ${x(max)}`} />
          <Kpi label={`Interessi ${THIS_YEAR}`} value={eur(-m.paidYearEur, true)} className={m.paidYearEur > 0 ? 'neg' : ''} to="/margine" />
          <Kpi label="Costo al giorno" value={eur(m.dailyCostEur)} />
        </div>
        <CallLine m={m} />
      </div>
    )

  return (
    <div className={`card${tone}`} role={alert === 'over' ? 'alert' : undefined}>
      <h2>Margine</h2>
      {alert === 'over' && <p><b>Leva sopra la soglia:</b> {x(m.leverage)} contro un massimo di {x(max)}.</p>}
      {alert === 'near' && <p><b>Attenzione:</b> la leva ({x(m.leverage)}) è vicina al massimo di {x(max)}.</p>}
      <div className="kpis">
        <Kpi label="Margine usato" value={eur(m.usedEur)} hint={debts.map(b => money(-b.cash, b.currency)).join(' · ') || 'nessun debito'} />
        <Kpi label="Leva" value={x(m.leverage)} hint={m.equityEur > 0 ? `patrimonio netto ${eur(m.equityEur)}` : undefined} />
        <Kpi label={`Interessi pagati ${THIS_YEAR}`} value={eur(-m.paidYearEur, true)} hint={m.accruedEur > 0 ? `+ ${eur(m.accruedEur)} maturati` : undefined} className={m.paidYearEur > 0 ? 'neg' : ''} />
        <Kpi label="Costo al giorno" value={eur(m.dailyCostEur)} hint={`stima: circa ${eur(m.monthlyCostEur)} al mese`} />
      </div>
      <LeverageForm key={String(max)} max={max} onSave={setMax} />
      <p className="muted small">
        Dati IBKR del {date}; leva = valore delle posizioni (long e short) diviso patrimonio netto, prezzi di adesso.
        {m.missingPrices > 0 && ` ${m.missingPrices} titoli senza prezzo: leva approssimata.`}
        {m.incomplete.length > 0 && ` Costo stimato senza ${m.incomplete.join(', ')} (tasso o cambio non disponibile).`}
        {max === null && ' Imposta una leva massima per ricevere l’avviso (vale su tutti i dispositivi).'}
      </p>
      <MarginStress m={m} />
    </div>
  )
}

/** Una riga: con quale calo dei titoli IBKR vende (stesso calcolo della simulazione in Posizioni). */
function CallLine({ m }: { m: MarginSummary }) {
  const [saved] = useMaintMarginPct()
  if (m.leverage === null) return null
  const call = marginCallChangePct({ grossEur: m.grossEur, positionsEur: m.positionsEur, equityEur: m.equityEur, maintPct: saved ?? DEFAULT_MAINT_PCT })
  if (call === null) return <p className="muted small">Nessuna margin call possibile con questo conto.</p>
  const pctTxt = `${Math.abs(call).toFixed(0)}%`
  return (
    <p className={`small${call > -20 ? ' neg' : ' muted'}`}>
      Margin call con {call < 0 ? `un calo del ${pctTxt}` : call > 0 ? `un rialzo del ${pctTxt}` : 'il valore di oggi'} del portafoglio.
    </p>
  )
}

/** Campo della soglia. Con key sul valore salvato si riallinea da solo quando la soglia cambia da un altro dispositivo. */
function LeverageForm({ max, onSave }: { max: number | null; onSave: (v: number | null) => Promise<void> }) {
  const [text, setText] = useState(max === null ? '' : String(max).replace('.', ','))
  const [error, setError] = useState('')
  const save = (v: number | null) => {
    setError('')
    onSave(v).catch(() => setError('Non sono riuscito a salvare la soglia.'))
  }
  return (
    <form
      className="inline margin-form"
      onSubmit={e => {
        e.preventDefault()
        if (text.trim() && parseLeverage(text) === null) return setError('Scrivi un numero da 1 in su, per esempio 1,3.')
        save(parseLeverage(text))
      }}
    >
      <label className="inline">
        Leva massima
        <input type="text" inputMode="decimal" placeholder="es. 1,3" value={text} onChange={e => setText(e.target.value)} style={{ width: '5em' }} />
      </label>
      <button type="submit" className="btn btn-ghost">Salva</button>
      {max !== null && <button type="button" className="linklike" onClick={() => save(null)}>Togli</button>}
      {error && <span className="neg small" role="alert"> {error}</span>}
    </form>
  )
}
