import {openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';
import {setupChoicePicker,syncChoicePicker,closeChoicePickers} from './choice-picker.js?v=5';
import {withLoading,beginAction,showNotice} from './ui-feedback.js';
const $=id=>document.getElementById(id);
let target=null,data=null,selected=null,preview=null,cursor=null,restoreEvent=null,generation=0,busy=false;
const words={inherit:'Eredita',allow:'Consenti',deny:'Nega'};
const node=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;return n;};
const describe=d=>d?(d.effective?'Consentito':'Non consentito')+' · '+d.origin+(d.reasons?.length?' · '+d.reasons.join(' '):''):'Non ancora verificabile';
const modeLabel=m=>words[m]||m;
async function api(path='',body){
 const res=await fetch('/api/admin/permissions'+path,{cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
 const json=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(Error(json.error||'Permessi non disponibili.'),{status:res.status});return json;
}
function resetEditor(){selected=null;preview=null;$('permission-edit').hidden=true;$('permission-impact').hidden=true;$('permission-reason').value='';$('permission-impact-text').textContent='';}
function status(s){$('permission-status').textContent=s;}
function clear(){++generation;target=null;data=null;resetEditor();restoreEvent=null;cursor=null;$('permission-list').replaceChildren();$('permission-history-list').replaceChildren();$('permission-target').textContent='';$('permission-summary').textContent='';$('permission-restore-reason').value='';$('permission-restore-target').textContent='';status('');}
function ruleText(row){return row.ready?(target.type==='exception'?describe(row.decision):modeLabel(row.mode)):'Gestione non ancora collaudata';}
function render(){
 const filter=$('permission-section').value,q=$('permission-search').value.toLocaleLowerCase('it').trim();
 if(!target||!data)return;
 const entries=data.entries||[],list=$('permission-list');list.replaceChildren();
 const active=entries.filter(x=>x.ready),allowed=active.filter(x=>x.decision?.effective).length;
 $('permission-summary').textContent=target.type==='exception'?allowed+' azioni consentite su '+active.length+' verificabili · '+(entries.length-active.length)+' da integrare o collaudare':active.length+' regole verificabili · '+(entries.length-active.length)+' da integrare o collaudare';
 for(const x of entries.filter(x=>(!filter||x.area===filter)&&(!q||(x.label+' '+x.area).toLocaleLowerCase('it').includes(q)))){
  const row=node('article','','machine-change-entry');row.dataset.permissionId=x.id;
  row.append(node('strong',x.label),node('small',ruleText(x)),node('small','Ambito: '+(x.scope==='global'?'Tutti i dati della sezione':x.scope==='own'?'Area personale':x.scope==='boat'?'Imbarcazione':x.scope==='document'?'Documento':x.scope)+(x.ready?' · Regola: '+modeLabel(x.mode):'')));
  if(x.editable){const b=node('button','Modifica permesso','btn btn-secondary btn-sm');b.type='button';b.setAttribute('aria-label','Modifica permesso: '+x.label);b.addEventListener('click',()=>edit(x));row.append(b);}
  list.append(row);
 }
 if(!list.children.length)list.append(node('p','Nessuna azione corrisponde alla ricerca.','muted'));
}
async function load({keepSection=true}={}){
 const t=target,token=++generation;resetEditor();status('Caricamento permessi…');$('permission-history-open').hidden=true;$('permission-list').replaceChildren();$('permission-summary').textContent='';
 try{const result=await withLoading('Caricamento permessi…',()=>api('?'+new URLSearchParams({targetType:t.type,targetKey:t.key})));if(token!==generation||!target)return;
  data=result;
  const sel=$('permission-section'),old=sel.value,areas=[...new Set(result.entries.map(x=>x.area))];
  sel.replaceChildren(new Option('Tutte le sezioni',''),...areas.map(x=>new Option(x,x)));
  sel.value=keepSection&&areas.includes(old)?old:areas.includes('Assegnazioni')?'Assegnazioni':'';syncChoicePicker('permission-section');
  $('permission-history-open').hidden=!data.canAudit;status('');render();
 }catch(e){if(token===generation){data=null;$('permission-history-open').hidden=true;status(e.message);}}
}
function open(type,key,label,button){
 if(!openDetailDialog('permission-dialog',button))return;
 target={type,key,label};$('permission-title').textContent=type==='exception'?'Permessi utente':'Regole per qualifica e ruolo';
 $('permission-target').textContent=label;$('permission-profile-field').hidden=type!=='default';
 $('permission-rules').hidden=false;$('permission-history').hidden=true;$('permission-search').value='';
 if(type==='default'){$('permission-profile').value=key;syncChoicePicker('permission-profile');}
 void load({keepSection:false});
}
export function openUserPermissions(u,b){open('exception',Number(u.id),u.nome+' '+u.cognome+' · '+u.matricola,b);}
export function openProfilePermissions(b){open('default','sailor:member','Regole di accesso del profilo',b);}
export function closePermissionPanel(){if($('permission-dialog')?.open)closeDetailDialog({navigate:true});}
function edit(row){
 selected=row;preview=null;$('permission-action').textContent=row.label;$('permission-current').textContent=ruleText(row);
 const sel=$('permission-mode');sel.querySelector('[value="inherit"]').disabled=target.type==='default';
 sel.value=row.mode;syncChoicePicker('permission-mode');$('permission-reason').value='';
 $('permission-impact').hidden=true;$('permission-edit').hidden=false;$('permission-edit').scrollIntoView({block:'start'});$('permission-mode-trigger').focus({preventScroll:true});
}
function body(){return {targetType:target.type,targetKey:target.key,capability:selected.id,scope:'*',mode:$('permission-mode').value,reason:$('permission-reason').value.trim(),revision:data.revision};}
function invalidate(){preview=null;$('permission-impact').hidden=true;}
async function verify(){
 if(!selected||!data||busy)return;
 const payload=body();if(payload.reason.length<5){status('Inserisci una motivazione di almeno 5 caratteri.');return;}
 const release=beginAction($('permission-preview'),'Verifica modifica…');if(!release)return;busy=true;const token=generation;
 try{const result=await api('/preview',payload);if(token!==generation)return;
  preview={payload,result};$('permission-impact-text').textContent=target.type==='exception'?describe(result.before)+' → '+describe(result.after)+' · Regola: '+modeLabel(result.previous)+' → '+modeLabel(result.next):modeLabel(result.previous)+' → '+modeLabel(result.next)+' · '+result.accounts+' su '+result.total+' utenti cambiano accesso effettivo ('+result.gained+' acquisiscono, '+result.lost+' perdono).';
  $('permission-impact').hidden=false;$('permission-save').disabled=result.previous===result.next;status('');
 }catch(e){status(e.message);if(e.status===409)await load();}finally{busy=false;release();}
}
async function save(){
 if(!preview||busy||JSON.stringify(body())!==JSON.stringify(preview.payload))return;
 const release=beginAction($('permission-save'),'Salvataggio…');if(!release)return;busy=true;const token=generation;
 try{await api('',preview.payload);if(token!==generation)return;await load();status('Regola salvata e registrata.');showNotice('Regola salvata.');}
 catch(e){if(e.status===409){await load();status(e.message);}else status(e.message);}finally{busy=false;release();}
}
async function historyPage(more=false){
 if(!target||busy)return;busy=true;const token=generation;
 $('permission-rules').hidden=true;$('permission-history').hidden=false;$('permission-restore').hidden=true;restoreEvent=null;
 if(!more){cursor=null;$('permission-history-list').replaceChildren();}
 try{const result=await withLoading('Caricamento registro…',()=>api('/history'+(cursor?'?before='+cursor:'')));if(token!==generation)return;
  for(const e of result.items){const row=node('article','','machine-change-entry');row.append(node('strong',(e.target_type.startsWith('mandate:')?'Mandato · ':'')+e.action_label),node('small',e.target_label+' · '+e.scope),node('small',modeLabel(e.previous_mode)+' → '+modeLabel(e.next_mode)+' · '+e.actor_label+' · '+e.created_at+' UTC'),node('p',e.reason));
   if(e.restorable!==false&&data.entries.some(x=>x.id===e.capability&&x.ready)){const b=node('button','Ripristina','btn btn-secondary btn-sm');b.type='button';b.addEventListener('click',()=>{restoreEvent=e;$('permission-restore-target').textContent='Ripristina '+e.action_label+' per '+e.target_label+' a '+modeLabel(e.previous_mode);$('permission-restore-reason').value='';$('permission-restore').hidden=false;$('permission-restore-reason').focus();});row.append(b);}
   $('permission-history-list').append(row);
  }
  if(!$('permission-history-list').children.length)$('permission-history-list').append(node('p','Nessuna modifica registrata.','muted'));
  cursor=result.nextBefore;$('permission-history-more').hidden=!cursor;status('');
 }catch(e){status(e.message);}finally{busy=false;}
}
async function restore(){
 const reason=$('permission-restore-reason').value.trim();if(!restoreEvent||reason.length<5||busy){status('Inserisci la motivazione del ripristino.');return;}
 const release=beginAction($('permission-restore-confirm'),'Ripristino…');if(!release)return;busy=true;
 try{await api('/restore',{eventId:restoreEvent.id,revision:data.revision,reason});await load();busy=false;await historyPage();status('Ripristino registrato.');}catch(e){status(e.message);}finally{busy=false;release();}
}
export function initPermissionPanel(){
 for(const id of ['permission-profile','permission-section','permission-mode'])setupChoicePicker(id,{search:id==='permission-section',allowEmpty:id==='permission-section'});
 $('permission-dialog').addEventListener('detailclosed',()=>{closeChoicePickers();clear();});
 $('permission-profile').addEventListener('change',()=>{if(target){target.key=$('permission-profile').value;void load();}});
 $('permission-section').addEventListener('change',()=>{resetEditor();render();});$('permission-search').addEventListener('input',()=>{resetEditor();render();});
 for(const id of ['permission-mode','permission-reason']){$(id).addEventListener('change',invalidate);$(id).addEventListener('input',invalidate);}
 $('permission-preview').addEventListener('click',verify);$('permission-save').addEventListener('click',save);$('permission-cancel').addEventListener('click',resetEditor);
 $('permission-history-open').addEventListener('click',()=>historyPage());$('permission-history-more').addEventListener('click',()=>historyPage(true));$('permission-history-back').addEventListener('click',()=>{$('permission-history').hidden=true;$('permission-rules').hidden=false;void load();});
 $('permission-restore-confirm').addEventListener('click',restore);
}
