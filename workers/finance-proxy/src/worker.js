// finance-proxy — Cloudflare Worker di Gruzzolo.
//   GET  /?url=<indirizzo>  proxy CORS, SOLO verso i domini in ALLOWED_HOSTS
//   POST /chat              assistente AI (Gemini) con la chiave dell'utente (BYOK, mai salvata)
//   POST /flex              report Flex di IBKR per un invitato: il token arriva nel corpo, si inoltra a IBKR e non si
//                           salva né si scrive nei log (IBKR non accetta chiamate dirette dal browser)
//   GET  /logo?s=<simbolo>  logo del titolo preso qui dalle fonti in LOGO_SOURCES: così l'indirizzo IP di chi
//                           usa Gruzzolo non arriva a siti terzi (privacy), il browser parla solo con noi
// Entrambi rispondono solo alle pagine servite dai domini in ALLOWED_ORIGINS (niente localhost:
// in locale la v2 passa dall'inoltro di Vite, vedi app/vite.config.ts) e hanno un limite di
// richieste al minuto per indirizzo IP (binding PROXY_LIMIT e CHAT_LIMIT in wrangler.jsonc).
// Nota: l'origine la può falsificare chiunque fuori dal browser; il limite è la difesa vera.

const ALLOWED_ORIGINS = ['https://miogruzzolo.pages.dev'];

// Unici domini che il proxy può contattare (quelli usati dal sito)
const ALLOWED_HOSTS = new Set([
  'query1.finance.yahoo.com',
  'query2.finance.yahoo.com',
  'open.er-api.com',
  'tassidicambio.bancaditalia.it',
]);

const isAllowedOrigin = (origin) => ALLOWED_ORIGINS.includes(origin);

const cors = (origin, methods, extra = {}) => ({
  'Access-Control-Allow-Origin': isAllowedOrigin(origin) ? origin : ALLOWED_ORIGINS[0],
  'Access-Control-Allow-Methods': methods,
  'Access-Control-Allow-Headers': 'Content-Type, X-Gemini-Key',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
  ...extra,
});

const json = (origin, methods, obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: cors(origin, methods, { 'Content-Type': 'application/json' }),
  });

// ---- LIMITE DI RICHIESTE ----

// true se la richiesta supera il limite. Chiave = indirizzo IP del client.
// Senza binding (configurazione sbagliata) il limite non si applica ma lo si segnala nei log.
async function overLimit(limiter, request, name) {
  if (!limiter) {
    console.warn(`limite ${name} non configurato`);
    return false;
  }
  const ip = request.headers.get('CF-Connecting-IP') || 'sconosciuto';
  const { success } = await limiter.limit({ key: ip });
  return !success;
}

const tooMany = (origin, methods) =>
  new Response(JSON.stringify({ error: 'troppe_richieste' }), {
    status: 429,
    headers: cors(origin, methods, { 'Content-Type': 'application/json', 'Retry-After': '60' }),
  });

// ---- PROXY ----

async function handleProxy(request, env, origin) {
  const M = 'GET, OPTIONS';
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin, M) });
  if (await overLimit(env.PROXY_LIMIT, request, 'PROXY_LIMIT')) return tooMany(origin, M);
  if (!isAllowedOrigin(origin)) return json(origin, M, { error: 'origine non consentita' }, 403);
  if (request.method !== 'GET') return json(origin, M, { error: 'metodo non consentito' }, 405);

  const raw = new URL(request.url).searchParams.get('url');
  if (!raw) return json(origin, M, { error: 'missing url param' }, 400);

  let target;
  try {
    // Doppia decodifica come nella versione precedente: il sito codifica una volta,
    // e alcuni ticker (es. ^VIX) arrivano già codificati all'interno.
    target = new URL(decodeURIComponent(raw));
  } catch {
    return json(origin, M, { error: 'url non valido' }, 400);
  }
  if (target.protocol !== 'https:' || !ALLOWED_HOSTS.has(target.hostname)) {
    return json(origin, M, { error: 'dominio non consentito' }, 403);
  }

  try {
    const response = await fetch(target.toString(), {
      headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      redirect: 'manual', // nessun redirect verso domini non autorizzati
      signal: AbortSignal.timeout(15000),
    });
    const body = await response.text();
    return new Response(body, {
      status: response.status,
      headers: cors(origin, M, { 'Content-Type': 'application/json' }),
    });
  } catch (e) {
    return json(origin, M, { error: e.message }, 500);
  }
}

// ---- LOGHI DEI TITOLI ----

// Fonti pubbliche provate in ordine (come faceva prima il browser in app/src/components/TickerLogo.tsx).
export const LOGO_SOURCES = [
  (s) => `https://financialmodelingprep.com/image-stock/${s}.png`,
  (s) => `https://assets.parqet.com/logos/symbol/${s}?format=jpg`,
  (s) => `https://eodhd.com/img/logos/US/${s}.png`,
];
const LOGO_MAX_BYTES = 300_000;
// Un logo cambia di rado: un mese nella cache di Cloudflare e una settimana nel browser.
const LOGO_CACHE = 'public, max-age=604800, s-maxage=2592000';

