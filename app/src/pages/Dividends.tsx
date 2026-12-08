// Tutti i dividendi del portafoglio (come il riquadro "Dividendi" della dashboard del sito vecchio):
// filtro per anno e titolo, totali, barre per mese (o per anno), somma per titolo e lista completa.
import { useEffect, useMemo, useState } from 'react'
import { useLocation } from 'react-router'
import { DividendCalendarView } from '../components/DividendCalendar'
import { useDividendCalendar } from '../data/useDividendCalendar'
import { useViewPref } from '../data/viewPrefs'
import { Kpi, PortfolioPicker } from '../components/PortfolioPicker'
import { useComputedPortfolio } from '../data/useComputedPortfolio'
import { useDividends } from '../data/useDividends'
import { dividendList, dividendsCsv, nameDividends, type DividendBucket } from '../domain/dividendList'
import { eur } from '../lib/format'

const eur0 = (n: number) => new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 }).format(n)
const fmtDate = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('it-IT')

export function Dividends() {
  const c = useComputedPortfolio()
  if (c.status === 'loading') return <section className="page"><h1>Dividendi</h1><div className="card skeleton" style={{ height: 240 }} /></section>
  if (c.status === 'error') return <section className="page"><h1>Dividendi</h1><div className="card error">{c.message}</div></section>
  if (c.status === 'empty') return <section className="page"><h1>Dividendi</h1><div className="card">Nessun portafoglio.</div></section>
  return <DividendsReady c={c} />
}

type Ready = Extract<ReturnType<typeof useComputedPortfolio>, { status: 'ready' }>

