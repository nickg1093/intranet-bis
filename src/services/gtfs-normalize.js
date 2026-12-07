// Existing ALI Utility converter, extracted for CLI and archive publisher.
import {unzipSync,strFromU8} from 'fflate';
import {SOURCE_URL,digest,day,serviceSeconds,feedCoverage} from './seasonal-gtfs.js';
const MAX_ZIP_BYTES=5*1024*1024,MAX_UNPACKED_BYTES=20*1024*1024;
const REQUIRED=['agency.txt','routes.txt','trips.txt','stop_times.txt','stops.txt'];
function csv(text) {
  const rows = [];
  let row = [], value = '', quoted = false;
  text = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') {
      if (quoted && text[i + 1] === '"') { value += '"'; i++; }
      else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      row.push(value); value = '';
    } else if ((ch === '\n' || ch === '\r') && !quoted) {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(value); value = '';
      if (row.some(cell => cell !== '')) rows.push(row);
      row = [];
    } else value += ch;
  }
  if (value !== '' || row.length) { row.push(value); rows.push(row); }
  if (quoted) throw Error('CSV GTFS con virgolette non chiuse');
  if (!rows.length) return [];
  const headers = rows.shift().map(h => h.trim());
  if(headers.some(h=>!h)||new Set(headers).size!==headers.length)throw Error('Intestazione GTFS non valida');
  return rows.map(cells => {
    if(cells.length!==headers.length)throw Error('Numero di colonne GTFS non valido');
    return Object.fromEntries(headers.map((h, i) => [h, (cells[i] || '').trim()]));
  });
}

function field(record, key, file) {
  if (!record || !(key in record)) throw new Error(`${file}: colonna obbligatoria mancante: ${key}`);
}

