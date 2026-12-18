// ibkr-sync — ogni mattina scarica il report Flex di IBKR e aggiorna il portafoglio su Firebase.
// Ogni 15 minuti controlla anche le soglie di prezzo delle watchlist e manda le notifiche push,
// e avvisa gli amministratori se un invitato ha scritto con «Scrivi ad Andrea» (requests/).
// Ogni notte salva una copia di sicurezza dei dati dell'amministratore in Cloudflare KV (binding BACKUPS).
// Ogni ora nei giorni di borsa ricalcola la leva del conto IBKR e avvisa sul telefono se supera la soglia.
// Nessun indirizzo pubblico: parte solo dal cron di Cloudflare (vedi wrangler.jsonc).
//
// Secret (wrangler secret put …), mai nel repository:
//   FIREBASE_SA     JSON dell'account di servizio Firebase
//   IBKR_TOKEN      token del Flex Web Service
//   IBKR_QUERY_ID   id della Flex Query
//   UID             utente Firebase proprietario del conto IBKR
//   PORTFOLIO_ID    portafoglio IBKR dentro portfolio_state
//   VAPID_PRIVATE   chiave privata VAPID per le notifiche push (la pubblica è in VAPID_PUBLIC)
//   BACKUP_KEY, GDRIVE_*  copia mensile cifrata su Google Drive (facoltativi, vedi src/drive.js)
// Variabili: DB_URL; IBKR_TOKEN_EXPIRES = scadenza del token (YYYY-MM-DD) se in app non ne è stata scritta una; DRY_RUN = "1" per calcolare senza scrivere; EMULATOR = "1" per gli emulatori locali.

import { parseFlex } from '../../../app/src/domain/ibkr/flex.ts'
import { applyFlexOrders } from '../../../app/src/domain/ibkr/sync.ts'
import { alertText, checkAlerts, planQuotes, WORKER_SUBREQUESTS } from '../../../app/src/domain/watchlist.ts'
import { checkLeverage, leverageNow, openSymbols } from '../../../app/src/domain/leverageAlerts.ts'
import { EXPIRY_PUSH_DAYS, daysBetween, expiryText } from '../../../app/src/domain/ibkrFlexAccess.ts'
import { parseYahoo } from '../../../app/src/lib/prices.ts'
import { sendPush } from '../../../app/src/lib/webpush.ts'
import { uploadMonthly } from './drive.js'

const ALERTS_CRON = '*/15 * * * *'
const BACKUP_CRON = '30 2 * * *'
const LEVERAGE_CRON = '0 8-21 * * 1-5'
const MARGIN_URL = '#/margine'
// Indirizzo relativo: il service worker lo apre dentro l'app da cui ci si è iscritti (GitHub Pages o miogruzzolo.pages.dev).
const WATCHLIST_URL = '#/watchlist'

const IBKR = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService'
const RETRIABLE = new Set(['1001', '1004', '1005', '1019', '1021'])
const sleep = ms => new Promise(r => setTimeout(r, ms))
const tag = (xml, name) => (new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1] ?? '').trim()

// ── IBKR ──────────────────────────────────────────────────────────────────────
async function downloadFlex(token, queryId) {
  const call = async (path, q) =>
    (await fetch(`${IBKR}/${path}?${new URLSearchParams({ t: token, q, v: '3' })}`, {
      headers: { 'User-Agent': 'portafoglio-sync/1.0' },
      signal: AbortSignal.timeout(25000),
    })).text()
  const sent = await call('SendRequest', queryId)
  if (tag(sent, 'Status') !== 'Success') throw new Error(`IBKR SendRequest: ${tag(sent, 'ErrorCode')} ${tag(sent, 'ErrorMessage')}`)
  const ref = tag(sent, 'ReferenceCode')
  await sleep(5000)
  for (let i = 0; i < 12; i++) {
    const text = await call('GetStatement', ref)
    if (text.includes('<FlexQueryResponse')) return text
    const code = tag(text, 'ErrorCode')
    if (!RETRIABLE.has(code)) throw new Error(`IBKR GetStatement: ${code} ${tag(text, 'ErrorMessage')}`)
    await sleep(10000)
  }
  throw new Error('IBKR non ha preparato il report in tempo')
}

