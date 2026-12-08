// Geometria della simulazione GTFS. Non usa GPS né stime di ritardo.
export function secondsOf(value) {
  const match = /^(\d{1,3}):(\d{2}):(\d{2})$/.exec(String(value || ''));
  if (!match || +match[2] > 59 || +match[3] > 59) return null;
  return +match[1] * 3600 + +match[2] * 60 + +match[3];
}

export function hhmm(value) {
  const seconds = secondsOf(value);
  if (seconds == null) return '—';
  // Il formato GTFS 25:00 indica l'una del giorno successivo del servizio.
  return `${String(Math.floor(seconds / 3600)).padStart(2, '0')}:${String(Math.floor(seconds % 3600 / 60)).padStart(2, '0')}`;
}

// Il turno macchina identifica la corsa; il turno del personale può cambiare
// in una fermata. L'estremo finale del tratto è escluso, così il subentrante
// compare esattamente all'ora del cambio riportata nel prospetto.
export function personnelAt(trip, serviceSeconds = null) {
  const duties = trip.duties || [];
  const codes = [...new Set(duties.map(duty => duty.code))];
  if (duties.some(duty => duty.status === 'cambio_da_verificare'))
    return { codes, label: `Cambio da verificare: ${codes.join(' / ')}`, uncertain: true };
  if (serviceSeconds == null)
    return { codes, label: codes.length ? `Personale ${codes.join(' / ')}` : 'Personale non indicato', uncertain: false };
  const seconds = value => value ? Number(value.slice(0, 2)) * 3600 + Number(value.slice(3, 5)) * 60 : null;
  const current = duties.filter(duty => (seconds(duty.from) == null || serviceSeconds >= seconds(duty.from)) &&
    (seconds(duty.through) == null || serviceSeconds < seconds(duty.through)));
  const activeCodes = [...new Set(current.map(duty => duty.code))];
  return { codes: activeCodes, label: activeCodes.length ? `Personale ${activeCodes.join(' / ')}` : 'Personale non indicato per questo tratto', uncertain: false };
}

export const HANDOVER_LABELS=Object.freeze({through:'Smonta',from:'Monta'});
export function tripHandovers(duties, stops) {
  const stopNames = new Map(stops.map(stop => [stop.time?.slice(0, 5), stop.name]));
  const entries = new Map();
  for (const [field, action] of Object.entries(HANDOVER_LABELS)) {
    for (const duty of duties || []) {
      const time = duty[field];
      if (!time) continue;
      if (!entries.has(time)) entries.set(time, { actions:new Set(), uncertain:false });
      const entry = entries.get(time);
      entry.actions.add(`${action} ${duty.code}`);
      entry.uncertain ||= duty.status === 'cambio_da_verificare';
    }
  }
  return [...entries].sort(([a],[b]) => a.localeCompare(b)).map(([time, entry]) => ({
    time, stopName:stopNames.get(time) || null, text:[...entry.actions].join(' · '), uncertain:entry.uncertain
  }));
}

export function routeStyle(route) {
  const hex = /^[0-9a-f]{6}$/i.test(route?.color || '') ? `#${route.color}` : '#1763a6';
  const channels = [1, 3, 5].map(index => parseInt(hex.slice(index, index + 2), 16) / 255)
    .map(value => value <= .04045 ? value / 12.92 : ((value + .055) / 1.055) ** 2.4);
  const luminance = .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2];
  return `--route-color:${hex};--route-text:${luminance > .18 ? '#0b1520' : '#ffffff'}`;
}

export function groupTripsByDestination(trips) {
  const groups = new Map();
  for (const trip of trips) {
    const destination = String(trip.destination || trip.headsign || 'Direzione non indicata').trim();
    const key = destination.toLocaleLowerCase('it');
    if (!groups.has(key)) groups.set(key, { destination, trips: [] });
    groups.get(key).trips.push(trip);
  }
  return [...groups.values()].sort((a, b) => a.destination.localeCompare(b.destination, 'it'))
    .map(group => ({ ...group, trips: group.trips.sort((a, b) =>
      a.departureTime.localeCompare(b.departureTime) || a.routeId.localeCompare(b.routeId) || a.id.localeCompare(b.id)) }));
}

// GTFS measures service time from local noon minus 12 hours, including DST.
const serviceOffset=new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Rome',timeZoneName:'shortOffset'});
export function serviceStart(date){
 const noon=Date.parse(date+'T12:00:00Z');if(!Number.isFinite(noon))return NaN;
 const label=serviceOffset.formatToParts(new Date(noon)).find(p=>p.type==='timeZoneName')?.value||'';
 const m=/GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(label);if(!m)return NaN;
 const minutes=(m[1]==='-'?-1:1)*(Number(m[2])*60+Number(m[3]||0));
 return noon-minutes*60000-43200000;
}
export function veniceClock(now = new Date()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Rome', hourCycle: 'h23', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'
  }).formatToParts(now).filter(part => part.type !== 'literal').map(part => [part.type, part.value]));
  return { date: `${parts.year}-${parts.month}-${parts.day}`,
    seconds: +parts.hour * 3600 + +parts.minute * 60 + +parts.second, instant:now.getTime() };
}

