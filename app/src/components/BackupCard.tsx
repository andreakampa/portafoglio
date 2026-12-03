// Impostazioni (solo amministratore): esito della copia di sicurezza notturna del database.
import { useEffect, useState } from 'react'
import { backupStatus, type BackupState } from '../domain/backupStatus'
import { db } from '../lib/firebase'
import { onValue, ref } from '../lib/vault'

export function BackupCard() {
  const [state, setState] = useState<BackupState | null | undefined>(undefined)
  useEffect(() => onValue(ref(db, 'backup_state'), snap => setState((snap.val() as BackupState | null) ?? null), () => setState(null)), [])
  if (state === undefined) return null
  const s = backupStatus(state)
  return (
    <div className={`card${s.tone === 'ok' ? '' : ' warn'}`}>
      <h2>Copia di sicurezza</h2>
      <p className={s.tone === 'bad' ? 'down' : undefined}>
        {s.tone === 'ok' ? '✓ ' : '⚠ '}
        {s.text}
      </p>
      <p className="muted small">Ogni notte una copia di tutto il database su Cloudflare. I dati degli amici restano cifrati anche lì.</p>
    </div>
  )
}
