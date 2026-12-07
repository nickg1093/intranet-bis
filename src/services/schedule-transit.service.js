// Passaggi soggetti a soglia: corse GTFS e trasferimenti a vuoto stimati.
// Il servizio macchina, non la singola corsa, decide se serve un trasferimento.
import {machinePrefix} from './gtfs.service.js';
import { withTideFreshness } from '../../public/js/tide-freshness.js';
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
export const ALERT_HORIZON_HOURS = 3;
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
const guglie = name => /guglie/i.test(name || '');
const guglieSide = name => /aeroporto|madonna dell.orto/i.test(name || '') ? 'nord'
  : /san marco|maria del giglio|rialto|san stae/i.test(name || '') ? 'sud' : null;
const stopName = stop => stop?.name || '';
const allStops = trip => [...(trip.stops || []), ...(trip.terminus ? [trip.terminus] : [])];
const personnel = trip => [...new Set((trip.duties || []).map(duty => duty.code).filter(Boolean))].join(' / ');
const makeWindow = (trip, serviceDate, from, to, kind, direction, location, reason = null) =>
  Number.isFinite(from) && Number.isFinite(to) && to > from
    ? { serviceDate, tripId: trip.id, feedId:trip.feedId,dataRevision:trip.dataRevision,line: trip.routeId, machine: trip.machineShift, machineAmbiguous: Boolean(trip.machineAmbiguous), personnel: personnel(trip),
      from, to, kind, direction, location, reason } : null;

// Solo i tratti che attraversano il punto di controllo. Per Guglie la finestra
// termina o comincia alla fermata omonima; la previsione copre l'avvicinamento.
export function passageWindows(trip, serviceDate) {
  const stops = allStops(trip);
  if (stops.length < 2) return [];
  const windows = [];
  for (let index = 1; index < stops.length; index++) {
    const left = stops[index - 1], right = stops[index];
    const from = serviceInstant(serviceDate, left.time), to = serviceInstant(serviceDate, right.time);
    if ((ferrovia(stopName(left)) && tronchetto(stopName(right))) ||
        (tronchetto(stopName(left)) && ferrovia(stopName(right)))) {
      windows.push(makeWindow(trip, serviceDate, from, to, 'corsa',
        ferrovia(stopName(left)) ? 'Ferrovia → Tronchetto' : 'Tronchetto → Ferrovia', 'Tronchetto'));
    }
    if ((/san stae/i.test(stopName(left)) && guglie(stopName(right))) ||
        (guglie(stopName(left)) && /san stae/i.test(stopName(right)))) {
      windows.push(makeWindow(trip, serviceDate, from, to, 'corsa',
        guglie(stopName(left)) ? 'Guglie → San Stae' : 'San Stae → Guglie', 'Guglie'));
    }
  }
  return windows.filter(Boolean);
}

