// Optional external browser probe; no production dependency or server import.
// Only the first rendered public result page is examined; coverage is always partial.
import {parseComuneIndex,parseComuneDetail} from '../src/services/ordinances-comune.js';
import {analyzeOrdinance} from '../src/services/ordinances-analysis.js';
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
    records.push({...record,analysis:analyzeOrdinance({...record,pages:[],complete:false}),extraction:'PDF non ancora acquisito'});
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
