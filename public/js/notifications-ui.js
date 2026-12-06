import {formatInstant,formatCivilDate} from './date-format.js';
import {showNotice,withLoading} from './ui-feedback.js';
const $=id=>document.getElementById(id);
const categoryNames={swaps:'Cambi turno',discussion:'Discussioni',admin:'Amministrazione',system:'Sistema',operational:'Avvisi operativi',documents:'Documenti utili'};
const iconNames={swaps:'repeat',discussion:'chat',admin:'clipboard',system:'bell',operational:'bell',documents:'folder'};
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
function svg(name){const n=document.createElementNS('http://www.w3.org/2000/svg','svg'),u=document.createElementNS(n.namespaceURI,'use');n.setAttribute('class','ic');n.setAttribute('aria-hidden','true');u.setAttribute('href','/icons/sprite.svg#i-'+name);n.append(u);return n;}
let user=null,epoch=0,flight=null,queued=false,reading=false,navigating=false,snapshot=null,filter='all',started=false,signature='',known=null,dismiss=null,openTarget=null,last=0;
let homeFlight=null,homeChecked=new Set(),homePending=null,homeVisible=null;
function close(restoreFocus=true){if($('modal-notifications').hidden)return;$('modal-notifications').hidden=true;$('btn-notifications').setAttribute('aria-expanded','false');if(restoreFocus&&!$('btn-notifications').hidden){const button=$('btn-notifications');if(button.getClientRects().length)button.focus();else document.querySelector('#nav-more summary')?.focus();}}
function status(message='',retry=false){$('notification-status').textContent=message;$('notification-retry').hidden=!retry;}
function clearNotice(){dismiss?.();dismiss=null;}
function hideHomeNotice(){homeVisible=null;$('home-notification-notice').hidden=true;$('home-notification-title').textContent='';$('home-notification-detail').textContent='';}
function onHome(){return !document.hidden&&!$('dashboard').hidden;}
async function presentHomeNotice(){
 if(!user||$('dashboard').hidden){if(homeVisible)hideHomeNotice();return;}
 if(!onHome()||homeVisible||homeFlight||navigator.onLine===false)return;
 if(homePending){const item=homePending;homePending=null;homeVisible=item;$('home-notification-title').textContent=item.title;$('home-notification-detail').textContent=item.target?.section==='crew-calendar'?'Equipaggio disponibile solo con autorizzazione facoltativa. Il Calendario resta utilizzabile.':item.detail;$('home-notification-open').querySelector('span').textContent=item.action_label;$('home-notification-notice').hidden=false;return;}
 const item=snapshot?.items.find(i=>i.home_once&&!i.home_shown&&!i.read&&!homeChecked.has(i.key));if(!item)return;
 const generation=epoch;
 homeFlight=(async()=>{try{const answer=await request('/home-presentation',{key:item.key});if(generation!==epoch||answer.account_id!==user?.id)return;homeChecked.add(item.key);if(answer.item&&!snapshot?.items.find(i=>i.key===item.key)?.read)homePending=answer.item;}catch{/* The bell remains available; retry on the next refresh. */}})();
 await homeFlight;homeFlight=null;if(generation!==epoch||homePending)void presentHomeNotice();
}
function paint(){
 const count=snapshot?.unread||0,badge=$('notification-count'),button=$('btn-notifications');
 badge.hidden=!count;badge.textContent=count>99?'99+':String(count);
 button.setAttribute('aria-label',count?'Notifiche: '+count+' non lette':'Notifiche');
 $('notification-summary').textContent=!snapshot?'Notifiche non ancora caricate':count?count+' '+(count===1?'notifica non letta':'notifiche non lette'):'Nessuna notifica non letta';
 const categories=snapshot?.categories||[];
 if(filter!=='all'&&!categories.includes(filter))filter='all';
 for(const b of $('notification-filters').querySelectorAll('button')){
  const key=b.dataset.notificationFilter;b.hidden=key!=='all'&&!categories.includes(key);b.disabled=reading;b.setAttribute('aria-pressed',String(key===filter));
 }
 $('notification-read-all').disabled=reading||!count||navigator.onLine===false;
 const countAdmin=$('admin-tab-count'),catalog=$('admin-catalog-count');
 if(countAdmin)countAdmin.textContent=String(snapshot?.tasks?.registration||0);
 if(catalog){const n=snapshot?.tasks?.catalog||0;catalog.hidden=!n;catalog.textContent=String(n);}
 if($('modal-notifications').hidden)return;
 const items=(snapshot?.items||[]).filter(i=>filter==='all'||i.category===filter);
 const key=JSON.stringify([filter,items,reading,navigator.onLine,snapshot?.documents_available]);if(key===signature)return;signature=key;
 const host=$('notification-items'),focus=document.activeElement?.dataset.notificationKey,scroll=host.scrollTop;
 host.replaceChildren();
 if(!items.length){if(filter==='documents'&&snapshot?.documents_available===false){host.append(node('p','Archivio documenti non raggiungibile. Le altre notifiche restano disponibili.','muted'));const retry=node('button','Riprova','btn btn-secondary');retry.type='button';retry.addEventListener('click',()=>void refreshNotifications(true));host.append(retry);}else host.append(node('p',snapshot?'Nessuna notifica in questa sezione.':'Caricamento notifiche…','muted'));return;}
 for(const item of items){
  const button=node('button',null,'notification-item');button.type='button';button.dataset.notificationKey=item.key;button.dataset.unread=String(!item.read);button.disabled=reading||!item.read&&navigator.onLine===false;
  const content=node('span',null,'notification-item-content'),detail=item.category==='swaps'?item.detail.replace(/\d{4}-\d{2}-\d{2}/g,value=>formatCivilDate(value)):item.detail;
  content.append(node('small',categoryNames[item.category]+' · '+formatInstant(item.created_at,{shortDate:true})+(item.read?'':' · Non letta')),node('strong',item.title));
  if(item.action_label)content.append(node('span',item.action_label,'notification-action-label'));
  content.append(node('span',detail,'muted'));
  button.setAttribute('aria-label',item.title+', '+detail+(item.action_label?' · '+item.action_label:'')+(item.read?'':' · non letta'));button.append(svg(iconNames[item.category]),content,node('span',null,'notification-unread'));
  button.addEventListener('click',()=>void selectItem(item));host.append(button);
 }
 host.scrollTop=scroll;if(focus){[...host.children].find(n=>n.dataset.notificationKey===focus)?.focus({preventScroll:true});}
}
function accept(data,announce=true){
 if(!data||data.account_id!==user?.id||!Array.isArray(data.items)||!Array.isArray(data.categories)||!Number.isSafeInteger(data.unread))throw Error('Risposta notifiche non valida.');
 const next=new Set(data.items.map(x=>x.key)),fresh=known&&announce?data.items.filter(x=>!x.home_once&&!x.read&&!known.has(x.key)):[];
 snapshot=data;known=next;last=performance.now();paint();document.dispatchEvent(new CustomEvent('notificationdata',{detail:data}));void presentHomeNotice();
 if(fresh.length&&$('modal-notifications').hidden){
  const message=fresh.length===1?fresh[0].title+'. Apri Notifiche.':fresh.length+' nuove notifiche. Apri Notifiche.';
  clearNotice();if(fresh.every(x=>x.category==='swaps')&&!$('swap-view').hidden)document.dispatchEvent(new CustomEvent('swapactivitynotice',{detail:message}));else dismiss=showNotice(message);
 }
}
async function request(path='',body){
 const account=user?.id;const response=await fetch('/api/notifications'+path,{cache:'no-store',signal:AbortSignal.timeout(25000),headers:{'X-Notification-Account':String(account),...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'POST',body:JSON.stringify({account_id:account,...body})}:{})});
 if(!response.ok)throw Object.assign(Error('Notifiche temporaneamente non disponibili.'),{status:response.status});
 return response.json();
}
export function setNotificationUser(value){
 if(user?.id!==value?.id||user?.role!==value?.role||user?.professional_role!==value?.professional_role){epoch++;snapshot=null;known=null;signature='';last=0;filter='all';clearNotice();close();hideHomeNotice();homeChecked=new Set();homePending=null;$('notification-items').replaceChildren();status();}
 user=value;$('btn-notifications').hidden=!value;paint();if(value)void refreshNotifications(true);
}
export function refreshNotifications(force=false){
 if(!user||document.hidden||navigator.onLine===false)return;
 if(flight||reading){if(force)queued=true;return flight;}
 if(!force&&performance.now()-last<45000)return;
 const generation=epoch;
 flight=(async()=>{
  try{const data=await request();if(epoch!==generation)return;accept(data);status();}
  catch(e){if(epoch!==generation)return;if(e.status===401||e.status===409){setNotificationUser(null);location.replace(e.status===401?'/login.html':location.href);return;}status(snapshot?'Aggiornamento non riuscito. I dati mostrati potrebbero non essere aggiornati.':e.message,true);}
 })().finally(()=>{flight=null;const again=queued||generation!==epoch;queued=false;if(again&&user)void refreshNotifications(true);});
 return flight;
}
async function mark(keys){
 if(!user||reading||navigator.onLine===false)return false;
 const generation=epoch;reading=true;paint();
 try{
  if(flight)await flight;
  if(generation!==epoch)return false;
  for(let i=0;i<keys.length;i+=500){const data=await request('/read',{keys:keys.slice(i,i+500)});if(generation!==epoch)return false;accept(data,false);}
  status();clearNotice();return true;
 }catch(e){if(generation===epoch){if(e.status===401||e.status===409){setNotificationUser(null);location.replace(e.status===401?'/login.html':location.href);}else status('Lettura non registrata. Riprova.',true);}return false;}
 finally{reading=false;paint();const again=queued||generation!==epoch;queued=false;if(again&&user)void refreshNotifications(true);}
}
async function selectItem(item){
 if(reading||navigating)return;navigating=true;
 const generation=epoch;
 try{
  await withLoading(item.target.kind==='notice'&&!item.target.section?'Registrazione lettura…':'Apertura notifica…',async()=>{
   if(!item.read&&!await mark([item.key]))return;
   if(epoch!==generation||$('modal-notifications').hidden||item.target.kind==='notice'&&!item.target.section)return;
   await openTarget?.(item.target);if(epoch===generation)close(false);
  });
 }catch(e){if(epoch===generation){status(e.message||'Elemento non più disponibile. Riprova.',true);showNotice(e.message||'Elemento non più disponibile.','warning');}}finally{navigating=false;}
}
export function initNotifications(navigate){
 if(started)return;started=true;openTarget=navigate;
 $('home-notification-dismiss').addEventListener('click',()=>{hideHomeNotice();$('home-customize').focus({preventScroll:true});});
 $('home-notification-open').addEventListener('click',()=>{const item=homeVisible;if(!item)return;hideHomeNotice();$('home-customize').focus({preventScroll:true});void openTarget?.(item.target).catch(e=>showNotice(e.message,'warning'));if(!item.read)void mark([item.key]);});
 new MutationObserver(()=>void presentHomeNotice()).observe($('dashboard'),{attributes:true,attributeFilter:['hidden']});
 $('btn-notifications').addEventListener('click',()=>{clearNotice();signature='';$('modal-notifications').hidden=false;$('btn-notifications').setAttribute('aria-expanded','true');paint();if(!snapshot)status('Caricamento notifiche…');$('notification-close').focus();void refreshNotifications(true);});
 $('notification-close').addEventListener('click',()=>close());
 $('modal-notifications').addEventListener('click',e=>{if(e.target===$('modal-notifications'))close();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('modal-notifications').hidden){e.preventDefault();e.stopImmediatePropagation();close();}},true);
 $('notification-filters').addEventListener('click',e=>{const b=e.target.closest('[data-notification-filter]');if(!b||b.disabled)return;filter=b.dataset.notificationFilter;signature='';paint();});
 $('notification-read-all').addEventListener('click',()=>void withLoading('Registrazione letture…',()=>mark((snapshot?.items||[]).filter(i=>!i.read).map(i=>i.key))));
 $('notification-retry').addEventListener('click',()=>void refreshNotifications(true));
 for(const name of ['swapactivitychange','discussionchange','privacychange','notificationrefresh'])document.addEventListener(name,()=>void refreshNotifications(true));
 document.addEventListener('notificationdismiss',clearNotice);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshNotifications(true);});
 window.addEventListener('focus',()=>void refreshNotifications(true));
 window.addEventListener('online',()=>{paint();void refreshNotifications(true);});
 window.addEventListener('offline',()=>{status('Connessione assente. I dati potrebbero non essere aggiornati.',true);paint();});
 setInterval(()=>void refreshNotifications(),45000);
}
