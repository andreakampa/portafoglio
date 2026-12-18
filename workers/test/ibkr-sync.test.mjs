// ibkr-sync: con l'interruttore dell'app spento non scarica nulla da IBKR e segna la pausa.
// Si lancia con npm run test:workers (insieme agli altri test dei Worker).
import assert from 'node:assert/strict'
import { afterEach, describe, it } from 'node:test'
import { BACKUP_DAILY_TTL, BACKUP_MONTHLY_TTL, backupKeys, checkRequests, runAlerts, runBackup, runLeverage, runTokenReminder, sync } from '../ibkr-sync/src/worker.js'

const env = { EMULATOR: '1', DB_URL: 'http://db.test', UID: 'u1', PORTFOLIO_ID: 'P1', IBKR_TOKEN: 't', IBKR_QUERY_ID: 'q' }
const realFetch = globalThis.fetch

describe('ibkr-sync: interruttore "scarica ogni mattina"', () => {
  afterEach(() => { globalThis.fetch = realFetch })

  it('in pausa: nessuna chiamata a IBKR, scrive lo stato con portfolioId', async () => {
    const calls = []
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url: String(url), method: init.method ?? 'GET', body: init.body })
      if (String(url).includes('/settings/ibkrAutoSync.json')) return new Response('false')
      return new Response('null')
    }
    const r = await sync(env)
    assert.equal(r.paused, true)
    assert.equal(r.portfolioId, 'P1')
    assert.ok(!calls.some(c => c.url.includes('interactivebrokers')), 'non deve chiamare IBKR')
    const put = calls.find(c => c.method === 'PUT')
    assert.equal(put.url, 'http://db.test/users/u1/ibkr_sync.json')
    assert.equal(JSON.parse(put.body).paused, true)
  })

  it('attivo (valore assente): prova a scaricare da IBKR', async () => {
    const calls = []
    globalThis.fetch = async url => {
      calls.push(String(url))
      if (String(url).includes('interactivebrokers')) return new Response('<FlexStatementResponse><Status>Fail</Status><ErrorCode>1020</ErrorCode></FlexStatementResponse>')
      return new Response('null')
    }
    await assert.rejects(sync(env), /IBKR SendRequest/)
    assert.ok(calls.some(u => u.includes('interactivebrokers')))
  })
})

