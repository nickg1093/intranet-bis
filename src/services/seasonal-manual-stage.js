import {randomBytes} from 'node:crypto';
import {digest} from './seasonal-gtfs.js';
export const MAX_IMPORT_BYTES=5*1024*1024;
const TTL=10*60000;
const fault=()=>Object.assign(Error('Verifica assente, scaduta o non corrispondente. Seleziona nuovamente il file.'),{status:409});
export function createManualStage({clock=Date.now}={}){
 let entry=null,timer=null;
 const dispose=()=>{clearTimeout(timer);timer=null;if(entry)entry.bytes.fill(0);entry=null;};
 const expire=()=>{if(entry&&clock()>=entry.expires)dispose();};
 return {
  create(actor,bytes,plan){expire();if(entry&&entry.actor!==actor)throw Object.assign(Error('Un altro amministratore ha una verifica in corso.'),{status:409});
   if(!Buffer.isBuffer(bytes)||bytes.length>MAX_IMPORT_BYTES||bytes.length<22||plan.hash!==digest(bytes))throw fault();
   dispose();const id=randomBytes(24).toString('hex'),expires=clock()+TTL;
   entry={id,actor,bytes:Buffer.from(bytes),plan:structuredClone(plan),expires};
   timer=setTimeout(dispose,TTL);timer.unref?.();
   return {id,expiresAt:new Date(expires).toISOString()};
  },
  take(actor,id){expire();if(!entry||entry.actor!==actor||entry.id!==id)throw fault();
   const value={bytes:Buffer.from(entry.bytes),plan:entry.plan};dispose();return value;
  },
  clear(actor,id){expire();if(entry?.actor===actor&&(id===undefined||entry.id===id))dispose();},
  dispose
 };
}
