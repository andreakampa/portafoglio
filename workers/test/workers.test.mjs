// Test dei Worker Cloudflare (origini consentite, limite di richieste, domini del proxy).
// Si lanciano dalla radice con: npm run test:workers  (Node puro, nessuna dipendenza)
import assert from 'node:assert/strict'
import { afterEach, beforeEach, describe, it } from 'node:test'
import proxy, { readAnswer, thinkingConfig } from '../finance-proxy/src/worker.js'

const SITE = 'https://miogruzzolo.pages.dev'
const PROXY = 'https://finance-proxy.example.dev'

/** Limitatore finto con la stessa interfaccia del binding Cloudflare: `limit` richieste per chiave. */
function fakeLimiter(limit) {
  const counts = new Map()
  return {
    keys: counts,
    async limit({ key }) {
      const n = (counts.get(key) ?? 0) + 1
      counts.set(key, n)
      return { success: n <= limit }
    },
  }
}

const req = (url, { origin, ip = '1.2.3.4', method = 'GET', headers = {}, body } = {}) =>
  new Request(url, {
    method,
    headers: { ...(origin ? { Origin: origin } : {}), 'CF-Connecting-IP': ip, ...headers },
    body,
  })

const yahoo = `${PROXY}/?url=${encodeURIComponent('https://query1.finance.yahoo.com/v8/finance/chart/AAPL')}`

// Niente rete vera: fetch restituisce sempre una risposta finta e ricorda gli indirizzi chiamati.
let called
const realFetch = globalThis.fetch
const realWarn = console.warn
beforeEach(() => {
  called = []
  globalThis.fetch = async (url) => {
    called.push(String(url))
    return new Response('{"ok":true}', { status: 200 })
  }
  console.warn = () => {}
})
afterEach(() => {
  globalThis.fetch = realFetch
  console.warn = realWarn
})

describe('finance-proxy: origini', () => {
  const env = () => ({ PROXY_LIMIT: fakeLimiter(100), CHAT_LIMIT: fakeLimiter(100) })

  it('accetta il sito pubblicato', async () => {
    const r = await proxy.fetch(req(yahoo, { origin: SITE }), env())
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE)
    assert.equal(called.length, 1)
  })


  for (const origin of ['https://andreakampa.github.io', 'http://localhost:5173', 'http://127.0.0.1:8080', 'https://evil.example', '']) {
    it(`rifiuta l'origine "${origin || '(nessuna)'}"`, async () => {
      const r = await proxy.fetch(req(yahoo, { origin }), env())
      assert.equal(r.status, 403)
      assert.notEqual(r.headers.get('Access-Control-Allow-Origin'), origin)
      assert.equal(called.length, 0)
    })
  }

  it('rifiuta localhost anche su /chat', async () => {
    const r = await proxy.fetch(
      req(`${PROXY}/chat`, { origin: 'http://localhost:5173', method: 'POST', headers: { 'X-Gemini-Key': 'k'.repeat(30) }, body: '{}' }),
      env(),
    )
    assert.equal(r.status, 403)
    assert.equal(called.length, 0)
  })

  it('contatta solo i domini consentiti', async () => {
    const bad = `${PROXY}/?url=${encodeURIComponent('https://example.com/x')}`
    const r = await proxy.fetch(req(bad, { origin: SITE }), env())
    assert.equal(r.status, 403)
    assert.equal(called.length, 0)
  })
})

describe('finance-proxy: limite di richieste', () => {
  it('oltre il limite risponde 429 senza contattare Yahoo', async () => {
    const env = { PROXY_LIMIT: fakeLimiter(3), CHAT_LIMIT: fakeLimiter(3) }
    for (let i = 0; i < 3; i++) assert.equal((await proxy.fetch(req(yahoo, { origin: SITE }), env)).status, 200)
    const r = await proxy.fetch(req(yahoo, { origin: SITE }), env)
    assert.equal(r.status, 429)
    assert.equal(r.headers.get('Retry-After'), '60')
    assert.equal(r.headers.get('Access-Control-Allow-Origin'), SITE) // il sito legge l'errore
    assert.deepEqual(await r.json(), { error: 'troppe_richieste' })
    assert.equal(called.length, 3)
  })

  it('conta per indirizzo IP', async () => {
    const env = { PROXY_LIMIT: fakeLimiter(1), CHAT_LIMIT: fakeLimiter(1) }
    assert.equal((await proxy.fetch(req(yahoo, { origin: SITE, ip: '1.1.1.1' }), env)).status, 200)
    assert.equal((await proxy.fetch(req(yahoo, { origin: SITE, ip: '2.2.2.2' }), env)).status, 200)
    assert.equal((await proxy.fetch(req(yahoo, { origin: SITE, ip: '1.1.1.1' }), env)).status, 429)
  })

  it('conta anche le richieste con origine falsa o sbagliata', async () => {
    const env = { PROXY_LIMIT: fakeLimiter(1), CHAT_LIMIT: fakeLimiter(1) }
    assert.equal((await proxy.fetch(req(yahoo, { origin: 'https://evil.example' }), env)).status, 403)
    assert.equal((await proxy.fetch(req(yahoo, { origin: SITE }), env)).status, 429)
  })

  it('non conta le richieste preliminari OPTIONS', async () => {
    const env = { PROXY_LIMIT: fakeLimiter(1), CHAT_LIMIT: fakeLimiter(1) }
    for (let i = 0; i < 3; i++) assert.equal((await proxy.fetch(req(yahoo, { origin: SITE, method: 'OPTIONS' }), env)).status, 204)
    assert.equal(env.PROXY_LIMIT.keys.size, 0)
  })

  it('/chat ha un limite separato', async () => {
    const env = { PROXY_LIMIT: fakeLimiter(100), CHAT_LIMIT: fakeLimiter(1) }
    const chat = () =>
      proxy.fetch(
        req(`${PROXY}/chat`, { origin: SITE, method: 'POST', headers: { 'X-Gemini-Key': 'k'.repeat(30) }, body: '{"question":""}' }),
        env,
      )
    assert.equal((await chat()).status, 400) // domanda vuota, ma la richiesta è contata
    assert.equal((await chat()).status, 429)
    assert.equal((await proxy.fetch(req(yahoo, { origin: SITE }), env)).status, 200)
  })
})

