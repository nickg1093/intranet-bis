// Internal activity, no background push or persistent device storage.
import {showNotice} from './ui-feedback.js';
let user=null,epoch=0,flight=null,last=0,seen=null,started=false,dismissActivity=null;
export function clearSwapActivityNotice(){dismissActivity?.();dismissActivity=null;}
const eligible=u=>u&&['captain','sailor'].includes(u.professional_role);
function paint(count){for(const id of ['home-swap-actions','menu-swap-actions']){const n=document.getElementById(id);if(!n)continue;n.hidden=!count;n.textContent=id==='home-swap-actions'?count+' '+(count===1?'cambio da gestire':'cambi da gestire'):count>99?'99+':String(count);}}
export function setSwapActivityUser(value){
 if(user?.id!==value?.id||user?.professional_role!==value?.professional_role){epoch++;seen=null;last=0;paint(0);clearSwapActivityNotice();}
 user=value;if(eligible(user))void refreshSwapActivity(true);
}
const labels={proposed:'Nuova proposta di cambio ricevuta',direct_proposed:'Nuova proposta di cambio ricevuta',accept:'Una proposta di cambio è stata accettata',reject:'Una proposta di cambio è stata rifiutata',withdraw:'Una proposta di cambio è stata ritirata',company_yes:'Il collega ha registrato l’autorizzazione',approved:'Cambio autorizzato: verifica il calendario',company_no:'Esito aziendale negativo registrato',cancel_agreement:'Accordo di cambio ritirato',calendar_applied:'Il collega ha aggiornato il calendario',mail_cc_allow:'Il collega ha autorizzato l’indirizzo in Cc',mail_sent_declared:'Invio email dichiarato dal collega'};
export function activityDelta(previous,events){return previous===null?[]:events.filter(e=>Number.isSafeInteger(e.id)&&e.id>previous&&Object.hasOwn(labels,e.type));}
export async function refreshSwapActivity(force=false){
 if(!eligible(user)||document.hidden||navigator.onLine===false)return;
 if(flight)return flight;
 if(!force&&performance.now()-last<45000)return;
 const generation=epoch,account=user.id;
 flight=(async()=>{
  try{
   const response=await fetch('/api/shift-swaps/activity',{cache:'no-store'});
   if(generation!==epoch)return;
   if(response.status===401||response.status===403){paint(0);seen=null;last=performance.now();clearSwapActivityNotice();return;}
   if(!response.ok)return;
   const data=await response.json();if(generation!==epoch||data.account_id!==account||!Array.isArray(data.events)||!Number.isSafeInteger(data.actions)||data.actions<0)return;
   paint(data.actions);last=performance.now();
   const fresh=activityDelta(seen,data.events);
   seen=Math.max(seen||0,...data.events.map(e=>Number.isSafeInteger(e.id)?e.id:0));
   if(fresh.length){const message=fresh.length===1?labels[fresh[0].type]+'. Apri I miei cambi.':fresh.length+' novità nei cambi turno. Apri I miei cambi.';clearSwapActivityNotice();if(!document.getElementById('swap-view')?.hidden){document.dispatchEvent(new CustomEvent('swapactivitynotice',{detail:message}));}else dismissActivity=showNotice(message);}
  }catch{/* Retry on next refresh. */}
 })().finally(()=>{flight=null;if(generation!==epoch&&eligible(user))void refreshSwapActivity(true);});
 return flight;
}
export function initSwapActivity(){
 if(started)return;started=true;
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshSwapActivity(true);});
 document.addEventListener('swapactivitychange',()=>void refreshSwapActivity(true));
 window.addEventListener('online',()=>void refreshSwapActivity(true));
 setInterval(()=>void refreshSwapActivity(),45000);
}