// Le immagini (<img>) non mandano l'intestazione Origin: qui niente controllo dell'origine,
// ma simbolo con forma fissa, solo immagini come risposta e lo stesso limite per IP del proxy.
async function handleLogo(request, env) {
  if (request.method !== 'GET') return new Response(null, { status: 405 });
  const symbol = new URL(request.url).searchParams.get('s') || '';
  if (!/^[A-Z0-9]{1,6}$/.test(symbol)) return new Response(null, { status: 400 });

  const cache = globalThis.caches?.default;
  const key = new Request(`https://logo.cache/${symbol}`);
  const hit = cache && (await cache.match(key));
  if (hit) return hit;
  if (await overLimit(env.PROXY_LIMIT, request, 'PROXY_LIMIT')) return new Response(null, { status: 429, headers: { 'Retry-After': '60' } });

  for (const source of LOGO_SOURCES) {
    try {
      const r = await fetch(source(symbol), { redirect: 'manual', signal: AbortSignal.timeout(8000) });
      const type = r.headers.get('Content-Type') || '';
      if (!r.ok || !/^image\/(png|jpeg|webp|gif)$/.test(type.split(';')[0].trim())) continue;
      const body = await r.arrayBuffer();
      if (body.byteLength < 100 || body.byteLength > LOGO_MAX_BYTES) continue;
      const res = new Response(body, {
        headers: {
          'Content-Type': type,
          'Cache-Control': LOGO_CACHE,
          'X-Content-Type-Options': 'nosniff',
          'Cross-Origin-Resource-Policy': 'cross-origin',
        },
      });
      if (cache) await cache.put(key, res.clone()).catch(() => {});
      return res;
    } catch {
      // fonte lenta o irraggiungibile: si prova la successiva
    }
  }
  // Nessuna fonte: l'app mostra le iniziali. Si ricorda per un giorno per non richiedere di continuo.
  const miss = new Response(null, { status: 404, headers: { 'Cache-Control': 'public, max-age=86400' } });
  if (cache) await cache.put(key, miss.clone()).catch(() => {});
  return miss;
}

// ---- REPORT FLEX DI IBKR (invitati) ----

// Lo scarico dei dati IBKR degli invitati avviene nella loro app, perché solo lì si possono cifrare con la loro chiave.
// Qui si fa solo da ponte: una chiamata alla volta (SendRequest o GetStatement), l'attesa fra le due la fa l'app.
// Token e numeri non si salvano e non si scrivono nei log; la risposta di IBKR passa così com'è (XML).
const IBKR_FLEX = 'https://ndcdyn.interactivebrokers.com/AccountManagement/FlexWebService';
const FLEX_MAX_BYTES = 8_000_000;

async function handleFlex(request, env, origin) {
  const M = 'POST, OPTIONS';
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin, M) });
  if (await overLimit(env.FLEX_LIMIT, request, 'FLEX_LIMIT')) return tooMany(origin, M);
  if (request.method !== 'POST') return json(origin, M, { error: 'metodo non consentito' }, 405);
  if (!isAllowedOrigin(origin)) return json(origin, M, { error: 'origine non consentita' }, 403);

  let p;
  try { p = await request.json(); } catch { return json(origin, M, { error: 'JSON non valido' }, 400); }
  const step = p?.step === 'send' ? 'SendRequest' : p?.step === 'get' ? 'GetStatement' : null;
  const token = typeof p?.token === 'string' ? p.token.trim() : '';
  const q = typeof p?.q === 'string' ? p.q.trim() : '';
  if (!step) return json(origin, M, { error: 'passo non valido' }, 400);
  if (!/^[A-Za-z0-9]{10,64}$/.test(token)) return json(origin, M, { error: 'token_non_valido' }, 400);
  if (!/^[0-9]{1,20}$/.test(q)) return json(origin, M, { error: 'numero_non_valido' }, 400);

  try {
    const r = await fetch(`${IBKR_FLEX}/${step}?${new URLSearchParams({ t: token, q, v: '3' })}`, {
      headers: { 'User-Agent': 'gruzzolo/1.0' },
      redirect: 'manual',
      signal: AbortSignal.timeout(25000),
    });
    const body = await r.text();
    if (body.length > FLEX_MAX_BYTES) return json(origin, M, { error: 'report_troppo_grande' }, 502);
    return new Response(body, {
      status: r.ok ? 200 : 502,
      headers: cors(origin, M, { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'no-store' }),
    });
  } catch {
    return json(origin, M, { error: 'ibkr_non_raggiungibile' }, 502);
  }
}

// ---- AI CHAT (multiutente, BYOK) ----

const SYSTEM_PROMPT = `Sei l'assistente di un tracker di portafoglio personale (investitore italiano).
Rispondi in italiano, in modo conciso, con numeri e tabelle quando utile.
Per pesi, P/L, drawdown e prezzi usa SOLO i dati forniti nel contesto: se un dato manca, dillo.
Non inventare prezzi o notizie. Evidenzia rischi e incertezze: la tua è analisi, non consulenza finanziaria.`;