// Un trasferimento è necessario solo se la corsa precedente/successiva dello
// stesso turno macchina non arriva/parte dal capolinea controllato.
export function machinePassageWindows(trips, serviceDate, emptyMinutes = 9) {
  const grouped = new Map(), windows = [];
  for (const trip of trips) {
    windows.push(...passageWindows(trip, serviceDate));
    if (!trip.machineShift) continue;
    const stops = allStops(trip);
    if (stops.length < 2) continue;
    const first = serviceInstant(serviceDate, stops[0].time);
    const last = serviceInstant(serviceDate, stops.at(-1).time);
    if (!Number.isFinite(first) || !Number.isFinite(last)) continue;
    const group = grouped.get(trip.machineShift) || [];
    group.push({ trip, stops, first, last }); grouped.set(trip.machineShift, group);
  }
  const checkpoints = [
    { at: ferrovia, location: 'Tronchetto', inbound: 'Tronchetto → Ferrovia', outbound: 'Ferrovia → Tronchetto' },
    { at: guglie, location: 'Guglie', inbound: 'San Stae → Guglie', outbound: 'Guglie → San Stae' }
  ];
  for (const group of grouped.values()) {
    group.sort((a, b) => a.first - b.first || a.last - b.last);
    // Se due corse hanno lo stesso codice macchina nello stesso istante, il
    // catalogo non prova quale sia la barca: niente trasferimenti inventati.
    if (group.some((entry, index) => group.slice(index + 1).some(next => next.first < entry.last))) continue;
    for (const entry of group) {
      const previous = group.filter(other => other !== entry && other.last <= entry.first)
        .sort((a, b) => b.last - a.last)[0];
      const next = group.find(other => other !== entry && other.first >= entry.last);
      // Due corse Arancio sullo stesso mezzo terminano e ripartono su lati
      // opposti delle Guglie: il passaggio intermedio non è nel GTFS.
      if (previous && machinePrefix(previous.trip)==='LA' && machinePrefix(entry.trip)==='LA') {
        const before = guglieSide(stopName(previous.stops.at(-1)));
        const after = guglieSide(stopName(entry.stops[0]));
        if (before && after && before !== after) {
          const direction = before === 'nord' ? 'Guglie → San Stae' : 'San Stae → Guglie';
          const window = makeWindow(entry.trip, serviceDate, previous.last, entry.first,
            'vuoto_stimato', direction, 'Guglie', 'Corse successive su lati opposti; passaggio a vuoto non presente nel GTFS.');
          if (window) windows.push({ ...window,
            personnel: [...new Set([...(previous.trip.duties || []), ...(entry.trip.duties || [])]
              .map(duty => duty.code).filter(Boolean))].join(' / ') });
        }
      }
      for (const point of checkpoints) {
        const firstName = stopName(entry.stops[0]), lastName = stopName(entry.stops.at(-1));
        const empty = emptyMinutes * MINUTE, margin = 5 * MINUTE;
        if (point.at(firstName) && !point.at(stopName(previous?.stops.at(-1)))) {
          const window = makeWindow(entry.trip, serviceDate, entry.first - empty - margin, entry.first,
            'vuoto_stimato', point.inbound, point.location, `Nessuna corsa precedente dello stesso turno arriva a ${point.location === 'Tronchetto' ? 'Ferrovia' : 'Guglie'}.`);
          if (window) windows.push(window);
        }
        if (point.at(lastName) && !point.at(stopName(next?.stops[0]))) {
          const window = makeWindow(entry.trip, serviceDate, entry.last, entry.last + empty + margin,
            'vuoto_stimato', point.outbound, point.location, `Nessuna corsa successiva dello stesso turno parte da ${point.location === 'Tronchetto' ? 'Ferrovia' : 'Guglie'}.`);
          if (window) windows.push(window);
        }
      }
    }
  }
  // Una partenza da Ferrovia può dipendere dall'arrivo precedente dello stesso
  // turno macchina, anche quando l'avvicinamento era un trasferimento a vuoto.
  // Si collega soltanto la corsa immediatamente precedente, non un passaggio
  // remoto dello stesso codice macchina.
  for (const outbound of windows.filter(window => window.location === 'Tronchetto' &&
      window.direction === 'Ferrovia → Tronchetto')) {
    let feeder = null;
    if (outbound.kind === 'vuoto_stimato') {
      feeder = windows.find(window => window.kind === 'corsa' && window.tripId === outbound.tripId &&
        window.machine === outbound.machine && window.direction === 'Tronchetto → Ferrovia' && window.to <= outbound.from);
    } else {
      const group = grouped.get(outbound.machine) || [];
      const entry = group.find(item => item.trip.id === outbound.tripId);
      if (!entry || !ferrovia(stopName(entry.stops[0]))) continue;
      const previous = group.filter(item => item !== entry && item.last <= entry.first)
        .sort((a, b) => b.last - a.last)[0];
      feeder = previous && ferrovia(stopName(previous.stops.at(-1)))
        ? windows.find(window => window.kind === 'corsa' && window.tripId === previous.trip.id &&
          window.machine === outbound.machine && window.direction === 'Tronchetto → Ferrovia' && window.to <= outbound.from)
        : windows.find(window => window.kind === 'vuoto_stimato' && window.tripId === outbound.tripId &&
          window.machine === outbound.machine && window.direction === 'Tronchetto → Ferrovia' && window.to <= outbound.from);
    }
    if (feeder) outbound.feeder = { tripId: feeder.tripId, kind: feeder.kind, from: feeder.from, to: feeder.to };
  }
  return windows;
}

