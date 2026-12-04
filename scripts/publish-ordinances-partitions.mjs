// Update a migrated v2 directory. Immutable blobs are written first and the
// manifest is renamed last. No mutation of the legacy JSON or user database.
import {readFile,mkdir,writeFile,rename,rm,open} from 'node:fs/promises';
import {resolve,dirname,join} from 'node:path';
import {validateManifest,MANIFEST_MAX,SHARD_MAX} from '../src/services/ordinances-partitions.js';
import {readPartitionedRecords,mergePartitionedBatches} from '../src/services/ordinances-partition-publisher.js';
const [directory,...inputs]=process.argv.slice(2);
if(!directory||!inputs.length||inputs.length>4)throw Error('Uso: node scripts/publish-ordinances-partitions.mjs directory-v2 lotti.json');
const root=resolve(directory),target=join(root,'manifest.json'),lockPath=join(root,'.publish.lock'),temp=join(root,'manifest.json.tmp');
const lock=await open(lockPath,'wx',0o600);
try{
 const original=await readFile(target,'utf8');
 if(Buffer.byteLength(original)>MANIFEST_MAX)throw Error('Manifest troppo grande');
 const manifest=validateManifest(JSON.parse(original));
 const rows=await readPartitionedRecords(manifest,async p=>{
  const data=await readFile(join(root,p),'utf8');if(Buffer.byteLength(data)>SHARD_MAX)throw Error('Blocco troppo grande');return data;
 });
 const batches=[];
 for(const input of inputs){
  try{const data=await readFile(input,'utf8');if(Buffer.byteLength(data)>8*1024*1024)throw Error('Lotto troppo grande');batches.push(JSON.parse(data));}
  catch(e){console.warn('Lotto non leggibile: '+String(e.message||e));}
 }
 const result=mergePartitionedBatches({records:rows,checks:manifest.checks},batches);
 let written=0;
 for(const [path,body] of result.files){
  const file=join(root,path);await mkdir(dirname(file),{recursive:true});
  try{await writeFile(file,body,{flag:'wx',mode:0o600});written++;}
  catch(e){if(e.code!=='EEXIST')throw e;if(await readFile(file,'utf8')!==body)throw Error('Blocco immutabile incoerente');}
 }
 // Ensure the newly published manifest can be read from disk, including all
 // unchanged partitions, before switching the pointer.
 await readPartitionedRecords(result.manifest,p=>readFile(join(root,p),'utf8'));
 await writeFile(temp,result.manifestText,{flag:'wx',mode:0o600});await rename(temp,target);
 console.log('PARTITION_PUBLISH='+JSON.stringify({accepted:result.accepted,rejected:result.rejected,revisions:result.manifest.revisionCount,documents:result.manifest.currentCount,shards:result.manifest.shards.length,newFiles:written}));
}finally{await rm(temp,{force:true});await lock.close();await rm(lockPath,{force:true});}
