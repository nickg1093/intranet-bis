// Compatibility adapter: notification center owns polling and read state.
let user=null,started=false;
export function clearSwapActivityNotice(){document.dispatchEvent(new Event('notificationdismiss'));}
export function setSwapActivityUser(value){user=value;if(!value)paint(0);}
function paint(count){
 const n=document.getElementById('home-swap-actions');if(n){n.hidden=!count;n.textContent=count+' '+(count===1?'cambio da gestire':'cambi da gestire');}
 const old=document.getElementById('swap-activity-read');if(old)old.hidden=true;
}
export function activityDelta(previous,events){return events.filter(e=>Number.isSafeInteger(e.id)&&!e.read&&!previous.has(e.id));}
export function refreshSwapActivity(){document.dispatchEvent(new Event('notificationrefresh'));}
export function initSwapActivity(){
 if(started)return;started=true;
 document.addEventListener('notificationdata',e=>{if(e.detail.account_id===user?.id)paint(e.detail.tasks.swaps||0);});
}
