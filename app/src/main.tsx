import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
// Caratteri dentro l'app (niente Google Fonts): funzionano anche offline.
import '@fontsource-variable/inter'
import '@fontsource/source-serif-4/600.css'
import '@fontsource/source-serif-4/700.css'
import './index.css'
import App from './App.tsx'
import { applyTheme } from './lib/theme.ts'
import { setupAutoUpdate, setupPreloadRecovery } from './lib/swUpdate.ts'
import { holdBoot, releaseBoot } from './lib/boot.ts'

// Prima del disegno, così non si vede il lampo del tema sbagliato.
applyTheme()
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => applyTheme())

// Versione nuova dopo una pubblicazione: si prende da sola (vedi lib/swUpdate.ts).
setupPreloadRecovery()
if (import.meta.env.PROD) setupAutoUpdate()

// La schermata di avvio resta finché almeno una schermata di caricamento la tiene (vedi lib/boot.ts);
// questa presa iniziale assicura che sparisca anche se l'app parte senza caricamenti.
holdBoot()
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
setTimeout(releaseBoot, 0)
