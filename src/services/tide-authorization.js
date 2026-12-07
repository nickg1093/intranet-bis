import {authorization} from './authorization-runtime.js';
// Il dato corrente e le previsioni non richiedono l'accesso alla serie storica.
// Costruisci una proiezione esplicita, senza modificare la cache del collettore.
export function projectTide(tide,{read,history}){
 if(!read&&!history)return null;
 if(read&&history)return tide;
 if(!read)return {punti:(tide.punti||[]).filter(p=>p.tipo==='osservazione'),history_available:true};
 const {punti,...current}=tide;
 return {...current,punti:(punti||[]).filter(p=>p.tipo==='previsione'),history_available:false};
}
export function authorizedTide(userId,tide){
 return projectTide(tide,{read:authorization.decide(userId,'tide.read').effective,history:authorization.decide(userId,'tide.history').effective});
}
