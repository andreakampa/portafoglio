// Copia di sicurezza locale prima di toccare i dati veri su Firebase.
// Salva solo i dati dell'amministratore (users/<uid admin>) più `admins` e `notice`, come la copia notturna del Worker:
// niente amici invitati, nemmeno `members` (decisione di Andrea del 04/12/2026).
// Uso (dalla radice del repository, firebase già autenticato):  node tools/backup.mjs
// Scrive .backup/database-AAAAMMGG-HHMMSS.json (stessa forma di prima: { admins, notice, users: { <uid>: … } }).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const win = process.platform === 'win32'
function get(dbPath) {
  const out = execFileSync(win ? 'firebase.cmd' : 'firebase', ['database:get', dbPath], {
    encoding: 'utf8', maxBuffer: 200 * 1024 * 1024, shell: win,
  })
  return JSON.parse(out.trim() || 'null')
}

const admins = get('/admins') ?? {}
const uids = Object.keys(admins).filter(uid => admins[uid] === true)
if (!uids.length) throw new Error('Nessun amministratore nel database: copia non fatta')
const users = {}
for (const uid of uids) {
  const u = get(`/users/${uid}`)
  if (!u || typeof u !== 'object') throw new Error('I dati dell\'amministratore sono arrivati vuoti')
  users[uid] = u
}
const backup = { admins, notice: get('/notice'), users }

const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15)
const dir = path.resolve('.backup')
fs.mkdirSync(dir, { recursive: true })
const file = path.join(dir, `database-${stamp}.json`)
fs.writeFileSync(file, JSON.stringify(backup))
console.log(`Copia salvata: ${file} (${fs.statSync(file).size} byte, solo i dati dell'amministratore)`)
