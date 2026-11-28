import {EXPECTED,mergeSensors} from './sensor-merge.js';
import {withReserve,readHub,enabled as hubEnabled} from './hub-reserve.js';
/**
 * CPSM Comune di Venezia — dati meteo-marini pubblicati come Open Data.
 * Vento: 1039 San Giorgio, 1029 Venezia Misericordia,
 * 1047 Portuale Marittima, 1049 Portuale Sant'Andrea.
 * Pressione: 1026 Palazzo Cavalli. Acqua: 1025 Punta Salute.
 * Umidità e temperatura aria: 1026 Palazzo Cavalli e 1039 San Giorgio.
 * Misure in ora solare fissa UTC+1.
 * I feed sono automatici e non validati; -999 e campi assenti sono null.
 */
import { cpsmGate } from './cpsm-access.js';
const ROOT = 'https://dati.venezia.it/sites/default/files/dataset/opendata/';
const SOURCES = Object.freeze({
  vento: 'vento.json',
  pressione: 'pressione.json',
  tempacqua: 'tempacqua.json',
  umidita: 'umidita.json',
  temparia: 'temparia.json'
});
const CACHE_MS = 60_000;
const RETRY_MS = 60_000;
const MAX_AGE_MS = 25 * 60_000;
const MAX_BYTES = 200_000;
const WIND_STATIONS = Object.freeze([
  ['1039', 'San Giorgio'],
  ['1029', 'Misericordia'],
  ['1047', 'Marittima'],
  ['1049', "Sant'Andrea"]
]);
const AIR_STATIONS = Object.freeze([
  ['1026', 'Palazzo Cavalli'],
  ['1039', 'San Giorgio']
]);
let cache = null;
let lastAttempt = 0;
let inFlight = null;
const validators=new Map();

// I timestamp ufficiali sono sempre UTC+1, non il fuso Europe/Rome.
export function parseCpsmTime(value) {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)$/.exec(value.trim());
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match.map(Number);
  const millis = Date.UTC(year, month - 1, day, hour - 1, minute, second);
  const check = new Date(millis + 60 * 60_000);
  if (check.getUTCFullYear() !== year || check.getUTCMonth() + 1 !== month ||
      check.getUTCDate() !== day || check.getUTCHours() !== hour ||
      check.getUTCMinutes() !== minute || check.getUTCSeconds() !== second) return null;
  return new Date(millis).toISOString();
}
function validNumber(value, min, max) {
  const match = /^\s*(-?\d+(?:[.,]\d+)?)\s*(?:°C|hPa|%|W\/mq|W\/m2)?\s*$/i.exec(String(value ?? ''));
  if (!match) return null;
  const n = Number(match[1].replace(',', '.'));
  return Number.isFinite(n) && n !== -999 && n >= min && n <= max ? n : null;
}
function stale(time, now) {
  const timeMs = Date.parse(time || '');
  return !Number.isFinite(timeMs) || timeMs > now + 5 * 60_000 || now - timeMs > MAX_AGE_MS;
}
function rowFor(rows, id) {
  if (!Array.isArray(rows)) return null;
  // Stesso sensore: scegli la rilevazione realmente più recente dal timestamp,
  // indipendentemente dall'ordine delle righe restituito dall'Open Data.
  // Non rimpiazzare una lettura nuova senza valore con una vecchia spacciata
  // per attuale: la mancanza deve essere segnalata.
  const matching = rows.filter(x => String(x?.ID_stazione ?? '').trim() === id);
  return matching.reduce((latest, item) => {
    const timestamp = parseCpsmTime(item?.data);
    if (!timestamp) return latest;
    const ms = Date.parse(timestamp);
    return !latest || ms > latest.ms ? { row: item, ms } : latest;
  }, null)?.row || matching.at(-1) || null;
}
function scalar(rows, id, min, max, now) {
  const row = rowFor(rows, id);
  const ultimoDato = parseCpsmTime(row?.data);
  const valore = validNumber(row?.valore, min, max);
  return { valore, ultimoDato, stale: valore === null || stale(ultimoDato, now) };
}
function kmh(ms) { return ms === null ? null : Math.round(ms * 3.6 * 10) / 10; }

