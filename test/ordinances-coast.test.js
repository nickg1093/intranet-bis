import test from 'node:test';
import assert from 'node:assert/strict';
import {COAST_INDEX,coastIndexScope,normalizeCoastLinks,parseCoastRows} from '../scripts/probe-ordinances-capitaneria.mjs';
test('Coast Guard office remains fixed even after navigation',()=>{
 assert.equal(coastIndexScope(COAST_INDEX),true);
 assert.equal(coastIndexScope(COAST_INDEX+'&pagina=2'),true);
 for(const url of [COAST_INDEX.replace('49535','1'),COAST_INDEX+'&ufficio=1',COAST_INDEX.replace('www.guardiacostiera.gov.it','evil.example'),'https://www.guardiacostiera.gov.it/portale/ordinanze/elenco'])assert.equal(coastIndexScope(url),false);
});
test('diagnostic links cannot escape approved origin or retain opaque tokens',()=>{
 const links=normalizeCoastLinks([{href:'/portale/ordinanze/dettaglio?id=1',label:' Ordinanza 1 '},{href:'/portale/ordinanze/dettaglio?id=1',label:' Ordinanza 1 '},{href:'https://evil.example/portale/ordinanze/1',label:'external'},{href:'/portale/ordinanze/dettaglio?token=secret',label:'token'}]);
 assert.equal(links.length,1);assert.equal(links[0].label,'Ordinanza 1');
});

test('actual Venice office table structure produces unique records and preserves unavailable PDFs',()=>{
 const row={cells:['21/07/2026','067/2026','Lavori recupero strutturale ponte Scomenzera - pdf\napre il documento in una nuova scheda','Capitaneria di porto di Venezia - Sede centrale Zattere 1408','Porto, Navigazione'],links:[]};
 const result=parseCoastRows([row,{...row,cells:['31/02/2026',...row.cells.slice(1)]},{...row,cells:['21/07/2026','68/2026','Interdizione','Capitaneria di porto di Chioggia','Navigazione']},row]);
 assert.equal(result.length,1);assert.equal(result[0].number,'67/2026');assert.equal(result[0].url,COAST_INDEX);
 assert.equal(result[0].description,'Lavori recupero strutturale ponte Scomenzera');
 assert.equal(result[0].published,'21/07/2026');
 assert.match(result[0].attachmentStatus,/non rilevato/);
 const [pdf]=parseCoastRows([{...row,links:[{href:'https://evil.example/x.pdf'},{href:'https://www.guardiacostiera.gov.it/portale/documents/1/ordinanza.pdf'}]}]);
 assert.match(pdf.url,/guardiacostiera.gov.it\/portale\/documents/);
});
