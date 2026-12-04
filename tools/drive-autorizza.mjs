// Autorizza una volta sola la copia mensile cifrata su Google Drive (Worker ibkr-sync, src/drive.js).
// Uso, dal PC di Andrea, nella radice del repository:  node tools/drive-autorizza.mjs
// Serve .backup/drive-oauth-client.json: il client OAuth «App desktop» del progetto Google calcolo-pmc
// (Google Cloud → API e servizi → Credenziali → scarica JSON), con l'API Google Drive attivata.
//
// Cosa fa:
//  1. apre il browser sulla pagina di Google: Andrea sceglie l'account e preme «Consenti» (permesso drive.file:
//     l'app vede solo i file che crea lei, non il resto del Drive);
//  2. crea la chiave di cifratura .backup/backup-key.txt se non c'è (da conservare: senza, le copie non si aprono);
//  3. carica come secret del Worker (via stdin, mai a schermo) GDRIVE_CLIENT_ID, GDRIVE_CLIENT_SECRET,
//     GDRIVE_REFRESH_TOKEN e BACKUP_KEY;
//  4. prova subito: carica su Drive l'ultimo .backup/database-*.json cifrato e lo riapre per controllo.
import { execFileSync, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { uploadMonthly } from '../workers/ibkr-sync/src/drive.js'

const DIR = path.resolve('.backup')
const win = process.platform === 'win32'
const clientFile = path.join(DIR, 'drive-oauth-client.json')
if (!fs.existsSync(clientFile)) throw new Error(`Manca ${clientFile} (client OAuth «App desktop» di Google Cloud)`)
const conf = JSON.parse(fs.readFileSync(clientFile, 'utf8'))
const { client_id, client_secret } = conf.installed ?? conf.web ?? conf

// 1. Consenso nel browser, risposta su un indirizzo locale.
const { code, redirect } = await new Promise((resolve, reject) => {
  const state = randomBytes(16).toString('hex')
  let redirect = ''
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname !== '/') { res.writeHead(404).end(); return }
    const ok = url.searchParams.get('state') === state && url.searchParams.get('code')
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(ok ? '<h2>Fatto, puoi chiudere questa pagina.</h2>' : '<h2>Autorizzazione non riuscita.</h2>')
    server.close()
    ok ? resolve({ code: url.searchParams.get('code'), redirect }) : reject(new Error(url.searchParams.get('error') ?? 'risposta non valida'))
  })
  server.listen(0, '127.0.0.1', () => {
    redirect = `http://127.0.0.1:${server.address().port}`
    const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    auth.search = new URLSearchParams({
      client_id, redirect_uri: redirect, response_type: 'code', state,
      scope: 'https://www.googleapis.com/auth/drive.file', access_type: 'offline', prompt: 'consent',
    }).toString()
    console.log('Si apre il browser: scegli il tuo account Google e premi «Consenti».')
    console.log(`Se non si apre, copia questo indirizzo nel browser:\n${auth}`)
    if (win) spawn('cmd', ['/c', 'start', '""', auth.toString().replace(/&/g, '^&')], { detached: true })
    else spawn('xdg-open', [auth.toString()], { detached: true }).on('error', () => {})
  })
})

const tok = await fetch('https://oauth2.googleapis.com/token', {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ code, client_id, client_secret, redirect_uri: redirect, grant_type: 'authorization_code' }),
}).then(r => r.json())
if (!tok.refresh_token) throw new Error(`Google non ha dato l'autorizzazione permanente: ${tok.error ?? 'refresh_token mancante'}`)

// 2. Chiave di cifratura.
const keyFile = path.join(DIR, 'backup-key.txt')
if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, randomBytes(32).toString('base64'))
const BACKUP_KEY = fs.readFileSync(keyFile, 'utf8').trim()

// 3. Secret del Worker, passati via stdin.
const secrets = { GDRIVE_CLIENT_ID: client_id, GDRIVE_CLIENT_SECRET: client_secret, GDRIVE_REFRESH_TOKEN: tok.refresh_token, BACKUP_KEY }
for (const [name, value] of Object.entries(secrets)) {
  execFileSync(win ? 'npx.cmd' : 'npx', ['wrangler@4', 'secret', 'put', name, '-c', 'workers/ibkr-sync/wrangler.jsonc'], {
    input: value, stdio: ['pipe', 'ignore', 'inherit'], shell: win,
  })
  console.log(`Secret ${name} caricato sul Worker ibkr-sync.`)
}

// 4. Prova: carica l'ultimo backup locale e lo riapre.
const last = fs.readdirSync(DIR).filter(f => /^database-\d{8}-\d{6}\.json$/.test(f)).sort().at(-1)
if (!last) { console.log('Nessun backup locale per la prova (lancia node tools/backup.mjs e riprova).'); process.exit(0) }
const bytes = new Uint8Array(fs.readFileSync(path.join(DIR, last)))
const parsed = JSON.parse(Buffer.from(bytes).toString('utf8'))
if (parsed.members || Object.keys(parsed.users ?? {}).some(uid => parsed.admins?.[uid] !== true)) {
  console.log(`${last} contiene anche dati degli amici: lancia node tools/backup.mjs e poi di nuovo questo comando.`)
  process.exit(1)
}
const up = await uploadMonthly({ ...secrets }, `gruzzolo-prova-${last.slice(9, 17)}.grz`, bytes)
console.log(`Prova riuscita: caricato «${up.name}» (${up.bytes} byte cifrati) nella cartella «Gruzzolo - copie di sicurezza» del tuo Drive.`)
