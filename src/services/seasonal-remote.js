// Read-only data branch, separate from the encrypted personal database.
import {mkdtempSync,readFileSync,writeFileSync,mkdirSync,renameSync,existsSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,dirname} from 'node:path';
import {archiveView,installArchive,bootstrapArchive,currentArchive,dataRevision} from './gtfs-archive.js';
import {prepareCatalogInstall,installCatalogPackage,shiftCatalog} from './shift-catalog.service.js';
import {parseAllowanceRules} from './allowance-package.js';
import {installAllowanceRules} from './shift-allowances.service.js';
import {MAX_MANIFEST_BYTES,validateManifest,describeFeed,digest,selectDescriptor,serviceDay,plusDay} from './seasonal-gtfs.js';
const BASE='https://api.github.com/repos/nickg1093/intranet-bis/contents/';
const REF='seasonal-data';
const TTL=5*60_000;
async function readBounded(fetchFn,token,path,max,signal){
 if(path!=='manifest.json'&&!/^(?:feeds|csv)\/[a-f0-9]{64}\.json$/.test(path))throw Error('Percorso dati non consentito');
 const headers={Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'ALI-Utility-Seasonal'};
 if(token)headers.Authorization='Bearer '+token;
 const res=await fetchFn(BASE+path+'?ref='+REF,{headers,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])});
 if(!res.ok||!res.body)throw Error('Archivio stagionale non disponibile (HTTP '+res.status+')');
 if(Number(res.headers.get('content-length'))>max){await res.body.cancel();throw Error('Risorsa stagionale troppo grande');}
 const reader=res.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max)throw Error('Risorsa stagionale troppo grande');chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return Buffer.concat(chunks,total);
}
export function createSeasonalReader({fetchFn=globalThis.fetch,token='',clock=Date.now,onInstall=null}={}){
 const root=mkdtempSync(resolve(tmpdir(),'ali-seasonal-'));
 let lastAttempt=null,lastSuccess=null,installed=null,flight=null,error=null,failures=0;
 const snapshot=()=>({revision:installed,lastSuccess,error,failures});
 async function ensure(desc,signal,feed){
  const path=resolve(root,desc.path);
  let raw=existsSync(path)?readFileSync(path):null;
  const rewrite=!raw||raw.length!==desc.bytes||digest(raw)!==desc.sha256;
  if(rewrite){
   // The immutable bundled v139 feed is already verified locally.
   const seed=bootstrapArchive();
   raw=feed&&desc.id===seed.feed.sourceHash&&desc.sha256===seed.manifest.feeds[0].sha256?seed.body:await readBounded(fetchFn,token,desc.path,desc.bytes,signal);
  }
  if(raw.length!==desc.bytes||digest(raw)!==desc.sha256)throw Error('Integrità risorsa stagionale non confermata');
  if(feed&&JSON.stringify(describeFeed(JSON.parse(raw),raw))!==JSON.stringify(desc))throw Error('Metadati GTFS discordanti');
  if(rewrite){mkdirSync(dirname(path),{recursive:true});writeFileSync(path+'.tmp',raw);renameSync(path+'.tmp',path);}
  return raw;
 }
 async function refresh({force=false}={}){
  if(flight)return flight;
  if(!force&&lastAttempt!==null&&clock()-lastAttempt<TTL)return snapshot();
  lastAttempt=clock();
  flight=(async()=>{
   try{
    const signal=AbortSignal.timeout(30000);
    const raw=await readBounded(fetchFn,token,'manifest.json',MAX_MANIFEST_BYTES,signal),id=digest(raw);
    if(id===installed){lastSuccess=clock();error=null;failures=0;return snapshot();}
    const m=validateManifest(JSON.parse(raw));
    if(!m.csv)throw Error('Manifest senza pacchetto CSV');
    // Download archived objects to a disposable disk cache, two at a time.
    // Parsed feeds are loaded on demand through the bounded GTFS LRU.
    for(let i=0;i<m.feeds.length;i+=2){signal.throwIfAborted();await Promise.all(m.feeds.slice(i,i+2).map(f=>ensure(f,signal,true)));}
    const pkg=JSON.parse(await ensure(m.csv,signal,false));
    const view=archiveView(m,root),parsed=prepareCatalogInstall(pkg,view),allowances=parseAllowanceRules(pkg.files['shift-allowances.csv']);
    // No await or database write between these operations: one JS turn.
    if(onInstall)onInstall({manifest:m,root,id,pkg,parsed,allowances});
    else{installCatalogPackage(parsed,pkg);installAllowanceRules(allowances);installArchive(m,root,id);}
    installed=id;lastSuccess=clock();error=null;failures=0;
    console.log('Dati stagionali attivati: '+id.slice(0,12)+' CSV '+m.csv.id.slice(0,12)+' GTFS '+m.selections.map(s=>s.from+'–'+s.through+':'+s.feedId.slice(0,12)).join(', '));
   }catch(e){error=e.message;failures++;console.warn('Archivio stagionale non aggiornato: '+error);}
   return snapshot();
  })().finally(()=>{flight=null;});
  return flight;
 }
 return {refresh,snapshot,close:()=>rmSync(root,{recursive:true,force:true})};
}
let reader=null,timer=null;
export async function startSeasonalReader(){
 const sameRepo=process.env.NODE_ENV==='production'&&process.env.GITHUB_DATA_REPO?.toLowerCase()==='nickg1093/intranet-bis';
 if(!sameRepo||process.env.ALI_SEASONAL_REMOTE==='0')return;
 reader??=createSeasonalReader({token:process.env.GITHUB_TOKEN||''});
 await reader.refresh();
 timer??=setInterval(()=>void reader.refresh(),TTL);timer.unref();
}
export async function stopSeasonalReader(){
 clearInterval(timer);timer=null;
 // The server is draining. Keep the disk cache until process exit.
}
export function seasonalHealth(date=serviceDay()){
 const m=currentArchive().manifest,selected=selectDescriptor(m,date);
 return {revision:dataRevision(),feedId:selected?.feedId||null,feedVersion:selected?.descriptor?.version||null,csvId:m.csv?.id||null,from:selected?.from||null,through:selected?.through||null,remote:Boolean(reader?.snapshot().revision)};
}
const stamp=at=>new Date(at).toISOString().slice(0,19).replace('T',' ');
export function seasonalNotices(date=serviceDay()){
 const m=currentArchive().manifest,seed=bootstrapArchive().feed.sourceHash,notices=[];
 const add=(id,title,detail,at)=>notices.push({key:'notice:seasonal-'+id,title,detail,created_at:stamp(at)});
 for(const f of m.feeds.filter(f=>f.id!==seed).slice(-8)){
  const segments=m.selections.filter(s=>s.feedId===f.id);
  if(!segments.length||segments.every(s=>s.through<date))continue;
  add('feed-'+f.id,'Nuovo GTFS Alilaguna','Versione '+(f.version||f.id.slice(0,12))+' · '+segments.map(s=>s.from+' – '+s.through).join(', '),f.acquiredAt);
 }
 for(const c of m.conflicts||[]){
  if(c.through<date)continue;
  add('overlap-'+digest(JSON.stringify(c)).slice(0,32),'Decorrenza GTFS da verificare',c.from+' – '+c.through+' · Conservata la versione verificata.',m.feeds.find(f=>f.id===c.feedId).acquiredAt);
 }
 if(m.csvReport&&['error','waiting','waiting-open'].includes(m.csvReport.status)){
  const r=m.csvReport;
  add('csv-'+r.hash.slice(0,40),r.status==='error'?'Associazioni dei turni da correggere':'Turni in attesa di GTFS',
   'Errori: '+r.errors+' · Periodi in attesa: '+r.waiting+'. Consulta il rapporto del workflow Aggiorna GTFS Alilaguna.',r.at);
 }
 if(m.sourceIssue)add('source-'+m.sourceIssue.at.slice(0,10),'GTFS ufficiale non acquisito','Download o validazione non riusciti. Gli orari già verificati restano disponibili.',m.sourceIssue.at);
 if(m.paused)add('paused-'+m.paused.at.slice(0,10),'Aggiornamento stagionale sospeso','È attivo il ripristino di un manifest precedente.',m.paused.at);
 const expiries=[...new Set(shiftCatalog.filter(r=>r.valido_dal<=date&&r.valido_al>=date&&r.valido_al<=plusDay(date,21)).map(r=>r.valido_al))];
 for(const end of expiries)add('expiry-'+end,'Prossima scadenza del catalogo turni','Validità fino al '+end+'. Aggiorna i CSV per il nuovo periodo.',plusDay(end,-21)+'T00:00:00Z');
 const active=shiftCatalog.some(r=>(!r.valido_dal||r.valido_dal<=date)&&(!r.valido_al||r.valido_al>=date));
 const selected=selectDescriptor(m,date);
 if(selected&&!active)add('missing-'+selected.feedId,'Associazioni operative non ancora disponibili','Il GTFS è consultabile, ma il catalogo turni non copre il servizio.',selected.from+'T00:00:00Z');
 return notices;
}
