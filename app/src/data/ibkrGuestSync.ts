// Scarico IBKR dall'app di un invitato: report Flex dal proxy → stesse regole del Worker ibkr-sync (applyFlexOrders)
// → portafoglio e stato salvati con lib/vault, quindi cifrati con la chiave dell'invitato prima di arrivare su Firebase.
import { parseFlex, type FlexReport } from '../domain/ibkr/flex'
import { applyFlexOrders, type SyncPortfolio, type SyncResult } from '../domain/ibkr/sync'
import type { FlexAccess } from '../domain/ibkrFlexAccess'
import { db } from '../lib/firebase'
import { downloadFlexReport } from '../lib/ibkrFlex'
import { ref, runTransaction, set } from '../lib/vault'

const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10)

/** Scarica e controlla il report senza salvare nulla (per «Prova e collega»). */
export async function fetchFlexReport(access: Pick<FlexAccess, 'token' | 'queryId'>): Promise<FlexReport> {
  return parseFlex(await downloadFlexReport(access.token ?? '', access.queryId ?? ''))
}

/** Importa il report nel portafoglio scelto e scrive l'esito in users/{uid}/ibkr_sync (come fa il Worker per Andrea). */
export async function applyFlexReport(uid: string, portfolioId: string, report: FlexReport) {
  let result: SyncResult | null = null
  const tx = await runTransaction(ref(db, `users/${uid}/portfolio_state/portfolios/${portfolioId}`), cur => {
    if (!cur) return undefined
    result = applyFlexOrders(cur as SyncPortfolio, report.orders, newId, report.cash, report.margin)
    return result.changed ? result.portfolio : undefined
  })
  const r = result as SyncResult | null
  if (!r) throw new Error('Il portafoglio scelto non esiste più: scegline un altro in Impostazioni.')
  if (r.changed && !tx.committed) throw new Error('Il portafoglio è cambiato durante lo scarico: riprova.')
  const summary = {
    lastRun: new Date().toISOString(),
    ok: true,
    portfolioId,
    reportFrom: report.from,
    reportTo: report.to,
    added: r.added,
    linked: r.linked,
    cashAdded: r.cashAdded,
    review: [...r.review, ...Object.entries(report.unknownCash).map(([t, k]) => `Movimento di cassa non gestito: ${t} (${k})`)],
    skipped: report.skipped.map(s => `${s.date} ${s.symbol} (${s.category})`),
  }
  await set(ref(db, `users/${uid}/ibkr_sync`), summary)
  return summary
}

/** Registra l'errore (resta visibile finché uno scarico non riesce). */
export async function recordFlexError(uid: string, message: string) {
  await set(ref(db, `users/${uid}/ibkr_sync/lastError`), { at: new Date().toISOString(), message: message.slice(0, 300) })
}

/** Giro completo: scarico, importazione, esito. Un errore si registra e si rilancia. */
export async function runGuestSync(uid: string, access: FlexAccess) {
  try {
    if (!access.portfolioId) throw new Error('Scegli il portafoglio da aggiornare in Impostazioni.')
    return await applyFlexReport(uid, access.portfolioId, await fetchFlexReport(access))
  } catch (e) {
    await recordFlexError(uid, (e as Error).message).catch(() => {})
    throw e
  }
}
