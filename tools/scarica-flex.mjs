// Scarica il report Flex di IBKR direttamente da IBKR e salva l'XML in .backup/ (escluso da git: dati personali).
// Il token NON sta più su Firebase (il sito vecchio è chiuso): si legge da .backup/ibkr-token.txt
// (stesso valore del secret IBKR_TOKEN del Worker ibkr-sync) oppure dalla variabile IBKR_TOKEN.
// L'id della query: variabile IBKR_QUERY_ID, .backup/ibkr-query-id.txt o, se c'è ancora, ibkr_config.queryId dell'ultimo backup.
// Uso: node tools/scarica-flex.mjs                       (periodo della query: di solito l'ultimo giorno lavorativo)
//      node tools/scarica-flex.mjs 2026-01-01 2026-11-20  (intervallo di date, max 365 giorni: per lo storico)

import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const DIR = path.join(ROOT, '.backup')
const readText = name => (fs.existsSync(path.join(DIR, name)) ? fs.readFileSync(path.join(DIR, name), 'utf8').trim() : '')
const lastBackup = () => {
  const f = fs.readdirSync(DIR).filter(n => n.startsWith('database-')).sort().at(-1)
  return f ? Object.values(JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')).users ?? {})[0] : undefined
}

const token = process.env.IBKR_TOKEN || readText('ibkr-token.txt')
const queryId = process.env.IBKR_QUERY_ID || readText('ibkr-query-id.txt') || lastBackup()?.ibkr_config?.queryId
if (!token) throw new Error('Token Flex mancante: mettilo in .backup/ibkr-token.txt (o nella variabile IBKR_TOKEN)')
if (!queryId) throw new Error('Id della Flex Query mancante: mettilo in .backup/ibkr-query-id.txt (o nella variabile IBKR_QUERY_ID)')

const sleep = ms => new Promise(r => setTimeout(r, ms))
const BASE = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService'
const call = async (p, q) => (await fetch(`${BASE}/${p}?${new URLSearchParams({ ...q, v: '3' })}`, { headers: { 'User-Agent': 'portafoglio-sync/1.0' } })).text()
const tag = (x, n) => (new RegExp(`<${n}>([^<]*)</${n}>`).exec(x)?.[1] ?? '').trim()

const [from, to] = process.argv.slice(2)
const dates = from && to ? { fd: from.replaceAll('-', ''), td: to.replaceAll('-', '') } : {}
const sent = await call('SendRequest', { t: token, q: queryId, ...dates })
if (tag(sent, 'Status') !== 'Success') throw new Error(`IBKR ha rifiutato la richiesta: ${tag(sent, 'ErrorCode')} ${tag(sent, 'ErrorMessage')}`)
await sleep(5000)
for (let i = 0; i < 15; i++) {
  const xml = await call('GetStatement', { t: token, q: tag(sent, 'ReferenceCode') })
  if (xml.includes('<FlexQueryResponse')) {
    const out = path.join(DIR, from && to ? `flex-${from}_${to}.xml` : `flex-${new Date().toISOString().slice(0, 10)}.xml`)
    fs.writeFileSync(out, xml)
    console.log(`Report salvato: ${out} (${xml.length} caratteri)`)
    process.exit(0)
  }
  const code = tag(xml, 'ErrorCode')
  if (!['1001', '1004', '1005', '1019', '1021'].includes(code)) throw new Error(`Download non riuscito: ${code} ${tag(xml, 'ErrorMessage')}`)
  await sleep(10000)
}
throw new Error('IBKR non ha preparato il report in tempo')
