/**
 * Cronologia meteo raccolta dal server, come lo storico delle osservazioni marea.
 * Tutti i punti sono letture reali della fonte; nessuna interpolazione.
 * SQLite locale nello staging è effimero, in produzione segue lo storage
 * cifrato GitHub già presente. Finestra mobile di 48 ore.
 */
import {readHistory} from './hub-history.js';
import {enabled as hubEnabled} from './hub-reserve.js';
import db, { persistPendingWrites } from '../config/database.js';
import { getVisibility, visibilityHistoryRows } from './visibility.service.js';
import { getCpsmData, cpsmHistoryRows } from './cpsm-meteo.service.js';
import { getMetarVisibility, metarHistoryRows, LIPZ_STATION } from './metar-visibility.service.js';

export const METEO_HISTORY_HOURS = 48;
// Controlla la cache ogni minuto, senza forzare download dalle fonti.
// La chiave SQLite usa il timestamp di misura: valori uguali con orari diversi si salvano.
const COLLECT_MS = 60_000;
// Consolida sullo storage cifrato al massimo una volta per 5 minuti
// quando ci sono nuove letture o dati da eliminare.
const SAVE_MS = 5 * 60_000;
const MAX_AGE_MS = 25 * 60_000;
const METRICS = new Set(['visibilita', 'vento', 'pressione', 'tempacqua', 'umidita', 'temparia']);
let collectorStarted = false;
let lastSaved = 0;
let inFlight = null;
let collector = null;
let storeFlight=null;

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

export function saveMeteoObservations(readings, now = Date.now(), missingOnly=false) {
  const insert = db.prepare(missingOnly?`INSERT OR IGNORE INTO meteo_observations(source,metric,station,observed_at,value,gust,direction) VALUES(?,?,?,?,?,?,?)`:`INSERT INTO meteo_observations
    (source, metric, station, observed_at, value, gust, direction)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source,metric,station,observed_at) DO UPDATE SET value=excluded.value,gust=excluded.gust,direction=excluded.direction
    WHERE value IS NOT excluded.value OR gust IS NOT excluded.gust OR direction IS NOT excluded.direction`);

  const metarInsert = db.prepare(missingOnly?`INSERT OR IGNORE INTO meteo_observations(source,metric,station,observed_at,value,gust,direction,qualifier,code) VALUES(?,?,?,?,?,?,?,?,?)`:`INSERT INTO meteo_observations
    (source, metric, station, observed_at, value, gust, direction, qualifier, code)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(source,metric,station,observed_at) DO UPDATE SET value=excluded.value,gust=excluded.gust,direction=excluded.direction,qualifier=excluded.qualifier,code=excluded.code
    WHERE value IS NOT excluded.value OR gust IS NOT excluded.gust OR direction IS NOT excluded.direction OR qualifier IS NOT excluded.qualifier OR code IS NOT excluded.code`);
  const transaction = db.transaction(() => {
    let inserted = 0;
    for (const row of readings) {
      const timestamp=Date.parse(row.observedAt);
      if (!METRICS.has(row.metric) || !Number.isFinite(row.value) || !Number.isFinite(timestamp) || timestamp > now+5*60_000 || timestamp < now-METEO_HISTORY_HOURS*3600_000 || typeof row.station!=='string' || !row.station || row.station.length>100) continue;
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
  const result=transaction();
  return result;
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

// Each source commits to SQLite as soon as it completes. Network and remote
// consolidation never hold the SQLite transaction or another source's writes.
export async function collectMeteoHistory(now = Date.now(), sources = {}) {
  if(inFlight)return inFlight;
  inFlight=(async()=>{
    let inserted=0;
    const save=rows=>{
      const changes=saveMeteoObservations(rows,now);inserted+=changes.inserted;
    };
    const tasks=[
      async()=>{const data=await (sources.visibility || getVisibility)();save([
        ...historyRowsFromSources(data,null,now),...visibilityHistoryRows(now)]);},
      async()=>{const data=await (sources.cpsm || getCpsmData)();save([
        ...historyRowsFromSources(null,data,now),...cpsmHistoryRows(now)]);},
      async()=>{const data=await (sources.metar || getMetarVisibility)();
        const rows=metarHistoryRows(now);
        // Also accepts an injected source for isolated regression tests.
        const reading=data?.stazioni?.[0],time=Date.parse(reading?.ultimoDato);
        if(Number.isFinite(time)&&time>=now-48*3600000&&time<=now+5*60000) {
          const base={source:'metar',station:LIPZ_STATION,observedAt:reading.ultimoDato};
          if(Number.isFinite(reading.visibilita))rows.push({...base,metric:'visibilita',value:reading.visibilita,
            qualifier:reading.limiteInferiore?'lower':reading.limiteSuperiore?'upper':'exact',code:reading.codice});
          if(Number.isFinite(reading.velocitaKmh))rows.push({...base,metric:'vento',value:reading.velocitaKmh,
            gust:reading.rafficaKmh,direction:reading.direzione,code:reading.codiceVento});
        }
        save(rows);
      }
    ];
    const results=await Promise.allSettled(tasks.map(task=>task()));
    results.forEach((result,index)=>{if(result.status==='rejected')console.warn('Raccolta meteo fonte '+index+': acquisizione non riuscita');});
    // The DB tracks all dirty writes, including MOSE and recovered history.
    // A clean DB makes this a no-op; a source with no new values cannot keep
    // another source's writes out of the periodic encrypted consolidation.
    if(!storeFlight&&now-lastSaved>=SAVE_MS) {
      lastSaved=now;
      storeFlight=persistPendingWrites().catch(()=>{console.warn('Consolidamento meteo non riuscito: nuovo tentativo pianificato.');})
        .finally(()=>{storeFlight=null;});
    }
    return inserted;
  })().finally(()=>{inFlight=null;});
  return inFlight;
}

let hubAt=0,hubFullAt=0,hubWork=null;
export function recoverHubMeteo(now=Date.now()){
 if(!hubEnabled()||hubWork||now-hubAt<15*60000)return hubWork;
 hubAt=now;const full=now-hubFullAt>=6*3600000,from=now-(full?48:2)*3600000;
 hubWork=(async()=>{let complete=true;const keys=['vento','pressione','tempacqua','umidita','temparia','metar',...(process.env.VEPORTO_ENABLED==='true'?['veporto']:[])];
  for(const key of keys){try{await readHistory(key,from,now,{onPage:items=>{const rows=items.flatMap(x=>{const raw=x.data.raw;if(!raw||typeof raw!=='object')return [];const parsed=key==='veporto'?visibilityHistoryRows(now,[raw]):key==='metar'?metarHistoryRows(now,[raw]):cpsmHistoryRows(now,{[key]:[raw]});return parsed.filter(p=>Date.parse(p.observedAt)===x.timestamp);});if(rows.length)saveMeteoObservations(rows,now,true);}});}catch{complete=false;}}
  if(full&&complete)hubFullAt=now;
 })().finally(()=>{hubWork=null;});return hubWork;
}
export function startMeteoCollector() {
  if (collectorStarted) return;
  collectorStarted = true;
  const run = () => {collectMeteoHistory().catch(error=>console.warn('Raccolta storico meteo:',error.message));void recoverHubMeteo()?.catch(()=>{});};
  run();
  collector=setInterval(run, COLLECT_MS); collector.unref();
}
export async function stopMeteoCollector() { clearInterval(collector);collector=null;collectorStarted=false;await inFlight;await hubWork;await storeFlight; }

