// Logo del titolo: lo scarica il nostro Worker (finance-proxy, /logo) dalle fonti pubbliche, così il browser non
// contatta siti terzi e l'indirizzo IP di chi usa Gruzzolo non arriva a loro. Se il logo non c'è (o offline),
// un quadratino con le iniziali.
import { useState } from 'react'
import { PROXY } from '../lib/proxy'

const COLORS = ['#2a7f5e', '#1a6fa0', '#7b4fa0', '#a05c1a', '#1a8a6a', '#6a3fa0', '#a03a3a', '#2a5fa0']
const baseOf = (symbol: string) => symbol.split('.')[0]!.split('-')[0]!.toUpperCase()
// Il simbolo finisce in un indirizzo: si codifica, così caratteri come / ? # non cambiano la richiesta.
export const logoUrl = (symbol: string, base = PROXY) => `${base}/logo?s=${encodeURIComponent(symbol)}`

export function TickerLogo({ symbol }: { symbol: string }) {
  const b = baseOf(symbol)
  const [failed, setFailed] = useState(false)
  if (!b || failed || !/^[A-Z0-9]{1,6}$/.test(b)) {
    return (
      <span className="ticker-logo ticker-logo-letters" style={{ background: COLORS[(b.charCodeAt(0) || 0) % COLORS.length] }} aria-hidden="true">
        {b.slice(0, 3)}
      </span>
    )
  }
  return <img className="ticker-logo" src={logoUrl(b)} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
}
