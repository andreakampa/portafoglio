import { onValue, ref } from '../lib/vault'
import { useEffect, useState } from 'react'
import { useUser } from '../auth/context'
import { flexAccessFromDb, type FlexAccess } from '../domain/ibkrFlexAccess'
import { db } from '../lib/firebase'

/** Configurazione dello scarico IBKR (users/{uid}/settings/ibkrFlex, cifrata per gli invitati). `undefined` = sto caricando. */
export function useFlexAccess() {
  const { user } = useUser()
  const [access, setAccess] = useState<FlexAccess | undefined>(undefined)
  useEffect(() => onValue(ref(db, `users/${user.uid}/settings/ibkrFlex`), s => setAccess(flexAccessFromDb(s.val())), () => setAccess({})), [user.uid])
  return access
}

/** Interruttore «scarica ogni mattina» (users/{uid}/settings/ibkrAutoSync, assente = attivo). `null` = sto caricando. */
export function useIbkrAutoSync() {
  const { user } = useUser()
  const [auto, setAuto] = useState<boolean | null>(null)
  useEffect(() => onValue(ref(db, `users/${user.uid}/settings/ibkrAutoSync`), s => setAuto(s.val() !== false), () => setAuto(true)), [user.uid])
  return auto
}
