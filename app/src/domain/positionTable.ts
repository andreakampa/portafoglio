// Tabella Posizioni come nel sito vecchio (COLUMN_DEFS e groupedSortedIds in js/modules/portfolio/render.js):
// colonne configurabili, ordinamento per colonna, gruppi. Funzioni pure, i numeri vengono dal motore nuovo.
import { taxRateFor, type FiscalLine } from './engine/fiscal.ts'
import type { PositionResult } from './engine/positions.ts'
import type { RawAsset } from './engine/types.ts'
import type { PositionRow } from './engine/valuation.ts'

export type ColumnId =
  | 'qty' | 'pmc' | 'price' | 'prevClose' | 'day' | 'cost' | 'value' | 'weightCost' | 'weightValue'
  | 'unrealized' | 'unrealizedNet' | 'realized' | 'realizedNet' | 'realizedTax' | 'pmcEur' | 'commissions'
  | 'dividends' | 'openedOn' | 'closedOn'

export interface ColumnDef {
  id: ColumnId
  label: string
  /** Colonne nuove o di dettaglio: nascoste finché non si attivano dall'ingranaggio. */
  defaultHidden?: boolean
}

/** Colonne tra "Titolo" (sempre prima) e le azioni (sempre ultime), nell'ordine di partenza. */
export const COLUMNS: ColumnDef[] = [
  { id: 'qty', label: 'Quantità', defaultHidden: true },
  { id: 'pmc', label: 'PMC' },
  { id: 'price', label: 'Prezzo' },
  { id: 'prevClose', label: 'Chiusura ieri', defaultHidden: true },
  { id: 'day', label: 'Oggi' },
  { id: 'cost', label: 'Costo', defaultHidden: true },
  { id: 'value', label: 'Valore' },
  { id: 'weightCost', label: '% costo', defaultHidden: true },
  { id: 'weightValue', label: 'Peso' },
  { id: 'unrealized', label: 'Risultato' },
  { id: 'unrealizedNet', label: 'Risultato netto', defaultHidden: true },
  { id: 'realized', label: 'Realizzato', defaultHidden: true },
  { id: 'realizedNet', label: 'Realizzato netto', defaultHidden: true },
  { id: 'realizedTax', label: 'Tasse realizzato', defaultHidden: true },
  { id: 'pmcEur', label: 'PMC in €', defaultHidden: true },
  { id: 'commissions', label: 'Commissioni', defaultHidden: true },
  { id: 'dividends', label: 'Dividendi incassati', defaultHidden: true },
  { id: 'openedOn', label: 'Aperta il', defaultHidden: true },
  { id: 'closedOn', label: 'Chiusa il', defaultHidden: true },
]
const IDS = COLUMNS.map(c => c.id)

export interface ColumnConfig {
  order: ColumnId[]
  hidden: ColumnId[]
}

/**
 * Configurazione salvata → completa: colonne sconosciute tolte, colonne nuove aggiunte in fondo
 * (nascoste se `defaultHidden`), così un aggiornamento dell'app non fa comparire colonne a sorpresa.
 */
export function reconcileColumns(saved: Partial<ColumnConfig> | null | undefined): ColumnConfig {
  const order = (Array.isArray(saved?.order) ? saved.order : []).filter((id, i, a): id is ColumnId => IDS.includes(id as ColumnId) && a.indexOf(id) === i)
  const hidden = new Set((Array.isArray(saved?.hidden) ? saved.hidden : []).filter(id => IDS.includes(id as ColumnId)))
  for (const c of COLUMNS) {
    if (order.includes(c.id)) continue
    order.push(c.id)
    if (c.defaultHidden) hidden.add(c.id)
  }
  return { order, hidden: [...hidden] }
}

export const visibleColumns = (cfg: ColumnConfig): ColumnId[] => cfg.order.filter(id => !cfg.hidden.includes(id))

/** Colonne nascoste, in ordine alfabetico (come nel sito vecchio). */
export const hiddenColumns = (cfg: ColumnConfig): ColumnId[] =>
  cfg.order.filter(id => cfg.hidden.includes(id)).sort((a, b) => label(a).localeCompare(label(b), 'it'))