// Le misure già rilevate conservano il nesso tra un arrivo impedito e la
// partenza successiva. Un dato mancante non viene interpretato come blocco.
function observedBlock(window, tide, threshold, now) {
  if (!Number.isFinite(threshold)) return false;
  const end = Math.min(window.to, now);
  if (end <= window.from) return false;
  const points = (tide?.punti || []).filter(point => point.tipo === 'osservazione')
    .map(point => ({ time: Date.parse(point.time), value: Number(point.valore) }))
    .filter(point => Number.isFinite(point.time) && Number.isFinite(point.value))
    .sort((a, b) => a.time - b.time);
  if (points.some(point => point.time >= window.from && point.time <= end && point.value > threshold)) return true;
  for (const at of [window.from, end]) {
    const right = points.findIndex(point => point.time >= at);
    if (right < 1) continue;
    const before = points[right - 1], after = points[right];
    if (after.time - before.time > 20 * MINUTE) continue;
    const value = before.value + (after.value - before.value) * (at - before.time) / (after.time - before.time);
    if (value > threshold) return true;
  }
  return false;
}

function levelAt(points, at) {
  if (at < points[0]?.time || at > points.at(-1)?.time) return null;
  const right = points.findIndex(point => point.time >= at);
  if (right < 0) return null;
  if (right === 0 || points[right].time === at) return points[right].value;
  const before = points[right - 1], after = points[right];
  if(after.time-before.time>30*MINUTE)return null;
  return before.value + (after.value - before.value) * (at - before.time) / (after.time - before.time);
}
export function evaluatePassage(window, tide, threshold, now = Date.now()) {
  if(tide?.available===false)return 'unknown';
  tide=withTideFreshness(tide||{},now);
  if (!Number.isFinite(threshold) || !tide?.available || !Number.isFinite(tide.livello_attuale)) return 'unknown';
  const start = Math.max(now, window.from);
  if (window.to <= start) return 'past';
  const points = [{ time: now, value: tide.livello_attuale },
    ...(tide.forecast_available?tide.punti || []:[]).filter(point => point.tipo === 'previsione' && point.valore!=null && String(point.valore).trim()!=='').map(point =>
      ({ time: Date.parse(point.time), value: Number(point.valore) }))
      .filter(point => point.time > now && Number.isFinite(point.time) && Number.isFinite(point.value))]
    .sort((a, b) => a.time - b.time);
  const end = Math.min(window.to, Date.parse(tide.forecast_covered_until));
  const covered = tide.forecast_available && Number.isFinite(end) && end >= window.to;
  const evaluatedEnd = covered ? window.to : Math.min(window.to, points.at(-1)?.time || now);
  const startLevel=levelAt(points,start),endLevel=levelAt(points,evaluatedEnd);
  const interior=points.filter(point=>point.time>start && point.time<evaluatedEnd);
  const complete=startLevel!==null && endLevel!==null &&
    [{time:start},...interior,{time:evaluatedEnd}].every((point,index,array)=>!index || point.time-array[index-1].time<=30*MINUTE);
  const levels = [startLevel,endLevel,
    ...points.filter(point => point.time > start && point.time < evaluatedEnd).map(point => point.value)]
    .filter(Number.isFinite);
  if (levels.some(level => level > threshold)) return 'blocked';
  return covered && complete && levels.length >= 2 ? 'allowed' : 'unknown';
}

