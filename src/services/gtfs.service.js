// Trasforma il GTFS in corse: partenze alle fermate ordinarie e solo l'arrivo
// finale al capolinea. I dati geografici sono serviti a parte, su richiesta.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { dutyAssignments } from './shift-catalog.service.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const feedPath = path.resolve(here, '../../resources/gtfs/alilaguna.json');
const feed = JSON.parse(fs.readFileSync(feedPath, 'utf8'));

const dayInVenice = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

function isYmd(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function getDepartures(requestedDate = dayInVenice()) {
  if (!isYmd(requestedDate)) {
    return { available: false, serviceDate: requestedDate, trips: [], message: 'Data non valida.' };
  }
  const serviceYmd = requestedDate.replaceAll('-', '');
  const info = feed.feedInfo;
  if ((info.startDate && serviceYmd < info.startDate) || (info.endDate && serviceYmd > info.endDate)) {
    return {
      available: false,
      serviceDate: requestedDate,
      trips: [],
      feedVersion: info.version,
      validFrom: info.startDate,
      validThrough: info.endDate,
      message: 'La data selezionata non è coperta da questa versione del GTFS.'
    };
  }

  const weekday = new Date(`${requestedDate}T00:00:00Z`).getUTCDay();
  const active = new Set(Object.entries(feed.calendar)
    .filter(([, service]) => service.weekdays[weekday] && serviceYmd >= service.startDate && serviceYmd <= service.endDate)
    .map(([serviceId]) => serviceId));

  // Supporta anche la risorsa precedente. Gli arrivi delle fermate ordinarie
  // non entrano nell'elenco; il capolinea finale è tenuto separato.
  const rows = feed.departures.filter(row => active.has(row.serviceId));
  const grouped = new Map();
  for (const row of rows) {
    let trip = grouped.get(row.tripId);
    if (!trip) {
      const sourceTrip = feed.trips?.[row.tripId] || {};
      const duties = dutyAssignments(row.tripId, requestedDate);
      // Il personale può coprire anche un'altra linea (es. LAA2 sul Blu).
      // La macchina appartiene alla linea della corsa: tra i tratti validi
      // scegliamo la prima macchina con il relativo prefisso LA/LB.
      const orderedDuties = duties.filter(duty => duty.machine)
        .sort((a, b) => (a.from || '00:00').localeCompare(b.from || '00:00'));
      const prefix = row.routeId === 'A' ? 'LA' : row.routeId === 'B' ? 'LB' : null;
      const machineShift = prefix
        ? orderedDuties.find(duty => duty.machine.startsWith(prefix))?.machine || null
        : orderedDuties[0]?.machine || null;
      trip = {
        id: row.tripId,
        routeId: row.routeId,
        serviceId: row.serviceId,
        headsign: sourceTrip.headsign || row.headsign || '',
        origin: sourceTrip.origin || '',
        destination: sourceTrip.destination || '',
        directionId: sourceTrip.directionId || '',
        shapeId: sourceTrip.shapeId || '',
        terminus: sourceTrip.terminus || null,
        duties,
        machineShift,
        stops: []
      };
      grouped.set(row.tripId, trip);
    }
    const isArrivalOnly = row.timeType === 'arrivo' || !row.time;
    if (isArrivalOnly) {
      if (row.stopSequence >= Math.max(0, ...trip.stops.map(stop => stop.sequence))) trip.destination ||= row.stopName;
      continue;
    }
    trip.stops.push({ stopId: row.stopId, name: row.stopName, time: row.time, sequence: row.stopSequence });
  }

  const trips = [...grouped.values()]
    .filter(trip => trip.stops.length)
    .map(trip => {
      trip.stops.sort((a, b) => a.sequence - b.sequence);
      trip.origin ||= trip.stops[0].name;
      trip.destination ||= trip.headsign || trip.stops.at(-1).name;
      trip.departureTime = trip.stops[0].time;
      return trip;
    })
    .sort((a, b) => a.departureTime.localeCompare(b.departureTime) || a.routeId.localeCompare(b.routeId) || a.id.localeCompare(b.id));

  return {
    available: true,
    serviceDate: requestedDate,
    feedVersion: info.version,
    downloadedAt: feed.downloadedAt,
    validFrom: info.startDate,
    validThrough: info.endDate,
    routes: Object.values(feed.routes).sort((a, b) => a.shortName.localeCompare(b.shortName)),
    tripCount: trips.length,
    departureCount: trips.reduce((total, trip) => total + trip.stops.length, 0),
    trips,
    message: trips.length ? null : 'Il GTFS non prevede corse per questa data.'
  };
}

export function getMapData(requestedDate) {
  const schedule = getDepartures(requestedDate);
  if (!schedule.available) return { available: false, serviceDate: schedule.serviceDate, message: schedule.message };
  // Anche le corse del giorno di servizio precedente (oltre 24:00) possono
  // usare una shape assente nel servizio odierno: il feed completo è piccolo.
  const shapes = Object.fromEntries(Object.entries(feed.shapes || {}).filter(([, points]) => points.length > 1));
  const stops = Object.fromEntries(Object.entries(feed.stops || {}).filter(([, stop]) =>
    Number.isFinite(stop.lat) && Number.isFinite(stop.lon)));
  return { available: true, serviceDate: schedule.serviceDate, shapes, stops };
}

