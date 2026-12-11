/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { buildCsp, buildHeadersFile } from './src/security/csp.ts'

// Su Cloudflare Pages (miogruzzolo.pages.dev) l'app sta alla radice: npm run build:gruzzolo.
// La build normale (npm run build, usata in CI solo come controllo) resta con la vecchia base /portafoglio/v2/.
const BASE = process.env.APP_BASE ?? '/portafoglio/v2/'

// Versione mostrata nelle Impostazioni: commit in CI, "locale" sul PC.
const VERSION = process.env.GITHUB_SHA?.slice(0, 7) ?? 'locale'

// Content Security Policy (src/security/csp.ts) subito dopo <meta charset>, prima di ogni script,
// solo nella versione pubblicata: in sviluppo Vite usa script in linea per il ricaricamento a caldo.
const CHARSET = '<meta charset="UTF-8" />'
const csp = (): Plugin => ({
  name: 'ptpro-csp',
  apply: 'build',
  transformIndexHtml: html => {
    if (!html.includes(CHARSET)) throw new Error('index.html: manca <meta charset>, non so dove mettere la CSP')
    return html.replace(CHARSET, `${CHARSET}\n    <meta http-equiv="Content-Security-Policy" content="${buildCsp()}" />`)
  },
  // Cloudflare Pages legge dist/_headers e manda queste intestazioni con ogni pagina (anche frame-ancestors,
  // che nel <meta> il browser ignora).
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: '_headers', source: buildHeadersFile(undefined, BASE) })
  },
})

// In locale il Worker finance-proxy non accetta localhost: Vite inoltra /__proxy al Worker
// presentandosi come il sito pubblicato (vale per npm run dev e npm run preview).
const proxy = {
  '/__proxy': {
    target: 'https://finance-proxy.andrea-kampa.workers.dev',
    changeOrigin: true,
    rewrite: (p: string) => '/' + p.replace(/^\/__proxy\/?/, ''),
    headers: { Origin: 'https://miogruzzolo.pages.dev' },
  },
}

export default defineConfig({
  base: BASE,
  define: { __APP_VERSION__: JSON.stringify(VERSION) },
  // Firebase (auth + database) pesa da solo ~450 kB non compressi (~170 kB gzip): è atteso.
  build: { chunkSizeWarningLimit: 800 },
  server: { proxy },
  preview: { proxy },
  plugins: [
    react(),
    csp(),
    VitePWA({
      // Aggiornamento automatico: il service worker nuovo prende subito il controllo (skipWaiting + clientsClaim).
      // La registrazione la fa src/lib/swUpdate.ts (controlli periodici, ricarica o banner), non lo script del plugin.
      registerType: 'autoUpdate',
      injectRegister: false,
      includeAssets: ['favicon.svg', 'apple-touch-icon-v2.png'],
      manifest: {
        name: 'Gruzzolo',
        short_name: 'Gruzzolo',
        description: 'Portafogli, PMC, simulazioni e cassetto fiscale',
        lang: 'it',
        start_url: BASE,
        scope: BASE,
        display: 'standalone',
        background_color: '#121219',
        theme_color: '#121219',
        icons: [
          { src: 'icon-192-v2.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512-v2.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512-v2.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Solo i file del sito vanno in cache: dati e prezzi arrivano sempre dalla rete.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: `${BASE}index.html`,
        // L'informativa pubblica (public/privacy.html) si apre com'è, anche con l'app installata.
        navigateFallbackDenylist: [/privacy\.html$/],
        // Gestione delle notifiche push (public/push-sw.js).
        importScripts: ['push-sw.js'],
        skipWaiting: true,
        clientsClaim: true,
        // Le cache delle versioni precedenti si buttano appena la nuova è attiva.
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
