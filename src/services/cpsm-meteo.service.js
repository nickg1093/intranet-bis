/**
 * CPSM Comune di Venezia — dati meteo-marini pubblicati come Open Data.
 * Vento: 1039 San Giorgio, 1029 Venezia Misericordia,
 * 1047 Portuale Marittima, 1049 Portuale Sant'Andrea.
 * Pressione: 1026 Palazzo Cavalli. Acqua: 1025 Punta Salute.
 * Umidità e temperatura aria: 1026 Palazzo Cavalli e 1039 San Giorgio.
 * Misure in ora solare fissa UTC+1.
 * I feed sono automatici e non validati; -999 e campi assenti sono null.
 */
const ROOT = 'https://dati.venezia.it/sites/default/files/dataset/opendata/';
const SOURCES = Object.freeze({
  vento: 'vento.json',
  pressione: 'pressione.json',
  tempacqua: 'tempacqua.json',
  umidita: 'umidita.json',
  temparia: 'temparia.json'
});
const CACHE_MS = 5 * 60_000;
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
  // L'ID è l'identificativo ufficiale della stazione, più stabile del nome.
  // Se il feed contiene più campioni, preferisci l'ultimo con una lettura.
  const matching = rows.filter(x => String(x?.ID_stazione ?? '').trim() === id);
  return matching.findLast(x => x?.valore !== undefined && x?.valore !== null &&
    String(x.valore).trim() !== '') || matching.at(-1) || null;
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
  const windFields = value.replace(/[\u00a0\u202f]/g, ' ').split(/\s*,\s*(?=\s*-?\d+(?:[.,]\d+)?\s*m\s*\/\s*s)/i);
  const directionMatch = /^\s*(\d+(?:[.,]\d+)?)\s*(?:gradi|°|deg)\s*$/i.exec(windFields[0] || '');
  const speedMatch = /^\s*(-?\d+(?:[.,]\d+)?)\s*m\s*\/\s*s\s*$/i.exec(windFields[1] || '');
  const gustMatch = /^\s*(-?\d+(?:[.,]\d+)?)\s*m\s*\/\s*s\s*$/i.exec(windFields[2] || '');
  const match = windFields.length === 3 && directionMatch && speedMatch && gustMatch
    ? [null, directionMatch[1], speedMatch[1], gustMatch[1]] : null;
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
    categorie: updated.categorie,
    available: Object.values(updated.categorie).some(items => items.some(item => !item.stale)) };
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
