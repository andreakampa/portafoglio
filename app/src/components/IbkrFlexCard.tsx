import { ref, remove, set } from '../lib/vault'
import { useState, type FormEvent } from 'react'
import { useUser } from '../auth/context'
import { applyFlexReport, fetchFlexReport, runGuestSync } from '../data/ibkrGuestSync'
import { useFlexAccess, useIbkrAutoSync } from '../data/useFlexAccess'
import { useIbkrSync } from '../data/useIbkrSync'
import { usePortfolioState } from '../data/usePortfolioState'
import {
  defaultExpiry, effectiveExpiry, expiryText, isConnected, tokenExpiry, validQueryId, validToken, type ExpiryState, type FlexAccess,
} from '../domain/ibkrFlexAccess'
import { syncHeadline, syncStatusFromDb, type SyncStatus } from '../domain/ibkrSync'
import { summarizePortfolios } from '../domain/portfolioState'
import { db } from '../lib/firebase'
import { localToday } from '../lib/today'
import { toast } from '../lib/toast'

const itDate = (d?: string) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString('it-IT') : '—')
const when = (iso?: string) => (iso ? new Date(iso).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' }) : '—')

/** Impostazioni: scarico automatico da IBKR. Invitati: collegano il proprio conto. Andrea: scadenza del token del server. */
export function IbkrFlexCard() {
  const { isAdmin } = useUser()
  const access = useFlexAccess()
  const sync = useIbkrSync()
  if (access === undefined || sync === undefined) return null
  return isAdmin ? <AdminCard access={access} sync={sync} /> : <GuestCard access={access} sync={sync} />
}

function ExpiryNote({ state, onRenew }: { state: ExpiryState | null; onRenew: () => void }) {
  if (!state || state.level === 'ok') return null
  return (
    <div className={`card ${state.level === 'expired' ? 'error' : 'warn'}`} role="alert">
      <b>{expiryText(state)}</b>
      <span className="small">Generane uno nuovo su IBKR: ci vogliono 2 minuti.</span>
      <button type="button" className="btn" onClick={onRenew}>Rinnova token</button>
    </div>
  )
}

function AutoToggle() {
  const { user } = useUser()
  const auto = useIbkrAutoSync()
  if (auto == null) return null
  return (
    <label className="check small">
      <input type="checkbox" checked={auto} onChange={e => void set(ref(db, `users/${user.uid}/settings/ibkrAutoSync`), e.target.checked)} />
      <span>Scarica da solo ogni giorno</span>
    </label>
  )
}

const HowTo = ({ open = false }: { open?: boolean }) => (
  <details className="flex-howto" open={open}>
    <summary><b>Dove li trovo?</b> (5 minuti, una volta l'anno)</summary>
    <ol className="small">
      <li>Sito IBKR → <b>Prestazioni e report → Flex Queries</b>.</li>
      <li>
        <b>Activity Flex Query → +</b>: spunta <b>Trades</b>, <b>Cash Transactions</b> e <b>Cash Report</b>; periodo <b>ultimi 30 giorni</b>,
        formato <b>XML</b>. Salva e copia il numero della query.
      </li>
      <li>Riquadro <b>Flex Web Service Configuration</b> → ingranaggio → genera il token con durata <b>1 anno</b> e campo IP vuoto. Copialo.</li>
    </ol>
  </details>
)

function GuestCard({ access, sync }: { access: FlexAccess; sync: SyncStatus | null }) {
  const { user } = useUser()
  const [editing, setEditing] = useState<'all' | 'token' | null>(null)
  const [busy, setBusy] = useState(false)
  const connected = isConnected(access)
  const expiry = tokenExpiry(effectiveExpiry(access), localToday())

  const syncNow = async () => {
    setBusy(true)
    try {
      const s = await runGuestSync(user.uid, access)
      toast(`IBKR: ${syncHeadline(syncStatusFromDb(s)!)}`)
    } catch (e) {
      toast((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }
  const disconnect = async () => {
    if (!confirm('Scollegare IBKR? Token e numero della query si cancellano; i movimenti già importati restano.')) return
    await remove(ref(db, `users/${user.uid}/settings/ibkrFlex`))
    toast('IBKR scollegato')
  }

  return (
    <>
      {connected && editing == null && <ExpiryNote state={expiry} onRenew={() => setEditing('token')} />}
      <div className="card">
        <h2>Scarico automatico da IBKR</h2>
        {!connected || editing ? (
          <FlexForm access={access} tokenOnly={connected && editing === 'token'} onDone={() => setEditing(null)} />
        ) : (
          <>
            <ul className="plain-list">
              <li><span>Stato</span><span className="pos">● Collegato</span></li>
              <li><span>Ultimo scarico</span><span>{sync?.lastRun ? `${when(sync.lastRun)} · ${sync.added.length === 1 ? '1 operazione' : `${sync.added.length} operazioni`}` : 'non ancora'}</span></li>
              <li><span>Token valido fino al</span><span>{itDate(access.tokenExpires)}</span></li>
            </ul>
            {sync?.lastError && <p className="small neg">Ultimo tentativo ({when(sync.lastError.at)}): {sync.lastError.message}</p>}
            <AutoToggle />
            <p className="muted small">
              Si scarica la prima volta che apri Gruzzolo ogni giorno, dopo le 7 (IBKR prepara i dati di ieri durante la notte).
              Con l'app chiusa non si scarica: alla prossima apertura recupera tutto, fino a 30 giorni indietro.
            </p>
            <div className="form-actions">
              <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void syncNow()}>{busy ? 'Scarico…' : 'Scarica ora'}</button>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing('token')}>Rinnova token</button>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing('all')}>Modifica</button>
              <button type="button" className="btn btn-ghost" onClick={() => void disconnect()}>Scollega</button>
            </div>
          </>
        )}
      </div>
    </>
  )
}

/** Inserimento (o rinnovo) di token e query: prima si prova lo scarico, si salva solo se IBKR risponde. */
function FlexForm({ access, tokenOnly, onDone }: { access: FlexAccess; tokenOnly: boolean; onDone: () => void }) {
  const { user } = useUser()
  const state = usePortfolioState()
  const portfolios = state.status === 'ready' ? summarizePortfolios(state.data) : []
  const guess = access.portfolioId ?? portfolios.find(p => /ibkr|interactive/i.test(p.name))?.id ?? portfolios[0]?.id ?? ''
  const [portfolioId, setPortfolioId] = useState(guess)
  const [token, setToken] = useState('')
  const [queryId, setQueryId] = useState(access.queryId ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pid = portfolioId || guess

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (!pid) return setError('Crea prima un portafoglio (Impostazioni → Portafogli).')
    if (!validToken(token)) return setError('Incolla il token per intero: solo lettere e cifre, senza spazi.')
    if (!validQueryId(queryId)) return setError('Il numero della Flex Query contiene solo cifre.')
    setBusy(true)
    try {
      const report = await fetchFlexReport({ token, queryId })
      const next: FlexAccess = { token: token.trim(), queryId: queryId.trim(), portfolioId: pid, tokenExpires: defaultExpiry(localToday()) }
      // Prima l'importazione (che scrive l'ora dell'ultimo scarico), poi la configurazione:
      // così lo scarico all'apertura (IbkrGuestRunner) non riparte subito una seconda volta.
      const s = await applyFlexReport(user.uid, pid, report)
      await set(ref(db, `users/${user.uid}/settings/ibkrFlex`), next)
      toast(`IBKR collegato: ${syncHeadline(syncStatusFromDb(s)!)}`)
      onDone()
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="form" onSubmit={e => void submit(e)}>
      {!tokenOnly && (
        <p className="muted small">Operazioni, dividendi e interessi del tuo conto Interactive Brokers arrivano da soli nel portafoglio che scegli.</p>
      )}
      {!tokenOnly && (
        <label>
          Portafoglio da aggiornare
          <select value={pid} onChange={e => setPortfolioId(e.target.value)}>
            {portfolios.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
      )}
      <label>
        {tokenOnly ? 'Nuovo token Flex Web Service' : 'Token Flex Web Service'}
        <input type="password" autoComplete="off" spellCheck={false} value={token} onChange={e => setToken(e.target.value)} />
      </label>
      {!tokenOnly && (
        <label>
          Numero della Flex Query
          <input inputMode="numeric" autoComplete="off" value={queryId} onChange={e => setQueryId(e.target.value)} />
        </label>
      )}
      <HowTo open={!isConnected(access)} />
      <p className="lock-note small">
        🔒 Token e numero si cifrano su questo dispositivo con la tua chiave, come il resto dei tuoi dati: <b>Andrea non li può leggere</b>.
      </p>
      {error && <p className="error small" role="alert">{error}</p>}
      <div className="form-actions">
        <button className="btn" type="submit" disabled={busy}>{busy ? 'Provo con IBKR…' : tokenOnly ? 'Prova e salva' : 'Prova e collega'}</button>
        {isConnected(access) && <button className="btn btn-ghost" type="button" onClick={onDone}>Annulla</button>}
      </div>
    </form>
  )
}

/** Andrea: il token sta nei secret del Worker ibkr-sync; qui solo la scadenza, per gli avvisi. */
function AdminCard({ access, sync }: { access: FlexAccess; sync: SyncStatus | null }) {
  const { user } = useUser()
  const expires = effectiveExpiry(access, sync)
  const expiry = tokenExpiry(expires, localToday())
  const [show, setShow] = useState(false)

  const renewed = async () => {
    const next = defaultExpiry(localToday())
    if (!confirm(`Hai caricato sul server il nuovo token? La scadenza diventa il ${itDate(next)}.`)) return
    await set(ref(db, `users/${user.uid}/settings/ibkrFlex/tokenExpires`), next)
    toast('Scadenza del token aggiornata')
    setShow(false)
  }

  return (
    <>
      <ExpiryNote state={expiry} onRenew={() => setShow(true)} />
      <div className="card">
        <h2>Scarico automatico da IBKR</h2>
        <ul className="plain-list">
          <li><span>Ultimo scarico</span><span>{sync?.lastRun ? when(sync.lastRun) : '—'}</span></li>
          <li><span>Token valido fino al</span><span>{itDate(expires)}</span></li>
        </ul>
        {sync?.portfolioId && <AutoToggle />}
        <p className="muted small">
          Il tuo conto si scarica dal server ogni mattina presto. Dal 30° giorno prima della scadenza del token ricevi un avviso qui e
          una notifica sul telefono.
        </p>
        {show ? (
          <>
            <ol className="small">
              <li>Sito IBKR → <b>Prestazioni e report → Flex Queries</b> → riquadro <b>Flex Web Service Configuration</b> → ingranaggio: genera il token con durata 1 anno e campo IP vuoto.</li>
              <li>Salvalo nel file <code>.backup\ibkr-token.txt</code> sul PC e chiedi a Claude di caricarlo sul server.</li>
              <li>Poi premi qui sotto.</li>
            </ol>
            <div className="form-actions">
              <button type="button" className="btn" onClick={() => void renewed()}>Ho rinnovato il token</button>
              <button type="button" className="btn btn-ghost" onClick={() => setShow(false)}>Annulla</button>
            </div>
          </>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={() => setShow(true)}>Rinnova token</button>
        )}
      </div>
    </>
  )
}
