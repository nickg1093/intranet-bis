// Read-only projection of the encrypted document manifest. Existing legacy
// documents have no publication event: a deploy never floods users with old files.
import {getDocumentStore} from './documents-store.js';
let generation=0,flight=null,cache=null;
const unavailable=()=>({items:[],available:false});
export function invalidateDocumentNotifications(){generation++;cache=null;flight=null;}
export async function documentNotifications(){
 if(cache&&Date.now()-cache.at<30000)return cache.value;
 if(!flight){
  const revision=generation;
  const task=(async()=>{
   try{
    const rows=await getDocumentStore().publications();
    if(revision!==generation)return unavailable();
    const value={available:true,items:rows.filter(r=>/^[0-9a-f-]{36}$/i.test(r.id)&&/^[0-9a-f-]{36}$/i.test(r.publication_id)&&Number.isFinite(Date.parse(r.published_at))).map(r=>({key:'document:'+r.id+':'+r.publication_id,category:'documents',title:'Nuovo documento pubblicato',detail:r.title,created_at:r.published_at,target:{kind:'document',id:r.id},action_label:'Apri documento'}))};
    cache={at:Date.now(),value};return value;
   }catch{return unavailable();}
  })();
  flight=task;void task.finally(()=>{if(flight===task)flight=null;});
 }
 // An unavailable document archive must not block other notification categories.
 let timer;
 try{return await Promise.race([flight,new Promise(resolve=>{timer=setTimeout(()=>resolve(unavailable()),3000);})]);}
 finally{clearTimeout(timer);}
}
