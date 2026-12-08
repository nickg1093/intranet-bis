import {withReserve,enabled as hubEnabled} from './hub-reserve.js';
import {createSourceLog} from './source-log.js';
const sourceLog=createSourceLog('METAR LIPZ');
/**
 * METAR LIPZ (Venezia Marco Polo), fonte NOAA Aviation Weather Center.
 * https://aviationweather.gov/api/data/metar?ids=LIPZ&format=json
 * La visibilità nel METAR è prevalente sull'aeroporto, non lagunare.
 * '9999' e 'CAVOK' significano >= 10.000 m, NON 10.000 m esatti.
 */
const URL = 'https://aviationweather.gov/api/data/metar?ids=LIPZ&format=json&hours=48';
const CACHE_MS = 5 * 60_000;
const RETRY_MS = 60_000;
const MAX_AGE_MS = 100 * 60_000;
const MAX_BYTES = 256_000;
let cache = null;
let lastAttempt = 0;
let flight = null;
let lastCheckOk=null,validator=null;
export const LIPZ_STATION = 'LIPZ · Marco Polo';

export function decodeMetarVisibility(raw) {
  if (typeof raw !== 'string') return null;
  const tokens = raw.trim().replace(/=$/, '').split(/\s+/);
  const station = tokens.indexOf('LIPZ');
  if (station < 0 || !/^\d{6}Z$/.test(tokens[station + 1] || '')) return null;
  // Esamina soltanto la parte osservativa del METAR/SPECI, mai RMK/TREND.
  const end = ['RMK', 'NOSIG', 'BECMG', 'TEMPO', 'PROB30', 'PROB40']
    .map(token => tokens.indexOf(token, station + 2))
    .filter(pos => pos >= 0).reduce((a, b) => Math.min(a, b), tokens.length);
  const observation = tokens.slice(station + 2, end);
  const windIndex = observation.findIndex(token =>
    /^(?:\d{3}|VRB|\/{3})\d{2,3}(?:G\d{2,3})?(?:KT|MPS)$/.test(token) ||
    /^\/{5}KT$/.test(token));
  if (windIndex < 0) return null;
  const visibilityTokens = observation.slice(windIndex + 1).filter(token => !/^\d{3}V\d{3}$/.test(token));
  for (const token of visibilityTokens) {
    if (token === 'CAVOK' || token === '9999') {
      return { visibilita: 10_000, limiteInferiore: true, codice: token };
    }
    if (/^\d{4}$/.test(token)) {
      const metres = Number(token);
      // '0000' esprime visibilità inferiore a 50 m, non zero metri.
      if (metres === 0) return { visibilita: 50, limiteSuperiore: true, codice: token };
      if (metres >= 50 && metres < 9999) {
        return { visibilita: metres, limiteInferiore: false, codice: token };
      }
      return null;
    }
    // Codici mancanti (////) non diventano valori inventati.
    if (token === '////') return null;
  }
  return null;
}
// Le velocità METAR sono espresse in nodi (KT) o m/s (MPS).
// Non attribuire una direzione numerica se il vento è variabile (VRB).
export function decodeMetarWind(raw) {
  if (typeof raw !== 'string') return null;
  const tokens = raw.trim().replace(/=$/, '').split(/\s+/);
  const station = tokens.indexOf('LIPZ');
  if (station < 0 || !/^\d{6}Z$/.test(tokens[station + 1] || '')) return null;
  // La velocità del vento segue immediatamente la data nel METAR.
  const windStart = tokens[station + 2] === 'AUTO' || tokens[station + 2] === 'COR'
    ? station + 3 : station + 2;
  const token = tokens[windStart] || '';
  const match = /^(VRB|\d{3})(\d{2,3})(?:G(\d{2,3}))?(KT|MPS)$/.exec(token);
  if (!match) return null;
  const [, direction, speed, gust, unit] = match;
  const factor = unit === 'KT' ? 1.852 : 3.6;
  const kmh = value => Math.round(Number(value) * factor * 10) / 10;
  const direzione = direction === 'VRB' ? null : Number(direction);
  if (direzione !== null && direzione > 360) return null;
  const variable = direction === 'VRB';
  return {
    velocitaKmh: kmh(speed),
    rafficaKmh: gust === undefined ? null : kmh(gust),
    direzione, direzioneVariabile: variable,
    codiceVento: token
  };
}

