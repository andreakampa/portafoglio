import { Link } from 'react-router'

export function Placeholder({ title, what }: { title: string; what: string }) {
  return (
    <section className="page">
      <header className="page-head">
        <h1>{title}</h1>
      </header>
      <div className="card">
        <p>{what}</p>
        <Link className="btn btn-ghost" to="/">
          Torna alla Panoramica
        </Link>
      </div>
    </section>
  )
}
