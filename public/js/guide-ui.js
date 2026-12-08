// Read-only guide. No operational API, synthetic clicks, preference or consent writes.
import {guideGroups} from './guide-catalog.js?v=6';
import {openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';

const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const button=(text,action,cls='btn btn-secondary')=>{const b=node('button',text,cls);b.type='button';b.addEventListener('click',action);return b;};
const normal=s=>String(s||'').normalize('NFD').replace(/\p{Diacritic}/gu,'').toLocaleLowerCase('it');
const aliases={stesso:['stesso','stessa'],giorno:['giorno','giornata','giornate'],r:['riposo'],rc:['riposo compensativo'],spostare:['spostare','sposta','passa'],barca:['barca','imbarcazione','imbarcazioni','barche','flotta','assegnazioni'],barche:['barca','imbarcazione','assegnazioni'],due:['due','piu','altro'],date:['date','giornate','giorni'],turni:['turni','turno'],turno:['turno','turni'],fermata:['fermata','partenza','partenze'],password:['password','accesso'],pdf:['pdf','documento','documenti'],mail:['mail','email'],preferiti:['preferiti','preferite'],cambio:['cambio','cambi'],cambiare:['cambiare','cambio','modificare'],nebbia:['nebbia','visibilita'],riposo:['riposo','rc','giornata']};
const roles={guest:'',member:'',swap:'Comandante e Marinaio',discussion:'Comandante e Ispettore',crew:'Qualifiche operative · secondo autorizzazioni',admin:'Amministratore'};
export function guideAllowed(entry,account){
 if(entry.access==='guest')return true;
 if(!account?.id)return false;
 if(entry.permission&&account.individual_access&&Object.hasOwn(account.individual_access,entry.permission))return account.individual_access[entry.permission]===true;
 return entry.access==='member'||entry.access==='admin'&&account.role==='admin'||entry.access==='swap'&&['captain','sailor'].includes(account.professional_role)||entry.access==='discussion'&&['captain','inspector'].includes(account.professional_role)||entry.access==='crew'&&['captain','sailor','inspector'].includes(account.professional_role);
}
export function searchGuide(query,account){
 const words=normal(query).split(/\s+/).filter(Boolean);
 const records=guideGroups.flatMap(group=>group.entries.filter(e=>guideAllowed(e,account)).map(entry=>({group,entry})));
 return records.filter(({group,entry})=>{
  const hay=normal([group.title,entry.title,entry.purpose,entry.path,...entry.steps,entry.after,entry.note].join(' '));
  return words.every(w=>(aliases[w]||[w]).some(term=>hay.includes(term)));
 }).sort((a,b)=>{
  const score=x=>words.reduce((n,w)=>n+((aliases[w]||[w]).some(t=>normal(x.entry.title).includes(t))?4:0)+((aliases[w]||[w]).some(t=>normal(x.group.title).includes(t))?1:0),0);
  return score(b)-score(a);
 });
}
let initialized=false,dialog,body,search,status,back,heading,origin,accountGetter,guest=false,initialGroup=null,groupId=null,entryId=null,viewStack=[],tourPanel=null,tourTarget=null,tourEntry=null,tourIndex=0,installMessage=null;
function currentAccount(){return guest?null:accountGetter?.()||null;}
function visible(n){return !!n?.isConnected&&!n.closest('[hidden]')&&n.getClientRects().length>0&&getComputedStyle(n).visibility!=='hidden'&&getComputedStyle(n).display!=='none';}
function otherWindow(){
 return [...document.querySelectorAll('dialog[open], [role="dialog"][aria-modal="true"]')].some(n=>n!==dialog&&visible(n));
}
function currentView(){if(guest)return 'login';if(initialGroup==='ordinanze')return 'ordinanze';const view=[...document.querySelectorAll('.app-view[data-view]')].find(n=>visible(n));return view?.dataset.view||'home';}
function clearHighlight(){tourTarget?.classList.remove('guide-spotlight');tourTarget=null;}
function closeTour({restore=true}={}){clearHighlight();tourPanel?.remove();tourPanel=null;tourEntry=null;if(restore){if(visible(origin))origin.focus({preventScroll:true});else document.querySelector('#nav-more summary')?.focus({preventScroll:true});}}
function stepTour(){
 clearHighlight();if(!tourPanel||!tourEntry)return;
 const [selector,description]=tourEntry.tour[tourIndex];const target=document.querySelector(selector);
 const available=visible(target)&&!target.disabled&&!otherWindow()&&guideAllowed(tourEntry,currentAccount());
 tourPanel.querySelector('[data-tour-progress]').textContent='Passo '+(tourIndex+1)+' di '+tourEntry.tour.length;
 tourPanel.querySelector('[data-tour-text]').textContent=available?description:'Comando non disponibile in questa schermata. '+tourEntry.path+'. '+description;
 tourPanel.querySelector('[data-tour-prev]').disabled=tourIndex===0;
 tourPanel.querySelector('[data-tour-next]').disabled=tourIndex===tourEntry.tour.length-1;
 const locate=tourPanel.querySelector('[data-tour-locate]');locate.hidden=!available;
 if(available){tourTarget=target;target.classList.add('guide-spotlight');}
}
function startTour(entry){
 if(!guideAllowed(entry,currentAccount())||!entry.tour?.length)return;
 const launch=()=>{
  if(otherWindow())return;
  closeTour({restore:false});tourEntry=entry;tourIndex=0;
  const panel=node('section',null,'surface guide-tour-panel');panel.setAttribute('aria-label','Mostrami come fare');panel.id='guide-tour-panel';
  const head=node('div',null,'modal-header');head.append(node('h3',entry.title),button('Chiudi',()=>closeTour(),'detail-control'));
  const progress=node('p',null,'measurement-meta');progress.dataset.tourProgress='';
  const desc=node('p');desc.dataset.tourText='';desc.setAttribute('role','status');
  const controls=node('div',null,'shift-form-actions');
  const prev=button('Indietro',()=>{tourIndex--;stepTour();});prev.dataset.tourPrev='';
  const next=button('Avanti',()=>{tourIndex++;stepTour();});next.dataset.tourNext='';
  const locate=button('Mostra comando',()=>{if(visible(tourTarget))tourTarget.scrollIntoView({block:'center',behavior:'instant'});});locate.dataset.tourLocate='';
  const again=button('Torna alla guida',()=>{const id=entry.id;closeTour({restore:false});openGuide(origin,guideGroups.find(g=>g.entries.some(e=>e.id===id))?.id,id);});
  controls.append(prev,next,locate,again);panel.append(head,progress,desc,controls);
  const host=[...document.querySelectorAll('#view-toolbar, #home-customize-toolbar, main .view-toolbar, .auth-header')].find(visible);
  if(!host||!visible(host))return;
  host.after(panel);tourPanel=panel;stepTour();panel.scrollIntoView({block:'nearest',behavior:'instant'});prev.disabled?next.focus({preventScroll:true}):prev.focus({preventScroll:true});
 };
 dialog.addEventListener('detailclosed',()=>requestAnimationFrame(launch),{once:true});closeDetailDialog();
}
function renderCard(group,entry){
 heading.textContent=entry.title;heading.tabIndex=-1;body.replaceChildren();
 const add=(q,text)=>{body.append(node('h3',q),node('p',text));};
 if(entry.permission)body.append(node('p','Secondo qualifica, ruolo o permesso individuale','measurement-meta'));else if(roles[entry.access])body.append(node('p',roles[entry.access],'measurement-meta'));
 add('A cosa serve?',entry.purpose);add('Dove lo trovo?',entry.path);
 body.append(node('h3','Cosa devo fare?'));const list=node('ol',null,'guide-steps');for(const step of entry.steps)list.append(node('li',step));body.append(list);
 add('Cosa succede dopo?',entry.after);
 if(entry.note){body.append(node('h3','Da sapere'),node('p',entry.note,'muted'));}
 if(entry.tour?.length&&!guest&&currentView()===group.view)body.append(button('Mostrami come fare',()=>startTour(entry),'btn btn-primary'));
 heading.focus({preventScroll:true});
}
function recordsToList(records){
 const list=node('div',null,'guide-list');
 for(const {group,entry} of records){const b=button(entry.title,()=>select(group.id,entry.id),'btn btn-secondary guide-row');b.dataset.guideEntry=entry.id;b.append(node('small',group.title+' · '+entry.purpose,'muted'));list.append(b);}
 return list;
}
function render(){
 const account=currentAccount(),all=searchGuide('',account),query=search.value.trim();
 back.hidden=!groupId&&!entryId&&!query&&!installMessage;
 if(installMessage){heading.textContent='Installazione';body.replaceChildren(node('p',installMessage));status.textContent='';return;}
 if(entryId&&!query){
  const found=all.find(x=>x.entry.id===entryId);if(found){status.textContent='';renderCard(found.group,found.entry);return;}entryId=null;
 }
 body.replaceChildren();
 if(query){heading.textContent='Risultati della ricerca';const results=searchGuide(query,account);status.textContent=results.length+' '+(results.length===1?'risultato':'risultati');if(results.length)body.append(recordsToList(results));else body.append(node('p','Nessun risultato. Prova un’altra parola.','muted'));return;}
 status.textContent='';
 if(groupId){const group=guideGroups.find(g=>g.id===groupId),records=all.filter(x=>x.group.id===groupId);if(group&&records.length){heading.textContent=group.title;body.append(recordsToList(records));return;}groupId=null;}
 heading.textContent='Da dove cominciare';
 const quick=guest?['accesso-login','accesso-register']:['calendario-add','cambi-start','orari-departures','documenti-search','notifiche-open'];
 body.append(recordsToList(quick.map(id=>all.find(x=>x.entry.id===id)).filter(Boolean)));
 body.append(node('h3','Tutte le sezioni'));const chapters=node('div',null,'guide-list');
 for(const group of guideGroups){const count=all.filter(x=>x.group.id===group.id).length;if(!count)continue;
  const b=button(group.title,()=>select(group.id,null),'btn btn-secondary guide-row');b.dataset.guideGroup=group.id;b.append(node('small',count+' '+(count===1?'operazione':'operazioni'),'muted'));chapters.append(b);}
 body.append(chapters);
}
function select(group,entry){
 viewStack.push({groupId,entryId,query:search.value});groupId=group;entryId=entry;search.value='';installMessage=null;render();dialog.scrollTop=0;if(!entry)heading.focus({preventScroll:true});
}
function goBack(){
 const previous=viewStack.pop();groupId=previous?.groupId||null;entryId=previous?.entryId||null;search.value=previous?.query||'';installMessage=null;render();dialog.scrollTop=0;heading.focus({preventScroll:true});
}
function closeGuide(){closeDetailDialog();}
function openGuide(trigger,group=null,entry=null,instructions=null){
 if(!dialog||dialog.open||otherWindow())return false;
 closeTour({restore:false});origin=trigger;groupId=group;entryId=entry;installMessage=instructions;viewStack=[];search.value='';render();
 if(!openDetailDialog(dialog,trigger))return false;
 dialog.scrollTop=0;search.focus({preventScroll:true});return true;
}
export function showInstallHelp(trigger,instructions){return openGuide(trigger,null,null,instructions);}
export function initGuide({getAccount=()=>null,guestMode=false,context=null}={}){
 if(initialized)return;initialized=true;accountGetter=getAccount;guest=guestMode;initialGroup=context;
 dialog=node('dialog',null,'surface app-detail-dialog ui-consult-dialog');dialog.id='usage-guide';dialog.setAttribute('data-managed-detail','');dialog.setAttribute('aria-labelledby','usage-guide-title');
 const header=node('header',null,'modal-header'),title=node('h2','Guida all’uso');title.id='usage-guide-title';
 const close=button('',closeGuide,'detail-control');close.id='guide-close';close.setAttribute('aria-label','Chiudi guida');close.innerHTML='<svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg>';header.append(title,close);
 const field=node('div',null,'field');const label=node('label','Cerca un’operazione');label.htmlFor='guide-search';search=node('input');search.id='guide-search';search.type='search';search.autocomplete='off';search.placeholder='Es. barca, turno, PDF';field.append(label,search);
 status=node('p',null,'measurement-meta');status.id='guide-results';status.setAttribute('role','status');
 back=button('Indietro',goBack,'detail-control');back.id='guide-back';heading=node('h3');heading.id='guide-heading';heading.tabIndex=-1;
 body=node('div',null,'ui-detail-body guide-body');body.id='guide-body';dialog.append(header,field,status,back,heading,body);document.body.append(dialog);
 // The guide is created after the other managed dialogs on the authenticated shell.
 dialog.addEventListener('cancel',e=>{e.preventDefault();e.stopImmediatePropagation();closeGuide();},true);
 dialog.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();closeGuide();}},true);
 dialog.addEventListener('detailclosed',()=>requestAnimationFrame(()=>{if(!tourPanel&&!visible(origin))document.querySelector('#nav-more summary')?.focus({preventScroll:true});}));
 search.addEventListener('input',()=>{groupId=null;entryId=null;installMessage=null;viewStack=[];render();});
 for(const b of document.querySelectorAll('[data-usage-guide],#btn-guide'))b.addEventListener('click',()=>{
  let group=b.dataset.usageGuide||null;
  if(group==='context')group=guideGroups.find(g=>g.view===currentView())?.id||null;
  if(group==='home')group=null;
  openGuide(b,group);
 });
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&tourPanel&&!otherWindow()&&!dialog.open){e.preventDefault();closeTour();}},true);
 const views=[...document.querySelectorAll('.app-view[data-view],#dashboard')];
 const observer=new MutationObserver(()=>{if(tourPanel)closeTour({restore:false});});
 for(const view of views)observer.observe(view,{attributes:true,attributeFilter:['hidden']});
 const tourObserver=new MutationObserver(records=>{if(tourPanel&&records.some(r=>!tourPanel.contains(r.target)&&(!tourTarget||r.target===tourTarget||r.target.contains(tourTarget))))stepTour();});
 tourObserver.observe(document.body,{subtree:true,attributes:true,attributeFilter:['hidden','aria-hidden','disabled','open']});
 window.addEventListener('pagehide',()=>closeTour({restore:false}));
}
