// Shadow publication of v2 using the exact same public batches as v1.
// Do not modify the legacy archive: reconcile the result before exposing a manifest.
import {readFile,mkdir,writeFile,rename,rm,open} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import assert from 'node:assert/strict';
import {buildPartitionedArchive,validateManifest,MANIFEST_MAX,SHARD_MAX,searchPartitions} from '../src/services/ordinances-partitions.js';
import {readPartitionedRecords,mergePartitionedBatches} from '../src/services/ordinances-partition-publisher.js';
import {selectRecords} from '../public/js/ordinances-consultation.js';
import {parseArchive} from '../src/services/ordinances-archive.js';
const [directory,baseline,updated,...inputs]=process.argv.slice(2);
if(!directory||!baseline||!updated||!inputs.length||inputs.length>4)throw Error('Uso: node scripts/shadow-ordinances-partitions.mjs directory snapshot-precedente snapshot-aggiornato lotti...');
const root=resolve(directory),target=join(root,'manifest.json'),temp=join(root,'manifest.json.tmp'),lockPath=join(root,'.shadow-v2.lock');
const read=async p=>{const s=await readFile(join(root,p),'utf8');if(Buffer.byteLength(s)>SHARD_MAX)throw Error('Blocco troppo grande');return s};
const lock=await open(lockPath,'wx',0o600);
try{
 const before=JSON.parse(await readFile(baseline,'utf8')),after=JSON.parse(await readFile(updated,'utf8'));
 for(const a of [before,after])if(a.version!==1||!Array.isArray(a.records))throw Error('Snapshot legacy non valido');
 const key=r=>JSON.stringify([r.id,r.sha256||'']);
 const sorted=rows=>[...rows].sort((a,b)=>key(a).localeCompare(key(b)));
 let rows,checks;
 try{
  const raw=await readFile(target,'utf8');if(Buffer.byteLength(raw)>MANIFEST_MAX)throw Error('Manifest troppo grande');
  const manifest=validateManifest(JSON.parse(raw));rows=await readPartitionedRecords(manifest,read);checks=manifest.checks;
  // During dual publication v1 remains authoritative. Never overwrite an
  // out-of-sync v2 history or silently reinitialize it.
  assert.deepEqual(sorted(rows),sorted(before.records),'Archivio v2 non allineato al precedente snapshot legacy');
  assert.deepEqual(checks,before.checks||{},'Controlli fonte non allineati');
 }catch(e){if(e.code!=='ENOENT'||e.path!==target)throw e;rows=before.records;checks=before.checks||{}}
 const batches=[];
 for(const input of inputs){
  try{const raw=await readFile(input,'utf8');if(Buffer.byteLength(raw)>8*1024*1024)throw Error('Lotto troppo grande');batches.push(JSON.parse(raw))}
  catch(e){console.warn('Lotto non leggibile: '+String(e.message||e))}
 }
 // Legacy sanitizes every previous row, including untouched records, on each successful merge.
 // Apply the same existing schema once per record (without the global archive limit).
 const normalizedRows=rows.map(record=>parseArchive(JSON.stringify({version:1,records:[record]})).records[0]);
 const proposed=mergePartitionedBatches({records:normalizedRows,checks},batches);
 const proposedRows=await readPartitionedRecords(proposed.manifest,async p=>proposed.files.get(p));
 assert.deepEqual(sorted(proposedRows),sorted(after.records),'Differenza tra publisher legacy e partizionato');
 assert.deepEqual(proposed.manifest.checks,after.checks||{},'Controlli fonte divergenti');
 const current=new Map();
 for(const r of after.records){const old=current.get(r.id),order=x=>[x.lastSeen||'',x.textCheckedAt||'',x.sha256||''].join('|');if(!old||order(r)>order(old))current.set(r.id,r)}
 const latest=[...current.values()].map(r=>({...r,archived:true})),searches={};
 for(const query of ['','ACTV','Alilaguna','ACTV, Alilaguna','Cannaregio transito']){
  const options={query,day:'2026-12-04',limit:20},expected=selectRecords(latest,options),actual=await searchPartitions(proposed.manifest,p=>proposed.files.get(p),options);
  assert.equal(actual.total,expected.length);
  assert.deepEqual(actual.records.map(key),expected.slice(0,20).map(key));
  searches[query||'tutte']=actual.total;
 }
 let written=0;
 for(const [path,body] of proposed.files){
  const file=join(root,path);await mkdir(dirname(file),{recursive:true});
  try{await writeFile(file,body,{flag:'wx',mode:0o600});written++;}
  catch(e){if(e.code!=='EEXIST')throw e;if(await readFile(file,'utf8')!==body)throw Error('Blocco immutabile incoerente')}
 }
 await readPartitionedRecords(proposed.manifest,read);
 await writeFile(temp,proposed.manifestText,{flag:'wx',mode:0o600});await rename(temp,target);
 console.log('PARTITION_SHADOW='+JSON.stringify({accepted:proposed.accepted,rejected:proposed.rejected,revisions:proposed.manifest.revisionCount,documents:proposed.manifest.currentCount,shards:proposed.manifest.shards.length,newFiles:written,searches,parity:true}));
}finally{await rm(temp,{force:true});await lock.close();await rm(lockPath,{force:true})}
