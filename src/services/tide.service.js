import {withReserve,enabled as hubEnabled} from './hub-reserve.js';
import {createSourceLog} from './source-log.js';
const forecastLog=createSourceLog('Previsione Centro Maree');
import {readHistory} from './hub-history.js';
/**
 * Lettura marea dal feed open data del Centro Maree.
 * Il feed delle misure riporta i livelli in metri, quello delle previsioni
 * riporta gli estremali in centimetri. La cronologia usata dal grafico viene
 * mantenuta in SQLite e quindi inclusa nell'archivio cifrato di produzione.
 */
import db, { persistPendingWrites } from '../config/database.js';
import { withTideFreshness, MAX_TIDE_AGE_MS, TIDE_HORIZONS } from '../../public/js/tide-freshness.js';
import { createTideHttp } from './tide-http.js';
import { municipalFilesGate, createSourceGate } from './cpsm-access.js';
import { createActvTideReader, ACTV_URL } from './actv-tide.service.js';
import { createWebForecastReader, URL as WEB_FORECAST_URL, LICENSE_URL as WEB_FORECAST_LICENSE } from './cpsm-web-forecast.js';
import { parseTideTime } from './tide-time.js';
import { readIspraTide, ISPRA_STATION } from './ispra-tide.service.js';

const LEVEL_URL = 'https://dati.venezia.it/sites/default/files/dataset/opendata/livello.json';
const FORECAST_URL = 'https://dati.venezia.it/sites/default/files/dataset/opendata/previsione.json';
const HISTORY_URL = 'https://www.comune.venezia.it/sites/default/files/publicCPSM2/stazioni/temporeale/Punta_Salute.html';
const ARCHIVE_URL = 'https://www.comune.venezia.it/sites/default/files/publicCPSM2/stazioni/trimestrale/Stazione_PuntaSalute_CanalGrande.csv';
const CACHE_MS = 60 * 1000;
const HISTORY_MS = 6 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 1_000_000;
const MAX_MEASUREMENT_AGE_MS = MAX_TIDE_AGE_MS;
const MAX_FORECAST_AGE_MS = 72 * 60 * 60 * 1000;
const FORECAST_CACHE_KEY = 'tide_forecast_official_v1';
const readWebForecast=createWebForecastReader({gate:createSourceGate({gapMs:process.env.NODE_TEST_CONTEXT?0:10000}),userAgent:'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)'});
const readActv = createActvTideReader({readBody:response=>readLimited(response,500_000)});
const PREFERRED_STATIONS = ['Punta Salute Canal Grande', 'Punta Salute Canale Giudecca', 'Misericordia'];

let tideCache = { timestamp: 0, data: null };
let lastArchiveAt = 0;
let lastHistoryAt = 0;
let lastHistoryAttemptAt = 0;
let lastArchiveAttemptAt = 0;
let historyUnavailableUntil = 0;
let inFlight = null;
let collector = null, historyWork = null, hubHistoryWork=null;
let tableCache = { timestamp: 0, rows: [] }, tableInFlight = null;
let tableRetryAt = 0, tableError = null;

// The official HTML table remains useful when the JSON host returns a WAF
// page. Share the bounded request with history recovery; never renew timestamps.
async function readOfficialTable() {
  if (Date.now() - tableCache.timestamp < CACHE_MS) return tableCache.rows;
  if (Date.now() < tableRetryAt) throw tableError;
  if (!tableInFlight) tableInFlight = municipalFilesGate.run(async check => {
    const response = await check(await fetch(HISTORY_URL, {
      headers: { Accept: 'text/html', 'Cache-Control': 'no-cache', 'User-Agent': 'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)' },
      signal: AbortSignal.timeout(6_000), redirect:'error'
    }));
    if (!response.ok) { await response.body?.cancel(); throw new Error(`HTTP ${response.status}`); }
    const rows = parseRecentHistory(await readLimited(response, MAX_BODY_BYTES));
    if (!rows.length) throw new Error('Tabella Centro Maree non disponibile');
    tableCache = { timestamp: Date.now(), rows };
    return rows;
  },0).catch(error => {
    tableError = error;
    tableRetryAt = Math.max(Date.now() + CACHE_MS, error.retryAt || 0);
    throw error;
  }).finally(() => { tableInFlight = null; });
  return tableInFlight;
}