export function normalizeGtfs(files, downloadedAt, sourceHash) {
  const tables=new Map();
  for(const [key,body] of Object.entries(files)){
    const name=key.split('/').at(-1).toLowerCase();
    if(!name||!name.endsWith('.txt'))continue;
    if(tables.has(name))throw Error('Tabella GTFS duplicata: '+name);
    tables.set(name,csv(strFromU8(body)));
  }
  const parsed=Object.fromEntries(tables);
  for(const name of REQUIRED)if(!parsed[name]?.length)throw Error('GTFS incompleto: manca '+name);
  if(!parsed['calendar.txt']?.length&&!parsed['calendar_dates.txt']?.length)throw Error('GTFS privo di calendario');
  const agencies=parsed['agency.txt'];
  if(agencies.some(a=>a.agency_timezone!=='Europe/Rome'))throw Error('Fuso GTFS non supportato: atteso Europe/Rome');
  const timezone=agencies[0].agency_timezone;
  const insert=(table,id,value,label)=>{
   if(!id||Object.hasOwn(table,id))throw Error(label+' duplicato o senza identificativo: '+id);
   table[id]=value;
  };

  const routes = Object.create(null);
  for (const r of parsed['routes.txt']) {
    field(r, 'route_id', 'routes.txt');
    insert(routes,r.route_id,{
      id: r.route_id,
      shortName: r.route_short_name || r.route_id,
      longName: r.route_long_name || r.route_short_name || r.route_id,
      description: r.route_desc || '',
      color: r.route_color || '',
      textColor: r.route_text_color || ''
    },'Linea');
  }

  const trips = Object.create(null);
  for (const t of parsed['trips.txt']) {
    field(t, 'trip_id', 'trips.txt');
    if (!routes[t.route_id]) throw new Error(`Corsa ${t.trip_id}: linea sconosciuta ${t.route_id}`);
    if(!t.service_id||t.direction_id&&!['0','1'].includes(t.direction_id))throw Error('Servizio o direzione non valida: '+t.trip_id);
    insert(trips,t.trip_id,{ id: t.trip_id, routeId: t.route_id, serviceId: t.service_id, headsign: t.trip_headsign || '', directionId: t.direction_id || '', shapeId: t.shape_id || '' },'Corsa');
  }

  const stops = Object.create(null);
  for (const s of parsed['stops.txt']) {
    const lat = s.stop_lat===''?NaN:Number(s.stop_lat), lon = s.stop_lon===''?NaN:Number(s.stop_lon);
    insert(stops,s.stop_id,{ id: s.stop_id, name: s.stop_name || s.stop_id,
      lat: Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null,
      lon: Number.isFinite(lon) && Math.abs(lon) <= 180 ? lon : null },'Fermata');
  }

  const shapeEntry = Object.entries(files).find(([key]) => key.split('/').at(-1).toLowerCase() === 'shapes.txt');
  const shapes = Object.create(null);
  if (shapeEntry) {
    for (const point of csv(strFromU8(shapeEntry[1]))) {
      const lat = Number(point.shape_pt_lat), lon = Number(point.shape_pt_lon);
      if (!point.shape_id || !point.shape_pt_lat || !point.shape_pt_lon || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !/^\d+$/.test(point.shape_pt_sequence||'')) throw Error('Punto shape GTFS non valido');
      (shapes[point.shape_id] ||= []).push([Number(point.shape_pt_sequence), lat, lon]);
    }
    for (const [id, points] of Object.entries(shapes)) {
      points.sort((a, b) => a[0] - b[0]);
      if(points.length<2||new Set(points.map(p=>p[0])).size!==points.length)throw Error('Shape non valida: '+id);
      shapes[id] = points.map(([, lat, lon]) => [lat, lon]);
    }
  }

  const calendar = Object.create(null),calendarDates=Object.create(null);
  const weekdayFields = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (const c of parsed['calendar.txt']||[]) {
    field(c, 'service_id', 'calendar.txt');
    if(!/^\d{8}$/.test(c.start_date)||!/^\d{8}$/.test(c.end_date)||day(c.start_date)>day(c.end_date)||weekdayFields.some(d=>!['0','1'].includes(c[d])))throw Error('Calendario non valido: '+c.service_id);
    insert(calendar,c.service_id,{
      weekdays: weekdayFields.map(day => c[day] === '1'),
      startDate: c.start_date,
      endDate: c.end_date
    },'Servizio');
  }

  for(const c of parsed['calendar_dates.txt']||[]){
    if(!c.service_id||!/^\d{8}$/.test(c.date)||!['1','2'].includes(c.exception_type))throw Error('Eccezione GTFS non valida');
    day(c.date);
    const entries=calendarDates[c.service_id]??=Object.create(null);
    if(Object.hasOwn(entries,c.date))throw Error('Eccezione GTFS duplicata: '+c.service_id+' '+c.date);
    entries[c.date]=Number(c.exception_type);
  }
  for(const [id,t] of Object.entries(trips)){
    if(!calendar[t.serviceId]&&!Object.values(calendarDates[t.serviceId]||{}).includes(1))throw Error('Corsa senza servizio: '+id);
    if(t.shapeId&&!shapes[t.shapeId])throw Error('Shape sconosciuta: '+t.shapeId);
  }
  const grouped = new Map();
  for (const s of parsed['stop_times.txt']) {
    field(s, 'trip_id', 'stop_times.txt');
    field(s, 'stop_sequence', 'stop_times.txt');
    if (!trips[s.trip_id]) throw new Error(`Fermata riferita a una corsa sconosciuta: ${s.trip_id}`);
    if (!stops[s.stop_id]) throw new Error('Fermata sconosciuta: '+s.stop_id);
    if(!Number.isFinite(stops[s.stop_id].lat)||!Number.isFinite(stops[s.stop_id].lon))throw Error('Coordinate fermata non valide: '+s.stop_id);
    if(!/^\d+$/.test(s.stop_sequence||''))throw Error('Sequenza fermata non valida: '+s.trip_id);
    for(const value of [s.arrival_time,s.departure_time])if(value)serviceSeconds(value);
    const list = grouped.get(s.trip_id) || [];
    list.push(s);
    grouped.set(s.trip_id, list);
  }

  if(grouped.size!==Object.keys(trips).length)throw Error('Corsa senza fermate');
  const departures = [];
  for (const [tripId, rows] of grouped) {
    rows.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
    if(rows.length<2||new Set(rows.map(r=>Number(r.stop_sequence))).size!==rows.length||!rows[0].departure_time||!(rows.at(-1).arrival_time||rows.at(-1).departure_time))throw Error('Sequenza incompleta o duplicata: '+tripId);
    let lastSeconds=-1;
    for(const row of rows)for(const value of [row.arrival_time,row.departure_time])if(value){
     const n=serviceSeconds(value);if(n<lastSeconds)throw Error('Orari non monotoni: '+tripId);lastSeconds=n;
    }
    trips[tripId].origin = stops[rows.find(row => row.departure_time)?.stop_id]?.name || '';
    trips[tripId].destination = stops[rows.at(-1)?.stop_id]?.name || trips[tripId].headsign;
    const last = rows.at(-1);
    const terminalTime = last.arrival_time || last.departure_time || '';
    if (terminalTime && !/^\d{1,3}:\d{2}:\d{2}$/.test(terminalTime)) throw new Error(`Orario capolinea non valido nella corsa ${tripId}`);
    trips[tripId].terminus = terminalTime ? {
      stopId: last.stop_id, name: stops[last.stop_id].name, time: terminalTime,
      timeType: last.arrival_time ? 'arrivo' : 'partenza'
    } : null;
    rows.slice(0, -1).forEach(s => {
      if (!s.departure_time) return;
      const time = s.departure_time;
      if (!/^\d{1,3}:\d{2}:\d{2}$/.test(time)) throw new Error(`Orario di partenza non valido nella corsa ${tripId}`);
      departures.push({
        tripId,
        routeId: trips[tripId].routeId,
        serviceId: trips[tripId].serviceId,
        stopId: s.stop_id,
        stopSequence: Number(s.stop_sequence),
        time,
        timeType: 'partenza',
        stopName: stops[s.stop_id].name,
        headsign: trips[tripId].headsign
      });
    });
  }
  departures.sort((a, b) => a.time.localeCompare(b.time) || a.routeId.localeCompare(b.routeId) || a.tripId.localeCompare(b.tripId) || a.stopSequence - b.stopSequence);

  const feedEntry = Object.entries(files).find(([key]) => key.split('/').at(-1).toLowerCase() === 'feed_info.txt');
  const feedInfo = feedEntry ? csv(strFromU8(feedEntry[1]))[0] || {} : {};
  if (!departures.length) throw new Error('Il GTFS non contiene corse consultabili.');
  const data={
    schemaVersion: 5,
    sourceUrl: SOURCE_URL,
    downloadedAt,
    sourceHash,
    feedInfo: {
      publisher: feedInfo.feed_publisher_name || 'Alilaguna',
      version: feedInfo.feed_version || null,
      startDate: feedInfo.feed_start_date || null,
      endDate: feedInfo.feed_end_date || null,
      timezone
    },
    routes,
    trips,
    stops,
    shapes,
    calendar,
    calendarDates,
    departures
  };
  feedCoverage(data);
  return data;
}

