// Official office 49535: parse the rendered public table, retaining only verified Venice issuer rows.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {fetchOrdinancePdf} from '../src/services/ordinances-pdf-transport.js';
import {inspectPdf} from './inspect-ordinance-pdf.mjs';
import {buildAcquisitionKnowledge,dueAcquisition,acquisitionCandidates} from '../src/services/ordinances-acquisition-queue.js';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
export const COAST_INDEX='https://www.guardiacostiera.gov.it/portale/ordinanze/elenco?ufficio=49535';
const ORIGIN=new URL(COAST_INDEX).origin;
export function coastIndexScope(url){
 try{const u=new URL(url);return u.origin===ORIGIN&&u.pathname.replace(/\/$/,'')==='/portale/ordinanze/elenco'&&u.searchParams.getAll('ufficio').length===1&&u.searchParams.get('ufficio')==='49535'&&!u.username&&!u.password}catch{return false}
}
export function normalizeCoastLinks(raw){
 const links=new Map();
 for(const a of Array.isArray(raw)?raw.slice(0,500):[]){
  try{
   const u=new URL(a.href,COAST_INDEX);
   if(u.origin!==ORIGIN||u.username||u.password||!u.pathname.startsWith('/portale/'))continue;
   if(!/ordinanz|\.pdf$/i.test(u.pathname))continue;
   // Do not retain potentially transient query tokens or external URLs.
   if([...u.searchParams.keys()].some(k=>!['ufficio','id','pagina','page','anno','numero'].includes(k)))continue;
   u.hash='';
   links.set(u.href,{url:u.href,label:String(a.label??'').replace(/\s+/g,' ').trim().slice(0,220)});
  }catch{}
 }
 return [...links.values()].slice(0,100);
}
// Public table columns observed in the real office-49535 page.
export function parseCoastRows(rows){
 const records=new Map();
 for(const row of Array.isArray(rows)?rows.slice(0,100):[]){
  if(!Array.isArray(row.cells)||row.cells.length!==5)continue;
  const [published,rawNumber,rawTitle,office,kind]=row.cells.map(x=>String(x??'').replace(/\s+/g,' ').trim());
  const m=/^(\d{1,5})\s*\/\s*(20\d{2})$/.exec(rawNumber),d=/^(\d{2})\/(\d{2})\/(20\d{2})$/.exec(published);
  if(!m||!d||!/^capitaneria di porto di venezia\b/i.test(office)||!rawTitle||!kind)continue;
  const date=new Date(Date.UTC(+d[3],+d[2]-1,+d[1]));
  if(date.getUTCMonth()!==+d[2]-1||date.getUTCDate()!==+d[1])continue;
  const number=Number(m[1])+'/'+m[2],id='capitaneria:'+number;
  const title=rawTitle.replace(/\s*-\s*pdf\s*(?:apre il documento in una nuova scheda)?\s*$/i,'').trim();
  if(!title)continue;
  let documentUrl=null;
  for(const a of row.links||[]){
   try{
    const u=new URL(a.href,COAST_INDEX);
    if(u.origin!==ORIGIN||u.username||u.password||u.port)continue;
    if(!/\/documents\/|\/document_library\/|\.pdf$/i.test(u.pathname))continue;
    if([...u.searchParams.keys()].some(k=>!['download','id','fileEntryId','uuid','groupId','version','t'].includes(k)))continue;
    u.hash='';documentUrl=u.href;break;
   }catch{}
  }
  records.set(id,{id,source:'capitaneria',number,title,description:title,url:documentUrl||COAST_INDEX,published,ambito:kind,issuerOffice:office,attachmentStatus:documentUrl?'collegamento ufficiale al documento':'PDF non rilevato: aprire elenco ufficiale',extraction:'metadati indice ufficiale; PDF da consultare',validity:'da verificare'});
 }
 return [...records.values()];
}
async function coastRows(page,previous=null){
 await page.waitForFunction(old=>{
  const table=[...document.querySelectorAll('table')].find(t=>{const h=t.querySelector('thead')?.innerText||'';return h.includes('Numero di ordinanza')&&h.includes('Data di emissione')&&h.includes('Ufficio')});
  if(!table)return false;
  const signature=[...table.querySelectorAll('tbody tr')].filter(r=>r.cells.length===5&&/\b\d{1,5}\s*\/\s*20\d{2}\b/.test(r.cells[1].innerText)).map(r=>r.innerText).join('\n');
  return !!signature&&signature!==old;
 },previous,{timeout:15000});
 return page.evaluate(()=>{
  const t=[...document.querySelectorAll('table')].find(t=>{const h=t.querySelector('thead')?.innerText||'';return h.includes('Numero di ordinanza')&&h.includes('Data di emissione')&&h.includes('Ufficio')});
  const rows=[...t.querySelectorAll('tbody tr')].filter(r=>r.cells.length===5&&/\b\d{1,5}\s*\/\s*20\d{2}\b/.test(r.cells[1].innerText));
  return {signature:rows.map(r=>r.innerText).join('\n'),rows:rows.map(r=>({cells:[...r.cells].map(c=>c.innerText),links:[...r.cells[2].querySelectorAll('a[href]')].map(a=>({href:a.href,label:a.innerText||a.getAttribute('aria-label')||''}))}))};
 });
}
async function nextCoastPage(page){
 const controls=page.locator('a[rel="next"],button,a[aria-label],.pagination a,.pagination button,[role="button"][aria-label]');
 const eligible=[];
 for(let i=0;i<Math.min(await controls.count(),150);i++){
  const item=controls.nth(i);if(!await item.isVisible()||!await item.isEnabled())continue;
  const meta=await item.evaluate(e=>({label:[e.textContent,e.getAttribute('aria-label'),e.getAttribute('title')].filter(Boolean).join(' ').replace(/\s+/g,' ').trim(),rel:e.getAttribute('rel'),href:e.getAttribute('href'),disabled:!!e.closest('[aria-disabled="true"],.disabled,[disabled]')}));
  if(meta.disabled||!(meta.rel==='next'||/^(?:(?:pagina\s+)?(?:successiv[ao]|avanti|next)\s*[»›>]?\s*)+$/i.test(meta.label)||/^go to the next page,\s*\d+$/i.test(meta.label)))continue;
  if(meta.href&&!meta.href.startsWith('#')){try{if(!coastIndexScope(new URL(meta.href,page.url()).href))continue}catch{continue}}
  eligible.push(item);
 }
 if(eligible.length!==1)return false;
 await eligible[0].click({timeout:5000});return true;
}
export async function enrichCoastPdf(records,{limit=6,known={},fetchFn=globalThis.fetch,inspect=inspectPdf}={}){
 const dir=await mkdtemp(join(tmpdir(),'ali-coast-pdf-'));
 let attempted=0,extracted=0;
 try{
  const ordered=dueAcquisition(records,known);
  for(const record of ordered){
   if(attempted>=limit)break;
   if(record.attachmentStatus!=='collegamento ufficiale al documento')continue;
   attempted++;record.textAttemptAt=new Date().toISOString();
   try{
    const path=join(dir,'document.pdf');await writeFile(path,await fetchOrdinancePdf('capitaneria',record.url,{fetchFn}),{mode:0o600});
    const previous=known[record.id]||{};
    Object.assign(record,await inspect(path,{source:'capitaneria',title:record.description},{previousPages:previous.textPages||[],previousSha256:previous.sha256||null}));extracted++;
   }catch{if(!record.textPages?.length){record.extraction='metadati indice ufficiale; PDF non acquisito';record.textStatus='testo non acquisito';}}
  }
 }finally{await rm(dir,{recursive:true,force:true})}
 return {attempted,extracted};
}
export async function collectCoastDiagnostic({browser,maxPages=5,inspectDocuments=false,known={},prior=[],pdfLimit=6}={}){
 if(!browser)throw Error('Browser necessario');
 const ctx=await browser.newContext({acceptDownloads:false,serviceWorkers:'block'});
 try{
  await ctx.route('**/*',route=>{
   try{
    const u=new URL(route.request().url());
    return u.origin===ORIGIN&&['document','script','stylesheet','xhr','fetch'].includes(route.request().resourceType())?route.continue():route.abort();
   }catch{return route.abort()}
  });
  const page=await ctx.newPage();
  const blockedOrigins=new Set(),apiResponses=new Set();
  page.on('requestfailed',req=>{try{const u=new URL(req.url());if(u.origin!==ORIGIN)blockedOrigins.add(u.origin);}catch{}});
  page.on('response',res=>{try{const req=res.request(),u=new URL(res.url());if(['xhr','fetch'].includes(req.resourceType())&&u.origin===ORIGIN)apiResponses.add(req.method()+' '+u.pathname+' '+res.status());}catch{}});
  const response=await page.goto(COAST_INDEX,{waitUntil:'domcontentloaded',timeout:20000});
  if(!response?.ok())throw Error('Indice Capitaneria non disponibile: HTTP '+(response?.status()??'sconosciuto'));
  if(!coastIndexScope(page.url()))throw Error('Filtro ufficio non conservato nel portale');
  await page.waitForFunction(()=>document.querySelector('main')?.innerText?.trim().length>20||document.body?.innerText?.includes('Ordinanze'),null,{timeout:15000});
  // Wait for actual document rows, not just the static page heading.
  try{await page.waitForFunction(()=>[...document.querySelectorAll('main a[href], main tr')].some(e=>/\b\d{1,5}\s*\/\s*20\d{2}\b/.test(e.innerText||'')),null,{timeout:10000})}catch{}
  const data=await page.evaluate(()=>{
   const root=document.querySelector('main')||document.body;
   return {title:document.title,headings:[...root.querySelectorAll('h1,h2,h3')].slice(0,30).map(e=>e.innerText.trim().slice(0,180)),
    columns:[...root.querySelectorAll('table thead')].slice(0,10).map(e=>e.innerText.trim().slice(0,350)),
    links:[...root.querySelectorAll('a[href]')].slice(0,500).map(e=>({href:e.href,label:e.innerText||e.getAttribute('aria-label')||''})),
    officeText:/\bvenezia\b/i.test(root.innerText||''),scripts:[...document.scripts].filter(s=>s.src).map(s=>new URL(s.src).origin).slice(0,40),tableRows:[...root.querySelectorAll('table tbody tr')].slice(0,10).map(e=>e.innerText.trim().slice(0,300))};
  });
  const links=normalizeCoastLinks(data.links),records=new Map(),seen=new Set();
  let pagesRead=0,paginationStatus='limite pagine raggiunto';
  try{
   let batch=await coastRows(page);
   for(let i=0;i<Math.min(10,Math.max(1,maxPages));i++){
    if(!coastIndexScope(page.url())||seen.has(batch.signature)){paginationStatus='ufficio o pagina non verificati';break}
    seen.add(batch.signature);pagesRead++;
    for(const r of parseCoastRows(batch.rows))if(records.size<100)records.set(r.id,r);
    if(i+1>=maxPages||records.size>=100)break;
    if(!await nextCoastPage(page)){paginationStatus='controllo successivo non identificato o non disponibile';break}
    batch=await coastRows(page,batch.signature);
   }
  }catch{paginationStatus='pagina o righe non verificate'}
  const paginationControls=await page.evaluate(()=>[...document.querySelectorAll('button,a[aria-label],[role="button"],.pagination a')].filter(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0).map(e=>({label:[e.innerText,e.getAttribute('aria-label'),e.getAttribute('title')].filter(Boolean).join(' ').replace(/\s+/g,' ').slice(0,160),className:typeof e.className==='string'?e.className.slice(0,160):'',disabled:e.disabled||e.getAttribute('aria-disabled')==='true'})).filter(e=>/pagin|next|avanti|successiv|precedent|^\s*\d+\s*$|[»›]/i.test(e.label+' '+e.className)).slice(0,50));
  const candidates=records.size?acquisitionCandidates([...records.values()],prior,'capitaneria'):[];
  const pdfCheck=inspectDocuments?await enrichCoastPdf(candidates,{known,limit:pdfLimit}):null;
  const historical=candidates.filter(r=>r.archiveOnly&&r.textAttemptAt);
  return {pdfCheck,paginationControls,source:'capitaneria',checkedAt:new Date().toISOString(),partial:true,diagnosticOnly:!records.size,office:'49535',title:data.title.slice(0,180),headings:data.headings,columns:data.columns,officeText:data.officeText,links,scriptOrigins:[...new Set(data.scripts)],blockedOrigins:[...blockedOrigins],apiResponses:[...apiResponses].slice(0,40),tableRows:data.tableRows,processed:records.size,candidates:records.size,pagesRead,paginationStatus,records:[...records.values(),...historical]};
 }finally{await ctx.close()}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 let browser;
 try{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
  browser=await chromium.launch({headless:true,...(process.env.ORDINANCES_BROWSER_CHANNEL?{channel:process.env.ORDINANCES_BROWSER_CHANNEL}:{})});
  let known={};const prior=[];
  if(process.env.ORDINANCES_PRIOR_ARCHIVE){
   const old=JSON.parse(await readFile(process.env.ORDINANCES_PRIOR_ARCHIVE,'utf8'));
   for(const r of old.records||[])if(r.source==='capitaneria')prior.push(r);
   known=buildAcquisitionKnowledge(prior,'capitaneria');
  }
  const inspectDocuments=process.env.ORDINANCES_INSPECT_PDF==='1';
  const pdfLimit=Math.min(16,Math.max(1,Number(process.env.ORDINANCES_COAST_LIMIT)||6));
  let result;
  try{result=await collectCoastDiagnostic({browser,inspectDocuments,known,prior,pdfLimit})}
  catch(e){if(!inspectDocuments||!prior.length)throw e;result={source:'capitaneria',checkedAt:new Date().toISOString(),partial:true,diagnosticOnly:true,records:[],processed:0,candidates:0,paginationStatus:'indice non disponibile'}}
  if(!result.records?.length&&inspectDocuments&&prior.length){
   // The direct PDF URLs were discovered in earlier official index acquisitions.
   // Their retrieval does not establish that the current index is reachable.
   const candidates=acquisitionCandidates([],prior,'capitaneria');
   const pdfCheck=await enrichCoastPdf(candidates,{known,limit:pdfLimit});
   const records=candidates.filter(r=>r.textAttemptAt&&r.textAttemptAt!==known[r.id]?.attempt);
   if(records.length)result={...result,mode:'enrichment',diagnosticOnly:false,indexUnavailable:true,pdfCheck,records,processed:records.length,candidates:records.length};
  }
  console.log(JSON.stringify(result,null,2));
 }catch(e){console.error('Diagnostica Capitaneria non riuscita:',e.message);process.exitCode=1}
 finally{await browser?.close()}
}