function currentTableReading(rows, now = Date.now()) {
  const latest = rows.filter(row => now - +row.observedAt >= -5 * 60_000 && now - +row.observedAt <= MAX_MEASUREMENT_AGE_MS)
    .sort((a, b) => b.observedAt - a.observedAt)[0];
  if (!latest) throw new Error('Tabella Centro Maree senza misure recenti');
  return { ...latest, station: 'Punta Salute Canal Grande · tabella ufficiale' };
}

function parseSourceDate(value) {
  return parseTideTime(value);
}

async function readLimited(response, maximum) {
  if (Number(response.headers.get('content-length')) > maximum) {
    await response.body?.cancel();
    throw new Error('Risposta Centro Maree oltre il limite consentito');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  let complete = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) { complete = true; break; }
      size += value.byteLength;
      if (size > maximum) throw new Error('Risposta Centro Maree oltre il limite consentito');
      chunks.push(value);
    }
  } finally {
    if (!complete) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  return Buffer.concat(chunks, size).toString('utf8');
}

const fetchJson = createTideHttp({ readBody:response => readLimited(response, MAX_BODY_BYTES) });

// Quando è accessibile, la tabella ufficiale ricostruisce le ultime 24 ore.
// Il sito del Comune può bloccare gli IP dei server: in quel caso restano
// utilizzabili le misure già raccolte e archiviate dall'applicazione.
export function parseRecentHistory(html, now = Date.now()) {
  const observations = [];
  for (const row of html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi) || []) {
    const cells = [...row.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)]
      .map(match => match[1].replace(/<[^>]*>/g, '').replace(/&nbsp;/gi, ' ').trim());
    if (cells.length < 2 || !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(cells[0])) continue;
    const observedAt = parseSourceDate(cells[0]);
    const level = valueInCentimetres(cells[1], 100);
    if (observedAt && level !== null && observedAt.getTime() >= now - 24 * 60 * 60 * 1000 && observedAt.getTime() <= now + 5 * 60 * 1000) {
      observations.push({ observedAt, level: Math.round(level) });
    }
  }
  return observations;
}

// Il CSV ufficiale di sei mesi può ricostruire le misure fino al suo ultimo
// aggiornamento. Non si inventano punti dopo quell'istante.
export function parseRecentCsv(csv, now = Date.now()) {
  const tail = csv.slice(-90_000);
  const observations = [];
  for (const line of tail.split(/\r?\n/)) {
    const [dateText, levelText] = line.split(';');
    if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(dateText || '')) continue;
    const observedAt = parseSourceDate(dateText);
    const level = valueInCentimetres(levelText, 100);
    if (observedAt && level !== null && observedAt.getTime() >= now - 24 * 60 * 60 * 1000 && observedAt.getTime() <= now + 5 * 60 * 1000) {
      observations.push({ observedAt, level: Math.round(level) });
    }
  }
  return observations;
}

function saveHistory(rows,source='cpsm-html',missingOnly=false,aggregateStation=null) {
  const insert=db.prepare(!missingOnly&&source==='cpsm-json' ? `INSERT INTO tide_observations(observed_at,value_cm) VALUES(?,?)
    ON CONFLICT(observed_at) DO UPDATE SET value_cm=excluded.value_cm WHERE value_cm IS NOT excluded.value_cm` :
    'INSERT OR IGNORE INTO tide_observations(observed_at,value_cm) VALUES(?,?)');
  const sensor=db.prepare(missingOnly?'INSERT OR IGNORE INTO tide_sensor_observations(source,station,observed_at,value_cm) VALUES(?,?,?,?)':`INSERT INTO tide_sensor_observations(source,station,observed_at,value_cm) VALUES(?,?,?,?)
    ON CONFLICT(source,station,observed_at) DO UPDATE SET value_cm=excluded.value_cm WHERE value_cm IS NOT excluded.value_cm`);
  db.transaction(()=>{
    const timestamps=new Set(),sensors=new Set();
    for(const row of rows){
      const time=row.observedAt.toISOString(),station=row.station||PREFERRED_STATIONS[0],key=station+':'+time;
      if(sensors.has(key))continue;sensors.add(key);
      if((!aggregateStation || station===aggregateStation) && !timestamps.has(time)){insert.run(time,row.level);timestamps.add(time);}
      sensor.run(source,station,time,row.level);
    }
    const cutoff=new Date(Date.now()-48*3600000).toISOString();
    db.prepare('DELETE FROM tide_sensor_observations WHERE observed_at<?').run(cutoff);
    db.prepare('DELETE FROM tide_observations WHERE observed_at<?').run(cutoff);
  })();
}
export function saveJsonTideHistory(rows,now=Date.now()) {
  const readings=[];
  // Prefer the first configured sensor when two sensors share a timestamp;
  // preserve both original measurements in the provenance table.
  for(const station of PREFERRED_STATIONS)for(const row of rows){
    if(String(row?.stazione||'').trim().toLowerCase()!==station.toLowerCase())continue;
    const observedAt=parseSourceDate(row.data),level=valueInCentimetres(row.valore,100),time=+observedAt;
    if(observedAt&&level!==null&&time>=now-48*3600000&&time<=now+5*60000)readings.push({station,observedAt,level});
  }
  const selected=PREFERRED_STATIONS.find(station=>readings.some(row=>row.station===station && now-+row.observedAt<=MAX_MEASUREMENT_AGE_MS))
    || readings[0]?.station;
  saveHistory(readings,'cpsm-json',false,selected);return readings.length;
}

