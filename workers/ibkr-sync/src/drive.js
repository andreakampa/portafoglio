// Copia mensile cifrata su Google Drive (fuori da Cloudflare), decisa da Andrea il 04/12/2026.
// Il primo del mese, dopo la copia in KV, il file viene compresso, cifrato (AES-256-GCM) e caricato
// nella cartella «Gruzzolo - copie di sicurezza» del Drive di Andrea. Restano le ultime 12 copie.
// Contiene solo i dati dell'amministratore, come la copia in KV (mai gli amici).
//
// Secret (impostati da tools/drive-autorizza.mjs, mai nel repository):
//   BACKUP_KEY            chiave AES di 32 byte in base64 (copia sul PC in .backup/backup-key.txt)
//   GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET, GDRIVE_REFRESH_TOKEN   autorizzazione OAuth (permesso drive.file:
//                         l'app vede e tocca solo i file che ha creato lei)
// Per leggere una copia: node tools/decifra-backup.mjs <file.grz>

export const DRIVE_FOLDER = 'Gruzzolo - copie di sicurezza'
export const DRIVE_KEEP = 12
const MAGIC = 'GRZ1' // formato: "GRZ1" + iv (12 byte) + dati gzip cifrati con AES-GCM

const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0))

async function gzip(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** Comprime e cifra; restituisce "GRZ1" + iv + testo cifrato. */
export async function encryptBackup(bytes, keyB64) {
  const raw = b64(keyB64)
  if (raw.length !== 32) throw new Error('BACKUP_KEY deve essere di 32 byte in base64')
  const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt'])
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await gzip(bytes)))
  const out = new Uint8Array(4 + 12 + ct.length)
  out.set(new TextEncoder().encode(MAGIC), 0)
  out.set(iv, 4)
  out.set(ct, 16)
  return out
}

async function driveToken(env) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GDRIVE_CLIENT_ID,
      client_secret: env.GDRIVE_CLIENT_SECRET,
      refresh_token: env.GDRIVE_REFRESH_TOKEN,
      grant_type: 'refresh_token',
    }),
  })
  if (!r.ok) throw new Error(`Autorizzazione Google Drive: HTTP ${r.status} (forse va rifatta con tools/drive-autorizza.mjs)`)
  return (await r.json()).access_token
}

async function api(token, url, init = {}) {
  const r = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } })
  if (!r.ok) throw new Error(`Google Drive: HTTP ${r.status}`)
  return r.status === 204 ? null : r.json()
}

const FILES = 'https://www.googleapis.com/drive/v3/files'

async function folderId(token) {
  const q = `name = '${DRIVE_FOLDER}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`
  const found = await api(token, `${FILES}?q=${encodeURIComponent(q)}&fields=files(id)&spaces=drive`)
  if (found.files?.length) return found.files[0].id
  const made = await api(token, FILES, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: DRIVE_FOLDER, mimeType: 'application/vnd.google-apps.folder' }),
  })
  return made.id
}

/** Carica la copia cifrata su Drive e tiene solo le ultime DRIVE_KEEP. */
export async function uploadMonthly(env, name, bytes) {
  const data = await encryptBackup(bytes, env.BACKUP_KEY)
  const token = await driveToken(env)
  const parent = await folderId(token)
  const boundary = `gruzzolo${crypto.randomUUID()}`
  const meta = JSON.stringify({ name, parents: [parent], mimeType: 'application/octet-stream' })
  const enc = new TextEncoder()
  const head = enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/octet-stream\r\n\r\n`)
  const tail = enc.encode(`\r\n--${boundary}--`)
  const body = new Uint8Array(head.length + data.length + tail.length)
  body.set(head, 0)
  body.set(data, head.length)
  body.set(tail, head.length + data.length)
  const file = await api(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id', {
    method: 'POST',
    headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
    body,
  })
  const q = `'${parent}' in parents and trashed = false`
  const list = await api(token, `${FILES}?q=${encodeURIComponent(q)}&orderBy=createdTime desc&fields=files(id,name)&pageSize=100`)
  const old = (list.files ?? []).slice(DRIVE_KEEP)
  for (const f of old) await api(token, `${FILES}/${f.id}`, { method: 'DELETE' })
  return { id: file.id, name, bytes: data.length, removed: old.length }
}
