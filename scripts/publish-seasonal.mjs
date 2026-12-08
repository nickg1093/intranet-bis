// Data-only publication planner. This directory is staged outside the app
// checkout and pushed as a single Git tree by the scheduled workflow.
import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {bootstrapArchive,archiveView} from '../src/services/gtfs-archive.js';
import {bootstrapCsvPackage} from '../src/services/shift-catalog.service.js';
import {parseAllowanceRules} from '../src/services/allowance-package.js';
import {readCatalogFiles,readCatalogPackage,validateCatalogPackage,validateStoredPackage,preserveHistoricalPeriods} from '../src/services/catalog-package.js';
import {addFeed,describeFeed,digest,validateManifest,HASH,plusDay} from '../src/services/seasonal-gtfs.js';
import {convertZip,downloadZip} from '../src/services/gtfs-normalize.js';
const project=fileURLToPath(new URL('../',import.meta.url));
function objectWrite(root,path,body){
 const target=resolve(root,path);
 if(existsSync(target)){if(digest(readFileSync(target))!==digest(body))throw Error('Oggetto immutabile discordante: '+path);return;}
 mkdirSync(dirname(target),{recursive:true});writeFileSync(target,body,{flag:'wx'});
}
function readObject(root,desc){
 const raw=readFileSync(resolve(root,desc.path));
 if(raw.length!==desc.bytes||digest(raw)!==desc.sha256)throw Error('Oggetto dati non verificato: '+desc.path);
 return JSON.parse(raw);
}
function csvWrite(root,pkg,at){
 const raw=JSON.stringify(pkg),id=digest(raw),path='csv/'+id+'.json';
 objectWrite(root,path,raw);
 return {id,path,sha256:id,bytes:Buffer.byteLength(raw),publishedAt:at};
}
function writeManifest(root,m){
 validateManifest(m);
 const target=resolve(root,'manifest.json'),body=JSON.stringify(m,null,2)+'\n';
 if(existsSync(target)&&readFileSync(target,'utf8')===body)return false;
 writeFileSync(target+'.tmp',body);renameSync(target+'.tmp',target);return true;
}
const issueDigest=issues=>digest(JSON.stringify(issues));
function setReport(m,status,issues,now){
 const hash=issueDigest([status,issues]);
 if(m.csvReport?.hash===hash)return;
 m.csvReport={status,hash,at:now,errors:issues.filter(x=>x.status==='error').length,waiting:issues.filter(x=>x.status==='waiting').length,examples:issues.slice(0,6)};
}
function sourceIssue(m,kind,now){
 if(m.sourceIssue?.kind!==kind)m.sourceIssue={kind,at:now};
}
export function initializeArchive(root,now){
 mkdirSync(root,{recursive:true});
 if(existsSync(resolve(root,'manifest.json')))return validateManifest(JSON.parse(readFileSync(resolve(root,'manifest.json'),'utf8')));
 const seed=bootstrapArchive(),m=seed.manifest;
 objectWrite(root,m.feeds[0].path,seed.body);
 validateStoredPackage(bootstrapCsvPackage,archiveView(m,root));
 parseAllowanceRules(bootstrapCsvPackage.files['shift-allowances.csv']);
 m.csv=csvWrite(root,bootstrapCsvPackage,now);
 return m;
}
export async function planSeasonal({root,files,zip=null,fetchFn=globalThis.fetch,download=true,now=new Date().toISOString(),approval=null,rollback=null,resume=false,manual=false}){
 let m=initializeArchive(root,now),issues=[],sourceFailed=false;
 const prior=readObject(root,m.csv);
 validateStoredPackage(prior,archiveView(m,root));
 parseAllowanceRules(prior.files['shift-allowances.csv']);
 if(rollback){
  validateManifest(rollback);
  if(!rollback.csv||rollback.feeds.some(f=>!m.feeds.some(x=>x.id===f.id&&x.sha256===f.sha256)))throw Error('Ripristino estraneo allo storico pubblicato');
  validateStoredPackage(readObject(root,rollback.csv),archiveView(m,root));
  parseAllowanceRules(readObject(root,rollback.csv).files['shift-allowances.csv']);
  m.selections=rollback.selections;m.conflicts=rollback.conflicts;m.csv=rollback.csv;
  m.paused={at:now};setReport(m,'paused',[],now);
  return {changed:writeManifest(root,m),manifest:m,issues,sourceFailed:false,paused:true};
 }
 if(m.paused&&!resume)return {changed:false,manifest:m,issues,sourceFailed:false,paused:true};
 if(resume)delete m.paused;
 if(download||zip){
  try{
   const bytes=zip||await downloadZip(fetchFn),id=digest(bytes);
   if(!m.feeds.some(f=>f.id===id)){
    const feed=convertZip(bytes,now),raw=JSON.stringify(feed),desc=describeFeed(feed,raw);
    objectWrite(root,desc.path,raw);
    m=addFeed(m,desc);
    if(manual)m.manualImport={feedId:id,at:now};
   }else if(resume){
    m=addFeed(m,m.feeds.find(f=>f.id===id),{reconsider:true});
   }
   if(!manual)delete m.sourceIssue;
  }catch(error){
   sourceFailed=true;if(!manual)sourceIssue(m,'source-or-format',now);
   console.error('GTFS non acquisito: '+error.message);
  }
 }
 if(approval){
  const f=m.feeds.find(x=>x.id===approval.feedId);
  if(!f)throw Error('GTFS da revisionare non archiviato');
  m=addFeed(m,f,{approval});
 }
 try{
  parseAllowanceRules(files['shift-allowances.csv']);
  // Existing immutable history resources are never silently discarded.
  for(const [name,value] of Object.entries(prior.files)){
   if(name.startsWith('history/')&&files[name]!==value)throw Error(name+' — archivio storico rimosso o modificato; conservare la risorsa già pubblicata');
  }
  const checked=validateCatalogPackage(files,archiveView(m,root),prior);
  preserveHistoricalPeriods(readCatalogPackage(prior.files),checked.parsed,plusDay(now.slice(0,10),-1));
  issues=checked.issues;
  // A finite uncovered period is pending, not an invalid reference. The
  // previous pair remains active. Open-ended trailing coverage can wait
  // without preventing already verified intervals from being published.
  const pending=checked.waiting.some(x=>x.through!=='9999-12-31'||!checked.bindings.some(b=>b.through<x.from&&b.key===x.key));
  if(checked.errors.length)setReport(m,'error',issues,now);
  else if(pending)setReport(m,'waiting',issues,now);
  else {
   const pkg={schemaVersion:1,files,bindings:checked.bindings};
   const id=digest(JSON.stringify(pkg));
   if(id!==m.csv.id)m.csv=csvWrite(root,pkg,now);
   setReport(m,checked.waiting.length?'waiting-open':'valid',issues,now);
  }
 }catch(error){
  issues=[{status:'error',file:'CSV',reason:error.message,fix:'Correggere il file indicato e caricare nuovamente entrambi i CSV.'}];
  setReport(m,'error',issues,now);
 }
 const changed=writeManifest(root,m);
 return {changed,manifest:m,issues,sourceFailed,paused:false};
}
export function formatReport(result){
 const {manifest:m}=result;
 return ['# Aggiornamento stagionale ALI Utility',
  '', 'GTFS selezionati:',...m.selections.map(s=>'- '+s.from+' — '+s.through+': '+m.feeds.find(f=>f.id===s.feedId)?.version+' ('+s.feedId.slice(0,12)+')'),
  '', 'Conflitti di decorrenza: '+m.conflicts.length, ...m.conflicts.map(c=>'- '+c.from+' — '+c.through+': '+c.feedId+' (mantenuta selezione verificata)'),
  '', 'Pacchetto CSV attivo: '+m.csv.id, 'Esito CSV: '+(m.csvReport?.status||'bootstrap'), 'Fonte GTFS: '+(result.sourceFailed?'non acquisita; conservati i dati precedenti':'nessun errore rilevato'), '',
  ...result.issues.map(x=>'- '+x.status.toUpperCase()+' · '+x.file+' · '+(x.from||'')+' — '+(x.through||'')+' · '+x.reason+' · '+x.fix),
  '', result.changed?'Manifest aggiornato.':'Nessuna variazione da pubblicare.'].join('\n')+'\n';
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2];if(!root)throw Error('Cartella archivio richiesta');
 const action=process.env.SEASONAL_ACTION||'update';
 if(!['update','approve','rollback','resume','import'].includes(action))throw Error('Azione non valida');
 const approval=action==='approve'?{feedId:process.env.SEASONAL_HASH,from:process.env.SEASONAL_FROM,through:process.env.SEASONAL_THROUGH}:null;
 if(approval&&!HASH.test(approval.feedId||''))throw Error('Hash GTFS richiesto');
 const rollback=action==='rollback'?JSON.parse(readFileSync(process.env.SEASONAL_ROLLBACK_FILE,'utf8')):null;
 const zip=action==='import'?readFileSync(process.env.SEASONAL_IMPORT_FILE):null;
 const result=await planSeasonal({root,files:readCatalogFiles(resolve(project,'resources')),zip,approval,rollback,resume:action==='resume',manual:action==='import'});
 if(action==='import'&&(result.sourceFailed||result.paused||result.manifest.csvReport?.status==='error'))throw Error('Importazione non pubblicata: archivio sospeso o validazione non riuscita.');
 const report=formatReport(result);console.log(report);
 if(process.env.GITHUB_STEP_SUMMARY)writeFileSync(process.env.GITHUB_STEP_SUMMARY,report,{flag:'a'});
 if(process.env.SEASONAL_REPORT)writeFileSync(process.env.SEASONAL_REPORT,report);
 if(process.env.SEASONAL_INVENTORY){
  const view=archiveView(result.manifest,root),header=['feed_id','valido_dal','valido_al','linea','trip_id','direzione','partenza','arrivo','fermate'];
  const quote=x=>'"'+String(x??'').replaceAll('"','""')+'"';
  const lines=[header.join(';')];
  for(const s of result.manifest.selections.filter(s=>s.through>=new Date().toISOString().slice(0,10))){
   const feed=view.feed(s.feedId);
   for(const t of Object.values(feed.trips)){
    const stops=feed.departures.filter(d=>d.tripId===t.id).sort((a,b)=>a.stopSequence-b.stopSequence);
    lines.push([s.feedId,s.from,s.through,feed.routes[t.routeId]?.longName,t.id,t.directionId,stops[0]?.time,t.terminus?.time,[...stops.map(d=>d.stopName+' '+d.time),t.terminus?.name+' '+t.terminus?.time].join(' / ')].map(quote).join(';'));
   }
  }
  writeFileSync(process.env.SEASONAL_INVENTORY,lines.join('\n')+'\n');
 }
 if(process.env.SEASONAL_RESULT)writeFileSync(process.env.SEASONAL_RESULT,JSON.stringify({error:result.sourceFailed||result.manifest.csvReport?.status==='error',changed:result.changed}));
}
