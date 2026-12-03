// Esito della copia di sicurezza notturna del database (scritto dal Worker ibkr-sync in backup_state).
// Funzione pura: dice all'amministratore se l'ultima copia è andata bene e se è recente.

export interface BackupState {
  ok?: boolean
  at?: string
  bytes?: number
  keys?: string[]
  error?: string
}

export interface BackupStatus {
  tone: 'ok' | 'warn' | 'bad'
  text: string
}

const MB = 1024 * 1024
const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('it-IT', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' })

/** Più di 30 ore senza una copia riuscita = qualcosa non va (il Worker gira ogni notte alle 02:30 UTC). */
export function backupStatus(state: BackupState | null | undefined, now = new Date()): BackupStatus {
  if (!state?.at) return { tone: 'warn', text: 'Nessuna copia ancora: la prima arriva la notte dopo la pubblicazione del Worker.' }
  const when = fmtDate(state.at)
  if (state.ok === false) return { tone: 'bad', text: `L'ultima copia (${when}) non è riuscita: ${state.error ?? 'errore sconosciuto'}.` }
  const size = state.bytes != null ? ` (${(state.bytes / MB).toLocaleString('it-IT', { maximumFractionDigits: 1 })} MB)` : ''
  const hours = (now.getTime() - new Date(state.at).getTime()) / 3600000
  if (hours > 30) return { tone: 'warn', text: `Ultima copia riuscita il ${when}${size}: da allora nessuna nuova copia.` }
  return { tone: 'ok', text: `Ultima copia riuscita il ${when}${size}. Si tengono le ultime 31 notti e il primo di ogni mese per 400 giorni.` }
}
