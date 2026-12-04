import test from 'node:test';
import assert from 'node:assert/strict';
import {extractValidity} from '../src/services/ordinances-validity.js';
import {analyzeOrdinance} from '../src/services/ordinances-analysis.js';
import {declaredGroup} from '../public/js/ordinances-periods.js';
import {selectRecords,textMatches,searchCoverage} from '../public/js/ordinances-consultation.js';
import {mergeArchive,emptyArchive} from '../src/services/ordinances-archive.js';
test('date engine ignores cited preamble and handles operative ranges and common single day formula',()=>{
 const r=extractValidity({pages:['VISTO il precedente atto dal 01/01/2025 al 31/01/2025.\n\nORDINA\nArt. 1 - Dal 4 al 11 dicembre 2026, è vietato il transito.\n\nArt. 2 - Per il giorno 14 dicembre 2026 è sospesa la navigazione.']});
 assert.deepEqual(r.operativePeriods,[{start:'2026-12-04',end:'2026-12-11'},{start:'2026-12-14',end:'2026-12-14'}]);
 assert.equal(r.dateEvidence[0].page,1);assert.equal(r.dateStatus,'periodi dal testo operativo');
 assert.equal(declaredGroup({analysis:r},'2026-12-04'),'today');
});
test('date engine rejects impossible dates and does not invent an indefinite end',()=>{
 const r=extractValidity({pages:['ORDINA\nArt. 1 - Dal 31/02/2026 al 02/03/2026. Interdizione fino a nuova disposizione.']});
 assert.equal(r.operativePeriods.length,0);assert.equal(r.openEnded,true);
 assert.equal(declaredGroup({analysis:r},'2026-12-04'),'unknown');
});
test('full text beyond excerpt limits is searchable with page hit and comma alternatives',()=>{
 const records=[{id:'a',source:'comune',number:'1',description:'Chiusura',textPages:[{page:4,text:'Disposizioni non riportate negli estratti. Esclusa la navigazione di A.C.T.V. S.p.A.'}],textStatus:'testo indicizzato'},{id:'b',source:'comune',number:'2',description:'Lavori',textPages:[{page:9,text:'Disposizioni per Alilaguna.'}],textStatus:'testo indicizzato'},{id:'c',source:'comune',number:'3',description:'Lavori'}];
 assert.deepEqual(selectRecords(records,{query:'ACTV'}).map(x=>x.id),['a']);
 assert.deepEqual(new Set(selectRecords(records,{query:'actv, alilaguna'}).map(x=>x.id)),new Set(['a','b']));
 assert.equal(textMatches(records[0],'ACTV')[0].page,4);
 assert.deepEqual(searchCoverage(records),{indexed:2,partial:0,total:3});
});
test('archive preserves text and operative intervals with page references',()=>{
 const record={id:'laguna:77',source:'laguna',number:'77/2026',url:'https://www.autoritalaguna.it/wp-content/uploads/a.pdf',description:'Interdizione',sha256:'a'.repeat(64),textPages:[{page:1,text:'Art. 1 - Dal 4 al 11 dicembre 2026 è vietato il transito, eccetto Alilaguna.'}],textStatus:'testo indicizzato',pageCount:1,analysis:analyzeOrdinance({source:'laguna',pages:['Art. 1 - Dal 4 al 11 dicembre 2026 è vietato il transito, eccetto Alilaguna.']})};
 const a=mergeArchive(emptyArchive(),{source:'laguna',checkedAt:'2026-12-04T10:00:00.000Z',records:[record]});
 assert.equal(a.records[0].textStatus,'testo indicizzato');
 assert.equal(a.records[0].textPages[0].text,record.textPages[0].text);
 assert.equal(a.records[0].analysis.operativePeriods[0].end,'2026-12-11');
 assert.equal(selectRecords(a.records,{query:'alilaguna'}).length,1);
});
