// Independent publisher for Render. Only the data branch is writable; no git checkout,
// personal database or production credentials other than the existing repository token.
import {mkdtemp,readFile,writeFile,mkdir,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {planSeasonal} from './publish-seasonal.mjs';
import {planFleet} from './publish-fleet.mjs';
import {readCatalogFiles} from '../src/services/catalog-package.js';
import {readBoatsFiles} from '../src/services/boats-csv.js';
import {validateManifest,digest,MAX_MANIFEST_BYTES} from '../src/services/seasonal-gtfs.js';
import {validateFleetManifest,MAX_FLEET_MANIFEST_BYTES} from '../src/services/fleet-package.js';
const BASE='https://api.github.com/repos/nickg1093/intranet-bis',SHA=/^[a-f0-9]{40}$/;
const dataPath=/^(manifest\.json|fleet-manifest\.json|(?:feeds|csv|fleet)\/[a-f0-9]{64}\.json)$/;
const resourcePath=/^resources\/(?:shift-(?:catalog|trips|allowances)\.csv|boats\.csv|boats\.columns\.json|history\/shift-(?:catalog|trips)-[A-Za-z0-9._-]+\.csv)$/;
const fail=message=>{throw Error(message);};
export function createSeasonalGit({token,fetchFn=fetch,signal=AbortSignal.timeout(100000)}){
 if(!token)fail('Token archivio non disponibile');
 async function request(endpoint,{method='GET',body,max=2*1024*1024,raw=false}={}){
  signal.throwIfAborted();
  const r=await fetchFn(BASE+endpoint,{method,headers:{Authorization:'Bearer '+token,Accept:raw?'application/vnd.github.raw+json':'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','Content-Type':'application/json','User-Agent':'ALI-Utility-Recovery'},body:body===undefined?undefined:JSON.stringify(body),redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(20000)])});
  if(!r.ok||!r.body){await r.body?.cancel();fail('GitHub recupero HTTP '+r.status);}
  const reader=r.body.getReader(),chunks=[];let size=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)fail('Risposta GitHub oltre il limite');chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  const bytes=Buffer.concat(chunks,size);return raw?bytes:JSON.parse(bytes.toString('utf8'));
 }
 const ref=async branch=>{if(!['main','seasonal-data'].includes(branch))fail('Ramo non consentito');const j=await request('/git/ref/heads/'+branch);if(!SHA.test(j.object?.sha))fail('SHA ramo non valido');return j.object.sha;};
 const tree=async sha=>{if(!SHA.test(sha))fail('SHA non valido');const j=await request('/git/commits/'+sha);if(!SHA.test(j.tree?.sha))fail('SHA albero non valido');return j.tree.sha;};
 const read=async(sha,path,max)=>{if(!SHA.test(sha)||!(dataPath.test(path)||resourcePath.test(path)))fail('Percorso recupero non consentito');return request('/contents/'+path+'?ref='+sha,{max,raw:true});};
 const list=async sha=>{const t=await tree(sha),j=await request('/git/trees/'+t+'?recursive=1');if(j.truncated||!Array.isArray(j.tree))fail('Albero risorse incompleto');return j.tree.filter(x=>x.type==='blob'&&resourcePath.test(x.path)).map(x=>x.path);};
 async function publish({main,base,entries}){
  if(await ref('main')!==main||await ref('seasonal-data')!==base)fail('Archivio o risorse cambiati: riprovare');
  if(!entries.length)return base;
  const elements=[];
  for(const [path,bytes] of entries){
   if(!dataPath.test(path))fail('Scrittura non consentita');
   const b=await request('/git/blobs',{method:'POST',body:{content:bytes.toString('base64'),encoding:'base64'}});
   if(!SHA.test(b.sha))fail('Blob non confermato');elements.push({path,mode:'100644',type:'blob',sha:b.sha});
  }
  const t=await request('/git/trees',{method:'POST',body:{base_tree:await tree(base),tree:elements}});
  if(!SHA.test(t.sha))fail('Albero non confermato');
  const c=await request('/git/commits',{method:'POST',body:{message:'Aggiorna dati stagionali ALI Utility (recupero Render)',tree:t.sha,parents:[base]}});
  if(!SHA.test(c.sha))fail('Commit non confermato');
  if(await ref('main')!==main||await ref('seasonal-data')!==base)fail('Archivio o risorse cambiati: riprovare');
  // Fast-forward only. A competing writer cannot be overwritten.
  const updated=await request('/git/refs/heads/seasonal-data',{method:'PATCH',body:{sha:c.sha,force:false}});
  if(updated.object?.sha!==c.sha)fail('Pubblicazione non confermata');
  return c.sha;
 }
 return {ref,read,list,publish};
}
export async function recoverSeasonal({git,fetchFn=fetch,now=new Date().toISOString(),zip=null,preview=false,expected=null,scratchRoot=tmpdir()}){
 const root=await mkdtemp(join(scratchRoot,'ali-recovery-')),data=join(root,'data'),resources=join(root,'resources');
 const before=new Map();
 try{
  const [main,base]=await Promise.all([git.ref('main'),git.ref('seasonal-data')]);
  if(expected&&(expected.main!==main||expected.base!==base||expected.hash!==digest(zip)))fail('Archivio o risorse cambiati: ripetere la verifica del file');
  const save=async(path,max,sha=null,size=null)=>{
   const raw=await git.read(base,path,max);
   if(raw.length>max||sha&&(digest(raw)!==sha||raw.length!==size))fail('Integrità archivio non confermata');
   const dest=join(data,path);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,raw);before.set(path,digest(raw));return raw;
  };
  const manifest=validateManifest(JSON.parse(await save('manifest.json',MAX_MANIFEST_BYTES)));
  const fleet=validateFleetManifest(JSON.parse(await save('fleet-manifest.json',MAX_FLEET_MANIFEST_BYTES)));
  if(manifest.paused)return {paused:true,changed:false};
  if(!manifest.csv||!fleet.active)fail('Archivio iniziale non disponibile');
  // Bounded total temporary download; no unbounded archival replay on Render Free.
  const objects=[...manifest.feeds,manifest.csv,fleet.active];
  if(objects.reduce((sum,d)=>sum+d.bytes,0)>96*1024*1024)fail('Archivio troppo grande per il recupero su Render; usare GitHub Actions');
  for(const d of objects)await save(d.path,d.bytes,d.sha256,d.bytes);
  const names=await git.list(main);if(names.length>256)fail('Troppe risorse per il recupero');
  let total=0;await mkdir(join(resources,'history'),{recursive:true});
  for(const path of names){const bytes=await git.read(main,path,4*1024*1024);total+=bytes.length;if(total>8*1024*1024)fail('Risorse CSV troppo grandi');const dest=join(root,path);await mkdir(dirname(dest),{recursive:true});await writeFile(dest,bytes);}
  const fleetResult=await planFleet({root:data,readPackage:()=>readBoatsFiles(join(resources,'boats.csv'))});
  const result=await planSeasonal({root:data,files:readCatalogFiles(resources),fetchFn,now,zip,manual:!!zip});
  const entries=[];
  async function walk(dir,relative=''){
   for(const e of await readdir(dir,{withFileTypes:true})){
    const p=relative+e.name;
    if(e.isDirectory())await walk(join(dir,e.name),p+'/');
    else{if(!dataPath.test(p))fail('Oggetto dati inatteso');const bytes=await readFile(join(dir,e.name));if(before.get(p)!==digest(bytes))entries.push([p,bytes]);}
   }
  }
  await walk(data);
  const revision=digest(await readFile(join(data,'manifest.json'))),fleetRevision=digest(await readFile(join(data,'fleet-manifest.json')));
  const output={changed:entries.length>0,revision,fleetRevision,sourceFailed:result.sourceFailed,csvStatus:result.manifest.csvReport?.status,fleetStatus:fleetResult.manifest.report.status};
  if(zip){
   const hash=digest(zip),desc=result.manifest.feeds.find(x=>x.id===hash);
   if(result.sourceFailed||!desc)fail('File GTFS non valido o incompleto');
   const feed=JSON.parse(await readFile(join(data,desc.path)));
   const summary={hash,version:desc.version,from:desc.from,through:desc.through,trips:Object.keys(feed.trips).length,stops:Object.keys(feed.stops).length,routes:Object.keys(feed.routes).length,selected:result.manifest.selections.filter(x=>x.feedId===hash).map(({from,through})=>({from,through})),conflicts:result.manifest.conflicts.filter(x=>x.feedId===hash).length,csvStatus:output.csvStatus,fleetStatus:output.fleetStatus,changed:output.changed};
   const allowed=output.csvStatus!=='error'&&output.fleetStatus==='valid';
   const plan={main,base,hash,now,revision,fleetRevision};
   if(preview)return {...output,summary,plan,allowed};
   if(!allowed)fail('Importazione non pubblicata: validazione CSV o flotta non riuscita');
   if(!expected||expected.revision!==revision||expected.fleetRevision!==fleetRevision)fail('Esito della verifica cambiato: ripetere la verifica del file');
  }
  const commit=await git.publish({main,base,entries});
  return {...output,commit};
 }finally{await rm(root,{recursive:true,force:true});}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.env.ALI_RECOVERY_CHILD!=='1')fail('Avvio riservato al recupero controllato');
 try{
  const mode=process.env.ALI_RECOVERY_MODE||'automatic',scratchRoot=process.env.ALI_RECOVERY_ROOT;
  if(!scratchRoot||!['automatic','preview','import'].includes(mode))fail('Modalità recupero non valida');
  const zip=mode==='automatic'?null:await readFile(join(scratchRoot,'input.zip'));
  if(zip&&zip.length>5242880)fail('ZIP oltre 5 MB');
  const expected=mode==='import'?JSON.parse(process.env.ALI_RECOVERY_EXPECTED):null;
  const result=await recoverSeasonal({git:createSeasonalGit({token:process.env.GITHUB_TOKEN}),zip,preview:mode==='preview',expected,now:expected?.now||new Date().toISOString(),scratchRoot});console.log('ALI_RECOVERY_RESULT '+JSON.stringify(result));
 }
 catch(e){console.error('ALI_RECOVERY_ERROR '+String(e.message).slice(0,200));process.exitCode=1;}
}
