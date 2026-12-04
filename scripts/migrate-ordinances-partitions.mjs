// Read-only migration/reconciliation of a legacy snapshot into a NEW directory.
// Never edits the original, the public data branch, or application DB.
import {readFile,mkdir,writeFile,rm} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import assert from 'node:assert/strict';
import {buildPartitionedArchive,decodePartition,searchPartitions} from '../src/services/ordinances-partitions.js';
import {selectRecords} from '../public/js/ordinances-consultation.js';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Uso: node scripts/migrate-ordinances-partitions.mjs legacy.json directory-nuova');
const raw=JSON.parse(await readFile(resolve(input),'utf8'));
if(raw.version!==1||!Array.isArray(raw.records))throw Error('Archivio legacy non valido');
const {manifest,manifestText,files}=buildPartitionedArchive(raw.records,{checks:raw.checks||{}});
const read=async p=>{if(!files.has(p))throw Error('Blocco mancante');return files.get(p)};
const actual=[],latest=[];
for(const shard of manifest.shards){
 const entries=decodePartition(await read(shard.full.path),shard);
 const indexed=decodePartition(await read(shard.index.path),shard,{metadataOnly:true});
 assert.deepEqual(indexed.map(e=>[e.record.id,e.record.sha256||'',e.current]),entries.map(e=>[e.record.id,e.record.sha256||'',e.current]));
 for(const e of entries){actual.push(e.record);if(e.current)latest.push({...e.record,archived:true})}
}
const key=r=>JSON.stringify([r.id,r.sha256||'']);
const sorted=rows=>[...rows].sort((a,b)=>key(a).localeCompare(key(b)));
assert.deepEqual(sorted(actual),sorted(raw.records),'Migrazione non lossless');
const searches={};
for(const query of ['','ACTV','Alilaguna','ACTV, Alilaguna','Cannaregio transito']){
 const options={query,day:'2026-12-04',limit:20};
 const expected=selectRecords(latest,options);
 const result=await searchPartitions(manifest,read,options);
 assert.equal(result.total,expected.length);
 assert.deepEqual(result.records.map(key),expected.slice(0,20).map(key));
 searches[query||'tutte']=result.total;
}
const dest=resolve(output);
await mkdir(dest,{recursive:false});
try{
 for(const [path,body] of files){const target=join(dest,path);await mkdir(dirname(target),{recursive:true});await writeFile(target,body,{flag:'wx',mode:0o600});}
 await writeFile(join(dest,'manifest.json'),manifestText,{flag:'wx',mode:0o600});
}catch(e){await rm(dest,{recursive:true,force:true});throw e}
console.log('PARTITION_MIGRATION='+JSON.stringify({revisions:manifest.revisionCount,documents:manifest.currentCount,shards:manifest.shards.length,bytes:manifest.shards.reduce((n,s)=>n+s.full.bytes,0),maxShard:Math.max(0,...manifest.shards.map(s=>s.full.bytes)),maxIndex:Math.max(0,...manifest.shards.map(s=>s.index.bytes)),searches,lossless:true}));
