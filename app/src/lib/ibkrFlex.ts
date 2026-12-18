// Scarico del report Flex di IBKR dal browser di un invitato, passando dal Worker finance-proxy (/flex):
// IBKR non accetta chiamate dirette dal browser. Il proxy inoltra e basta, senza salvare token o dati.
import { RETRIABLE_CODES, flexErrorText, xmlTag } from '../domain/ibkrFlexAccess'
import { PROXY } from './proxy'

export class FlexError extends Error {
  readonly code: string
  constructor(message: string, code = '') {
    super(message)
    this.code = code
  }
}

interface Deps {
  fetch?: typeof fetch
  sleep?: (ms: number) => Promise<void>
  base?: string
}

const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms))

/** Report Flex (XML). Prima SendRequest, poi GetStatement finché IBKR non l'ha preparato (al massimo ~2 minuti). */
export async function downloadFlexReport(token: string, queryId: string, deps: Deps = {}): Promise<string> {
  const doFetch = deps.fetch ?? fetch
  const sleep = deps.sleep ?? wait
  const base = deps.base ?? PROXY

  const call = async (step: 'send' | 'get', q: string): Promise<string> => {
    for (let attempt = 0; ; attempt++) {
      let r: Response
      try {
        r = await doFetch(`${base}/flex`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ step, token: token.trim(), q }),
          signal: AbortSignal.timeout(35000),
        })
      } catch {
        throw new FlexError('IBKR non risponde. Controlla la connessione e riprova.')
      }
      if (r.status === 429 && attempt < 2) {
        await sleep(Math.min(Number(r.headers.get('Retry-After')) || 30, 60) * 1000)
        continue
      }
      if (r.status === 400) {
        const e = ((await r.json().catch(() => ({}))) as { error?: string }).error
        throw new FlexError(e === 'numero_non_valido' ? 'Il numero della Flex Query deve contenere solo cifre.' : 'Il token deve contenere solo lettere e cifre.')
      }
      if (!r.ok) throw new FlexError('IBKR non risponde in questo momento. Riprova più tardi.')
      return r.text()
    }
  }

  const sent = await call('send', queryId.trim())
  if (xmlTag(sent, 'Status') !== 'Success') {
    const code = xmlTag(sent, 'ErrorCode')
    throw new FlexError(flexErrorText(code, xmlTag(sent, 'ErrorMessage')), code)
  }
  const ref = xmlTag(sent, 'ReferenceCode')
  await sleep(5000)
  for (let i = 0; i < 12; i++) {
    const text = await call('get', ref)
    if (text.includes('<FlexQueryResponse')) return text
    const code = xmlTag(text, 'ErrorCode')
    if (!RETRIABLE_CODES.has(code)) throw new FlexError(flexErrorText(code, xmlTag(text, 'ErrorMessage')), code)
    await sleep(10000)
  }
  throw new FlexError('IBKR non ha preparato il report in tempo. Riprova fra qualche minuto.')
}
