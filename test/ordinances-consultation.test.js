import test from 'node:test';
import assert from 'node:assert/strict';
import {availableZones,selectRecords,resultCounts} from '../public/js/ordinances-consultation.js';
const day='2026-12-04';
const records=[
 {id:'a',source:'laguna',number:'77/2026',description:'Canale San Cristoforo',analysis:{zones:['San Cristoforo'],periods:[{start:'2026-11-06',end:'2027-01-31'}],evidence:[{text:'Velocità minima'}]}},
 {id:'b',source:'comune',number:'452/2026',description:'Lavori a San Marco',declaredStart:'12/06/2026',declaredEnd:'17/06/2026',published:'12/06/2026',analysis:{zones:['San Marco']},archived:true},
 {id:'c',source:'comune',number:'501/2026',description:'Lavori futuri',declaredStart:'05/12/2026',declaredEnd:'06/12/2026',published:'03/12/2026',analysis:{zones:['San Marco'],hours:[{start:'22:30',end:'05:30',text:'Fascia notturna'}]}},
 {id:'d',source:'laguna',number:'90/2026',description:'Da verificare',previousAnalysis:{zones:['San Nicolò'],periods:[{start:'2026-12-01',end:'2026-12-05'}]}}
];
test('consultation combines filters and does not infer dates from previous revisions',()=>{
 assert.deepEqual(selectRecords(records,{day}).map(x=>x.id),['a','c','d','b']);
 assert.deepEqual(selectRecords(records,{source:'comune',zone:'San Marco',period:'future',day}).map(x=>x.id),['c']);
 assert.deepEqual(selectRecords(records,{query:'minima velocita',day}).map(x=>x.id),['a']);
 assert.deepEqual(selectRecords(records,{query:'22:30 notturna',day}).map(x=>x.id),['c']);
 assert.deepEqual(selectRecords(records,{zone:'San Nicolò',period:'unknown',day}).map(x=>x.id),['d']);
 assert.deepEqual(resultCounts(records,day),{all:4,today:1,future:1,past:1,unknown:1});
 assert.deepEqual(availableZones(records),['San Cristoforo','San Marco','San Nicolò']);
});
test('sort publication and number are deterministic and input is unchanged',()=>{
 assert.deepEqual(selectRecords(records,{sort:'published',day}).slice(0,2).map(x=>x.id),['c','b']);
 assert.deepEqual(selectRecords(records,{sort:'number',day}).map(x=>x.id),['c','b','d','a']);
 assert.deepEqual(records.map(x=>x.id),['a','b','c','d']);
});
