import test from 'node:test';
import assert from 'node:assert/strict';
import { getDepartures } from '../src/services/gtfs.service.js';
import { ALERT_HORIZON_HOURS, evaluatePassage, machinePassageWindows, passageWindows, serviceInstant, transitAlerts } from '../src/services/schedule-transit.service.js';
import { transitAlertCopy } from '../public/js/transit-alert-copy.js';

const stop = (name, time) => ({ name, time, stopId: name });
const testTrip = (id, machineShift, first, last) => ({ id, routeId: 'B', machineShift,
  duties: [{ code: 'LBA1' }], stops: [first], terminus: last, departureTime: first.time });
const alertTide = (now, observations, forecasts) => ({ available: true, livello_attuale: 70, updated_at:new Date(now).toISOString(),forecast_updated_at:new Date(now).toISOString(),
  forecast_available: true, forecast_covered_until: new Date(forecasts.at(-1)[0]).toISOString(),
  punti: [...observations.map(([time, value]) => ({ tipo: 'osservazione', time: new Date(time).toISOString(), valore: value })),
    ...forecasts.map(([time, value]) => ({ tipo: 'previsione', time: new Date(time).toISOString(), valore: value }))] });
const at = time => serviceInstant('2026-11-16', time);
const assignedBoat = new Map([['2026-11-16:LBA0', { id: 1, nome: 'Barca prova', soglia_tronchetto: 80 }]]);

test('un arrivo frazionato richiede altra unità anche nella partenza successiva sicura', () => {
  const trips = [
    testTrip('arrivo', 'LBA0', stop('Tronchetto', '10:00:00'), stop('Ferrovia Compartimentale', '10:10:00')),
    testTrip('partenza', 'LBA0', stop('Ferrovia Compartimentale', '10:12:00'), stop('Tronchetto', '10:22:00'))
  ];
  const now = at('09:50');
  const tide = alertTide(now, [], [[now + 10 * 60_000, 90], [at('10:10'), 90],
    [at('10:12'), 70], [at('10:30'), 70]]);
  const alerts = transitAlerts([{ serviceDate: '2026-11-16', trips }], assignedBoat, tide, now).items;
  assert.equal(alerts.find(item => item.tripId === 'arrivo').action, 'frazionamento_arrivo');
  const departure = alerts.find(item => item.tripId === 'partenza');
  assert.equal(departure.status, 'replacement');
  assert.equal(departure.continuity, 'arrivo_frazionato');
  assert.equal(transitAlertCopy(departure).stop, 'Ferrovia');
});

test('la misura storica conserva il vincolo dopo la fine della corsa in arrivo', () => {
  const trips = [
    testTrip('arrivo', 'LBA0', stop('Tronchetto', '10:00:00'), stop('Ferrovia Compartimentale', '10:10:00')),
    testTrip('partenza', 'LBA0', stop('Ferrovia Compartimentale', '10:12:00'), stop('Tronchetto', '10:22:00'))
  ];
  const now = at('10:11');
  const tide = alertTide(now, [[at('10:00'), 90], [at('10:10'), 90]],
    [[at('10:12'), 70], [at('10:30'), 70]]);
  const departure = transitAlerts([{ serviceDate: '2026-11-16', trips }], assignedBoat, tide, now).items
    .find(item => item.tripId === 'partenza');
  assert.equal(departure.status, 'replacement');
  assert.equal(departure.continuity, 'arrivo_frazionato');
});

test('un avvicinamento a vuoto impedito vincola la partenza da Ferrovia', () => {
  const trips = [testTrip('partenza', 'LBA0', stop('Ferrovia Compartimentale', '10:12:00'), stop('Tronchetto', '10:22:00'))];
  const now = at('09:50');
  const tide = alertTide(now, [], [[at('10:00'), 90], [at('10:05'), 90],
    [at('10:10'), 70], [at('10:30'), 70]]);
  const alerts = transitAlerts([{ serviceDate: '2026-11-16', trips }], assignedBoat, tide, now).items;
  assert.ok(alerts.some(item => item.kind === 'vuoto_stimato' && item.action === 'vuoto_impedito'));
  const departure = alerts.find(item => item.kind === 'corsa');
  assert.equal(departure.status, 'replacement');
  assert.equal(departure.continuity, 'vuoto_impedito');
});