// I modelli Gemini recenti "ragionano" prima di rispondere e quei token si contano dentro maxOutputTokens:
// con un tetto basso il ragionamento lo consumava quasi tutto e la risposta arrivava vuota o tronca.
// Quindi: tetto alto e ragionamento contenuto (parametro diverso tra Gemini 3 e 2.5).
const MAX_OUTPUT_TOKENS = 8192;
export function thinkingConfig(model) {
  if (/^gemini-[3-9]/.test(model)) return { thinkingLevel: 'low' };
  if (/^gemini-2\.5/.test(model)) return { thinkingBudget: 1024 };
  return undefined;
}

function callGemini(model, body, key, withThinking = true) {
  const thinking = withThinking && thinkingConfig(model);
  const full = thinking ? { ...body, generationConfig: { ...body.generationConfig, thinkingConfig: thinking } } : body;
  return fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(full),
  });
}

/** Testo della risposta di Gemini: unisce tutte le parti, salta i "pensieri" e segnala se è stata interrotta. */
export function readAnswer(data) {
  const cand = data?.candidates?.[0];
  const answer = (cand?.content?.parts || [])
    .filter((x) => !x.thought)
    .map((x) => x.text || '')
    .join('')
    .trim();
  const truncated = cand?.finishReason === 'MAX_TOKENS';
  if (!answer) {
    const blocked = data?.promptFeedback?.blockReason || ['SAFETY', 'RECITATION', 'PROHIBITED_CONTENT'].includes(cand?.finishReason);
    return { answer: '', truncated, reason: blocked ? 'bloccata' : truncated ? 'troppo_lunga' : 'vuota' };
  }
  return { answer, truncated };
}

async function handleChat(request, env, origin) {
  const M = 'POST, OPTIONS';
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin, M) });
  if (await overLimit(env.CHAT_LIMIT, request, 'CHAT_LIMIT')) return tooMany(origin, M);
  if (request.method !== 'POST') return json(origin, M, { error: 'metodo non consentito' }, 405);
  if (!isAllowedOrigin(origin)) return json(origin, M, { error: 'origine non consentita' }, 403);

  const key = (request.headers.get('X-Gemini-Key') || '').trim();
  if (!/^[A-Za-z0-9._-]{20,300}$/.test(key)) return json(origin, M, { error: 'chiave_mancante' }, 401);

  let p;
  try { p = await request.json(); } catch { return json(origin, M, { error: 'JSON non valido' }, 400); }

  const question = typeof p.question === 'string' ? p.question.trim() : '';
  if (!question || question.length > 2000) return json(origin, M, { error: 'domanda non valida' }, 400);

  const ctx = JSON.stringify(p.context || {}).slice(0, 30000);
  const history = (Array.isArray(p.history) ? p.history : []).slice(-6).map((m) => ({
    role: m.role === 'model' ? 'model' : 'user',
    parts: [{ text: String(m.text || '').slice(0, 2000) }],
  }));

  const body = {
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    contents: [
      ...history,
      { role: 'user', parts: [{ text: `DATI PORTAFOGLIO (JSON):\n${ctx}\n\nDOMANDA: ${question}` }] },
    ],
    generationConfig: { maxOutputTokens: MAX_OUTPUT_TOKENS, temperature: 0.4 },
  };

  const models = [env.GEMINI_MODEL || 'gemini-3.5-flash', env.GEMINI_MODEL_FALLBACK].filter(Boolean);
  let lastStatus = 500;
  let lastDetail = '';
  for (const model of models) {
    let r = await callGemini(model, body, key);
    if (r.status === 503) {
      await new Promise((res) => setTimeout(res, 1500));
      r = await callGemini(model, body, key);
    }
    // Se il modello non accetta il parametro sul ragionamento, si riprova senza (la chiave non c'entra).
    if (r.status === 400 && thinkingConfig(model)) {
      const retry = await callGemini(model, body, key, false);
      if (retry.status !== 400) r = retry;
    }
    if (r.ok) {
      const { answer, truncated, reason } = readAnswer(await r.json().catch(() => null));
      if (!answer) return json(origin, M, { error: `risposta_${reason}`, model }, 502);
      return json(origin, M, { answer, truncated, model });
    }
    lastStatus = r.status;
    lastDetail = (await r.text().catch(() => '')).slice(0, 300);
    if ([400, 401, 403].includes(r.status)) return json(origin, M, { error: 'chiave_non_valida', status: r.status }, 401);
    if (![404, 429, 500, 503].includes(r.status)) break;
  }
  const quota = lastStatus === 429 ? 'quota_esaurita' : 'gemini_non_disponibile';
  return json(origin, M, { error: quota, status: lastStatus, detail: lastDetail }, 502);
}

// ---- WORKER ----

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const { pathname } = new URL(request.url);
    if (pathname === '/chat') return handleChat(request, env, origin);
    if (pathname === '/flex') return handleFlex(request, env, origin);
    if (pathname === '/logo') return handleLogo(request, env);
    return handleProxy(request, env, origin);
  },
};