function observationTime(value) {
  let millis;
  if (typeof value === 'number') millis = value < 1e11 ? value * 1000 : value;
  else if (typeof value === 'string' && /^\d{10,13}$/.test(value)) {
    const n = Number(value);
    millis = n < 1e11 ? n * 1000 : n;
  } else if (typeof value === 'string') millis = Date.parse(value);
  const d = new Date(millis);
  return Number.isFinite(d.getTime()) ? d.toISOString() : null;
}
export function parseLipzMetar(rows, now = Date.now()) {
  if (!Array.isArray(rows)) throw new Error('METAR: JSON non valido');
  const valid = rows
    .filter(row => row?.icaoId === 'LIPZ' && typeof row.rawOb === 'string')
    .map(row => ({ row, ultimoDato: observationTime(row.obsTime) }))
    .filter(item => item.ultimoDato && Date.parse(item.ultimoDato) <= now + 5 * 60_000)
    .sort((a, b) => Date.parse(b.ultimoDato) - Date.parse(a.ultimoDato));
  const latest = valid[0];
  const reading = decodeMetarVisibility(latest?.row.rawOb);
  const wind = decodeMetarWind(latest?.row.rawOb);
  const age = latest ? now - Date.parse(latest.ultimoDato) : Infinity;
  return {
    nome: LIPZ_STATION,
    visibilita: reading?.visibilita ?? null,
    limiteInferiore: Boolean(reading?.limiteInferiore),
    limiteSuperiore: Boolean(reading?.limiteSuperiore),
    codice: reading?.codice ?? null,
    velocitaKmh: wind?.velocitaKmh ?? null,
    rafficaKmh: wind?.rafficaKmh ?? null,
    direzione: wind?.direzione ?? null,
    direzioneVariabile: wind?.direzioneVariabile ?? false,
    codiceVento: wind?.codiceVento ?? null,
    ultimoDato: latest?.ultimoDato || null,
    stale: age < -5 * 60_000 || age > MAX_AGE_MS || (!reading && !wind)
  };
}
function snapshot(now, error = null) {
  const reading = cache?.reading || {
    nome: LIPZ_STATION, visibilita: null, limiteInferiore: false,
    limiteSuperiore: false, codice: null,
    velocitaKmh: null, rafficaKmh: null, direzione: null,
    direzioneVariabile: false, codiceVento: null, ultimoDato: null, stale: true
  };
  const age = Date.parse(reading.ultimoDato || '');
  const stale = reading.stale || !Number.isFinite(age) ||
    now - age > MAX_AGE_MS || now - age < -5 * 60_000;
  return { fonte: 'NOAA Aviation Weather Center · METAR LIPZ',
    updatedAt: cache?.updatedAt || null, checked_at:lastAttempt ? new Date(lastAttempt).toISOString() : null,
    last_check_ok:lastCheckOk,
    available: (reading.visibilita !== null || Number.isFinite(reading.velocitaKmh)) && !stale,
    stazioni: [{ ...reading, stale }],
    ...(error ? { error } : {}) };
}
async function getJson(fetchFn) {
  const response = await fetchFn(URL, {
    headers: {Accept:'application/json','Cache-Control':'no-cache','User-Agent':'Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)',...(validator?.etag?{'If-None-Match':validator.etag}:{})},
    signal: AbortSignal.timeout(12_000)
  });
  if(response.status===304&&validator)return validator.rows;
  if (!response.ok) throw new Error('METAR HTTP ' + response.status);
  if (Number(response.headers.get('content-length')) > MAX_BYTES)
    throw new Error('METAR risposta troppo grande');
  if(!response.body)throw new Error('METAR risposta vuota');
  const reader=response.body.getReader();const chunks=[];let total=0,done=false;
  try {
    while(true){const part=await reader.read();if(part.done){done=true;break;}total+=part.value.byteLength;if(total>MAX_BYTES)throw new Error('METAR risposta troppo grande');chunks.push(part.value);}
  }finally{if(!done)await reader.cancel().catch(()=>{});reader.releaseLock();}
  const body=Buffer.concat(chunks,total).toString('utf8');
  const json = JSON.parse(body);
  if (!Array.isArray(json)) throw new Error('METAR risposta non JSON array');
  validator={etag:response.headers.get('etag'),rows:json};
  return json;
}
export async function getMetarVisibility({ fetchFn = fetch, now = Date.now() } = {}) {
  if (cache && now - Date.parse(cache.updatedAt) < CACHE_MS) return snapshot(now);
  if (flight) return flight;
  if (lastAttempt && now - lastAttempt < RETRY_MS) return snapshot(now);
  lastAttempt = now;
  flight = (async () => {
    try {
      const validate=rows=>{if(parseLipzMetar(rows,now).stale)throw Error('METAR non recente');return rows;};
      const rows=await withReserve(async()=>{const r=await getJson(fetchFn);return hubEnabled()?validate(r):r;},URL,{fetchFn,maxBytes:MAX_BYTES,now,parse:body=>validate(JSON.parse(body))});
      const reading = parseLipzMetar(rows, now);
      lastCheckOk=true;sourceLog.success();
      cache = { updatedAt: new Date(now).toISOString(), reading, rows };
      return snapshot(now);
    } catch (error) {
      lastCheckOk=false;
      sourceLog.failure(error.message);
      return snapshot(now, 'METAR temporaneamente non disponibile');
    }
  })().finally(() => { flight = null; });
  return flight;
}
export function resetMetarForTest() { cache = null; lastAttempt = 0; flight = null;lastCheckOk=null;validator=null;sourceLog.reset(); }
export { MAX_AGE_MS as METAR_MAX_AGE_MS };


export function metarHistoryRows(now=Date.now(),rows=cache?.rows||[]) {
  return rows.flatMap(row=>{
    const reading=parseLipzMetar([row],now),time=Date.parse(reading.ultimoDato);
    if(!Number.isFinite(time)||time<now-48*3600000||time>now+5*60000)return [];
    const base={source:'metar',station:LIPZ_STATION,observedAt:reading.ultimoDato};
    return [
      ...(Number.isFinite(reading.visibilita)?[{...base,metric:'visibilita',value:reading.visibilita,
        qualifier:reading.limiteInferiore?'lower':reading.limiteSuperiore?'upper':'exact',code:reading.codice}]:[]),
      ...(Number.isFinite(reading.velocitaKmh)?[{...base,metric:'vento',value:reading.velocitaKmh,
        gust:reading.rafficaKmh,direction:reading.direzione,code:reading.codiceVento}]:[])
    ];
  });
}