// ── Firebase (REST con token OAuth dell'account di servizio) ──────────────────
const b64url = buf =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const b64urlJson = obj => b64url(new TextEncoder().encode(JSON.stringify(obj)))

async function accessToken(sa) {
  const now = Math.floor(Date.now() / 1000)
  const claims = {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email',
    aud: sa.token_uri,
    iat: now,
    exp: now + 3600,
  }
  const unsigned = `${b64urlJson({ alg: 'RS256', typ: 'JWT' })}.${b64urlJson(claims)}`
  const pem = sa.private_key.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const der = Uint8Array.from(atob(pem), c => c.charCodeAt(0))
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned))
  const r = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(sig)}` }),
  })
  const j = await r.json()
  if (!j.access_token) throw new Error(`Token Google non ottenuto: ${j.error ?? r.status}`)
  return j.access_token
}

function database(env, token) {
  const base = env.DB_URL.replace(/\/+$/, '')
  const ns = env.DB_NS ? `?ns=${env.DB_NS}` : '' // solo per gli emulatori
  const auth = env.EMULATOR === '1' ? { Authorization: 'Bearer owner' } : { Authorization: `Bearer ${token}` }
  return {
    // Lettura con ETag: la scrittura successiva riesce solo se nel frattempo nessuno ha cambiato i dati.
    async getWithEtag(path) {
      const r = await fetch(`${base}/${path}.json${ns}`, { headers: { ...auth, 'X-Firebase-ETag': 'true' } })
      if (!r.ok) throw new Error(`Lettura ${path}: HTTP ${r.status}`)
      return { etag: r.headers.get('ETag'), data: await r.json() }
    },
    async putIfMatch(path, data, etag) {
      const r = await fetch(`${base}/${path}.json${ns}`, {
        method: 'PUT',
        headers: { ...auth, 'Content-Type': 'application/json', 'if-match': etag },
        body: JSON.stringify(data),
      })
      if (r.status === 412) return false
      if (!r.ok) throw new Error(`Scrittura ${path}: HTTP ${r.status}`)
      return true
    },
    async get(path, query = '') {
      const sep = ns ? '&' : '?'
      const r = await fetch(`${base}/${path}.json${ns}${query ? sep + query : ''}`, { headers: auth })
      if (!r.ok) throw new Error(`Lettura ${path}: HTTP ${r.status}`)
      return r.json()
    },
    async patch(path, data) {
      const r = await fetch(`${base}/${path}.json${ns}`, { method: 'PATCH', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      if (!r.ok) throw new Error(`Scrittura ${path}: HTTP ${r.status}`)
    },
    async del(path) {
      const r = await fetch(`${base}/${path}.json${ns}`, { method: 'DELETE', headers: auth })
      if (!r.ok) throw new Error(`Cancellazione ${path}: HTTP ${r.status}`)
    },
    async put(path, data) {
      const r = await fetch(`${base}/${path}.json${ns}`, { method: 'PUT', headers: { ...auth, 'Content-Type': 'application/json' }, body: JSON.stringify(data) })
      if (!r.ok) throw new Error(`Scrittura ${path}: HTTP ${r.status}`)
    },
  }
}

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10)

// ── Sincronizzazione ─────────────────────────────────────────────────────────
export async function sync(env, { xml } = {}) {
  const sa = env.EMULATOR === '1' ? null : JSON.parse(env.FIREBASE_SA)
  const db = database(env, sa ? await accessToken(sa) : null)
  // Interruttore nell'app (Impostazioni → Portafogli): false = non scaricare nulla da IBKR.
  if (!xml && (await db.get(`users/${env.UID}/settings/ibkrAutoSync`)) === false) {
    const paused = { lastRun: new Date().toISOString(), ok: true, paused: true, portfolioId: env.PORTFOLIO_ID }
    if (env.DRY_RUN !== '1') await db.put(`users/${env.UID}/ibkr_sync`, paused)
    return paused
  }
  const report = parseFlex(xml ?? (await downloadFlex(env.IBKR_TOKEN, env.IBKR_QUERY_ID)))
  const path = `users/${env.UID}/portfolio_state/portfolios/${env.PORTFOLIO_ID}`

  let result
  for (let attempt = 0; attempt < 3; attempt++) {
    const { etag, data } = await db.getWithEtag(path)
    if (!data) throw new Error('Portafoglio IBKR non trovato su Firebase')
    result = applyFlexOrders(data, report.orders, newId, report.cash, report.margin)
    if (!result.changed || env.DRY_RUN === '1') break
    if (await db.putIfMatch(path, result.portfolio, etag)) break
    result = null // qualcuno ha salvato nel frattempo: si rilegge e si riprova
  }
  if (!result) throw new Error('Il portafoglio cambiava continuamente durante la sincronizzazione')

  const summary = {
    lastRun: new Date().toISOString(),
    ok: true,
    portfolioId: env.PORTFOLIO_ID,
    dryRun: env.DRY_RUN === '1',
    reportFrom: report.from,
    reportTo: report.to,
    added: result.added,
    linked: result.linked,
    cashAdded: result.cashAdded,
    review: [...result.review, ...Object.entries(report.unknownCash).map(([t, k]) => `Movimento di cassa non gestito: ${t} (${k})`)],
    skipped: report.skipped.map(s => `${s.date} ${s.symbol} (${s.category})`),
  }
  if (env.DRY_RUN !== '1') await db.put(`users/${env.UID}/ibkr_sync`, summary)
  return summary
}

// ── Scadenza del token IBKR ──────────────────────────────────────────────────
// IBKR non dice quando scade il token: vale la data scritta in app (Impostazioni → Scarico automatico da IBKR,
// users/{UID}/settings/ibkrFlex/tokenExpires), altrimenti la variabile IBKR_TOKEN_EXPIRES.
// Ogni mattina la si copia in ibkr_sync/tokenExpires (per l'avviso in app) e, 30, 14, 7, 3, 1 giorni prima e il giorno stesso,
// arriva una notifica sul telefono degli amministratori.
export async function runTokenReminder(env, now = new Date()) {
  const sa = env.EMULATOR === '1' ? null : JSON.parse(env.FIREBASE_SA)
  const db = database(env, sa ? await accessToken(sa) : null)
  const saved = await db.get(`users/${env.UID}/settings/ibkrFlex/tokenExpires`).catch(() => null)
  const expires = [saved, env.IBKR_TOKEN_EXPIRES].find(d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d))
  if (!expires) return { expires: null }
  const days = daysBetween(now.toISOString().slice(0, 10), expires)
  if (env.DRY_RUN !== '1') await db.patch(`users/${env.UID}/ibkr_sync`, { tokenExpires: expires })
  let sent = 0
  if (EXPIRY_PUSH_DAYS.includes(days)) {
    const level = days < 0 ? 'expired' : 'soon'
    sent = await notifyAdmins(env, db, adminUids(await db.get('admins')), 'Token IBKR in scadenza', `${expiryText({ level, days })} Rinnovalo da Impostazioni.`, 'token-ibkr').catch(() => 0)
  }
  return { expires, days, sent }
}

// ── Copia di sicurezza notturna ──────────────────────────────────────────────
// Solo i dati dell'amministratore (users/<uid admin>) più `admins` e `notice`: niente amici invitati, nemmeno `members`
// (decisione di Andrea del 04/12/2026: un amico cancellato deve sparire davvero; per i suoi dati c'è l'export dall'app).
// Le copie giornaliere si cancellano da sole dopo 31 giorni; quella del primo del mese resta 400 giorni.
// I dati non vengono letti né interpretati (il piano gratuito dà pochi millisecondi di calcolo): si uniscono come testo.
const DAY = 86400
export const BACKUP_DAILY_TTL = 31 * DAY
export const BACKUP_MONTHLY_TTL = 400 * DAY
const KV_MAX_BYTES = 25 * 1024 * 1024

/** Nomi delle copie da salvare per quel giorno (UTC): sempre la giornaliera, il primo del mese anche la mensile. */
export function backupKeys(now = new Date()) {
  const day = now.toISOString().slice(0, 10)
  const keys = [{ key: `giornaliero/${day}.json`, ttl: BACKUP_DAILY_TTL }]
  if (day.endsWith('-01')) keys.push({ key: `mensile/${day.slice(0, 7)}.json`, ttl: BACKUP_MONTHLY_TTL })
  return keys
}

const SETTINGS_URL = '#/impostazioni'

/** Notifica push agli amministratori (best effort: un errore qui non cambia l'esito della copia). */
async function notifyAdmins(env, db, uids, title, body, tag = 'copia-sicurezza') {
  const vapid = { publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE, subject: 'https://miogruzzolo.pages.dev/' }
  if (!vapid.privateKey) return 0
  let sent = 0
  for (const uid of uids) {
    const subs = Object.values((await db.get(`users/${uid}/settings/push`).catch(() => null)) ?? {})
    for (const sub of subs) {
      if (!sub?.endpoint) continue
      const status = await sendPush(sub, { title, body, tag, url: SETTINGS_URL }, vapid).catch(() => 0)
      if (status >= 200 && status < 300) sent++
    }
  }
  return sent
}

const adminUids = admins => Object.keys(admins ?? {}).filter(uid => admins[uid] === true && /^[A-Za-z0-9_-]{1,128}$/.test(uid))

/**
 * Messaggi nuovi da «Scrivi ad Andrea» (requests/{uid}/{id}): una notifica agli amministratori, senza il testo
 * (resta nell'app). In requests_state/notified (leggibile solo dal Worker) l'ora dell'ultimo messaggio già segnalato.
 * Restituisce quante richieste ha usato, per restare nel limite del giro.
 */
export async function checkRequests(env, db) {
  let used = 1
  let latest = 0
  let open = 0
  for (const list of Object.values((await db.get('requests')) ?? {})) {
    for (const r of Object.values(list ?? {})) {
      if (r && !r.reply && typeof r.at === 'number') { open++; latest = Math.max(latest, r.at) }
    }
  }
  if (!open) return { used, sent: 0, open }
  const seen = Number(await db.get('requests_state/notified')) || 0
  used++
  if (latest <= seen) return { used, sent: 0, open }
  const uids = adminUids(await db.get('admins'))
  used++
  const body = open === 1 ? 'Un invitato ti ha scritto. Rispondi da Impostazioni.' : `${open} messaggi aspettano una risposta in Impostazioni.`
  const sent = await notifyAdmins(env, db, uids, 'Nuovo messaggio per te', body, 'richieste').catch(() => 0)
  used += uids.length * 3 // lettura delle iscrizioni e invii (stima larga)
  await db.put('requests_state/notified', latest)
  used++
  return { used, sent, open }
}

export async function runBackup(env, now = new Date()) {
  const sa = env.EMULATOR === '1' ? null : JSON.parse(env.FIREBASE_SA)
  const token = sa ? await accessToken(sa) : null
  const db = database(env, token)
  const keys = backupKeys(now)
  let uids = []
  try {
    if (!env.BACKUPS) throw new Error('Manca il binding BACKUPS (KV) in wrangler.jsonc')
    const base = env.DB_URL.replace(/\/+$/, '')
    const ns = env.DB_NS ? `?ns=${env.DB_NS}` : ''
    const auth = env.EMULATOR === '1' ? { Authorization: 'Bearer owner' } : { Authorization: `Bearer ${token}` }
    const raw = async path => {
      const r = await fetch(`${base}/${path}.json${ns}`, { headers: auth })
      if (!r.ok) throw new Error(`Lettura del database (${path}): HTTP ${r.status}`)
      return (await r.text()).trim()
    }
    const admins = JSON.parse(await raw('admins')) ?? {}
    uids = adminUids(admins)
    if (!uids.length) throw new Error('Nessun amministratore nel database: copia non fatta')
    const users = []
    for (const uid of uids) {
      const u = await raw(`users/${uid}`)
      if (!u.startsWith('{')) throw new Error(`I dati dell'amministratore sono arrivati vuoti o non validi`)
      users.push(`${JSON.stringify(uid)}:${u}`)
    }
    const text = `{"admins":${JSON.stringify(admins)},"notice":${await raw('notice')},"users":{${users.join(',')}}}`
    const body = new TextEncoder().encode(text)
    if (body.byteLength > KV_MAX_BYTES) throw new Error(`Database troppo grande per una copia in KV (${body.byteLength} byte)`)
    for (const { key, ttl } of keys) {
      await env.BACKUPS.put(key, body, { expirationTtl: ttl, metadata: { at: now.toISOString(), bytes: body.byteLength } })
    }
    const state = { ok: true, at: now.toISOString(), keys: keys.map(k => k.key), bytes: body.byteLength, error: null }
    // Il primo del mese anche la copia cifrata su Google Drive (se è stata autorizzata). Un errore qui non annulla la copia in KV.
    if (keys.length > 1 && env.GDRIVE_REFRESH_TOKEN && env.BACKUP_KEY) {
      try {
        const up = await uploadMonthly(env, `gruzzolo-${keys[1].key.slice(8, 15)}.grz`, body)
        state.drive = { ok: true, at: now.toISOString(), name: up.name, bytes: up.bytes }
      } catch (e) {
        state.drive = { ok: false, at: now.toISOString(), error: String(e.message).slice(0, 300) }
        await notifyAdmins(env, db, uids, 'Copia su Google Drive non riuscita', 'La copia mensile cifrata non è arrivata su Drive. Dettagli in Impostazioni → Copia di sicurezza.').catch(() => 0)
      }
    }
    // PATCH: l'esito dell'ultima copia su Drive (solo il primo del mese) resta visibile anche nei giorni dopo.
    await db.patch('backup_state', state)
    return state
  } catch (e) {
    const state = { ok: false, at: now.toISOString(), error: String(e.message).slice(0, 300), keys: null, bytes: null }
    await db.patch('backup_state', state).catch(() => {})
    if (!uids.length) uids = adminUids(await db.get('admins').catch(() => null))
    await notifyAdmins(env, db, uids, 'Copia di sicurezza non riuscita', `La copia notturna non è riuscita: ${state.error}`.slice(0, 180)).catch(() => 0)
    throw e
  }
}

