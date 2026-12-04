import test from 'node:test';
import assert from 'node:assert/strict';
import {buildPartitionedArchive,decodePartition,searchPartitions,validateManifest,SHARD_MAX} from '../src/services/ordinances-partitions.js';
const at='2026-12-04T10:00:00.000Z';
const record=(n,extra={})=>({id:'comune:'+n,source:'comune',number:String(n),description:'Traffico acqueo Murano',url:'https://www.comune.venezia.it/it/content/ordinanza?idPratica='+n,published:'04/12/2026',lastSeen:at,textStatus:'testo indicizzato',textPages:[{page:1,text:'Disposizioni relative alla navigazione pubblica nella laguna di Venezia.'}],...extra});
const key=r=>[r.id,r.sha256||''];
test('partitions retain exact revisions, including unknown dates and same-ID changes across months',async()=>{
 const old=record(1,{sha256:'a'.repeat(64),published:'04/11/2026'});
 const newer=record(1,{sha256:'b'.repeat(64),lastSeen:'2026-12-05T10:00:00.000Z',textPages:[{page:1,text:'Disposizioni per ACTV e Alilaguna nella navigazione pubblica.'}]});
 const other=record(2,{published:null,textPages:[{page:2,text:'Disposizioni relative alle imbarcazioni Alilaguna e ai pontili.',method:'ocr',ocrTried:true,pdfSha256:'c'.repeat(64)}]});
 const a=buildPartitionedArchive([old,newer,other],{maxBytes:2000});
 assert.equal(a.manifest.revisionCount,3);assert.equal(a.manifest.currentCount,2);assert.equal(a.manifest.shards.length,3);
 const full=a.manifest.shards.flatMap(s=>decodePartition(a.files.get(s.full.path),s));
 assert.deepEqual(full.find(e=>e.record.sha256===old.sha256),{current:false,record:old});
 assert.deepEqual(full.find(e=>e.record.id===other.id).record,other);
 const read=async p=>a.files.get(p);
 const hits=await searchPartitions(a.manifest,read,{query:'ACTV, Alilaguna',day:'2026-12-04'});
 assert.equal(hits.total,2);assert.ok(hits.records.every(r=>!r.textPages));assert.equal(hits.records.find(r=>r.id===other.id).matches[0].page,2);
 const second=await searchPartitions(a.manifest,read,{query:'Alilaguna',offset:1,limit:1,day:'2026-12-04'});
 assert.equal(second.total,2);assert.deepEqual(second.records.map(key),hits.records.slice(1,2).map(key));
 const paths=[];const list=await searchPartitions(a.manifest,async p=>{paths.push(p);return read(p)});
 assert.equal(list.total,2);assert.ok(paths.every(p=>p.endsWith('.index.json')));
});
test('archive integrity rejects tampering, traversal and missing partitions rather than claiming no matches',async()=>{
 const a=buildPartitionedArchive([record(1)]);const s=a.manifest.shards[0];
 assert.throws(()=>decodePartition(a.files.get(s.full.path)+' ',s),/Integrità/);
 const m=structuredClone(a.manifest);m.shards[0].full.path='../private.json';assert.throws(()=>validateManifest(m),/Percorso/);
 await assert.rejects(searchPartitions(a.manifest,async()=>undefined,{query:'ACTV'}),/Integrità/);
 assert.throws(()=>buildPartitionedArchive([record(1),record(1)]),/duplicata/);
});
test('archive above legacy 8 MiB / 2000-record limits is partitioned and searched without a global text payload',async()=>{
 const rows=Array.from({length:2100},(_,i)=>record(i+1,{textPages:[{page:1,text:('Disposizioni per la navigazione pubblica nella laguna. ').repeat(85)+(i===2099?' Riferimento Alilaguna.':'')}]}));
 assert.ok(Buffer.byteLength(JSON.stringify(rows))>8*1024*1024);
 const a=buildPartitionedArchive(rows);
 assert.equal(a.manifest.currentCount,2100);
 assert.ok(a.manifest.shards.length>1&&a.manifest.shards.every(s=>s.full.bytes<=SHARD_MAX&&s.index.bytes<=SHARD_MAX));
 let reads=0;
 const r=await searchPartitions(a.manifest,async p=>{reads++;return a.files.get(p)},{query:'Alilaguna'});
 assert.equal(r.total,1);assert.equal(r.records[0].id,'comune:2100');assert.ok(!r.records[0].textPages);
 assert.equal(reads,a.manifest.shards.length);assert.equal(r.coverage.indexed,2100);
});

