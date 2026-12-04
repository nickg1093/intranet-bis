import test from 'node:test';
import assert from 'node:assert/strict';
import {parseComuneDetail,parseComuneIndex} from '../src/services/ordinances-comune.js';
import {analyzeOrdinance} from '../src/services/ordinances-analysis.js';
import {parseLaguna} from '../src/services/ordinances.service.js';
import {collectLagunaOffline} from '../scripts/probe-ordinances-laguna.mjs';
const html='<h1>Dettagli ordinanza</h1><h4>Lavori presso il Canal Grande</h4><table>'+[['Numero Repertorio','452'],['Data Repertorio','12/06/2026'],['Protocollo','OR 2026/452'],['Data Inizio Validità','12/06/2026'],['Data Fine Validità','17/06/2026'],['Ambito','Traffico acqueo'],['Luogo','Venezia Città Storica']].map(([k,v])=>'<tr><td>'+k+'</td><td>'+v+'</td></tr>').join('')+'</table><h2>Allegati</h2><a href="/files/a.pdf">a.pdf</a><a href="https://evil.example/b.pdf">b.pdf</a>';
test('municipal detail preserves separate publication and declared applicability fields',()=>{
 const r=parseComuneDetail(html,'3585251');
 assert.equal(r.declaredEnd,'17/06/2026');assert.equal(r.validity,'da verificare');assert.equal(r.attachments.length,1);
 assert.equal(analyzeOrdinance({...r,pages:['Art. 1 - Le unità in servizio di linea sono escluse dal divieto.']}).relevance,'riferimento alla linea');
});
test('unavailable attachment remains explicit and invalid page fails closed',()=>{
 const r=parseComuneDetail(html.split('<h2>Allegati')[0],'3585251');
 assert.equal(r.attachmentStatus,'allegati non acquisiti');
 assert.throws(()=>parseComuneDetail('<h1>Errore</h1>','3585251'));
 assert.equal(analyzeOrdinance({source:'comune',pages:['Servizio pubblico di linea']}).relevance,'ambito da verificare');
});
const index='<h4>Ordinanze</h4><p>Ordinanza n. 12/2026 Lavori</p><a href="/wp-content/uploads/a.pdf">PDF</a>';
test('offline acquisition does not prefilter unknown title',async()=>{
 assert.equal(parseLaguna(index).length,0);
 assert.equal(parseLaguna(index,{includeCandidates:true}).length,1);
 const result=await collectLagunaOffline({fetchFn:async url=>url.endsWith('.pdf')?new Response('%PDF-test'):new Response(index,{headers:{'content-type':'text/html'}}),inspect:async()=>({analysis:{relevance:'riferimento alla linea'}})});
 assert.equal(result.processed,1);assert.equal(result.records[0].analysis.relevance,'riferimento alla linea');
});
test('individual PDF failure remains visible',async()=>{
 const result=await collectLagunaOffline({fetchFn:async url=>url.endsWith('.pdf')?new Response('error',{status:503}):new Response(index,{headers:{'content-type':'text/html'}})});
 assert.equal(result.records[0].extraction,'non disponibile');assert.equal(result.partial,true);
});

const municipalTable=(rows)=>'<table><thead><tr>'+['ID Pratica','Data Repertorio','Numero Repertorio','Titolo','Ambito','Luogo'].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
test('rendered municipal listing discovers IDs, including title-only unknown candidates',()=>{
 const rows=[['3585251','12/06/2026','452','Lavori','Traffico acqueo','Venezia Città Storica'],['3585252','12/06/2026','453','Lavori','Traffico pedonale','Venezia Città Storica'],['3585253','12/06/2026','454','Lavori','Traffico acqueo','Mestre'],['3585254','12/06/2026','455','Lavori','','']];
 const r=parseComuneIndex(municipalTable(rows));
 assert.equal(r.rowsFound,4);assert.equal(r.records.length,3);
 assert.equal(r.records[0].url,'https://www.comune.venezia.it/it/content/ordinanza?idPratica=3585251');
 assert.equal(r.records[1].practiceId,'3585253');assert.equal(r.records[2].practiceId,'3585254');assert.equal(r.partial,true);
});
test('unpopulated municipal table never implies zero ordinances',()=>{
 assert.throws(()=>parseComuneIndex(municipalTable([])),/senza pratiche/);
 assert.throws(()=>parseComuneIndex('<h1>403</h1>'));
});

import {comuneRequestAllowed} from '../scripts/probe-ordinances-comune.mjs';
test('municipal public data and actual rendering dependencies are allowed, tracking remains blocked',()=>{
 assert.equal(comuneRequestAllowed('https://gwapi.sad.ve.it/public','xhr','POST'),true);
 assert.equal(comuneRequestAllowed('https://cdn.datatables.net/js/a.js','script'),true);
 assert.equal(comuneRequestAllowed('https://unpkg.com/a.js','script'),true);
 for(const url of ['https://analytics.venis.it/x','https://cdn.accessibit.com/x','https://evil.example/x','https://gwapi.sad.ve.it.evil.example/x'])assert.equal(comuneRequestAllowed(url,'xhr'),false);
 assert.equal(comuneRequestAllowed('https://gwapi.sad.ve.it/x','document'),false);
 const observed='https://gwapi.sad.ve.it/ve/ordinanze/1.0.0/download/4264965';
 assert.equal(comuneRequestAllowed(observed,'document','GET'),true);
 assert.equal(comuneRequestAllowed(observed,'document','POST'),false);
 assert.equal(comuneRequestAllowed(observed+'/other','document','GET'),false);
 assert.equal(comuneRequestAllowed(observed.replace('https:','http:'),'document'),false);
 assert.equal(comuneRequestAllowed(observed.replace('gwapi.sad.ve.it','evil.example'),'document'),false);
});
