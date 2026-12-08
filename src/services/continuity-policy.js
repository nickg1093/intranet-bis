// UTC windows match GitHub cron. Hash changes are not required for a successful check.
const HOUR=3600000, DAY=24*HOUR;
export const SEASONAL_WORKFLOW='update-alilaguna-gtfs.yml';
export const ORDINANCES_WORKFLOW='ordinances-publish.yml';
export function seasonalWindow(now){
 return Math.floor(now/DAY)*DAY+4*HOUR+23*60000;
}
export function successfulSchedule(runs,{from,through=Infinity,exclude=null}){
 return runs.some(r=>r.event==='schedule'&&r.run_attempt===1&&r.head_branch==='main'&&String(r.id)!==String(exclude)
  &&r.status==='completed'&&r.conclusion==='success'&&Date.parse(r.created_at)>=from&&Date.parse(r.created_at)<=through);
}
export function reserveNeeded(runs,now,currentId){
 return !successfulSchedule(runs,{from:seasonalWindow(now),through:now,exclude:currentId});
}
export function scheduleIssues(seasonal,ordinances,now){
 const issues=[];
 let window=seasonalWindow(now);
 if(now<window+3*HOUR+7*60000)window-=DAY;
 if(seasonal!==null&&!successfulSchedule(seasonal,{from:window,through:now}))
  issues.push({id:'seasonal',title:'Aggiornamento GTFS programmato non confermato',detail:'Nessuna esecuzione programmata riuscita entro la finestra principale e di riserva. Controlla Aggiorna GTFS Alilaguna; i dati validi restano disponibili.'});
 if(ordinances!==null&&!successfulSchedule(ordinances,{from:now-13*HOUR,through:now}))
  issues.push({id:'ordinances',title:'Aggiornamento ordinanze non confermato',detail:'Nessuna esecuzione programmata riuscita nelle ultime 13 ore. Controlla l’archivio ordinanze.'});
 return issues;
}
export function backupDue(last,now){
 const at=Date.parse(last?.at||'');
 return !Number.isFinite(at)||now-at>=(last.ok?7*DAY:6*HOUR);
}
export async function readScheduledRuns(workflow,{token='',fetchFn=fetch,now=Date.now(),signal}={}){
 if(![SEASONAL_WORKFLOW,ORDINANCES_WORKFLOW].includes(workflow))throw Error('Workflow non previsto');
 const url=new URL('https://api.github.com/repos/nickg1093/intranet-bis/actions/workflows/'+workflow+'/runs');
 url.search=new URLSearchParams({event:'schedule',branch:'main',per_page:'30',created:'>='+new Date(now-2*DAY).toISOString()});
 const call=async(auth)=>fetchFn(url,{headers:{Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28',...(auth?{Authorization:'Bearer '+auth}:{})},signal:signal?AbortSignal.any([signal,AbortSignal.timeout(10000)]):AbortSignal.timeout(10000),redirect:'error'});
 let r=await call(token);
 if(token&&[401,403].includes(r.status)){await r.body?.cancel();r=await call('');}
 if(!r.ok){await r.body?.cancel();throw Error('Verifica workflow non disponibile');}
 const body=await r.json();
 if(!Array.isArray(body.workflow_runs)||!Number.isInteger(body.total_count)||body.total_count<0||body.total_count>body.workflow_runs.length)throw Error('Risposta workflow incompleta');
 return body.workflow_runs;
}
export function reconcileIssues(previous,issues,now){
 const since=new Date(now).toISOString();
 return issues.map(x=>({...x,since:previous.find(y=>y.id===x.id)?.since||since})).sort((a,b)=>a.id.localeCompare(b.id));
}