function DividendsReady({ c }: { c: Ready }) {
  const d = useDividends(c.portfolio, c.fx)
  const cal = useDividendCalendar(c.portfolio, c.fx, c.latestFx)
  // Vista ricordata; il riquadro "Prossimi dividendi" della Panoramica apre il calendario.
  const [tab, setTab] = useViewPref<'prossimi' | 'incassati'>('dividendsTab', ['prossimi', 'incassati'], 'prossimi')
  const asked = (useLocation().state as { vista?: string } | null)?.vista
  useEffect(() => {
    if (asked === 'prossimi') setTab('prossimi')
  }, [asked, setTab])
  const [year, setYear] = useState<number | 'all'>('all')
  const [title, setTitle] = useState<string>('all')
  const named = useMemo(() => nameDividends(d.rows, c.portfolio.assets ?? {}), [d.rows, c.portfolio.assets])
  const yearOk = year === 'all' || named.some(r => r.year === year)
  const titleOk = title === 'all' || named.some(r => r.titleKey === title)
  const l = dividendList(named, { year: yearOk ? year : 'all', title: titleOk ? title : 'all' })
  const dich = c.result.regime === 'dichiarativo'
  const shownYear = yearOk ? year : 'all'

  const download = () => {
    const blob = new Blob(['﻿' + dividendsCsv(l.rows)], { type: 'text/csv;charset=utf-8' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `gruzzolo-dividendi-${shownYear === 'all' ? 'tutti' : shownYear}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }

  return (
    <section className="page">
      <header className="page-head">
        <h1>Dividendi</h1>
        <PortfolioPicker options={c.options} selectedId={c.selectedId} onSelect={id => { c.select(id); setTitle('all') }} />
      </header>
      <div className="seg" role="group" aria-label="Vista dei dividendi">
        <button type="button" aria-pressed={tab === 'prossimi'} onClick={() => setTab('prossimi')}>Prossimi 12 mesi</button>
        <button type="button" aria-pressed={tab === 'incassati'} onClick={() => setTab('incassati')}>Già incassati</button>
      </div>
      {tab === 'prossimi' ? (
        <DividendCalendarView cal={cal} valueEur={c.totals.valueEur} dichiarativo={dich} />
      ) : d.status === 'loading' ? (
        <div className="card skeleton" style={{ height: 200 }} />
      ) : !named.length ? (
        <div className="card"><p className="muted">Nessun dividendo in questo portafoglio.</p></div>
      ) : (
        <>
          <div className="div-filters">
            <div className="pills" role="tablist" aria-label="Anno">
              {(['all', ...l.years] as const).map(y => (
                <button key={y} type="button" role="tab" aria-selected={shownYear === y} className={`pill ${shownYear === y ? 'active' : ''}`} onClick={() => setYear(y)}>
                  {y === 'all' ? 'Tutti' : y}
                </button>
              ))}
            </div>
            <div className="div-filters-right">
              <select value={titleOk ? title : 'all'} onChange={e => setTitle(e.target.value)} aria-label="Titolo">
                <option value="all">Tutti i titoli</option>
                {l.titles.map(t => <option key={t.titleKey} value={t.titleKey}>{t.name}</option>)}
              </select>
              <button type="button" className="btn btn-ghost btn-small" onClick={download} disabled={!l.rows.length}>Scarica CSV</button>
            </div>
          </div>

          <div className="kpis">
            <Kpi label="Lordo" value={eur(l.totals.grossEur)} hint={`${l.totals.count} pagamenti`} />
            <Kpi label="Ritenute estere" value={eur(-l.totals.withholdingEur)} hint="trattenute alla fonte" />
            <Kpi label={dich ? 'Imposta 26% da dichiarare' : 'Imposta 26%'} value={eur(-l.totals.taxEur)} hint={dich ? 'stima, nessun credito estero' : 'trattenuta dalla banca'} />
            <Kpi
              label={dich ? 'Incassato' : 'Netto incassato'}
              value={eur(l.totals.netEur)}
              className="pos"
              hint={l.last ? `ultimo ${fmtDate(l.last.date)}` : undefined}
            />
          </div>

          <div className="card">
            <h2>{shownYear === 'all' ? 'Per anno' : `Per mese, ${shownYear}`}</h2>
            <Bars buckets={l.buckets} onPick={shownYear === 'all' ? key => setYear(Number(key)) : undefined} />
            <p className="muted small">{dich ? 'Incassato prima dell’imposta italiana.' : 'Netto incassato.'}{shownYear === 'all' ? ' Tocca un anno per vedere i mesi.' : ''}</p>
          </div>

          {title === 'all' || !titleOk ? (
            <div className="card">
              <h2>Per titolo</h2>
              <ul className="plain-list div-titles">
                {l.byTitle.map(t => (
                  <li key={t.titleKey}>
                    <button type="button" className="linklike" onClick={() => setTitle(t.titleKey)}>
                      <b>{t.name}</b>
                      <small className="muted"> {t.count} {t.count === 1 ? 'pagamento' : 'pagamenti'} · ultimo {fmtDate(t.lastDate)}</small>
                    </button>
                    <span className="num"><b>{eur(t.netEur)}</b><br /><small className="muted">lordo {eur(t.grossEur)}</small></span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <div className="card">
            <h2>Tutti i pagamenti</h2>
            <table className="pos-table history-table">
              <thead>
                <tr>
                  <th>Data</th><th>Titolo</th><th className="num">Lordo</th><th className="num">Ritenuta</th>
                  <th className="num">{dich ? 'Imposta (da dichiarare)' : 'Imposta 26%'}</th><th className="num">{dich ? 'Incassato' : 'Netto'}</th><th>Fonte</th>
                </tr>
              </thead>
              <tbody>
                {l.rows.map(r => (
                  <tr key={r.key}>
                    <td>{fmtDate(r.date)}</td>
                    <td><b>{r.name}</b>{r.symbol && r.symbol !== r.name && <small className="muted"> {r.symbol}</small>}</td>
                    <td className="num">{eur(r.grossEur)}</td>
                    <td className="num">{r.withholdingEur ? eur(-r.withholdingEur) : '—'}</td>
                    <td className="num">{eur(-r.taxEur)}</td>
                    <td className="num"><b>{eur(r.netEur)}</b></td>
                    <td>{r.source === 'ibkr' ? <span className="badge badge-paid">IBKR</span> : <span className="badge badge-warn">stima</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <ul className="history-list">
              {l.rows.map(r => (
                <li key={r.key} className="card">
                  <div className="mov-head">
                    <b>{r.name}</b>
                    {r.source === 'stima' && <span className="badge badge-warn">stima</span>}
                    <span className="muted mov-date">{fmtDate(r.date)}</span>
                  </div>
                  <div className="mov-body">
                    <span className="muted">lordo {eur(r.grossEur)}{r.withholdingEur ? ` · rit. ${eur(r.withholdingEur)}` : ''}</span>
                    <b>{eur(r.netEur)}</b>
                  </div>
                </li>
              ))}
            </ul>
          </div>

          <p className="muted small">
            {d.source === 'ibkr'
              ? 'Importi veri dal conto IBKR (movimenti di cassa), al cambio del giorno.'
              : 'Stima: importo per azione di Yahoo × quantità posseduta prima dello stacco, alla data dello stacco; ritenuta 15% sui titoli in USD. Può differire dall’accredito reale.'}
          </p>
        </>
      )}
    </section>
  )
}

/** Barre del netto per mese o per anno; il valore è scritto sopra le barre non vuote. */
function Bars({ buckets, onPick }: { buckets: DividendBucket[]; onPick?: (key: string) => void }) {
  const max = Math.max(...buckets.map(b => b.netEur), 0)
  return (
    <div className={`div-bars ${buckets.length > 8 ? 'many' : ''}`} role="list">
      {buckets.map(b => {
        const h = max > 0 ? Math.max(b.netEur > 0 ? 3 : 0, (b.netEur / max) * 100) : 0
        const body = (
          <>
            <span className="div-bar-value">{b.netEur > 0 ? eur0(b.netEur) : ''}</span>
            <span className="div-bar-track"><span className="div-bar" style={{ height: `${h}%` }} /></span>
            <span className="div-bar-label">{b.label}</span>
          </>
        )
        const tip = `${b.label}: ${eur(b.netEur)} (${b.count} ${b.count === 1 ? 'pagamento' : 'pagamenti'})`
        return onPick ? (
          <button key={b.key} type="button" role="listitem" className="div-bar-col" title={tip} onClick={() => onPick(b.key)}>{body}</button>
        ) : (
          <div key={b.key} role="listitem" className="div-bar-col" title={tip}>{body}</div>
        )
      })}
    </div>
  )
}
