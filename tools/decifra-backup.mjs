// Apre una copia mensile cifrata scaricata da Google Drive (cartella «Gruzzolo - copie di sicurezza»).
// Uso: node tools/decifra-backup.mjs <gruzzolo-AAAA-MM.grz> [uscita.json]
// La chiave si legge da .backup/backup-key.txt (la stessa del secret BACKUP_KEY del Worker ibkr-sync).
// Senza uscita scrive .backup/<nome>.json. Il risultato ha la forma { admins, notice, users: { <uid>: … } }.
import fs from 'node:fs'
import path from 'node:path'
import { webcrypto as crypto } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { pathToFileURL } from 'node:url'

export async function decryptBackup(data, keyB64) {
  if (Buffer.from(data.subarray(0, 4)).toString() !== 'GRZ1') throw new Error('Non è una copia di Gruzzolo (manca GRZ1)')
  const key = await crypto.subtle.importKey('raw', Buffer.from(keyB64.trim(), 'base64'), 'AES-GCM', false, ['decrypt'])
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(4, 16) }, key, data.subarray(16))
  return gunzipSync(Buffer.from(plain))
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const [input, output] = process.argv.slice(2)
  if (!input) throw new Error('Uso: node tools/decifra-backup.mjs <file.grz> [uscita.json]')
  const keyB64 = fs.readFileSync(path.resolve('.backup/backup-key.txt'), 'utf8')
  const json = await decryptBackup(new Uint8Array(fs.readFileSync(input)), keyB64)
  const out = output ?? path.resolve('.backup', path.basename(input).replace(/\.grz$/, '') + '.json')
  fs.writeFileSync(out, json)
  console.log(`Copia aperta: ${out} (${json.length} byte)`)
}
