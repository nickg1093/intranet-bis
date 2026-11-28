/**
 * Ricostruisce le ultime letture da SQLite prima di interrogare la rete.
 * Lo storico è la fonte persistente; la cache serve solo a condividere le
 * richieste. Nessuna credenziale o risposta grezza viene salvata nel payload.
 */
import db from '../config/database.js';
import {saveMeteoObservations,historyRowsFromSources} from './meteo-history.service.js';
import { getVisibility,visibilityHistoryRows } from './visibility.service.js';
import { getCpsmData,cpsmHistoryRows } from './cpsm-meteo.service.js';
import { getMetarVisibility,metarHistoryRows, LIPZ_STATION, METAR_MAX_AGE_MS } from './metar-visibility.service.js';
const METRICS = ['vento','pressione','tempacqua','umidita','temparia'];
const MAX_AGE = 25 * 60_000;
let cache = null, cachedAt = 0, flight = null;
const measured = row => ({ nome:row.station, ultimoDato:row.observed_at, restored:true });
const hasValue = row => ['visibilita','velocitaKmh','valore'].some(key=>Number.isFinite(row?.[key]));

export function readStoredMeteo(now = Date.now()) {
  const rows = db.prepare(`SELECT m.* FROM meteo_observations m JOIN (
    SELECT source,metric,station,MAX(observed_at) AS observed_at FROM meteo_observations
    WHERE observed_at >= ? AND observed_at <= ? GROUP BY source,metric,station
  ) last USING(source,metric,station,observed_at)`).all(
    new Date(now - 48 * 3600_000).toISOString(), new Date(now + 5 * 60_000).toISOString());
  const stale = row => now - Date.parse(row.observed_at) > (row.source==='metar' ? METAR_MAX_AGE_MS : MAX_AGE);
  const stamp = readings => readings.map(row=>row.ultimoDato).sort().at(-1) || null;
  const visibility = rows.filter(row=>row.source==='veporto' && row.metric==='visibilita').map(row=>({
    ...measured(row), visibilita:row.value, stale:stale(row)
  }));
  const categorie = Object.fromEntries(METRICS.map(metric=>[metric, rows.filter(row=>row.source==='cpsm' && row.metric===metric).map(row=>({
    ...measured(row), stale:stale(row), ...(metric==='vento'
      ? {velocitaKmh:row.value,rafficaKmh:row.gust,direzione:row.direction} : {valore:row.value})
  }))]));
  const lipz = rows.filter(row=>row.source==='metar' && row.station===LIPZ_STATION);
  const vis = lipz.find(row=>row.metric==='visibilita'), wind = lipz.find(row=>row.metric==='vento');
  const airport = lipz.length ? [{nome:LIPZ_STATION, restored:true, ultimoDato:lipz.map(row=>row.observed_at).sort().at(-1),
    stale:lipz.some(stale), visibilita:vis?.value ?? null, limiteInferiore:vis?.qualifier==='lower',
    limiteSuperiore:vis?.qualifier==='upper', codice:vis?.code ?? null,
    velocitaKmh:wind?.value ?? null, rafficaKmh:wind?.gust ?? null, direzione:wind?.direction ?? null,
    direzioneVariabile:wind?.direction==null, codiceVento:wind?.code ?? null}] : [];
  const enabled=process.env.VEPORTO_ENABLED==='true';
  return {
    enabled, fonte:'vePORTO', restored:true, stazioni:enabled ? visibility : [], updatedAt:stamp(visibility),
    available:enabled && visibility.some(row=>!row.stale),
    cpsm:{fonte:'Centro Maree · Comune di Venezia (Open Data)',restored:true,categorie,
      updatedAt:stamp(Object.values(categorie).flat()),available:Object.values(categorie).flat().some(row=>!row.stale)},
    metar:{fonte:'NOAA Aviation Weather Center · METAR LIPZ',restored:true,stazioni:airport,
      updatedAt:stamp(airport),available:airport.some(row=>!row.stale)}
  };
}
function mergeReadings(live = [], saved = []) {
  const result = new Map(saved.map(row=>[row.nome,row]));
  for (const row of live) {
    const previous=result.get(row.nome);
    if(!previous || (hasValue(row)&&(!hasValue(previous)||Date.parse(row.ultimoDato)>=Date.parse(previous.ultimoDato))) || (!hasValue(previous)&&Date.parse(row.ultimoDato)>=Date.parse(previous.ultimoDato)))result.set(row.nome,row);
  }
  return [...result.values()];
}
function mergeSource(live, saved, categories = false) {
  const source = { ...saved,...live };
  if (categories) source.categorie=Object.fromEntries(METRICS.map(key=>[key,mergeReadings(live?.categorie?.[key],saved.categorie[key])]));
  else source.stazioni=mergeReadings(live?.stazioni,saved.stazioni);
  const readings=categories ? Object.values(source.categorie).flat() : source.stazioni;
  source.restored=readings.some(row=>row.restored);
  source.available=readings.some(row=>hasValue(row) && !row.stale);
  return source;
}
async function refresh(now) {
  if (flight) return flight;
  flight=(async()=>{
    const saved=readStoredMeteo(now);
    const results=await Promise.allSettled([getVisibility(),getCpsmData(),getMetarVisibility()]);
    const [visibility,cpsm,metar]=results.map(result=>result.status==='fulfilled' ? result.value : null);
    saveMeteoObservations([...historyRowsFromSources(visibility,cpsm,now),...visibilityHistoryRows(now),...cpsmHistoryRows(now),...metarHistoryRows(now)],now);
    cache={...mergeSource(visibility,saved),cpsm:mergeSource(cpsm,saved.cpsm,true),metar:mergeSource(metar,saved.metar)};
    if (!saved.enabled) { cache.stazioni=[];cache.available=false; }
    cachedAt=now; return cache;
  })().finally(()=>{flight=null;});
  return flight;
}
export async function getMeteoSnapshot() {
  const now=Date.now();
  if (cache) {
    if (now-cachedAt >= 60_000) void refresh(now).catch(()=>{});
    const saved=readStoredMeteo(now);
    const merged={...mergeSource(cache,saved),cpsm:mergeSource(cache.cpsm,saved.cpsm,true),metar:mergeSource(cache.metar,saved.metar)};
    return ageSnapshot(merged,now);
  }
  const stored=readStoredMeteo(now);
  const hasStored=stored.stazioni.length || stored.metar.stazioni.length || Object.values(stored.cpsm.categorie).some(rows=>rows.length);
  if (hasStored) {
    // Risposta subito disponibile anche se la fonte impiega il suo timeout.
    cache=stored; cachedAt=now;
    void refresh(now).catch(()=>{});
    return stored;
  }
  return refresh(now);
}

// La data di cache non prolunga la validità della misura. I limiti si
// rivalutano anche quando il payload delle fonti non è ancora cambiato.
function ageSnapshot(data,now) {
  const age=(rows,limit)=>rows.map(row=>({...row,stale:row.stale || !Number.isFinite(Date.parse(row.ultimoDato)) || now-Date.parse(row.ultimoDato)>limit}));
  const current=source=>({...source,available:source.stazioni.some(row=>hasValue(row)&&!row.stale)});
  const top=current({...data,stazioni:age(data.stazioni,MAX_AGE)});
  const categorie=Object.fromEntries(Object.entries(data.cpsm.categorie).map(([key,rows])=>[key,age(rows,MAX_AGE)]));
  return {...top,cpsm:{...data.cpsm,categorie,available:Object.values(categorie).flat().some(row=>hasValue(row)&&!row.stale)},
    metar:current({...data.metar,stazioni:age(data.metar.stazioni,METAR_MAX_AGE_MS)})};
}
