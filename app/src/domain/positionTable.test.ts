import { describe, expect, it } from 'vitest'
import type { FiscalLine } from './engine/fiscal.ts'
import type { PositionResult } from './engine/positions.ts'
import type { RawAsset } from './engine/types.ts'
import type { PositionRow } from './engine/valuation.ts'
import { COLUMNS, dividendDot, groupRows, defaultColumns, hiddenColumns, hideColumn, matchesSearch, moveColumn, reconcileColumns, rowActions, rowFigures, setVisibleOrder, showColumn, sortRows, visibleColumns } from './positionTable.ts'
import type { ColumnId } from './positionTable.ts'

const row = (p: Partial<PositionRow>): PositionRow => ({
  assetId: 'a', symbol: 'A', currency: 'USD', qty: 10, isShort: false, pmcNative: 10, costEur: 100, costTodayFxEur: 90, price: 12,
  valueEur: 110, unrealizedEur: 10, unrealizedPct: 10, dayChangePct: 10, realizedEur: 0, ...p,
})

describe('colonne', () => {
  it('di partenza: le colonne di dettaglio sono nascoste', () => {
    const cfg = reconcileColumns(null)
    expect(cfg.order).toHaveLength(COLUMNS.length)
    expect(visibleColumns(cfg)).toEqual(['pmc', 'price', 'day', 'value', 'weightValue', 'unrealized'])
  })
  it('config salvata: tiene ordine e scelte, toglie colonne sconosciute, aggiunge le nuove nascoste', () => {
    const cfg = reconcileColumns({ order: ['value', 'pmc', 'vecchia' as never, 'value'], hidden: ['pmc'] })
    expect(cfg.order.slice(0, 2)).toEqual(['value', 'pmc'])
    expect(cfg.order).toHaveLength(COLUMNS.length)
    expect(cfg.hidden).toContain('pmc')
    expect(cfg.hidden).toContain('commissions')
    expect(cfg.hidden).not.toContain('price')
  })
  it('sposta fra le colonne visibili, saltando le nascoste', () => {
    const cfg = { order: ['pmc', 'qty', 'price', 'value'] as ColumnId[], hidden: ['qty'] as ColumnId[] }
    // Prima PMC ↔ Quantità (nascosta): non si vedeva nessun cambiamento. Ora PMC passa dopo Prezzo.
    expect(visibleColumns(moveColumn(cfg, 'pmc', 1))).toEqual(['price', 'pmc', 'value'])
    expect(visibleColumns(moveColumn(cfg, 'value', -1))).toEqual(['pmc', 'value', 'price'])
    expect(moveColumn(cfg, 'pmc', -1)).toBe(cfg)
    expect(moveColumn(cfg, 'value', 1)).toBe(cfg)
  })
  it('trascinando: nuovo ordine delle visibili, nascoste in coda', () => {
    const cfg = { order: ['pmc', 'qty', 'price', 'value'] as ColumnId[], hidden: ['qty'] as ColumnId[] }
    const next = setVisibleOrder(cfg, ['value', 'pmc', 'price'])
    expect(next.order).toEqual(['value', 'pmc', 'price', 'qty'])
    expect(next.hidden).toEqual(['qty'])
  })
  it('togli e aggiungi: la colonna aggiunta va in fondo a destra', () => {
    const cfg = { order: ['qty', 'pmc', 'price'] as ColumnId[], hidden: ['qty'] as ColumnId[] }
    expect(visibleColumns(showColumn(cfg, 'qty'))).toEqual(['pmc', 'price', 'qty'])
    expect(visibleColumns(hideColumn(cfg, 'pmc'))).toEqual(['price'])
    expect(showColumn(cfg, 'pmc')).toBe(cfg)
  })
  it('nascoste in ordine alfabetico e ripristino', () => {
    const cfg = { order: ['pmc', 'value', 'commissions', 'cost'] as ColumnId[], hidden: ['value', 'commissions', 'cost'] as ColumnId[] }
    expect(hiddenColumns(cfg)).toEqual(['commissions', 'cost', 'value'])
    expect(defaultColumns()).toEqual(reconcileColumns(null))
  })
})

