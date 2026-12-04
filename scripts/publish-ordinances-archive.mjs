// Merge verified public source batches into a separate durable archive.
// CLI paths are fixed by the publisher workflow; no external URLs or personal data.
import {readArchive,mergeArchive,emptyArchive} from '../src/services/ordinances-archive.js';
import {readFile,writeFile,rename,rm} from 'node:fs/promises';
import {resolve} from 'node:path';
const [destination,...inputs]=process.argv.slice(2);
if(!destination||!inputs.length||inputs.length>4)throw Error('Specificare archivio e lotti pubblici');
const file=resolve(destination),temp=file+'.tmp';
let archive;
try{archive=await readArchive(file)}catch(e){if(e.code!=='ENOENT')throw e;archive=emptyArchive()}
let success=0;
const rejected=[];
for(const input of inputs){
 try{
  const raw=await readFile(input,'utf8');
  if(Buffer.byteLength(raw)>8*1024*1024)throw Error('Lotto troppo grande');
  const batch=JSON.parse(raw);
  if(!['laguna','comune','capitaneria'].includes(batch.source)||batch.partial!==true||batch.diagnosticOnly||!Array.isArray(batch.records)||!batch.records.length)throw Error('Lotto non verificato');
  archive=mergeArchive(archive,batch);success++;
 }catch(e){rejected.push({file:input.split(/[\\/]/).at(-1),reason:e.message});}
}
for(const r of rejected)console.warn('Lotto non pubblicato: '+r.file+' · '+r.reason);
if(!success)throw Error('Nessuna fonte acquisita');
try{await writeFile(temp,JSON.stringify(archive)+'\n',{flag:'wx',mode:0o600});await rename(temp,file)}finally{await rm(temp,{force:true})}
console.log(JSON.stringify({sources:success,rejected,records:archive.records.length,checks:archive.checks}));
