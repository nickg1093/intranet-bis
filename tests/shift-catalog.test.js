import test from 'node:test';
import assert from 'node:assert/strict';
import { getDepartures } from '../src/services/gtfs.service.js';
import { dutyAssignments, shiftCatalog, shiftCatalogWarnings, shiftDetail, shiftTemplate, shiftTripLinks, templateForDate } from '../src/services/shift-catalog.service.js';
import { minutes } from '../src/services/shift-math.js';

const date = '2026-11-15';
const nextDate = '2026-11-16';
const schedule = getDepartures(date);
const nextSchedule = getDepartures(nextDate);
const clock = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

test('catalogo compilato e corse GTFS collegate senza attribuzioni fuori orario', () => {
  assert.equal(shiftCatalog.length, 67);
  assert.equal(shiftTripLinks.filter(link => link.valido_al === date).length, 125);
  assert.equal(shiftTripLinks.filter(link => link.valido_dal === nextDate).length, 160);
  assert.equal(schedule.trips.filter(trip => trip.duties.length).length, 119);
  assert.ok(schedule.trips.every(trip => trip.duties.every(duty => dutyAssignments(trip.id, date).some(row => row.code === duty.code))));
  for (const template of shiftCatalog.filter(row => row.valido_al === date)) {
    const detail = shiftDetail(template.codice, date, schedule);
    assert.ok(detail);
    const start = minutes(template.inizio), end = minutes(template.fine) + (minutes(template.fine) < start ? 1440 : 0);
    for (const run of detail.trips) {
      assert.ok(clock(run.start) >= start, `${template.codice}: ${run.id} inizia prima del turno`);
      assert.ok(clock(run.end) <= end, `${template.codice}: ${run.id} termina dopo il turno`);
    }
  }
});

test('il nuovo prospetto usa date italiane, lascia lo storico e permette turni su piu linee', () => {
  assert.equal(shiftCatalogWarnings.length, 0);
  assert.equal(shiftTemplate('LAA1', date)?.fonte, 'prospetto 15-11-2026');
  assert.equal(shiftTemplate('LAA1', nextDate)?.fonte, 'prospetto 16-11-2026');
  assert.equal(shiftTemplate('LAA1', '2027-05-01'), null);
  assert.ok(shiftCatalog.filter(row => row.valido_dal === nextDate).every(row => row.valido_al === '2027-04-30'));
  assert.ok(nextSchedule.trips.every(trip => trip.duties.every(duty =>
    Boolean(shiftTemplate(duty.code, nextDate)))));
  assert.equal(dutyAssignments('B_AERO_FERR_5', nextDate).some(row => row.code === 'LAA2'), true);
  assert.ok(shiftDetail('LAA2', nextDate, nextSchedule).trips.some(run => run.id === 'B_FERR_AERO_15'));
  assert.ok(shiftDetail('LAA2', nextDate, nextSchedule).trips.filter(run => run.routeId === 'B')
    .every(run => run.machineShift?.startsWith('LB')));
  assert.equal(shiftTemplate('CAR', nextDate)?.ore_retribuite, '06:55');
  assert.ok(shiftDetail('CAR', nextDate, nextSchedule).trips.length > 0);
});

test('i cambi a bordo mostrano solo il tratto del rispettivo turno', () => {
  const first = shiftDetail('LAD1', date, schedule).trips.find(run => run.id === 'A_SMAR_AERO_17');
  const second = shiftDetail('LAD2', date, schedule).trips.find(run => run.id === 'A_SMAR_AERO_17');
  assert.equal(first.end.slice(0, 5), '14:56');
  assert.equal(second.start.slice(0, 5), '14:56');
  assert.equal(first.to, second.from);
  assert.equal(first.changedAtEnd, true);
  assert.equal(second.changedAtStart, true);
  assert.equal(shiftDetail('LBA3', date, schedule).trips.find(run => run.id === 'B_FERR_AERO_14').start.slice(0, 5), '11:38');
  assert.equal(shiftDetail('LBB1', date, schedule).trips.find(run => run.id === 'B_AERO_FERR_8').end.slice(0, 5), '11:51');
  assert.equal(shiftDetail('LBA1', date, schedule).trips.find(run => run.id === 'B_FERR_AERO_6').status, 'cambio_da_verificare');
});

test('due schemi dello stesso codice seguono la data senza sovrapporsi', () => {
  const versions = [
    { codice: 'LAA1', valido_dal: '2026-10-28', valido_al: '2027-04-30', inizio: '06:00' },
    { codice: 'LAA1', valido_dal: '2027-05-01', valido_al: '2027-10-31', inizio: '07:00' }
  ];
  assert.equal(templateForDate(versions, 'LAA1', '2027-04-30').inizio, '06:00');
  assert.equal(templateForDate(versions, 'LAA1', '2027-05-01').inizio, '07:00');
  assert.equal(templateForDate(versions, 'LAA1', '2027-11-01'), null);
});
