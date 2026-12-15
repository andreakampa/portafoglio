// "Scrivi ad Andrea" (per gli invitati) e "Richieste ricevute" (per l'admin), in Impostazioni.
// Si scrive direttamente su Firebase, non attraverso lib/vault: le richieste sono per Andrea e restano leggibili da lui.
import { push, ref, remove, serverTimestamp, update } from 'firebase/database'
import { useState, type FormEvent } from 'react'
import { useUser } from '../auth/context'
import { useNode } from '../data/accountData'
import { dateIt, type MemberInfo } from '../domain/accountLifecycle'
import { allRequests, cleanText, myRequests, REQUEST_MAX, unanswered, type ContactRequest } from '../domain/requests'
import { db } from '../lib/firebase'
import { toast } from '../lib/toast'

/** Impostazioni (invitati): modulo per scrivere ad Andrea e risposte ricevute. */
export function ContactCard() {
  const { user } = useUser()
  const mine = myRequests(useNode<Record<string, ContactRequest>>(`requests/${user.uid}`))
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)

  async function send(e: FormEvent) {
    e.preventDefault()
    const t = cleanText(text)
    if (!t) return
    setBusy(true)
    try {
      await push(ref(db, `requests/${user.uid}`), { text: t, at: serverTimestamp() })
      setText('')
      toast('Messaggio inviato ad Andrea')
    } catch {
      toast('Invio non riuscito: riprova')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="card">
      <h2>Scrivi ad Andrea</h2>
      <p className="muted small">
        Per domande, problemi o richieste sui tuoi dati (per esempio sapere cosa c'è, correggerli o cancellarli).
        Andrea riceve una notifica e ti risponde qui. Questo messaggio <b>non è cifrato</b>: lo legge Andrea.
      </p>
      <form className="note-form" onSubmit={send}>
        <label>
          Messaggio
          <textarea rows={3} value={text} onChange={e => setText(e.target.value)} maxLength={REQUEST_MAX} />
        </label>
        <div className="form-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || !cleanText(text)}>{busy ? 'Invio…' : 'Invia'}</button>
        </div>
      </form>
      {mine.length > 0 && (
        <ul className="plain-list request-list">
          {mine.map(r => (
            <li key={r.id}>
              <div>
                <small className="muted">{dateIt(r.at)}</small>
                <p className="request-text">{r.text}</p>
                {r.reply ? (
                  <p className="request-reply"><b>Andrea{r.repliedAt ? `, ${dateIt(r.repliedAt)}` : ''}:</b> {r.reply}</p>
                ) : (
                  <small className="muted">In attesa di risposta</small>
                )}
              </div>
              <button type="button" className="linklike neg" onClick={() => void remove(ref(db, `requests/${user.uid}/${r.id}`))}>Elimina</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Impostazioni (solo admin): richieste ricevute dagli invitati, con risposta. */
export function RequestsAdminCard() {
  const rows = allRequests(useNode<Record<string, Record<string, ContactRequest>>>('requests'))
  const members = useNode<Record<string, MemberInfo>>('members') ?? {}
  const open = unanswered(rows)
  return (
    <div className="card">
      <h2>
        Richieste ricevute
        {open > 0 && <span className="badge">{open} da rispondere</span>}
      </h2>
      <p className="muted small">
        Messaggi degli invitati dal modulo «Scrivi ad Andrea». Chi scrive non vede la tua email; quando ne arriva uno nuovo ricevi una notifica.
      </p>
      {rows.length === 0 ? <p className="muted small">Nessuna richiesta.</p> : (
        <ul className="plain-list request-list">
          {rows.map(r => <AdminRow key={`${r.uid}/${r.id}`} path={`requests/${r.uid}/${r.id}`} who={members[r.uid]?.email ?? 'account cancellato'} req={r} />)}
        </ul>
      )}
    </div>
  )
}

function AdminRow({ path, who, req }: { path: string; who: string; req: ContactRequest }) {
  const [answer, setAnswer] = useState(req.reply ?? '')
  const [editing, setEditing] = useState(!req.reply)
  const [busy, setBusy] = useState(false)

  async function save(e: FormEvent) {
    e.preventDefault()
    const t = cleanText(answer)
    if (!t) return
    setBusy(true)
    try {
      await update(ref(db, path), { reply: t, repliedAt: serverTimestamp() })
      setEditing(false)
      toast('Risposta inviata')
    } catch {
      toast('Risposta non inviata: riprova')
    } finally {
      setBusy(false)
    }
  }

  return (
    <li>
      <div className="request-admin">
        <small className="muted">{who} · {dateIt(req.at)}</small>
        <p className="request-text">{req.text}</p>
        {editing ? (
          <form className="note-form" onSubmit={save}>
            <label>
              Risposta
              <textarea rows={2} value={answer} onChange={e => setAnswer(e.target.value)} maxLength={REQUEST_MAX} />
            </label>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={busy || !cleanText(answer)}>{busy ? 'Invio…' : 'Rispondi'}</button>
              {req.reply && <button type="button" className="btn btn-ghost" onClick={() => { setAnswer(req.reply ?? ''); setEditing(false) }}>Annulla</button>}
            </div>
          </form>
        ) : (
          <p className="request-reply">
            <b>Tu{req.repliedAt ? `, ${dateIt(req.repliedAt)}` : ''}:</b> {req.reply}{' '}
            <button type="button" className="linklike" onClick={() => setEditing(true)}>Modifica</button>
          </p>
        )}
      </div>
    </li>
  )
}
