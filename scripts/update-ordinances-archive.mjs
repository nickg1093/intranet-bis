// Run by a single offline publisher, never by Express or from user input.
// The destination is an explicitly selected public-data artifact, not SQLite.
import {readArchive,mergeArchive,emptyArchive} from '../src/services/ordinances-archive.js';
import {writeFile,rename,rm,open} from 'node:fs/promises';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {collectLagunaOffline} from './probe-ordinances-laguna.mjs';
const arg=process.argv[2],source=process.argv[3]||'laguna';
if(!arg||!['laguna','comune'].includes(source)){console.error('Uso: node scripts/update-ordinances-archive.mjs /percorso/ordinances.json [laguna|comune]');process.exitCode=2}
else{
 const file=resolve(arg),temp=file+'.'+randomUUID()+'.tmp',lock=file+'.lock';
 let lease;
 try{
  lease=await open(lock,'wx',0o600);
  let previous;try{previous=await readArchive(file)}catch(e){if(e.code!=='ENOENT')throw e;previous=emptyArchive()}
  let batch;
  if(source==='laguna')batch=await collectLagunaOffline();
  else{
   const {collectComuneOffline}=await import('./probe-ordinances-comune.mjs');
   const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
   const browser=await chromium.launch({headless:true});
   const known={};
   for(const r of previous.records.filter(r=>r.source==='comune')){
    const id=/^comune:(\d+)(?::|$)/.exec(r.id)?.[1];
    if(id&&r.lastSeen&&(!known[id]||known[id]<r.lastSeen))known[id]=r.lastSeen;
   }
   try{batch=await collectComuneOffline({browser,known})}finally{await browser.close()}
  }
  const next=mergeArchive(previous,batch);
  await writeFile(temp,JSON.stringify(next),{flag:'wx',mode:0o600});
  await rename(temp,file);
  console.log(JSON.stringify({source:batch.source,processed:batch.processed,archived:next.records.length,partial:true}));
 }catch(e){console.error('Archivio non aggiornato:',e.message);process.exitCode=1}
 finally{
  await rm(temp,{force:true});
  if(lease){await lease.close();await rm(lock,{force:true})}
 }
}