export function convertZip(bytes,downloadedAt=new Date().toISOString()){
 if(bytes.length>MAX_ZIP_BYTES||bytes.length<22||bytes[0]!==0x50||bytes[1]!==0x4b)throw Error('Archivio GTFS ZIP non valido o troppo grande');
 let total=0,count=0;
 const files=unzipSync(bytes,{filter:f=>{
  if(++count>128||!Number.isSafeInteger(f.originalSize)||f.originalSize<0||(total+=f.originalSize)>MAX_UNPACKED_BYTES)throw Error('Contenuto GTFS oltre il limite consentito');
  return !f.name.endsWith('/');
 }});
 if(Object.values(files).reduce((sum,f)=>sum+f.length,0)>MAX_UNPACKED_BYTES)throw Error('Contenuto GTFS oltre il limite consentito');
 return normalizeGtfs(files,downloadedAt,digest(bytes));
}
// Only the exact public object explicitly redirected to by Alilaguna is trusted.
const OFFICIAL_STORAGE_URL='https://storage.googleapis.com/alilagunaweb/attuale/alilaguna.zip';
function isApprovedSource(url){
 return url.href===SOURCE_URL||url.href==='https://www.alilaguna.it/attuale/alilaguna.zip'||url.href===OFFICIAL_STORAGE_URL;
}
export async function downloadZip(fetchFn=globalThis.fetch){
 const signal=AbortSignal.timeout(30000);
 let url=new URL(SOURCE_URL),response;
 for(let hops=0;hops<=5;hops++){
  if(!isApprovedSource(url))throw Error('Fonte GTFS non verificata');
  response=await fetchFn(url.href,{headers:{'User-Agent':'ALI-Utility-GTFS/1.0',Accept:'application/zip'},signal,redirect:'manual'});
  if(response.url&&response.url!==url.href){await response.body?.cancel();throw Error('Fonte GTFS non verificata');}
  if(![301,302,303,307,308].includes(response.status))break;
  const location=response.headers.get('location');
  await response.body?.cancel();
  if(!location||hops===5)throw Error('Reindirizzamento GTFS non valido');
  url=new URL(location,url);
 }
 if(!response.ok||!response.body)throw Error('Download GTFS fallito: HTTP '+response.status);
 if(Number(response.headers.get('content-length'))>MAX_ZIP_BYTES){await response.body.cancel();throw Error('Archivio GTFS troppo grande');}
 const reader=response.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX_ZIP_BYTES)throw Error('Archivio GTFS troppo grande');chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return Buffer.concat(chunks,total);
}