let hubHistoryAt=0;
async function recoverHubTide(now){
 if(!hubEnabled()||now-hubHistoryAt<15*60000)return;
 hubHistoryAt=now;
 const full=now-(recoverHubTide.fullAt||0)>=6*3600000,from=now-(full?48:6)*3600000;
 let complete=true;
 for(const key of ['livello','cpsm-table','ispra-level']){
  try{await readHistory(key,from,now,{onPage:items=>{
   const rows=items.flatMap(x=>{const level=x.data.cm;if(!Number.isFinite(level)||Math.abs(level)>300)return [];let station;if(key==='livello'){station=PREFERRED_STATIONS.find(name=>name.toLowerCase()===String(x.data.station||'').trim().toLowerCase());if(!station)return [];}else if(key==='cpsm-table')station=PREFERRED_STATIONS[0];else if(x.station==='I129')station=ISPRA_STATION;else return [];return [{station,observedAt:new Date(x.timestamp),level}];});
   if(rows.length)saveHistory(rows,key==='livello'?'cpsm-json':key==='cpsm-table'?'cpsm-html':'ispra',true);
  }});}catch{complete=false;}
 }
 if(full&&complete)recoverHubTide.fullAt=now;
 tideCache.timestamp=0;
 await persistPendingWrites().catch(()=>{});
}
async function refreshRecentHistory(now) {
  if (now - lastHistoryAt < 15 * 60 * 1000 || now - lastHistoryAttemptAt < 15 * 60 * 1000) return;
  lastHistoryAttemptAt = now;
  let failure = 'fonte non disponibile';
  const historySignal=AbortSignal.timeout(20_000);
  // Render riceve talvolta una pagina di blocco (212/850 byte) invece della
  // tabella: una sola richiesta e un intervallo di recupero evitano traffico
  // e avvisi ogni quarto d'ora senza influire sulla misura JSON corrente.
  if (now >= historyUnavailableUntil) {
    try {
      const rows = await readOfficialTable();
      if (rows.length < 12) throw new Error('Tabella senza cronologia sufficiente');
      saveHistory(rows);
      lastHistoryAt = now;
      tideCache.timestamp = 0;
      // Il recupero avviene in background: conferma anche queste misure
      // nell'archivio cifrato, senza aspettare il successivo ciclo di raccolta.
      await persistPendingWrites().catch(error => console.warn('Persistenza cronologia marea:', error.message));
      return;
    } catch (error) {
      failure = error.message;
      historyUnavailableUntil = now + 6 * 60 * 60 * 1000;
    }
  }
  if (now - lastArchiveAttemptAt >= 6 * 60 * 60 * 1000) {
    lastArchiveAttemptAt = now;
    try {
      const rows = await municipalFilesGate.run(async check => {
      const response = await check(await fetch(ARCHIVE_URL, {
        headers: { Accept:'text/csv,application/octet-stream', Range:'bytes=-90000', 'User-Agent':'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)' },
        signal: historySignal, redirect:'error'
      }));
      if (!response.ok) { try { await response.body?.cancel(); } catch {} throw new Error(`HTTP ${response.status}`); }
      const csv = await readLimited(response, 2_500_000);
      return parseRecentCsv(csv, now);
      },2);
      if (rows.length < 12) throw new Error('CSV non aggiornato o non disponibile');
      saveHistory(rows,'cpsm-csv');
      lastHistoryAt = now;
      tideCache.timestamp = 0;
      await persistPendingWrites().catch(error => console.warn('Persistenza cronologia marea:', error.message));
      return;
    } catch (error) {
      failure = `${failure}; archivio CSV: ${error.message}`;
    }
  }
  // I punti già archiviati restano visibili; non si tratta di un errore della
  // misura attuale. Un solo avviso al cambio di stato è sufficiente.
  if (now < historyUnavailableUntil && now - (historyUnavailableUntil - 6 * 60 * 60 * 1000) < 60_000)
    console.warn('Cronologia Centro Maree non disponibile; misure archiviate conservate:', failure);
}