test('il rientro a vuoto segue l’arrivo frazionato ma non appare come corsa GTFS', () => {
  const trips = [testTrip('arrivo', 'LBA0', stop('Tronchetto', '10:00:00'), stop('Ferrovia Compartimentale', '10:10:00'))];
  const now = at('09:50');
  const tide = alertTide(now, [], [[at('10:00'), 90], [at('10:05'), 90],
    [at('10:10'), 70], [at('10:30'), 70]]);
  const alerts = transitAlerts([{ serviceDate: '2026-11-16', trips }], assignedBoat, tide, now).items;
  const emptyReturn = alerts.find(item => item.direction === 'Ferrovia → Tronchetto' && item.kind === 'vuoto_stimato');
  assert.equal(emptyReturn.status, 'replacement');
  assert.equal(emptyReturn.action, 'rientro_vuoto');
});

test('il collegamento segue il turno macchina reale senza duplicare un vuoto', () => {
  const schedule = getDepartures('2026-11-16');
  const windows = machinePassageWindows(schedule.trips, schedule.serviceDate);
  const departure = windows.find(item => item.tripId === 'B_FERR_AERO_12' && item.direction === 'Ferrovia → Tronchetto');
  assert.equal(departure.feeder?.tripId, 'B_AERO_FERR_4');
  assert.equal(departure.feeder?.kind, 'corsa');
  assert.ok(!windows.some(item => item.tripId === 'B_FERR_AERO_12' && item.kind === 'vuoto_stimato'));
  const first = windows.find(item => item.tripId === 'B_FERR_AERO_9' && item.direction === 'Ferrovia → Tronchetto');
  assert.equal(first.feeder?.tripId, 'B_FERR_AERO_9');
  assert.equal(first.feeder?.kind, 'vuoto_stimato');
});

test('la sequenza macchina evita vuoti duplicati e comprende Guglie in entrambi i sensi', () => {
  const schedule = getDepartures('2026-11-16');
  const departure = schedule.trips.find(trip => trip.id === 'B_FERR_AERO_12');
  const arrival = schedule.trips.find(trip => trip.id === 'B_AERO_FERR_4');
  const outgoing = passageWindows(departure, schedule.serviceDate);
  const incoming = passageWindows(arrival, schedule.serviceDate);
  assert.ok(outgoing.some(window => window.kind === 'corsa' && window.direction === 'Ferrovia → Tronchetto'));
  assert.ok(incoming.some(window => window.kind === 'corsa' && window.direction === 'Tronchetto → Ferrovia'));
  const windows = machinePassageWindows(schedule.trips, schedule.serviceDate);
  assert.ok(windows.some(window => window.machine === 'LBC0' && window.kind === 'corsa' && window.location === 'Tronchetto'));
  assert.ok(!windows.some(window => window.machine === 'LBC0' && window.tripId === 'B_FERR_AERO_18' && window.kind === 'vuoto_stimato'));
  assert.ok(!windows.some(window => window.machine === 'LBD0' && ['B_AERO_FERR_4', 'B_FERR_AERO_12'].includes(window.tripId) && window.kind === 'vuoto_stimato'));
  assert.ok(windows.some(window => window.machine === 'LBF0' && window.kind === 'vuoto_stimato' && window.direction === 'Tronchetto → Ferrovia'));
  assert.ok(windows.some(window => window.machine === 'LAA0' && window.location === 'Guglie' && window.kind === 'vuoto_stimato' && window.direction === 'San Stae → Guglie'));
  assert.ok(windows.some(window => window.machine === 'LAA0' && window.location === 'Guglie' && window.kind === 'vuoto_stimato' && window.direction === 'Guglie → San Stae'));
  assert.ok(windows.some(window => window.location === 'Guglie' && window.kind === 'corsa' && window.personnel === 'LAA1'));
  assert.equal(serviceInstant('2026-11-16', '24:15:00'), serviceInstant('2026-11-17', '00:15:00'));
  assert.equal(new Date(serviceInstant('2027-04-30', '10:00')).toISOString(), '2027-04-30T08:00:00.000Z');
});

