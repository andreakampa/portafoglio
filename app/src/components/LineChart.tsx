import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { gestureFor, LONG_PRESS_MS, LONG_PRESS_TOLERANCE_PX, pinchRange, selectRange, type ZoomRange } from '../lib/chartZoom'
import { pct } from '../lib/format'
import { hasFlows, lineChange, mainPct, type PctMode, type PeriodChange } from '../domain/chartMeasure'

export interface LineSeries {
  key: string
  name: string
  /** Variabile CSS del colore della serie, es. 'var(--series-1)'. */
  color: string
  points: { date: string; v: number }[]
  /** Linea tratteggiata (es. capitale investito), o a puntini con 'dots'. */
  dashed?: boolean | 'dots'
  /** Area colorata leggera sotto la linea (es. valore del portafoglio). */
  area?: boolean
}

/** Fascia colorata fra due linee (es. il prestito fra valore dei titoli e patrimonio netto): nel mirino mostra la differenza. */
export interface Band {
  key: string
  name: string
  color: string
  upper: { date: string; v: number }[]
  lower: { date: string; v: number }[]
  /** Etichetta a destra, all'altezza della fascia nell'ultimo giorno (es. il prestito in % dei soldi tuoi). */
  endLabel?: string
}

interface Props {
  series: LineSeries[]
  format: (v: number) => string
  /** Formato delle etichette dell'asse (più corto), di base uguale a `format`. */
  tickFormat?: (v: number) => string
  height?: number
  /** Linea dello zero (per i rendimenti in %). */
  zero?: boolean
  label: string
  bands?: Band[]
  /**
   * Misura fra due giorni (Shift + trascina, modalità Misura, pressione lunga). Se manca si misura la prima linea:
   * come valore, o come rendimento composto se `zero` (grafico in %).
   */
  measure?: (from: string, to: string) => PeriodChange | null
  /** Formato dei valori nella misura (es. sempre in € anche nella vista Performance). Di base `format`. */
  measureFormat?: (v: number) => string
  /** Quale % mostrare come principale nella misura. */
  pctMode?: PctMode
  /** Modalità Misura (pulsante accanto ai periodi): il trascinamento misura invece di ingrandire. */
  measureMode?: boolean
}

// Schermo touch (telefono, tablet): cambia solo il suggerimento su come ingrandire.
const coarse = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches

const fmtDay = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString('it-IT', { day: 'numeric', month: 'short', year: '2-digit' })