function valueInCentimetres(value, multiplier = 1) {
  const match=/^\s*(-?\d+(?:[.,]\d+)?)\s*(?:cm|m)?\s*$/i.exec(String(value ?? ''));
  const number=match?Number(match[1].replace(',','.')):NaN;
  return Number.isFinite(number) && number !== -999 && Math.abs(number * multiplier) <= 300 ? number * multiplier : null;
}

function pickCurrentReading(rows, now = Date.now()) {
  if (!Array.isArray(rows)) throw new Error('Formato misure Centro Maree non riconosciuto');
  const readings = [];
  for (const name of PREFERRED_STATIONS) {
    const candidates = rows.filter(row => String(row?.stazione || '').trim().toLocaleLowerCase('it') === name.toLocaleLowerCase('it'));
    for (const station of candidates) {
      const observedAt = parseSourceDate(station.data);
      const level = valueInCentimetres(station.valore, 100);
      const age = now - observedAt?.getTime();
      if (observedAt && level !== null && age >= -5 * 60 * 1000 && age <= MAX_MEASUREMENT_AGE_MS)
        readings.push({ observedAt, level, station: station.stazione });
    }
  }
  // The reference station wins while fresh, then Giudecca and Misericordia.
  // Within a station, input ordering cannot select a stale duplicate.
  for (const name of PREFERRED_STATIONS) {
    const newest=readings.filter(row=>row.station.trim().toLowerCase()===name.toLowerCase()).sort((a,b)=>b.observedAt-a.observedAt)[0];
    if(newest)return newest;
  }
  throw new Error('Misura recente di Punta della Salute non disponibile');
}

function parseForecast(rows, now) {
  if (!Array.isArray(rows)) throw new Error('Formato previsione Centro Maree non riconosciuto');
  const valid = rows.filter(row=>row && typeof row==='object').map(row => ({
    time: parseTideTime(row.DATA_ESTREMALE, true),
    value: valueInCentimetres(row.VALORE),
    issuedAt: parseTideTime(row.DATA_PREVISIONE, true),
    type: String(row.TIPO_ESTREMALE || '').trim().toLocaleLowerCase('it'),
    title: String(row.TITOLO || '').trim(),
    origin: ['cpsm-web','actv'].includes(row.FORECAST_SOURCE)?row.FORECAST_SOURCE:'cpsm-json'
  })).filter(point => point.time && point.value !== null && point.issuedAt && point.time-point.issuedAt>=-86_400_000 && point.time-point.issuedAt<=96*3_600_000 && /^(?:max|min|alt[ae]|bass[ae])/.test(point.type));

  const latestIssue = Math.max(0, ...valid.map(point => point.issuedAt.getTime()));
  if (!latestIssue || latestIssue - now > 5 * 60 * 1000 || now - latestIssue > MAX_FORECAST_AGE_MS) return [];
  return [...new Map(valid
    .filter(point => point.issuedAt.getTime() === latestIssue && point.time.getTime() > now)
    .map(point=>[+point.time,point])).values()].sort((a, b) => a.time - b.time);
}

function validateForecast(rows, now=Date.now()) {
  const parsed=parseForecast(rows,now);
  if(parsed.length<2 || +parsed[0].time-now>14*3_600_000 || parsed.some((point,index)=>index &&
    (point.time-parsed[index-1].time>14*3_600_000 || /^(min|bass)/.test(point.type)===/^(min|bass)/.test(parsed[index-1].type))))
    throw Error('Estremali futuri incompleti o incoerenti');
  return {rows,parsed};
}

