// Il catalogo descrive i turni, mentre shift-trips.csv collega i tratti GTFS.
// I due file sono versionati: nessun nominativo del prospetto viene pubblicato.
import { readdirSync, readFileSync } from 'node:fs';
import { minutes, validDate } from './shift-math.js';
import { tripHandovers } from '../../public/js/schedule-motion.js';

const resource = name => new URL(`../../resources/${name}`, import.meta.url);
const feed = JSON.parse(readFileSync(resource('gtfs/alilaguna.json'), 'utf8'));
export const catalogFields = ['linea', 'codice', 'inizio', 'fine', 'ore_retribuite',
  'turno_macchina', 'pontile_cambio', 'cavana', 'attivita', 'valido_dal', 'valido_al', 'fonte'];
const linkFields = ['linea', 'codice', 'trip_id', 'da_ora', 'a_ora', 'stato', 'nota',
  'valido_dal', 'valido_al', 'fonte'];

// Le date mancanti rappresentano periodi aperti, senza date fisse nel codice.
function normalizeDate(value,name,line) {
  if(!value)return '';
  const italian=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  const date=italian ? `${italian[3]}-${italian[2]}-${italian[1]}` : value;
  if(!validDate(date))throw Error(`resources/${name}:${line} — data non valida (${value})`);
  return date;
}
export const periodStart=row=>row.valido_dal || '0000-01-01';
export const periodEnd=row=>row.valido_al || '9999-12-31';
export const inPeriod=(row,date)=>periodStart(row)<=date && date<=periodEnd(row);
export const periodsOverlap=(a,b)=>periodStart(a)<=periodEnd(b) && periodStart(b)<=periodEnd(a);
const location=row=>row._csv || 'CSV';
function readRows(name,fields,optional=[]) {
  const [header,...lines]=readFileSync(resource(name),'utf8').replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  const columns=header.split(';').map(x=>x.trim());
  if(columns.some(x=>!fields.includes(x)&&!optional.includes(x)) ||
    fields.some(x=>!columns.includes(x)) || new Set(columns).size!==columns.length)
      throw Error(`resources/${name}:1 — intestazione CSV non valida`);
  return lines.map((line,i)=>({line,number:i+2}))
    .filter(({line})=>line.trim()&&!line.trimStart().startsWith('#')).map(({line,number})=>{
      const cells=line.split(';');
      if(cells.length!==columns.length)throw Error(`resources/${name}:${number} — colonne: attese ${columns.length}, trovate ${cells.length}`);
      const row=Object.fromEntries(columns.map((field,i)=>[field,cells[i].trim()]));
      for(const field of optional)row[field]??='';
      row.valido_dal=normalizeDate(row.valido_dal,name,number);
      row.valido_al=normalizeDate(row.valido_al,name,number);
      Object.defineProperty(row,'_csv',{value:`resources/${name}:${number}`,enumerable:false});
      return row;
    });
}
// Nuovi archivi leggibili automaticamente dalla cartella history/.
function archivedRows(prefix,fields,optional=[]) {
  return readdirSync(resource('history/')).filter(x=>x.startsWith(prefix+'-')&&x.endsWith('.csv'))
    .sort().flatMap(file=>readRows('history/'+file,fields,optional));
}
export const shiftCatalog=[
  ...archivedRows('shift-catalog',catalogFields,['mezzo_riferimento']),
  ...readRows('shift-catalog.csv',catalogFields,['mezzo_riferimento'])
];
// CSVs remain authoritative for their validity intervals. Additions are
// supplied by the authenticated application, never by the validation CLI.
const baseCatalog=shiftCatalog.slice();
export function setCatalogAdditions(rows){
 const accepted=[];
 for(const row of rows){
  if([...baseCatalog,...accepted].some(x=>x.codice===row.codice&&periodsOverlap(x,row)))continue;
  accepted.push(row);
 }
 shiftCatalog.splice(0,shiftCatalog.length,...baseCatalog,...accepted);
 return accepted;
}
const configuredLinks=[
  ...archivedRows('shift-trips',linkFields),
  ...readRows('shift-trips.csv',linkFields)
];

const knownCodes = new Set(shiftCatalog.map(row => row.codice));
const clockMinutes = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const tripTimes = new Map();
for (const row of feed.departures) {
  const times = tripTimes.get(row.tripId) || new Set();
  if (row.time) times.add(row.time.slice(0, 5));
  tripTimes.set(row.tripId, times);
}
for (const [id, trip] of Object.entries(feed.trips)) {
  if (trip.terminus?.time) tripTimes.get(id)?.add(trip.terminus.time.slice(0, 5));
}

