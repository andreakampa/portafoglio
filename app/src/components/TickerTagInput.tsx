// Titoli come etichette (chip): scrivi le iniziali, scegli dai suggerimenti di Yahoo (qualsiasi titolo, non solo i posseduti)
// oppure premi Invio/virgola per aggiungere quello scritto. × o Backspace a casella vuota per toglierne uno.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { parseSearch, searchUrl, type TickerHit } from '../domain/tickerSearch'
import { parseTickers } from '../domain/notes'
import { proxiedJson } from '../lib/proxy'
import { TickerLogo } from './TickerLogo'

export function TickerTagInput({ value, onChange, label = 'Titoli collegati' }: { value: string[]; onChange: (v: string[]) => void; label?: string }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<{ q: string; list: TickerHit[]; error?: boolean } | null>(null)
  const [active, setActive] = useState(0)
  const [open, setOpen] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const listId = useId()

  useEffect(() => {
    const text = q.trim()
    if (!text) return
    let alive = true
    const timer = setTimeout(() => {
      proxiedJson<unknown>(searchUrl(text), 6000)
        .then(raw => alive && setHits({ q: text, list: parseSearch(raw) }))
        .catch(() => alive && setHits({ q: text, list: [], error: true }))
    }, 250)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [q])

  const text = q.trim()
  const shown = open && text && hits?.q === text ? hits.list.filter(h => !value.includes(h.ticker.toUpperCase())) : null
  const loading = open && !!text && hits?.q !== text

  function add(raw: string) {
    const next = parseTickers([...value, raw].join(' '))
    if (next.length !== value.length) onChange(next)
    setQ('')
    setHits(null)
    setActive(0)
  }
  const remove = (t: string) => onChange(value.filter(x => x !== t))

  function onKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' && shown?.length) {
      e.preventDefault()
      setActive(a => (a + 1) % shown.length)
    } else if (e.key === 'ArrowUp' && shown?.length) {
      e.preventDefault()
      setActive(a => (a - 1 + shown.length) % shown.length)
    } else if (e.key === 'Enter' || e.key === ',' || e.key === ';' || (e.key === ' ' && text)) {
      if (!text) return
      e.preventDefault()
      add(e.key === 'Enter' && shown?.length ? shown[Math.min(active, shown.length - 1)]!.ticker : text)
    } else if (e.key === 'Backspace' && !q && value.length) {
      remove(value[value.length - 1]!)
    } else if (e.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div className="ticker-tags-field">
      <label htmlFor={listId + 'in'}>{label}</label>
      <div className="ticker-tags" onClick={() => inputRef.current?.focus()}>
        {value.map(t => (
          <span key={t} className="ticker-chip">
            <TickerLogo symbol={t} />
            {t}
            <button type="button" aria-label={`Togli ${t}`} onClick={e => { e.stopPropagation(); remove(t) }}>×</button>
          </span>
        ))}
        <input
          id={listId + 'in'}
          ref={inputRef}
          value={q}
          onChange={e => { setQ(e.target.value); setActive(0); setOpen(true) }}
          onKeyDown={onKey}
          onFocus={() => setOpen(true)}
          onBlur={() => { if (text) add(text); setOpen(false) }}
          placeholder={value.length ? 'Aggiungi…' : 'Scrivi le iniziali, es. NVDA o Ferrari'}
          autoCapitalize="characters"
          autoComplete="off"
          role="combobox"
          aria-expanded={!!shown}
          aria-controls={listId}
        />
      </div>
      {open && text && (
        <ul className="ticker-hits ticker-tags-hits" id={listId} role="listbox" aria-label="Suggerimenti">
          {shown?.map((h, i) => (
            <li key={h.ticker}>
              <button
                type="button"
                role="option"
                aria-selected={i === active}
                className={i === active ? 'active' : ''}
                onMouseDown={e => e.preventDefault()}
                onClick={() => add(h.ticker)}
              >
                <TickerLogo symbol={h.ticker} />
                <span className="ticker-hit-main">
                  <b>{h.ticker}</b> <span className="muted">{h.name}</span>
                </span>
                <small className="muted">{[h.typeLabel, h.exchange, h.currency].filter(Boolean).join(' · ')}</small>
              </button>
            </li>
          ))}
          {loading && <li className="muted small">Cerco…</li>}
          {shown && !shown.length && (
            <li className="muted small">{hits?.error ? 'Ricerca non riuscita: premi Invio per aggiungere ' : 'Nessun suggerimento: premi Invio per aggiungere '}<b>{text.toUpperCase()}</b>.</li>
          )}
        </ul>
      )}
    </div>
  )
}