function storedForecast(now) {
  const stored = db.prepare('SELECT value FROM app_settings WHERE key = ?').get(FORECAST_CACHE_KEY);
  let saved = [];
  if (stored) {
    try { saved = parseForecast(JSON.parse(stored.value), now); }
    catch { /* Un bollettino salvato corrotto viene ignorato. */ }
  }
  return saved;
}
let nextForecastAt=0;
async function officialForecast(now) {
  if(now<nextForecastAt)return {points:storedForecast(now),cached:true};
  const result=await refreshOfficialForecast(now);
  nextForecastAt=Date.now()+(!result.cached && result.points[0]?.origin==='cpsm-json'?20*60_000:120_000);
  return result;
}
async function refreshOfficialForecast(now) {
  const saved = storedForecast(now);
  try {
    const validate=rows=>validateForecast(rows);
    const fresh=await withReserve(()=>fetchJson(FORECAST_URL,validate),FORECAST_URL,{parse:body=>validate(JSON.parse(body))});
    // Una risposta CDN ritardata non deve sovrascrivere un bollettino più nuovo.
    if (saved.length && saved[0].issuedAt > fresh.parsed[0].issuedAt)
      return { points: saved, cached: true };
    const serialized = JSON.stringify(fresh.rows);
    db.prepare(`INSERT INTO app_settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value <> excluded.value`).run(FORECAST_CACHE_KEY, serialized);
    forecastLog.success();
    return { points: fresh.parsed, cached: false };
  } catch (error) {
    try {
      const web=await readWebForecast();
      const {parsed}=validateForecast(web.rows);
      if(!parsed.length || (saved.length && saved[0].issuedAt>parsed[0].issuedAt))throw Error('Bollettino web non valido o precedente');
      const serialized=JSON.stringify(web.rows);
      db.prepare(`INSERT INTO app_settings (key, value) VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value WHERE value <> excluded.value`).run(FORECAST_CACHE_KEY,serialized);
      forecastLog.success();
      return {points:parsed,cached:false};
    } catch { /* use only the last valid official bulletin */ }
    try {
      const actv=await readActv();
      const {parsed}=validateForecast(actv.rows);
      if(saved.length && saved[0].issuedAt>parsed[0].issuedAt)throw Error('Bollettino ACTV precedente');
      db.prepare(`INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value<>excluded.value`)
        .run(FORECAST_CACHE_KEY,JSON.stringify(actv.rows));
      forecastLog.success();
      return {points:parsed,cached:false};
    } catch { /* preserve the last valid bulletin with its original issue */ }
    if(!error.cooldown)forecastLog.failure(error.message);
    if (saved.length) return { points: saved, cached: true };
    return { points: [], cached: false };
  }
}

function saveObservation(reading) {
  const last = db.prepare('SELECT observed_at FROM tide_observations ORDER BY observed_at DESC LIMIT 1').get();
  if (last && reading.observedAt.getTime() <= new Date(last.observed_at).getTime()) return;
  db.prepare('INSERT OR IGNORE INTO tide_observations (observed_at, value_cm) VALUES (?, ?)')
    .run(reading.observedAt.toISOString(), reading.level);
  const cutoff = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
  db.prepare('DELETE FROM tide_observations WHERE observed_at < ?').run(cutoff);
}

function interpolate(anchors, targetTime) {
  let rightIndex = anchors.findIndex(point => point.time.getTime() >= targetTime);
  if (rightIndex < 0) rightIndex = anchors.length - 1;
  if (rightIndex === 0) return anchors[0].value;
  const left = anchors[rightIndex - 1];
  const right = anchors[rightIndex];
  const span = right.time.getTime() - left.time.getTime();
  if (span <= 0) return right.value;
  const fraction = Math.max(0, Math.min(1, (targetTime - left.time.getTime()) / span));
  // Smoothstep produce tangenti orizzontali sugli estremi ufficiali,
  // evitando la spezzata lineare senza inventare nuovi picchi.
  const eased = fraction * fraction * (3 - 2 * fraction);
  return left.value + (right.value - left.value) * eased;
}

// Pendenza delle misure negli ultimi 45 minuti (retta ai minimi quadrati).
// Tre punti e almeno 15 minuti evitano di dedurre una tendenza da rumore.
export function trendOf(observations) {
  if (!observations.length) return null;
  const last = observations.at(-1);
  const recent = observations.filter(point => point.time.getTime() >= last.time.getTime() - 45 * 60_000);
  if (recent.length < 3 || last.time - recent[0].time < 15 * 60_000) return null;
  const n = recent.length;
  const meanTime = recent.reduce((sum, point) => sum + point.time.getTime(), 0) / n;
  const meanLevel = recent.reduce((sum, point) => sum + point.valore, 0) / n;
  let numerator = 0, denominator = 0;
  for (const point of recent) {
    const delta = point.time.getTime() - meanTime;
    numerator += delta * (point.valore - meanLevel);
    denominator += delta * delta;
  }
  const rate = denominator ? numerator / denominator * 3_600_000 : 0;
  return { dir: rate >= 3 ? 'up' : rate <= -3 ? 'down' : 'steady',
    rate: Math.round(rate * 10) / 10, basis: 'osservato' };
}

