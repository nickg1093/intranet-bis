// Experimental offline probe, not a server job. Writes JSON to stdout.
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {limitedHtml,parseLaguna} from '../src/services/ordinances.service.js';
import {inspectPdf} from './inspect-ordinance-pdf.mjs';
const MAX=8*1024*1024;
async function downloadPdf(url,fetchFn){
 const u=new URL(url);
 if(u.origin!=='https://www.autoritalaguna.it'||u.username||u.password||!/^\/wp-content\/uploads\/[^?#]+\.pdf$/i.test(u.pathname))throw Error('URL PDF non consentito');
 const res=await fetchFn(u.href,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/pdf'}});
 if(!res.ok||!res.body)throw Error('PDF non disponibile');
 if(Number(res.headers.get('content-length'))>MAX){await res.body.cancel();throw Error('PDF troppo grande')}
 const reader=res.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX)throw Error('PDF troppo grande');chunks.push(value)}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const bytes=Buffer.concat(chunks);if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Allegato non PDF');
 return bytes;
}
export async function collectLagunaOffline({fetchFn=globalThis.fetch,limit=10,inspect=inspectPdf}={}){
 if(!Number.isInteger(limit)||limit<1||limit>20)throw Error('Limite non valido');
 const candidates=parseLaguna(await limitedHtml(fetchFn),{includeCandidates:true});
 const records=[],dir=await mkdtemp(join(tmpdir(),'ali-ordinances-batch-'));
 try{
  for(const record of candidates.slice(0,limit)){
   try{
    const path=join(dir,'document.pdf');await writeFile(path,await downloadPdf(record.url,fetchFn),{mode:0o600});
    const result=await inspect(path,{source:'laguna',title:record.description});
    records.push({...record,...result});
   }catch{records.push({...record,extraction:'non disponibile',validity:'da verificare'})}
  }
 }finally{await rm(dir,{recursive:true,force:true})}
 return {source:'laguna',checkedAt:new Date().toISOString(),partial:true,candidates:candidates.length,processed:records.length,records};
}
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{console.log(JSON.stringify(await collectLagunaOffline(),null,2))}
 catch(e){console.error('Acquisizione non riuscita:',e.message);process.exitCode=1}
}