// ── Notifiche della leva ─────────────────────────────────────────────────────
async function quoteFull(symbol) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (portafoglio-alerts)' },
  })
  if (!r.ok) return undefined
  const q = parseYahoo(await r.json())
  return q ? { price: q.price, previousClose: null, currency: q.currency } : undefined
}

/**
 * Leva del conto IBKR coi prezzi di adesso e saldo dell'ultima sincronizzazione; notifica push se supera la soglia
 * (o se la margin call è vicina). Se i titoli sono più delle richieste disponibili, i prezzi si aggiornano a turno
 * e per gli altri vale l'ultimo prezzo scaricato (alerts_state/leverage/prices).
 */
export async function runLeverage(env, now = new Date()) {
  let used = 0
  const sa = env.EMULATOR === '1' ? null : JSON.parse(env.FIREBASE_SA)
  const token = sa ? await accessToken(sa) : null
  if (sa) used++
  const db = database(env, token)
  const base = `users/${env.UID}`
  const [portfolio, maxRaw, settings, maintRaw, state] = await Promise.all([
    db.get(`${base}/portfolio_state/portfolios/${env.PORTFOLIO_ID}`),
    db.get(`${base}/settings/maxLeverage`),
    db.get(`${base}/settings/leverageAlerts`),
    db.get(`${base}/settings/maintMarginPct`),
    db.get('alerts_state/leverage'),
  ])
  used += 5
  const report = { leverage: null, call: null, sent: 0, notices: [], refreshed: 0, missing: 0 }
  if (!portfolio?.marginStatus || settings?.push === false) return { ...report, skipped: settings?.push === false ? 'spento' : 'senza margine' }
  const max = Number(maxRaw) >= 1 ? Number(maxRaw) : null
  const callPct = Number(settings?.callPct) > 0 ? Number(settings.callPct) : 10

  const fxRes = await fetch('https://open.er-api.com/v6/latest/EUR').then(r => r.json()).catch(() => null)
  used++
  const latestFx = fxRes?.result === 'success' ? fxRes.rates : {}

  // Prezzi: i più vecchi prima, finché restano richieste (riserva per notifiche e salvataggio).
  const cache = state?.prices ?? {}
  const symbols = openSymbols(portfolio)
  const RESERVE = 8
  const budget = Math.max(0, WORKER_SUBREQUESTS - used - RESERVE)
  const order = [...symbols].sort((a, b) => (cache[keyOf(a)]?.at ?? '').localeCompare(cache[keyOf(b)]?.at ?? ''))
  for (const sym of order.slice(0, budget)) {
    const q = await quoteFull(sym).catch(() => undefined)
    used++
    if (q) {
      cache[keyOf(sym)] = { symbol: sym, ...q, at: now.toISOString() }
      report.refreshed++
    }
  }
  const quotes = Object.fromEntries(Object.values(cache).filter(q => q?.symbol && symbols.includes(q.symbol)).map(q => [q.symbol, q]))
  const lev = leverageNow({ portfolio, quotes, latestFx, maintPct: Number(maintRaw) > 0 ? Number(maintRaw) : null, year: now.getUTCFullYear() })
  if (!lev) return { ...report, skipped: 'leva non calcolabile' }
  report.leverage = lev.leverage
  report.call = lev.callChangePct
  report.missing = lev.missingPrices

  const { notices, fired } = checkLeverage(lev, max, { push: true, callPct }, state?.fired)
  report.notices = notices.map(n => n.kind)
  if (notices.length) {
    const vapid = { publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE, subject: 'https://miogruzzolo.pages.dev/' }
    const subs = Object.entries((await db.get(`${base}/settings/push`)) ?? {})
    used++
    for (const n of notices) {
      for (const [sid, sub] of subs) {
        if (!sub?.endpoint || !vapid.privateKey || used >= WORKER_SUBREQUESTS - 1) continue
        const status = await sendPush(sub, { title: n.title, body: n.body, tag: `leva-${n.kind}`, url: MARGIN_URL }, vapid).catch(() => 0)
        used++
        if (status >= 200 && status < 300) report.sent++
      }
    }
  }
  if (env.DRY_RUN !== '1') await db.put('alerts_state/leverage', { prices: cache, fired, lastRun: now.toISOString(), leverage: lev.leverage })
  return { ...report, used: used + 1 }
}

