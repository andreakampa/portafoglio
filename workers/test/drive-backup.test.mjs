// Copia mensile cifrata su Google Drive: cifratura che si riapre con tools/decifra-backup.mjs, caricamento e pulizia.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { afterEach, describe, it } from 'node:test'
import { DRIVE_KEEP, encryptBackup, uploadMonthly } from '../ibkr-sync/src/drive.js'
import { runBackup } from '../ibkr-sync/src/worker.js'
import { decryptBackup } from '../../tools/decifra-backup.mjs'

const realFetch = globalThis.fetch
const KEY = randomBytes(32).toString('base64')
const enc = s => new TextEncoder().encode(s)

describe('copia cifrata su Drive', () => {
  afterEach(() => { globalThis.fetch = realFetch })

  it('cifra e si riapre con la stessa chiave, non con un\'altra', async () => {
    const data = await encryptBackup(enc('{"users":{"u1":{"x":1}}}'), KEY)
    assert.equal(Buffer.from(data.subarray(0, 4)).toString(), 'GRZ1')
    assert.ok(!Buffer.from(data).toString('latin1').includes('users'))
    assert.equal((await decryptBackup(data, KEY)).toString(), '{"users":{"u1":{"x":1}}}')
    await assert.rejects(decryptBackup(data, randomBytes(32).toString('base64')))
  })

  it('carica nella cartella e tiene solo le ultime copie', async () => {
    const calls = []
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url); const m = init.method ?? 'GET'
      calls.push(`${m} ${u.split('?')[0]}`)
      if (u.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 'at' })
      assert.equal(init.headers.Authorization, 'Bearer at')
      if (m === 'GET' && u.includes('mimeType')) return Response.json({ files: [{ id: 'F' }] })
      if (m === 'POST' && u.includes('/upload/')) {
        assert.match(init.headers['Content-Type'], /^multipart\/related; boundary=/)
        assert.ok(Buffer.from(init.body).toString('latin1').includes('"parents":["F"]'))
        return Response.json({ id: 'NEW' })
      }
      if (m === 'GET') return Response.json({ files: Array.from({ length: DRIVE_KEEP + 2 }, (_, i) => ({ id: `f${i}` })) })
      if (m === 'DELETE') return new Response(null, { status: 204 })
      throw new Error(`inatteso ${m} ${u}`)
    }
    const env = { BACKUP_KEY: KEY, GDRIVE_CLIENT_ID: 'c', GDRIVE_CLIENT_SECRET: 's', GDRIVE_REFRESH_TOKEN: 'r' }
    const r = await uploadMonthly(env, 'gruzzolo-2027-01.grz', enc('{}'))
    assert.equal(r.removed, 2)
    assert.deepEqual(calls.filter(c => c.startsWith('DELETE')), [
      `DELETE https://www.googleapis.com/drive/v3/files/f${DRIVE_KEEP}`,
      `DELETE https://www.googleapis.com/drive/v3/files/f${DRIVE_KEEP + 1}`,
    ])
  })

  it('il primo del mese runBackup carica su Drive; un errore di Drive non annulla la copia in KV', async () => {
    const puts = []
    globalThis.fetch = async (url, init = {}) => {
      const u = String(url)
      if (u.startsWith('http://db.test/')) {
        if (['PUT', 'PATCH'].includes(init.method ?? 'GET')) { puts.push(JSON.parse(init.body)); return new Response('{}') }
        if (u.includes('/admins.json')) return Response.json({ u1: true })
        if (u.includes('/users/u1.json')) return Response.json({ x: 1 })
        return new Response('null')
      }
      return new Response('no', { status: 401 }) // Google rifiuta
    }
    const store = new Map()
    const kv = { async put(k, v) { store.set(k, v) } }
    const env = { EMULATOR: '1', DB_URL: 'http://db.test', BACKUPS: kv, BACKUP_KEY: KEY, GDRIVE_CLIENT_ID: 'c', GDRIVE_CLIENT_SECRET: 's', GDRIVE_REFRESH_TOKEN: 'r' }
    const r = await runBackup(env, new Date('2027-01-01T02:30:00Z'))
    assert.equal(r.ok, true)
    assert.equal(store.size, 2)
    assert.equal(r.drive.ok, false)
    assert.match(r.drive.error, /401/)
    assert.equal(puts.at(-1).drive.ok, false)
  })
})
