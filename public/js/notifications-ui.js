// Centro notifiche interno e Web Push, compatibile con il motore di TPL-Venezia.
// Niente pop-up di consenso automatici: autorizzazione soltanto dopo un clic.
import { showNotice, beginAction } from './ui-feedback.js';
const $=id=>document.getElementById(id);
const api=async (path,options={})=>{
  const response=await fetch('/api/notifications'+path,{cache:'no-store',...options});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||'Notifiche non disponibili');
  return data;
};
const send=(path,data,method='POST')=>api(path,{
  method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)
});
const b64ToBytes=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+
  '='.repeat((4-s.length%4)%4)),ch=>ch.charCodeAt(0));
const sameKey=(buf,bytes)=>buf&&new Uint8Array(buf).length===bytes.length&&
  [...new Uint8Array(buf)].every((x,i)=>x===bytes[i]);
const isIOS=()=>/iphone|ipad|ipod/i.test(navigator.userAgent)||
  (navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true;
let user=null,config=null,items=[],unread=0,lastFetch=0,fetchInFlight=null,navigate=null,initialized=false;

const formatTime=value=>{
  const iso=typeof value==='string'&&value.includes('T')?value:value?.replace(' ','T')+'Z';
  const d=new Date(iso);
  return Number.isFinite(d.getTime())?d.toLocaleString('it-IT',{dateStyle:'short',timeStyle:'short'}):'';
};
function status(text){$('notifications-status').textContent=text;}
function pushStatus(text){$('notification-push-status').textContent=text;}
function render(){
  const badge=$('notification-count');
  badge.hidden=unread===0;
  badge.textContent=unread>99?'99+':String(unread);
  $('btn-notifications').setAttribute('aria-label',unread?'Notifiche: '+unread+' non lette':'Notifiche');
  $('notifications-read-all').disabled=unread===0;
  const list=$('notifications-list');
  list.replaceChildren();
  if(!items.length){
    const p=document.createElement('p');p.className='muted';
    p.textContent='Non ci sono notifiche. Puoi scegliere quali ricevere nelle preferenze qui sotto.';
    list.append(p);return;
  }
  for(const item of items){
    const btn=document.createElement('button');btn.type='button';
    btn.className='notification-entry'+(!item.read_at?' is-unread':'');
    const title=document.createElement('strong');title.textContent=item.title;
    const body=document.createElement('span');body.textContent=item.body;
    const date=document.createElement('time');date.textContent=formatTime(item.created_at);
    btn.append(title,body,date);
    btn.setAttribute('aria-label',item.title+', '+item.body+', '+date.textContent);
    btn.addEventListener('click',async()=>{
      try{if(!item.read_at)await send('/'+item.id+'/read',{});}catch{}
      $('modal-notifications').hidden=true;
      if(navigate)await navigate(item);
      refreshNotifications(true);
    });
    list.append(btn);
  }
}
export async function refreshNotifications(force=false) {
  if(!user || (document.hidden&&!force))return;
  if(fetchInFlight)return fetchInFlight;
  if(!force&&Date.now()-lastFetch<25_000)return;
  fetchInFlight=(async()=>{
    try{
      const response=await api('/');
      items=response.items||[];unread=response.unread||0;lastFetch=Date.now();
      render();status(unread?unread+' notifiche da leggere':'Tutte le notifiche sono state lette.');
      document.dispatchEvent(new CustomEvent('notificationcounts',{detail:{boatUnread:response.boatUnread||[]}}));
    }catch(error){status(error.message);}
  })().finally(()=>{fetchInFlight=null;});
  return fetchInFlight;
}
async function readConfig(){
  try{
    config=await api('/settings');
    const p=config.preferences;
    $('notify-replies').checked=Boolean(p.chat_replies);
    $('notify-chat-scope').value=p.chat_scope;
    $('notify-machine').checked=Boolean(p.machine_changes);
    $('notify-admin').checked=Boolean(p.admin_registrations);
    $('notify-admin-row').hidden=config.role!=='admin';
    $('notification-chat-settings').hidden=!['captain','inspector'].includes(config.professional_role);
    $('notifications-push-enable').hidden=!config.push.enabled;
    await pushHealth();
  }catch(error){pushStatus(error.message);}
}
async function pushHealth(){
  if(!config?.push?.enabled){
    pushStatus('Push non configurate sul server. Le notifiche interne sono disponibili.');
    $('notifications-push-disable').hidden=true;return;
  }
  if(!('Notification' in window)||!('serviceWorker' in navigator)||!('PushManager' in window)){
    pushStatus(isIOS()&&!standalone()
      ?'Per ricevere notifiche su iPhone: Condividi → Aggiungi alla schermata Home, poi apri la PWA.'
      :'Questo browser non supporta Web Push; le notifiche interne restano attive.');
    $('notifications-push-enable').hidden=true;return;
  }
  if(Notification.permission==='denied'){
    pushStatus('Notifiche bloccate: riabilitale nelle impostazioni del telefono o del sito.');
    return;
  }
  try{
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription();
    $('notifications-push-disable').hidden=!sub;
    $('notifications-push-enable').hidden=Boolean(sub);
    pushStatus(sub?'Notifiche push attive su questo dispositivo.':
      'Puoi attivare gli avvisi anche con l’app chiusa, scegliendo le categorie sopra.');
    if(sub&&user) await send('/push/subscription',sub.toJSON());
  }catch{pushStatus('Servizio notifiche temporaneamente non disponibile.');}
}
async function enablePush(){
  if(!config?.push?.key)return pushStatus('Notifiche push non configurate sul server.');
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window)){
    return pushStatus('Per il tuo browser sono disponibili soltanto le notifiche interne.');
  }
  if(isIOS()&&!standalone())return pushStatus('Su iPhone aggiungi la PWA alla schermata Home e aprila da lì.');
  // Il permesso precede qualsiasi attesa, come richiede Safari.
  let permission=Notification.permission;
  if(permission==='default')permission=await Notification.requestPermission();
  if(permission!=='granted')return pushStatus('Permesso non accordato. Puoi cambiarlo nelle impostazioni del sito.');
  const button=$('notifications-push-enable');
  const finish=beginAction(button,'Attivazione…',[button]);if(!finish)return;
  try{
    const reg=await navigator.serviceWorker.ready;
    const key=b64ToBytes(config.push.key);
    let sub=await reg.pushManager.getSubscription();
    if(sub&&!sameKey(sub.options?.applicationServerKey,key)){
      await sub.unsubscribe();sub=null;
    }
    if(!sub)sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
    await send('/push/subscription',sub.toJSON());
    showNotice('Notifiche attivate. Scegli gli argomenti che ti interessano.','success');
    await pushHealth();
  }catch(error){pushStatus('Attivazione non riuscita: '+error.message);}
  finally{finish();}
}
async function disablePush(){
  try{
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription();
    if(sub){await send('/push/subscription',{endpoint:sub.endpoint},'DELETE');await sub.unsubscribe();}
    showNotice('Notifiche push disattivate su questo dispositivo.','success');
    await pushHealth();
  }catch(error){pushStatus('Disattivazione non completata: '+error.message);}
}
export async function markBoatNotificationsRead(boatId){
  if(!Number.isSafeInteger(Number(boatId))||Number(boatId)<1)return;
  try{await send('/boat/'+Number(boatId)+'/read',{});await refreshNotifications(true);}
  catch{/* Il messaggio resta leggibile anche se la notifica non si aggiorna. */}
}
export async function unregisterPushDeviceForLogout(){
  if(!('serviceWorker' in navigator)||!('PushManager' in window))return true;
  try{
    const reg=await navigator.serviceWorker.ready;
    const sub=await reg.pushManager.getSubscription();
    if(!sub)return true;
    await send('/push/subscription',{endpoint:sub.endpoint},'DELETE');
    await sub.unsubscribe();
    return true;
  }catch{return false;}
}
export function setNotificationUser(value) {
  user=value;
  if(value){refreshNotifications(true);readConfig();}
}
export function initNotifications({onNavigate}={}){
  if(initialized)return;
  initialized=true;navigate=onNavigate;
  $('btn-notifications').addEventListener('click',()=>{
    $('modal-notifications').hidden=false;
    $('notifications-settings').open=false;
    refreshNotifications(true);
    readConfig();
    $('notifications-close').focus();
  });
  const close=()=>{$('modal-notifications').hidden=true;$('btn-notifications').focus();};
  $('notifications-close').addEventListener('click',close);
  $('modal-notifications').addEventListener('click',e=>{if(e.target===$('modal-notifications'))close();});
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!$('modal-notifications').hidden){e.stopPropagation();close();}
  });
  $('notifications-read-all').addEventListener('click',async()=>{
    try{await send('/read-all',{});await refreshNotifications(true);}catch(e){showNotice(e.message,'error');}
  });
  $('notifications-clear-read').addEventListener('click',async()=>{
    try{await api('/read',{method:'DELETE'});await refreshNotifications(true);}catch(e){showNotice(e.message,'error');}
  });
  $('notifications-save-settings').addEventListener('click',async()=>{
    const p={chat_replies:Number($('notify-replies').checked),chat_scope:$('notify-chat-scope').value,
      machine_changes:Number($('notify-machine').checked),admin_registrations:Number($('notify-admin').checked)};
    try{await send('/settings',p,'PUT');showNotice('Preferenze delle notifiche salvate.','success');await readConfig();}
    catch(e){showNotice(e.message,'error');}
  });
  $('notifications-push-enable').addEventListener('click',enablePush);
  $('notifications-push-disable').addEventListener('click',disablePush);
  setInterval(()=>{if(!document.hidden)refreshNotifications();},45_000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshNotifications(true);});
  navigator.serviceWorker?.addEventListener('message',e=>{
    if(e.data?.type==='intranet-push')refreshNotifications(true);
    if(e.data?.type==='intranet-notification-open'){
      try{
        const url=new URL(e.data.url,location.origin);
        if(url.origin!==location.origin)return;
        if(url.searchParams.get('view')==='orari'){
          navigate?.({event_type:'machine'});
        }else if(url.searchParams.get('view')==='flotta'){
          navigate?.({event_type:'chat',boat_id:Number(url.searchParams.get('boat'))||null});
        }else navigate?.({event_type:'registration'});
      }catch{}
    }
  });
}
