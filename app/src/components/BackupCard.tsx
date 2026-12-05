// Impostazioni (solo amministratore): esito della copia di sicurezza notturna del database.
import { useEffect, useState } from 'react'
import { backupStatus, driveStatus, type BackupState } from '../domain/backupStatus'
import { db } from '../lib/firebase'
import { onValue, ref } from '../lib/vault'

export function BackupCard() {
  const [state, setState] = useState<BackupState | null | undefined>(undefined)
  useEffect(() => onValue(ref(db, 'backup_state'), snap => setState((snap.val() as BackupState | null) ?? null), () => setState(null)), [])
  if (state === undefined) return null
  const lines = [backupStatus(state), driveStatus(state)]
  return (
    <div className={`card${lines.every(s => s.tone === 'ok') ? '' : ' warn'}`}>
      <h2>Copia di sicurezza</h2>
      {lines.map(s => (
        <p key={s.text} className={s.tone === 'bad' ? 'down' : undefined}>
          {s.tone === 'ok' ? '✓ ' : '⚠ '}
          {s.text}
        </p>
      ))}
      <p className="muted small">
        Ogni notte una copia dei tuoi dati su Cloudflare e il primo del mese una copia cifrata sul tuo Google Drive (si apre con la chiave salvata nel
        password manager). I dati degli amici non sono nelle copie. Se una copia non riesce arriva una notifica sul telefono.
      </p>
    </div>
  )
}
