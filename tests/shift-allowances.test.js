import test from 'node:test';
import assert from 'node:assert/strict';
import { allowanceRules, allowanceItems, suggestedAllowances } from '../src/services/shift-allowances.service.js';
import { allowanceDefinitions, calculateAllowances } from '../public/js/shift-allowances.js';
const arancio={linea:'Arancio'};
const date='2026-11-23';
const flags=(qualifica,linea=arancio,paidMinutes=390)=>suggestedAllowances({code:'LAA1',date,qualification:qualifica,template:linea,paidMinutes});
test('agente unico Arancio solo al comandante, non marinaio o ispettore',()=>{
  assert.equal(flags('captain').agent15,1);
  assert.equal(flags('sailor').agent15,0);
  assert.equal(flags('inspector').agent15,0);
  assert.equal(flags('captain',{linea:'Blu'}).agent15,0);
});
test('buoni pasto e cassa conservano le precedenti condizioni configurate nel CSV',()=>{
  assert.equal(flags('sailor').cash,1);
  assert.equal(flags('sailor').meal,1);
  assert.equal(flags('captain',arancio,389).meal,0);
});
test('nuove indennita arbitrarie compaiono automaticamente e sono calcolate per qualifica e turno',()=>{
  const row={id:'porto_speciale',etichetta:'Indennita porto',linea:'Blu',codice:'B23',qualifica:'sailor',
    min_ore_retribuite:'120',automatico:'1',valido_dal:'2026-01-01',valido_al:'2027-12-31',fonte:'test'};
  const set=[...allowanceRules,row];
  assert.equal(allowanceDefinitions(set).some(x=>x.id==='porto_speciale'),true);
  assert.equal(calculateAllowances(set,{linea:'Blu',codice:'B23',qualifica:'sailor',date,paidMinutes:120}).porto_speciale,1);
  assert.equal(calculateAllowances(set,{linea:'Blu',codice:'B23',qualifica:'captain',date,paidMinutes:200}).porto_speciale,0);
  assert.equal(calculateAllowances(set,{linea:'Blu',codice:'B23',qualifica:'sailor',date,paidMinutes:119}).porto_speciale,0);
});
test('elenco voci include le quattro storiche',()=>{
  for(const key of ['agent10','agent15','cash','meal'])assert.ok(allowanceItems.find(x=>x.id===key));
});
test('l'indicatore di calcolo automatico è distinto dalle quote mostrate all'utente', () => {
  assert.equal(Object.keys(calculateAllowances(allowanceRules,{
    linea:'Arancio',codice:'LAA1',qualifica:'captain',date,paidMinutes:390
  })).includes('__auto'),false);
});