const label = (id: ColumnId) => COLUMNS.find(c => c.id === id)?.label ?? id

/** Nuovo ordine delle colonne visibili (da sinistra a destra); le nascoste restano in coda. */
export function setVisibleOrder(cfg: ColumnConfig, visible: ColumnId[]): ColumnConfig {
  const vis = visible.filter((id, i, a) => cfg.order.includes(id) && !cfg.hidden.includes(id) && a.indexOf(id) === i)
  const rest = cfg.order.filter(id => !vis.includes(id))
  return { ...cfg, order: [...vis, ...rest] }
}

/**
 * Sposta una colonna visibile di un posto (−1 = a sinistra, +1 = a destra) fra quelle visibili:
 * le colonne nascoste non contano, così ogni spostamento si vede subito nella tabella.
 */
export function moveColumn(cfg: ColumnConfig, id: ColumnId, delta: -1 | 1): ColumnConfig {
  const vis = visibleColumns(cfg)
  const i = vis.indexOf(id)
  const j = i + delta
  if (i < 0 || j < 0 || j >= vis.length) return cfg
  ;[vis[i], vis[j]] = [vis[j]!, vis[i]!]
  return setVisibleOrder(cfg, vis)
}

/** Toglie una colonna dalla tabella. */
export function hideColumn(cfg: ColumnConfig, id: ColumnId): ColumnConfig {
  return cfg.hidden.includes(id) ? cfg : { ...cfg, hidden: [...cfg.hidden, id] }
}

/** Rimette una colonna nella tabella, in fondo a destra. */
export function showColumn(cfg: ColumnConfig, id: ColumnId): ColumnConfig {
  if (!cfg.hidden.includes(id)) return cfg
  const next = { ...cfg, hidden: cfg.hidden.filter(h => h !== id) }
  return setVisibleOrder(next, [...visibleColumns(cfg), id])
}

/** Colonne iniziali (per «Ripristina»). */
export const defaultColumns = (): ColumnConfig => reconcileColumns(null)

// ── Numeri di una riga ─────────────────────────────

export interface RowFigures {
  /** Variazione di oggi in euro (positiva = guadagno anche per gli short). */
  dayEur: number | null
  /** Parte del risultato dovuta al cambio: risultato fiscale (cambi storici) meno risultato al cambio di oggi. */
  fxEffectEur: number | null
  /** Imposta se si vendesse oggi solo questo titolo (sul guadagno fiscale, aliquota del tipo), e risultato netto. */
  taxEur: number | null
  unrealizedNetEur: number | null
  /** Realizzato del titolo al netto dell'imposta calcolata dal cassetto, e l'imposta. */
  realizedNetEur: number
  realizedTaxEur: number
  /** Dividendi incassati dal titolo (lordo meno ritenuta), se noti. */
  dividendsEur: number | null
  /** Primo movimento e, per le posizioni chiuse, ultimo movimento. */
  openedOn: string | null
  closedOn: string | null
  commissionsEur: number
  pmcEur: number
  prevClose: number | null
}

