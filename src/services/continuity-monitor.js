// Read-only checks of public workflow metadata and a disposable backup restore.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import db,{persistPendingWrites,hasArchiveConflict} from '../config/database.js';
import {backupDue,readScheduledRuns,scheduleIssues,reconcileIssues,SEASONAL_WORKFLOW,ORDINANCES_WORKFLOW} from './continuity-policy.js';
const execute=promisify(execFile), KEY='continuity_monitor_v1';
const backupScript=fileURLToPath(new URL('../../scripts/verify-backup.mjs',import.meta.url));
let timer=null,initial=null,flight=null;
function state(){
 try{const row=db.prepare('SELECT value FROM app_settings WHERE key=?').get(KEY);
  return row?JSON.parse(row.value):{issues:[],backup:null};
 }catch{return {issues:[],backup:null};}
}
async function check(){
 if(hasArchiveConflict())return;
 const prev=state(),now=Date.now(),issues=[];
 const result=await Promise.allSettled([SEASONAL_WORKFLOW,ORDINANCES_WORKFLOW].map(workflow=>readScheduledRuns(workflow,{token:process.env.GITHUB_TOKEN,now})));
 if(result.every(r=>r.status==='fulfilled'))issues.push(...scheduleIssues(result[0].value,result[1].value,now));
 else{
  // Preserve the last confirmed problem; a failed check is not proof of recovery.
  issues.push(...(prev.issues||[]).filter(x=>['seasonal','ordinances'].includes(x.id)).map(({id,title,detail})=>({id,title,detail})));
  issues.push({id:'monitor',title:'Supervisione aggiornamenti non disponibile',detail:'Impossibile leggere lo storico delle esecuzioni GitHub. Non è confermato un guasto dei dati.'});
 }
 let backup=prev.backup||null;
 if(backupDue(backup,now)){
  try{
   await execute(process.execPath,['--max-old-space-size=96',backupScript,'--require-cambi'],{timeout:120000,maxBuffer:16384});
   backup={ok:true,at:new Date().toISOString()};
   console.info('Continuità: prova ripristino archivio cifrato riuscita.');
  }catch{
   backup={ok:false,at:new Date().toISOString()};
   console.warn('Continuità: prova ripristino archivio cifrato non confermata.');
  }
 }
 if(backup&&!backup.ok)issues.push({id:'backup',title:'Verifica backup non riuscita',detail:'La prova di ripristino isolata non è riuscita; nessun ripristino sulla produzione è stato eseguito. Verificare i log Render.'});
 const next={issues:reconcileIssues(prev.issues||[],issues,now),backup};
 if(hasArchiveConflict())return;
 const value=JSON.stringify(next);
 if(value!==JSON.stringify(prev)){
  db.prepare('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(KEY,value);
 }
 await persistPendingWrites();
}
function run(){if(!flight)flight=check().catch(()=>console.warn('Continuità: controllo non confermato.')).finally(()=>{flight=null;});return flight;}
export function startContinuityMonitor(){
 if(process.env.NODE_ENV!=='production'||process.env.GITHUB_DATA_REPO?.toLowerCase()!=='nickg1093/intranet-bis'||timer)return;
 initial=setTimeout(run,120000);initial.unref();
 timer=setInterval(run,30*60000);timer.unref();
}
export async function stopContinuityMonitor(){clearTimeout(initial);clearInterval(timer);initial=null;timer=null;await flight;}
export function continuityNotices(){
 return (state().issues||[]).map(x=>({key:'notice:continuity-'+x.id+'-'+x.since,title:x.title,detail:x.detail,created_at:x.since}));
}
