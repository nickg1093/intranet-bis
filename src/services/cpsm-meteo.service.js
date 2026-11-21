/**
 * CPSM Comune di Venezia — dati meteo-marini pubblicati come Open Data.
 * Stazioni selezionate: 1026 Palazzo Cavalli, 1039 San Giorgio Isola,
 * 1025 Punta Salute Canal Grande. Misure in ora solare fissa UTC+1.
 * I feed sono automatici e non validati; -999 e campi assenti sono null.
 */
const ROOT = 'https://dati.venezia.it/sites/default/files/dataset/opendata/';
const SOURCES = Object.freeze({
  vento: 'vento.json',
  pressione: 'pressione.json',
  radiazione: 'radiazione.json',
  tempacqua: 'tempacqua.json',
  umidita: 'umidita.json',
  temparia: 'temparia.json'
});
const CACHE_MS = 5 * 60_000;
const RETRY_MS = 60_000;
const MAX_AGE_MS = 25 * 60_000;
const MAX_BYTES = 200_000;
const STATIONS = [
  { id: '1026', nome: 'Palazzo Cavalli', keys: ['temparia', 'umidita', 'pressione', 'radiazione'] },
  { id: '1039', nome: 'San Giorgio', keys: ['vento'] },
  { id: '1025', nome: 'Punta Salute', keys: ['tempacqua'] }
];
let cache = null;
let lastAttempt = 0;
let inFlight = null;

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
  return Array.isArray(rows) ? rows.find(x => String(x?.ID_stazione) === id) : null;
}
function scalar(rows, id, min, max, now) {
  const row = rowFor(rows, id);
  const ultimoDato = parseCpsmTime(row?.data);
  const valore = validNumber(row?.valore, min, max);
  return { valore, ultimoDato, stale: valore === null || stale(ultimoDato, now) };
}
function kmh(ms) { return ms === null ? null : Math.round(ms * 3.6 * 10) / 10; }

export function parseCpsmWind(rows, now = Date.now()) {
  const row = rowFor(rows, '1039');
  const ultimoDato = parseCpsmTime(row?.data);
  const value = typeof row?.valore === 'string' ? row.valore : '';
  const match = /^\s*(\d+(?:[.,]\d+)?)\s*gradi\s*,\s*(-?\d+(?:[.,]\d+)?)\s*m\/s\s*,\s*(-?\d+(?:[.,]\d+)?)\s*m\/s\s*$/i.exec(value);
  const direzione = match ? validNumber(match[1], 0, 360) : null;
  const avg = match ? validNumber(match[2], 0, 150) : null;
  const max = match ? validNumber(match[3], 0, 150) : null;
  return { nome: 'San Giorgio', direzione, velocitaKmh: kmh(avg), rafficaKmh: kmh(max),
    ultimoDato, stale: avg === null || stale(ultimoDato, now) };
}
export function parseCpsmData(data, now = Date.now()) {
  const fields = {
    temparia: scalar(data.temparia, '1026', -50, 60, now),
    umidita: scalar(data.umidita, '1026', 0, 100, now),
    pressione: scalar(data.pressione, '1026', 850, 1100, now),
    radiazione: scalar(data.radiazione, '1026', 0, 1600, now),
    tempacqua: scalar(data.tempacqua, '1025', -5, 45, now)
  };
  return {
    stazioni: [
      { nome: STATIONS[0].nome, misure: Object.fromEntries(STATIONS[0].keys.map(k => [k, fields[k]])) },
      { nome: STATIONS[1].nome, misure: { vento: parseCpsmWind(data.vento, now) } },
      { nome: STATIONS[2].nome, misure: { tempacqua: fields.tempacqua } }
    ]
  };
}
async function fetchJson(url, fetchFn) {
  const response = await fetchFn(url, { headers: { Accept: 'application/json', 'User-Agent': 'Intranet-BIS/1.0' },
    signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error('CPSM HTTP ' + response.status);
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
  return result;
}
function refreshedSnapshot(now) {
  const updated = parseCpsmData(cache?.raw || {}, now);
  return { fonte: 'Centro Maree · Comune di Venezia (Open Data)',
    updatedAt: cache?.updatedAt || null,
    stazioni: updated.stazioni,
    available: updated.stazioni.some(s => Object.values(s.misure).some(m => !m.stale)) };
}
export async function getCpsmData({ fetchFn = fetch, now = Date.now() } = {}) {
  if (cache && now - Date.parse(cache.updatedAt) < CACHE_MS) return refreshedSnapshot(now);
  if (inFlight) return inFlight;
  if (lastAttempt && now - lastAttempt < RETRY_MS) return refreshedSnapshot(now);
  lastAttempt = now;
  inFlight = (async () => {
    const entries = await Promise.all(Object.entries(SOURCES).map(async ([key, name]) => {
      try { return [key, await fetchJson(ROOT + name, fetchFn)]; }
      catch (error) {
        console.warn('CPSM ' + key + ': ' + error.message);
        return [key, cache?.raw?.[key] ?? []];
      }
    }));
    cache = { updatedAt: new Date(now).toISOString(), raw: Object.fromEntries(entries) };
    return refreshedSnapshot(now);
  })().finally(() => { inFlight = null; });
  return inFlight;
}
export function resetCpsmForTest() { cache = null; lastAttempt = 0; inFlight = null; }