describe('rowFigures', () => {
  const lines = [{ assetId: 'a', taxEur: 5 } as FiscalLine, { assetId: 'b', taxEur: 99 } as FiscalLine]
  it('oggi in euro, effetto cambio, imposta della riga, realizzato netto', () => {
    const f = rowFigures(row({ realizedEur: 30 }), { tipoAsset: 'stock' }, { commissionsEur: 3, pmcEur: 9 } as PositionResult, lines, 11)
    expect(f.dayEur).toBeCloseTo(10) // 110 oggi, 100 ieri
    // risultato fiscale 10, al cambio di oggi 110-90 = 20 → il cambio ha tolto 10
    expect(f.fxEffectEur).toBeCloseTo(-10)
    expect(f.taxEur).toBeCloseTo(2.6)
    expect(f.unrealizedNetEur).toBeCloseTo(7.4)
    expect(f.realizedNetEur).toBe(25)
    expect(f.commissionsEur).toBe(3)
    expect(f.prevClose).toBe(11)
  })
  it('titolo in euro: niente effetto cambio; in perdita: niente imposta; titoli di Stato 12,5%', () => {
    expect(rowFigures(row({ currency: 'EUR' }), undefined, undefined, [], null).fxEffectEur).toBeNull()
    expect(rowFigures(row({ unrealizedEur: -5 }), undefined, undefined, [], null).taxEur).toBe(0)
    expect(rowFigures(row({}), { tipoAsset: 'bond' }, undefined, [], null).taxEur).toBeCloseTo(1.25)
  })
  it('short: guadagno se il prezzo scende', () => {
    // vale 90 oggi, ieri 100 (dayChangePct +10 = guadagno per lo short)
    const f = rowFigures(row({ qty: -5, isShort: true, valueEur: -90, dayChangePct: 10 }), undefined, undefined, [], null)
    expect(f.dayEur).toBeCloseTo(10)
  })
})

describe('gruppi', () => {
  const tx = (type: string, qty = 1, extra = {}) => ({ type, qty, date: '2026-01-01', price: 1, ...extra })
  const assets: Record<string, RawAsset> = {
    a: { transactions: [tx('buy')] } as RawAsset,
    s: { transactions: [tx('short_sell')] } as RawAsset,
    c: { transactions: [tx('buy'), tx('sell')] } as RawAsset,
    e: { transactions: [] } as RawAsset,
    t: { transactions: [tx('buy', 2), tx('transfer', 2)] } as RawAsset,
    p: { transactions: [tx('buy', 3), tx('transfer', 1)] } as RawAsset,
    i: { transactions: [tx('transfer', 2, { sourcePortfolioId: 'x' })] } as RawAsset,
  }
  it('come il sito vecchio: parziali in attivi e trasferiti, entrate da trasferimento negli attivi', () => {
    const g = groupRows(
      [row({ assetId: 'a' }), row({ assetId: 's', qty: -1, isShort: true }), row({ assetId: 'c', qty: 0 }), row({ assetId: 'e', qty: 0 }),
        row({ assetId: 't', qty: 0 }), row({ assetId: 'p', qty: 2 }), row({ assetId: 'i', qty: 2 })],
      assets,
    )
    const ids = (k: keyof typeof g) => g[k].map(r => r.assetId)
    expect(ids('active')).toEqual(['a', 'p', 'i'])
    expect(ids('short')).toEqual(['s'])
    expect(ids('closed')).toEqual(['c'])
    expect(ids('empty')).toEqual(['e'])
    expect(ids('transferred')).toEqual(['t', 'p'])
  })
})

describe('ordinamento', () => {
  const items = [
    { r: row({ assetId: 'x', symbol: 'Zeta', unrealizedEur: 5 }), f: {} as never },
    { r: row({ assetId: 'y', symbol: 'alfa', unrealizedEur: null }), f: {} as never },
    { r: row({ assetId: 'z', symbol: 'Beta', unrealizedEur: -3 }), f: {} as never },
  ]
  it('numeri in su e in giù, valori mancanti sempre in fondo', () => {
    expect(sortRows(items, { key: 'unrealized', dir: 'desc' }).map(i => i.r.assetId)).toEqual(['x', 'z', 'y'])
    expect(sortRows(items, { key: 'unrealized', dir: 'asc' }).map(i => i.r.assetId)).toEqual(['z', 'x', 'y'])
  })
  it('nomi senza badare alle maiuscole', () => {
    expect(sortRows(items, { key: 'name', dir: 'asc' }).map(i => i.r.symbol)).toEqual(['alfa', 'Beta', 'Zeta'])
  })
})

