// Stop accepting HTTP requests immediately. Normal shutdown waits for active
// requests AND collectors before the final snapshot. An archive conflict is
// terminal for the local instance: never persist the stale database.
export async function drainAndPersist(server,stopCollectors,persist,{conflictSignal,conflictGraceMs=5_000,onForcedClose=()=>{}}={}){
 const closed=new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
 closed.catch(()=>{});
 server.closeIdleConnections?.();
 const collectors=Promise.allSettled(stopCollectors.map(stop=>Promise.resolve().then(stop)));
 const drained=Promise.all([closed,collectors]);
 if(!conflictSignal){await drained;await persist();return true;}
 let abort,forceTimer;
 const conflict=new Promise(resolve=>{
  abort=()=>{
   forceTimer=setTimeout(()=>{onForcedClose();server.closeAllConnections?.();},conflictGraceMs);
   resolve(false);
  };
  if(conflictSignal.aborted)abort();
  else conflictSignal.addEventListener('abort',abort,{once:true});
 });
 try{
  const normal=await Promise.race([drained.then(()=>true),conflict]);
  if(!normal||conflictSignal.aborted){await closed;return false;}
  await persist();
  return !conflictSignal.aborted;
 }finally{clearTimeout(forceTimer);conflictSignal.removeEventListener('abort',abort);}
}
