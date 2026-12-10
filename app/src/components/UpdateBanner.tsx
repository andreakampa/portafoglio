import { useSyncExternalStore } from 'react'
import { applyUpdate, isUpdateReady, subscribeUpdate } from '../lib/swUpdate'

/** Banner in alto quando è pronta una versione nuova ma ricaricare da soli farebbe perdere qualcosa. */
export function UpdateBanner() {
  const ready = useSyncExternalStore(subscribeUpdate, isUpdateReady)
  if (!ready) return null
  return (
    <div className="update-banner" role="status" aria-live="polite">
      <span>È pronta una nuova versione</span>
      <span aria-hidden="true">·</span>
      <button type="button" onClick={applyUpdate}>Aggiorna</button>
    </div>
  )
}
