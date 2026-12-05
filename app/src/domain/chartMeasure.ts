// Misura della variazione fra due giorni del grafico "Andamento" (Shift + trascina, pulsante "Misura",
// pressione lunga sul telefono, e scritta del tratto visibile dopo uno zoom). Solo calcoli, niente React.

export interface DatedValue {
  date: string
  v: number
}

export interface PeriodChange {
  from: DatedValue
  to: DatedValue
  /** Variazione della linea principale (in € nella vista Valore). */
  change: number
  /** (fine − inizio) / inizio × 100: conta anche versamenti e prelievi. Null se l'inizio è zero o negativo. */
  simplePct: number | null
  /** Versamenti meno prelievi nel tratto (variazione del capitale investito / dei soldi tuoi). Null se non noto. */
  flows: number | null
  /** Variazione al netto dei versamenti: change − flows. */
  gain: number | null
  /** Rendimento "time-weighted" del tratto (come la vista Performance). Null se non noto. */
  twrPct: number | null
  /** Giorni di calendario fra inizio e fine. */
  days: number
  /** Dividendi netti e interessi del tratto (solo con «Dividendi e interessi» acceso): già compresi in gain. */
  income?: { dividends: number; interest: number }
}

/** Valore nel giorno indicato o nell'ultimo prima; se il giorno è prima di tutti, il primo disponibile. Punti in ordine di data. */
export function valueOn(points: DatedValue[], date: string): DatedValue | undefined {
  let lo = 0
  let hi = points.length - 1
  let ans: DatedValue | undefined
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (points[mid]!.date <= date) {
      ans = points[mid]
      lo = mid + 1
    } else hi = mid - 1
  }
  return ans ?? points[0]
}

const dayMs = 86_400_000
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / dayMs)

/** Rendimento composto fra due punti di una serie di rendimenti cumulati in % (es. 10% → 21% = +10%). */
export const compoundBetween = (a: number, b: number) => ((1 + b / 100) / (1 + a / 100) - 1) * 100

/**
 * Variazione fra i giorni `a` e `b` (in qualsiasi ordine).
 * - `value`: la linea principale (valore o patrimonio netto, in €);
 * - `base`: capitale investito (o soldi tuoi nei conti con margine), per separare i versamenti dal guadagno;
 * - `perf`: rendimento cumulato in % della vista Performance, per il rendimento al netto dei versamenti.
 */
export function periodChange(
  series: { value: DatedValue[]; base?: DatedValue[]; perf?: DatedValue[]; dividends?: DatedValue[]; interest?: DatedValue[] },
  a: string,
  b: string,
): PeriodChange | null {
  const [d0, d1] = a <= b ? [a, b] : [b, a]
  const from = valueOn(series.value, d0)
  const to = valueOn(series.value, d1)
  if (!from || !to) return null
  const change = to.v - from.v
  const simplePct = from.v > 0 ? (change / from.v) * 100 : null
  const b0 = series.base?.length ? valueOn(series.base, from.date) : undefined
  const b1 = series.base?.length ? valueOn(series.base, to.date) : undefined
  const flows = b0 && b1 ? b1.v - b0.v : null
  const p0 = series.perf?.length ? valueOn(series.perf, from.date) : undefined
  const p1 = series.perf?.length ? valueOn(series.perf, to.date) : undefined
  const twrPct = p0 && p1 && 1 + p0.v / 100 > 0 ? compoundBetween(p0.v, p1.v) : null
  // Dividendi e interessi: differenza dei valori cumulati fra i due giorni; sono soldi incassati (o pagati) fuori dal valore dei titoli.
  const between = (pts?: DatedValue[]) => (pts?.length ? (valueOn(pts, to.date)?.v ?? 0) - (valueOn(pts, from.date)?.v ?? 0) : null)
  const dividends = between(series.dividends)
  const interest = between(series.interest)
  const income = dividends === null && interest === null ? undefined : { dividends: dividends ?? 0, interest: interest ?? 0 }
  const gain = flows === null ? null : change - flows + (income ? income.dividends + income.interest : 0)
  return { from, to, change, simplePct, flows, gain, twrPct, days: daysBetween(from.date, to.date), ...(income ? { income } : {}) }
}

/**
 * Misura semplice di una sola linea (grafici senza dati extra). Con `kind: 'return'` la linea è un rendimento
 * cumulato in %: la variazione è il rendimento composto del tratto, non la differenza fra le due percentuali.
 */
export function lineChange(points: DatedValue[], a: string, b: string, kind: 'value' | 'return'): PeriodChange | null {
  if (kind === 'value') return periodChange({ value: points }, a, b)
  const m = periodChange({ value: points, perf: points }, a, b)
  return m && { ...m, simplePct: null }
}

/** Quale % mostrare come principale nella vista Valore (decisione di Andrea, vedi docs/stato-progetto.md). */
export type PctMode = 'twr' | 'simple' | 'both'

/** La % principale secondo la scelta: al netto dei versamenti (se nota), oppure semplice. */
export const mainPct = (m: PeriodChange, mode: PctMode) => (mode === 'simple' ? m.simplePct : m.twrPct ?? m.simplePct)

/** Ci sono stati versamenti o prelievi degni di nota (più di 1 €)? */
export const hasFlows = (m: PeriodChange) => m.flows !== null && Math.abs(m.flows) >= 1
