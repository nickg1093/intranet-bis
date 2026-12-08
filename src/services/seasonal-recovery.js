import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {seasonalHealth,refreshSeasonal} from './seasonal-remote.js';
import {refreshFleet} from './fleet-remote.js';
import {createManualStage,MAX_IMPORT_BYTES} from './seasonal-manual-stage.js';
import db,{persistPendingWrites,hasArchiveConflict} from '../config/database.js';
const KEY='seasonal_recovery_v1',execute=promisify(execFile),script=fileURLToPath(new URL('../../scripts/recover-seasonal.mjs',import.meta.url));
let flight=null,controller=null;
const stages=createManualStage();
const fault=(message,status=409)=>Object.assign(Error(message),{status});
export const recoveryEnabled=()=>process.env.NODE_ENV==='production'&&process.env.GITHUB_DATA_REPO?.toLowerCase()==='nickg1093/intranet-bis'&&!!process.env.GITHUB_TOKEN&&process.env.ALI_SEASONAL_REMOTE!=='0'&&process.env.ALI_SEASONAL_RECOVERY!=='0';
function saved(){try{return JSON.parse(db.prepare('SELECT value FROM app_settings WHERE key=?').get(KEY)?.value||'null');}catch{return null;}}
export function recoveryStatus(){return {enabled:recoveryEnabled(),running:!!flight,last:saved(),archive:seasonalHealth(),maxImportBytes:MAX_IMPORT_BYTES};}
export function recoveryDue(last,now,nearExpiry=false){const stamp=Date.parse(last?.at||'');return !Number.isFinite(stamp)||now-stamp>=(last.ok?(nearExpiry?3:1):1)*3600000;}
async function remember(record){if(hasArchiveConflict())return;db.prepare('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(KEY,JSON.stringify(record));await persistPendingWrites();}
function available(){if(!recoveryEnabled()||hasArchiveConflict())throw fault('Recupero non disponibile.',503);}
async function child(signal,mode,zip=null,expected=null){
 let scratch;
 try{
  scratch=await mkdtemp(join(tmpdir(),'ali-gtfs-operation-'));
  if(zip)await writeFile(join(scratch,'input.zip'),zip,{mode:0o600,flag:'wx'});
  signal.throwIfAborted();
  const {stdout}=await execute(process.execPath,['--max-old-space-size=160',script],{timeout:115000,maxBuffer:65536,signal,env:{PATH:process.env.PATH||'',HOME:process.env.HOME||'',GITHUB_TOKEN:process.env.GITHUB_TOKEN,ALI_RECOVERY_CHILD:'1',ALI_RECOVERY_ROOT:scratch,ALI_RECOVERY_MODE:mode,...(expected?{ALI_RECOVERY_EXPECTED:JSON.stringify(expected)}:{})}});
  const line=stdout.split('\n').find(x=>x.startsWith('ALI_RECOVERY_RESULT '));
  if(!line)throw Error('Esito assente');
  return JSON.parse(line.slice('ALI_RECOVERY_RESULT '.length));
 }finally{if(scratch)await rm(scratch,{recursive:true,force:true});}
}
function single(run){
 if(flight)throw fault('Una verifica è già in corso. Riprova tra poco.');
 controller=new AbortController();const signal=controller.signal;
 flight=Promise.resolve().then(()=>run(signal)).finally(()=>{flight=null;controller=null;});
 return flight;
}
async function publish(signal,{origin,actor,zip=null,expected=null}){
 let result;
 try{
  const data=await child(signal,zip?'import':'automatic',zip,expected);
  if(data.paused)result={ok:false,paused:true,detail:'Aggiornamento sospeso per ripristino amministrativo.'};
  else{
   const [seasonal,fleet]=await Promise.all([refreshSeasonal(),refreshFleet()]);
   const confirmed=seasonal?.revision===data.revision&&!seasonal.error&&fleet?.revision===data.fleetRevision&&!fleet.error;
   const ok=confirmed&&!data.sourceFailed&&data.csvStatus!=='error'&&data.fleetStatus==='valid';
   result={ok,confirmed,changed:data.changed,detail:ok?(data.changed?'Aggiornamento acquisito e verificato.':'Dati invariati, verifica riuscita.'):!confirmed?'Pubblicazione o acquisizione non confermata.':'Fonte o validazione non riuscita; consultare le segnalazioni.'};
  }
 }catch(e){result={ok:false,detail:zip?'Importazione non confermata. Aggiorna lo stato e ripeti la verifica del file.':'Recupero non confermato; conservato l’ultimo archivio valido.'};}
 const record={...result,at:new Date().toISOString(),origin,actor,...(expected?{importHash:expected.hash}:{})};
 if(!signal.aborted){await remember(record);console.info('Recupero stagionale: '+record.detail);}
 return record;
}
export function runSeasonalRecovery({origin='automatic',actor=null}={}){
 if(flight)return Promise.resolve({ok:false,detail:'Una verifica è già in corso.'});
 if(!recoveryEnabled()||hasArchiveConflict())return Promise.resolve({ok:false,detail:'Recupero non disponibile'});
 const last=saved();if(origin==='admin'&&last?.origin!=='manual-import'&&Date.now()-Date.parse(last?.at||'')<60000)return Promise.resolve({...last,detail:'Verifica già eseguita da meno di un minuto.'});
 return single(signal=>publish(signal,{origin,actor}));
}
export async function previewManualSeasonal(actor,bytes){
 available();if(!Buffer.isBuffer(bytes)||bytes.length<22||bytes.length>MAX_IMPORT_BYTES)throw fault('Seleziona un file ZIP valido, massimo 5 MB.',400);
 if(flight)throw fault('Una verifica è già in corso. Riprova tra poco.');
 stages.clear(actor);
 return single(async signal=>{
  let data;
  try{data=await child(signal,'preview',bytes);}catch{throw fault('Verifica non riuscita: controlla formato ZIP, archivio e connessione. Nessun dato pubblicato.',422);}
  if(data.paused)throw fault('Aggiornamento sospeso per ripristino amministrativo.');
  if(!data.allowed)return {allowed:false,summary:data.summary};
  return {...stages.create(actor,bytes,data.plan),allowed:true,summary:data.summary};
 });
}
export async function importManualSeasonal(actor,id){
 available();if(flight)throw fault('Una verifica è già in corso. Riprova tra poco.');
 const staged=stages.take(actor,id);
 return single(signal=>publish(signal,{origin:'manual-import',actor,zip:staged.bytes,expected:staged.plan}));
}
export function cancelManualSeasonal(actor,id){stages.clear(actor,id);}
export async function stopSeasonalRecovery(){controller?.abort();stages.dispose();await flight;}
