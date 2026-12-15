import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Link } from 'react-router'
import { BENCHMARKS, useHistory } from '../data/useHistory'
import { indexReturn, rebase } from '../domain/engine/history'
import { incomeByDate } from '../domain/engine/income'
import type { CashflowLike } from '../domain/engine/dividends'
import type { FxLookup } from '../domain/engine/types'
import { useDividends } from '../data/useDividends'
import { ASIA_TILES, FUTURES_TILES, FX_CRYPTO_TILES, INDEX_TILES, asiaMarketState, type AsiaTile, VIX_ALERT, VIX_BANDS, VIX_EXTREME, dayChange, formatTilePrice, futureStale, openingSentiment, usMarketPhase, vixStatus, type MarketTile, type UsPhase } from '../domain/market'
import type { RawPortfolio } from '../domain/engine/portfolio'
import { loadQuotes, type Quote } from '../lib/prices'
import { Flag } from './Flag'
import { eur, pct } from '../lib/format'
import { LineChart, type Band, type LineSeries } from './LineChart'
import { useHistoryChartPrefs } from '../data/useHistoryChartPrefs'
import { TOGGLES, setView, toggleLine, type ToggleKey } from '../domain/historyChart'
import { periodChange } from '../domain/chartMeasure'
import { localToday } from '../lib/today'

const ALL_TILES = [...INDEX_TILES, ...FX_CRYPTO_TILES, ...FUTURES_TILES, ...ASIA_TILES]
const PAGES = ['Indici', 'Futures', 'Asia'] as const
const TODAY = localToday()
const eur0 = (v: number) => `${Math.round(v).toLocaleString('it-IT')} €`