describe('finance-proxy: risposte di Gemini', () => {
  const env = () => ({ PROXY_LIMIT: fakeLimiter(100), CHAT_LIMIT: fakeLimiter(100) })
  const ask = () =>
    proxy.fetch(
      req(`${PROXY}/chat`, { origin: SITE, method: 'POST', headers: { 'X-Gemini-Key': 'k'.repeat(30) }, body: '{"question":"Analizza"}' }),
      env(),
    )
  const gemini = (data) => {
    const sent = []
    globalThis.fetch = async (url, init) => {
      sent.push(JSON.parse(init.body))
      return new Response(JSON.stringify(data), { status: 200 })
    }
    return sent
  }

  it('unisce tutte le parti e salta i pensieri', () => {
    const r = readAnswer({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'ragiono…', thought: true }, { text: 'Prima parte, ' }, { text: 'seconda parte.' }] } }],
    })
    assert.deepEqual(r, { answer: 'Prima parte, seconda parte.', truncated: false })
  })

  it('segnala le risposte interrotte, vuote o bloccate', () => {
    assert.equal(readAnswer({ candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [{ text: 'a metà' }] } }] }).truncated, true)
    assert.equal(readAnswer({ candidates: [{ finishReason: 'MAX_TOKENS', content: {} }] }).reason, 'troppo_lunga')
    assert.equal(readAnswer({ promptFeedback: { blockReason: 'SAFETY' } }).reason, 'bloccata')
    assert.equal(readAnswer(null).reason, 'vuota')
  })

  it('ragionamento contenuto con il parametro giusto per ogni modello', () => {
    assert.deepEqual(thinkingConfig('gemini-3.5-flash'), { thinkingLevel: 'low' })
    assert.deepEqual(thinkingConfig('gemini-2.5-flash'), { thinkingBudget: 1024 })
    assert.equal(thinkingConfig('gemini-2.0-flash'), undefined)
  })

  it('chiede a Gemini abbastanza spazio per rispondere per intero', async () => {
    const sent = gemini({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Ciao' }] } }] })
    const r = await ask()
    assert.equal(r.status, 200)
    assert.deepEqual(await r.json(), { answer: 'Ciao', truncated: false, model: 'gemini-3.5-flash' })
    assert.ok(sent[0].generationConfig.maxOutputTokens >= 8192)
    assert.deepEqual(sent[0].generationConfig.thinkingConfig, { thinkingLevel: 'low' })
  })

  it('se il modello rifiuta il parametro sul ragionamento, riprova senza', async () => {
    const sent = []
    globalThis.fetch = async (url, init) => {
      const b = JSON.parse(init.body)
      sent.push(b)
      if (b.generationConfig.thinkingConfig) return new Response('{"error":{"code":400}}', { status: 400 })
      return new Response(JSON.stringify({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: 'Ok' }] } }] }), { status: 200 })
    }
    const r = await ask()
    assert.equal(r.status, 200)
    assert.equal(sent.length, 2)
    assert.equal(sent[1].generationConfig.thinkingConfig, undefined)
  })

  it('una risposta vuota diventa un errore chiaro, non un messaggio a metà', async () => {
    gemini({ candidates: [{ finishReason: 'MAX_TOKENS', content: {} }] })
    const r = await ask()
    assert.equal(r.status, 502)
    assert.equal((await r.json()).error, 'risposta_troppo_lunga')
  })
})

