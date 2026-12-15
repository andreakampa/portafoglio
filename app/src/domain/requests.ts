// Richieste ad Andrea dal modulo "Scrivi ad Andrea" (Impostazioni): così gli invitati esercitano i diritti
// del GDPR (e chiedono qualsiasi cosa) senza che serva mostrare l'email personale di Andrea.
// Nel database: requests/{uid}/{id} = { text, at, reply?, repliedAt? } (regole in database.rules.json).
// Non sono cifrate: sono scritte apposta per Andrea, che deve poterle leggere.

export const REQUEST_MAX = 2000

export interface ContactRequest {
  text: string
  at: number
  reply?: string
  repliedAt?: number
}

export interface RequestRow extends ContactRequest {
  uid: string
  id: string
}

/** Testo pulito da mandare, oppure null se vuoto o troppo lungo. */
export function cleanText(text: string): string | null {
  const t = text.trim()
  return t && t.length <= REQUEST_MAX ? t : null
}

/** Le proprie richieste, dalla più recente. */
export function myRequests(node: Record<string, ContactRequest> | null): (ContactRequest & { id: string })[] {
  return Object.entries(node ?? {})
    .filter(([, r]) => typeof r?.text === 'string')
    .map(([id, r]) => ({ ...r, id }))
    .sort((a, b) => b.at - a.at)
}

/** Tutte le richieste (vista dell'admin): prima quelle senza risposta, poi le altre; dentro ciascun gruppo la più recente in cima. */
export function allRequests(node: Record<string, Record<string, ContactRequest>> | null): RequestRow[] {
  return Object.entries(node ?? {})
    .flatMap(([uid, list]) => myRequests(list).map(r => ({ ...r, uid })))
    .sort((a, b) => Number(!!a.reply) - Number(!!b.reply) || b.at - a.at)
}

export const unanswered = (rows: RequestRow[]) => rows.filter(r => !r.reply).length
