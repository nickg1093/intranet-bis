import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {seasonalHealth,refreshSeasonal} from './seasonal-remote.js';
import {refreshFleet,fleetHealth} from './fleet-remote.js';
import db,{persistPendingWrites,hasArchiveConflict} from '../config/database.js';
const KEY='seasonal_recovery_v1',execute=promisify(execFile),script=fileURLToPath(new URL('../../scripts/recover-seasonal.mjs',import.meta.url));
let flight=null,controller=null;
export const recoveryEnabled=()=>process.env.NODE_ENV==='production'&&process.env.GITHUB_DATA_REPO?.toLowerCase()==='nickg1093/intranet-bis'&&!!process.env.GITHUB_TOKEN&&process.env.ALI_SEASONAL_REMOTE!=='0'&&process.env.ALI_SEASONAL_RECOVERY!=='0';
function saved(){try{return JSON.parse(db.prepare('SELECT value FROM app_settings WHERE key=?').get(KEY)?.value||'null');}catch{return null;}}
export function recoveryStatus(){return {enabled:recoveryEnabled(),running:!!flight,last:saved(),archive:seasonalHealth()};}
export function recoveryDue(last,now,nearExpiry=false){const stamp=Date.parse(last?.at||'');return !Number.isFinite(stamp)||now-stamp>=(last.ok?(nearExpiry?3:12):1)*3600000;}
async function remember(record){if(hasArchiveConflict())return;db.prepare('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(KEY,JSON.stringify(record));await persistPendingWrites();}
export function runSeasonalRecovery({origin='automatic',actor=null}={}){
 if(flight)return flight;
 if(!recoveryEnabled()||hasArchiveConflict())return Promise.resolve({ok:false,detail:'Recupero non disponibile'});
 const last=saved();if(origin==='admin'&&Date.now()-Date.parse(last?.at||'')<60000)return Promise.resolve({...last,detail:'Verifica già eseguita da meno di un minuto.'});
 controller=new AbortController();const signal=controller.signal;
 flight=(async()=>{
  let result;
  try{
   // Do not pass SQLite secrets or other service configuration to the child.
   const {stdout}=await execute(process.execPath,['--max-old-space-size=160',script],{timeout:115000,maxBuffer:65536,signal,env:{PATH:process.env.PATH||'',HOME:process.env.HOME||'',GITHUB_TOKEN:process.env.GITHUB_TOKEN,ALI_RECOVERY_CHILD:'1'}});
   const line=stdout.split('\n').find(x=>x.startsWith('ALI_RECOVERY_RESULT '));
   if(!line)throw Error('Esito assente');
   const data=JSON.parse(line.slice('ALI_RECOVERY_RESULT '.length));
   if(data.paused)result={ok:false,paused:true,detail:'Aggiornamento sospeso per ripristino amministrativo.'};
   else{
    const [seasonal,fleet]=await Promise.all([refreshSeasonal(),refreshFleet()]);
    const confirmed=seasonal?.revision===data.revision&&!seasonal.error&&fleet?.revision===data.fleetRevision&&!fleet.error;
    const ok=confirmed&&!data.sourceFailed&&data.csvStatus!=='error'&&data.fleetStatus==='valid';
    result={ok,confirmed,changed:data.changed,detail:ok?(data.changed?'Aggiornamento acquisito e verificato.':'Dati invariati, verifica riuscita.'):!confirmed?'Pubblicazione o acquisizione non confermata.':'Fonte o validazione non riuscita; consultare le segnalazioni.'};
   }
  }catch{result={ok:false,detail:'Recupero non confermato; conservato l’ultimo archivio valido.'};}
  const record={...result,at:new Date().toISOString(),origin,actor};
  if(!signal.aborted){await remember(record);console.info('Recupero stagionale: '+record.detail);}
  return record;
 })().finally(()=>{flight=null;controller=null;});
 return flight;
}
export async function stopSeasonalRecovery(){controller?.abort();await flight;}