function makePoints(reading, forecast, now) {
  const historyStart = now - HISTORY_MS;
  const rows = db.prepare(`SELECT o.observed_at, o.value_cm,
    (SELECT s.source FROM tide_sensor_observations s
      WHERE s.observed_at=o.observed_at AND s.value_cm=o.value_cm
      ORDER BY CASE s.source WHEN 'cpsm-json' THEN 0 WHEN 'cpsm-html' THEN 1 WHEN 'cpsm-csv' THEN 2 WHEN 'ispra' THEN 3 ELSE 4 END LIMIT 1) AS source
    FROM tide_observations o WHERE o.observed_at >= ? ORDER BY o.observed_at`)
    .all(new Date(historyStart).toISOString())
    .map(row => ({ time: new Date(row.observed_at), valore: row.value_cm, tipo: 'osservazione',
      ...(row.source ? { fonte: row.source, acquisito: row.source === 'actv' } : {}) }));

  if (reading && !reading.consultedAt && !rows.some(point => point.time.getTime() === reading.observedAt.getTime())) {
    rows.push({ time: reading.observedAt, valore: reading.level, tipo: 'osservazione' });
  }
  rows.sort((a, b) => a.time - b.time);

  const forecastCoveredUntil = forecast.at(-1)?.time.getTime() || now;
  const hasForecast = forecast.length > 0;
  if (!hasForecast) return { points: rows, forecastCoveredUntil, hasForecast: false };

  const anchors = [
    ...(reading ? [{ time: new Date(now), value: reading.level }] : []),
    ...forecast.map(point => ({ time: point.time, value: point.value }))
  ];
  const points = reading?.consultedAt ? [{time:new Date(now),valore:reading.level,tipo:'previsione'}] : [];
  // Campionamento più rado dopo il primo giorno: curva completa con meno banda.
  const coveredEnd = Math.min(forecastCoveredUntil, now + TIDE_HORIZONS.at(-1) * 3_600_000);
  for (let time = reading ? now + 15 * 60 * 1000 : Math.max(now, anchors[0].time.getTime()); time <= coveredEnd;) {
    points.push({ time: new Date(time), valore: Math.round(interpolate(anchors, time)), tipo: 'previsione' });
    time += time < now + 24 * 60 * 60 * 1000 ? 15 * 60 * 1000 : 30 * 60 * 1000;
  }
  if (coveredEnd < forecastCoveredUntil && coveredEnd >= +anchors[0].time && +points.at(-1)?.time !== coveredEnd) {
    points.push({ time: new Date(coveredEnd), valore: Math.round(interpolate(anchors, coveredEnd)), tipo:'previsione' });
  }
  forecast.filter(point => point.time.getTime() <= coveredEnd)
    .forEach(point => points.push({ time: point.time, valore: point.value, tipo: 'previsione', estremo: true }));
  points.sort((a, b) => a.time - b.time);
  return { points: [...rows, ...points], forecastCoveredUntil, hasForecast: true };
}

