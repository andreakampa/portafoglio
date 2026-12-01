// Ingrandimento dei grafici: quale tratto di giorni mostrare dopo un trascinamento (mouse) o un pizzico (due dita).
// Gli indici sono posizioni nell'elenco completo dei giorni del grafico; null = tutto il periodo.

export type ZoomRange = [number, number] | null

/** Meno di tanti giorni non si ingrandisce: il grafico diventerebbe una linea sola. */
export const MIN_SPAN = 4

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Tratto scelto trascinando da `a` a `b` (in qualsiasi verso). Troppo corto: nessun cambio (undefined). */
export function selectRange(a: number, b: number, n: number): ZoomRange | undefined {
  const lo = clamp(Math.round(Math.min(a, b)), 0, n - 1)
  const hi = clamp(Math.round(Math.max(a, b)), 0, n - 1)
  if (hi - lo < MIN_SPAN) return undefined
  return lo === 0 && hi === n - 1 ? null : [lo, hi]
}

/**
 * Pizzico: `start` è il tratto all'inizio del gesto, `anchor` il giorno (indice) sotto il centro delle dita,
 * `scale` quanto si sono allontanate le dita (>1 ingrandisce, <1 rimpicciolisce). Il giorno sotto le dita resta fermo.
 */
export function pinchRange(start: ZoomRange, anchor: number, scale: number, n: number): ZoomRange {
  const [s0, s1] = start ?? [0, n - 1]
  const span = clamp((s1 - s0) / Math.max(scale, 0.01), MIN_SPAN, n - 1)
  if (span >= n - 1) return null
  const rel = s1 === s0 ? 0.5 : (anchor - s0) / (s1 - s0)
  let lo = anchor - rel * span
  lo = clamp(lo, 0, n - 1 - span)
  const a = Math.round(lo)
  const b = Math.min(n - 1, a + Math.round(span))
  return a === 0 && b === n - 1 ? null : [a, b]
}

// Misura di un tratto (Shift + trascina col mouse, pulsante "Misura", pressione lunga sul telefono).

/** Pressione lunga per iniziare a misurare col dito (circa mezzo secondo, come su TradingView). */
export const LONG_PRESS_MS = 500
/** Spostamento del dito oltre il quale non è più una pressione lunga ma uno scorrimento o una lettura. */
export const LONG_PRESS_TOLERANCE_PX = 10

export type Gesture = 'zoom' | 'measure' | 'read'

/**
 * Cosa fa il trascinamento appena iniziato. Mouse: Shift o modalità Misura → misura, altrimenti ingrandisce.
 * Dito o penna: con la modalità Misura misura subito; senza, legge i valori (la pressione lunga passa poi alla misura).
 */
export function gestureFor(p: { pointerType: string; button: number; shiftKey: boolean; measureMode: boolean }): Gesture {
  if (p.pointerType === 'mouse') {
    if (p.button !== 0) return 'read'
    return p.shiftKey || p.measureMode ? 'measure' : 'zoom'
  }
  return p.measureMode ? 'measure' : 'read'
}
