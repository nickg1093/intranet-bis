// Scarica e normalizza il GTFS Alilaguna: partenze alle fermate ordinarie,
// arrivo solo al capolinea finale. Shape e coordinate restano dati statici.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { unzipSync, strFromU8 } from 'fflate';

const URL = 'https://alilaguna.it/attuale/alilaguna.zip';
const MAX_ZIP_BYTES = 5 * 1024 * 1024;
const MAX_UNPACKED_BYTES = 20 * 1024 * 1024;
const REQUIRED = ['routes.txt', 'trips.txt', 'stop_times.txt', 'stops.txt', 'calendar.txt'];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = path.join(root, 'resources', 'gtfs', 'alilaguna.json');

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
  if (!rows.length) return [];
  const headers = rows.shift().map(h => h.trim());
  return rows.map(cells => Object.fromEntries(headers.map((h, i) => [h, (cells[i] || '').trim()])));
}

function field(record, key, file) {
  if (!record || !(key in record)) throw new Error(`${file}: colonna obbligatoria mancante: ${key}`);
}

function normalize(files, downloadedAt, sourceHash) {
  const parsed = Object.fromEntries(REQUIRED.map(name => {
    const entry = Object.entries(files).find(([key]) => key.split('/').at(-1).toLowerCase() === name);
    if (!entry) throw new Error(`GTFS incompleto: manca ${name}`);
    return [name, csv(strFromU8(entry[1]))];
  }));

  const routes = {};
  for (const r of parsed['routes.txt']) {
    field(r, 'route_id', 'routes.txt');
    routes[r.route_id] = {
      id: r.route_id,
      shortName: r.route_short_name || r.route_id,
      longName: r.route_long_name || r.route_short_name || r.route_id,
      description: r.route_desc || '',
      color: r.route_color || '',
      textColor: r.route_text_color || ''
    };
  }

  const trips = {};
  for (const t of parsed['trips.txt']) {
    field(t, 'trip_id', 'trips.txt');
    if (!routes[t.route_id]) throw new Error(`Corsa ${t.trip_id}: linea sconosciuta ${t.route_id}`);
    trips[t.trip_id] = { id: t.trip_id, routeId: t.route_id, serviceId: t.service_id, headsign: t.trip_headsign || '', directionId: t.direction_id || '', shapeId: t.shape_id || '' };
  }

  const stops = {};
  for (const s of parsed['stops.txt']) {
    if (!s.stop_id) continue;
    const lat = Number(s.stop_lat), lon = Number(s.stop_lon);
    stops[s.stop_id] = { id: s.stop_id, name: s.stop_name || s.stop_id,
      lat: Number.isFinite(lat) && Math.abs(lat) <= 90 ? lat : null,
      lon: Number.isFinite(lon) && Math.abs(lon) <= 180 ? lon : null };
  }

  const shapeEntry = Object.entries(files).find(([key]) => key.split('/').at(-1).toLowerCase() === 'shapes.txt');
  const shapes = {};
  if (shapeEntry) {
    for (const point of csv(strFromU8(shapeEntry[1]))) {
      const lat = Number(point.shape_pt_lat), lon = Number(point.shape_pt_lon);
      if (!point.shape_id || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
      (shapes[point.shape_id] ||= []).push([Number(point.shape_pt_sequence), lat, lon]);
    }
    for (const [id, points] of Object.entries(shapes)) {
      points.sort((a, b) => a[0] - b[0]);
      shapes[id] = points.map(([, lat, lon]) => [lat, lon]);
    }
  }

  const calendar = {};
  const weekdayFields = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  for (const c of parsed['calendar.txt']) {
    field(c, 'service_id', 'calendar.txt');
    calendar[c.service_id] = {
      weekdays: weekdayFields.map(day => c[day] === '1'),
      startDate: c.start_date,
      endDate: c.end_date
    };
  }

  const grouped = new Map();
  for (const s of parsed['stop_times.txt']) {
    field(s, 'trip_id', 'stop_times.txt');
    field(s, 'stop_sequence', 'stop_times.txt');
    if (!trips[s.trip_id]) throw new Error(`Fermata riferita a una corsa sconosciuta: ${s.trip_id}`);
    if (!stops[s.stop_id]) throw new Error(`Fermata sconosciuta: ${s.stop_id}`);
    const list = grouped.get(s.trip_id) || [];
    list.push(s);
    grouped.set(s.trip_id, list);
  }

  const departures = [];
  for (const [tripId, rows] of grouped) {
    rows.sort((a, b) => Number(a.stop_sequence) - Number(b.stop_sequence));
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
  return {
    schemaVersion: 4,
    sourceUrl: URL,
    downloadedAt,
    sourceHash,
    feedInfo: {
      publisher: feedInfo.feed_publisher_name || 'Alilaguna',
      version: feedInfo.feed_version || null,
      startDate: feedInfo.feed_start_date || null,
      endDate: feedInfo.feed_end_date || null,
      timezone: 'Europe/Rome'
    },
    routes,
    trips,
    stops,
    shapes,
    calendar,
    departures
  };
}

const response = await fetch(URL, {
  headers: { 'User-Agent': 'Intranet-BIS-GTFS/1.0', Accept: 'application/zip' },
  signal: AbortSignal.timeout(30000),
  redirect: 'follow'
});
if (!response.ok) throw new Error(`Download GTFS fallito: HTTP ${response.status}`);
const bytes = new Uint8Array(await response.arrayBuffer());
if (bytes.length > MAX_ZIP_BYTES) throw new Error('Archivio GTFS oltre il limite di dimensione consentito.');
if (bytes.length < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('La risposta non è un archivio ZIP valido.');
const unpacked = unzipSync(bytes);
const unpackedSize = Object.values(unpacked).reduce((sum, entry) => sum + entry.length, 0);
if (unpackedSize > MAX_UNPACKED_BYTES) throw new Error('Contenuto GTFS oltre il limite di dimensione consentito.');

const sourceHash = createHash('sha256').update(bytes).digest('hex');
const data = normalize(unpacked, new Date().toISOString(), sourceHash);
fs.mkdirSync(path.dirname(output), { recursive: true });
if (fs.existsSync(output)) {
  try {
    const previous = JSON.parse(fs.readFileSync(output, 'utf8'));
    const isDepartureOnly = previous.schemaVersion >= 4 && previous.departures.every(row => row.timeType === 'partenza');
    if (previous.sourceHash === sourceHash && isDepartureOnly) {
      console.log(`GTFS ${data.feedInfo.version || '(senza versione)'} invariato.`);
      process.exit(0);
    }
  } catch { /* file precedente incompleto: viene sostituito solo dopo aver validato il nuovo feed */ }
}
const temporary = `${output}.tmp`;
fs.writeFileSync(temporary, JSON.stringify(data));
fs.renameSync(temporary, output);
console.log(`GTFS ${data.feedInfo.version || '(senza versione)'}: ${data.departures.length} orari normalizzati in ${path.relative(root, output)}`);
