// Trasforma il GTFS in corse: partenze alle fermate ordinarie e solo l'arrivo
// finale al capolinea. I dati geografici sono serviti a parte, su richiesta.
import {currentArchive,dataRevision} from './gtfs-archive.js';
import {activeServiceIds} from './seasonal-gtfs.js';
import { dutyAssignments } from './shift-catalog.service.js';

// Route IDs can change or be reused: known operational prefixes follow
// the declared line name, not the ID alone.
export function machinePrefix(trip){
 if(trip.machinePrefix!==undefined)return trip.machinePrefix;
 return trip.routeId==='A'?'LA':trip.routeId==='B'?'LB':null;
}
function routePrefix(route){
 const name=String(route?.longName||'').trim().toLowerCase().replace(/^linea\s+/,'');
 return name==='arancio'?'LA':name==='blu'?'LB':null;
}

const dayInVenice = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit'
}).format(new Date());

function isYmd(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const seconds = time => {
  const [hour, minute, second] = String(time || '').split(':').map(Number);
  return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 3600 + minute * 60 + (second || 0) : NaN;
};
const stopKey = stop => {
  const name = stop?.name || '';
  if (/ferrovia/i.test(name)) return 'ferrovia';
  if (/aeroporto/i.test(name)) return 'aeroporto';
  return stop?.stopId || name;
};

// I codici del personale possono cambiare durante la corsa. Una corsa Blu
// con due codici LB candidati appartiene alla macchina che può davvero
// coprirla: prima escludiamo le sovrapposizioni, poi cerchiamo la continuità
// di fermata con la corsa precedente e successiva.
export function resolveMachineShifts(trips) {
  const intervals = trips.map(trip => {
    const stops = [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])];
    const prefix = machinePrefix(trip);
    const candidates = [...new Set((trip.duties || []).map(duty => duty.machine)
      .filter(machine => machine && (!prefix || machine.startsWith(prefix))))];
    return { trip, candidates, start: seconds(stops[0]?.time), end: seconds(stops.at(-1)?.time),
      origin: stopKey(stops[0]), destination: stopKey(stops.at(-1)) };
  });
  const fixed = intervals.filter(item => item.candidates.length === 1);
  const chosen = new Map(fixed.map(item => [item.trip.id, item.candidates[0]]));
  for (const item of intervals.filter(row => row.candidates.length > 1)
    .sort((a, b) => a.start - b.start || a.trip.id.localeCompare(b.trip.id))) {
    const choices = item.candidates.map(machine => {
      const others = intervals.filter(other => other !== item && chosen.get(other.trip.id) === machine);
      if (others.some(other => other.start < item.end && item.start < other.end)) return { machine, score: Infinity };
      const before = others.filter(other => other.end <= item.start).sort((a, b) => b.end - a.end)[0];
      const after = others.filter(other => other.start >= item.end).sort((a, b) => a.start - b.start)[0];
      const continuity = (neighbor, sameStop, gap) => neighbor
        ? (sameStop ? 0 : 3600) + Math.max(0, gap) : 10_000;
      const score = continuity(before, before?.destination === item.origin, item.start - before?.end) +
        continuity(after, after?.origin === item.destination, after?.start - item.end);
      return { machine, score };
    }).sort((a, b) => a.score - b.score || a.machine.localeCompare(b.machine));
    if (Number.isFinite(choices[0]?.score) && (machinePrefix(item.trip)||choices[0].score!==choices[1]?.score)) chosen.set(item.trip.id, choices[0].machine);
  }
  for (const item of intervals) for (const other of intervals) {
    if (item === other || chosen.get(item.trip.id) !== chosen.get(other.trip.id) ||
        !chosen.has(item.trip.id)) continue;
    if (item.start < other.end && other.start < item.end) {
      chosen.delete(item.trip.id); chosen.delete(other.trip.id);
    }
  }
  for (const item of intervals) {
    item.trip.machineShift = chosen.get(item.trip.id) || null;
    if (item.candidates.length && !item.trip.machineShift) item.trip.machineAmbiguous = true;
  }
  return trips;
}

export function getDepartures(requestedDate = dayInVenice()) {
  if (!isYmd(requestedDate)) {
    return { available: false, serviceDate: requestedDate, trips: [], message: 'Data non valida.' };
  }
  const revision=dataRevision();
  let selected;
  try { selected=currentArchive().select(requestedDate); }
  catch { return {available:false,serviceDate:requestedDate,trips:[],dataRevision:revision,message:'Archivio GTFS temporaneamente non disponibile.'}; }
  if(!selected)return {available:false,serviceDate:requestedDate,trips:[],dataRevision:revision,message:'Nessun GTFS archiviato per questa data.'};
  const {feed,feedId,from,through}=selected,info=feed.feedInfo;
  const active=activeServiceIds(feed,requestedDate);
  // Supporta anche la risorsa precedente. Gli arrivi delle fermate ordinarie
  // non entrano nell'elenco; il capolinea finale è tenuto separato.
  const rows = feed.departures.filter(row => active.has(row.serviceId));
  const grouped = new Map();
  for (const row of rows) {
    let trip = grouped.get(row.tripId);
    if (!trip) {
      const sourceTrip = feed.trips?.[row.tripId] || {};
      const duties = dutyAssignments(row.tripId, requestedDate,feedId);
      // Il personale può coprire anche un'altra linea (es. LAA2 sul Blu).
      // La macchina appartiene alla linea della corsa: tra i tratti validi
      // scegliamo la prima macchina con il relativo prefisso LA/LB.
      const orderedDuties = duties.filter(duty => duty.machine)
        .sort((a, b) => (a.from || '00:00').localeCompare(b.from || '00:00'));
      const prefix = routePrefix(feed.routes[row.routeId]);
      const machineShift = prefix
        ? orderedDuties.find(duty => duty.machine.startsWith(prefix))?.machine || null
        : orderedDuties[0]?.machine || null;
      trip = {
        id: row.tripId,
        feedId,dataRevision:revision,machinePrefix:prefix,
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
      if(trip.terminus?.stopId===row.stopId)trip.terminus={...trip.terminus,sequence:row.stopSequence};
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

  resolveMachineShifts(trips);
  return {
    available: true,
    serviceDate: requestedDate,
    feedVersion: info.version,
    feedId,dataRevision:revision,
    operationalStatus: !trips.length?'no-service':trips.every(t=>t.duties.length)?'available':trips.some(t=>t.duties.length)?'partial':'unavailable',
    downloadedAt: feed.downloadedAt,
    validFrom: from.replaceAll('-',''),
    validThrough: through.replaceAll('-',''),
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
  const selected=currentArchive().select(schedule.serviceDate);
  const feed=selected.feed;
  const shapes = Object.fromEntries(Object.entries(feed.shapes || {}).filter(([, points]) => points.length > 1));
  const stops = Object.fromEntries(Object.entries(feed.stops || {}).filter(([, stop]) =>
    Number.isFinite(stop.lat) && Number.isFinite(stop.lon)));
  return { available: true, serviceDate: schedule.serviceDate, feedId:schedule.feedId,dataRevision:schedule.dataRevision,shapes, stops };
}

