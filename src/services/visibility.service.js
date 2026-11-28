import {EXPECTED,mergeSensors} from './sensor-merge.js';
import {withReserve,readHub,enabled as hubEnabled} from './hub-reserve.js';
/**
 * Solo visibilimetri selezionati vePORTO. Il recupero è controllato
 * dall'impostazione server-side VEPORTO_ENABLED=true, senza token nel frontend.
 * Autenticazione e JWT restano esclusivamente sul server.
 */
const ROOT = 'https://veporto.it/pwa-api/v1';
const CACHE_MS = 60_000;
const ERROR_RETRY_MS = 60_000;
const MAX_BODY_BYTES = 200_000;
const MAX_AGE_MS = 25 * 60_000;
const TIMEOUT_MS = 12_000;

let token = null;
let tokenExpiresAt = 0;
let cache = null;
let lastAttempt = 0;
let flight = null;
let lastCheckOk=null;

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

async function authenticate(fetchFn, now, signal) {
  if (token && tokenExpiresAt > now + 60_000) return token;
  const response = await fetchFn(ROOT + '/auth', {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': 'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)' },
    body: JSON.stringify({ username: 'imbarcazione', password: null }),
    signal: signal || AbortSignal.timeout(TIMEOUT_MS)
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

// Le stazioni sono selezionate per nome e tipo di sensore (non per posizione
// nell'array ricevuto): alcuni nomi compaiono più volte con sensori diversi.
const VIS_STATIONS = [
  ["SAN SERVOLO", "San Servolo"],
  ["MARITTIMA", "Marittima"],
  ["SANT'ANDREA", "Sant'Andrea"]
];
function stationName(value) {
  return String(value || '').trim().toUpperCase().replace(/[’‘]/g, "'");
}
function ageIsStale(value, now) {
  const time = Date.parse(value || '');
  return !Number.isFinite(time) || now - time > MAX_AGE_MS || now - time < -5 * 60_000;
}
function reading(rows, key, type) {
  const time=row=>{const value=Date.parse(row?.ultimoDato||'');return Number.isFinite(value)?value:-Infinity;};
  for (const row of [...rows].sort((a,b)=>time(b)-time(a))) {
    if (stationName(row?.nome) !== key) continue;
    const item = Array.isArray(row.meterDetails)
      ? row.meterDetails.find(sensor => sensor?.tipo === type) : null;
    if (item) return { row, item };
  }
  return null;
}
function sourceTime(row) {
  const time = Date.parse(row?.ultimoDato || '');
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}
function numeric(value, maximum) {
  return typeof value === 'number' && Number.isFinite(value) &&
    value >= 0 && value <= maximum ? value : null;
}

export function parseVisibility(rows, now = Date.now()) {
  if (!Array.isArray(rows)) throw new Error('Formato stazioni vePORTO non riconosciuto');
  return VIS_STATIONS.map(([key, nome]) => {
    const hit = reading(rows, key, 'VISIBILIMETER');
    const value = hit ? numeric(hit.item.visibilita, 100_000) : null;
    const ultimoDato = hit ? sourceTime(hit.row) : null;
    return { nome, visibilita: value === null ? null : Math.round(value),
      ultimoDato, stale: value === null || ageIsStale(ultimoDato, now) };
  });
}

function snapshot(now, available, error = null) {
  if (!cache) return {
    enabled: true, available: false, fonte: 'vePORTO', updatedAt: null,
    checked_at:lastAttempt ? new Date(lastAttempt).toISOString() : null,
    last_check_ok:lastCheckOk,
    stazioni: [],
    error: error || 'Misure temporaneamente non disponibili'
  };
  // La freschezza è calcolata sull'ora del singolo sensore, non sulla cache.
  const mark = items => items.map(item => ({
    ...item,
    stale: item.stale || ageIsStale(item.ultimoDato, now)
  }));
  return {
    enabled:true, available:available && mark(cache.stazioni).some(item=>!item.stale&&Number.isFinite(item.visibilita)), fonte:'vePORTO',
    last_check_ok:lastCheckOk,
    updatedAt: cache.updatedAt, checked_at:lastAttempt ? new Date(lastAttempt).toISOString() : null,
    stazioni: mark(cache.stazioni),
    ...(error ? { error } : {})
  };
}

async function directRows(fetchFn, now) {
  const signal=AbortSignal.timeout(18_000);
  let jwt = await authenticate(fetchFn, now,signal);
  let response = await fetchFn(ROOT + '/meteo-station?limit=1000', {
    headers: { Accept: 'application/json', 'Cache-Control':'no-cache', 'User-Agent': 'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)', Authorization: 'Bearer ' + jwt },
    signal: signal || AbortSignal.timeout(TIMEOUT_MS)
  });
  if (response.status === 401) {
    token = null;
    tokenExpiresAt = 0;
    jwt = await authenticate(fetchFn, now,signal);
    response = await fetchFn(ROOT + '/meteo-station?limit=1000', {
      headers: { Accept: 'application/json', 'Cache-Control':'no-cache', 'User-Agent': 'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)', Authorization: 'Bearer ' + jwt },
      signal: signal || AbortSignal.timeout(TIMEOUT_MS)
    });
  }
  if (!response.ok) throw new Error('Misure vePORTO HTTP ' + response.status);
  return readJson(response);
}
async function download(fetchFn,now){
  const validate=rows=>{if(!Array.isArray(rows)||!parseVisibility(rows,now).some(item=>!item.stale))throw Error('Misura vePORTO non recente');return rows;};
  const url=ROOT+'/meteo-station?limit=1000';
  let rows=await withReserve(async()=>{const r=await directRows(fetchFn,now);return hubEnabled()?validate(r):r;},url,{fetchFn,maxBytes:MAX_BODY_BYTES,now,parse:body=>validate(JSON.parse(body))});
  if(hubEnabled()){const inspect=row=>{const id=String(row?.nome||'').trim().toUpperCase().replace(/[’‘]/g,"'");if(!EXPECTED.veporto.includes(id))return null;const p=parseVisibility([row],now).find(x=>x.ultimoDato&&Number.isFinite(x.visibilita));return {id,stamp:Date.parse(row?.ultimoDato||''),valid:Boolean(p&&!p.stale)};};if(mergeSensors(rows,[],inspect,EXPECTED.veporto,now,MAX_AGE_MS).missing.length){try{const reserve=await readHub(url,{fetchFn,maxBytes:MAX_BODY_BYTES,now});rows=mergeSensors(rows,reserve,inspect,EXPECTED.veporto,now,MAX_AGE_MS).rows;}catch{}}}
  const stazioni = parseVisibility(rows, now);
  lastCheckOk=true;
  cache = { updatedAt: new Date(now).toISOString(), stazioni, rows };
  const available=stazioni.some(item=>item.ultimoDato&&!item.stale);
  return snapshot(now, available,available?null:'Nessun visibilimetro selezionato vePORTO recente');
}

export async function getVisibility({ fetchFn = fetch, now = Date.now(), enabled = process.env.VEPORTO_ENABLED === 'true' } = {}) {
  if (!enabled) return { enabled: false, available: false, fonte: 'vePORTO', updatedAt: null, stazioni: [] };
  if (cache && now - Date.parse(cache.updatedAt) < CACHE_MS) return snapshot(now, true);
  if (flight) return flight;
  if (lastAttempt && now - lastAttempt < ERROR_RETRY_MS) return snapshot(now, false, 'Fonte temporaneamente non raggiungibile');
  lastAttempt = now;
  flight = download(fetchFn, now)
    .catch(error => {
      lastCheckOk=false;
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
  flight = null;lastCheckOk=null;
}


export function visibilityHistoryRows(now=Date.now(),rows=cache?.rows||[]) {
  return rows.flatMap(row=>parseVisibility([row],now).flatMap(reading=>{
    const time=Date.parse(reading.ultimoDato);
    return Number.isFinite(reading.visibilita)&&Number.isFinite(time)&&time>=now-48*3600000&&time<=now+5*60000 ?
      [{source:'veporto',metric:'visibilita',station:reading.nome,observedAt:reading.ultimoDato,value:reading.visibilita}]:[];
  }));
}
