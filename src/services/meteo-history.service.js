/**
 * Cronologia meteo raccolta dal server, come lo storico delle osservazioni marea.
 * Tutti i punti sono letture reali della fonte; nessuna interpolazione.
 * SQLite locale nello staging è effimero, in produzione segue lo storage
 * cifrato GitHub già presente. Finestra mobile di 48 ore.
 */
import db, { persistPendingWrites } from '../config/database.js';
import { getVisibility } from './visibility.service.js';
import { getCpsmData, cpsmHistoryRows } from './cpsm-meteo.service.js';
import { getCpsmFiveMinuteRows } from './cpsm-five-minute.service.js';
import { getMetarVisibility, LIPZ_STATION } from './metar-visibility.service.js';

export const METEO_HISTORY_HOURS = 48;
// Controlla la cache ogni minuto, senza forzare download dalle fonti.
// La chiave SQLite usa il timestamp di misura: valori uguali con orari diversi si salvano.
const COLLECT_MS = 45_000;
// Consolida sullo storage cifrato al massimo una volta per 5 minuti
// quando ci sono nuove letture o dati da eliminare.
const SAVE_MS = 5 * 60_000;
const MAX_AGE_MS = 25 * 60_000;
const METRICS = new Set(['visibilita', 'vento', 'pressione', 'tempacqua', 'umidita', 'temparia']);
let collectorStarted = false;
let lastSaved = 0;
let inFlight = null;
let pendingStoreWrite = false;
let collector = null;

export function historyRowsFromSources(visibility, cpsm, now = Date.now()) {
  const rows = [];
  const add = (source, metric, station, reading, value, gust = null, direction = null) => {
    const when = Date.parse(reading?.ultimoDato || '');
    if (!Number.isFinite(value) || !Number.isFinite(when) ||
        when > now + 5 * 60_000 || now - when > MAX_AGE_MS || reading.stale) return;
    rows.push({ source, metric, station, observedAt: new Date(when).toISOString(),
      value, gust: Number.isFinite(gust) ? gust : null,
      direction: Number.isFinite(direction) ? direction : null });
  };
  for (const reading of visibility?.stazioni || []) {
    add('veporto', 'visibilita', reading.nome, reading, reading.visibilita);
  }
  for (const [metric, measurements] of Object.entries(cpsm?.categorie || {})) {
    if (!METRICS.has(metric)) continue;
    for (const reading of measurements) {
      const wind = metric === 'vento';
      add('cpsm', metric, reading.nome, reading,
        wind ? reading.velocitaKmh : reading.valore,
        wind ? reading.rafficaKmh : null,
        wind ? reading.direzione : null);
    }
  }
  return rows;
}