describe('pallino dividendi', () => {
  const divs = [{ exDate: '2026-01-10' }, { exDate: '2026-11-10' }, { exDate: '2026-12-10' }]
  it('pagato dopo 21 giorni dallo stacco, maturato prima, futuro ignorato', () => {
    expect(dividendDot(divs, () => 10, '2026-11-20')).toEqual({ paid: true, pending: true })
    expect(dividendDot(divs, () => 10, '2026-12-05')).toEqual({ paid: true, pending: false })
    expect(dividendDot(divs.slice(1), () => 10, '2026-11-20')).toEqual({ paid: false, pending: true })
  })
  it('senza azioni allo stacco: niente pallino', () => {
    expect(dividendDot(divs, () => 0, '2026-11-20')).toEqual({ paid: false, pending: false })
    expect(dividendDot(divs, d => (d === '2026-11-10' ? 5 : 0), '2026-11-20')).toEqual({ paid: false, pending: true })
  })
})

describe('azioni sulla riga', () => {
  it('come il sito vecchio: long, short, chiuso, trasferito', () => {
    expect(rowActions('active', 10)).toEqual(['history', 'buy', 'sell', 'sim', 'transfer', 'delete'])
    expect(rowActions('short', -5)).toEqual(['history', 'cover', 'delete'])
    expect(rowActions('closed', 0)).toEqual(['history', 'buy', 'short', 'sim', 'delete'])
    expect(rowActions('empty', 0)).toEqual(['buy', 'short', 'delete'])
    expect(rowActions('transferred', 0)).toEqual(['history'])
    // trasferito in parte: nel gruppo attivi ha le azioni, nei trasferiti solo lo storico
    expect(rowActions('transferred', 3)).toEqual(['history'])
  })
})

describe('posizioni chiuse', () => {
  it('date di apertura e chiusura, tasse sul realizzato (senza minus a mano) e dividendi', () => {
    const asset = { tipoAsset: 'stock', transactions: [{ date: '2026-03-01', type: 'sell' }, { date: '2025-01-10', type: 'buy' }] } as RawAsset
    const lines = [{ assetId: 'a', taxEur: 7, side: 'long' } as FiscalLine, { assetId: 'a', taxEur: 3, side: 'manuale' } as FiscalLine]
    const closed = rowFigures(row({ qty: 0, realizedEur: 50 }), asset, undefined, lines, null, 12.5)
    expect(closed).toMatchObject({ openedOn: '2025-01-10', closedOn: '2026-03-01', realizedTaxEur: 7, realizedNetEur: 43, dividendsEur: 12.5 })
    const open = rowFigures(row({ qty: 5 }), asset, undefined, [], null)
    expect(open.closedOn).toBeNull()
    expect(open.dividendsEur).toBeNull()
  })
})

describe('ricerca per nome', () => {
  const r = row({ symbol: 'RACE.MI' })
  const a = { nome: 'Ferrari N.V.', ticker: 'RACE.MI', isin: 'NL0011585146' }
  it('vuota: tutti', () => {
    expect(matchesSearch(r, a, '')).toBe(true)
    expect(matchesSearch(r, a, '   ')).toBe(true)
  })
  it('mentre si digita: bastano le prime lettere, maiuscole o minuscole', () => {
    expect(matchesSearch(r, a, 'r')).toBe(true)
    expect(matchesSearch(r, a, 'ra')).toBe(true)
    expect(matchesSearch(r, a, 'race')).toBe(true)
    expect(matchesSearch(r, a, 'rx')).toBe(false)
  })
  it('anche per nome, pezzo di nome, ISIN, senza badare agli accenti', () => {
    expect(matchesSearch(r, a, 'ferr')).toBe(true)
    expect(matchesSearch(r, a, 'NL00115')).toBe(true)
    expect(matchesSearch(row({ symbol: 'X' }), { nome: 'Société Générale' }, 'societe gen')).toBe(true)
  })
  it('più parole: devono esserci tutte', () => {
    expect(matchesSearch(r, a, 'ferrari mi')).toBe(true)
    expect(matchesSearch(r, a, 'ferrari googl')).toBe(false)
  })
  it('senza dati del titolo: cerca nel simbolo', () => {
    expect(matchesSearch(row({ symbol: 'GOOGL' }), undefined, 'goo')).toBe(true)
    expect(matchesSearch(row({ symbol: 'GOOGL' }), undefined, 'amz')).toBe(false)
  })
})
