import test from 'node:test';
import assert from 'node:assert/strict';
import {getDepartures} from '../src/services/gtfs.service.js';
import {transitAlerts,serviceInstant,evaluatePassage} from '../src/services/schedule-transit.service.js';
import {operationalLineState} from '../public/js/operational-summary.js';
const date='2026-11-24',now=serviceInstant(date,'10:00'),schedule=getDepartures(date);
const makeTide=level=>({available:true,livello_attuale:level,updated_at:new Date(now-4*60000).toISOString(),
  forecast_available:true,forecast_updated_at:new Date(now-3600000).toISOString(),forecast_covered_until:new Date(now+18*3600000).toISOString(),
  punti:Array.from({length:97},(_,i)=>({tipo:i<24?'osservazione':'previsione',time:new Date(now+(i-24)*15*60000).toISOString(),valore:level}))});
const assign=threshold=>new Map(schedule.trips.filter(x=>x.machineShift).map(trip=>[date+':'+trip.machineShift,{id:1,nome:'Unità simulata',soglia_tronchetto:threshold,soglia_guglie:threshold}]));
test('GTFS reale con +90 cm: Blu, Arancio, frazionamenti e dettagli coerenti',()=>{
  const result=transitAlerts([schedule],assign(85),makeTide(90),now);
  for(const line of ['B','A']){assert.ok(result.byLine[line].assessed>0);assert.equal(operationalLineState(result.byLine[line]).title,'Verifiche necessarie');}
  assert.ok(result.items.some(item=>item.line==='B'&&item.action==='frazionamento_arrivo'));
  assert.ok(result.items.some(item=>item.line==='B'&&item.action==='altra_unita_partenza'));
  assert.ok(result.items.every(item=>item.threshold===85&&Number.isFinite(item.from)&&item.to>item.from));
});
test('livelli e soglie limite: uguaglianza ammessa, superamento segnalato e nessun falso verde',()=>{
  for(const level of [-20,60,84.9,85,85.1,90,110]){
    const tide=makeTide(level),result=transitAlerts([schedule],assign(85),tide,now);
    assert.equal(evaluatePassage({from:now+60000,to:now+600000},tide,85,now),level>85?'blocked':'allowed');
    for(const line of ['B','A'])assert.equal(operationalLineState(result.byLine[line]).title,level>85?'Verifiche necessarie':'Nessuna criticità rilevata');
  }
  for(const tide of [{...makeTide(60),available:false},{...makeTide(60),forecast_available:false},
    {...makeTide(60),updated_at:new Date(now-30*60000).toISOString()}]){
    const result=transitAlerts([schedule],assign(85),tide,now);
    assert.ok(['A','B'].every(line=>operationalLineState(result.byLine[line]).color!=='green'));
  }
  const missing=transitAlerts([schedule],assign(null),makeTide(60),now);
  assert.ok(missing.unknown>0);assert.ok(['A','B'].every(line=>operationalLineState(missing.byLine[line]).title==='Valutazione incompleta'));
});
