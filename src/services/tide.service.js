/**
 * Lettura marea dal feed open data del Centro Maree.
 * Il feed delle misure riporta i livelli in metri, quello delle previsioni
 * riporta gli estremali in centimetri. La cronologia usata dal grafico viene
 * mantenuta in SQLite e quindi inclusa nell'archivio cifrato di produzione.
 */
import db, { persistPendingWrites } from '../config/database.js';

const LEVEL_URL = 'https://dati.venezia.it/sites/default/files/dataset/opendata/livello.json';
const FORECAST_URL = 'https://dati.venezia.it/sites/default/files/dataset/opendata/previsione.json';
const HISTORY_URL = 'https://www.comune.venezia.it/sites/default/files/publicCPSM2/stazioni/temporeale/Punta_Salute.html';
const ARCHIVE_URL = 'https://www.comune.venezia.it/sites/default/files/publicCPSM2/stazioni/trimestrale/Stazione_PuntaSalute_CanalGrande.csv';
const CACHE_MS = 60 * 1000;
const HISTORY_MS = 6 * 60 * 60 * 1000;
const FORECAST_MS = 18 * 60 * 60 * 1000;
const MAX_BODY_BYTES = 1_000_000;
const PREFERRED_STATIONS = ['Punta Salute Canal Grande', 'Punta Salute Canale Giudecca'];

let tideCache = { timestamp: 0, data: null };
let lastArchiveAt = 0;
let lastHistoryAt = 0;
let lastHistoryAttemptAt = 0;
let lastArchiveAttemptAt = 0;
let inFlight = null;

function parseSourceDate(value) {
  if (!value) return null;
  const text = String(value).trim();
  // Il Centro Maree pubblica gli orari in ora solare fissa (UTC+1), anche
  // quando in Italia è in vigore l'ora legale.
  const normalized = text.includes('T') ? text : text.replace(' ', 'T');
  const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized) ? normalized : `${normalized}+01:00`;
  const date = new Date(withZone);
  return Number.isFinite(date.getTime()) ? date : null;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'Intranet-BIS/1.0' },
    signal: AbortSignal.timeout(12_000)
  });
  if (!response.ok) throw new Error(`Centro Maree HTTP ${response.status}`);
  const text = await response.text();
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) throw new Error('Risposta Centro Maree oltre il limite consentito');
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('Il Centro Maree ha restituito una risposta non JSON');
  }
}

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

function saveHistory(rows) {
  const insert = db.prepare('INSERT OR IGNORE INTO tide_observations (observed_at, value_cm) VALUES (?, ?)');
  db.transaction(() => rows.forEach(row => insert.run(row.observedAt.toISOString(), row.level)))();
}

