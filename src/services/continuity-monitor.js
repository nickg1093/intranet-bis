// Workflow monitoring, bounded seasonal recovery and a disposable backup restore.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {mkdtemp,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import db,{persistPendingWrites,hasArchiveConflict} from '../config/database.js';
import {runSeasonalRecovery,recoveryStatus,recoveryDue,stopSeasonalRecovery} from './seasonal-recovery.js';
import {currentArchive} from './gtfs-archive.js';
import {serviceDay} from './seasonal-gtfs.js';
import {backupDue,readScheduledRuns,scheduleIssues,reconcileIssues,successfulSeasonal,seasonalDeadline,coverageIssue,SEASONAL_WORKFLOW,ORDINANCES_WORKFLOW} from './continuity-policy.js';
const execute=promisify(execFile), KEY='continuity_monitor_v1';
const backupScript=fileURLToPath(new URL('../../scripts/verify-backup.mjs',import.meta.url));
let timer=null,initial=null,flight=null,controller=null;
function state(){
 try{const row=db.prepare('SELECT value FROM app_settings WHERE key=?').get(KEY);
  return row?JSON.parse(row.value):{issues:[],backup:null};
 }catch{return {issues:[],backup:null};}
}
async function check(signal){
 if(signal.aborted||hasArchiveConflict())return;
 const prev=state(),now=Date.now(),issues=[];
 const result=await Promise.allSettled([SEASONAL_WORKFLOW,ORDINANCES_WORKFLOW].map(workflow=>readScheduledRuns(workflow,{token:process.env.GITHUB_TOKEN,now,signal,allEvents:workflow===SEASONAL_WORKFLOW})));
 if(signal.aborted)return;
 issues.push(...scheduleIssues(...result.map(r=>r.status==='fulfilled'?r.value:null),now));
 const unavailable=['seasonal','ordinances'].filter((_,i)=>result[i].status==='rejected');
 if(unavailable.length){
  // Preserve last confirmed incidents only for the unavailable source.
  issues.push(...(prev.issues||[]).filter(x=>unavailable.includes(x.id)).map(({id,title,detail})=>({id,title,detail})));
  issues.push({id:'monitor',title:'Supervisione aggiornamenti non disponibile',detail:'Impossibile leggere parte dello storico delle esecuzioni GitHub. Non è confermato un guasto dei dati.'});
 }
 const coverage=coverageIssue(currentArchive().manifest,serviceDay());
 const last=recoveryStatus().last,seasonalRuns=result[0].status==='fulfilled'?result[0].value:[];
 const checked=successfulSeasonal(seasonalRuns,now)||(last?.ok&&Date.parse(last.at)>=seasonalDeadline(now));
 const nearExpiry=!!coverage;
 // Only one independent recovery at a time; don't race a known active publisher.
 const active=seasonalRuns.some(r=>['queued','in_progress','waiting','pending','requested'].includes(r.status)&&Date.parse(r.created_at)>now-45*60000);
 if(!currentArchive().manifest.paused&&!active&&recoveryStatus().enabled&&recoveryDue(last,now,nearExpiry)&&(!checked||nearExpiry)){
  await runSeasonalRecovery();
 }
 const latest=recoveryStatus().last;
 const confirmed=successfulSeasonal(seasonalRuns,now)||(latest?.ok&&Date.parse(latest.at)>=seasonalDeadline(now));
 const i=issues.findIndex(x=>x.id==='seasonal');
 if(i>=0&&confirmed){issues.splice(i,1);console.info('GTFS: aggiornamento confermato tramite avvio alternativo.');}
 if(!confirmed){const issue={id:'seasonal',title:'Aggiornamento GTFS non confermato',detail:'Nessuna verifica riuscita nella finestra prevista. '+(latest?.detail||'Conservato l’ultimo archivio valido.')};if(i>=0)issues[i]=issue;else if(latest&&!latest.ok)issues.push(issue);}
 const currentCoverage=coverageIssue(currentArchive().manifest,serviceDay());
 if(currentCoverage)issues.push(currentCoverage);
 if(signal.aborted)return;
 let backup=prev.backup||null;
 if(backupDue(backup,now)){
  let scratch;
  try{
   scratch=await mkdtemp(path.join(os.tmpdir(),'ali-verify-'));
   if(signal.aborted)return;
   await execute(process.execPath,['--max-old-space-size=96',backupScript,'--require-cambi','--require-continuity'],{timeout:120000,maxBuffer:16384,signal,env:{...process.env,ALI_BACKUP_CHECK_ROOT:scratch}});
   if(signal.aborted)return;
   backup={ok:true,at:new Date().toISOString()};
   console.info('Continuità: prova ripristino archivio cifrato riuscita.');
  }catch{
   if(signal.aborted)return;
   backup={ok:false,at:new Date().toISOString()};
   console.warn('Continuità: prova ripristino archivio cifrato non confermata.');
  }finally{if(scratch)await rm(scratch,{recursive:true,force:true});}
 }
 if(backup&&!backup.ok)issues.push({id:'backup',title:'Verifica backup non riuscita',detail:'La prova di ripristino isolata non è riuscita; nessun ripristino sulla produzione è stato eseguito. Verificare i log Render.'});
 const next={issues:reconcileIssues(prev.issues||[],issues,now),backup};
 if(signal.aborted||hasArchiveConflict())return;
 const value=JSON.stringify(next);
 if(value!==JSON.stringify(prev)){
  db.prepare('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(KEY,value);
 }
 await persistPendingWrites();
}
function run(){
 if(!flight){
  controller=new AbortController();const signal=controller.signal;
  flight=check(signal).catch(()=>{if(!signal.aborted)console.warn('Continuità: controllo non confermato.');}).finally(()=>{flight=null;controller=null;});
 }
 return flight;
}
export function startContinuityMonitor(){
 if(process.env.NODE_ENV!=='production'||process.env.GITHUB_DATA_REPO?.toLowerCase()!=='nickg1093/intranet-bis'||timer)return;
 initial=setTimeout(run,120000);initial.unref();
 timer=setInterval(run,30*60000);timer.unref();
}
export async function stopContinuityMonitor(){clearTimeout(initial);clearInterval(timer);initial=null;timer=null;controller?.abort();await stopSeasonalRecovery();await flight;}
export function continuityNotices(){
 return (state().issues||[]).map(x=>({key:'notice:continuity-'+x.id+'-'+x.since,title:x.title,detail:x.detail,created_at:x.since}));
}
