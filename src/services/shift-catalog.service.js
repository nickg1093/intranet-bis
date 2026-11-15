// Il catalogo descrive i turni, mentre shift-trips.csv collega i tratti GTFS.
// I due file sono versionati: nessun nominativo del prospetto viene pubblicato.
import { readFileSync } from 'node:fs';
import { minutes, validDate } from './shift-math.js';

const resource = name => new URL(`../../resources/${name}`, import.meta.url);
const feed = JSON.parse(readFileSync(resource('gtfs/alilaguna.json'), 'utf8'));
const catalogFields = ['linea', 'codice', 'inizio', 'fine', 'ore_retribuite', 'mezzo_riferimento',
  'turno_macchina', 'pontile_cambio', 'cavana', 'attivita', 'valido_dal', 'valido_al', 'fonte'];
const linkFields = ['linea', 'codice', 'trip_id', 'da_ora', 'a_ora', 'stato', 'nota',
  'valido_dal', 'valido_al', 'fonte'];

function readRows(name, fields) {
  const [header, ...lines] = readFileSync(resource(name), 'utf8').trim().split(/\r?\n/);
  if (header !== fields.join(';')) throw new Error(`Intestazione non valida: ${name}`);
  return lines.filter(line => line && !line.startsWith('#')).map((line, index) => {
    const cells = line.split(';');
    if (cells.length !== fields.length) throw new Error(`${name}, riga ${index + 2}: numero di colonne errato`);
    return Object.fromEntries(fields.map((field, i) => [field, cells[i].trim()]));
  });
}

export const shiftCatalog = readRows('shift-catalog.csv', catalogFields);
const configuredLinks = readRows('shift-trips.csv', linkFields);
const knownCodes = new Set(shiftCatalog.map(row => row.codice));
const tripTimes = new Map();
for (const row of feed.departures) {
  const times = tripTimes.get(row.tripId) || new Set();
  if (row.time) times.add(row.time.slice(0, 5));
  tripTimes.set(row.tripId, times);
}
for (const [id, trip] of Object.entries(feed.trips)) {
  if (trip.terminus?.time) tripTimes.get(id)?.add(trip.terminus.time.slice(0, 5));
}

for (const row of shiftCatalog) {
  const start = minutes(row.inizio), end = minutes(row.fine), paid = minutes(row.ore_retribuite);
  const duration = start == null || end == null ? -1 : (end <= start ? end + 1440 : end) - start;
  if (!row.codice || start == null || end == null || paid == null || paid > duration ||
      !validDate(row.valido_dal) || !validDate(row.valido_al) || row.valido_dal > row.valido_al)
    throw new Error(`Turno ${row.codice}: dati non validi`);
}
for (let i = 0; i < shiftCatalog.length; i++) {
  for (const other of shiftCatalog.slice(i + 1)) {
    const row = shiftCatalog[i];
    if (row.codice === other.codice && row.valido_dal <= other.valido_al && other.valido_dal <= row.valido_al)
      throw new Error(`Periodi sovrapposti per il turno ${row.codice}`);
  }
}
export const shiftCatalogWarnings = [];
export const shiftTripLinks = configuredLinks.filter(row => {
  const trip = feed.trips[row.trip_id];
  const expectedLine = trip?.routeId === 'A' ? 'Arancio' : 'Blu';
  const times = tripTimes.get(row.trip_id);
  if (!knownCodes.has(row.codice) || !['intera', 'tratto', 'cambio_da_verificare'].includes(row.stato) ||
      !validDate(row.valido_dal) || !validDate(row.valido_al) || row.valido_dal > row.valido_al)
    throw new Error(`Associazione GTFS non valida: ${row.codice} / ${row.trip_id}`);
  // Un aggiornamento GTFS può cambiare gli ID: il servizio deve continuare a
  // partire. I riferimenti non riconciliati restano segnalati per revisione.
  if (!trip || row.linea !== expectedLine || (row.da_ora && !times.has(row.da_ora)) || (row.a_ora && !times.has(row.a_ora))) {
    shiftCatalogWarnings.push(`${row.codice} / ${row.trip_id}`);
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

const inPeriod = (row, date) => row.valido_dal <= date && date <= row.valido_al;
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
      const first = link.da_ora ? all.findIndex(stop => stop.time.slice(0, 5) === link.da_ora) : 0;
      const last = link.a_ora ? all.findIndex(stop => stop.time.slice(0, 5) === link.a_ora) : all.length - 1;
      if (first < 0 || last < first) return null;
      const stops = all.slice(first, last + 1);
      return { id: trip.id, routeId: trip.routeId, from: stops[0]?.name, to: stops.at(-1)?.name,
        start: stops[0]?.time, end: stops.at(-1)?.time, stops,
        status: link.stato, note: link.nota, changedAtStart: Boolean(link.da_ora), changedAtEnd: Boolean(link.a_ora) };
    }).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start));
  return { template, activities: template.attivita.split(',').map(item => item.trim()).filter(Boolean),
    trips: runs, tripCount: runs.length, feedAvailable: schedule.available,
    feedMessage: schedule.message || null, source: template.fonte };
}
