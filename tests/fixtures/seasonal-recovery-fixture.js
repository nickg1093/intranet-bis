// Synthetic Git transport; never connects to GitHub or production.
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {planSeasonal} from '../../scripts/publish-seasonal.mjs';
import {planFleet} from '../../scripts/publish-fleet.mjs';
import {readBoatsFiles} from '../../src/services/boats-csv.js';
import {bootstrapCsvPackage} from '../../src/services/shift-catalog.service.js';
import {recoverSeasonal} from '../../scripts/recover-seasonal.mjs';
import {createManualStage,MAX_IMPORT_BYTES} from '../../src/services/seasonal-manual-stage.js';
import {summerZip,summerCsv} from './seasonal-feed.js';
import {digest} from '../../src/services/seasonal-gtfs.js';
const project=resolve(import.meta.dirname,'../..');
export async function makeRecoveryFixture(){
 const root=await mkdtemp(join(tmpdir(),'ali-gtfs-fixture-'));
 const files=new Map(),resources=new Map(),main='a'.repeat(40);
 let base='b'.repeat(40),publishes=0;
 try{
  await planSeasonal({root,files:bootstrapCsvPackage.files,download:false,now:'2027-04-20T05:00:00Z'});
  const fleet=await readBoatsFiles(join(project,'resources','boats.csv'));
  await planFleet({root,readPackage:()=>fleet});
  async function walk(dir,prefix=''){for(const item of await readdir(dir,{withFileTypes:true})){const p=prefix+item.name;if(item.isDirectory())await walk(join(dir,item.name),p+'/');else files.set(p,await readFile(join(dir,item.name)));}}
  await walk(root);
  for(const [name,value] of Object.entries(summerCsv(bootstrapCsvPackage.files)))resources.set('resources/'+name,Buffer.from(value));
  resources.set('resources/boats.csv',Buffer.from(fleet.csv));resources.set('resources/boats.columns.json',Buffer.from(JSON.stringify(fleet.columns)));
 }finally{await rm(root,{recursive:true,force:true});}
 const git={
  ref:async b=>b==='main'?main:base,
  list:async sha=>{if(sha!==main)throw Error('wrong main');return [...resources.keys()];},
  read:async(sha,path,max)=>{const bytes=(sha===main?resources:sha===base?files:new Map()).get(path);if(!bytes||bytes.length>max)throw Error('missing object');return Buffer.from(bytes);},
  publish:async args=>{if(args.main!==main||args.base!==base)throw Error('concurrent change');if(!args.entries.length)return base;publishes++;for(const [p,b] of args.entries)files.set(p,Buffer.from(b));base=createHash('sha1').update(base+publishes).digest('hex');return base;}
 };
 const plan=opts=>recoverSeasonal({git,now:'2027-04-20T05:00:00Z',...opts});
 const manifest=()=>JSON.parse(files.get('manifest.json'));
 const stage=createManualStage();let last=null;
 const state=()=>({publishes,base,revision:digest(files.get('manifest.json')),manifest:manifest()});
 const fault=(message,status)=>Object.assign(Error(message),{status});
 const service={
  recoveryStatus:()=>({enabled:true,running:false,last,archive:{version:'2027.1',through:'2027-04-30'},maxImportBytes:MAX_IMPORT_BYTES}),
  runSeasonalRecovery:async()=>{const r=await plan({fetchFn:async()=>new Response(summerZip())});return last={ok:!r.sourceFailed,changed:r.changed,detail:r.changed?'Aggiornamento acquisito e verificato.':'Dati invariati, verifica riuscita.',at:'2027-04-20T05:00:00Z'};},
  previewManualSeasonal:async(actor,bytes)=>{try{if(!Buffer.isBuffer(bytes))throw Error('ZIP');const r=await plan({zip:bytes,preview:true});if(!r.allowed)return {allowed:false,summary:r.summary};return {...stage.create(actor,bytes,r.plan),allowed:true,summary:r.summary};}catch(e){if(e.status)throw e;throw fault('File GTFS non valido. Nessun dato pubblicato.',422);}},
  importManualSeasonal:async(actor,id)=>{const s=stage.take(actor,id);const r=await plan({zip:s.bytes,expected:s.plan});return last={ok:true,changed:r.changed,detail:r.changed?'Aggiornamento acquisito e verificato.':'Dati invariati, verifica riuscita.',at:'2027-04-20T05:00:00Z'};},
  cancelManualSeasonal:(actor,id)=>stage.clear(actor,id)
 };
 return {git,plan,state,service,stage,dispose:()=>stage.dispose()};
}
