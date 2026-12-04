import test from 'node:test';
import assert from 'node:assert/strict';
import { allowanceRules, allowanceItems, suggestedAllowances, extrasOf, automaticExtras, totalsWithAllowances } from '../src/services/shift-allowances.service.js';
import { allowanceDefinitions, calculateAllowances } from '../public/js/shift-allowances.js';
import { readFileSync } from 'node:fs';
const date='2026-11-23';
const flags=(qualifica,linea='Arancio',paidMinutes=390)=>suggestedAllowances({
  code:'LAA1',date,qualification:qualifica,template:{linea},paidMinutes
});
test('unica fonte per le indennita: il CSV per servizio e qualifica',()=>{
  assert.equal(flags('captain').agent15,1);
  assert.equal(flags('sailor').agent15,0);
  assert.equal(flags('inspector').agent15,0);
  assert.equal(flags('captain','Blu').agent15,0);
  assert.equal(flags('sailor').cash,1);
  assert.equal(flags('sailor').agent10,0);
});
test('buono pasto e solo nel codice, non nel CSV, con soglia 390 minuti',()=>{
  const contents=readFileSync(new URL('../resources/shift-allowances.csv',import.meta.url),'utf8');
  assert.equal(allowanceRules.some(x=>x.id==='meal'),false);
  assert.doesNotMatch(contents,/^meal;/m);
  assert.equal(flags('sailor','Blu',390).meal,1);
  assert.equal(flags('sailor','Blu',389).meal,0);
});
test('regola con entrambe le date vuote e permanente',()=>{
  const row=allowanceRules.find(x=>x.id==='agent15');
  assert.equal(row.valido_dal,'');
  assert.equal(row.valido_al,'');
  assert.equal(calculateAllowances(allowanceRules,{linea:'Arancio',codice:'LAA1',qualifica:'captain',date:'2038-03-11',paidMinutes:390}).agent15,1);
});
test('una sola data puo impostare inizio oppure fine della validita',()=>{
  const current={id:'nuova',etichetta:'Nuova',linea:'*',codice:'*',qualifica:'sailor',
    min_ore_retribuite:'0',automatico:'1',valido_dal:'2028-01-01',valido_al:'',fonte:'test'};
  const ending={...current,id:'vecchia',valido_dal:'',valido_al:'2027-12-31'};
  const opts=date=>({linea:'Blu',codice:'LBA1',qualifica:'sailor',date,paidMinutes:390});
  assert.equal(calculateAllowances([current,ending],opts('2026-05-01')).nuova,0);
  assert.equal(calculateAllowances([current,ending],opts('2038-05-01')).nuova,1);
  assert.equal(calculateAllowances([current,ending],opts('2026-05-01')).vecchia,1);
  assert.equal(calculateAllowances([current,ending],opts('2038-05-01')).vecchia,0);
});
test('nuove indennita dal CSV senza modifiche del codice',()=>{
  const extra={id:'porto_speciale',etichetta:'Indennita porto',linea:'Blu',codice:'B23',
    qualifica:'sailor',min_ore_retribuite:'120',automatico:'1',
    valido_dal:'',valido_al:'',fonte:'test'};
  const rules=[...allowanceRules,extra];
  assert.equal(allowanceDefinitions(rules).some(x=>x.id==='porto_speciale'),true);
  assert.equal(calculateAllowances(rules,{linea:'Blu',codice:'B23',qualifica:'sailor',date,paidMinutes:120}).porto_speciale,1);
  assert.equal(calculateAllowances(rules,{linea:'Blu',codice:'B23',qualifica:'captain',date,paidMinutes:200}).porto_speciale,0);
  assert.equal(calculateAllowances(rules,{linea:'Blu',codice:'B23',qualifica:'sailor',date,paidMinutes:119}).porto_speciale,0);
  assert.equal(allowanceItems.some(x=>x.id==='meal'),true);
  assert.equal(allowanceItems.some(x=>x.id==='agent15'),true);
});
test('marcatore interno di automaticita non appare fra le indennita',()=>{
  assert.equal('__auto' in flags('captain'),false);
});

test('le indennita condividono il supporto alle date vuote e italiane',()=>{
  // In produzione il parser normalizza DD/MM/YYYY in ISO. I periodi
  // continuano a essere confrontati con le stringhe ISO canonicalizzate.
  const dato={...allowanceRules[0],id:'tempora',valido_dal:'2027-01-01',valido_al:'2027-03-31',automatico:'1'};
  const opts=date=>({linea:'Blu',codice:'LBA1',qualifica:'sailor',date,paidMinutes:390});
  assert.equal(calculateAllowances([dato],opts('2026-12-31')).tempora,0);
  assert.equal(calculateAllowances([dato],opts('2027-02-03')).tempora,1);
  assert.equal(calculateAllowances([dato],opts('2027-04-01')).tempora,0);
});

test('indennità e riepilogo unico: scelta manuale e conteggio per giornata',()=>{
 const row={kind:'work',shift_date:date,code:'LAA1',start_time:'06:00',end_time:'14:00',paid_minutes:450,note:'',extras_json:'{}'};
 const automatic=automaticExtras(row,{professional_role:'captain'},null,true);
 const supplied=extrasOf({extras_auto:false,extras:{meal:0,agent15:1}});
 const manual=automaticExtras(row,{professional_role:'captain'},supplied,false);
 assert.equal(JSON.parse(automatic.extras_json).meal,1);assert.equal(JSON.parse(manual.extras_json).meal,0);
 const totals=totalsWithAllowances([manual,{...manual,start_time:'14:00',end_time:'15:00',paid_minutes:60}]);
 assert.equal(totals.agent15,1);assert.equal(totals.meal,0);assert.equal(totals.paid_total,510);assert.equal(totals.overtime_gross,120);
});
