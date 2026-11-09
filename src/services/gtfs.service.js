// Trasforma le righe GTFS in corse complete, mantenendo solo gli orari di
// partenza. Il capolinea resta indicato come destinazione, senza orario arrivo.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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

  // Supporta anche la risorsa precedente: le righe di arrivo non entrano mai
  // nell'elenco orari; possono solo fornire il nome del capolinea.
  const rows = feed.departures.filter(row => active.has(row.serviceId));
  const grouped = new Map();
  for (const row of rows) {
    let trip = grouped.get(row.tripId);
    if (!trip) {
      const sourceTrip = feed.trips?.[row.tripId] || {};
      trip = {
        id: row.tripId,
        routeId: row.routeId,
        serviceId: row.serviceId,
        headsign: sourceTrip.headsign || row.headsign || '',
        origin: sourceTrip.origin || '',
        destination: sourceTrip.destination || '',
        stops: []
      };
      grouped.set(row.tripId, trip);
    }
    const isArrivalOnly = row.timeType === 'arrivo' || !row.time;
    if (isArrivalOnly) {
      if (row.stopSequence >= Math.max(0, ...trip.stops.map(stop => stop.sequence))) trip.destination ||= row.stopName;
      continue;
    }
    trip.stops.push({ name: row.stopName, time: row.time, sequence: row.stopSequence });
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

