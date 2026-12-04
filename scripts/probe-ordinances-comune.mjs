// Optional external browser probe; no production dependency or server import.
// Only the first rendered public result page is examined; coverage is always partial.
import {parseComuneIndex,parseComuneDetail} from '../src/services/ordinances-comune.js';
import {analyzeOrdinance} from '../src/services/ordinances-analysis.js';
import {fetchOrdinancePdf} from '../src/services/ordinances-pdf-transport.js';
import {inspectPdf} from './inspect-ordinance-pdf.mjs';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
export async function inspectComuneAttachments(record,{fetchFn=globalThis.fetch,inspect=inspectPdf}={}){
 const base={...record,analysis:analyzeOrdinance({...record,pages:[],complete:false}),extraction:'PDF non ancora acquisito'};
 if(!record.attachments?.length)return [base];
 const dir=await mkdtemp(join(tmpdir(),'ali-comune-pdf-'));
 try{
  const results=[];
  for(const attachment of record.attachments.slice(0,5)){
   const id=record.id+':'+createHash('sha256').update(attachment.url).digest('hex').slice(0,24);
   const item={...base,id,description:record.title+' · '+attachment.label};
   try{
    const path=join(dir,'attachment.pdf');await writeFile(path,await fetchOrdinancePdf('comune',attachment.url,{fetchFn}),{mode:0o600});
    results.push({...item,...await inspect(path,{source:'comune',title:record.title,ambito:record.ambito,luogo:record.luogo})});
   }catch{results.push({...item,extraction:'allegato non disponibile'})}
  }
  if(record.attachments.length>5)results.push({...base,extraction:'altri allegati non acquisiti'});
  return results;
 }finally{await rm(dir,{recursive:true,force:true})}
}
const INDEX='https://www.comune.venezia.it/it/ordinanze?field_ambito_value%5B%5D=Traffico+acqueo&field_titolo_ordinanza_value=&title_field_value=';
const ORIGIN=new URL(INDEX).origin;
export async function collectComuneOffline({browser,limit=10}={}){
 if(!browser||!Number.isInteger(limit)||limit<1||limit>20)throw Error('Parametri non validi');
 const context=await browser.newContext({acceptDownloads:false,serviceWorkers:'block'});
 try{
  // Restrict all network activity to the official public domain.
  await context.route('**/*',route=>{
   try{
    const url=new URL(route.request().url());
    return url.origin===ORIGIN&&['document','script','stylesheet','xhr','fetch'].includes(route.request().resourceType())?route.continue():route.abort();
   }catch{return route.abort()}
  });
  const page=await context.newPage();
  const response=await page.goto(INDEX,{waitUntil:'domcontentloaded',timeout:15000});
  if(!response?.ok()||new URL(page.url()).origin!==ORIGIN)throw Error('Indice comunale non accessibile');
  await page.waitForFunction(()=>[...document.querySelectorAll('table')].some(table=>{
   const rows=[...table.querySelectorAll('tr')];
   return rows.some(r=>r.textContent.includes('ID Pratica')&&r.textContent.includes('Numero Repertorio'))&&rows.some(r=>[...r.cells].some(c=>/^\d{4,12}$/.test(c.textContent.trim())));
  }),null,{timeout:15000});
  const candidates=parseComuneIndex(await page.content());
  const records=[],failed=[];
  for(const candidate of candidates.records.slice(0,limit)){
   try{
    const response=await page.goto(candidate.url,{waitUntil:'domcontentloaded',timeout:12000});
    if(!response?.ok()||new URL(page.url()).origin!==ORIGIN)throw Error('Scheda non disponibile');
    await page.waitForFunction(()=>document.body.innerText.includes('Numero Repertorio')&&document.body.innerText.includes('Data Repertorio'),null,{timeout:8000});
    const record=parseComuneDetail(await page.content(),candidate.practiceId);
    records.push(...await inspectComuneAttachments(record));
   }catch{failed.push({practiceId:candidate.practiceId,status:'scheda non acquisita'})}
  }
  return {source:'comune',checkedAt:new Date().toISOString(),partial:true,rowsFound:candidates.rowsFound,candidates:candidates.records.length,processed:records.length,failed,records};
 }finally{await context.close()}
}
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 let browser;
 try{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
  browser=await chromium.launch({headless:true});
  console.log(JSON.stringify(await collectComuneOffline({browser}),null,2));
 }catch(e){console.error('Acquisizione comunale non riuscita:',e.message);process.exitCode=1}
 finally{await browser?.close()}
}
