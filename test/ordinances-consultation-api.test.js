import test from 'node:test';
import assert from 'node:assert/strict';
import {parseConsultationQuery,consultPartitioned} from '../src/services/ordinances-consultation-api.js';
import {buildPartitionedArchive,searchPartitions} from '../src/services/ordinances-partitions.js';
import {localDay} from '../public/js/ordinances-periods.js';
import {createPartitionReader} from '../src/services/ordinances-partition-remote.js';
const snapshot='a'.repeat(64),at='2026-12-04T10:00:00.000Z';
const make=(n,extra={})=>({id:'comune:'+n,source:'comune',number:String(n),description:'Traffico acqueo Murano',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica='+n,published:'04/12/2026',lastSeen:at,textStatus:'testo indicizzato',textPages:[{page:1,text:'Disposizioni relative alle imbarcazioni ACTV e Alilaguna nella laguna.',method:'ocr'}],...extra});
test('consultation query accepts only bounded scalar filters, with mandatory snapshot for later pages',()=>{
 const parsed=parseConsultationQuery({query:' ACTV, Alilaguna ',source:'comune',period:'today',offset:'20',limit:'20',snapshot,day:localDay()});
 assert.equal(parsed.query,'ACTV, Alilaguna');assert.equal(parsed.offset,20);
 for(const raw of [{source:'other'},{query:['a','b']},{query:'a'.repeat(181)},{query:'\u0000'},{limit:'101'},{offset:'-1'},{offset:'20'},{offset:'10001'},{snapshot:'../private'},{period:'active'},{day:'now'}])assert.throws(()=>parseConsultationQuery(raw));
});
test('paged counts cover all matching periods, listing preserves OCR metadata and full text yields excerpts',async()=>{
 const rows=[make(1,{declaredStart:'04/12/2026',declaredEnd:'04/12/2026'}),make(2,{declaredStart:'05/12/2026',declaredEnd:'06/12/2026'}),make(3)];
 const f=buildPartitionedArchive(rows),read=async p=>f.files.get(p);
 const options={day:'2026-12-04',period:'today',query:'Alilaguna',limit:1};
 const r=await searchPartitions(f.manifest,read,options);
 assert.deepEqual(r.counts,{all:3,today:1,future:1,past:0,unknown:1});
 assert.equal(r.total,1);assert.equal(r.records[0].matches[0].page,1);assert.equal(r.records[0].ocrPageCount,1);assert.ok(!r.records[0].textPages);
 const list=await searchPartitions(f.manifest,read,{day:'2026-12-04',limit:1});
 assert.equal(list.records[0].indexedPageCount,1);assert.equal(list.records[0].ocrPageCount,1);
});
test('API refuses a changed day or archive snapshot before mixing pages',async()=>{
 const options=parseConsultationQuery({offset:'20',snapshot,day:localDay()});
 let calls=0;
 const reader={search:async o=>{calls++;assert.equal(o.expectedSnapshot,snapshot);return {conflict:true}}};
 assert.deepEqual(await consultPartitioned(options,reader),{conflict:true});
 assert.deepEqual(await consultPartitioned({...options,day:'1900-01-01'},reader),{conflict:true});
 assert.equal(calls,1);
 assert.equal(await consultPartitioned(options,null),null);
});
test('reader avoids downloading any partition if the requested snapshot has changed',async()=>{
 const f=buildPartitionedArchive([make(1)]);let reads=0;
 const reader=createPartitionReader({fetchFn:async url=>{
  reads++;assert.ok(url.includes('/manifest.json?'));return new Response(f.manifestText);
 }});
 assert.deepEqual(await reader.search({expectedSnapshot:snapshot}),{conflict:true});
 assert.equal(reads,1);
});