export function transitAlerts(schedules, assignments, tide, now = Date.now()) {
  const horizon = now + ALERT_HORIZON_HOURS * HOUR;
  const unassigned = new Set(), unresolved = new Set(), items = [];
  const assessed = { Tronchetto: 0, Guglie: 0 };
  const evidence=withTideFreshness(tide||{},now);
  const codes=[...new Set(['B','A',...schedules.flatMap(s=>s.routes?.map(r=>r.id)||s.trips?.map(t=>t.routeId)||[])])];
  const byLine=Object.fromEntries(codes.map(code=>[code,{
    label:schedules.flatMap(s=>s.routes||[]).find(r=>r.id===code)?.longName||null,
    available:schedules.some(schedule=>(schedule.trips||[]).some(trip=>trip.routeId===code)),
    evidence_valid:Boolean(tide?.available!==false && evidence.available && evidence.forecast_available),
    assessed:0,blocked:0,replacement:0,unknown:0,unassigned:0,unresolved:0,assignmentUnknown:0
  }]));
  const missingByLine=Object.fromEntries(codes.map(code=>[code,new Set()])),unresolvedByLine=Object.fromEntries(codes.map(code=>[code,new Set()]));
  for (const schedule of schedules) {
    const allWindows = machinePassageWindows(schedule.trips || [], schedule.serviceDate);
    const windows = allWindows
      .filter(window => window.to > now && window.from <= horizon);
    for (const window of windows) {
      const line=byLine[window.line];
      if (!window.machine) { unresolved.add(`${schedule.serviceDate}:${window.tripId}`); unresolvedByLine[window.line]?.add(`${schedule.serviceDate}:${window.tripId}`);continue; }
      const boat = typeof assignments==='function'?assignments(window):assignments.get(`${schedule.serviceDate}:${window.machine}`);
      if (!boat) { if (window.machine) {unassigned.add(`${schedule.serviceDate}:${window.machine}`);missingByLine[window.line]?.add(`${schedule.serviceDate}:${window.machine}`);} continue; }
      if(boat.assignmentUnresolved){
        const key=`${schedule.serviceDate}:${window.machine}:${window.from}:${window.to}`;
        unresolved.add(key);unresolvedByLine[window.line]?.add(key);
        if(line){line.unknown++;line.assignmentUnknown++;}
        items.push({...window,status:'unknown',assignmentUnresolved:true,boat:'Assegnazione da verificare',boatId:null,threshold:null,action:'verifica_assegnazione',continuity:null});
        continue;
      }
      const rawThreshold = boat[window.location === 'Guglie' ? 'soglia_guglie' : 'soglia_tronchetto'];
      const threshold = rawThreshold == null || String(rawThreshold).trim()==='' ? NaN : Number(rawThreshold);
      const directStatus = evaluatePassage(window, tide, threshold, now);
      const feeder = window.feeder && allWindows.find(candidate => candidate.tripId === window.feeder.tripId &&
        candidate.kind === window.feeder.kind && candidate.from === window.feeder.from && candidate.to === window.feeder.to);
      const feederBoat=feeder?(typeof assignments==='function'?assignments(feeder):boat):null;
      const feederThreshold=feederBoat&&feederBoat.id===boat.id?threshold:NaN;
      const feederBlocked = feeder && Number.isFinite(feederThreshold) && (observedBlock(feeder, tide, feederThreshold, now) ||
        evaluatePassage(feeder, tide, feederThreshold, now) === 'blocked');
      const status = feederBlocked && directStatus !== 'blocked' ? 'replacement' : directStatus;
      if (status !== 'past') assessed[window.location]++;
      if(line && status!=='past'){line.assessed++;if(status in line)line[status]++;}
      if (status === 'allowed' || status === 'past') continue;
      const inbound = window.direction === 'Tronchetto → Ferrovia';
      const action = status === 'unknown' ? 'verifica_transito'
        : window.location === 'Guglie' ? 'soglia_guglie'
        : inbound && window.kind === 'corsa' ? 'frazionamento_arrivo'
          : inbound ? 'vuoto_impedito'
            : window.kind === 'vuoto_stimato' ? 'rientro_vuoto'
              : 'altra_unita_partenza';
      items.push({ ...window, status, boat: boat.nome, boatId: boat.id,
        threshold: Number.isFinite(threshold) ? threshold : null, action,
        continuity: feederBlocked ? feeder.kind === 'corsa' ? 'arrivo_frazionato' : 'vuoto_impedito' : null });
    }
  }
  items.sort((a, b) => a.from - b.from || a.machine.localeCompare(b.machine));
  const byLocation = Object.fromEntries(['Tronchetto', 'Guglie'].map(location => [location, {
    assessed: assessed[location],
    blocked: items.filter(item => item.location === location && item.status === 'blocked').length,
    replacement: items.filter(item => item.location === location && item.status === 'replacement').length,
    unknown: items.filter(item => item.location === location && item.status === 'unknown').length
  }]));
  for(const code of codes) {byLine[code].unassigned=missingByLine[code].size;byLine[code].unresolved=unresolvedByLine[code].size;}
  return { byLine, blocked: items.filter(item => item.status === 'blocked').length,
    replacement: items.filter(item => item.status === 'replacement').length,
    unknown: items.filter(item => item.status === 'unknown').length,
    unassigned: unassigned.size, unassignedMachines: [...unassigned].map(key => key.split(':').at(-1)).sort(),
    unresolved: unresolved.size, byLocation, items: items.slice(0, 60) };
}
