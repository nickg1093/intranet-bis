// Legge il GTFS normalizzato dal repository. Il feed non viene esposto come file pubblico.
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
    return { available: false, serviceDate: requestedDate, departures: [], message: 'Data non valida.' };
  }
  const serviceYmd = requestedDate.replaceAll('-', '');
  const info = feed.feedInfo;
  if ((info.startDate && serviceYmd < info.startDate) || (info.endDate && serviceYmd > info.endDate)) {
    return {
      available: false,
      serviceDate: requestedDate,
      departures: [],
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
  const departures = feed.departures.filter(row => active.has(row.serviceId));

  return {
    available: true,
    serviceDate: requestedDate,
    feedVersion: info.version,
    downloadedAt: feed.downloadedAt,
    validFrom: info.startDate,
    validThrough: info.endDate,
    routes: Object.values(feed.routes).sort((a, b) => a.shortName.localeCompare(b.shortName)),
    departures,
    message: departures.length ? null : 'Il GTFS non prevede corse per questa data.'
  };
}
