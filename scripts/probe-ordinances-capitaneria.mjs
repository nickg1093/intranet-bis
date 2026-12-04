// Diagnostic only. Do not publish records until issuer/number and DOM are validated.
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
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
export async function collectCoastDiagnostic({browser}={}){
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
  const links=normalizeCoastLinks(data.links);
  return {source:'capitaneria',checkedAt:new Date().toISOString(),partial:true,diagnosticOnly:true,office:'49535',title:data.title.slice(0,180),headings:data.headings,columns:data.columns,officeText:data.officeText,links,scriptOrigins:[...new Set(data.scripts)],blockedOrigins:[...blockedOrigins],apiResponses:[...apiResponses].slice(0,40),tableRows:data.tableRows,processed:0,candidates:links.length};
 }finally{await ctx.close()}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 let browser;
 try{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
  browser=await chromium.launch({headless:true,...(process.env.ORDINANCES_BROWSER_CHANNEL?{channel:process.env.ORDINANCES_BROWSER_CHANNEL}:{})});
  console.log(JSON.stringify(await collectCoastDiagnostic({browser}),null,2));
 }catch(e){console.error('Diagnostica Capitaneria non riuscita:',e.message);process.exitCode=1}
 finally{await browser?.close()}
}