async function refreshRecentHistory(now) {
  if (now - lastHistoryAt < 15 * 60 * 1000 || now - lastHistoryAttemptAt < 15 * 60 * 1000) return;
  lastHistoryAttemptAt = now;
  const variants = [
    HISTORY_URL,
    `${HISTORY_URL}?v=${Math.floor(now / (15 * 60 * 1000))}`,
    HISTORY_URL.replace('www.comune.', 'comune.')
  ];
  let failure = 'fonte non disponibile';
  for (const url of variants) {
    try {
      const response = await fetch(url, {
        headers: { Accept: 'text/html', 'User-Agent': 'Mozilla/5.0 (compatible; Intranet-BIS/1.0)' },
        signal: AbortSignal.timeout(12_000)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const html = await response.text();
      if (Buffer.byteLength(html, 'utf8') > MAX_BODY_BYTES) throw new Error('risposta troppo grande');
      const rows = parseRecentHistory(html, now);
      if (rows.length < 12) throw new Error(`tabella non disponibile (${html.length} caratteri)`);
      saveHistory(rows);
      lastHistoryAt = now;
      return;
    } catch (error) {
      failure = error.message;
    }
  }
  if (now - lastArchiveAttemptAt >= 6 * 60 * 60 * 1000) {
    lastArchiveAttemptAt = now;
    try {
      const response = await fetch(ARCHIVE_URL, {
        headers: { Accept: 'text/csv,application/octet-stream', 'User-Agent': 'Mozilla/5.0 (compatible; Intranet-BIS/1.0)' },
        signal: AbortSignal.timeout(20_000)
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const csv = await response.text();
      if (Buffer.byteLength(csv, 'utf8') > 2_500_000) throw new Error('CSV oltre il limite');
      const rows = parseRecentCsv(csv, now);
      if (rows.length < 12) throw new Error('CSV non aggiornato o non disponibile');
      saveHistory(rows);
      lastHistoryAt = now;
      return;
    } catch (error) {
      failure = `${failure}; archivio CSV: ${error.message}`;
    }
  }
  throw new Error(`Cronologia Centro Maree non disponibile: ${failure}`);
}

function valueInCentimetres(value, multiplier = 1) {
  const number = Number.parseFloat(String(value ?? '').replace(',', '.'));
  return Number.isFinite(number) && number !== -999 ? number * multiplier : null;
}

function pickCurrentReading(rows) {
  if (!Array.isArray(rows)) throw new Error('Formato misure Centro Maree non riconosciuto');
  const byName = new Map(rows.map(row => [String(row.stazione || '').trim().toLocaleLowerCase('it'), row]));
  const station = PREFERRED_STATIONS.map(name => byName.get(name.toLocaleLowerCase('it'))).find(Boolean);
  if (!station) throw new Error('Misura di Punta della Salute non disponibile');
  const observedAt = parseSourceDate(station.data);
  const level = valueInCentimetres(station.valore, 100);
  if (!observedAt || level === null) throw new Error('Misura di Punta della Salute non valida');
  return { observedAt, level, station: station.stazione };
}

function parseForecast(rows, now) {
  if (!Array.isArray(rows)) throw new Error('Formato previsione Centro Maree non riconosciuto');
  const valid = rows.map(row => ({
    time: parseSourceDate(row.DATA_ESTREMALE),
    value: valueInCentimetres(row.VALORE),
    issuedAt: parseSourceDate(row.DATA_PREVISIONE),
    type: String(row.TIPO_ESTREMALE || '').trim().toLocaleLowerCase('it'),
    title: String(row.TITOLO || '').trim()
  })).filter(point => point.time && point.value !== null && point.issuedAt);

  const latestIssue = Math.max(0, ...valid.map(point => point.issuedAt.getTime()));
  if (!latestIssue || now - latestIssue > 24 * 60 * 60 * 1000) return [];
  return valid
    .filter(point => point.issuedAt.getTime() === latestIssue && point.time.getTime() > now)
    .sort((a, b) => a.time - b.time);
}

function saveObservation(reading) {
  const last = db.prepare('SELECT observed_at FROM tide_observations ORDER BY observed_at DESC LIMIT 1').get();
  if (last && reading.observedAt.getTime() - new Date(last.observed_at).getTime() < 5 * 60 * 1000) return;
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

function makePoints(reading, forecast, now) {
  const historyStart = now - HISTORY_MS;
  const rows = db.prepare('SELECT observed_at, value_cm FROM tide_observations WHERE observed_at >= ? ORDER BY observed_at')
    .all(new Date(historyStart).toISOString())
    .map(row => ({ time: new Date(row.observed_at), valore: row.value_cm, tipo: 'osservazione' }));

  if (!rows.some(point => point.time.getTime() === reading.observedAt.getTime())) {
    rows.push({ time: reading.observedAt, valore: reading.level, tipo: 'osservazione' });
  }
  rows.sort((a, b) => a.time - b.time);

  const forecastCoveredUntil = forecast.at(-1)?.time.getTime() || now;
  const hasForecast = forecast.length > 0;
  if (!hasForecast) return { points: rows, forecastCoveredUntil, hasForecast: false };

  const anchors = [
    { time: new Date(now), value: reading.level },
    ...forecast.map(point => ({ time: point.time, value: point.value }))
  ];
  const points = [];
  // Campionamento più rado dopo il primo giorno: curva completa con meno banda.
  const coveredEnd = Math.min(forecastCoveredUntil, now + 18 * 60 * 60 * 1000);
  for (let time = now + 15 * 60 * 1000; time <= coveredEnd;) {
    points.push({ time: new Date(time), valore: Math.round(interpolate(anchors, time)), tipo: 'previsione' });
    time += time < now + 24 * 60 * 60 * 1000 ? 15 * 60 * 1000 : 30 * 60 * 1000;
  }
  forecast.filter(point => point.time.getTime() <= coveredEnd)
    .forEach(point => points.push({ time: point.time, valore: point.value, tipo: 'previsione', estremo: true }));
  points.sort((a, b) => a.time - b.time);
  return { points: [...rows, ...points], forecastCoveredUntil, hasForecast: true };
}

function localOnlyData(errorMessage) {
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
    source: 'Centro Maree',
    error: errorMessage
  };
}

async function refreshTideData() {
  const now = Date.now();
  try {
    const [measurements, forecastResult, historyResult] = await Promise.allSettled([
      fetchJson(LEVEL_URL), fetchJson(FORECAST_URL), refreshRecentHistory(now)
    ]);
    if (measurements.status === 'rejected') throw measurements.reason;
    if (historyResult.status === 'rejected') console.warn('Cronologia Centro Maree:', historyResult.reason.message);
    const reading = pickCurrentReading(measurements.value);
    const measurementAge = now - reading.observedAt.getTime();
    if (measurementAge < -5 * 60 * 1000 || measurementAge > 30 * 60 * 1000) {
      throw new Error('La misura pubblicata dal Centro Maree è troppo vecchia');
    }

    saveObservation(reading);
    const forecast = forecastResult.status === 'fulfilled' ? parseForecast(forecastResult.value, now) : [];
    if (forecastResult.status === 'rejected') console.warn('Previsione Centro Maree:', forecastResult.reason.message);
    const chart = makePoints(reading, forecast, now);
    const predictionPoints = chart.points.filter(point => point.tipo === 'previsione');
    const result = {
      available: true,
      forecast_available: chart.hasForecast,
      livello_attuale: Math.round(reading.level),
      max_previsione_18h: predictionPoints.some(point => point.time.getTime() <= now + FORECAST_MS)
        ? Math.max(...predictionPoints.filter(point => point.time.getTime() <= now + FORECAST_MS).map(point => point.valore)) : null,
      estremi: forecast.map(point => ({
        time: point.time.toISOString(),
        valore: Math.round(point.value),
        tipo: point.type.includes('min') || point.type.includes('bass') ? 'min' : point.type.includes('max') || point.type.includes('mass') || point.type.includes('alt') ? 'max' : point.type,
        titolo: point.title
      })),
      punti: chart.points.map(point => ({ time: point.time.toISOString(), valore: Math.round(point.valore), tipo: point.tipo, estremo: Boolean(point.estremo) })),
      updated_at: reading.observedAt.toISOString(),
      forecast_updated_at: forecast[0]?.issuedAt.toISOString() ?? null,
      forecast_covered_until: chart.hasForecast ? new Date(chart.forecastCoveredUntil).toISOString() : null,
      source: `Centro Maree · ${reading.station}`
    };
    tideCache = { timestamp: now, data: result };
    return result;
  } catch (error) {
    console.warn('Centro Maree non raggiungibile o risposta non valida:', error.message);
    const fallback = localOnlyData(error.message);
    tideCache = { timestamp: now, data: fallback };
    return fallback;
  }
}

export async function getTideData({ force = false } = {}) {
  if (!force && tideCache.data && Date.now() - tideCache.timestamp < CACHE_MS) return tideCache.data;
  if (!inFlight) inFlight = refreshTideData().finally(() => { inFlight = null; });
  return inFlight;
}

// Le misure arrivano anche senza utenti collegati. Ogni quarto d'ora la
// cronologia viene confermata nell'archivio cifrato, così sopravvive ai reboot.
export function startTideCollector() {
  const collect = async () => {
    const data = await getTideData({ force: true });
    if (data.available && Date.now() - lastArchiveAt >= 15 * 60 * 1000) {
      await persistPendingWrites();
      lastArchiveAt = Date.now();
    }
  };
  collect().catch(error => console.warn('Raccolta marea:', error.message));
  setInterval(() => collect().catch(error => console.warn('Raccolta marea:', error.message)), 5 * 60 * 1000).unref();
}

// Exportate per testare parsing e interpolazione senza fare richieste esterne.
export const tideInternals = { parseSourceDate, valueInCentimetres, interpolate, parseForecast, parseRecentHistory, parseRecentCsv, makePoints };