// I nomi delle chiavi di Firebase non ammettono . $ # [ ] /
const keyOf = sym => sym.replace(/[.$#[\]/]/g, '_')

// ── Avvisi di prezzo ─────────────────────────────────────────────────────────
async function quote(symbol) {
  const r = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1d`, {
    headers: { 'User-Agent': 'Mozilla/5.0 (portafoglio-alerts)' },
  })
  if (!r.ok) return undefined
  return parseYahoo(await r.json())?.price
}

/**
 * Controlla le soglie di tutte le watchlist e manda una notifica per ogni soglia raggiunta.
 * Piano gratuito di Cloudflare: max 50 richieste per giro. Quindi un solo prezzo per titolo per tutti gli utenti
 * e, se i titoli sono troppi, a turno (il segno di dove ripartire sta in alerts_state/cursor, non leggibile dall'app).
 */
export async function runAlerts(env) {
  let used = 0
  const sa = env.EMULATOR === '1' ? null : JSON.parse(env.FIREBASE_SA)
  const token = sa ? await accessToken(sa) : null
  if (sa) used++
  const db = database(env, token)
  const vapid = { publicKey: env.VAPID_PUBLIC, privateKey: env.VAPID_PRIVATE, subject: 'https://miogruzzolo.pages.dev/' }
  const report = { users: 0, checked: 0, symbols: 0, hits: [], sent: 0, removed: 0, skipped: 0 }

  // Prima i messaggi per Andrea: pochi passaggi, e un errore qui non ferma gli avvisi di prezzo.
  const requests = await checkRequests(env, db).catch(e => ({ used: 3, sent: 0, error: e.message }))
  used += requests.used
  report.requests = requests

  const users = Object.keys((await db.get('users', 'shallow=true')) ?? {})
  const cursor = Number(await db.get('alerts_state/cursor')) || 0
  used += 2
  const watch = {}
  for (const uid of users) {
    if (used >= WORKER_SUBREQUESTS - 2) { report.skipped++; continue }
    const raw = (await db.get(`users/${uid}/settings/watchlist`)) ?? {}
    used++
    const items = Object.entries(raw).map(([id, it]) => ({ ...it, id })).filter(it => it.symbol && (it.above != null || it.below != null))
    if (items.length) watch[uid] = items
  }
  report.users = Object.keys(watch).length

  // Restano: 1 per salvare il cursore e qualche richiesta per notifiche e segni "già avvisato".
  const RESERVE = 10
  const symbols = Object.values(watch).flat().map(i => i.symbol)
  const { batch, next } = planQuotes(symbols, cursor, WORKER_SUBREQUESTS - used - 1 - RESERVE)
  report.symbols = new Set(symbols).size
  const prices = {}
  for (const sym of batch) {
    prices[sym] = await quote(sym).catch(() => undefined)
    used++
  }
  report.checked = batch.length
  if (next !== cursor) {
    await db.put('alerts_state/cursor', next)
    used++
  }

  const budget = () => used < WORKER_SUBREQUESTS
  for (const [uid, items] of Object.entries(watch)) {
    const { hits, fired } = checkAlerts(items, prices)
    if (!hits.length && !Object.keys(fired).length) continue
    // Senza richieste rimaste non si segna nulla: la soglia verrà notificata al giro dopo.
    if (!budget()) break
    const subs = hits.length ? Object.entries((await db.get(`users/${uid}/settings/push`)) ?? {}) : []
    if (hits.length) used++
    for (const h of hits) {
      report.hits.push(`${h.symbol} ${h.kind}`)
      for (const [sid, sub] of subs) {
        if (!sub?.endpoint || !vapid.privateKey || !budget()) continue
        const status = await sendPush(sub, { title: 'Avviso di prezzo', body: alertText(h), tag: `alert-${h.id}-${h.kind}`, url: WATCHLIST_URL }, vapid).catch(() => 0)
        used++
        if ((status === 404 || status === 410) && budget()) {
          await db.del(`users/${uid}/settings/push/${sid}`)
          used++
          report.removed++
        } else if (status >= 200 && status < 300) report.sent++
      }
    }
    if (Object.keys(fired).length && budget()) {
      await db.patch(`users/${uid}/settings/watchlist`, Object.fromEntries(Object.entries(fired).map(([id, f]) => [`${id}/fired`, f])))
      used++
    }
  }
  report.used = used
  return report
}

export default {
  async scheduled(event, env, ctx) {
    if (event.cron === LEVERAGE_CRON) {
      ctx.waitUntil(runLeverage(env).then(r => console.log(JSON.stringify(r))).catch(e => console.error('Controllo leva fallito:', e.message)))
      return
    }
    if (event.cron === BACKUP_CRON) {
      ctx.waitUntil(runBackup(env).then(r => console.log(JSON.stringify(r))).catch(e => console.error('Backup fallito:', e.message)))
      return
    }
    if (event.cron === ALERTS_CRON) {
      ctx.waitUntil(runAlerts(env).then(r => console.log(JSON.stringify(r))).catch(e => console.error('Avvisi falliti:', e.message)))
      return
    }
    ctx.waitUntil(
      sync(env)
        .then(s => console.log(JSON.stringify(s)))
        .catch(async e => {
          console.error('Sincronizzazione fallita:', e.message)
          // Si registra l'errore, così l'app può mostrarlo.
          try {
            if (env.DRY_RUN === '1') return
            const sa = env.EMULATOR === '1' ? null : JSON.parse(env.FIREBASE_SA)
            await database(env, sa ? await accessToken(sa) : null).put(`users/${env.UID}/ibkr_sync/lastError`, { at: new Date().toISOString(), message: String(e.message).slice(0, 300) })
          } catch {
            /* niente da fare */
          }
        })
        // Dopo la sincronizzazione (che riscrive ibkr_sync): scadenza del token e avvisi.
        .then(() => runTokenReminder(env))
        .then(r => console.log(JSON.stringify({ token: r })))
        .catch(e => console.error('Controllo scadenza token fallito:', e.message)),
    )
  },
  // Nessun accesso dall'esterno.
  async fetch() {
    return new Response('Not found', { status: 404 })
  },
}
