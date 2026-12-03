import { useEffect, useRef, useState } from 'react'
import { moveKey } from '../domain/watchlist'
import { defaultColumns, hiddenColumns, hideColumn, moveColumn, setVisibleOrder, showColumn, visibleColumns, type ColumnConfig, type ColumnId } from '../domain/positionTable'

/**
 * Pannello «⚙ Colonne» della tabella Posizioni, come nel sito vecchio ma in orizzontale:
 * in alto le colonne in tabella, da sinistra a destra e numerate come nell'intestazione, da trascinare
 * (col mouse basta trascinare; col dito si tiene premuto un attimo); ✕ toglie. Sotto le altre colonne, «+» aggiunge in fondo.
 * Da tastiera: frecce ← → sulla colonna per spostarla, Canc per toglierla.
 */
export function ColumnPicker({ cfg, labels, onChange }: {
  cfg: ColumnConfig
  labels: Record<ColumnId, string>
  onChange: (cfg: ColumnConfig) => void
}) {
  const visible = visibleColumns(cfg)
  const [preview, setPreview] = useState<ColumnId[] | null>(null)
  const [dragId, setDragId] = useState<ColumnId | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const st = useRef<{ id: ColumnId; x: number; y: number; pointer: number; dragging: boolean; moved: boolean; timer?: number } | null>(null)

  // Mentre si trascina col dito, la pagina non deve scorrere.
  useEffect(() => {
    const el = box.current
    if (!el) return
    const stop = (e: TouchEvent) => {
      if (st.current?.dragging) e.preventDefault()
    }
    el.addEventListener('touchmove', stop, { passive: false })
    return () => el.removeEventListener('touchmove', stop)
  }, [])

  const start = (id: ColumnId, pointer: number) => {
    const s = st.current
    if (!s) return
    s.dragging = true
    setDragId(id)
    setPreview(visible)
    box.current?.querySelector<HTMLElement>(`[data-col="${id}"]`)?.setPointerCapture(pointer)
    navigator.vibrate?.(15)
  }

  const end = (commit: boolean) => {
    const s = st.current
    if (s?.timer) clearTimeout(s.timer)
    if (s?.dragging && commit && preview && preview.join() !== visible.join()) onChange(setVisibleOrder(cfg, preview))
    st.current = null
    setDragId(null)
    setPreview(null)
  }

  const shown = preview ?? visible
  const hidden = hiddenColumns(cfg)
  const isDefault = JSON.stringify(visible) === JSON.stringify(visibleColumns(defaultColumns()))

  return (
    <div className="card col-settings">
      <h3>Colonne in tabella · da sinistra a destra</h3>
      <p className="muted small">Trascina una colonna per spostarla (col dito: tieni premuto e trascina). ✕ la toglie dalla tabella.</p>
      <div ref={box} className={`col-chips${dragId ? ' dragging' : ''}`} aria-label="Colonne in tabella">
        <span className="col-chip fixed" title="La colonna Titolo resta sempre la prima">🔒 Titolo</span>
        <span className="col-arrow" aria-hidden="true">→</span>
        {shown.map((id, i) => (
          <span
            key={id}
            data-col={id}
            tabIndex={0}
            role="button"
            aria-label={`${i + 1}ª colonna: ${labels[id]}. Frecce sinistra e destra per spostarla, Canc per toglierla`}
            className={`col-chip${dragId === id ? ' drag-ghost' : ''}`}
            onKeyDown={e => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                e.preventDefault()
                onChange(moveColumn(cfg, id, e.key === 'ArrowLeft' ? -1 : 1))
              } else if (e.key === 'Delete' || e.key === 'Backspace') {
                e.preventDefault()
                onChange(hideColumn(cfg, id))
              }
            }}
            onContextMenu={e => st.current && e.preventDefault()}
            onPointerDown={e => {
              if (e.button !== 0 || (e.target as HTMLElement).closest('.col-x')) return
              st.current = { id, x: e.clientX, y: e.clientY, pointer: e.pointerId, dragging: false, moved: false }
              if (e.pointerType !== 'mouse') {
                const { pointerId } = e
                st.current.timer = window.setTimeout(() => st.current && !st.current.moved && start(id, pointerId), 400)
              }
            }}
            onPointerMove={e => {
              const s = st.current
              if (!s || s.pointer !== e.pointerId) return
              if (!s.dragging) {
                if (Math.hypot(e.clientX - s.x, e.clientY - s.y) <= 6) return
                if (e.pointerType === 'mouse') start(s.id, e.pointerId)
                else s.moved = true // il dito si è mosso prima della pressione lunga: è uno scorrimento
                return
              }
              const over = document
                .elementsFromPoint(e.clientX, e.clientY)
                .map(el => (el as HTMLElement).closest<HTMLElement>('.col-chips [data-col]'))
                .find(el => el && el.dataset.col !== s.id)
              const target = over?.dataset.col as ColumnId | undefined
              if (!target) return
              setPreview(p => {
                const cur = p ?? visible
                return moveKey(cur, s.id, cur.indexOf(target)) as ColumnId[]
              })
            }}
            onPointerUp={() => end(true)}
            onPointerCancel={() => end(false)}
          >
            <span className="col-handle" aria-hidden="true">⠿</span>
            <span className="col-num" aria-hidden="true">{i + 1}</span>
            {labels[id]}
            <button type="button" className="col-x" title={`Togli ${labels[id]}`} aria-label={`Togli ${labels[id]}`} onClick={() => onChange(hideColumn(cfg, id))}>✕</button>
          </span>
        ))}
      </div>

      {hidden.length > 0 && (
        <>
          <hr className="col-sep" />
          <h3>Altre colonne disponibili</h3>
          <p className="muted small">Tocca per aggiungerla in fondo alla tabella.</p>
          <div className="col-chips">
            {hidden.map(id => (
              <button key={id} type="button" className="col-chip add" onClick={() => onChange(showColumn(cfg, id))}>
                <b aria-hidden="true">+</b> {labels[id]}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="col-foot">
        <span className="muted small">Vale su tutti i dispositivi.</span>
        {!isDefault && (
          <button type="button" className="linklike" onClick={() => onChange(defaultColumns())}>↺ Ripristina colonne iniziali</button>
        )}
      </div>
    </div>
  )
}