import {readPartitionedRecords,mergePartitionedBatches} from '../src/services/ordinances-partition-publisher.js';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
const exec=promisify(execFile);
const batch=(records,extra={})=>({source:'comune',partial:true,checkedAt:'2026-12-05T10:00:00.000Z',records,...extra});
test('partition publisher isolates invalid sources and preserves untouched immutable history',async()=>{
 const old=record(1,{published:'04/11/2026',sha256:'a'.repeat(64)});
 const untouched=record(2,{published:'02/10/2026'});
 const next=record(1,{sha256:'b'.repeat(64),textPages:[{page:1,text:'Modifica delle disposizioni per la navigazione di Alilaguna.'}]});
 const previous=buildPartitionedArchive([old,untouched]);
 const good=batch([next,record(3)]);
 const bad=batch([{...record(4),url:'https://evil.example/'}],{source:'comune'});
 const result=mergePartitionedBatches({records:[old,untouched]},[bad,good]);
 assert.equal(result.accepted,1);assert.equal(result.rejected.length,1);
 assert.equal(result.manifest.revisionCount,4);assert.equal(result.manifest.currentCount,3);
 const rows=await readPartitionedRecords(result.manifest,async p=>result.files.get(p));
 assert.ok(rows.some(r=>r.sha256===old.sha256));assert.deepEqual(rows.find(r=>r.id===untouched.id),untouched);
 const oldShard=previous.manifest.shards.find(s=>s.group==='comune/2026/10');
 assert.deepEqual(result.manifest.shards.find(s=>s.group===oldShard.group),oldShard);
 assert.equal(result.manifest.checks.comune.processed,2);
});
test('partition publisher updates archive larger than old record cap and retains older index date for enrichment',async()=>{
 const rows=Array.from({length:2100},(_,i)=>record(i+1));
 const extra=record(2101),hist={...rows[0],archiveOnly:true,declaredStart:'04/12/2026',declaredEnd:'12/12/2026',detailCheckedAt:'2026-12-05T10:00:00.000Z'};
 const p=mergePartitionedBatches({records:rows},[batch([extra,hist])]);
 assert.equal(p.manifest.currentCount,2101);
 const result=await readPartitionedRecords(p.manifest,async path=>p.files.get(path));
 assert.equal(result.find(r=>r.id===hist.id).lastSeen,at);
 assert.equal(result.find(r=>r.id===hist.id).declaredEnd,'12/12/2026');
 assert.equal(p.manifest.checks.comune.processed,1);
});
test('real CLI switches manifest only after verified publication and does not change legacy file',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ordinances-v2-cli-'));
 try{
  const legacy=join(dir,'legacy.json'),dest=join(dir,'v2'),input=join(dir,'batch.json');
  const original=JSON.stringify({version:1,records:[record(1)],checks:{}});
  await writeFile(legacy,original);
  await exec(process.execPath,['scripts/migrate-ordinances-partitions.mjs',legacy,dest]);
  const old=await readFile(join(dest,'manifest.json'),'utf8');
  await writeFile(input,JSON.stringify(batch([record(2)])));
  await exec(process.execPath,['scripts/publish-ordinances-partitions.mjs',dest,input]);
  const updated=await readFile(join(dest,'manifest.json'),'utf8');
  assert.notEqual(updated,old);assert.equal(JSON.parse(updated).currentCount,2);
  assert.equal(await readFile(legacy,'utf8'),original);
  await writeFile(input,JSON.stringify(batch([{...record(3),url:'https://evil.example/'}])));
  await assert.rejects(exec(process.execPath,['scripts/publish-ordinances-partitions.mjs',dest,input]));
  assert.equal(await readFile(join(dest,'manifest.json'),'utf8'),updated);
 }finally{await rm(dir,{recursive:true,force:true})}
});

test('shadow publication reconciles the actual legacy publisher twice, preserving the previous manifest on divergence',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'ordinances-shadow-'));
 try{
  const before=join(dir,'before.json'),after=join(dir,'after.json'),input=join(dir,'batch.json');
  const original=JSON.stringify({version:1,records:[record(1)],checks:{}});
  await writeFile(before,original);await writeFile(after,original);
  for(const n of [2,3]){
   await writeFile(input,JSON.stringify(batch([record(n)])));
   await exec(process.execPath,['scripts/publish-ordinances-archive.mjs',after,input]);
   await exec(process.execPath,['scripts/shadow-ordinances-partitions.mjs',dir,before,after,input]);
   const manifest=JSON.parse(await readFile(join(dir,'manifest.json'),'utf8'));
   assert.equal(manifest.currentCount,n);
   await writeFile(before,await readFile(after,'utf8'));
  }
  const manifest=await readFile(join(dir,'manifest.json'),'utf8');
  await writeFile(input,JSON.stringify(batch([record(4)])));
  await assert.rejects(exec(process.execPath,['scripts/shadow-ordinances-partitions.mjs',dir,before,after,input]));
  assert.equal(await readFile(join(dir,'manifest.json'),'utf8'),manifest);
  assert.equal(JSON.parse(await readFile(after,'utf8')).records.length,3);
 }finally{await rm(dir,{recursive:true,force:true})}
});
