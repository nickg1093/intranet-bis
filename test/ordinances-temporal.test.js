import test from 'node:test';
import assert from 'node:assert/strict';
import {temporalEvidence} from '../src/services/ordinances-temporal.js';
import {analyzeOrdinance} from '../src/services/ordinances-analysis.js';
import {fetchOrdinancePdf} from '../src/services/ordinances-pdf-transport.js';
import {inspectComuneAttachments,prioritizeComuneCandidates} from '../scripts/probe-ordinances-comune.mjs';
test('temporal evidence captures hours, overnight and references without legal inference',()=>{
 const r=analyzeOrdinance({source:'laguna',title:"Proroga dell'ordinanza n. 12/2026",pages:['Art. 1. Dalle ore 22.30 alle ore 05:30. Dalle ore 25.00 alle ore 26.00.\n\nSi revoca l’ordinanza n. 14/2026.']});
 assert.deepEqual(r.hours.map(h=>[h.start,h.end,h.overnight,h.page]),[['22:30','05:30',true,1]]);
 assert.ok(r.references.some(x=>x.number==='12/2026'&&x.page===null));
 assert.ok(r.references.some(x=>x.number==='14/2026'&&x.page===1));
 assert.equal(r.validity,'da verificare');
});
test('hours alone do not set validity or infer dates',()=>{
 const r=temporalEvidence({pages:['Dalle 8:00 alle 12:00. Ordinanza 15/2026.']});
 assert.equal(r.hours[0].start,'08:00');assert.equal(r.references.length,0);
});
test('PDF transport rejects unapproved hosts and non-PDF content',async()=>{
 let calls=0;
 const fetchFn=async()=>{calls++;return new Response('not pdf')};
 await assert.rejects(fetchOrdinancePdf('comune','https://evil.example/x.pdf',{fetchFn}));
 assert.equal(calls,0);
 await assert.rejects(fetchOrdinancePdf('comune','https://www.comune.venezia.it/x.pdf',{fetchFn}));
 assert.equal(calls,1);
});
test('municipal attachment may establish relevance absent from title; failures remain candidates',async()=>{
 const record={id:'comune:3585251',source:'comune',title:'Lavori lungo il canale',number:'452',ambito:'Traffico acqueo',luogo:'Venezia Città Storica',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica=3585251',attachments:[{url:'https://www.comune.venezia.it/a.pdf',label:'a.pdf'},{url:'https://www.comune.venezia.it/b.pdf',label:'b.pdf'}]};
 const r=await inspectComuneAttachments(record,{fetchFn:async url=>url.endsWith('a.pdf')?new Response('%PDF-test'):new Response('',{status:404}),inspect:async(_path,meta)=>({sha256:'a'.repeat(64),analysis:analyzeOrdinance({...meta,pages:['Le unità in servizio di linea sono escluse dal divieto.']})})});
 assert.equal(r.length,2);assert.notEqual(r[0].id,r[1].id);
 assert.equal(r[0].analysis.relevance,'riferimento alla linea');assert.equal(r[1].analysis.relevance,'da verificare');assert.equal(r[1].extraction,'allegato non disponibile');
});

test('unseen municipal practices are selected before stale known practices',()=>{
 const input=[{practiceId:'1'},{practiceId:'2'},{practiceId:'3'}];
 assert.deepEqual(prioritizeComuneCandidates(input,{'1':'2026-12-03T10:00:00Z','2':'2026-12-01T10:00:00Z'}).map(x=>x.practiceId),['3','2','1']);
 assert.equal(input[0].practiceId,'1');
});