function storedSource(timestamp,value) {
  const row=db.prepare(`SELECT source,station FROM tide_sensor_observations WHERE observed_at=? AND value_cm=? ORDER BY CASE source WHEN 'cpsm-json' THEN 0 WHEN 'cpsm-html' THEN 1 WHEN 'cpsm-csv' THEN 2 WHEN 'ispra' THEN 3 ELSE 4 END LIMIT 1`).get(timestamp,value);
  return row;
}
function storedStation(timestamp,value) {
  const row=storedSource(timestamp,value);
  return row?.source==='ispra'?ISPRA_STATION:row?.station ? row.station+' · misura archiviata' : 'Punta Salute · misura archiviata';
}
function storedReading(timestamp, level) {
  const source = storedSource(timestamp, level);
  return source?.source === 'actv' ? { level, observedAt: null, consultedAt: timestamp, station: source.station } :
    { observedAt: new Date(timestamp), level, station: storedStation(timestamp, level) };
}
export function readStoredTideData(now = Date.now()) {
  const last = db.prepare('SELECT observed_at,value_cm FROM tide_observations WHERE observed_at <= ? ORDER BY observed_at DESC LIMIT 1')
    .get(new Date(now + 5 * 60_000).toISOString());
  const forecast = storedForecast(now);
  if (!last && !forecast.length) return null;
  const reading = last ? storedReading(last.observed_at,last.value_cm) : null;
  return { ...tidePayload(reading, forecast, true, now), restored:true };
}
function tidePayload(reading, forecast, forecastCached, now) {
  const timestamp=reading?.observedAt?.toISOString() || reading?.consultedAt || null;
  const age = timestamp ? now-Date.parse(timestamp) : Infinity;
  const available=Boolean(reading && age>=-5*60_000 && age<=MAX_MEASUREMENT_AGE_MS);
  // Senza una misura recente non ancoriamo la curva prevista a un livello vecchio.
  const chart=makePoints(available ? reading : null, forecast, now);
  const observed=chart.points.filter(point=>point.tipo==='osservazione');
  const predicted=chart.points.filter(point=>point.tipo==='previsione' && +point.time <= now + 18 * 3_600_000);
  return { ...withTideFreshness({livello_attuale:reading?.level, updated_at:timestamp}, now),
    available, forecast_available:chart.hasForecast,
    livello_attuale:reading ? Math.round(reading.level) : null,
    trend:available ? reading?.consultedAt ? forecast.length ? {dir:/^(min|bass)/.test(forecast[0].type)?'down':'up',rate:null,basis:'previsione'} : null : trendOf(observed) : null,
    max_previsione_18h:predicted.length ? Math.max(...predicted.map(point=>point.valore)) : null,
    estremi:forecast.map(point=>({time:point.time.toISOString(),valore:Math.round(point.value),
      tipo:point.type.includes('min') || point.type.includes('bass') ? 'min' : 'max',titolo:point.title})),
    punti:chart.points.map(point=>({time:point.time.toISOString(),valore:Math.round(point.valore),tipo:point.tipo,estremo:Boolean(point.estremo),
      ...(point.fonte ? {fonte:point.fonte,acquisito:Boolean(point.acquisito)} : {})})),
    updated_at:timestamp,
    measurement_at:reading?.observedAt?.toISOString() ?? null,
    consulted:Boolean(reading?.consultedAt), consulted_at:reading?.consultedAt || null,
    forecast_updated_at:forecast[0]?.issuedAt.toISOString() ?? null,
    forecast_cached:forecastCached,
    forecast_source:forecast[0]?.origin || null,
    forecast_source_url:forecast[0]?.origin==='actv'?ACTV_URL:forecast[0]?.origin==='cpsm-web'?WEB_FORECAST_URL:null,
    forecast_license_url:forecast[0]?.origin==='cpsm-web'?WEB_FORECAST_LICENSE:null,
    forecast_covered_until:chart.hasForecast ? new Date(chart.forecastCoveredUntil).toISOString() : null,
    source:reading?.consultedAt ? 'ACTV · Punta della Salute · valore consultato' : reading?.station===ISPRA_STATION ? `ISPRA · ${ISPRA_STATION} · riserva` : `Centro Maree · ${reading?.station || 'previsione archiviata'}`
  };
}
function localOnlyData(errorMessage) {
  const restored=readStoredTideData();
  if (restored) return {...restored,error:errorMessage};
  const cutoff = new Date(Date.now() - HISTORY_MS).toISOString();
  const history = db.prepare('SELECT observed_at, value_cm FROM tide_observations WHERE observed_at >= ? ORDER BY observed_at')
    .all(cutoff)
    .map(row => ({ time: row.observed_at, valore: row.value_cm, tipo: 'osservazione' }));
  const latest = history.at(-1);
  return {
    available: false,
    forecast_available: false,
    livello_attuale: latest?.valore ?? null,
    max_previsione_18h: null,
    punti: history,
    updated_at: latest?.time ?? null,
    source: latest && storedStation(latest.time,latest.valore)===ISPRA_STATION ? 'ISPRA · Punta della Salute · riserva archiviata' : 'Centro Maree',
    error: errorMessage
  };
}

