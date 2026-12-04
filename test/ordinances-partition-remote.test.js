import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPartitionedArchive} from '../src/services/ordinances-partitions.js';
import {createPartitionReader,configuredPartitionReader} from '../src/services/ordinances-partition-remote.js';
const at='2026-12-04T10:00:00.000Z';
const make=(n,month,text)=>({id:'comune:'+n,source:'comune',number:String(n),description:'Traffico acqueo Murano',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica='+n,published:'04/'+month+'/2026',lastSeen:at,textStatus:'testo indicizzato',textPages:[{page:1,text}]});
const a=make(1,'11','Disposizioni relative alla navigazione pubblica ACTV nella laguna.');
const b=make(2,'12','Disposizioni relative alle imbarcazioni Alilaguna nella laguna.');
function fixture(rows=[a,b]){
 const result=buildPartitionedArchive(rows);
 const files=new Map(result.files);files.set('manifest.json',result.manifestText);
 return {files,manifest:result.manifest};
}
function transport(f,events,options={}){
 return async(url,init)=>{
  const prefix='https://api.github.com/repos/nickg1093/intranet-bis/contents/';
  assert.ok(url.startsWith(prefix));assert.ok(url.endsWith('?ref=ordinances-public-data'));assert.equal(init.redirect,'error');
  assert.equal(init.headers.Authorization,options.token?'Bearer '+options.token:undefined);
  const p=url.slice(prefix.length).split('?')[0];events.push(p);
  const data=f.files.get(p);
  return data===undefined?new Response('missing',{status:404}):new Response(data);
 };
}
test('manifest refresh coalesces, listing reads metadata only, search returns page excerpts and reuses verified cache',async()=>{
 const f=fixture(),events=[];
 const reader=createPartitionReader({fetchFn:transport(f,events,{token:'test-token'}),token:'test-token'});
 const [x,y]=await Promise.all([reader.refresh(),reader.refresh()]);
 assert.equal(x.manifest.currentCount,2);assert.equal(y.manifest.currentCount,2);
 assert.deepEqual(events,['manifest.json']);
 const list=await reader.search();
 assert.equal(list.total,2);assert.ok(events.slice(1).every(p=>p.endsWith('.index.json')));
 const r=await reader.search({query:'ACTV, Alilaguna'});
 assert.equal(r.total,2);assert.ok(r.records.every(x=>!x.textPages&&x.matches[0].page===1));
 const calls=events.length;
 assert.equal((await reader.search({query:'Alilaguna'})).total,1);
 assert.equal(events.length,calls);
});
test('new manifest retains unchanged immutable cache and a failed refresh reports the previous snapshot explicitly',async()=>{
 const f=fixture(),events=[];let now=1000;
 const reader=createPartitionReader({fetchFn:transport(f,events),clock:()=>now});
 await reader.search({query:'ACTV'});
 const unchanged=f.manifest.shards.find(s=>s.group==='comune/2026/11').full.path;
 const newArchive=fixture([a,make(3,'12','Disposizioni relative al transito di ACTV e Alilaguna nella laguna.')]);
 // Old immutable blocks stay available.
 for(const [p,body] of newArchive.files)f.files.set(p,body);
 now+=16*60_000;
 const next=await reader.search({query:'ACTV'});
 assert.equal(next.total,2);assert.equal(events.filter(p=>p===unchanged).length,1);
 f.files.delete('manifest.json');now+=16*60_000;
 const stale=await reader.search({query:'Alilaguna'});
 assert.equal(stale.total,1);assert.equal(stale.archiveStatus,'manifest precedente');
});
test('missing or modified partitions fail the complete search and are not cached',async()=>{
 const f=fixture(),events=[],p=f.manifest.shards[1].full.path;
 const valid=f.files.get(p);f.files.set(p,valid.replace('Alilaguna','Xlilaguna'));
 const reader=createPartitionReader({fetchFn:transport(f,events)});
 await assert.rejects(reader.search({query:'ACTV'}),/Integrità/);
 f.files.set(p,valid);
 const result=await reader.search({query:'ACTV'});
 assert.equal(result.total,1);assert.equal(events.filter(x=>x===p).length,2);
 const missing=fixture();missing.files.delete(p);
 await assert.rejects(createPartitionReader({fetchFn:transport(missing,[])}).search({query:'ACTV'}),/non disponibile/);
});
test('cache respects maximum bytes and entries; simultaneous searches do not multiply memory use',async()=>{
 const f=fixture(),events=[];
 const r=createPartitionReader({fetchFn:transport(f,events),cacheMax:1600,cacheEntries:1});
 const first=r.search({query:'ACTV'});
 await assert.rejects(r.search({query:'Alilaguna'}),/occupata/);
 assert.equal((await first).total,1);assert.ok(r.cacheStats().bytes<=1600);assert.ok(r.cacheStats().entries<=1);
 assert.equal((await r.search({query:'Alilaguna'})).total,1);
});
test('partition reader is off by default and rejects malformed manifest and oversized response',async()=>{
 if(process.env.ORDINANCES_PARTITIONS_ENABLED!=='1')assert.equal(configuredPartitionReader(),null);
 for(const res of [new Response('invalid'),new Response('{}',{headers:{'content-length':'3000000'}})]){
  const reader=createPartitionReader({fetchFn:async()=>res});
  assert.equal((await reader.refresh()).manifest,null);
  await assert.rejects(reader.search(),/non disponibile/);
 }
});

test('cold search uses bounded parallel fetches and drains all in-flight reads on failure',async()=>{
 const rows=Array.from({length:8},(_,i)=>make(i+1,String(i+1).padStart(2,'0'),'Disposizioni relative alle imbarcazioni Alilaguna nella laguna.'));
 const f=fixture(rows),events=[];let active=0,peak=0,failed=true;
 const remote=transport(f,events);
 const reader=createPartitionReader({fetchFn:async(url,init)=>{
  if(url.includes('/manifest.json?'))return remote(url,init);
  active++;peak=Math.max(peak,active);
  try{
   await new Promise(resolve=>setTimeout(resolve,5));
   if(failed&&url.includes('/2026/01/'))return new Response('error',{status:503});
   return await remote(url,init);
  }finally{active--}
 }});
 await assert.rejects(reader.search({query:'Alilaguna'}),/non disponibile/);
 assert.equal(active,0);assert.equal(peak,4);
 failed=false;
 assert.equal((await reader.search({query:'Alilaguna'})).total,8);
 assert.equal(active,0);assert.equal(peak,4);
});