export function saveMeteoObservations(readings, now = Date.now()) {
  const insert = db.prepare(`INSERT OR IGNORE INTO meteo_observations
    (source, metric, station, observed_at, value, gust, direction)
    VALUES (?, ?, ?, ?, ?, ?, ?)`);

  const metarInsert = db.prepare(`INSERT OR IGNORE INTO meteo_observations
    (source, metric, station, observed_at, value, gust, direction, qualifier, code)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const transaction = db.transaction(() => {
    let inserted = 0;
    for (const row of readings) {
      const timestamp=Date.parse(row.observedAt);
      if (!METRICS.has(row.metric) || !Number.isFinite(row.value) || !Number.isFinite(timestamp) || timestamp > now+5*60_000) continue;
      const observedAt=new Date(timestamp).toISOString();
      if (row.source === 'metar') {
        if (!['visibilita', 'vento'].includes(row.metric) || row.station !== LIPZ_STATION) continue;
        inserted += metarInsert.run(row.source, row.metric, row.station, observedAt,
          row.value, row.gust ?? null, row.direction ?? null,
          row.qualifier || 'exact', row.code ?? null).changes;
      } else if (row.source === 'veporto' || row.source === 'cpsm') {
        inserted += insert.run(row.source, row.metric, row.station,
          observedAt, row.value, row.gust ?? null, row.direction ?? null).changes;
      }
    }
    const cutoff = new Date(now - METEO_HISTORY_HOURS * 3600_000).toISOString();
    const removed = db.prepare('DELETE FROM meteo_observations WHERE observed_at < ?').run(cutoff).changes;
    return { inserted, removed };
  });
  return transaction();
}

export function getMeteoHistory({ metric, station, hours = 48, now = Date.now() }) {
  if (!METRICS.has(metric) || typeof station !== 'string' || !station.trim() ||
      station.length > 100 || ![3, 6, 12, 24, 48].includes(hours)) {
    return null;
  }
  const after = new Date(now - hours * 3600_000).toISOString();
  const points = db.prepare(`SELECT observed_at AS time, value, gust, direction,
      qualifier, code FROM meteo_observations
      WHERE metric = ? AND station = ? AND observed_at >= ? AND observed_at <= ?
      ORDER BY observed_at ASC LIMIT 2200`).all(metric, station, after, new Date(now+5*60_000).toISOString())
      .map(row => ({ ...row,
        lowerBound: row.qualifier === 'lower', upperBound: row.qualifier === 'upper' }));
  return { metric, station, hours, points,
    unit: metric === 'visibilita' ? 'm' : metric === 'vento' ? 'km/h' :
      metric === 'pressione' ? 'hPa' : metric === 'umidita' ? '%' : '°C' };
}

export async function collectMeteoHistory(now = Date.now()) {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    // Poll indipendenti: un errore di una fonte non ferma le altre.
    const [visibility, cpsm, metar, cpsmArchive] = await Promise.all([
      getVisibility(), getCpsmData(), getMetarVisibility(),
      getCpsmFiveMinuteRows({ now })
    ]);
    const readings = historyRowsFromSources(visibility, cpsm, now);
    // Integra le serie ogni 5 minuti dalle tabelle ufficiali nelle 24 ore;
    // i duplicati dei JSON vengono ignorati dalla PRIMARY KEY dello storico.
    readings.push(...cpsmHistoryRows(now), ...cpsmArchive);
    const lipz = metar.stazioni?.[0];
    if (lipz && !lipz.stale && Number.isFinite(Date.parse(lipz.ultimoDato))) {
      if (Number.isFinite(lipz.visibilita)) {
        readings.push({ source: 'metar', metric: 'visibilita', station: LIPZ_STATION,
          observedAt: lipz.ultimoDato, value: lipz.visibilita,
          qualifier: lipz.limiteInferiore ? 'lower' : lipz.limiteSuperiore ? 'upper' : 'exact',
          code: lipz.codice });
      }
      if (Number.isFinite(lipz.velocitaKmh)) {
        readings.push({ source: 'metar', metric: 'vento', station: LIPZ_STATION,
          observedAt: lipz.ultimoDato, value: lipz.velocitaKmh,
          gust: lipz.rafficaKmh, direction: lipz.direzione,
          code: lipz.codiceVento });
      }
    }
    const changes = saveMeteoObservations(readings, now);
    // La persistenza resta distinta dalla raccolta: se una misura nuova è
    // arrivata durante la finestra di batching, il successivo controllo la
    // consolida comunque, anche quando la fonte non ha nuove letture.
    if ((changes.inserted || changes.removed)) pendingStoreWrite = true;
    if (pendingStoreWrite && now - lastSaved >= SAVE_MS) {
      // In staging persistPendingWrites è un no-op: nessuna credenziale
      // o archivio della produzione coinvolti.
      await persistPendingWrites();
      lastSaved = now;
      pendingStoreWrite = false;
    }
    return changes.inserted;
  })().finally(() => { inFlight = null; });
  return inFlight;
}

export function startMeteoCollector() {
  if (collectorStarted) return;
  collectorStarted = true;
  const run = () => collectMeteoHistory().catch(error =>
    console.warn('Raccolta storico meteo:', error.message));
  run();
  collector=setInterval(run, COLLECT_MS); collector.unref();
}
export async function stopMeteoCollector() { clearInterval(collector);collector=null;collectorStarted=false;await inFlight; }