const toneOf = (v: number | undefined) => (v === undefined || Math.abs(v) < 0.005 ? '' : v > 0 ? 'pos' : 'neg')
const signedEur = (v: number) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(Math.round(v)).toLocaleString('it-IT')} €`
/** "+0,90% · +640 €": la % c'è solo se si può calcolare. */
const withPct = (p: number | undefined, v: number) => (p === undefined ? signedEur(v) : `${pct(p)} · ${signedEur(v)}`)

const n2 = (v: number) => v.toLocaleString('it-IT', { maximumFractionDigits: 2, minimumFractionDigits: 2 })

/** Ogni quanto si aggiornano i prezzi del pannello Mercati (solo con la pagina in primo piano). */
const MARKET_REFRESH_MS = 60 * 1000

/** Indici principali, lancetta del VIX, cambio euro/dollaro e crypto (quotazioni Yahoo, aggiornate ogni minuto). */
export function IndicesCard() {
  const [quotes, setQuotes] = useState<Record<string, Quote>>({})
  // Fase della borsa USA (pre, seduta, dopo la chiusura): si ricalcola a ogni aggiornamento dei prezzi.
  const [phase, setPhase] = useState<UsPhase>(() => usMarketPhase(new Date()))
  // Ora dell'ultimo controllo: serve a capire se un future è fermo (Yahoo non ha ancora i prezzi della riapertura).
  const [checkedAt, setCheckedAt] = useState(() => Date.now())
  useEffect(() => {
    let alive = true
    let retry: ReturnType<typeof setTimeout> | undefined
    // All'apertura partono molte richieste (storico dei titoli): se un indice non risponde si riprova dopo 15 secondi.
    const load = (force = false) =>
      loadQuotes(ALL_TILES.map(i => i.symbol), force).then(q => {
        if (!alive) return
        setQuotes(prev => ({ ...prev, ...q }))
        setPhase(usMarketPhase(new Date()))
        setCheckedAt(Date.now())
        if (Object.keys(q).length < ALL_TILES.length) retry = setTimeout(() => void load(true), 15000)
      })
    void load()
    // Ogni minuto prezzi freschi (ignorando la cache di 5 minuti), ma non con l'app in secondo piano.
    const t = setInterval(() => {
      if (document.visibilityState === 'visible') void load(true)
    }, MARKET_REFRESH_MS)
    return () => {
      alive = false
      clearInterval(t)
      clearTimeout(retry)
    }
  }, [])
  const vix = quotes['^VIX']?.price
  const [page, setPage] = useState(0)
  const pagesRef = useRef<HTMLDivElement>(null)
  const goTo = (i: number) => {
    const el = pagesRef.current
    if (el) el.scrollTo({ left: i * el.clientWidth, behavior: 'smooth' })
    setPage(i)
  }
  const onScroll = () => {
    const el = pagesRef.current
    if (el && el.clientWidth) setPage(Math.round(el.scrollLeft / el.clientWidth))
  }
  const isStale = (q: Quote | undefined) => !!q && futureStale(q.time, new Date(checkedAt))
  const futChanges = FUTURES_TILES.map(t => {
    const q = quotes[t.symbol]
    return q && !isStale(q) ? dayChange(q.price, q.previousClose) : null
  })
  const sentiment = openingSentiment(futChanges)
  const allStale = FUTURES_TILES.every(t => isStale(quotes[t.symbol]))
  const asiaNow = new Date(checkedAt)
  const asiaSentiment = openingSentiment(ASIA_TILES.map(t => {
    const q = quotes[t.symbol]
    return q ? dayChange(q.price, q.previousClose) : null
  }))

  return (
    <div className="card">
      <div className="chart-head">
        <h2>Mercati</h2>
        <div className="seg" role="group" aria-label="Pagina del pannello Mercati">
          {PAGES.map((label, i) => (
            <button key={label} type="button" aria-pressed={page === i} onClick={() => goTo(i)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="market-pages" ref={pagesRef} onScroll={onScroll}>
        <section className="market-page" aria-label="Indici, cambio e crypto">
          <div className="market-grid">
            {vix !== undefined && <VixGauge value={vix} />}
            <div className="kpis">
              {INDEX_TILES.map(t => (
                <MarketKpi key={t.symbol} tile={t} quote={quotes[t.symbol]} phase={phase} futureQuote={t.future && !isStale(quotes[t.future]) ? quotes[t.future] : undefined} />
              ))}
            </div>
          </div>
          <div className="kpis kpis-3 market-extra" role="group" aria-label="Cambio euro/dollaro e crypto">
            {FX_CRYPTO_TILES.map(t => <MarketKpi key={t.symbol} tile={t} quote={quotes[t.symbol]} />)}
          </div>
        </section>
        <section className="market-page" aria-label="Futures USA">
          <p className={`sentiment ${sentiment ? sentiment.key : ''}`}>
            {sentiment ? (
              <>
                <span aria-hidden="true">{sentiment.key === 'pos' ? '▲' : sentiment.key === 'neg' ? '▼' : '●'}</span> Sentiment di apertura: <b>{sentiment.label}</b>
                <small> (media {pct(sentiment.avg)})</small>
              </>
            ) : allStale ? 'Futures appena riaperti: i nuovi prezzi arrivano tra poco' : 'Futures in caricamento'}
          </p>
          <div className="kpis">
            {FUTURES_TILES.map(t => <MarketKpi key={t.symbol} tile={t} quote={quotes[t.symbol]} stale={isStale(quotes[t.symbol])} />)}
          </div>
          <p className="muted small">
            I futures si scambiano quasi 24 ore su 24: la variazione è rispetto alla chiusura di ieri e anticipa l'apertura di Wall Street (15:30 ora italiana).
            Positivo o negativo oltre ±0,30% di media.
          </p>
        </section>
        <section className="market-page" aria-label="Borse asiatiche">
          <p className={`sentiment ${asiaSentiment ? asiaSentiment.key : ''}`}>
            {asiaSentiment ? (
              <>
                <span aria-hidden="true">{asiaSentiment.key === 'pos' ? '▲' : asiaSentiment.key === 'neg' ? '▼' : '●'}</span> Notte asiatica: <b>{ASIA_MOOD[asiaSentiment.key]}</b>
                <small> (media {pct(asiaSentiment.avg)})</small>
              </>
            ) : 'Borse asiatiche in caricamento'}
          </p>
          <div className="kpis">
            {ASIA_TILES.map(t => (
              <MarketKpi key={t.symbol} tile={t} quote={quotes[t.symbol]}>
                <AsiaStateLine tile={t} now={asiaNow} quoteTime={quotes[t.symbol]?.time} />
              </MarketKpi>
            ))}
          </div>
          <p className="muted small">
            Variazione rispetto alla chiusura precedente. Positiva o negativa oltre ±0,30% di media. Orari in ora italiana: {asiaHours(asiaNow)} (con pausa pranzo, tranne Seul).
          </p>
        </section>
      </div>
      <div className="market-dots" aria-hidden="true">
        {PAGES.map((label, i) => <span key={label} className={page === i ? 'on' : ''} />)}
      </div>
    </div>
  )
}

const ASIA_MOOD = { pos: 'positiva', neg: 'negativa', flat: 'neutra' } as const
const hmIt = (d: Date) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })

/** Orari delle borse asiatiche nell'ora del dispositivo (cambiano di un'ora con l'ora legale italiana). */
function asiaHours(now: Date): string {
  const day = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12))
  const span = (t: AsiaTile) => {
    const base = day.getTime() - t.utcOffset * 3600 * 1000 - 12 * 3600 * 1000
    const at = (m: number) => new Date(base + m * 60 * 1000)
    return `${hmIt(at(t.sessions[0]![0]))}–${hmIt(at(t.sessions.at(-1)![1]))}`
  }
  return ASIA_TILES.map(t => `${t.city} ${span(t)}`).join(', ')
}

/** Riga sotto la variazione: borsa aperta (fino a quando), in pausa pranzo o chiusa. */
function AsiaStateLine({ tile, now, quoteTime }: { tile: AsiaTile; now: Date; quoteTime?: number }) {
  const st = asiaMarketState(tile, now, quoteTime)
  const time = st.at ? hmIt(st.at) : ''
  const text =
    st.kind === 'open' ? `Aperta fino alle ${time}`
      : st.kind === 'lunch' ? `Pausa pranzo, riapre alle ${time}`
        : st.kind === 'before' ? `Apre alle ${time}`
          : st.kind === 'after' ? `Chiusa alle ${time}`
            : st.kind === 'holiday' ? 'Chiusa per festività'
              : 'Chiusa nel fine settimana'
  return (
    <span className={`asia-state ${st.kind}`}>
      <span className="session-dot" aria-hidden="true" /> {text}
    </span>
  )
}

/** Variazione fuori orario: quella di Yahoo, se c'è, altrimenti quella del future dell'indice. */
function offHours(phase: UsPhase | undefined, quote: Quote | undefined, futureQuote: Quote | undefined): { kind: 'pre' | 'post' | 'night'; pct: number; fromFuture: boolean } | null {
  if (quote?.ext) return { kind: quote.ext.kind, pct: quote.ext.pct, fromFuture: false }
  if ((phase === 'pre' || phase === 'post') && futureQuote) {
    const ch = dayChange(futureQuote.price, futureQuote.previousClose)
    if (ch !== null) return { kind: phase, pct: ch, fromFuture: true }
  }
  return null
}

export function MarketKpi({ tile, quote, phase, futureQuote, stale, children }: { tile: MarketTile; quote: Quote | undefined; phase?: UsPhase; futureQuote?: Quote; stale?: boolean; children?: ReactNode }) {
  const ch = quote && !stale ? dayChange(quote.price, quote.previousClose) : null
  const valueRef = usePriceFlash(quote?.price)
  const off = tile.future ? offHours(phase, quote, futureQuote) : null
  const offLabel = off ? (off.kind === 'pre' ? 'Pre-mercato' : off.kind === 'night' ? 'Notte' : 'Dopo la chiusura') : ''
  return (
    <div className="kpi">
      <span className="kpi-label">{tile.flag && <Flag code={tile.flag} />}{tile.name}</span>
      <span className="kpi-value" ref={valueRef}>{quote ? formatTilePrice(quote.price, tile.decimals) : '—'}</span>
      <span className={`kpi-hint ${ch === null ? '' : ch >= 0 ? 'pos' : 'neg'}`}>{stale ? 'prezzo in arrivo' : ch === null ? 'in caricamento' : `${pct(ch)} oggi`}</span>
      {off && (
        <span className="kpi-hint kpi-off" title={`${offLabel}${off.fromFuture ? ' (dal future)' : ''}: ${pct(off.pct)}`}>
          <span aria-hidden="true">{off.kind === 'pre' ? '☀️' : off.kind === 'night' ? '🌃' : '🌇'}</span>
          <span className="sr-only">{offLabel}</span> <span className={off.pct >= 0 ? 'pos' : 'neg'}>{pct(off.pct)}</span>
          {off.fromFuture && <span> fut.</span>}
        </span>
      )}
      {children}
    </div>
  )
}

/**
 * Come su TradingView: quando il prezzo cambia, il numero diventa verde (sale) o rosso (scende)
 * per un istante e poi torna al colore normale con una breve transizione.
 */
function usePriceFlash(price: number | undefined) {
  const ref = useRef<HTMLSpanElement>(null)
  const prev = useRef(price)
  useEffect(() => {
    const before = prev.current
    prev.current = price
    const el = ref.current
    if (!el || before === undefined || price === undefined || price === before) return
    el.classList.remove('flash-up', 'flash-down')
    void el.offsetWidth // fa ripartire l'animazione anche se la direzione è la stessa di prima
    el.classList.add(price > before ? 'flash-up' : 'flash-down')
  }, [price])
  return ref
}

/** Semicerchio da 0 a 50 con fasce colorate (verde, giallo, rosso), tacca sulla soglia (25) e lancetta sul valore attuale. */
function VixGauge({ value }: { value: number }) {
  const max = 50
  const st = vixStatus(value)
  const angle = (v: number) => Math.PI * (1 - Math.min(Math.max(v, 0), max) / max)
  const pt = (v: number, r: number) => [60 + r * Math.cos(angle(v)), 60 - r * Math.sin(angle(v))] as const
  const [nx, ny] = pt(value, 44)
  const [t1x, t1y] = pt(VIX_ALERT, 40)
  const [t2x, t2y] = pt(VIX_ALERT, 56)
  const arc = (from: number, to: number, r = 50) => {
    const [ax, ay] = pt(from, r)
    const [bx, by] = pt(to, r)
    return `M ${ax} ${ay} A ${r} ${r} 0 0 1 ${bx} ${by}`
  }
  return (
    <figure className="vix-gauge" aria-label={`VIX ${n2(value)}: ${st.label}. Soglia di attenzione ${VIX_ALERT}.`}>
      <svg viewBox="-2 -2 124 74" width="160" height="96" role="img">
        {VIX_BANDS.map(b => <path key={b.key} d={arc(b.from, b.to, 58)} className={`gauge-band status-${b.key}`} />)}
        <path d={arc(0, max)} className="gauge-track" />
        <path d={arc(0, Math.min(value, max))} className={`gauge-fill status-${st.key}`} />
        <line x1={t1x} y1={t1y} x2={t2x} y2={t2y} className="gauge-tick" />
        <line x1={60} y1={60} x2={nx} y2={ny} className="gauge-needle" />
        <circle cx={60} cy={60} r={3.5} className="gauge-hub" />
      </svg>
      <figcaption>
        <b>VIX {n2(value)}</b> <span className={`status-pill status-${st.key}`}>{st.key === 'critical' ? '▲▲' : st.key === 'warning' ? (value >= VIX_ALERT ? '▲' : '●') : '▼'} {st.label}</span>
        <br />
        <small className="muted">
          {value >= VIX_EXTREME
            ? `soglie ${VIX_ALERT} e ${VIX_EXTREME} superate`
            : value >= VIX_ALERT
              ? `soglia ${VIX_ALERT} superata · paura estrema da ${VIX_EXTREME}`
              : `soglia ${VIX_ALERT}: mancano ${n2(VIX_ALERT - value)} punti`}
        </small>
      </figcaption>
    </figure>
  )
}

type Range = '1m' | '3m' | 'ytd' | '1y' | 'all'
const RANGES: { key: Range; label: string }[] = [
  { key: '1m', label: '1 mese' },
  { key: '3m', label: '3 mesi' },
  { key: 'ytd', label: 'Da inizio anno' },
  { key: '1y', label: '1 anno' },
  { key: 'all', label: 'Tutto' },
]

function rangeStart(r: Range, today: string, first: string): string {
  const d = new Date(today + 'T12:00:00Z')
  if (r === 'ytd') return `${today.slice(0, 4)}-01-01` < first ? first : `${today.slice(0, 4)}-01-01`
  if (r === 'all') return first
  if (r === '1m') d.setUTCMonth(d.getUTCMonth() - 1)
  if (r === '3m') d.setUTCMonth(d.getUTCMonth() - 3)
  if (r === '1y') d.setUTCFullYear(d.getUTCFullYear() - 1)
  const s = d.toISOString().slice(0, 10)
  return s < first ? first : s
}

/**
 * Andamento del portafoglio con due viste, come su Interactive Brokers:
 * Valore (euro, con capitale investito) e Performance (% time-weighted, con S&P 500 e Nasdaq 100 a scelta).
 * Nei conti con margine la vista Valore toglie il prestito: patrimonio netto e soldi tuoi; la fascia del prestito è a scelta.
 * Vista e linee accese restano salvate su Firebase (`settings/historyChart`).
 * Pulsante "Dividendi e interessi" (vista Performance): rendimento con dividendi netti e interessi, indici con dividendi reinvestiti.
 */
export function HistoryCard({ portfolio, fx }: { portfolio: RawPortfolio; fx: FxLookup }) {
  // Dividendi netti (veri da IBKR o stimati come nella scheda Dividendi) e interessi dai movimenti di cassa, per giorno.
  const divs = useDividends(portfolio, fx)
  const income = useMemo(
    () => (divs.status === 'ready' ? incomeByDate(divs.rows, (portfolio as { cashflows?: CashflowLike[] }).cashflows, fx) : undefined),
    [divs.status, divs.rows, portfolio, fx],
  )
  const h = useHistory(portfolio, income)
  const [prefs, savePrefs] = useHistoryChartPrefs()
  const [range, setRange] = useState<Range>('ytd')
  const today = TODAY
  const points = useMemo(() => h.history?.points ?? [], [h.history])
  const from = points.length ? rangeStart(range, today, points[0]!.date) : today
  const view = prefs.view
  // Rendimento con dividendi e interessi: solo nella vista Performance, se il pulsante è acceso.
  const withIncome = view === 'perf' && !!prefs.show.income
  // Schermo intero: il grafico prende tutta l'altezza rimasta sotto i comandi.
  const [full, setFull] = useState(false)
  // Pulsante "Misura": il trascinamento (anche col dito) misura un tratto invece di ingrandirlo.
  const [measureMode, setMeasureMode] = useState(false)
  const chartBox = useRef<HTMLDivElement>(null)
  const [fullH, setFullH] = useState(400)
  useEffect(() => {
    if (!full) return
    const fit = () => {
      const top = chartBox.current?.getBoundingClientRect().top ?? 300
      setFullH(Math.max(240, Math.round(window.innerHeight - top - 90)))
    }
    fit()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setFull(false) }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('resize', fit)
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('resize', fit)
      window.removeEventListener('keydown', onKey)
    }
  }, [full, view, prefs.show])

  const data = useMemo(() => {
    const inRange = points.filter(p => p.date >= from)
    const ret = rebase(points, from, withIncome ? 'totalPct' : 'twrPct')
    const pricesOnly = withIncome ? rebase(points, from) : ret
    // Con dividendi e interessi gli indici passano alla versione total return, così il confronto resta alla pari.
    const bench = Object.fromEntries(
      BENCHMARKS.map(b => [b.symbol, indexReturn(h.benchmarks[withIncome ? b.totalReturn : b.symbol] ?? {}, from, today, h.eurUsd).map(p => ({ date: p.date, v: p.pct }))]),
    )
    const first = inRange[0]
    const lastPt = inRange.at(-1)
    const income = first && lastPt ? { dividends: lastPt.dividendsEur - first.dividendsEur, interest: lastPt.interestEur - first.interestEur } : { dividends: 0, interest: 0 }
    const debtOf = (d: string) => h.debt?.get(d) ?? 0
    return {
      value: { key: 'v', name: 'Valore', color: 'var(--series-1)', area: true, points: inRange.map(p => ({ date: p.date, v: p.valueEur })) },
      net: { key: 'n', name: 'Patrimonio netto', color: 'var(--series-1)', area: true, points: inRange.map(p => ({ date: p.date, v: p.valueEur - debtOf(p.date) })) },
      own: { key: 'o', name: 'Soldi tuoi', color: 'var(--muted)', dashed: true, points: inRange.map(p => ({ date: p.date, v: p.investedEur - debtOf(p.date) })) },
      debt: inRange.map(p => debtOf(p.date)),
      invested: { key: 'i', name: 'Capitale investito', color: 'var(--muted)', dashed: true, points: inRange.map(p => ({ date: p.date, v: p.investedEur })) },
      perf: { key: 'p', name: 'Portafoglio', color: 'var(--series-1)', points: ret.map(p => ({ date: p.date, v: p.pct })) },
      pricesPct: pricesOnly.at(-1)?.pct,
      income,
      // Cumulati in €, per la misura di un tratto (differenza fra i due giorni).
      dividends: inRange.map(p => ({ date: p.date, v: p.dividendsEur })),
      interest: inRange.map(p => ({ date: p.date, v: p.interestEur })),
      bench,
    }
  }, [points, from, today, h.benchmarks, h.eurUsd, h.debt, withIncome])

  // Conto con margine: c'è stato un debito in qualche giorno dello storico (non solo nel periodo scelto).
  const hasMargin = !!h.debt && [...h.debt.values()].some(v => v > 0)
  const toggles = TOGGLES.filter(t => t.view === view && (t.key !== 'margin' || hasMargin))
  const indexToggles = TOGGLES.filter(t => t.symbol)
  const labelOf = (key: ToggleKey, label: string) => (hasMargin && key === 'invested' ? 'Soldi tuoi' : label)
  const colorOf = (key: ToggleKey) => (key === 'gspc' ? 'var(--series-2)' : key === 'ndx' ? 'var(--series-3)' : key === 'margin' ? 'var(--neg)' : key === 'income' ? 'var(--pos)' : 'var(--muted)')
  const showDebt = hasMargin && prefs.show.margin
  // Il prestito è una fascia sopra il patrimonio netto: blu + rosso = valore dei titoli, senza altre linee.
  // A destra del grafico il prestito in % dei soldi tuoi (scelta di Andrea, 04/12/2026): 27% = per ogni 100 € tuoi, 27 € presi a prestito.
  const lastOwn = data.own.points.at(-1)?.v
  const lastDebtPct = lastOwn && lastOwn > 0 ? `${pct(((data.debt.at(-1) ?? 0) / lastOwn) * 100).replace(/^\+/, '')}` : undefined
  const bands: Band[] = view === 'value' && showDebt ? [{ key: 'b', name: 'Prestito IBKR', color: 'var(--neg)', upper: data.value.points, lower: data.net.points, endLabel: lastDebtPct }] : []
  const series: LineSeries[] =
    view === 'value'
      ? hasMargin
        ? [data.net, ...(prefs.show.invested ? [data.own] : [])]
        : [data.value, ...(prefs.show.invested ? [data.invested] : [])]
      : [
          data.perf,
          ...indexToggles.filter(t => t.view === 'perf' && prefs.show[t.key]).map(t => ({
            key: t.key, name: `${t.label}${withIncome ? ' con dividendi' : ''} (in €)`, color: colorOf(t.key), points: data.bench[t.symbol!] ?? [],
          })),
        ]

  // Misura di un tratto, uguale nelle due viste: € della linea blu, versamenti (capitale o soldi tuoi) e % al netto dei versamenti
  // (rendimento time-weighted della vista Performance), come deciso da Andrea il 30/11/2026.
  const measure = useCallback(
    (a: string, b: string) =>
      periodChange(
        {
          value: (hasMargin ? data.net : data.value).points,
          base: (hasMargin ? data.own : data.invested).points,
          perf: data.perf.points,
          ...(withIncome ? { dividends: data.dividends, interest: data.interest } : {}),
        },
        a,
        b,
      ),
    [data, hasMargin, withIncome],
  )

  const lastValue = data.value.points.at(-1)?.v
  const lastInvested = data.invested.points.at(-1)?.v
  const gain = lastValue !== undefined && lastInvested !== undefined ? lastValue - lastInvested : undefined
  const lastDebt = data.debt.at(-1) ?? 0
  const lastNet = data.net.points.at(-1)?.v
  const lastPerf = data.perf.points.at(-1)?.v
  const benchLast = indexToggles.map(t => ({ name: `${t.label}${withIncome ? ' con dividendi' : ''} (in €)`, v: data.bench[t.symbol!]?.at(-1)?.v }))
  // Scomposizione del rendimento: la differenza fra totale e soli prezzi divisa fra dividendi e interessi in proporzione agli euro.
  const incomeSum = data.income.dividends + data.income.interest
  const extraPct = lastPerf !== undefined && data.pricesPct !== undefined ? lastPerf - data.pricesPct : undefined
  const shareOf = (v: number) => (extraPct !== undefined && Math.abs(incomeSum) >= 1 ? (extraPct * v) / incomeSum : undefined)

  return (
    <div className={`card${full ? ' chart-full' : ''}`} role={full ? 'dialog' : undefined} aria-modal={full || undefined} aria-label={full ? 'Andamento a schermo intero' : undefined}>
      <div className="chart-head">
        <h2>Andamento</h2>
        <div className="chart-head-actions">
          <div className="seg" role="group" aria-label="Vista del grafico">
            <button type="button" aria-pressed={view === 'value'} onClick={() => savePrefs(setView(prefs, 'value'))}>Valore</button>
            <button type="button" aria-pressed={view === 'perf'} onClick={() => savePrefs(setView(prefs, 'perf'))}>Performance</button>
          </div>
          <button type="button" className="btn btn-ghost chart-full-btn" onClick={() => setFull(!full)} aria-label={full ? 'Chiudi schermo intero' : 'Grafico a schermo intero'} title={full ? 'Chiudi (Esc)' : 'Schermo intero'}>
            {full ? '✕' : '⛶'}
          </button>
        </div>
      </div>
      <div className="pills" role="tablist" aria-label="Periodo">
        {RANGES.map(r => (
          <button key={r.key} type="button" role="tab" aria-selected={range === r.key} className={`pill small-pill ${range === r.key ? 'active' : ''}`} onClick={() => setRange(r.key)}>
            {r.label}
          </button>
        ))}
        <button
          type="button"
          className={`pill small-pill chart-measure-btn ${measureMode ? 'active' : ''}`}
          aria-pressed={measureMode}
          onClick={() => setMeasureMode(!measureMode)}
          title="Trascina sul grafico per misurare la variazione fra due giorni"
        >
          📏 Misura
        </button>
      </div>
      {!h.history ? (
        <div className="skeleton" style={{ height: 220, marginTop: 12 }} aria-busy="true" />
      ) : (
        <>
          <p className="chart-headline">
            {view === 'value' ? (
              <>
                <b>{eur(hasMargin ? lastNet : lastValue)}</b>
                {gain !== undefined && <span className={`small ${gain >= 0 ? 'pos' : 'neg'}`}>{gain >= 0 ? '+' : ''}{eur(gain)} rispetto {hasMargin ? 'ai soldi tuoi' : 'al capitale investito'}</span>}
              </>
            ) : (
              <>
                <b className={lastPerf === undefined ? '' : lastPerf >= 0 ? 'pos' : 'neg'}>{lastPerf === undefined ? '—' : pct(lastPerf)}</b>
                <span className="small muted">rendimento del portafoglio nel periodo</span>
              </>
            )}
          </p>
          {view === 'value' && hasMargin && lastValue !== undefined && (
            <p className="chart-breakdown small">
              <span className="bd-gross">Titoli {eur(lastValue)}</span> − <span className="bd-debt">prestito IBKR {eur(lastDebt)}</span> = <span className="bd-net">patrimonio netto <b>{eur(lastNet)}</b></span> · <Link to="/margine">Dettagli del prestito</Link>
            </p>
          )}
          <div className="chart-toggles" role="group" aria-label={view === 'value' ? 'Linee da mostrare' : 'Indici da confrontare'}>
            <span className="small muted">{view === 'value' ? 'Mostra anche:' : 'Confronta con:'}</span>
            {toggles.map(t => (
              <button
                key={t.key}
                type="button"
                className="chart-toggle"
                aria-pressed={prefs.show[t.key]}
                style={{ '--toggle-color': colorOf(t.key) } as CSSProperties}
                onClick={() => savePrefs(toggleLine(prefs, t.key))}
              >
                <span className="toggle-dot" aria-hidden="true" />
                {labelOf(t.key, t.label)}
              </button>
            ))}
          </div>
          <div ref={chartBox}>
            {view === 'value' ? (
              <LineChart series={series} bands={bands} height={full ? fullH : undefined} measure={measure} measureMode={measureMode} format={v => eur(v)} tickFormat={eur0} label={hasMargin ? 'Patrimonio netto del portafoglio nel tempo' : 'Valore del portafoglio nel tempo'} />
            ) : (
              <LineChart series={series} height={full ? fullH : undefined} measure={measure} measureFormat={v => eur(v)} measureMode={measureMode} format={v => pct(v)} tickFormat={v => `${Math.round(v)}%`} zero label="Performance percentuale del portafoglio a confronto con gli indici scelti" />
            )}
          </div>
          {withIncome && lastPerf !== undefined && (
            <div className="chart-income small" aria-label="Da dove arriva il rendimento">
              <div><span className="muted">Prezzi</span><b className={toneOf(data.pricesPct)}>{data.pricesPct === undefined ? '—' : pct(data.pricesPct)}</b></div>
              <div><span className="muted">Dividendi netti</span><b className={toneOf(data.income.dividends)}>{withPct(shareOf(data.income.dividends), data.income.dividends)}</b></div>
              <div><span className="muted">Interessi{hasMargin ? ' (prestito e SYEP)' : ''}</span><b className={toneOf(data.income.interest)}>{withPct(shareOf(data.income.interest), data.income.interest)}</b></div>
              <div><span className="muted">Totale nel periodo</span><b className={toneOf(lastPerf)}>{pct(lastPerf)}</b></div>
            </div>
          )}
          {!full && <>
          <p className="muted small">
            {view === 'value' && hasMargin
              ? `Blu, patrimonio netto: quello che ti resterebbe vendendo tutto e restituendo il prestito a IBKR. Grigia, soldi tuoi: quanto hai messo di tasca tua. Se la blu sta sotto la grigia sei in perdita.${showDebt ? ' Fascia rossa: il prestito IBKR giorno per giorno; blu più rosso è il valore dei titoli.' : ''} `
              : view === 'value'
              ? 'Valore: quanto vale il portafoglio ogni giorno (sale anche quando aggiungi soldi). '
              : withIncome
              ? `Performance con dividendi netti e interessi${divs.source === 'stima' ? ' (dividendi stimati come nella scheda Dividendi)' : ''}: acquisti, vendite e trasferimenti non contano come guadagni. Indici con dividendi reinvestiti, convertiti in euro. `
              : 'Performance: rendimento "time-weighted", acquisti, vendite e trasferimenti non contano come guadagni. Indici convertiti in euro. '}
            Prezzi e cambi di mercato (Yahoo), non quelli fiscali.{withIncome ? '' : ' Non include dividendi e interessi (pulsante nella vista Performance).'} Vista e linee scelte restano salvate.
            {h.history.missing.length > 0 && ` Senza quotazioni storiche (valutati al prezzo dei movimenti): ${h.history.missing.join(', ')}.`}
          </p>
          <details>
            <summary className="small">Tabella</summary>
            <table className="pos-table chart-table">
              <thead><tr><th>Serie</th><th className="num">Nel periodo</th></tr></thead>
              <tbody>
                <tr><td>Portafoglio</td><td className="num">{lastPerf === undefined ? '—' : pct(lastPerf)}</td></tr>
                {benchLast.map(l => <tr key={l.name}><td>{l.name}</td><td className="num">{l.v === undefined ? '—' : pct(l.v)}</td></tr>)}
                <tr><td>Valore attuale</td><td className="num">{eur(points.at(-1)?.valueEur)}</td></tr>
                <tr><td>Capitale investito</td><td className="num">{eur(points.at(-1)?.investedEur)}</td></tr>
                {hasMargin && <tr><td>Prestito IBKR</td><td className="num">{eur(h.debt?.get(points.at(-1)?.date ?? '') ?? 0)}</td></tr>}
                {hasMargin && <tr><td>Patrimonio netto</td><td className="num">{eur((points.at(-1)?.valueEur ?? 0) - (h.debt?.get(points.at(-1)?.date ?? '') ?? 0))}</td></tr>}
              </tbody>
            </table>
          </details>
          </>}
        </>
      )}
    </div>
  )
}