export function parseCpsmWind(rows, now = Date.now(), id = '1039', nome = 'San Giorgio') {
  const row = rowFor(rows, id);
  const ultimoDato = parseCpsmTime(row?.data);
  const value = typeof row?.valore === 'string' ? row.valore : '';
  // Formato ufficiale: "76 gradi, 5.5 m/s, 7.6 m/s".
  // Accetta anche gradi/°, spazi Unicode e virgole decimali senza confondere
  // media e raffica; rifiuta testi con numero di campi inatteso.
  const normalized = value.replace(/[\u00a0\u202f]/g, ' ');
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*(?:gradi|°|deg)\s*,\s*(-?\d+(?:[.,]\d+)?)\s*m\s*\/\s*s\s*,\s*(-?\d+(?:[.,]\d+)?)\s*m\s*\/\s*s\s*$/i.exec(normalized);
  const direzione = match ? validNumber(match[1], 0, 360) : null;
  const avg = match ? validNumber(match[2], 0, 150) : null;
  const max = match ? validNumber(match[3], 0, 150) : null;
  return { nome, direzione, velocitaKmh: kmh(avg), rafficaKmh: kmh(max),
    ultimoDato, stale: avg === null || stale(ultimoDato, now) };
}
export function parseCpsmData(data, now = Date.now()) {
  const measurement = (rows, id, nome, min, max) => ({
    nome, ...scalar(rows, id, min, max, now)
  });
  const categories = {
    vento: WIND_STATIONS.map(([id, nome]) => parseCpsmWind(data.vento, now, id, nome)),
    pressione: [measurement(data.pressione, '1026', 'Palazzo Cavalli', 850, 1100)],
    tempacqua: [measurement(data.tempacqua, '1025', 'Punta Salute', -5, 45)],
    umidita: AIR_STATIONS.map(([id, nome]) => measurement(data.umidita, id, nome, 0, 100)),
    temparia: AIR_STATIONS.map(([id, nome]) => measurement(data.temparia, id, nome, -50, 60))
  };
  return { categorie: categories };
}
async function fetchJson(url, fetchFn) {
  return cpsmGate.run(async check => {
  const prior=validators.get(url);
  const response = await check(await fetchFn(url, { headers: { Accept: 'application/json', 'User-Agent': 'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)', 'Cache-Control':'no-cache',
    ...(prior?.etag ? {'If-None-Match':prior.etag} : {}), ...(prior?.modified ? {'If-Modified-Since':prior.modified} : {}) },
    signal: AbortSignal.timeout(12_000), redirect:'error' }));
  if(response.status===304 && prior)return prior.rows;
  if (!response.ok) { try { await response.body?.cancel(); } catch {} throw new Error('CPSM HTTP ' + response.status); }
  if (Number(response.headers.get('content-length')) > MAX_BYTES) throw new Error('CPSM risposta eccessiva');
  if (!response.body) throw new Error('CPSM risposta vuota');
  const reader = response.body.getReader();
  let bytes = 0;
  const chunks = [];
  let complete = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) { complete = true; break; }
      bytes += value.length;
      if (bytes > MAX_BYTES) throw new Error('CPSM risposta eccessiva');
      chunks.push(value);
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  const result = JSON.parse(Buffer.concat(chunks, bytes).toString('utf8'));
  if (!Array.isArray(result)) throw new Error('CPSM formato JSON non valido');
  validators.set(url,{etag:response.headers.get('etag'),modified:response.headers.get('last-modified'),rows:result});
  return result;
  },2);
}
function refreshedSnapshot(now) {
  const updated = parseCpsmData(cache?.raw || {}, now);
  return { fonte: 'Centro Maree · Comune di Venezia (Open Data)',
    updatedAt: cache?.updatedAt || null, checked_at:lastAttempt?new Date(lastAttempt).toISOString():null,
    checks:cache?.checks || {},
    categorie: updated.categorie,
    available: Object.values(updated.categorie).some(items => items.some(item => !item.stale)) };
}
export async function getCpsmData({ fetchFn = fetch, now = Date.now() } = {}) {
  if (cache && now - Date.parse(cache.updatedAt) < CACHE_MS) return refreshedSnapshot(now);
  if (inFlight) return inFlight;
  if (!hubEnabled() && Date.now() < cpsmGate.state.until && cache && Object.values(cache.checks || {}).every(x=>!x.ok)) return refreshedSnapshot(now);
  if (lastAttempt && now - lastAttempt < RETRY_MS) return refreshedSnapshot(now);
  lastAttempt = now;
  inFlight = (async () => {
    const checks={};
    const entries = await Promise.all(Object.entries(SOURCES).map(async ([key, name]) => {
      try { const validate=rows=>{if(!Array.isArray(rows)||!parseCpsmData({[key]:rows},now).categorie[key].some(item=>!item.stale))throw Error('Misura CPSM non recente');return rows;};let rows=await withReserve(async()=>{const r=await fetchJson(ROOT+name,fetchFn);return hubEnabled()?validate(r):r;},ROOT+name,{fetchFn,maxBytes:MAX_BYTES,now,parse:body=>validate(JSON.parse(body))});if(hubEnabled()){const inspect=row=>{const id=String(row?.ID_stazione??'').trim(),stamp=Date.parse(parseCpsmTime(row?.data));if(!EXPECTED[key].includes(id))return null;const p=parseCpsmData({[key]:[row]},now).categorie[key].find(x=>x.ultimoDato===parseCpsmTime(row?.data));return {id,stamp,valid:Boolean(p&&!p.stale)};};if(mergeSensors(rows,[],inspect,EXPECTED[key],now,MAX_AGE_MS).missing.length){try{const reserve=await readHub(ROOT+name,{fetchFn,maxBytes:MAX_BYTES,now});rows=mergeSensors(rows,reserve,inspect,EXPECTED[key],now,MAX_AGE_MS).rows;}catch{}}}checks[key]={checked_at:new Date(now).toISOString(),ok:true};return [key,rows]; }
      catch (error) {
        checks[key]={checked_at:new Date(now).toISOString(),ok:false};
        console.warn('CPSM ' + key + ': ' + error.message);
        return [key, cache?.raw?.[key] ?? []];
      }
    }));
    cache = { updatedAt: new Date(now).toISOString(), raw: Object.fromEntries(entries), checks };
    return refreshedSnapshot(now);
  })().finally(() => { inFlight = null; });
  return inFlight;
}
export function resetCpsmForTest() { cache = null; lastAttempt = 0; inFlight = null; validators.clear(); }

// Lo storico usa tutti i campioni pubblicati, non solo il più recente di
// ciascun sensore. Il timestamp originale resta la chiave di deduplicazione.
export function cpsmHistoryRows(now=Date.now(),raw=cache?.raw||{}) {
  const result=[];
  for(const [metric,rows] of Object.entries(raw)) for(const row of rows) {
    const time=parseCpsmTime(row?.data), timestamp=Date.parse(time);
    if(!Number.isFinite(timestamp)||timestamp>now+5*60_000||timestamp<now-48*3600_000)continue;
    const parsed=parseCpsmData({[metric]:[row]},timestamp).categorie[metric] || [];
    for(const reading of parsed) {
      const wind=metric==='vento', value=wind?reading.velocitaKmh:reading.valore;
      if(!Number.isFinite(value)||reading.ultimoDato!==time)continue;
      result.push({source:'cpsm',metric,station:reading.nome,observedAt:time,value,
        gust:wind?reading.rafficaKmh:null,direction:wind?reading.direzione:null});
    }
  }
  return result;
}

