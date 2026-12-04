import test from 'node:test';
import assert from 'node:assert/strict';
import {createRemoteOrdinancesReader} from '../src/services/ordinances-remote.js';
import {combineOrdinances} from '../src/services/ordinances-snapshot.js';
import {emptyArchive,mergeArchive} from '../src/services/ordinances-archive.js';
const at='2026-12-04T10:00:00.000Z';
test('remote reader uses fixed path, coalesces requests and retains stale snapshot',async()=>{
 let count=0,now=1000,fail=false;
 const archive=mergeArchive(emptyArchive(),{source:'laguna',checkedAt:at,candidates:1,records:[{source:'laguna',id:'laguna:77',number:'77/2026',url:'https://www.autoritalaguna.it/wp-content/uploads/a.pdf',relevance:'area di possibile interesse'}]});
 const reader=createRemoteOrdinancesReader({clock:()=>now,fetchFn:async(url,options)=>{
  count++;assert.equal(url,'https://api.github.com/repos/nickg1093/intranet-bis/contents/ordinances.json?ref=ordinances-public-data');
  assert.equal(options.redirect,'error');assert.equal(options.headers.Authorization,undefined);
  return fail?new Response('error',{status:503}):new Response(JSON.stringify(archive));
 }});
 const [a,b]=await Promise.all([reader.refresh(),reader.refresh()]);
 assert.equal(count,1);assert.equal(a.archive.records.length,1);assert.equal(b.lastSuccess,1000);
 const result=await combineOrdinances({records:[],sources:[{id:'laguna'}]},'',reader);
 assert.equal(result.records.length,1);assert.equal(result.sources[0].archiveCheck.checkedAt,at);assert.equal(count,1);
 now+=16*60_000;fail=true;const stale=await reader.refresh();assert.equal(stale.status,'archivio remoto precedente');assert.equal(stale.archive.records.length,1);
});
test('remote rejects oversized, malformed or unavailable archive without exposing a false success',async()=>{
 for(const res of [new Response('invalid'),new Response('{}',{headers:{'content-length':'9000000'}}),new Response('no',{status:404})]){
  const reader=createRemoteOrdinancesReader({fetchFn:async()=>res});
  const result=await reader.refresh();assert.equal(result.archive,null);assert.equal(result.status,'archivio remoto non disponibile');
 }
});

import {fileURLToPath} from 'node:url';
test('bundled verified municipal index remains consultable if remote archive is unavailable',async()=>{
 const bundled=fileURLToPath(new URL('../resources/ordinances-public.json',import.meta.url));
 const remote=createRemoteOrdinancesReader({fetchFn:async()=>new Response('unavailable',{status:503})});
 const result=await combineOrdinances({records:[],sources:[{id:'comune',mode:'manual',status:'consultazione manuale'}],partial:true},'',remote,bundled);
 assert.equal(result.records.length,125);
 assert.equal(result.records.filter(r=>r.source==='comune').length,100);
 assert.equal(result.records.filter(r=>r.source==='capitaneria').length,25);
 assert.ok(result.records.some(r=>r.id==='capitaneria:88/2026'&&r.published==='22/09/2026'&&r.url.startsWith('https://www.guardiacostiera.gov.it/portale/documents/49535/')));
 assert.ok(result.records.some(r=>r.id==='comune:3660240'&&r.number==='980'));
 assert.ok(result.records.some(r=>r.luogo==='Lido - Pellestrina'));
 assert.ok(result.records.some(r=>r.id==='comune:3652164'&&r.indexZones.includes('Cannaregio')));
 assert.equal(result.sources[0].archiveCheck.processed,100);
 assert.match(result.archiveStatus,/copia di riserva/);
 assert.equal(result.records.every(r=>r.validity==='da verificare'),true);
});
