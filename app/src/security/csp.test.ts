import { describe, expect, it } from 'vitest'
import { buildCsp, buildHeadersFile, cacheRules, CSP_DIRECTIVES, IMMUTABLE, NO_CACHE, SECURITY_HEADERS } from './csp'

describe('Content Security Policy', () => {
  const csp = buildCsp()
  const directive = (name: string) => csp.split('; ').find(d => d.startsWith(`${name} `)) ?? ''

  it('accetta solo il codice dell’app: niente script in linea, eval o siti esterni', () => {
    expect(directive('script-src')).toBe("script-src 'self' https://*.europe-west1.firebasedatabase.app http://127.0.0.1:9000")
    expect(csp).not.toContain('unsafe-inline')
    expect(csp).not.toContain('unsafe-eval')
    expect(directive('object-src')).toBe("object-src 'none'")
  })

  it('non contiene jolly generici', () => {
    for (const values of Object.values(CSP_DIRECTIVES)) {
      for (const v of values) expect(['*', 'https:', 'http:', 'wss:']).not.toContain(v)
    }
  })

  it('permette le connessioni che servono all’app', () => {
    const connect = directive('connect-src')
    expect(connect).toContain('https://finance-proxy.andrea-kampa.workers.dev')
    expect(connect).toContain('https://identitytoolkit.googleapis.com')
    expect(connect).toContain('wss://*.europe-west1.firebasedatabase.app')
  })

  it('prende i loghi solo dal nostro Worker, mai da siti terzi (privacy: l’IP non esce)', () => {
    const img = directive('img-src')
    expect(img).toContain('https://finance-proxy.andrea-kampa.workers.dev')
    for (const host of ['financialmodelingprep.com', 'assets.parqet.com', 'eodhd.com']) expect(img).not.toContain(host)
  })

  it('non ammette caratteri da altri siti né servizi di Google Fonts o di statistiche', () => {
    expect(directive('font-src')).toBe("font-src 'self'")
    const all = Object.values(CSP_DIRECTIVES).flat().join(' ')
    for (const host of ['fonts.googleapis.com', 'fonts.gstatic.com', 'google-analytics.com', 'googletagmanager.com']) expect(all).not.toContain(host)
  })
})

describe('Intestazioni di Cloudflare Pages (_headers)', () => {
  const file = buildHeadersFile()

  it('vale per tutte le pagine e vieta di mostrare il sito dentro altri siti', () => {
    expect(file.startsWith('/*\n')).toBe(true)
    expect(file).toContain("frame-ancestors 'none'")
    expect(file).toContain('  X-Frame-Options: DENY\n')
    expect(file).toContain('  X-Content-Type-Options: nosniff\n')
  })

  it('usa la stessa Content Security Policy del <meta>', () => {
    expect(SECURITY_HEADERS['Content-Security-Policy']?.startsWith(buildCsp())).toBe(true)
  })

  it('ogni intestazione sta su una riga sola', () => {
    for (const v of Object.values(SECURITY_HEADERS)) expect(v).not.toMatch(/[\r\n]/)
  })

  it('la pagina, il service worker e i suoi script si riscaricano sempre; i file con impronta restano un anno', () => {
    for (const path of ['/', '/index.html', '/sw.js', '/manifest.webmanifest', '/push-sw.js', '/workbox-*'])
      expect(file).toContain(`\n${path}\n  Cache-Control: ${NO_CACHE}\n`)
    expect(file).toContain(`\n/assets/*\n  Cache-Control: ${IMMUTABLE}\n`)
    expect(IMMUTABLE).toContain('immutable')
  })

  it('ogni percorso ha una sola regola di cache (Cloudflare unirebbe due valori)', () => {
    const paths = cacheRules().map(([p]) => p)
    expect(new Set(paths).size).toBe(paths.length)
    expect(file.split('\n').filter(l => l.includes('Cache-Control')).length).toBe(paths.length)
    expect(SECURITY_HEADERS['Cache-Control']).toBeUndefined()
  })

  it('con un indirizzo di base diverso le regole lo seguono', () => {
    expect(cacheRules('/portafoglio/v2/').map(([p]) => p)).toContain('/portafoglio/v2/sw.js')
  })
})
