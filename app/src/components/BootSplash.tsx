import { useEffect } from 'react'
import { holdBoot, releaseBoot } from '../lib/boot'

/** Al posto di una schermata vuota durante il caricamento: tiene accesa la schermata di avvio (logo e nome). */
export function BootSplash() {
  useEffect(() => {
    holdBoot()
    return releaseBoot
  }, [])
  return <div className="splash" aria-busy="true" />
}