export function rowFigures(
  r: PositionRow,
  asset: RawAsset | undefined,
  pos: PositionResult | undefined,
  lines: FiscalLine[],
  prevClose: number | null,
  dividendsEur: number | null = null,
): RowFigures {
  let dayEur: number | null = null
  if (r.valueEur !== null && r.dayChangePct !== null && r.qty !== 0) {
    const size = Math.abs(r.valueEur)
    const yesterday = size / (1 + (r.isShort ? -r.dayChangePct : r.dayChangePct) / 100)
    dayEur = r.isShort ? yesterday - size : size - yesterday
  }
  let fxEffectEur: number | null = null
  if (r.currency !== 'EUR' && r.valueEur !== null && r.unrealizedEur !== null && r.costTodayFxEur !== null && r.qty !== 0) {
    const market = Math.abs(r.valueEur)
    const todayFxGain = r.isShort ? r.costTodayFxEur - market : market - r.costTodayFxEur
    fxEffectEur = r.unrealizedEur - todayFxGain
  }
  const taxEur = r.unrealizedEur === null ? null : Math.max(0, r.unrealizedEur) * taxRateFor(asset?.tipoAsset)
  const ownTax = lines.filter(l => l.assetId === r.assetId && l.side !== 'manuale').reduce((s, l) => s + l.taxEur, 0)
  const dates = (asset?.transactions ?? []).map(t => t.date).filter(Boolean).sort()
  return {
    dayEur,
    fxEffectEur,
    taxEur,
    unrealizedNetEur: r.unrealizedEur === null || taxEur === null ? null : r.unrealizedEur - taxEur,
    realizedNetEur: r.realizedEur - ownTax,
    realizedTaxEur: ownTax,
    dividendsEur,
    openedOn: dates[0] ?? null,
    closedOn: Math.abs(r.qty) < EPS && dates.length ? dates[dates.length - 1]! : null,
    commissionsEur: pos?.commissionsEur ?? 0,
    pmcEur: pos?.pmcEur ?? 0,
    prevClose,
  }
}

// ── Gruppi ─────────────────────────────────────────

export type GroupId = 'active' | 'short' | 'closed' | 'empty' | 'transferred'
export const GROUP_LABEL: Record<GroupId, string> = {
  active: 'Titoli attivi',
  short: 'Short',
  closed: 'Chiuse',
  empty: 'Vuote',
  transferred: 'Trasferiti',
}
/** Aperti di partenza: attivi e short. Gli altri si aprono a richiesta. */
export const GROUPS_OPEN_BY_DEFAULT: GroupId[] = ['active', 'short']

const EPS = 1e-5
const transferredOut = (a: RawAsset | undefined) =>
  (a?.transactions ?? []).filter(t => t.type === 'transfer' && !(t as { sourcePortfolioId?: string }).sourcePortfolioId).reduce((s, t) => s + (Number(t.qty) || 0), 0)

/** Come il vecchio `groupedSortedIds`: un titolo trasferito in parte compare sia negli attivi sia nei trasferiti. */
export function groupRows(rows: PositionRow[], assets: Record<string, RawAsset>): Record<GroupId, PositionRow[]> {
  const g: Record<GroupId, PositionRow[]> = { active: [], short: [], closed: [], empty: [], transferred: [] }
  for (const r of rows) {
    const a = assets[r.assetId]
    const out = transferredOut(a)
    if (!(a?.transactions ?? []).length) g.empty.push(r)
    else if (out > 0 && Math.abs(r.qty) < EPS) g.transferred.push(r)
    else if (out > 0 && r.qty >= EPS) {
      g.active.push(r)
      g.transferred.push(r)
    } else if (r.qty <= -EPS) g.short.push(r)
    else if (Math.abs(r.qty) < EPS) g.closed.push(r)
    else g.active.push(r)
  }
  return g
}

// ── Ordinamento ────────────────────────────────────

export type SortKey = 'name' | ColumnId
export interface SortState {
  key: SortKey
  dir: 'asc' | 'desc'
}

export function sortValue(r: PositionRow, f: RowFigures, key: SortKey, weightBaseEur: number): number | string | null {
  switch (key) {
    case 'name': return r.symbol
    case 'qty': return Math.abs(r.qty)
    case 'pmc': return r.pmcNative
    case 'price': return r.price
    case 'prevClose': return f.prevClose
    case 'day': return r.dayChangePct
    case 'cost': return r.costEur
    case 'value': return r.valueEur === null ? null : Math.abs(r.valueEur)
    case 'weightCost': return weightBaseEur > 0 ? r.costEur / weightBaseEur : null
    case 'weightValue': return r.valueEur === null ? null : Math.abs(r.valueEur)
    case 'unrealized': return r.unrealizedEur
    case 'unrealizedNet': return f.unrealizedNetEur
    case 'realized': return r.realizedEur
    case 'realizedNet': return f.realizedNetEur
    case 'pmcEur': return f.pmcEur
    case 'commissions': return f.commissionsEur
    case 'realizedTax': return f.realizedTaxEur
    case 'dividends': return f.dividendsEur
    case 'openedOn': return f.openedOn
    case 'closedOn': return f.closedOn
  }
}