async function refreshTideData() {
  const now = Date.now();
  // History recovery never blocks the current measure or the API response.
  if (!historyWork) historyWork = refreshRecentHistory(now).catch(error =>
    console.warn('Recupero cronologia Centro Maree:', error.message)).finally(() => { historyWork = null; });
  if(hubEnabled()&&!hubHistoryWork)hubHistoryWork=recoverHubTide(now).catch(()=>{}).finally(()=>{hubHistoryWork=null;});
  const levelValidate=rows=>{pickCurrentReading(rows,Date.now());return rows;};
  const levelTask=withReserve(()=>fetchJson(LEVEL_URL,levelValidate),LEVEL_URL,{parse:body=>levelValidate(JSON.parse(body))});
  const forecastTask=officialForecast(now);
  let reading, sourceError;
  try {
    const rows=await levelTask;
    saveJsonTideHistory(rows,Date.now());
    reading=pickCurrentReading(rows,Date.now());
  } catch (error) {
    sourceError = error.message;
    try {
      const validateTable=rows=>{currentTableReading(rows);return rows;};
      const rows=await withReserve(async()=>validateTable(await readOfficialTable()),HISTORY_URL,{parse:body=>validateTable(parseRecentHistory(body))});
      reading = currentTableReading(rows);
      saveHistory(rows, 'cpsm-html');
      sourceError = null;
    } catch (fallbackError) {
      sourceError += `; tabella ufficiale: ${fallbackError.message}`;
      try {
        const actv=await readActv();
        if(actv.level===null)throw Error('Livello ACTV non disponibile');
        reading={level:actv.level,observedAt:null,consultedAt:actv.checkedAt,station:'Punta della Salute (ACTV)'};
        // Il valore corrente entra nello storico all'ora di acquisizione, distinta dalla misura originale.
        saveHistory([{ level: reading.level, observedAt: new Date(reading.consultedAt), station: reading.station }], 'actv');
        sourceError=null;
      } catch(actvError){
        sourceError+=`; ACTV: ${actvError.message}`;
        try {
          reading=await readIspraTide(MAX_MEASUREMENT_AGE_MS);
          saveHistory([reading],'ispra');sourceError=null;
        } catch(ispraError){sourceError += `; ISPRA: ${ispraError.message}`;}
      }
    }
  }
  if (reading?.observedAt) saveObservation(reading);
  const { points: forecast, cached: forecastCached } = await forecastTask;
  const completedAt = Date.now();
  const stored = readStoredTideData(completedAt);
  // saveObservation already protects SQLite. Apply the same monotonic rule
  // to the response/cache (including observations recovered by history).
  if (stored?.updated_at && (!reading ||
      (!stored.consulted && (reading.consultedAt ? stored.available : Date.parse(stored.updated_at) > +reading.observedAt))))
    reading = storedReading(stored.updated_at,stored.livello_attuale);
  const result = { ...tidePayload(reading, forecast, forecastCached, completedAt),
    checked_at:new Date(completedAt).toISOString(), ...(sourceError ? { error:sourceError } : {}) };
  tideCache = { timestamp:completedAt, data:result };
  return result;
}

export async function getTideData({ force = false } = {}) {
  const now = Date.now();
  if (!tideCache.data) tideCache = { timestamp:0, data:readStoredTideData(now) || localOnlyData('Prima lettura in corso') };
  if (force || now - tideCache.timestamp >= CACHE_MS) {
    if (!inFlight) inFlight = refreshTideData().catch(error => {
      const result = { ...localOnlyData(error.message), checked_at:new Date().toISOString() };
      tideCache = { timestamp:Date.now(), data:result };
      return result;
    }).finally(() => { inFlight = null; });
    if (force) return withTideFreshness(await inFlight);
  }
  // Stale-while-revalidate: Render cold starts and upstream timeouts do not
  // stall every connected user. Age is recalculated on every API read.
  return withTideFreshness(tideCache.data, now);
}

// Le misure arrivano anche senza utenti collegati. Ogni quarto d'ora la
// cronologia viene confermata nell'archivio cifrato, così sopravvive ai reboot.
export function startTideCollector() {
  if (collector) return;
  const collect = async () => {
    await getTideData({ force: true });
    if (Date.now() - lastArchiveAt >= 15 * 60 * 1000) {
      await persistPendingWrites();
      lastArchiveAt = Date.now();
    }
  };
  collect().catch(error => console.warn('Raccolta marea:', error.message));
  collector=setInterval(() => collect().catch(error => console.warn('Raccolta marea:', error.message)), 60_000);
  collector.unref();
}
export async function stopTideCollector() { clearInterval(collector); collector=null; await Promise.allSettled([inFlight,historyWork,hubHistoryWork]); }

// Exportate per testare parsing e interpolazione senza fare richieste esterne.
export const tideInternals = { parseSourceDate, valueInCentimetres, interpolate, parseForecast, parseRecentHistory, parseRecentCsv, makePoints, pickCurrentReading, currentTableReading };
