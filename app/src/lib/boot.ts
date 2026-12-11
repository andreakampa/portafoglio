// Schermata di avvio (#boot in index.html): logo e nome finché l'app non sa cosa mostrare.
// Ogni schermata "in caricamento" la tiene accesa (useBootSplash); quando nessuna la tiene più
// sparisce con una dissolvenza, ma solo dopo un attimo, così il logo si vede anche se l'app è velocissima.

/** Per quanto resta visibile come minimo, dall'apertura della pagina (ms). */
export const MIN_VISIBLE_MS = 700
/** Durata della dissolvenza (deve coincidere con la transizione in public/boot.css). */
export const FADE_MS = 300
/** Attesa prima di decidere: una schermata di caricamento può passare il testimone alla successiva. */
const HANDOFF_MS = 50

let holders = 0
let timer: ReturnType<typeof setTimeout> | undefined
let done = false

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now()
}

function hide(): void {
  const el = document.getElementById('boot')
  done = true
  if (!el) return
  el.classList.add('boot-out')
  setTimeout(() => el.remove(), FADE_MS)
}

/** Una schermata di caricamento è comparsa: la schermata di avvio resta. */
export function holdBoot(): void {
  holders++
  if (timer) clearTimeout(timer)
  timer = undefined
}

/** Una schermata di caricamento è finita: se nessun'altra prende il suo posto, la schermata di avvio sparisce. */
export function releaseBoot(): void {
  holders = Math.max(0, holders - 1)
  if (holders > 0 || done) return
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = undefined
    if (holders > 0 || done) return
    const wait = Math.max(0, MIN_VISIBLE_MS - now())
    if (wait === 0) hide()
    else timer = setTimeout(() => { timer = undefined; if (holders === 0 && !done) hide() }, wait)
  }, HANDOFF_MS)
}

/** Solo per i test. */
export function resetBootForTests(): void {
  holders = 0
  done = false
  if (timer) clearTimeout(timer)
  timer = undefined
}
