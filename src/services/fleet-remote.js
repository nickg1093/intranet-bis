// Read-only transport, transactional installation into the existing boat table.
import {digest} from './seasonal-gtfs.js';
import {readBounded} from './remote-data.js';
import {MAX_FLEET_MANIFEST_BYTES,validateFleetManifest,verifyFleetObject} from './fleet-package.js';
import {syncBoatsRows} from './boats-csv.js';
const TTL=5*60_000;
export const fleetRemoteEnabled=()=>process.env.NODE_ENV==='production'&&process.env.GITHUB_DATA_REPO?.toLowerCase()==='nickg1093/intranet-bis'&&process.env.ALI_SEASONAL_REMOTE!=='0';
export function createFleetReader({database,fetchFn=globalThis.fetch,token='',persist=async()=>{},canWrite=()=>true,clock=Date.now}={}){
 let revision=null,active=null,lastAttempt=null,flight=null,error=null,report=null;
 const snapshot=()=>({revision,active,error,report});
 async function refresh({force=false}={}){
  if(flight)return flight;
  if(!force&&lastAttempt!==null&&clock()-lastAttempt<TTL)return snapshot();
  lastAttempt=clock();
  flight=(async()=>{
   try{
    const signal=AbortSignal.timeout(20000),raw=await readBounded(fetchFn,token,'fleet-manifest.json',MAX_FLEET_MANIFEST_BYTES,signal),id=digest(raw);
    if(id===revision){error=null;return snapshot();}
    const m=validateFleetManifest(JSON.parse(raw));
    if(m.active&&m.active.id!==active){
     const rows=verifyFleetObject(m.active,await readBounded(fetchFn,token,m.active.path,m.active.bytes,signal));
     if(!canWrite())throw Error('Archivio personale non scrivibile');
     const count=syncBoatsRows(database,rows);
     await persist();
     active=m.active.id;
     console.log('Flotta attivata: '+active+' · '+count+' imbarcazioni');
    }
    revision=id;report=m.report;error=null;
   }catch(e){error=e.message;console.warn('Flotta non aggiornata: '+error);}
   return snapshot();
  })().finally(()=>{flight=null;});
  return flight;
 }
 return {refresh,snapshot,wait:()=>flight};
}
let reader=null,timer=null;
export async function startFleetReader(options){
 if(!fleetRemoteEnabled())return;
 reader??=createFleetReader({...options,token:process.env.GITHUB_TOKEN||''});
 await reader.refresh();
 timer??=setInterval(()=>void reader.refresh(),TTL);timer.unref();
}
export function refreshFleet(){return reader?.refresh({force:true});}
export async function stopFleetReader(){clearInterval(timer);timer=null;await reader?.wait();}
export function fleetHealth(){return reader?.snapshot()||{revision:null,active:null,error:null,report:null};}
export function fleetNotice(){
 const s=fleetHealth(),message=s.report?.status==='error'?s.report.message:s.error;
 if(!message)return null;
 return {key:'notice:fleet-'+digest(message).slice(0,40),title:'Dati flotta da verificare',detail:'Conservati gli ultimi dati disponibili. '+message+' · Consulta Aggiorna GTFS Alilaguna.',created_at:new Date().toISOString().slice(0,19).replace('T',' ')};
}
