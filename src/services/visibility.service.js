/**
 * Visibilimetri vePORTO. La fonte esterna è disabilitata finché il gestore
 * non conferma le condizioni per il riutilizzo automatico dei dati.
 * Autenticazione e JWT restano esclusivamente sul server.
 */
const ROOT = 'https://veporto.it/pwa-api/v1';
const CACHE_MS = 5 * 60_000;
const ERROR_RETRY_MS = 60_000;
const MAX_BODY_BYTES = 200_000;
const MAX_AGE_MS = 25 * 60_000;
const TIMEOUT_MS = 12_000;

let token = null;
let tokenExpiresAt = 0;
let cache = null;
let lastAttempt = 0;
let flight = null;

async function readJson(response) {
  const length = Number(response.headers.get('content-length'));
  if (length > MAX_BODY_BYTES) throw new Error('Risposta vePORTO oltre il limite');
  if (!response.body) throw new Error('Risposta vePORTO vuota');
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let done = false;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) { done = true; break; }
      total += chunk.value.byteLength;
      if (total > MAX_BODY_BYTES) throw new Error('Risposta vePORTO oltre il limite');
      chunks.push(chunk.value);
    }
  } finally {
    if (!done) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return JSON.parse(Buffer.concat(chunks, total).toString('utf8'));
}

async function authenticate(fetchFn, now) {
  if (token && tokenExpiresAt > now + 60_000) return token;
  const response = await fetchFn(ROOT + '/auth', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'imbarcazione', password: null }),
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (!response.ok) throw new Error('Autenticazione vePORTO HTTP ' + response.status);
  const header = response.headers.get('authorization');
  const value = (header || '').replace(/^Bearer\s+/i, '').trim();
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error('JWT vePORTO mancante o non valido');
  }
  let expiresAt = now + 13 * 60_000;
  try {
    const payload = JSON.parse(Buffer.from(value.split('.')[1], 'base64url').toString('utf8'));
    if (Number.isFinite(payload.exp)) expiresAt = Math.min(expiresAt, payload.exp * 1000 - 30_000);
  } catch { throw new Error('Scadenza JWT vePORTO non leggibile'); }
  if (expiresAt <= now) throw new Error('JWT vePORTO già scaduto');
  token = value;
  tokenExpiresAt = expiresAt;
  return token;
}

export function parseVisibility(rows, now = Date.now()) {
  if (!Array.isArray(rows)) throw new Error('Formato stazioni vePORTO non riconosciuto');
  return rows.flatMap(row => {
    const sensori = Array.isArray(row?.meterDetails) ? row.meterDetails : [];
    const time = Date.parse(row?.ultimoDato || '');
    if (!Number.isFinite(time)) return [];
    return sensori.filter(s => s?.tipo === 'VISIBILIMETER').flatMap(s => {
      const value = s.visibilita;
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100_000) return [];
      const age = now - time;
      return [{
        nome: String(row.nome || '').slice(0, 100),
        visibilita: Math.round(value),
        ultimoDato: new Date(time).toISOString(),
        latitudine: Number.isFinite(row.latitudine) ? row.latitudine : null,
        longitudine: Number.isFinite(row.longitudine) ? row.longitudine : null,
        stale: age > MAX_AGE_MS || age < -5 * 60_000
      }];
    });
  }).filter(s => s.nome).sort((a, b) => a.visibilita - b.visibilita || a.nome.localeCompare(b.nome, 'it'));
}

function snapshot(now, available, error = null) {
  if (!cache) return {
    enabled: true, available: false, fonte: 'vePORTO', updatedAt: null,
    stazioni: [], error: error || 'Misure temporaneamente non disponibili'
  };
  return {
    enabled: true, available, fonte: 'vePORTO',
    updatedAt: cache.updatedAt,
    stazioni: cache.stazioni.map(s => ({
      ...s, stale: !available || now - Date.parse(s.ultimoDato) > MAX_AGE_MS ||
        now - Date.parse(s.ultimoDato) < -5 * 60_000
    })),
    ...(error ? { error } : {})
  };
}

async function download(fetchFn, now) {
  let jwt = await authenticate(fetchFn, now);
  let response = await fetchFn(ROOT + '/meteo-station?limit=1000', {
    headers: { Accept: 'application/json', Authorization: 'Bearer ' + jwt },
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  if (response.status === 401) {
    token = null;
    tokenExpiresAt = 0;
    jwt = await authenticate(fetchFn, now);
    response = await fetchFn(ROOT + '/meteo-station?limit=1000', {
      headers: { Accept: 'application/json', Authorization: 'Bearer ' + jwt },
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
  }
  if (!response.ok) throw new Error('Misure vePORTO HTTP ' + response.status);
  const stazioni = parseVisibility(await readJson(response), now);
  if (!stazioni.length) throw new Error('Nessun visibilimetro vePORTO valido');
  cache = { updatedAt: new Date(now).toISOString(), stazioni };
  return snapshot(now, true);
}

export async function getVisibility({ fetchFn = fetch, now = Date.now(), enabled = process.env.VEPORTO_ENABLED === 'true' } = {}) {
  if (!enabled) return { enabled: false, available: false, fonte: 'vePORTO', updatedAt: null, stazioni: [] };
  if (cache && now - Date.parse(cache.updatedAt) < CACHE_MS) return snapshot(now, true);
  if (flight) return flight;
  if (lastAttempt && now - lastAttempt < ERROR_RETRY_MS) return snapshot(now, false, 'Fonte temporaneamente non raggiungibile');
  lastAttempt = now;
  flight = download(fetchFn, now)
    .catch(error => {
      // Non esporre mai JWT o contenuti della risposta nei log.
      console.warn('Visibilità vePORTO:', error.message);
      return snapshot(now, false, 'Fonte temporaneamente non raggiungibile');
    })
    .finally(() => { flight = null; });
  return flight;
}

export function resetVisibilityForTest() {
  token = null;
  tokenExpiresAt = 0;
  cache = null;
  lastAttempt = 0;
  flight = null;
}