/** Valore della serie nel giorno indicato o nell'ultimo prima (le serie non hanno tutte gli stessi giorni). */
function valueAt(points: LineSeries['points'], date: string): number | undefined {
  let lo = 0
  let hi = points.length - 1
  let ans: number | undefined
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (points[mid]!.date <= date) {
      ans = points[mid]!.v
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans
}

/**
 * Grafico a linee in SVG: griglia leggera, etichette a fine linea, legenda e lettura con il mirino al passaggio del dito/mouse.
 * Ingrandimento di un tratto: col mouse si trascina sul grafico, sul telefono si allargano due dita; doppio clic o "Mostra tutto" per tornare.
 */
export function LineChart({ series, format, tickFormat = format, height = 220, zero = false, label, bands: allBands = [], measure, measureFormat = format, pctMode = 'twr', measureMode = false }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(600)
  const [hover, setHover] = useState<number | null>(null)
  // Tratto ingrandito, salvato come date (restano giuste anche se arrivano dati nuovi).
  // Legato al periodo: cambiando periodo si riparte da tutto il grafico.
  const [zoomState, setZoomState] = useState<{ period: string; range: [string, string] } | null>(null)
  const [drag, setDrag] = useState<[number, number] | null>(null)
  const pointers = useRef(new Map<number, number>())
  const pinch = useRef<{ dist: number; anchor: number; start: ZoomRange } | null>(null)
  // Tratto misurato (come date, legato al periodo come lo zoom) e se lo si sta ancora trascinando.
  const [measState, setMeasState] = useState<{ period: string; range: [string, string] } | null>(null)
  const measDrag = useRef<{ start: string; id: number } | null>(null)
  const [measuring, setMeasuring] = useState(false)
  const longPress = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; id: number } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  // Altezza massima vista della legenda: mentre si leggono i valori va a capo, e il grafico non deve saltare a ogni passaggio.
  const legend = useRef<HTMLUListElement>(null)
  const [legendH, setLegendH] = useState(0)
  const legendKey = series.map(s => s.key).concat(allBands.map(b => b.key)).join('|')

  useEffect(() => setLegendH(0), [legendKey, width])
  useEffect(() => {
    const h = legend.current?.offsetHeight ?? 0
    if (h > legendH) setLegendH(h)
  })

  // Durante la misura col dito la pagina non deve scorrere (il primo movimento dopo la pressione lunga si può ancora bloccare).
  useEffect(() => {
    const el = svgRef.current
    if (!el) return
    const stop = (e: TouchEvent) => { if (measDrag.current && e.cancelable) e.preventDefault() }
    el.addEventListener('touchmove', stop, { passive: false })
    return () => el.removeEventListener('touchmove', stop)
  })
  useEffect(() => () => { if (longPress.current) clearTimeout(longPress.current.timer) }, [])

  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, Math.round(e!.contentRect.width))))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const all = series.filter(s => s.points.length)
  const allDates = [...new Set(all.flatMap(s => s.points.map(p => p.date)))].sort()
  const periodKey = `${allDates[0]}|${allDates.at(-1)}`
  const zoom = zoomState?.period === periodKey ? zoomState.range : null
  const setZoom = (range: [string, string] | null) => setZoomState(range ? { period: periodKey, range } : null)
  const measured = measState?.period === periodKey ? measState.range : null
  const setMeasured = (range: [string, string] | null) => setMeasState(range ? { period: periodKey, range } : null)
  if (!allDates.length) return <div ref={box} className="muted small">Nessun dato nel periodo.</div>

  const z0 = zoom ? allDates.indexOf(zoom[0]) : -1
  const z1 = zoom ? allDates.indexOf(zoom[1]) : -1
  const view: ZoomRange = z0 >= 0 && z1 > z0 ? [z0, z1] : null
  const v0 = view?.[0] ?? 0
  const dates = view ? allDates.slice(view[0], view[1] + 1) : allDates
  const inView = (p: { date: string }) => !view || (p.date >= dates[0]! && p.date <= dates.at(-1)!)
  const visible = all.map(s => ({ ...s, points: s.points.filter(inView) })).filter(s => s.points.length)
  const bands = allBands.map(b => ({ ...b, upper: b.upper.filter(inView), lower: b.lower.filter(inView) }))
  const setView = (r: ZoomRange) => setZoom(r ? [allDates[r[0]]!, allDates[r[1]]!] : null)

  // Anche le fasce contano per la scala: senza, il bordo alto della fascia uscirebbe dal grafico.
  const values = visible.flatMap(s => s.points.map(p => p.v)).concat(bands.flatMap(b => b.upper.concat(b.lower).map(p => p.v)), zero ? [0] : [])
  let min = Math.min(...values)
  let max = Math.max(...values)
  if (max - min < 1e-9) {
    max += 1
    min -= 1
  }
  const pad = (max - min) * 0.08
  min -= pad
  max += pad

  const labelW = visible.length > 1 || allBands.some(b => b.endLabel) ? 92 : 12
  const left = 8
  const right = width - labelW
  const top = 10
  const bottom = height - 24
  const x = (i: number) => left + (dates.length === 1 ? 0 : (i / (dates.length - 1)) * (right - left))
  const y = (v: number) => bottom - ((v - min) / (max - min)) * (bottom - top)
  const idx = new Map(dates.map((d, i) => [d, i]))
  const ticks = Array.from({ length: 4 }, (_, i) => min + ((i + 0.5) / 4) * (max - min))

  /** Posizione del puntatore in pixel del disegno e giorno (indice nel tratto visibile) che gli corrisponde. */
  const toPx = (clientX: number) => {
    const r = box.current?.getBoundingClientRect()
    return r ? ((clientX - r.left) / r.width) * width : left
  }
  const toIdx = (px: number) => Math.max(0, Math.min(dates.length - 1, Math.round(((px - left) / (right - left)) * (dates.length - 1))))
  const onMove = (clientX: number) => setHover(toIdx(toPx(clientX)))

  const startPinch = () => {
    const [a, b] = [...pointers.current.values()].map(toPx)
    pinch.current = { dist: Math.max(20, Math.abs(a! - b!)), anchor: v0 + toIdx((a! + b!) / 2), start: view }
  }
  const cancelLongPress = () => {
    if (longPress.current) clearTimeout(longPress.current.timer)
    longPress.current = null
  }
  const dateAtPx = (px: number) => dates[toIdx(px)]!
  const startMeasure = (id: number, clientX: number) => {
    const d = dateAtPx(toPx(clientX))
    measDrag.current = { start: d, id }
    setMeasuring(true)
    setMeasured([d, d])
  }
  const onDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    // Il trascinamento continua anche uscendo dal grafico (alcuni browser possono rifiutare: non è grave).
    try { e.currentTarget.setPointerCapture?.(e.pointerId) } catch { /* niente */ }
    pointers.current.set(e.pointerId, e.clientX)
    if (pointers.current.size === 2) {
      cancelLongPress()
      measDrag.current = null
      setMeasuring(false)
      setHover(null)
      setDrag(null)
      startPinch()
      return
    }
    const g = gestureFor({ pointerType: e.pointerType, button: e.button, shiftKey: e.shiftKey, measureMode })
    if (g === 'measure') startMeasure(e.pointerId, e.clientX)
    else {
      // Un clic o un tocco fuori dalla misura la toglie.
      setMeasured(null)
      if (g === 'zoom') setDrag([toPx(e.clientX), toPx(e.clientX)])
      else if (e.pointerType !== 'mouse') {
        // Dito fermo per mezzo secondo: si passa alla misura da quel punto.
        const { pointerId, clientX } = e
        cancelLongPress()
        longPress.current = {
          x: clientX,
          id: pointerId,
          timer: setTimeout(() => {
            longPress.current = null
            startMeasure(pointerId, clientX)
            navigator.vibrate?.(10)
          }, LONG_PRESS_MS),
        }
      }
    }
    onMove(e.clientX)
  }
  const onPointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, e.clientX)
    if (pinch.current && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()].map(toPx)
      setView(pinchRange(pinch.current.start, pinch.current.anchor, Math.abs(a! - b!) / pinch.current.dist, allDates.length))
      return
    }
    if (longPress.current?.id === e.pointerId && Math.abs(e.clientX - longPress.current.x) > LONG_PRESS_TOLERANCE_PX) cancelLongPress()
    if (measDrag.current?.id === e.pointerId) {
      const [a, b] = [measDrag.current.start, dateAtPx(toPx(e.clientX))]
      setMeasured(a <= b ? [a, b] : [b, a])
    }
    if (drag) setDrag([drag[0], toPx(e.clientX)])
    onMove(e.clientX)
  }
  const onUp = (e: ReactPointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId)
    if (longPress.current?.id === e.pointerId) cancelLongPress()
    if (measDrag.current?.id === e.pointerId) {
      measDrag.current = null
      setMeasuring(false)
      // Solo un clic (nessun tratto): niente misura.
      if (measured && measured[0] === measured[1]) setMeasured(null)
    }
    if (pointers.current.size < 2) pinch.current = null
    if (drag) {
      if (Math.abs(drag[1] - drag[0]) > 8) {
        const r = selectRange(v0 + toIdx(drag[0]), v0 + toIdx(drag[1]), allDates.length)
        if (r !== undefined) setView(r)
      }
      setDrag(null)
    }
  }

  // Etichette a fine linea: si scostano solo quanto basta per non sovrapporsi.
  // La fascia ha la sua etichetta (colore della fascia) a metà fra le due linee.
  const showEnds = visible.length > 1 || bands.some(b => b.endLabel)
  const ends = [
    ...visible.map(s => ({ key: s.key, v: s.points.at(-1)!.v, text: format(s.points.at(-1)!.v), color: undefined as string | undefined })),
    ...bands
      .filter(b => b.endLabel && b.upper.length && b.lower.length)
      .map(b => ({ key: b.key, v: (b.upper.at(-1)!.v + b.lower.at(-1)!.v) / 2, text: b.endLabel!, color: b.color })),
  ]
    .sort((a, b) => y(a.v) - y(b.v))
    .map(e => ({ ...e, ly: y(e.v) }))
  for (let i = 1; i < ends.length; i++) if (ends[i]!.ly - ends[i - 1]!.ly < 14) ends[i]!.ly = ends[i - 1]!.ly + 14

  const hd = hover !== null ? dates[hover]! : null

  // Misura: con la funzione data dal grafico, altrimenti sulla prima linea.
  const measureFn = measure ?? ((a: string, b: string) => (all[0] ? lineChange(all[0].points, a, b, zero ? 'return' : 'value') : null))
  const mi0 = measured ? idx.get(measured[0]) : undefined
  const mi1 = measured ? idx.get(measured[1]) : undefined
  const meas = measured && mi0 !== undefined && mi1 !== undefined ? measureFn(measured[0], measured[1]) : null
  const showMeas = meas && mi0 !== undefined && mi1 !== undefined && (mi1 > mi0 || measuring) ? { m: meas, i0: mi0, i1: mi1 } : null
  // Variazione del tratto visibile dopo uno zoom.
  const zoomMeas = view ? measureFn(dates[0]!, dates.at(-1)!) : null
  const mainLine = visible[0]

  return (
    <div className="chart" ref={box}>
      {/* Legenda sopra il grafico: passando col dito/mouse mostra data e valori al posto di una finestrella che coprirebbe le linee. */}
      <ul ref={legend} style={{ minHeight: legendH || undefined }} className={`chart-legend${hd ? ' reading' : ''}`} aria-label={hd ? `Valori del ${fmtDay(hd)}` : 'Legenda'} aria-live="polite">
        {hd && <li className="chart-legend-date">{fmtDay(hd)}</li>}
        {visible.map(s => {
          const v = hd ? valueAt(s.points, hd) : undefined
          return (
            <li key={s.key}><span className={`key-line${s.dashed === 'dots' ? ' dotted' : s.dashed ? ' dashed' : ''}`} style={{ color: s.color, background: s.dashed ? undefined : s.color }} />{v !== undefined && <b>{format(v)}</b>}{s.name}</li>
          )
        })}
        {bands.map(b => {
          const u = hd ? valueAt(b.upper, hd) : undefined
          const l = hd ? valueAt(b.lower, hd) : undefined
          return (
            <li key={b.key}><span className="key-band" style={{ color: b.color }} />{u !== undefined && l !== undefined && <b>{format(u - l)}</b>}{b.name}</li>
          )
        })}
      </ul>
      <div className="chart-plot">
      <svg
        width={width}
        height={height}
        role="img"
        aria-label={label}
        ref={svgRef}
        className={[drag ? 'dragging' : '', measureMode || measuring ? 'measuring' : ''].filter(Boolean).join(' ') || undefined}
        onContextMenu={e => { if (measuring || longPress.current) e.preventDefault() }}
        onPointerMove={onPointerMove}
        onPointerDown={onDown}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onPointerLeave={() => { if (!drag) setHover(null) }}
        onDoubleClick={() => setZoom(null)}
      >
        {ticks.map(t => (
          <g key={t}>
            <line x1={left} x2={right} y1={y(t)} y2={y(t)} className="chart-grid" />
            <text x={left + 2} y={y(t) - 3} className="chart-tick">{tickFormat(t)}</text>
          </g>
        ))}
        {zero && min < 0 && max > 0 && <line x1={left} x2={right} y1={y(0)} y2={y(0)} className="chart-axis" />}
        {bands.filter(b => b.upper.length && b.upper.every(p => idx.has(p.date)) && b.lower.every(p => idx.has(p.date))).map(b => (
          <polygon
            key={b.key}
            fill={b.color}
            fillOpacity={0.22}
            points={b.upper.map(p => `${x(idx.get(p.date)!)},${y(p.v)}`).concat([...b.lower].reverse().map(p => `${x(idx.get(p.date)!)},${y(p.v)}`)).join(' ')}
          />
        ))}
        {visible.filter(s => s.area).map(s => (
          <polygon
            key={s.key + '-area'}
            fill={s.color}
            fillOpacity={0.1}
            points={s.points.map(p => `${x(idx.get(p.date)!)},${y(p.v)}`).join(' ') + ` ${x(idx.get(s.points.at(-1)!.date)!)},${bottom} ${x(idx.get(s.points[0]!.date)!)},${bottom}`}
          />
        ))}
        {visible.map(s => (
          <polyline
            key={s.key}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            strokeDasharray={s.dashed === 'dots' ? '1 4' : s.dashed ? '5 4' : undefined}
            strokeLinejoin="round"
            strokeLinecap="round"
            points={s.points.map(p => `${x(idx.get(p.date)!)},${y(p.v)}`).join(' ')}
          />
        ))}
        {showEnds && ends.map(e => (
          <text key={e.key} x={right + 6} y={e.ly + 4} className={`chart-end${e.color ? ' chart-end-band' : ''}`} style={e.color ? { fill: e.color } : undefined}>{e.text}</text>
        ))}
        {[0, Math.floor((dates.length - 1) / 2), dates.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i, k, arr) => (
          <text key={i} x={x(i)} y={height - 6} className="chart-tick" textAnchor={k === 0 ? 'start' : k === arr.length - 1 ? 'end' : 'middle'}>{fmtDay(dates[i]!)}</text>
        ))}
        {drag && Math.abs(drag[1] - drag[0]) > 8 && (
          <rect x={Math.min(...drag)} y={top} width={Math.abs(drag[1] - drag[0])} height={bottom - top} className="chart-select" />
        )}
        {showMeas && (
          <g className={`chart-measure ${(mainPct(showMeas.m, pctMode) ?? showMeas.m.change) >= 0 ? 'up' : 'down'}`}>
            <rect x={x(showMeas.i0)} y={top} width={Math.max(1, x(showMeas.i1) - x(showMeas.i0))} height={bottom - top} className="chart-measure-band" />
            <line x1={x(showMeas.i0)} x2={x(showMeas.i0)} y1={top} y2={bottom} className="chart-measure-edge" />
            <line x1={x(showMeas.i1)} x2={x(showMeas.i1)} y1={top} y2={bottom} className="chart-measure-edge" />
            {mainLine && [showMeas.i0, showMeas.i1].map(i => {
              const v = valueAt(mainLine.points, dates[i]!)
              return v === undefined ? null : <circle key={i} cx={x(i)} cy={y(v)} r={4.5} className="chart-measure-dot" />
            })}
          </g>
        )}
        {hd && (
          <g>
            <line x1={x(hover!)} x2={x(hover!)} y1={top} y2={bottom} className="chart-cross" />
            {visible.map(s => {
              const v = valueAt(s.points, hd)
              return v === undefined ? null : <circle key={s.key} cx={x(hover!)} cy={y(v)} r={4} fill={s.color} className="chart-dot" />
            })}
          </g>
        )}
      </svg>
      </div>
      {/* Risultato della misura sotto il grafico: non copre le linee. */}
      {showMeas && <MeasureBar m={showMeas.m} format={measureFormat} pctMode={pctMode} onClose={measuring ? undefined : () => setMeasured(null)} />}
      <p className="chart-zoom small muted">
        {view ? (
          <>
            Ingrandito: {fmtDay(dates[0]!)} – {fmtDay(dates.at(-1)!)}
            {zoomMeas && <ZoomChange m={zoomMeas} format={measureFormat} pctMode={pctMode} />}{' '}
            <button type="button" className="linklike chart-zoom-reset" onClick={() => setZoom(null)}>Mostra tutto</button>
          </>
        ) : measureMode ? (
          <>Misura attiva: trascina sul grafico da un giorno all'altro.</>
        ) : (
          <>{coarse
            ? 'Allarga due dita per ingrandire un tratto. Per misurarlo tieni premuto e trascina, o usa «Misura».'
            : 'Trascina sul grafico per ingrandire un tratto, Shift + trascina per misurarlo.'}</>
        )}
      </p>
    </div>
  )
}

