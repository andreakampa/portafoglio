// Calendario dei dividendi dei prossimi 12 mesi (pagina Dividendi) e riquadro "Prossimi dividendi" (Panoramica).
// Mockup approvato da Andrea l'08/12/2026.
import { useState } from 'react'
import { Link } from 'react-router'
import type { DividendCalendar as Calendar } from '../domain/dividendCalendar'
import { eur, money, pct, qty } from '../lib/format'
import { Kpi } from './PortfolioPicker'

const eur0 = (n: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short' })
const monthLabel = (ym: string) => new Date(ym + '-15T12:00:00').toLocaleDateString('it-IT', { month: 'short', year: '2-digit' })
const monthName = (ym: string) => new Date(ym + '-15T12:00:00').toLocaleDateString('it-IT', { month: 'long', year: 'numeric' })
const short = (name: string) => name.split(/\s+/)[0] ?? name

/** Vista "Prossimi 12 mesi": totali, griglia dei mesi e pagamenti del mese scelto. */
export function DividendCalendarView({ cal, valueEur, dichiarativo }: { cal: Calendar | null; valueEur: number; dichiarativo: boolean }) {
  const [picked, setPicked] = useState<string | null>(null)
  if (!cal) return <div className="card skeleton" style={{ height: 240 }} aria-busy="true" />
  if (!cal.rows.length) return <div className="card"><p className="muted">Nessun dividendo atteso nei prossimi 12 mesi per i titoli che hai oggi.</p></div>
  const sel = cal.months.find(m => m.key === picked) ?? cal.months.find(m => m.rows.length) ?? cal.months[0]!
  const next = cal.next!
  const yieldPct = valueEur > 0 ? (cal.totalNetEur / valueEur) * 100 : null
  return (
    <>
      <div className="kpis">
        <Kpi label="Attesi nei prossimi 12 mesi" value={`${eur0(cal.totalNetEur)} ${dichiarativo ? '' : 'netti'}`.trim()} className="pos" hint={`${cal.rows.length} ${cal.rows.length === 1 ? 'pagamento' : 'pagamenti'} da ${cal.titles} ${cal.titles === 1 ? 'titolo' : 'titoli'}`} />
        <Kpi label="Prossimo stacco" value={`${short(next.name)} · ${day(next.exDate)}`} hint={`circa ${eur(next.netEur)}, accredito verso il ${day(next.payDate)}`} />
        <Kpi label="Rendimento da dividendi" value={yieldPct === null ? '—' : pct(yieldPct).replace(/^\+/, '')} hint={`${dichiarativo ? 'prima dell’imposta italiana' : 'netto'}, sul valore di oggi`} />
      </div>
      <div className="card">
        <h2>Mese per mese</h2>
        <div className="div-cal-grid">
          {cal.months.map(m => (
            <button key={m.key} type="button" className="div-cal-month" aria-pressed={m.key === sel.key} onClick={() => setPicked(m.key)}>
              <span className="muted small">{monthLabel(m.key)}</span>
              <b>{m.rows.length ? eur0(m.netEur) : '—'}</b>
              <span className="muted small div-cal-who">{[...new Set(m.rows.map(r => short(r.name)))].join(', ')}</span>
            </button>
          ))}
        </div>
        <p className="muted small">Il mese è quello dello stacco (chi ha il titolo il giorno prima incassa). L’accredito arriva di solito 2-4 settimane dopo.</p>
      </div>
      <div className="card">
        <h2>Pagamenti di {monthName(sel.key)}</h2>
        {sel.rows.length ? (
          <div className="table-scroll">
            <table className="pos-table">
              <thead>
                <tr><th>Stacco</th><th>Accredito</th><th>Titolo</th><th className="num">Quantità</th><th className="num">Per azione</th><th className="num">{dichiarativo ? 'Incasso stimato' : 'Netto stimato'}</th><th>Fonte</th></tr>
              </thead>
              <tbody>
                {sel.rows.map(r => (
                  <tr key={r.key}>
                    <td>{day(r.exDate)}</td>
                    <td className="muted">verso il {day(r.payDate)}</td>
                    <td><b>{r.name}</b>{r.symbol !== r.name && <small className="muted"> {r.symbol}</small>}</td>
                    <td className="num">{qty(r.qty)}</td>
                    <td className="num">{money(r.perShare, r.currency)}</td>
                    <td className="num pos"><b>≈ {eur(r.netEur)}</b></td>
                    <td><span className="badge badge-warn">stima</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Nessun dividendo atteso in questo mese.</p>
        )}
        <p className="muted small">
          Stima: stessa cadenza e stesso importo dell’ultimo anno (Yahoo), per le quantità che hai oggi, al cambio di oggi.
          {dichiarativo ? ' Ritenuta 15% sui titoli in USD; il 26% va in dichiarazione.' : ' Netto come nella scheda Dividendi: ritenuta 15% sui titoli in USD e 26%.'} Le date possono spostarsi di qualche giorno rispetto a quelle che la società annuncerà.
        </p>
      </div>
    </>
  )
}

/** Riquadro della Panoramica: i prossimi tre stacchi. Niente se non ce ne sono. */
export function UpcomingDividendsCard({ cal }: { cal: Calendar | null }) {
  if (!cal || !cal.rows.length) return null
  return (
    <div className="card upcoming-divs">
      <h2>Prossimi dividendi</h2>
      <ul className="plain-list">
        {cal.rows.slice(0, 3).map(r => (
          <li key={r.key}>
            <span>{day(r.exDate)} · <b>{r.name}</b></span>
            <b className="pos">≈ {eur0(r.netEur)}</b>
          </li>
        ))}
      </ul>
      <Link to="/dividendi" state={{ vista: 'prossimi' }} className="small">Vedi il calendario</Link>
    </div>
  )
}