/** Ordina; i valori mancanti vanno sempre in fondo. Testi con l'ordine alfabetico italiano. */
export function sortRows<T extends { r: PositionRow; f: RowFigures }>(items: T[], s: SortState, weightBaseEur = 0): T[] {
  const sign = s.dir === 'asc' ? 1 : -1
  return [...items].sort((a, b) => {
    const va = sortValue(a.r, a.f, s.key, weightBaseEur)
    const vb = sortValue(b.r, b.f, s.key, weightBaseEur)
    if (va === null && vb === null) return 0
    if (va === null) return 1
    if (vb === null) return -1
    if (typeof va === 'string' || typeof vb === 'string') return sign * String(va).localeCompare(String(vb), 'it', { sensitivity: 'base' })
    return sign * (va - vb)
  })
}

// ── Pallino dei dividendi (come dividendoDot nel sito vecchio) ──────────

/** Il sito vecchio stimava il pagamento 21 giorni dopo lo stacco. */
export const PAY_DELAY_DAYS = 21

export interface DividendDot {
  /** Verde: dividendi già pagati (stacco + 21 giorni passati). */
  paid: boolean
  /** Arancione: staccato (si ha diritto) ma non ancora accreditato. */
  pending: boolean
}

const addDays = (iso: string, n: number) => {
  const d = new Date(iso + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Dividendi Yahoo del titolo e quantità posseduta al giorno prima dello stacco. */
export function dividendDot(divs: { exDate: string }[], qtyAtExDate: (exDate: string) => number, today: string): DividendDot {
  let paid = false
  let pending = false
  for (const d of divs) {
    if (d.exDate > today || !(qtyAtExDate(d.exDate) > 0)) continue
    if (addDays(d.exDate, PAY_DELAY_DAYS) <= today) paid = true
    else pending = true
  }
  return { paid, pending }
}

// ── Azioni sulla riga (come "Trading tools" nel sito vecchio) ───────────

export type RowAction = 'history' | 'dividends' | 'buy' | 'sell' | 'short' | 'cover' | 'sim' | 'transfer' | 'delete'
export const ROW_ACTION_LABEL: Record<RowAction, string> = {
  history: 'Storico',
  dividends: 'Dividendi',
  buy: 'Compra',
  sell: 'Vendi',
  short: 'Short',
  cover: 'Chiudi short',
  sim: 'Simula',
  transfer: 'Trasferisci',
  delete: 'Elimina',
}

/** Pulsanti di una riga secondo il gruppo: aperto long, short, chiuso o vuoto. I trasferiti hanno solo lo storico. */
export function rowActions(group: GroupId, qty: number): RowAction[] {
  if (group === 'transferred') return ['history']
  if (group === 'empty') return ['buy', 'short', 'delete']
  if (qty <= -EPS) return ['history', 'cover', 'delete']
  if (qty >= EPS) return ['history', 'buy', 'sell', 'sim', 'transfer', 'delete']
  return ['history', 'buy', 'short', 'sim', 'delete']
}

// ── Ricerca per nome ───────────────────────────────

/** Testo senza maiuscole, accenti e spazi in più, per confrontare quello che si digita con i nomi. */
const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/**
 * Il titolo corrisponde a quello che si sta digitando? Si cerca nel simbolo (GOOGL, RACE.MI), nel nome
 * (Alphabet) e nell'ISIN. Più parole devono esserci tutte ("tesla usd" non serve, "alpha" sì).
 * Ricerca vuota: tutti i titoli.
 */
export function matchesSearch(r: PositionRow, asset: (RawAsset & { isin?: string }) | undefined, query: string): boolean {
  const words = plain(query).split(' ').filter(Boolean)
  if (!words.length) return true
  const text = plain([r.symbol, asset?.ticker, asset?.nome, asset?.isin].filter(Boolean).join(' '))
  return words.every(w => text.includes(w))
}
