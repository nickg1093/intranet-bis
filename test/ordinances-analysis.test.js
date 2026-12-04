import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeOrdinance} from '../src/services/ordinances-analysis.js';
const municipal={source:'comune',ambito:'Traffico acqueo',luogo:'Venezia Città Storica',title:'Lavori lungo il Canal Grande'};
test('municipal relevance can be present only inside a later page',()=>{
 const r=analyzeOrdinance({...municipal,complete:true,pages:['Descrizione dei lavori e delle opere previste lungo il canale.','Art. 2 - Sono escluse dal divieto le unità in servizio di linea durante i lavori.']});
 assert.equal(r.relevance,'riferimento alla linea');assert.equal(r.evidence.at(-1).page,2);assert.equal(r.validity,'da verificare');
});
test('municipal source keeps waterway notices outside the old city-centre label',()=>{
 assert.equal(analyzeOrdinance({...municipal,luogo:'Lido - Pellestrina',pages:['Servizio pubblico di linea']}).relevance,'riferimento alla linea');
 assert.equal(analyzeOrdinance({...municipal,title:'Chiusura di una strada',ambito:'Traffico pedonale',pages:['Regolazione della circolazione pedonale.']}).relevance,'fuori ambito');
});
test('incomplete or unreadable PDFs must not be excluded',()=>{
 assert.equal(analyzeOrdinance({...municipal,pages:[''],complete:true}).relevance,'da verificare');
 assert.equal(analyzeOrdinance({...municipal,pages:['Lavori di manutenzione senza alcuna indicazione per il trasporto.'],complete:false}).relevance,'da verificare');
 assert.equal(analyzeOrdinance({...municipal,pages:['Lavori di manutenzione senza alcuna indicazione per il trasporto.'],complete:true}).relevance,'traffico acqueo / sicurezza da consultare');
});
test('Laguna case based on ordinance 77/2026, date evidence not validity',()=>{
 const r=analyzeOrdinance({source:'laguna',complete:true,pages:['Art. 1 - Dal giorno Venerdì 06 Novembre 2026 al giorno Domenica 31 Gennaio 2027, lungo il canale San Cristoforo, le unità devono mantenere velocità minima.']});
 assert.deepEqual(r.periods,[{start:'2026-11-06',end:'2027-01-31'}]);assert.equal(r.relevance,'area di possibile interesse');assert.equal(r.validity,'da verificare');
});
test('invalid dates rejected, multiple periods not merged',()=>{
 const r=analyzeOrdinance({source:'laguna',pages:['Dal 30/02/2026 al 03/03/2026. Dal 01/12/2026 al 03/12/2026. Dal 05/12/2026 al 06/12/2026.']});
 assert.equal(r.periods.length,2);
});

test('maritime issuers require local waterway evidence, not just Venice office or line terminology',()=>{
 for(const source of ['capitaneria','provveditorato']){
  const remote=analyzeOrdinance({source,title:'Capitaneria di Porto di Venezia',pages:['Interdizione nelle acque di Chioggia. Servizio pubblico di linea.'],complete:true});
  assert.equal(remote.relevance,'area non riconosciuta');
  const local=analyzeOrdinance({source,title:'Interdizione nel Canale delle Navi',pages:['È vietato il transito di tutte le unità durante i lavori.'],complete:true});
  assert.equal(local.relevance,'area di possibile interesse');
  assert.ok(local.zones.includes('Canale delle Navi'));
 }
});
test('municipal non-line water transport remains consultable',()=>{
 const r=analyzeOrdinance({source:'comune',ambito:'Traffico acqueo',luogo:'Venezia Città Storica',title:'Servizio pubblico non di linea',pages:['Disciplina del servizio taxi e delle unità di noleggio con conducente.'],complete:true});
 assert.equal(r.relevance,'traffico acqueo / sicurezza da consultare');
});

test('maritime preamble citing Venetian regulations does not establish operational geography',()=>{
 const r=analyzeOrdinance({source:'capitaneria',title:'Interdizione di uno specchio acqueo a Chioggia',pages:['VISTO il regolamento per la navigazione nella Laguna di Venezia e nel Canale Scomenzera.\n\nORDINA\nArt. 1 - È vietato il transito nelle acque di Chioggia.'],complete:true});
 assert.equal(r.relevance,'area non riconosciuta');
 assert.deepEqual(r.zones,[]);
});
test('maritime operative text can establish local geography absent from the title',()=>{
 const r=analyzeOrdinance({source:'capitaneria',title:'Interdizione temporanea',pages:['VISTO il regolamento di sicurezza.\n\nORDINA\nArt. 1 - È vietato il transito nel canale Scomenzera durante i lavori.'],complete:true});
 assert.equal(r.relevance,'area di possibile interesse');
 assert.ok(r.zones.includes('Scomenzera'));
});