export function secondsForService(serviceDate, clock) {
  if (serviceDate === clock.date) return Number.isFinite(clock.instant)?(clock.instant-serviceStart(serviceDate))/1000:clock.seconds;
  const previous = new Date(`${serviceDate}T12:00:00Z`);
  if (!Number.isFinite(previous.getTime())) return null;
  previous.setUTCDate(previous.getUTCDate() + 1);
  return previous.toISOString().slice(0, 10) === clock.date ? (Number.isFinite(clock.instant)?(clock.instant-serviceStart(serviceDate))/1000:clock.seconds + 86400) : null;
}

// Il filtro usa la data di servizio GTFS: 25:00 appartiene ancora al giorno
// precedente e resta visibile dopo mezzanotte fino al termine del servizio.
export function futureDepartures(trips, serviceDate, clock, showAll = false) {
  const now = secondsForService(serviceDate, clock);
  return showAll || now == null ? trips : trips.filter(trip => (secondsOf(trip.departureTime) ?? -1) >= now);
}

const distance = (a, b) => {
  const north = (a[0] - b[0]) * 111_320;
  const east = (a[1] - b[1]) * 111_320 * Math.cos((a[0] + b[0]) * Math.PI / 360);
  return Math.hypot(north, east);
};

export function makeTrack(trip, shapes, stops) {
  const timed = [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])]
    .map((stop, railIndex) => ({ ...stop, railIndex, seconds: secondsOf(stop.time), gps: stops[stop.stopId] }))
    .filter(stop => stop.seconds != null && Number.isFinite(stop.gps?.lat) && Number.isFinite(stop.gps?.lon));
  if (timed.length < 2) return null;
  const rawShape = shapes[trip.shapeId];
  const points = Array.isArray(rawShape) && rawShape.length > 1 ? rawShape : timed.map(stop => [stop.gps.lat, stop.gps.lon]);
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) cumulative.push(cumulative[i - 1] + distance(points[i - 1], points[i]));
  let lastIndex = 0, lastOffset = 0;
  for (const stop of timed) {
    const target = [stop.gps.lat, stop.gps.lon];
    let best = { error: Infinity, offset: lastOffset, index: lastIndex };
    // La ricerca parte dal punto precedente: una shape con anelli non riporta
    // il mezzo indietro a un tratto già percorso.
    for (let i = lastIndex; i < points.length - 1; i++) {
      const a = points[i], b = points[i + 1];
      const latScale = 111_320, lonScale = latScale * Math.cos(target[0] * Math.PI / 180);
      const ax = (a[1] - target[1]) * lonScale, ay = (a[0] - target[0]) * latScale;
      const bx = (b[1] - target[1]) * lonScale, by = (b[0] - target[0]) * latScale;
      const dx = bx - ax, dy = by - ay;
      const fraction = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
      const error = Math.hypot(ax + fraction * dx, ay + fraction * dy);
      if (error < best.error) best = { error, offset: cumulative[i] + fraction * (cumulative[i + 1] - cumulative[i]), index: i };
    }
    stop.offset = Math.max(lastOffset, best.offset);
    lastOffset = stop.offset;
    lastIndex = best.index;
  }
  return { points, cumulative, timed, approximate:!(Array.isArray(rawShape)&&rawShape.length>1) };
}

// Temporal interpolation is independent of geometry, used by both rail and map.
export const TRIP_DETAIL_INTERVAL = 10_000;
export function timedPositionAt(stops, seconds) {
  if (!Number.isFinite(seconds) || !stops || stops.length < 2 ||
      stops.some((stop,i)=>!Number.isFinite(stop.seconds)||(i>0&&stop.seconds<stops[i-1].seconds)) ||
      stops[0].seconds===stops.at(-1).seconds || seconds < stops[0].seconds || seconds > stops.at(-1).seconds) return null;
  let index = 0;
  while (index + 1 < stops.length && seconds > stops[index + 1].seconds) index++;
  const a = stops[index], b = stops[Math.min(index + 1, stops.length - 1)];
  const fraction = b.seconds === a.seconds ? 0 : Math.max(0, Math.min(1, (seconds - a.seconds) / (b.seconds - a.seconds)));
  return {stopIndex:index,fraction};
}
export function railTrack(trip) {
  return [...(trip.stops||[]), ...(trip.terminus ? [trip.terminus] : [])]
    .map((stop,railIndex)=>({...stop,railIndex,seconds:secondsOf(stop.time)}));
}
export function positionAt(track, seconds) {
  const stops = track?.timed;
  const position = timedPositionAt(stops,seconds);
  if (!position) return null;
  const {stopIndex:index,fraction}=position;
  const a = stops[index], b = stops[Math.min(index + 1, stops.length - 1)];
  const offset = a.offset + (b.offset - a.offset) * fraction;
  const cumulative = track.cumulative;
  let segment = 0;
  while (segment + 1 < cumulative.length && cumulative[segment + 1] < offset) segment++;
  const length = cumulative[segment + 1] - cumulative[segment] || 1;
  const ratio = Math.max(0, Math.min(1, (offset - cumulative[segment]) / length));
  const p = track.points[segment], q = track.points[Math.min(segment + 1, track.points.length - 1)];
  return { lat: p[0] + (q[0] - p[0]) * ratio, lon: p[1] + (q[1] - p[1]) * ratio,
    stopIndex: index, fraction };
}