describe('finance-proxy: loghi dei titoli', () => {
  const env = () => ({ PROXY_LIMIT: fakeLimiter(100), CHAT_LIMIT: fakeLimiter(100) })
  const png = (status = 200, type = 'image/png') => new Response(new Uint8Array(500), { status, headers: { 'Content-Type': type } })
  const logo = (s) => req(`${PROXY}/logo?s=${encodeURIComponent(s)}`)

  it('prende il logo dalla prima fonte e lo restituisce come immagine', async () => {
    globalThis.fetch = async (url) => { called.push(String(url)); return png() }
    const r = await proxy.fetch(logo('AAPL'), env())
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('Content-Type'), 'image/png')
    assert.deepEqual(called, ['https://financialmodelingprep.com/image-stock/AAPL.png'])
  })

  it('passa alla fonte successiva se la prima non ha il logo o non manda un\'immagine', async () => {
    const answers = [png(404), new Response('<html>', { headers: { 'Content-Type': 'text/html' } }), png(200, 'image/jpeg')]
    globalThis.fetch = async (url) => { called.push(String(url)); return answers.shift() }
    const r = await proxy.fetch(logo('ENI'), env())
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('Content-Type'), 'image/jpeg')
    assert.equal(called.length, 3)
    assert.match(called[2], /^https:\/\/eodhd\.com\//)
  })

  it('risponde 404 se nessuna fonte ha il logo (l\'app mostra le iniziali)', async () => {
    globalThis.fetch = async (url) => { called.push(String(url)); return png(404) }
    const r = await proxy.fetch(logo('ZZZZ'), env())
    assert.equal(r.status, 404)
  })

  for (const s of ['', 'aapl', 'TOOLONG1', '../X', 'A/B', 'https://evil.example']) {
    it(`rifiuta il simbolo ${JSON.stringify(s)} senza contattare nessuno`, async () => {
      const r = await proxy.fetch(logo(s), env())
      assert.equal(r.status, 400)
      assert.equal(called.length, 0)
    })
  }

  it('rispetta il limite per IP', async () => {
    globalThis.fetch = async () => png()
    const e = { PROXY_LIMIT: fakeLimiter(1), CHAT_LIMIT: fakeLimiter(1) }
    assert.equal((await proxy.fetch(logo('AAPL'), e)).status, 200)
    assert.equal((await proxy.fetch(logo('MSFT'), e)).status, 429)
  })
})

describe('finance-proxy: report Flex di IBKR', () => {
  const env = (n = 100) => ({ PROXY_LIMIT: fakeLimiter(100), CHAT_LIMIT: fakeLimiter(100), FLEX_LIMIT: fakeLimiter(n) })
  const TOKEN = '123456789012345678901234'
  const flex = (body, opts = {}) =>
    req(`${PROXY}/flex`, { origin: SITE, method: 'POST', body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' }, ...opts })

  it('inoltra SendRequest e GetStatement solo a IBKR, col token nella richiesta verso IBKR', async () => {
    globalThis.fetch = async (url) => {
      called.push(String(url))
      return new Response('<FlexStatementResponse><Status>Success</Status></FlexStatementResponse>', { status: 200 })
    }
    const r = await proxy.fetch(flex({ step: 'send', token: TOKEN, q: '987654' }), env())
    assert.equal(r.status, 200)
    assert.match(await r.text(), /Success/)
    assert.equal(r.headers.get('Cache-Control'), 'no-store')
    const u = new URL(called[0])
    assert.equal(u.origin + u.pathname, 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService/SendRequest')
    assert.equal(u.searchParams.get('t'), TOKEN)
    assert.equal(u.searchParams.get('q'), '987654')
    await proxy.fetch(flex({ step: 'get', token: TOKEN, q: '555' }), env())
    assert.match(called[1], /\/GetStatement\?/)
  })

  it('rifiuta passi, token e numeri non validi senza contattare IBKR', async () => {
    for (const body of [
      { step: 'altro', token: TOKEN, q: '1' },
      { step: 'send', token: 'corto', q: '1' },
      { step: 'send', token: TOKEN, q: '1&x=2' },
      { step: 'send', token: `${TOKEN}&q=1`, q: '1' },
    ]) assert.equal((await proxy.fetch(flex(body), env())).status, 400)
    assert.equal(called.length, 0)
  })

  it('rifiuta altre origini e GET', async () => {
    assert.equal((await proxy.fetch(flex({ step: 'send', token: TOKEN, q: '1' }, { origin: 'https://evil.example' }), env())).status, 403)
    assert.equal((await proxy.fetch(req(`${PROXY}/flex`, { origin: SITE }), env())).status, 405)
    assert.equal(called.length, 0)
  })

  it('ha un limite suo per indirizzo IP', async () => {
    const e = env(1)
    assert.equal((await proxy.fetch(flex({ step: 'send', token: TOKEN, q: '1' }), e)).status, 200)
    assert.equal((await proxy.fetch(flex({ step: 'send', token: TOKEN, q: '1' }), e)).status, 429)
    assert.equal((await proxy.fetch(req(yahoo, { origin: SITE }), e)).status, 200)
  })
})
