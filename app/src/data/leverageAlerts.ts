import { onValue, ref, update } from '../lib/vault'
import { useCallback, useEffect, useState } from 'react'
import { useUser } from '../auth/context'
import { db } from '../lib/firebase'
import type { LeverageAlertSettings } from '../domain/leverageAlerts'

/** Notifiche della leva (users/{uid}/settings/leverageAlerts): le legge il Worker ibkr-sync ogni ora. */
export function useLeverageAlerts(): [LeverageAlertSettings, (patch: LeverageAlertSettings) => Promise<void>] {
  const { user } = useUser()
  const path = `users/${user.uid}/settings/leverageAlerts`
  const [value, setValue] = useState<LeverageAlertSettings>({})
  useEffect(() => onValue(ref(db, path), snap => setValue((snap.val() as LeverageAlertSettings | null) ?? {}), () => setValue({})), [path])
  const save = useCallback((patch: LeverageAlertSettings) => update(ref(db, path), patch as Record<string, unknown>), [path])
  return [value, save]
}

/** Percentuale valida per l'avviso di margin call: da 1 a 90. */
export function parseCallPct(text: string): number | null {
  const v = parseFloat(text.replace(',', '.').replace('%', ''))
  return Number.isFinite(v) && v >= 1 && v <= 90 ? v : null
}
