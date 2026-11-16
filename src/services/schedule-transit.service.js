// Passaggi sotto il ponte al Tronchetto: corse GTFS e trasferimenti a vuoto.
// Gli orari a vuoto sono finestre stimate, mai presentati come corse ufficiali.
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const ZONE = 'Europe/Rome';
const offsetFormat = new Intl.DateTimeFormat('en-US', { timeZone: ZONE, timeZoneName: 'shortOffset' });
function offsetAt(instant) {
  const label = offsetFormat.formatToParts(new Date(instant)).find(part => part.type === 'timeZoneName')?.value || '';
  const match = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(label);
  if (!match) throw new Error('Fuso orario di Venezia non disponibile');
  return (match[1] === '-' ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3] || 0));
}
export function serviceInstant(date, time) {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(time || '');
  if (!match || Number(match[2]) > 59) return NaN;
  const [year, month, day] = date.split('-').map(Number);
  const local = Date.UTC(year, month - 1, day, Number(match[1]), Number(match[2]));
  let instant = local - offsetAt(local) * MINUTE;
  instant = local - offsetAt(instant) * MINUTE;
  return instant;
}
const ferrovia = name => /ferrovia compartimentale/i.test(name || '');
const tronchetto = name => /tronchetto/i.test(name || '');
const stopName = stop => stop?.name || '';
export function passageWindows(trip, serviceDate, emptyMinutes = 9) {
  const stops = [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])];
  if (stops.length < 2) return [];
  const windows = [];
  const add = (from, to, kind, direction) => {
    if (Number.isFinite(from) && Number.isFinite(to) && to > from)
      windows.push({ serviceDate, tripId: trip.id, machine: trip.machineShift, from, to, kind, direction });
  };
  for (let index = 1; index < stops.length; index++) {
    const left = stops[index - 1], right = stops[index];
    if ((ferrovia(stopName(left)) && tronchetto(stopName(right))) ||
        (tronchetto(stopName(left)) && ferrovia(stopName(right)))) {
      add(serviceInstant(serviceDate, left.time), serviceInstant(serviceDate, right.time), 'corsa',
        ferrovia(stopName(left)) ? 'Ferrovia → Tronchetto' : 'Tronchetto → Ferrovia');
    }
  }
  const first = stops[0], last = stops.at(-1), empty = emptyMinutes * MINUTE;
  if (ferrovia(stopName(first))) {
    const at = serviceInstant(serviceDate, first.time);
    add(at - empty - 5 * MINUTE, at, 'vuoto_stimato', 'Tronchetto → Ferrovia');
  }
  if (ferrovia(stopName(last))) {
    const at = serviceInstant(serviceDate, last.time);
    add(at, at + empty + 5 * MINUTE, 'vuoto_stimato', 'Ferrovia → Tronchetto');
  }
  return windows;
}

function levelAt(points, at) {
  if (at < points[0]?.time || at > points.at(-1)?.time) return null;
  const right = points.findIndex(point => point.time >= at);
  if (right < 0) return null;
  if (right === 0 || points[right].time === at) return points[right].value;
  const before = points[right - 1], after = points[right];
  return before.value + (after.value - before.value) * (at - before.time) / (after.time - before.time);
}
export function evaluatePassage(window, tide, threshold, now = Date.now()) {
  if (!Number.isFinite(threshold) || !tide?.available || !Number.isFinite(tide.livello_attuale)) return 'unknown';
  const start = Math.max(now, window.from);
  if (window.to <= start) return 'past';
  const points = [{ time: now, value: tide.livello_attuale },
    ...(tide.punti || []).filter(point => point.tipo === 'previsione').map(point =>
      ({ time: Date.parse(point.time), value: Number(point.valore) }))
      .filter(point => point.time > now && Number.isFinite(point.time) && Number.isFinite(point.value))]
    .sort((a, b) => a.time - b.time);
  const end = Math.min(window.to, Date.parse(tide.forecast_covered_until));
  const covered = tide.forecast_available && Number.isFinite(end) && end >= window.to;
  const evaluatedEnd = covered ? window.to : Math.min(window.to, points.at(-1)?.time || now);
  const levels = [levelAt(points, start), levelAt(points, evaluatedEnd),
    ...points.filter(point => point.time > start && point.time < evaluatedEnd).map(point => point.value)]
    .filter(Number.isFinite);
  if (levels.some(level => level > threshold)) return 'blocked';
  return covered && levels.length >= 2 ? 'allowed' : 'unknown';
}

export function transitAlerts(schedules, assignments, tide, now = Date.now()) {
  const horizon = now + 18 * HOUR;
  const unassigned = new Set(), items = [];
  for (const schedule of schedules) for (const trip of schedule.trips || []) {
    const windows = passageWindows(trip, schedule.serviceDate)
      .filter(window => window.to > now && window.from <= horizon);
    if (!windows.length) continue;
    const machine = trip.machineShift;
    const boat = assignments.get(`${schedule.serviceDate}:${machine}`);
    if (!boat) { if (machine) unassigned.add(`${schedule.serviceDate}:${machine}`); continue; }
    for (const window of windows) {
      const status = evaluatePassage(window, tide, boat.soglia_tronchetto, now);
      if (status === 'allowed' || status === 'past') continue;
      items.push({ ...window, status, boat: boat.nome, boatId: boat.id,
        threshold: boat.soglia_tronchetto });
    }
  }
  items.sort((a, b) => Number(a.status !== 'blocked') - Number(b.status !== 'blocked') ||
    a.from - b.from || a.machine.localeCompare(b.machine));
  return { blocked: items.filter(item => item.status === 'blocked').length,
    unknown: items.filter(item => item.status === 'unknown').length,
    unassigned: unassigned.size, items: items.slice(0, 60) };
}
