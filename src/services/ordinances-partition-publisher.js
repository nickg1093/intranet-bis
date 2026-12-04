// Publisher-side merge for the partitioned archive. The legacy 8 MiB/2000
// cap is applied only to the revisions of an individual ID, not to the archive.
import {mergeArchive} from './ordinances-archive.js';
import {buildPartitionedArchive,decodePartition,validateManifest} from './ordinances-partitions.js';
const key=r=>JSON.stringify([r.id,r.sha256||'']);
const SOURCES=new Set(['comune','capitaneria','laguna','provveditorato']);
export async function readPartitionedRecords(manifest,read){
 validateManifest(manifest);
 const rows=[],seen=new Set(),current=new Set();
 for(const shard of manifest.shards){
  const entries=decodePartition(await read(shard.full.path),shard);
  const index=decodePartition(await read(shard.index.path),shard,{metadataOnly:true});
  for(let i=0;i<entries.length;i++){
   const e=entries[i],k=key(e.record),m=index[i];
   if(key(m.record)!==k||m.current!==e.current)throw Error('Indice e testo non coerenti');
   if(seen.has(k)||e.current&&current.has(e.record.id))throw Error('Revisione o documento corrente duplicato');
   seen.add(k);if(e.current)current.add(e.record.id);rows.push(e.record);
  }
 }
 if(rows.length!==manifest.revisionCount||current.size!==manifest.currentCount||current.size!==new Set(rows.map(r=>r.id)).size)throw Error('Copertura archivio non coerente');
 return rows;
}
export function mergePartitionedBatches(previous,batches){
 if(!previous||!Array.isArray(previous.records)||!Array.isArray(batches)||!batches.length||batches.length>4)throw Error('Aggiornamento non valido');
 let records=new Map();
 for(const r of previous.records){
  const versions=records.get(r.id)||[];
  if(versions.some(v=>key(v)===key(r)))throw Error('Revisione duplicata');
  versions.push(r);records.set(r.id,versions);
 }
 let checks=previous.checks||{},accepted=0;
 const rejected=[];
 for(const batch of batches){
  try{
   if(!SOURCES.has(batch?.source)||batch.partial!==true||batch.diagnosticOnly||!Array.isArray(batch.records)||!batch.records.length||batch.records.length>140)throw Error('Lotto non verificato');
   const groups=new Map();
   for(const r of batch.records){
    if(r.source!==batch.source||typeof r.id!=='string'||!r.id.startsWith(batch.source+':'))throw Error('Ente non coerente');
    if(!groups.has(r.id))groups.set(r.id,[]);
    groups.get(r.id).push(r);
   }
   const replacements=new Map();
   for(const [id,items] of groups){
    let versions=records.get(id)||[];
    // Each legacy merge works on just one document and its revisions.
    // Use mode=enrichment for historical-only observations, also before
    // PR16 is integrated; they must never update index observation dates.
    for(const item of items){
     const result=mergeArchive({version:1,records:versions,checks:{}},{...batch,mode:batch.mode==='enrichment'||item.archiveOnly?'enrichment':undefined,records:[item]});
     versions=result.records;
    }
    replacements.set(id,versions);
   }
   // Validate timestamp and normalize source checks using the existing schema.
   const checked=mergeArchive({version:1,records:[],checks},{...batch,records:[]});
   let nextChecks=checked.checks;
   const observed=batch.mode==='enrichment'?[]:batch.records.filter(r=>!r.archiveOnly);
   if(!observed.length)nextChecks=checks;
   else if(!checks[batch.source]||checks[batch.source].checkedAt<=batch.checkedAt){
    nextChecks={...nextChecks,[batch.source]:{...nextChecks[batch.source],processed:observed.length,failed:Array.isArray(batch.failed)?batch.failed.length:observed.filter(r=>['non disponibile','allegato non disponibile'].includes(r.extraction)).length}};
   }
   // Commit only after every item in the source batch was validated.
   for(const [id,versions] of replacements)records.set(id,versions);
   checks=nextChecks;accepted++;
  }catch(e){rejected.push({source:batch?.source||'ignota',reason:String(e.message||e)});}
 }
 if(!accepted)throw Error('Nessuna fonte acquisita: '+rejected.map(r=>r.source+' '+r.reason).join('; '));
 const rows=[...records.values()].flat();
 return {...buildPartitionedArchive(rows,{checks}),accepted,rejected};
}
