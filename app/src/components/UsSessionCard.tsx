import { useEffect, useState } from 'react'
import { SESSION_LABEL, closedReason, formatCountdown, nextSessionChange, sessionSegments, usSession, type UsSession } from '../domain/usSession'

const hm = (d: Date) => d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })
const ORDER: UsSession[] = ['night', 'pre', 'regular', 'post', 'pause']
const NOW_TEXT: Record<UsSession, string> = {
  night: 'Sessione notturna', pre: 'Pre-market', regular: 'Seduta aperta', post: 'After-market', pause: 'Pausa', closed: 'Borsa chiusa',
}

/** In quale fase di negoziazione sono le borse USA adesso (23 ore su 5 dal 6/12/2026), con la giornata in ora locale. */
export function UsSessionCard() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30 * 1000)
    return () => clearInterval(t)
  }, [])
  const session = usSession(now)
  const next = nextSessionChange(now)
  const reason = closedReason(now)
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const dayMs = 24 * 3600 * 1000
  const segs = sessionSegments(midnight)
  const nowPct = ((now.getTime() - midnight.getTime()) / dayMs) * 100

  // Legenda: orari di ogni fase oggi; una fase spezzata dalla mezzanotte (es. after-market 22:00–02:00) va unita.
  const legend = ORDER.flatMap(s => {
    const parts = segs.filter(x => x.session === s)
    if (!parts.length) return []
    const wraps = parts.length > 1 && parts[0]!.start.getTime() === midnight.getTime() && parts.at(-1)!.end.getTime() === midnight.getTime() + dayMs
    const from = wraps ? parts.at(-1)!.start : parts[0]!.start
    const to = wraps ? parts[0]!.end : parts.at(-1)!.end
    return [{ s, text: `${hm(from)}–${hm(to)}` }]
  })

  return (
    <div className="card us-session">
      <div className="chart-head">
        <h2>Borsa USA</h2>
        <span className={`session-pill session-${session}`}>
          <span className="session-dot" aria-hidden="true" /> {NOW_TEXT[session]}
        </span>
      </div>
      <p className="small session-next">
        {next && (
          <>
            {session === 'closed' ? `${reason ? `Chiusa per ${reason}: riapre` : 'Riapre'} ` : `Poi ${SESSION_LABEL[next.session].toLowerCase()} `}
            {next.at.toDateString() !== now.toDateString() && `${next.at.toLocaleDateString('it-IT', { weekday: 'long' })} `}
            alle <b>{hm(next.at)}</b>
            {session === 'closed' && ` (${NOW_TEXT[next.session].toLowerCase()})`}
            <span className="muted"> · tra {formatCountdown(next.at.getTime() - now.getTime())}</span>
          </>
        )}
      </p>
      <div className="session-bar" role="img" aria-label={`Oggi: ${legend.map(l => `${SESSION_LABEL[l.s]} ${l.text}`).join(', ')}`}>
        {segs.map(x => (
          <span
            key={x.start.getTime()}
            className={`session-seg session-${x.session}`}
            style={{ left: `${((x.start.getTime() - midnight.getTime()) / dayMs) * 100}%`, width: `${((x.end.getTime() - x.start.getTime()) / dayMs) * 100}%` }}
            title={`${SESSION_LABEL[x.session]} ${hm(x.start)}–${hm(x.end)}`}
          />
        ))}
        <span className="session-now" style={{ left: `${nowPct}%` }} aria-hidden="true" />
      </div>
      <div className="session-ticks" aria-hidden="true"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>
      {legend.length > 0 && (
        <ul className="session-legend small">
          {legend.map(l => (
            <li key={l.s} className={l.s === session ? 'on' : ''}>
              <span className={`session-dot session-${l.s}`} aria-hidden="true" /> {SESSION_LABEL[l.s]} <span className="muted">{l.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