test('il transito usa il massimo nella finestra e non dichiara sicura una previsione incompleta', () => {
  const now = Date.parse('2026-11-16T08:00:00Z');
  const window = { from: now + 10 * 60_000, to: now + 20 * 60_000 };
  const tide = { updated_at:new Date(now).toISOString(),forecast_updated_at:new Date(now).toISOString(), available: true, livello_attuale: 60, forecast_available: true,
    forecast_covered_until: new Date(now + 30 * 60_000).toISOString(),
    punti: [{ tipo: 'previsione', time: new Date(now + 15 * 60_000).toISOString(), valore: 85 },
      { tipo: 'previsione', time: new Date(now + 30 * 60_000).toISOString(), valore: 70 }] };
  assert.equal(evaluatePassage(window, tide, 80, now), 'blocked');
  assert.equal(evaluatePassage(window, tide, 90, now), 'allowed');
  assert.equal(evaluatePassage(window, { ...tide, forecast_covered_until: new Date(now + 12 * 60_000).toISOString() }, 90, now), 'unknown');
  const schedule = { serviceDate: '2026-11-16', trips: [getDepartures('2026-11-16').trips.find(trip => trip.id === 'B_FERR_AERO_12')] };
  const assigned = new Map([['2026-11-16:LBD0', { id: 1, nome: 'Barca prova', soglia_tronchetto: 80 }]]);
  const crossing = passageWindows(schedule.trips[0], schedule.serviceDate).find(item => item.kind === 'corsa');
  const before = crossing.from - 20 * 60_000;
  const crossingTide = { ...tide, updated_at:new Date(before).toISOString(),forecast_updated_at:new Date(before).toISOString(), forecast_covered_until: new Date(crossing.to + 20 * 60_000).toISOString(),
    punti: [{ tipo: 'previsione', time: new Date(crossing.from).toISOString(), valore: 85 },
      { tipo: 'previsione', time: new Date(crossing.to + 20 * 60_000).toISOString(), valore: 85 }] };
  const summary = transitAlerts([schedule], assigned, crossingTide, before);
  assert.equal(summary.unassigned, 0);
  assert.ok(summary.blocked > 0);
  assert.ok(summary.byLocation.Tronchetto.blocked > 0);
  assert.equal(transitAlerts([schedule], new Map(), crossingTide, before).unassigned, 1);
  assert.equal(transitAlerts([schedule], new Map([['2026-11-17:LBD0', assigned.get('2026-11-16:LBD0')]]), crossingTide, before).unassigned, 1);
});

test('la soglia delle Guglie è indipendente da quella del Tronchetto', () => {
  const schedule = getDepartures('2026-11-16');
  const trip = schedule.trips.find(item => item.id === 'A_SMAR_AERO_1');
  const crossing = passageWindows(trip, schedule.serviceDate).find(item => item.location === 'Guglie');
  const now = crossing.from - 10 * 60_000;
  const tide = { updated_at:new Date(now).toISOString(),forecast_updated_at:new Date(now).toISOString(), available: true, livello_attuale: 85, forecast_available: true,
    forecast_covered_until: new Date(crossing.to + 60_000).toISOString(),
    punti: [{ tipo: 'previsione', time: new Date(crossing.to + 60_000).toISOString(), valore: 85 }] };
  const assigned = new Map([['2026-11-16:LAA0', { id: 1, nome: 'Barca prova', soglia_tronchetto: 60, soglia_guglie: 90 }]]);
  const safe = transitAlerts([{ ...schedule, trips: [trip] }], assigned, tide, now);
  assert.equal(safe.byLocation.Guglie.blocked, 0);
  assigned.get('2026-11-16:LAA0').soglia_guglie = 80;
  const blocked = transitAlerts([{ ...schedule, trips: [trip] }], assigned, tide, now);
  assert.ok(blocked.byLocation.Guglie.blocked > 0);
  assert.ok(blocked.items.filter(item => item.location === 'Guglie').every(item =>
    item.action === 'soglia_guglie' && transitAlertCopy(item).stop === 'Guglie'));
});

test('gli avvisi iniziano soltanto tre ore prima del passaggio', () => {
  const schedule = getDepartures('2026-11-16');
  const trip = schedule.trips.find(item => item.id === 'B_FERR_AERO_12');
  const crossing = machinePassageWindows([trip], schedule.serviceDate).sort((a, b) => a.from - b.from)[0];
  const assignments = new Map([['2026-11-16:LBD0', { id: 1, nome: 'Prova', soglia_tronchetto: null }]]);
  const tide = { available: true, livello_attuale: 80, forecast_available: false, punti: [] };
  const early = crossing.from - (ALERT_HORIZON_HOURS * 60 + 1) * 60_000;
  assert.equal(transitAlerts([{ ...schedule, trips: [trip] }], assignments, tide, early).items.length, 0);
  const near = crossing.from - (ALERT_HORIZON_HOURS * 60 - 1) * 60_000;
  assert.ok(transitAlerts([{ ...schedule, trips: [trip] }], assignments, tide, near).items.length > 0);
});
