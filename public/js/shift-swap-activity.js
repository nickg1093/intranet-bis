// Internal activity, no background push or persistent device storage.
import {showNotice} from './ui-feedback.js';
let user=null,epoch=0,flight=null,last=0,announced=new Set(),started=false,dismissActivity=null,unreadIds=[],reading=false,queued=false;
export function clearSwapActivityNotice(){dismissActivity?.();dismissActivity=null;}
const eligible=u=>u&&['captain','sailor'].includes(u.professional_role);
function paint(count,unread=0){
 for(const id of ['home-swap-actions','menu-swap-actions']){
  const n=document.getElementById(id);if(!n)continue;const total=Math.max(count,unread);n.hidden=!total;
  n.textContent=id==='home-swap-actions'?[count?count+' '+(count===1?'cambio da gestire':'cambi da gestire'):'',unread?unread+' novità':''].filter(Boolean).join(' · '):total>99?'99+':String(total);
 }
 const button=document.getElementById('swap-activity-read');
 if(button){button.hidden=!unread;button.disabled=reading;button.querySelector('span').textContent='Segna '+unread+' '+(unread===1?'novità come letta':'novità come lette');}
}
export function setSwapActivityUser(value){
 if(user?.id!==value?.id||user?.professional_role!==value?.professional_role){epoch++;announced.clear();unreadIds=[];last=0;paint(0);clearSwapActivityNotice();}
 user=value;if(eligible(user))void refreshSwapActivity(true);
}
const labels={proposed:'Nuova proposta di cambio ricevuta',direct_proposed:'Nuova proposta di cambio ricevuta',accept:'Una proposta di cambio è stata accettata',reject:'Una proposta di cambio è stata rifiutata',withdraw:'Una proposta di cambio è stata ritirata',company_yes:'Il collega ha registrato l’autorizzazione',approved:'Cambio autorizzato: verifica il calendario',company_no:'Esito aziendale negativo registrato',cancel_agreement:'Accordo di cambio ritirato',calendar_applied:'Il collega ha aggiornato il calendario',mail_cc_allow:'Il collega ha autorizzato l’indirizzo in Cc',mail_sent_declared:'Mail inviata: puoi verificare il tuo calendario'};
export function activityDelta(previous,events){return events.filter(e=>Number.isSafeInteger(e.id)&&!e.read&&!previous.has(e.id)&&Object.hasOwn(labels,e.type));}
export async function refreshSwapActivity(force=false){
 if(!eligible(user)||document.hidden||navigator.onLine===false)return;
 if(flight){if(force)queued=true;return flight;}
 if(reading){if(force)queued=true;return;}
 if(!force&&performance.now()-last<45000)return;
 const generation=epoch,account=user.id;
 flight=(async()=>{
  try{
   const response=await fetch('/api/shift-swaps/activity',{cache:'no-store'});
   if(generation!==epoch)return;
   if(response.status===401||response.status===403){paint(0);announced.clear();unreadIds=[];last=performance.now();clearSwapActivityNotice();return;}
   if(!response.ok)return;
   const data=await response.json();if(generation!==epoch||data.account_id!==account||!Array.isArray(data.events)||!Number.isSafeInteger(data.actions)||data.actions<0)return;
   unreadIds=data.events.filter(e=>Number.isSafeInteger(e.id)&&!e.read).map(e=>e.id);
   paint(data.actions,data.unread||0);last=performance.now();
   const fresh=activityDelta(announced,data.events);
   announced=new Set(unreadIds);
   if(fresh.length){const message=fresh.length===1?labels[fresh[0].type]+'. Apri I miei cambi.':fresh.length+' novità nei cambi turno. Apri I miei cambi.';clearSwapActivityNotice();if(!document.getElementById('swap-view')?.hidden){document.dispatchEvent(new CustomEvent('swapactivitynotice',{detail:message}));}else dismissActivity=showNotice(message);}
  }catch{/* Retry on next refresh. */}
 })().finally(()=>{flight=null;const again=queued||generation!==epoch;queued=false;if(again&&eligible(user))void refreshSwapActivity(true);});
 return flight;
}
async function markActivityRead(){
 if(reading||!eligible(user)||!unreadIds.length||!navigator.onLine)return;
 const generation=epoch,account=user.id,ids=unreadIds.slice(0,100),button=document.getElementById('swap-activity-read');
 reading=true;if(button)button.disabled=true;
 try{
  if(flight)await flight;
  if(generation!==epoch)return;
  const response=await fetch('/api/shift-swaps/activity/read',{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json'},body:JSON.stringify({account_id:account,ids})});
  if(generation!==epoch)return;
  if(!response.ok)throw Error('Impossibile registrare la lettura. Riprova.');
  const data=await response.json();if(generation!==epoch||data.account_id!==account)return;
  unreadIds=data.events.filter(e=>!e.read).map(e=>e.id);announced=new Set(unreadIds);paint(data.actions,data.unread||0);clearSwapActivityNotice();
 }catch(e){if(generation===epoch){clearSwapActivityNotice();document.dispatchEvent(new CustomEvent('swapactivitynotice',{detail:e.message}));}}
 finally{reading=false;if(button)button.disabled=false;const again=queued||generation!==epoch;queued=false;if(again&&eligible(user))void refreshSwapActivity(true);}
}
export function initSwapActivity(){
 if(started)return;started=true;
 document.getElementById('swap-activity-read')?.addEventListener('click',()=>void markActivityRead());
 window.addEventListener('focus',()=>void refreshSwapActivity(true));
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshSwapActivity(true);});
 document.addEventListener('swapactivitychange',()=>void refreshSwapActivity(true));
 window.addEventListener('online',()=>void refreshSwapActivity(true));
 setInterval(()=>void refreshSwapActivity(),45000);
}
