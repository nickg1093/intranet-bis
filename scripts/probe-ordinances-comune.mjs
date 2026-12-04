// Optional external browser probe; no production dependency or server import.
// Bounded pagination via actual visible public controls; coverage is always partial.
import {parseComuneIndex,parseComuneDetail} from '../src/services/ordinances-comune.js';
import {analyzeOrdinance} from '../src/services/ordinances-analysis.js';
import {buildAcquisitionKnowledge,dueAcquisition,acquisitionCandidates} from '../src/services/ordinances-acquisition-queue.js';
import {fetchOrdinancePdf} from '../src/services/ordinances-pdf-transport.js';
import {inspectPdf} from './inspect-ordinance-pdf.mjs';
import {mkdtemp,writeFile,rm,readFile} from 'node:fs/promises';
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
// The actual public detail pages expose a.download-link with javascript:void(0).
// The browser performs the normal public download; never synthesize an attachment endpoint.
// Capture the response to the actual visible download control, including inline PDF
// responses which Chromium does not necessarily emit as a Download event.
export async function inspectPublicComuneDownloads(page,record,{inspect=inspectPdf,maxAttachments=5,previousPages=[]}={}){
 const names=[...new Set(record.attachmentNames||[])];
 const results=[],failed=[],downloadDiagnostics=[];
 const dir=await mkdtemp(join(tmpdir(),'ali-comune-download-'));
 try{
 for(const name of names.slice(0,maxAttachments)){
  let download,listener,downloadListener,stop,requestListener,failedListener,errorListener,popupListener;
  const trace=[],requests=[],errors=[],popups=[];
  const context=page.context();
  try{
   const links=page.locator('a.download-link').filter({hasText:name});
   const exact=[];
   for(let i=0;i<Math.min(await links.count(),20);i++){const link=links.nth(i);if((await link.innerText()).trim()===name&&await link.isVisible())exact.push(link);}
   if(exact.length!==1)throw Error('Controllo download non univoco: '+exact.length);
   const summarize=req=>{try{const u=new URL(req.url());return {origin:u.origin,path:u.pathname.replace(/[a-f0-9]{32,}/ig,'[id]').slice(0,200),method:req.method(),resource:req.resourceType()}}catch{return {origin:'non URL'}}};
   requestListener=req=>{if(requests.length<40)requests.push(summarize(req));};
   failedListener=req=>{if(errors.length<20)errors.push({...summarize(req),error:String(req.failure()?.errorText||'errore').slice(0,100)});};
   errorListener=e=>{if(errors.length<20)errors.push({error:String(e.message||e).replace(/https?:\/\/\S+/g,'[URL]').slice(0,200)});};
   popupListener=p=>{try{const u=new URL(p.url());popups.push({origin:u.origin,path:u.pathname.slice(0,100)});}catch{}};
   context.on('request',requestListener);context.on('requestfailed',failedListener);page.on('pageerror',errorListener);page.on('popup',popupListener);
   const payload=new Promise(resolve=>{
    stop=()=>resolve(null);
    downloadListener=d=>{download=d;resolve({download:d})};
    listener=res=>{
     try{
      const u=new URL(res.url()),req=res.request(),headers=res.headers(),type=headers['content-type']||'',size=Number(headers['content-length']||0);
      if(!['https://www.comune.venezia.it','https://gwapi.sad.ve.it'].includes(u.origin))return;
      if(!['xhr','fetch','document','other'].includes(req.resourceType()))return;
      if(trace.length<30)trace.push({origin:u.origin,path:u.pathname.replace(/[a-f0-9]{32,}/ig,'[id]').slice(0,200),status:res.status(),type:type.slice(0,100),resource:req.resourceType()});
      if(!res.ok()||size>12*1024*1024||!/(?:pdf|octet-stream|json)/i.test(type))return;
      // Only accept a real PDF signature. JSON envelope shape is not assumed.
      const task=res.body().then(bytes=>{
       if(bytes.length<=8*1024*1024&&bytes.subarray(0,5).toString()==='%PDF-')resolve({bytes});
      }).catch(()=>{});
      void task;
     }catch{}
    };
    page.on('download',downloadListener);context.on('response',listener);
   });
   const timer=setTimeout(()=>stop?.(),14000);
   let item;
   try{await exact[0].click({timeout:5000});item=await payload;}finally{clearTimeout(timer)}
   if(!item)throw Error('Nessun PDF o evento download ricevuto');
   let file;
   if(item.download){file=await item.download.path();if(!file)throw Error('Download non disponibile');}
   else{file=join(dir,'attachment.pdf');await writeFile(file,item.bytes,{mode:0o600});}
   const previous=previousPages.filter(p=>p.attachment===name&&p.pdfSha256);
   const result=await inspect(file,{source:'comune',title:record.title,ambito:record.ambito,luogo:record.luogo},{previousPages:previous,previousSha256:previous[0]?.pdfSha256||null});
   results.push({...result,attachment:name});
   downloadDiagnostics.push({attachment:name,outcome:'acquisito',transport:item.download?'download':'risposta PDF',trace,requests,errors,popups});
  }catch(e){failed.push(name);downloadDiagnostics.push({attachment:name,outcome:'non acquisito',reason:String(e.message||e).split('\n')[0].slice(0,250),trace,requests,errors,popups});}
  finally{if(listener)context.off('response',listener);if(downloadListener)page.off('download',downloadListener);if(requestListener)context.off('request',requestListener);if(failedListener)context.off('requestfailed',failedListener);if(errorListener)page.off('pageerror',errorListener);if(popupListener)page.off('popup',popupListener);stop?.();await download?.delete().catch(()=>{});}
 }
 }finally{await rm(dir,{recursive:true,force:true})}
 return {...combineComuneText(record,results,{failed,expected:names.length}),downloadDiagnostics};
}
export function combineComuneText(record,results,{failed=[],expected=results.length}={}){
 const textAttemptAt=new Date().toISOString();
 if(!results.length)return {...record,textAttemptAt,extraction:'scheda ufficiale acquisita; PDF non acquisito',textStatus:'testo non acquisito'};
 const a=record.analysis||analyzeOrdinance({...record,pages:[],complete:false});
 const analyses=results.map(r=>r.analysis||{});
 const merge=(key,cap)=>analyses.flatMap((x,i)=>(x[key]||[]).map(e=>({...e,attachment:results[i].attachment}))).slice(0,cap);
 const operativePeriods=[...new Map(analyses.flatMap(x=>x.operativePeriods||[]).map(p=>[p.start+'/'+p.end,p])).values()];
 let remaining=160000;
 const allPages=results.flatMap(r=>(r.textPages||[]).map(p=>({...p,attachment:r.attachment})));
 const textPages=allPages.slice(0,100).map(p=>{const text=p.text.slice(0,remaining);remaining-=text.length;return {...p,text,truncated:p.truncated||text.length<p.text.length}});
 const complete=results.length===expected&&!failed.length&&results.every(r=>r.textStatus==='testo indicizzato')&&allPages.length===textPages.length&&textPages.every(p=>!p.truncated);
 const sha256=createHash('sha256').update(results.map(r=>r.sha256).join('|')).digest('hex');
 return {...record,sha256,pageCount:Math.min(100,results.reduce((n,r)=>n+(r.pageCount||0),0)),textPages,textStatus:complete?'testo indicizzato':'testo parziale o scansione',textCheckedAt:textAttemptAt,textAttemptAt,
  extraction:complete?'testo degli allegati indicizzato':'testo allegati acquisito parzialmente',attachmentStatus:results.length+' / '+expected+' PDF acquisiti',
  analysis:{...a,explicit:analyses.some(x=>x.explicit)||a.explicit,relevance:analyses.some(x=>x.explicit)?'riferimento alla linea':a.relevance,
   zones:[...new Set([...a.zones||[],...analyses.flatMap(x=>x.zones||[])])],
   operativePeriods,periods:operativePeriods,dateStatus:operativePeriods.length?'periodi dal testo operativo':a.dateStatus,openEnded:analyses.some(x=>x.openEnded)||a.openEnded,
   dateEvidence:merge('dateEvidence',40),commencementEvidence:merge('commencementEvidence',10),evidence:merge('evidence',12),hours:merge('hours',20),references:merge('references',30)}};
}
const INDEX='https://www.comune.venezia.it/ordinanze';
const ORIGIN=new URL(INDEX).origin;
export function comuneRequestAllowed(raw,type,method='GET'){
 try{
  const u=new URL(raw);
  if(u.protocol!=='https:'||u.username||u.password||u.port)return false;
  if(u.origin===ORIGIN)return ['GET','HEAD','POST','OPTIONS'].includes(method)&&['document','script','stylesheet','xhr','fetch'].includes(type);
  if(u.origin==='https://gwapi.sad.ve.it'){
   if(method==='GET'&&/^\/ve\/ordinanze\/1\.0\.0\/download\/\d{1,12}$/.test(u.pathname)&&['document','other','xhr','fetch'].includes(type))return true;
   return ['GET','POST','OPTIONS'].includes(method)&&['xhr','fetch'].includes(type);
  }
  return ['https://cdn.datatables.net','https://unpkg.com'].includes(u.origin)&&method==='GET'&&['script','stylesheet'].includes(type);
 }catch{return false}
}
// Wait for a populated index and verify that a next-page action changes its rows.
async function waitIndex(page,previous=null){
 await page.waitForFunction(old=>{
  const table=[...document.querySelectorAll('table')].find(t=>t.innerText.includes('ID Pratica')&&t.innerText.includes('Numero Repertorio'));
  if(!table)return false;
  const rows=[...table.querySelectorAll('tr')].filter(r=>[...r.cells].some(c=>/^\d{4,12}$/.test(c.textContent.trim())));
  const signature=rows.map(r=>r.innerText).join('\n');
  return !!signature&&signature!==old;
 },previous,{timeout:15000});
 return page.evaluate(()=>{
  const t=[...document.querySelectorAll('table')].find(t=>t.innerText.includes('ID Pratica')&&t.innerText.includes('Numero Repertorio'));
  return [...t.querySelectorAll('tr')].filter(r=>[...r.cells].some(c=>/^\d{4,12}$/.test(c.textContent.trim()))).map(r=>r.innerText).join('\n');
 });
}
async function nextPage(page){
 const controls=page.locator('a[rel="next"], .dataTables_paginate .next, .dt-paging .next, .pagination a, .pagination button, .pager a, .pager button');
 const eligible=[];
 for(let i=0;i<Math.min(await controls.count(),60);i++){
  const item=controls.nth(i);
  if(!await item.isVisible()||!await item.isEnabled())continue;
  const meta=await item.evaluate(e=>({label:[e.textContent,e.getAttribute('aria-label'),e.getAttribute('title')].filter(Boolean).join(' '),rel:e.getAttribute('rel'),href:e.getAttribute('href'),disabled:!!e.closest('[aria-disabled="true"],.disabled,[disabled]')}));
  if(meta.disabled||!(meta.rel==='next'||/^(?:\s*(?:pagina\s+)?(?:successiv[ao]|avanti|next)\s*[»›>]?\s*)+$/i.test(meta.label.trim())))continue;
  if(meta.href&&!meta.href.startsWith('#')){
   const u=new URL(meta.href,page.url());
   if(u.origin!==ORIGIN||!['/it/ordinanze','/ordinanze'].includes(u.pathname))continue;
  }
  eligible.push(item);
 }
 if(eligible.length!==1)return false;
 await eligible[0].click({timeout:5000});
 return true;
}
export function prioritizeComuneCandidates(candidates,known={}){
 return [...candidates].sort((a,b)=>{const aTime=Object.hasOwn(known,a.practiceId)?Date.parse(known[a.practiceId]):0,bTime=Object.hasOwn(known,b.practiceId)?Date.parse(known[b.practiceId]):0;return (aTime||0)-(bTime||0)});
}
// Select only options actually present in the official page, never guess form parameter values.
async function applyComuneFilters(page){
 const statuses={};
 for(const [field,label] of [['ambito','Traffico acqueo']]){
  try{
   await page.waitForFunction(target=>[...document.querySelectorAll('select option')].some(o=>o.label.trim().toLowerCase()===target.toLowerCase()),label,{timeout:12000});
   const matches=await page.locator('select').evaluateAll((nodes,target)=>{
    const norm=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').trim().toLowerCase();
    return nodes.flatMap((select,index)=>[...select.options].filter(o=>norm(o.label)===norm(target)&&!o.disabled&&!select.disabled).map(o=>({index,value:o.value})));
   },label);
   if(matches.length!==1){statuses[field]='opzione non identificata';continue}
   const select=page.locator('select').nth(matches[0].index);
   await select.selectOption({value:matches[0].value},{timeout:5000});
   statuses[field]=await select.inputValue()===matches[0].value?'selezionato':'non confermato';
  }catch{statuses[field]='selezione non verificata'}
 }
 return statuses;
}
export async function collectComuneOffline({browser,limit=10,maxPages=5,known={},prior=[],indexOnly=false,inspectDocuments=false,deadlineMs=165000}={}){
 if(!browser||!Number.isInteger(limit)||limit<1||limit>32||!Number.isInteger(maxPages)||maxPages<1||maxPages>5)throw Error('Parametri non validi');
 const context=await browser.newContext({acceptDownloads:inspectDocuments,serviceWorkers:'block'});
 try{
  // Allow the public portal dependencies observed in its actual network trace.
  await context.route('**/*',route=>{
   try{
    const req=route.request();return comuneRequestAllowed(req.url(),req.resourceType(),req.method())?route.continue():route.abort();
   }catch{return route.abort()}
  });
  const page=await context.newPage();
  const blockedOrigins=new Set(),failedRequests=new Set();
  page.on('requestfailed',req=>{try{const u=new URL(req.url());if(u.origin!==ORIGIN)blockedOrigins.add(u.origin);else if(['xhr','fetch','script'].includes(req.resourceType()))failedRequests.add(req.resourceType()+': '+(req.failure()?.errorText||'errore'));}catch{}});
  const response=await page.goto(INDEX,{waitUntil:'domcontentloaded',timeout:15000});
  if(!response?.ok()||new URL(page.url()).origin!==ORIGIN)throw Error('Indice comunale non accessibile');
  const filterStatus=await applyComuneFilters(page);
  let signature;
  try{signature=await waitIndex(page)}catch{
   const diagnostic=await page.evaluate(()=>({title:document.title,tableHeaders:[...document.querySelectorAll('table thead')].slice(0,5).map(e=>e.innerText.slice(0,250)),scripts:[...document.scripts].filter(s=>s.src).map(s=>{try{return new URL(s.src).origin}catch{return ''}}).filter(Boolean).slice(0,50),options:[...document.querySelectorAll('select')].slice(0,10).map(s=>[...s.options].map(o=>o.label.slice(0,100)).slice(0,40))}));
   console.error('Diagnostica indice comunale:',JSON.stringify({filterStatus,...diagnostic,blockedOrigins:[...blockedOrigins],failedRequests:[...failedRequests]}));
   throw Error('Tabella ordinanze non caricata');
  }
  const discovered=new Map(),seenPages=new Set();
  let rowsFound=0,unknown=0,pagesRead=0,paginationStatus='limite pagine raggiunto';
  for(let i=0;i<maxPages;i++){
   if(seenPages.has(signature)){paginationStatus='pagina ripetuta';break}
   seenPages.add(signature);
   const parsed=parseComuneIndex(await page.content());
   pagesRead++;rowsFound+=parsed.rowsFound;unknown+=parsed.unknown;
   for(const candidate of parsed.records)discovered.set(candidate.practiceId,candidate);
   if(i+1>=maxPages)break;
   try{
    if(!await nextPage(page)){paginationStatus='controllo successivo non identificato o non disponibile';break}
    signature=await waitIndex(page,signature);
   }catch{paginationStatus='pagina successiva non verificata';break}
  }
  const candidates={records:[...discovered.values()],rowsFound,unknown};
  const indexRecords=candidates.records.filter(c=>c.number&&c.title).slice(0,100).map(c=>({...c,id:'comune:'+c.practiceId,source:'comune',description:c.title,analysis:analyzeOrdinance({source:'comune',...c}),extraction:'metadati indice ufficiale; PDF da consultare',validity:'da verificare'}));
  const records=[...indexRecords],failed=[],attachmentDiagnostics=[],started=Date.now();
  const detailQueue=indexOnly?[]:dueAcquisition(acquisitionCandidates(indexRecords,prior,'comune').map(r=>({...r,practiceId:r.id.slice(7)})),known,r=>r.practiceId).slice(0,limit);
  for(const candidate of detailQueue){
   if(Date.now()-started>deadlineMs)break;
   const attemptedAt=new Date().toISOString();
   try{
    const response=await page.goto(candidate.url,{waitUntil:'domcontentloaded',timeout:12000});
    if(!response?.ok()||new URL(page.url()).origin!==ORIGIN)throw Error('Scheda non disponibile');
    await page.waitForFunction(()=>document.body.innerText.includes('Numero Repertorio')&&document.body.innerText.includes('Data Repertorio'),null,{timeout:8000});
    await page.waitForFunction(()=>[...document.querySelectorAll('tr')].some(r=>/Numero Repertorio/i.test(r.cells[0]?.innerText||'')&&/^\d+$/.test(r.cells[1]?.innerText?.trim()||'')),null,{timeout:8000});
    const record=parseComuneDetail(await page.content(),candidate.practiceId);
    if(attachmentDiagnostics.length<2){
     attachmentDiagnostics.push({practiceId:candidate.practiceId,rows:await page.evaluate(()=>{
      const rows=[...document.querySelectorAll('tr')].filter(r=>/\.pdf\b/i.test(r.innerText||''));
      return rows.slice(0,8).map(r=>({text:r.innerText.slice(0,300),controls:[...r.querySelectorAll('a,button,input,[role="button"],[onclick]')].slice(0,8).map(e=>({tag:e.tagName,text:e.innerText?.trim().slice(0,120),title:e.getAttribute('title'),aria:e.getAttribute('aria-label'),href:e.getAttribute('href')?.startsWith('http')?new URL(e.href).origin:e.getAttribute('href')?.slice(0,120),classes:String(e.className).slice(0,160)}))}));
     })});
    }
    const pos=records.findIndex(r=>r.id===record.id);let base={...record,description:record.title,analysis:analyzeOrdinance({...record,pages:[],complete:false}),extraction:'scheda ufficiale acquisita; PDF da consultare',detailCheckedAt:new Date().toISOString(),archiveOnly:!!candidate.archiveOnly};
    if(inspectDocuments&&Date.now()-started<deadlineMs-18000)base=await inspectPublicComuneDownloads(page,base,{previousPages:known[candidate.practiceId]?.textPages||[]});
    if(pos>=0)records[pos]=base;else if(records.length<140)records.push(base);
   }catch{failed.push({practiceId:candidate.practiceId,status:'scheda non acquisita'});const pos=records.findIndex(r=>r.id===candidate.id);if(pos>=0)records[pos].textAttemptAt=attemptedAt;else if(candidate.archiveOnly&&records.length<140)records.push({...candidate,textAttemptAt:attemptedAt,extraction:'scheda storica non acquisita'})}
  }
  return {source:'comune',checkedAt:new Date().toISOString(),partial:true,attachmentDiagnostics,rowsFound:candidates.rowsFound,candidates:candidates.records.length,pagesRead,paginationStatus,filterStatus,unknown,processed:records.length,failed,records};
 }finally{await context.close()}
}
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 let browser;
 try{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
  browser=await chromium.launch({headless:true,...(process.env.ORDINANCES_BROWSER_CHANNEL?{channel:process.env.ORDINANCES_BROWSER_CHANNEL}:{})});
  let known={},prior=[];
  if(process.env.ORDINANCES_PRIOR_ARCHIVE){
   const old=JSON.parse(await readFile(process.env.ORDINANCES_PRIOR_ARCHIVE,'utf8'));
   prior=old.records||[];known=buildAcquisitionKnowledge(prior,'comune');
  }
  console.log(JSON.stringify(await collectComuneOffline({browser,limit:Math.min(32,Math.max(1,Number(process.env.ORDINANCES_DETAIL_LIMIT)||4)),known,prior,indexOnly:process.env.ORDINANCES_INDEX_ONLY==='1',inspectDocuments:process.env.ORDINANCES_INSPECT_PDF==='1'}),null,2));
 }catch(e){console.error('Acquisizione comunale non riuscita:',e.message);process.exitCode=1}
 finally{await browser?.close()}
}
