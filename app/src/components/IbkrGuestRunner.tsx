import { useEffect, useRef, useState } from 'react'
import { useUser } from '../auth/context'
import { runGuestSync } from '../data/ibkrGuestSync'
import { useFlexAccess, useIbkrAutoSync } from '../data/useFlexAccess'
import { useIbkrSync } from '../data/useIbkrSync'
import { autoSyncDue, isConnected } from '../domain/ibkrFlexAccess'
import { syncHeadline, syncStatusFromDb } from '../domain/ibkrSync'
import { toast } from '../lib/toast'
import { localToday } from '../lib/today'

/**
 * Invitati con IBKR collegato: alla prima apertura del giorno (dopo le 7) scarica il report Flex e importa i movimenti.
 * Per Andrea non fa nulla: il suo conto lo scarica il Worker ibkr-sync.
 * Se l'app è aperta su più schede o dispositivi, il blocco del browser e la data dell'ultimo scarico evitano doppioni
 * (in ogni caso l'importazione salta i movimenti già presenti).
 */
export function IbkrGuestRunner() {
  const { user, isAdmin } = useUser()
  const access = useFlexAccess()
  const sync = useIbkrSync()
  const auto = useIbkrAutoSync()
  // Giorno dell'ultimo tentativo in questa sessione; `tick` fa ricontrollare quando l'app torna in primo piano (PWA aperta da giorni).
  const started = useRef('')
  const [tick, setTick] = useState(0)
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible') setTick(t => t + 1) }
    document.addEventListener('visibilitychange', onShow)
    return () => document.removeEventListener('visibilitychange', onShow)
  }, [])

  useEffect(() => {
    if (isAdmin || started.current === localToday() || !access || !isConnected(access) || sync === undefined || auto == null) return
    if (!autoSyncDue({ now: new Date(), auto, lastRun: sync?.lastRun, lastErrorAt: sync?.lastError?.at })) return
    started.current = localToday()
    const run = async () => {
      try {
        const s = await runGuestSync(user.uid, access)
        const st = syncStatusFromDb(s)!
        if (st.added.length || st.cashAdded.length) toast(`IBKR: ${syncHeadline(st)}`)
      } catch {
        // l'errore resta in ibkr_sync/lastError e lo mostra la Panoramica
      }
    }
    const locks = (navigator as Navigator & { locks?: LockManager }).locks
    void (locks ? locks.request(`ibkr-flex-${user.uid}`, { ifAvailable: true }, lock => (lock ? run() : undefined)) : run())
  }, [isAdmin, access, sync, auto, user.uid, tick])

  return null
}
