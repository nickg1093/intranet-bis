import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { getDepartures } from '../src/services/gtfs.service.js';
import { dutyAssignments, shiftCatalog, shiftCatalogWarnings, shiftDetail, shiftTemplate, shiftTripLinks, templateForDate } from '../src/services/shift-catalog.service.js';
import { minutes } from '../src/services/shift-math.js';

const date = '2026-11-15';
const nextDate = '2026-11-16';
const schedule = getDepartures(date);
const nextSchedule = getDepartures(nextDate);
const clock = time => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

test('catalogo compilato e corse GTFS collegate senza attribuzioni fuori orario', () => {
  // Aggiungere turni nei CSV non richiede di aggiornare una costante nei test.
  const resources=new URL('../resources/',import.meta.url),history=new URL('history/',resources);
  const sources=[new URL('shift-catalog.csv',resources),...readdirSync(history)
    .filter(name=>name.startsWith('shift-catalog-')&&name.endsWith('.csv')).map(name=>new URL(name,history))];
  const sourceCount=sources.reduce((count,file)=>count+readFileSync(file,'utf8').replace(/^\uFEFF/,'').split(/\r?\n/).slice(1)
    .filter(line=>line.trim()&&!line.trimStart().startsWith('#')).length,0);
  assert.ok(sourceCount>0,'Il catalogo non può essere vuoto');
  assert.equal(shiftCatalog.length,sourceCount,'Tutti i turni dei CSV correnti e storici devono essere disponibili');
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
  assert.equal(first.routeColor, schedule.routes.find(route => route.id === 'A').color);
  assert.notEqual(first.routeColor, schedule.routes.find(route => route.id === 'B').color);
  const handover = first.handovers.find(event => event.time === '14:56');
  assert.deepEqual(handover, { time:'14:56', stopName:first.to, text:'Smonta LAD1 · Monta LAD2', uncertain:false });
  assert.deepEqual(second.handovers, first.handovers);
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

test('periodi aperti e permanenti applicabili a nuovi servizi',async()=>{
  const { inPeriod,periodsOverlap }=await import('../src/services/shift-catalog.service.js');
  const always={valido_dal:'',valido_al:''};
  const future={valido_dal:'2027-05-01',valido_al:''};
  const old={valido_dal:'',valido_al:'2027-04-30'};
  assert.equal(inPeriod(always,'2035-07-01'),true);
  assert.equal(inPeriod(future,'2027-04-30'),false);
  assert.equal(inPeriod(future,'2035-07-01'),true);
  assert.equal(inPeriod(old,'2027-04-30'),true);
  assert.equal(inPeriod(old,'2027-05-01'),false);
  assert.equal(periodsOverlap(old,future),false);
  assert.equal(periodsOverlap(always,future),true);
});
test('un collegamento GTFS puo attraversare versioni consecutive, non periodi mancanti',async()=>{
  const {coveredByCatalog}=await import('../scripts/validate-shifts.mjs');
  const link={codice:'E1',valido_dal:'2026-11-01',valido_al:'2027-01-31'};
  const a={codice:'E1',valido_dal:'2026-11-01',valido_al:'2026-11-30'};
  const b={codice:'E1',valido_dal:'2026-12-01',valido_al:'2027-01-31'};
  assert.equal(coveredByCatalog(link,[a,b]),true);
  assert.equal(coveredByCatalog(link,[a,{...b,valido_dal:'2026-12-02'}]),false);
  assert.equal(coveredByCatalog({...link,valido_al:''},[a,b]),false);
  assert.equal(coveredByCatalog({...link,valido_al:''},[a,{...b,valido_al:''}]),true);
  assert.equal(coveredByCatalog({...link,valido_dal:''},[a,b]),false);
});