for(const row of shiftCatalog) {
  const start=minutes(row.inizio),end=minutes(row.fine),paid=minutes(row.ore_retribuite);
  const duration=start==null||end==null?-1:(end<=start?end+1440:end)-start;
  if(!/^[A-Z0-9]{1,32}$/.test(row.codice)||!row.linea||start==null||end==null||start===end||
    paid==null||paid>duration||periodStart(row)>periodEnd(row))
    throw Error(`${location(row)} — turno ${row.codice || '(senza codice)'}: orario, ore o validita non validi`);
}
for(let i=0;i<shiftCatalog.length;i++)for(let j=i+1;j<shiftCatalog.length;j++){
  const a=shiftCatalog[i],b=shiftCatalog[j];
  if(a.codice===b.codice && periodsOverlap(a,b))
    throw Error(`${location(a)} e ${location(b)} — periodi sovrapposti per ${a.codice}`);
}
export const shiftCatalogWarnings = [];
export const shiftTripLinks = configuredLinks.filter(row => {
  const trip = feed.trips[row.trip_id];
  // Compatibilita con GTFS di altre linee, senza forzare Blu per tutte.
  const route = trip && feed.routes[trip.routeId];
  const norm = name => String(name || '').toLowerCase().replace(/^(linea|line)\s*/,'').replace(/[^a-z0-9]/g,'');
  const aliases=[trip?.routeId,route?.shortName,route?.longName,
    trip?.routeId==='A'?'Arancio':'',trip?.routeId==='B'?'Blu':''];
  const sameRoute=trip && aliases.some(name=>norm(name)===norm(row.linea));
  const times = tripTimes.get(row.trip_id);
  if (!knownCodes.has(row.codice) ||
      !['intera', 'tratto', 'cambio_da_verificare'].includes(row.stato) ||
      periodStart(row) > periodEnd(row))
    throw new Error(`Associazione GTFS non valida: ${row.codice} / ${row.trip_id}`);
  // Un aggiornamento GTFS può cambiare gli ID: il servizio deve continuare a
  // partire. I riferimenti non riconciliati restano segnalati per revisione.
  // Un turno puo coprire piu linee nello stesso giorno (per esempio LAA2).
  // Un'associazione puo' coprire piu versioni continue del turno.
  // La verifica completa dei buchi e nello script di validazione.
  const matchingTemplate = shiftCatalog.some(template=>
    template.codice===row.codice && periodsOverlap(template,row));
  const stops = times ? [...times].map(clockMinutes) : [];
  const withinTrip = time => !time || /^\d{2}:\d{2}$/.test(time) &&
    stops.length > 0 && clockMinutes(time) >= Math.min(...stops) && clockMinutes(time) <= Math.max(...stops);
  if (!trip || !sameRoute || !matchingTemplate ||
      !withinTrip(row.da_ora) || !withinTrip(row.a_ora) ||
      (row.da_ora && row.a_ora && clockMinutes(row.da_ora) > clockMinutes(row.a_ora))) {
    shiftCatalogWarnings.push(`${location(row)} — ${row.codice} / ${row.trip_id}: corsa, linea o tratto non coerenti`);
    return false;
  }
  return true;
});
if (shiftCatalogWarnings.length) console.warn(`Associazioni turno/GTFS da aggiornare: ${shiftCatalogWarnings.length}`);
const linksByTrip = new Map();
for (const row of shiftTripLinks) {
  const list = linksByTrip.get(row.trip_id) || [];
  list.push(row); linksByTrip.set(row.trip_id, list);
}

export function templateForDate(rows, code, date) {
  return rows.find(row => row.codice === code && inPeriod(row, date)) || null;
}
export function shiftTemplate(code, date) {
  return templateForDate(shiftCatalog, code, date);
}
export function dutyAssignments(tripId, date) {
  return (linksByTrip.get(tripId) || []).filter(row => inPeriod(row, date))
    .map(({ codice, da_ora, a_ora, stato, nota }) => ({ code: codice,
      machine: shiftTemplate(codice, date)?.turno_macchina || null,
      from: da_ora, through: a_ora, status: stato, note: nota }));
}
export function shiftDetail(code, date, schedule) {
  const template = shiftTemplate(code, date);
  if (!template) return null;
  const trips = new Map(schedule.trips.map(trip => [trip.id, trip]));
  const runs = shiftTripLinks.filter(row => row.codice === code && inPeriod(row, date))
    .map(link => {
      const trip = trips.get(link.trip_id);
      if (!trip) return null;
      const all = [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])];
      // Un cambio puo essere indicato fra due fermate: mostriamo il tratto
      // effettivamente coperto senza inventare una fermata all'ora di cambio.
      const first = link.da_ora ? all.findIndex(stop => stop.time.slice(0, 5) >= link.da_ora) : 0;
      const last = link.a_ora ? all.findLastIndex(stop => stop.time.slice(0, 5) <= link.a_ora) : all.length - 1;
      if (first < 0 || last < first) return null;
      const stops = all.slice(first, last + 1);
      const route = feed.routes[trip.routeId];
      return { id: trip.id, routeId: trip.routeId, routeName: route?.shortName, routeColor: route?.color, machineShift: trip.machineShift,
        from: stops[0]?.name, to: stops.at(-1)?.name, handovers: tripHandovers(trip.duties, all),
        duties: trip.duties.map(({code,from,through,status})=>({code,from,through,status})),
        start: stops[0]?.time, end: stops.at(-1)?.time, stops,
        status: link.stato, note: link.nota, changedAtStart: Boolean(link.da_ora), changedAtEnd: Boolean(link.a_ora) };
    }).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start));
  return { template, activities: template.attivita.split(',').map(item => item.trim()).filter(Boolean),
    trips: runs, tripCount: runs.length, feedAvailable: schedule.available,
    feedMessage: schedule.message || null, source: template.fonte };
}
