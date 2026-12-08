import test from 'node:test';
import assert from 'node:assert/strict';
import { getDepartures, getMapData, resolveMachineShifts } from '../src/services/gtfs.service.js';
import { futureDepartures, groupTripsByDestination, hhmm, makeTrack, personnelAt, positionAt, secondsForService, secondsOf, veniceClock, railTrack, timedPositionAt } from '../public/js/schedule-motion.js';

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

test('l’elenco parte dalle corse future e conserva le partenze oltre mezzanotte', () => {
  const trips = ['22:30:00', '23:45:00', '24:30:00', '25:15:00'].map(departureTime => ({ departureTime }));
  assert.deepEqual(futureDepartures(trips, '2026-11-16', { date: '2026-11-16', seconds: 23 * 3600 }), trips.slice(1));
  assert.deepEqual(futureDepartures(trips, '2026-11-16', { date: '2026-11-17', seconds: 20 * 60 }), trips.slice(2));
  assert.deepEqual(futureDepartures(trips, '2026-11-16', { date: '2026-11-17', seconds: 20 * 60 }, true), trips);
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
  assert.equal(trips.find(trip => trip.id === 'B_FERR_AERO_8').machineShift, 'LBB0');
  assert.equal(trips.find(trip => trip.id === 'B_FERR_AERO_13').machineShift, 'LBH0');
  assert.equal(trips.find(trip => trip.id === 'B_FERR_AERO_15').machineShift, 'LBE0');
  assert.ok(trips.find(trip => trip.id === 'B_FERR_AERO_15').duties.some(duty => duty.code === 'LAA2'));
  for (const [id, machine] of [
    ['B_FERR_AERO_8', 'LBB0'], ['B_FERR_AERO_10', 'LBC0'],
    ['B_FERR_AERO_12', 'LBD0'], ['B_FERR_AERO_17', 'LBF0'],
    ['B_FERR_AERO_19', 'LBG0'], ['B_FERR_AERO_21', 'LBH0'],
    ['B_FERR_AERO_23', 'LBE0'], ['B_FERR_AERO_25', 'LBF0']
  ]) assert.equal(trips.find(trip => trip.id === id).machineShift, machine, id);
  const minutes = time => { const [hour, minute] = time.split(':').map(Number); return hour * 60 + minute; };
  for (const machine of new Set(trips.map(trip => trip.machineShift).filter(Boolean))) {
    const chain = trips.filter(trip => trip.machineShift === machine).sort((a, b) => a.departureTime.localeCompare(b.departureTime));
    for (let index = 1; index < chain.length; index++) {
      const previous = chain[index - 1];
      const last = previous.terminus?.time || previous.stops.at(-1).time;
      assert.ok(minutes(last) <= minutes(chain[index].departureTime), `${machine}: ${previous.id} e ${chain[index].id} si sovrappongono`);
    }
  }
});

test('un codice macchina incompatibile non viene attribuito a due corse contemporanee', () => {
  const trips = ['07:00:00', '07:30:00'].map((time, index) => ({ id: `test-${index}`, routeId: 'B',
    duties: [{ code: `LB${index}`, machine: 'LBA0' }],
    stops: [{ stopId: `start-${index}`, name: 'Ferrovia', time }],
    terminus: { stopId: `end-${index}`, name: 'Aeroporto', time: index ? '09:00:00' : '08:30:00' } }));
  resolveMachineShifts(trips);
  assert.ok(trips.every(trip => trip.machineShift === null && trip.machineAmbiguous));
});

 test('shape mancante: percorso approssimativo dichiarato senza GPS',()=>{
 const day='2026-11-11',s=getDepartures(day),m=getMapData(day),trip=s.trips.find(t=>t.stops.length>1&&m.shapes[t.shapeId]);
 assert.ok(trip);assert.equal(makeTrack(trip,m.shapes,m.stops).approximate,false);assert.equal(makeTrack(trip,{},m.stops).approximate,true);
 });

test('dettaglio corsa senza cartografia: tempo GTFS condiviso, mezzanotte e avvicendamento parziale',()=>{
 const trip={stops:[{name:'Prima',time:'23:55:00',stopId:'A'},{name:'Cambio',time:'24:10:00',stopId:'B'}],terminus:{name:'Ultima',time:'24:25:00',stopId:'C'},duties:[{code:'CONTINUA'},{code:'ESCE',through:'24:10'},{code:'ENTRA',from:'24:10'}]};
 const stops=railTrack(trip),at=secondsForService('2026-11-24',veniceClock(new Date('2026-11-24T23:17:30Z')));
 assert.deepEqual(timedPositionAt(stops,at),{stopIndex:1,fraction:.5});
 const geo=makeTrack(trip,{}, {A:{lat:45.4,lon:12.3},B:{lat:45.41,lon:12.31},C:{lat:45.42,lon:12.32}});
 const p=positionAt(geo,at);assert.equal(p.stopIndex,1);assert.equal(p.fraction,.5);
 assert.equal(timedPositionAt(stops,at+9999),null);assert.equal(timedPositionAt(stops,0),null);assert.equal(timedPositionAt(stops,null),null);
 assert.equal(timedPositionAt(railTrack({stops:[{time:'23:55:00'},{time:''}],terminus:trip.terminus}),at),null);
 assert.deepEqual(personnelAt(trip,24*3600+9*60).codes,['CONTINUA','ESCE']);
 assert.deepEqual(personnelAt(trip,24*3600+10*60).codes,['CONTINUA','ENTRA']);
});
