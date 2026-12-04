// Minus che scadono il 31/12: riquadro nel Fiscale (con le vendite proposte) e avviso in Panoramica.
import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router'
import { useComputedPortfolio } from '../data/useComputedPortfolio'
import { useSimCart } from '../data/useSimCart'
import { daysLeftInYear, expiringLossPlan, expiringLosses, expiringSaleOps, showExpiringNotice, type ExpiringSale } from '../domain/expiringLosses'
import { eur, qty } from '../lib/format'
import { localToday } from '../lib/today'
import { TagButton } from './Tag'

type Ready = Extract<ReturnType<typeof useComputedPortfolio>, { status: 'ready' }>
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
const yearsText = (ys: number[]) => (ys.length ? `del ${ys.join(' e del ')}` : '')

/** Nel Fiscale, sopra «Minus disponibili»: compare solo se nel portafoglio scelto ci sono minus che scadono quest'anno. */
export function ExpiringLossesCard({ c }: { c: Ready }) {
  const today = localToday()
  const [, setCart] = useSimCart(c.selectedId)
  const navigate = useNavigate()
  const plan = useMemo(
    () => expiringLossPlan({ portfolio: c.portfolio, fiscal: c.result.fiscal, rows: c.rows, fx: c.fx, latestFx: c.latestFx, today }),
    [c.portfolio, c.result.fiscal, c.rows, c.fx, c.latestFx, today],
  )
  if (!plan) return null

  const simulate = (sales: ExpiringSale[]) => {
    setCart(cur => [...cur, ...expiringSaleOps(sales, newId)])
    navigate('/simulatore')
  }
  const covered = plan.expiringEur > 0 ? Math.min(100, (plan.coveredEur / plan.expiringEur) * 100) : 0

  return (
    <div className="card warn expiring">
      <h2>⏳ Minus che scadono il 31/12/{plan.year}</h2>
      <div className="expiring-kpis">
        <div>
          <span className="muted small">Da usare entro {daysLeftInYear(today)} giorni</span>
          <b className="expiring-big">{eur(plan.expiringEur)}</b>
        </div>
        <div>
          <span className="muted small">Tasse che puoi risparmiare</span>
          <b className="expiring-big pos">{eur(plan.taxSavedEur)}</b>
        </div>
        <div className="expiring-cover">
          <span className="muted small">Coperte dalle vendite qui sotto: {eur(plan.coveredEur)} di {eur(plan.expiringEur)}</span>
          <span className="loss-bar"><span style={{ width: `${covered}%` }} /></span>
        </div>
      </div>
      <p className="small">
        Sono minus {yearsText(plan.fromYears)}. Per usarle devi realizzare delle plus entro il 31/12: vendi titoli in guadagno. Puoi anche{' '}
        <b>ricomprarli subito dopo</b> (in Italia è permesso): tieni lo stesso titolo, il prezzo di carico sale e paghi meno tasse quando venderai davvero.
      </p>
      {plan.sales.length === 0 ? (
        <p className="muted">Nessun titolo in guadagno che possa usarle (le plus di ETF e fondi non si compensano).</p>
      ) : (
        <>
          <ul className="expiring-list">
            {plan.sales.map(s => (
              <li key={s.assetId}>
                <span className="expiring-name">
                  <b>{s.name}</b> <span className="muted small">{s.symbol}</span>
                  <br />
                  <small className="muted">
                    vendi {qty(s.qty)} di {qty(s.qtyHeld)} · plus {eur(s.gainEur)} · minus usate {eur(s.lossesUsedEur)}
                  </small>
                </span>
                <span className="num">
                  <b className="pos">{eur(s.taxSavedEur)}</b>
                  <br />
                  <small className="muted">di tasse in meno</small>
                </span>
                <TagButton tone="sim" onClick={() => simulate([s])} title="Apre il Simulatore con questa vendita">Simula</TagButton>
              </li>
            ))}
          </ul>
          <div className="expiring-foot">
            <span className="muted small">
              Prima i titoli con più guadagno. Non compaiono ETF e fondi (le loro plus non si compensano) né le crypto. I titoli di Stato contano al 48,08%.
              Prezzi di adesso, commissioni non incluse: nel Simulatore vedi i numeri esatti.
            </span>
            <button type="button" className="btn btn-primary" onClick={() => simulate(plan.sales)}>Metti tutto nel Simulatore</button>
          </div>
        </>
      )}
    </div>
  )
}

/** In Panoramica, a novembre e dicembre: una riga per ogni portafoglio con minus in scadenza. */
export function ExpiringLossesNotice({ c }: { c: Ready }) {
  const today = localToday()
  if (!showExpiringNotice(today)) return null
  const year = Number(today.slice(0, 4))
  const items = c.options
    .map(o => ({ o, x: c.allResults[o.id] ? expiringLosses(c.allResults[o.id]!.fiscal, year) : { eur: 0, fromYears: [] } }))
    .filter(i => i.x.eur > 0)
  if (!items.length) return null
  const days = daysLeftInYear(today)
  return (
    <div className="card warn expiring-notice">
      {items.map(({ o, x }) => (
        <div key={o.id} className="expiring-notice-row">
          <span>
            ⏳ <b>{eur(x.eur)}</b> di minus {yearsText(x.fromYears)} scadono tra <b>{days} giorni</b>
            {c.options.length > 1 ? ` (${o.name})` : ''}. Se non le usi entro il 31/12 si perdono.
          </span>
          <Link className="btn btn-ghost" to="/fiscale" onClick={() => c.select(o.id)}>Vedi come usarle →</Link>
        </div>
      ))}
    </div>
  )
}
