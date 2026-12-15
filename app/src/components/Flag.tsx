import type { ReactNode } from 'react'
import type { FlagCode } from '../domain/market'

// Bandiere semplificate in SVG (30×20): le emoji delle bandiere su Windows si vedono come lettere («JP», «US»).
const FLAG_NAME: Record<FlagCode, string> = { US: 'Stati Uniti', JP: 'Giappone', HK: 'Hong Kong', CN: 'Cina', KR: 'Corea del Sud' }

const usStripes = [0, 2, 4, 6, 8, 10, 12].map(i => <rect key={i} y={(i * 20) / 13} width="30" height={20 / 13} fill="#b22234" />)
const usStars = [[2, 2], [5, 2], [8, 2], [11, 2], [3.5, 4.5], [6.5, 4.5], [9.5, 4.5], [2, 7], [5, 7], [8, 7], [11, 7], [3.5, 9.5], [6.5, 9.5], [9.5, 9.5]].map(([x, y]) => (
  <circle key={`${x}-${y}`} cx={x} cy={y} r=".6" fill="#fff" />
))
const krBars = (
  [[4, 3, -33.7], [26, 3, 33.7], [4, 17, 33.7], [26, 17, -33.7]] as const
).map(([x, y, a]) => (
  <g key={`${x}-${y}`} transform={`translate(${x},${y}) rotate(${a})`}>
    <rect x="-2.5" y="-2" width="5" height=".9" />
    <rect x="-2.5" y="-.45" width="5" height=".9" />
    <rect x="-2.5" y="1.1" width="5" height=".9" />
  </g>
))

const SHAPES: Record<FlagCode, ReactNode> = {
  US: (
    <>
      <rect width="30" height="20" fill="#fff" />
      {usStripes}
      <rect width="13" height={(20 / 13) * 7} fill="#3c3b6e" />
      {usStars}
    </>
  ),
  JP: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <circle cx="15" cy="10" r="6" fill="#bc002d" />
    </>
  ),
  CN: (
    <>
      <rect width="30" height="20" fill="#de2910" />
      <g fill="#ffde00">
        <polygon points="5,2 6.2,5.6 10,5.6 6.9,7.8 8.1,11.4 5,9.2 1.9,11.4 3.1,7.8 0,5.6 3.8,5.6" transform="translate(.5,1)" />
        {[[10, 2], [12, 4], [12, 7], [10, 9]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r=".9" />)}
      </g>
    </>
  ),
  HK: (
    <>
      <rect width="30" height="20" fill="#de2910" />
      <g fill="#fff" transform="translate(15,10)">
        {[0, 72, 144, 216, 288].map(a => <ellipse key={a} cx="0" cy="-3.3" rx="1.9" ry="3.3" transform={`rotate(${a})`} />)}
      </g>
      <circle cx="15" cy="10" r=".7" fill="#de2910" />
    </>
  ),
  KR: (
    <>
      <rect width="30" height="20" fill="#fff" />
      <g transform="translate(15,10) rotate(33.7)">
        <path d="M-5,0 A5,5 0 0 1 5,0 Z" fill="#cd2e3a" />
        <path d="M-5,0 A5,5 0 0 0 5,0 Z" fill="#0047a0" />
        <circle cx="-2.5" cy="0" r="2.5" fill="#cd2e3a" />
        <circle cx="2.5" cy="0" r="2.5" fill="#0047a0" />
      </g>
      <g fill="#000">{krBars}</g>
    </>
  ),
}

/** Piccola bandiera accanto al nome di un indice: a colpo d'occhio si vede di che paese è la borsa. */
export function Flag({ code }: { code: FlagCode }) {
  return (
    <svg className="flag" viewBox="0 0 30 20" role="img" aria-label={FLAG_NAME[code]}>
      <title>{FLAG_NAME[code]}</title>
      {SHAPES[code]}
    </svg>
  )
}