const signed = (v: number, format: (v: number) => string) => (v > 0 ? '+' : '') + format(v)
const pctText = (v: number | null) => (v === null ? null : pct(v))
const toneOf = (v: number | null | undefined) => (v === null || v === undefined || Math.abs(v) < 0.005 ? '' : v > 0 ? 'pos' : 'neg')

/** Riga della misura sotto il grafico: date, valori di inizio e fine, variazione in € e in %, versamenti del tratto. */
function MeasureBar({ m, format, pctMode, onClose }: { m: PeriodChange; format: (v: number) => string; pctMode: PctMode; onClose?: () => void }) {
  const p = mainPct(m, pctMode)
  const isReturnLine = m.simplePct === null && m.flows === null
  return (
    <div className="chart-measure-bar small" role="status" aria-live="polite">
      <span className="muted">{fmtDay(m.from.date)} → {fmtDay(m.to.date)} · {m.days} {m.days === 1 ? 'giorno' : 'giorni'}</span>
      <span className="muted"><b>{format(m.from.v)}</b> → <b>{format(m.to.v)}</b></span>
      <span className="chart-measure-main">
        {!isReturnLine && <b className={toneOf(m.change)}>{signed(m.change, format)}</b>}
        {p !== null && <b className={toneOf(p)}>{pctText(p)}</b>}
        {pctMode === 'both' && m.simplePct !== null && <span className="muted">semplice {pctText(m.simplePct)}</span>}
      </span>
      {hasFlows(m) && (
        <span className="muted">
          {m.flows! >= 0 ? 'versati' : 'prelevati'} {signed(m.flows!, format)} · guadagno <b className={toneOf(m.gain)}>{signed(m.gain!, format)}</b>
          {pctMode !== 'simple' && m.twrPct !== null && ' · % al netto dei versamenti'}
        </span>
      )}
      {m.income && (
        <span className="muted">
          di cui dividendi <b className={toneOf(m.income.dividends)}>{signed(m.income.dividends, format)}</b> · interessi <b className={toneOf(m.income.interest)}>{signed(m.income.interest, format)}</b>
        </span>
      )}
      {onClose && <button type="button" className="chart-measure-close" onClick={onClose} aria-label="Chiudi la misura">✕</button>}
    </div>
  )
}

/** Dopo uno zoom: variazione del tratto visibile accanto alle date. */
function ZoomChange({ m, format, pctMode }: { m: PeriodChange; format: (v: number) => string; pctMode: PctMode }) {
  const p = mainPct(m, pctMode)
  const isReturnLine = m.simplePct === null && m.flows === null
  return (
    <>
      {' · '}
      {!isReturnLine && <b className={toneOf(m.change)}>{signed(m.change, format)}</b>}
      {p !== null && <>{!isReturnLine && ' '}<b className={toneOf(p)}>({pctText(p)})</b></>}
      {hasFlows(m) && <> · {m.flows! >= 0 ? 'versamenti' : 'prelievi'} {signed(m.flows!, format)}</>}
    </>
  )
}
