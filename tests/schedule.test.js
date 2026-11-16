import test from 'node:test';
import assert from 'node:assert/strict';
import { getDepartures, getMapData } from '../src/services/gtfs.service.js';
import { groupTripsByDestination, hhmm, makeTrack, personnelAt, positionAt, secondsForService, secondsOf, veniceClock } from '../public/js/schedule-motion.js';

test('il GTFS mostra partenze ordinarie e solo l’arrivo al capolinea', () => {
  const schedule = getDepartures('2026-11-11');
  assert.equal(schedule.available, true);
  assert.ok(schedule.trips.length > 0);
  assert.ok(schedule.trips.every(trip => trip.stops.every(stop => stop.time && stop.stopId)));
  assert.ok(schedule.trips.some(trip => trip.terminus?.timeType === 'arrivo'));
  assert.ok(schedule.trips.every(trip => !trip.terminus ||
    !trip.stops.some(stop => stop.stopId === trip.terminus.stopId && stop.time === trip.terminus.time)));
  assert.equal(hhmm('25:07:00'), '25:07');
  assert.equal(secondsOf('25:07:00'), 90420);
});

test('la mappa usa shape e coordinate delle fermate e interpola lungo il percorso', () => {
  const schedule = getDepartures('2026-11-11');
  const map = getMapData('2026-11-11');
  assert.equal(map.available, true);
  assert.ok(Object.keys(map.shapes).length > 0);
  assert.ok(Object.keys(map.stops).length > 0);
  const trip = schedule.trips.find(item => item.stops.length > 1 && item.terminus && map.shapes[item.shapeId]);
  assert.ok(trip);
  const track = makeTrack(trip, map.shapes, map.stops);
  assert.ok(track?.timed.length > 2);
  const start = track.timed[0].seconds, end = track.timed.at(-1).seconds;
  assert.equal(positionAt(track, start - 1), null);
  assert.equal(positionAt(track, end + 1), null);
  const current = positionAt(track, Math.floor((start + end) / 2));
  assert.ok(Number.isFinite(current.lat) && Number.isFinite(current.lon));
  assert.ok(track.timed.every((stop, index) => !index || stop.offset >= track.timed[index - 1].offset));
});

test('una corsa GTFS oltre 24:00 resta attiva dopo la mezzanotte', () => {
  const clock = veniceClock(new Date('2026-11-11T00:15:00Z'));
  assert.equal(clock.date, '2026-11-11');
  assert.equal(secondsForService('2026-11-10', clock), clock.seconds + 86400);
  assert.equal(secondsForService('2026-11-09', clock), null);
});

test('l’elenco raggruppa per destinazione mantenendo le corse ordinate', () => {
  const trips = getDepartures('2026-11-11').trips;
  const groups = groupTripsByDestination(trips);
  assert.equal(groups.reduce((total, group) => total + group.trips.length, 0), trips.length);
  assert.equal(new Set(groups.map(group => group.destination.toLocaleLowerCase('it'))).size, groups.length);
  assert.ok(groups.every(group => group.trips.every(trip => trip.destination === group.destination)));
  assert.ok(groups.every(group => group.trips.every((trip, index) => !index ||
    trip.departureTime >= group.trips[index - 1].departureTime)));
});

test('la mappa mantiene il turno macchina e cambia personale alla fermata prevista', () => {
  const trips = getDepartures('2026-11-15').trips;
  const changed = trips.find(trip => trip.id === 'A_SMAR_AERO_17');
  assert.equal(changed.machineShift, 'LAD0');
  assert.deepEqual(personnelAt(changed, 14 * 3600 + 55 * 60).codes, ['LAD1']);
  assert.deepEqual(personnelAt(changed, 14 * 3600 + 56 * 60).codes, ['LAD2']);
  assert.equal(personnelAt(changed, 14 * 3600 + 56 * 60).uncertain, false);
  const ambiguous = trips.find(trip => trip.id === 'B_FERR_AERO_6');
  assert.equal(personnelAt(ambiguous, 11 * 3600).uncertain, true);
});

test('la macchina resta visibile anche se il personale cambia turno macchina durante la corsa', () => {
  const trips = getDepartures('2026-11-16').trips;
  assert.equal(trips.find(trip => trip.id === 'B_AERO_FERR_3').machineShift, 'LBC0');
  assert.equal(trips.find(trip => trip.id === 'B_AERO_FERR_4').machineShift, 'LBD0');
  assert.equal(trips.find(trip => trip.id === 'B_FERR_AERO_8').machineShift, 'LBA0');
  assert.equal(trips.find(trip => trip.id === 'B_FERR_AERO_13').machineShift, 'LBH0');
  assert.equal(trips.find(trip => trip.id === 'B_FERR_AERO_15').machineShift, 'LBE0');
  assert.ok(trips.find(trip => trip.id === 'B_FERR_AERO_15').duties.some(duty => duty.code === 'LAA2'));
});
