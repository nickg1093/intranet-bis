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

import {combineComuneText} from '../scripts/probe-ordinances-comune.mjs';
test('several municipal PDF attachments retain their page references and incomplete coverage is explicit',()=>{
 const record={source:'comune',id:'comune:1',number:'1',title:'Interdizione',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica=1',ambito:'Traffico acqueo',luogo:'Murano'};
 const mk=(name,body,sha)=>({attachment:name,sha256:sha.repeat(64),pageCount:1,textPages:[{page:1,text:body}],textStatus:'testo indicizzato',analysis:analyzeOrdinance({...record,pages:[body]})});
 const a=mk('ordinanza.pdf','Art. 1 - Dal 4 al 11 dicembre 2026 è sospeso il transito. ACTV.', 'a');
 const b=mk('allegato.pdf','Le unità Alilaguna devono osservare le norme di sicurezza.', 'b');
 const joined=combineComuneText(record,[a,b]);
 assert.equal(joined.textStatus,'testo indicizzato');
 assert.equal(textMatches(joined,'alilaguna')[0].attachment,'allegato.pdf');
 const stored=mergeArchive(emptyArchive(),{source:'comune',checkedAt:'2026-12-04T10:00:00.000Z',records:[joined]});
 assert.equal(stored.records[0].textPages[1].attachment,'allegato.pdf');
 assert.equal(combineComuneText(record,[a],{expected:2,failed:['allegato.pdf']}).textStatus,'testo parziale o scansione');
});
test('PDF-only enrichment does not replace the earlier index observation timestamp',()=>{
 const at='2026-12-03T10:00:00.000Z',later='2026-12-04T10:00:00.000Z';
 const base={source:'capitaneria',id:'capitaneria:88/2026',number:'88/2026',url:'https://www.guardiacostiera.gov.it/portale/documents/49535/1/a.pdf/5cfca1b2-de89-68ab-996d-a69f5e4f679f',description:'Lavori'};
 const initial=mergeArchive(emptyArchive(),{source:'capitaneria',checkedAt:at,records:[base]});
 const enriched=mergeArchive(initial,{source:'capitaneria',mode:'enrichment',checkedAt:later,records:[{...base,sha256:'b'.repeat(64),textCheckedAt:later,textPages:[{page:1,text:'Disposizioni relative alle imbarcazioni Alilaguna.'}],textStatus:'testo indicizzato'}]});
 assert.equal(enriched.checks.capitaneria.checkedAt,at);assert.equal(enriched.records[0].lastSeen,at);assert.equal(enriched.records[0].textCheckedAt,later);
 assert.throws(()=>mergeArchive(initial,{source:'capitaneria',mode:'enrichment',checkedAt:later,records:[{...base,id:'capitaneria:999/2026'}]}));
});
test('timed and shared-year ranges are recognized without guessing an absent year',()=>{
 const r=extractValidity({pages:['ORDINA\nArt. 1 - Dal 4/12 al 11/12/2026 è vietato il transito.\n\nArt. 2 - Dalle ore 07:00 del 14 dicembre 2026 alle ore 18:00 del 15 dicembre 2026 è sospesa la navigazione.']});
 assert.deepEqual(r.operativePeriods,[{start:'2026-12-04',end:'2026-12-11'},{start:'2026-12-14',end:'2026-12-15'}]);
});

import {recoverScannedPages} from '../scripts/inspect-ordinance-pdf.mjs';
test('OCR only recovers unreadable pages, with per-document and process budgets',async()=>{
 const text='Art. 1. Disposizioni per le unità in navigazione ACTV e Alilaguna.';
 let budget=2;const calls=[];
 const r=await recoverScannedPages([text,'','', ''],{enabled:true,maxPages:3,remaining:()=>budget,consume:()=>budget--,recognize:async page=>{calls.push(page);if(page===2)return text;throw Error('timeout')}});
 assert.deepEqual(calls,[2,3]);assert.equal(r.pages[0],text);assert.equal(r.pages[1],text);assert.equal(r.pages[2],'');assert.deepEqual(r.methods,['pdf','ocr','pdf','pdf']);
 const off=await recoverScannedPages([''],{recognize:()=>{throw Error('must not run')}});
 assert.deepEqual(off.attempted,[]);
});
test('OCR provenance survives archive and search',()=>{
 const record={id:'laguna:77',source:'laguna',number:'77/2026',url:'https://www.autoritalaguna.it/wp-content/uploads/a.pdf',description:'Interdizione',sha256:'a'.repeat(64),textPages:[{page:1,text:'Art. 1 - Dal 4 al 11 dicembre 2026 è vietato il transito, eccetto Alilaguna.',method:'ocr'}],textStatus:'testo indicizzato',pageCount:1};
 const a=mergeArchive(emptyArchive(),{source:'laguna',checkedAt:'2026-12-04T10:00:00.000Z',records:[record]});
 assert.equal(textMatches(a.records[0],'alilaguna')[0].method,'ocr');
});

import {buildAcquisitionKnowledge,dueAcquisition} from '../src/services/ordinances-acquisition-queue.js';
test('unread documents come first, fresh indexed documents do not consume backfill slots',()=>{
 const now=Date.parse('2026-12-04T12:00:00Z');
 const rows=[{id:'comune:1',source:'comune',description:'Lavori',url:'a',textStatus:'testo indicizzato',textCheckedAt:'2026-12-04T10:00:00.000Z'},{id:'comune:2',source:'comune',description:'Chiusura',url:'b',textStatus:'testo parziale o scansione',textAttemptAt:'2026-12-03T10:00:00.000Z'},{id:'comune:3',source:'comune',description:'Avviso',url:'c',textStatus:'testo non acquisito',textAttemptAt:'2026-12-04T11:00:00.000Z'}];
 const known=buildAcquisitionKnowledge(rows,'comune');
 const candidates=rows.map(r=>({...r,practiceId:r.id.slice(7)})).concat({id:'comune:4',practiceId:'4',title:'Nuova'});
 assert.deepEqual(dueAcquisition(candidates,known,r=>r.practiceId,now).map(r=>r.id),['comune:4','comune:2']);
 assert.deepEqual(dueAcquisition([{...candidates[0],description:'Modifica lavori'}],known,r=>r.practiceId,now).map(r=>r.id),['comune:1']);
});
test('date engine recognizes actual compact range and commencement without claiming indefinite validity',()=>{
 const date=extractValidity({pages:['VISTO il regolamento.\n\nRENDE NOTO\nChe il 14-15 settembre 2026 la Società effettuerà immersioni subacquee.']});
 assert.deepEqual(date.operativePeriods,[{start:'2026-09-14',end:'2026-09-15'}]);
 const start=extractValidity({pages:['VISTA la precedente ordinanza.\n\nORDINANO\nArticolo unico Le tariffe del servizio di rimorchio, a decorrere dalle ore 00:01 del 07 agosto 2026, sono aggiornate.']});
 assert.equal(start.operativePeriods.length,0);assert.equal(start.commencementEvidence[0].start,'2026-08-07');
 assert.equal(declaredGroup({analysis:start},'2026-12-04'),'unknown');
 const preamble=extractValidity({pages:['VISTA la precedente ordinanza a decorrere dal 7 agosto 2026.\n\nORDINA\nArticolo 1 - Divieto fino a nuova disposizione.']});
 assert.equal(preamble.commencementEvidence.length,0);
});

import {acquisitionCandidates} from '../src/services/ordinances-acquisition-queue.js';
import {relatedOrdinances} from '../public/js/ordinances-consultation.js';
test('OCR resumes later pages instead of spending the next cycle on already recovered text',async()=>{
 const good='Disposizioni relative alle imbarcazioni ACTV e Alilaguna nella laguna di Venezia.';
 const previous=[{page:1,method:'ocr',text:good},{page:2,method:'pdf',text:'',ocrTried:true}];
 const called=[];
 const r=await recoverScannedPages(['','','',''],{enabled:true,previous,maxPages:2,remaining:()=>10,consume:()=>{},recognize:async p=>{called.push(p);return good+' pagina '+p}});
 assert.deepEqual(called,[3,4]);assert.equal(r.pages[0],good);assert.equal(r.methods[0],'ocr');assert.deepEqual(r.tried.sort(),[1,2,3,4]);
});
test('historical official records enter the queue without masquerading as current index observations',()=>{
 const at='2026-12-03T10:00:00.000Z',later='2026-12-04T10:00:00.000Z';
 const base={source:'comune',id:'comune:1',number:'1',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica=1',description:'Traffico acqueo Murano',lastSeen:at};
 const current={...base,id:'comune:2',number:'2',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica=2'};
 const candidates=acquisitionCandidates([current],[base,{...base,id:'comune:3',url:'https://evil.example/'}],'comune');
 assert.deepEqual(candidates.map(x=>x.id),['comune:2','comune:1']);assert.equal(candidates[1].archiveOnly,true);
 const initial=mergeArchive(emptyArchive(),{source:'comune',checkedAt:at,records:[base]});
 const next=mergeArchive(initial,{source:'comune',checkedAt:later,records:[current,{...candidates[1],declaredStart:'03/12/2026',declaredEnd:'10/12/2026',detailCheckedAt:later}]});
 assert.equal(next.records.find(r=>r.id===base.id).lastSeen,at);
 assert.equal(next.records.find(r=>r.id===base.id).declaredEnd,'10/12/2026');
 assert.equal(next.checks.comune.processed,1);
});
test('linked notices are same-authority unique number/year references, never legal status changes',()=>{
 const old={id:'a',source:'comune',number:'848',published:'20/10/2026',description:'Lavori'};
 const next={id:'b',source:'comune',number:'881',published:'02/11/2026',description:'Modifica',analysis:{references:[{number:'848/2026',action:'modifica',page:1}]}};
 const foreign={...old,id:'c',source:'capitaneria',number:'848/2026'};
 const links=relatedOrdinances([old,next,foreign]);
 assert.equal(links.get('a').incoming[0].record.id,'b');assert.equal(links.get('b').outgoing[0].record.id,'a');assert.equal(links.has('c'),false);
 assert.equal(relatedOrdinances([old,{...old,id:'duplicate'},next]).size,0);
 assert.equal(relatedOrdinances([old,{...next,published:'01/01/2026'}]).size,0);
 assert.equal(declaredGroup(old,'2026-12-04'),'unknown');
});