describe('ibkr-sync: avvisi di prezzo per tanti utenti', () => {
  afterEach(() => { globalThis.fetch = realFetch })

  // 30 utenti, ognuno con 5 titoli presi da 60 diversi: senza limiti sarebbero 150 richieste a Yahoo.
  const SYMS = Array.from({ length: 60 }, (_, i) => `S${String(i).padStart(2, '0')}`)
  const users = Object.fromEntries(Array.from({ length: 30 }, (_, u) => [`u${u}`, true]))
  const watchlist = u => Object.fromEntries(Array.from({ length: 5 }, (_, k) => {
    const sym = SYMS[(u * 7 + k * 11) % SYMS.length]
    return [sym.toLowerCase(), { symbol: sym, above: 1_000_000 }]
  }))

  function fakeFetch(db) {
    const calls = []
    globalThis.fetch = async (url, init = {}) => {
      const u = new URL(String(url))
      calls.push({ host: u.host, path: u.pathname, method: init.method ?? 'GET' })
      if (u.host.includes('yahoo')) {
        return new Response(JSON.stringify({ chart: { result: [{ meta: { regularMarketPrice: 10, currency: 'USD' }, indicators: { quote: [{ close: [10] }] } }] } }))
      }
      const p = decodeURIComponent(u.pathname).replace(/\.json$/, '').replace(/^\//, '')
      if (init.method === 'PUT') { db[p] = JSON.parse(init.body); return new Response(init.body) }
      if (p === 'users') return new Response(JSON.stringify(users))
      const m = p.match(/^users\/u(\d+)\/settings\/watchlist$/)
      if (m) return new Response(JSON.stringify(watchlist(Number(m[1]))))
      return new Response(JSON.stringify(db[p] ?? null))
    }
    return calls
  }

  it('resta entro 50 richieste e a turno controlla tutti i titoli', async () => {
    const db = {}
    const seen = new Set()
    for (let run = 0; run < 12; run++) { // 7 titoli a giro: 60 titoli in 9 giri (poco più di 2 ore)
      const calls = fakeFetch(db)
      const r = await runAlerts(env)
      assert.ok(calls.length <= 50, `giro ${run}: ${calls.length} richieste`)
      assert.equal(r.users, 30)
      calls.filter(c => c.host.includes('yahoo')).forEach(c => seen.add(c.path.split('/').pop()))
    }
    const all = new Set(Object.keys(users).flatMap((_, u) => Object.values(watchlist(u)).map(i => i.symbol)))
    assert.deepEqual([...all].filter(s => !seen.has(s)), [], 'ogni titolo controllato almeno una volta')
  })
})

describe('ibkr-sync: copia di sicurezza notturna', () => {
  afterEach(() => { globalThis.fetch = realFetch })

  function fakeKv() {
    const store = new Map()
    return { store, async put(key, value, opts) { store.set(key, { value, opts }) } }
  }

  it('salva in KV solo i dati dell\'amministratore, con scadenza, e scrive l\'esito', async () => {
    const puts = []
    const reads = []
    const db = {
      admins: { u1: true },
      notice: null,
      'users/u1': { x: 1 },
      'users/amico': { segreto: 1 },
      members: { amico: { email: 'amico@example.com' } },
    }
    globalThis.fetch = async (url, init = {}) => {
      if (['PUT', 'PATCH'].includes(init.method ?? 'GET')) { puts.push({ url: String(url), body: JSON.parse(init.body) }); return new Response('{}') }
      const path = String(url).replace('http://db.test/', '').replace(/\.json$/, '')
      reads.push(path)
      return new Response(JSON.stringify(db[path] ?? null))
    }
    const kv = fakeKv()
    const r = await runBackup({ ...env, BACKUPS: kv }, new Date('2026-12-04T02:30:00Z'))
    assert.equal(r.ok, true)
    assert.deepEqual(reads, ['admins', 'users/u1', 'notice'])
    assert.deepEqual([...kv.store.keys()], ['giornaliero/2026-12-04.json'])
    const saved = kv.store.get('giornaliero/2026-12-04.json')
    const copy = JSON.parse(new TextDecoder().decode(saved.value))
    assert.deepEqual(copy, { admins: { u1: true }, notice: null, users: { u1: { x: 1 } } })
    assert.ok(!JSON.stringify(copy).includes('amico'), 'niente dati degli amici')
    assert.equal(saved.opts.expirationTtl, BACKUP_DAILY_TTL)
    assert.equal(puts[0].url, 'http://db.test/backup_state.json')
    assert.equal(puts[0].body.ok, true)
  })

  it('senza amministratori non salva nulla', async () => {
    const puts = []
    globalThis.fetch = async (url, init = {}) => {
      if (['PUT', 'PATCH'].includes(init.method ?? 'GET')) { puts.push(JSON.parse(init.body)); return new Response('{}') }
      return new Response('null')
    }
    const kv = fakeKv()
    await assert.rejects(runBackup({ ...env, BACKUPS: kv }), /Nessun amministratore/)
    assert.equal(kv.store.size, 0)
    assert.equal(puts[0].ok, false)
  })

  it('scrive l\'esito con PATCH, così l\'ultimo esito della copia su Drive resta', async () => {
    const writes = []
    globalThis.fetch = async (url, init = {}) => {
      const m = init.method ?? 'GET'
      if (m !== 'GET') { writes.push({ m, url: String(url), body: JSON.parse(init.body) }); return new Response('{}') }
      if (String(url).endsWith('/admins.json')) return Response.json({ u1: true })
      if (String(url).endsWith('/users/u1.json')) return Response.json({ x: 1 })
      return new Response('null')
    }
    await runBackup({ ...env, BACKUPS: fakeKv() }, new Date('2026-12-05T02:30:00Z'))
    assert.equal(writes[0].m, 'PATCH')
    assert.equal(writes[0].url, 'http://db.test/backup_state.json')
    assert.ok(!('drive' in writes[0].body), 'nei giorni normali non tocca l\'esito di Drive')
    assert.equal(writes[0].body.error, null)
  })

  it('se la copia non riesce prova ad avvisare gli amministratori sul telefono', async () => {
    const reads = []
    globalThis.fetch = async (url, init = {}) => {
      if ((init.method ?? 'GET') !== 'GET') return new Response('{}')
      const u = String(url)
      reads.push(u.replace('http://db.test/', ''))
      if (u.endsWith('/admins.json')) return Response.json({ u1: true })
      if (u.endsWith('/users/u1.json')) return new Response('errore', { status: 500 })
      return new Response('null')
    }
    await assert.rejects(runBackup({ ...env, VAPID_PRIVATE: 'x', BACKUPS: fakeKv() }), /HTTP 500/)
    assert.ok(reads.includes('users/u1/settings/push.json'), 'cerca i dispositivi iscritti alle notifiche')
  })

  it('il primo del mese tiene anche la copia mensile', () => {
    assert.deepEqual(backupKeys(new Date('2027-01-01T02:30:00Z')).map(k => [k.key, k.ttl]), [
      ['giornaliero/2027-01-01.json', BACKUP_DAILY_TTL],
      ['mensile/2027-01.json', BACKUP_MONTHLY_TTL],
    ])
  })

  it('se il database non risponde non salva nulla e registra l\'errore', async () => {
    const puts = []
    globalThis.fetch = async (url, init = {}) => {
      if (['PUT', 'PATCH'].includes(init.method ?? 'GET')) { puts.push(JSON.parse(init.body)); return new Response('{}') }
      return new Response('errore', { status: 503 })
    }
    const kv = fakeKv()
    await assert.rejects(runBackup({ ...env, BACKUPS: kv }), /HTTP 503/)
    assert.equal(kv.store.size, 0)
    assert.equal(puts[0].ok, false)
    assert.match(puts[0].error, /503/)
  })
})

describe('ibkr-sync: notifiche della leva', () => {
  afterEach(() => { globalThis.fetch = realFetch })

  const portfolio = {
    assets: { a: { ticker: 'AAA', valuta: 'USD', tipoAsset: 'stock', transactions: [{ id: '1', date: '2026-01-02', type: 'buy', qty: 100, price: 80, exchangeRate: 1 }] } },
    marginStatus: { date: '2026-12-03', baseCurrency: 'EUR', baseCash: -4000, balances: [{ currency: 'EUR', endingCash: -4000, accrued: 0, ratePct: 5 }] },
  }

  function fakeFetch(db) {
    const writes = []
    globalThis.fetch = async (url, init = {}) => {
      const u = new URL(String(url))
      if (u.host.includes('yahoo')) return new Response(JSON.stringify({ chart: { result: [{ meta: { symbol: 'AAA', regularMarketPrice: 125, currency: 'USD' }, indicators: { quote: [{ close: [125] }] } }] } }))
      if (u.host.includes('er-api')) return new Response(JSON.stringify({ result: 'success', rates: { USD: 1.25 } }))
      const p = decodeURIComponent(u.pathname).replace(/\.json$/, '').replace(/^\//, '')
      if ((init.method ?? 'GET') !== 'GET') { writes.push({ path: p, body: JSON.parse(init.body) }); return new Response('{}') }
      return new Response(JSON.stringify(db[p] ?? null))
    }
    return writes
  }

  it('leva oltre la soglia: salva lo stato con l\'avviso mandato e non lo ripete', async () => {
    const db = { 'users/u1/portfolio_state/portfolios/P1': portfolio, 'users/u1/settings/maxLeverage': 1.5 }
    const writes = fakeFetch(db)
    const r = await runLeverage(env, new Date('2026-12-04T15:00:00Z'))
    // 100 × 125 $ / 1,25 = 10.000 €; patrimonio 6.000 € → 1,67x
    assert.ok(Math.abs(r.leverage - 1.667) < 0.01, JSON.stringify(r))
    assert.deepEqual(r.notices, ['over'])
    const state = writes.find(w => w.path === 'alerts_state/leverage').body
    assert.equal(state.fired.over, true)
    assert.equal(state.prices.AAA.price, 125)

    db['alerts_state/leverage'] = state
    const again = await runLeverage(env, new Date('2026-12-04T16:00:00Z'))
    assert.deepEqual(again.notices, [])
  })

  it('notifiche spente dall\'app: non scarica prezzi', async () => {
    const db = { 'users/u1/portfolio_state/portfolios/P1': portfolio, 'users/u1/settings/maxLeverage': 1.5, 'users/u1/settings/leverageAlerts': { push: false } }
    fakeFetch(db)
    const r = await runLeverage(env)
    assert.equal(r.skipped, 'spento')
    assert.equal(r.refreshed, 0)
  })
})

describe('ibkr-sync: messaggi da «Scrivi ad Andrea»', () => {
  // Database finto: get/put su un oggetto con percorsi come chiavi; notifiche push contate da sendPush finto non serve:
  // senza VAPID_PRIVATE notifyAdmins non manda nulla, qui si controlla solo quando decide di avvisare.
  const fakeDb = (data) => {
    const writes = []
    return {
      writes,
      async get(p) { return data[p] ?? null },
      async put(p, v) { writes.push([p, v]); data[p] = v },
    }
  }

  it('nessun messaggio aperto: una sola lettura, nessuna notifica', async () => {
    const db = fakeDb({ requests: { u1: { r1: { text: 'ciao', at: 5, reply: 'ok' } } } })
    const r = await checkRequests({}, db)
    assert.deepEqual(r, { used: 1, sent: 0, open: 0 })
    assert.equal(db.writes.length, 0)
  })

  it('messaggio nuovo: segna l\'ora dell\'ultimo e al giro dopo non riavvisa', async () => {
    const data = { admins: { a1: true }, requests: { u1: { r1: { text: 'ciao', at: 100 } }, u2: { r2: { text: 'altro', at: 200 } } } }
    const db = fakeDb(data)
    const first = await checkRequests({}, db)
    assert.equal(first.open, 2)
    assert.deepEqual(db.writes, [['requests_state/notified', 200]])
    const again = await checkRequests({}, db)
    assert.equal(db.writes.length, 1, 'nessuna nuova scrittura')
    assert.equal(again.used, 2)
  })

  it('un messaggio arrivato dopo riavvisa', async () => {
    const data = { admins: { a1: true }, 'requests_state/notified': 200, requests: { u1: { r1: { text: 'nuovo', at: 300 } } } }
    const db = fakeDb(data)
    await checkRequests({}, db)
    assert.deepEqual(db.writes, [['requests_state/notified', 300]])
  })
})

describe('ibkr-sync: scadenza del token IBKR', () => {
  afterEach(() => { globalThis.fetch = realFetch })

  function fakeDb(db) {
    const writes = []
    globalThis.fetch = async (url, init = {}) => {
      const p = decodeURIComponent(new URL(String(url)).pathname).replace(/\.json$/, '').replace(/^\//, '')
      if ((init.method ?? 'GET') !== 'GET') { writes.push({ path: p, method: init.method, body: JSON.parse(init.body) }); return new Response('{}') }
      return new Response(JSON.stringify(db[p] ?? null))
    }
    return writes
  }

  it('senza data in app usa IBKR_TOKEN_EXPIRES e la copia in ibkr_sync con PATCH', async () => {
    const writes = fakeDb({})
    const r = await runTokenReminder({ ...env, IBKR_TOKEN_EXPIRES: '2027-12-18' }, new Date('2027-11-18T06:00:00Z'))
    assert.deepEqual({ expires: r.expires, days: r.days }, { expires: '2027-12-18', days: 30 })
    assert.deepEqual(writes, [{ path: 'users/u1/ibkr_sync', method: 'PATCH', body: { tokenExpires: '2027-12-18' } }])
  })

  it('la data scritta in app («Ho rinnovato il token») vince sulla variabile', async () => {
    fakeDb({ 'users/u1/settings/ibkrFlex/tokenExpires': '2028-12-01' })
    const r = await runTokenReminder({ ...env, IBKR_TOKEN_EXPIRES: '2027-12-18' }, new Date('2027-12-18T06:00:00Z'))
    assert.equal(r.expires, '2028-12-01')
  })

  it('nei giorni di avviso prova a mandare la notifica agli amministratori', async () => {
    const db = { admins: { u1: true }, 'users/u1/settings/push': { s1: { endpoint: 'https://push.example/x', keys: {} } } }
    const reads = []
    fakeDb(db)
    const inner = globalThis.fetch
    globalThis.fetch = async (url, init) => { reads.push(String(url)); return inner(url, init) }
    await runTokenReminder({ ...env, IBKR_TOKEN_EXPIRES: '2027-12-18' }, new Date('2027-12-11T06:00:00Z')) // 7 giorni
    assert.ok(reads.some(u => u.includes('/admins.json')))
    reads.length = 0
    await runTokenReminder({ ...env, IBKR_TOKEN_EXPIRES: '2027-12-18' }, new Date('2027-12-10T06:00:00Z')) // 8 giorni: niente
    assert.ok(!reads.some(u => u.includes('/admins.json')))
  })

  it('senza nessuna data non fa nulla', async () => {
    const writes = fakeDb({})
    assert.deepEqual(await runTokenReminder(env), { expires: null })
    assert.equal(writes.length, 0)
  })
})
