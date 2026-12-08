import {openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';
import {setupChoicePicker,syncChoicePicker,closeChoicePickers} from './choice-picker.js?v=7';
import {withLoading,beginAction,showNotice} from './ui-feedback.js';
const $=id=>document.getElementById(id);
let target=null,data=null,selected=null,preview=null,cursor=null,generation=0,sequence=0,screen='list',saving=false,historyBusy=false,listScroll=0;
const words={inherit:'Eredita',allow:'Consenti',deny:'Nega'},qualifications={captain:'Comandante',sailor:'Marinaio',inspector:'Ispettore'};
const node=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;return n;};
const state=d=>d.effective?'Consentito':'Non consentito';
const origin=d=>d.origin==='Eccezione individuale'?'Da eccezione individuale':d.origin.startsWith('Regola')?'Da '+d.origin.toLowerCase():d.origin;
const describe=d=>state(d)+' · '+origin(d);
const reasons=d=>(d.reasons||[]).map(r=>r==='Richiede Accesso.'?'Richiede l’accesso alle Discussioni.':r).join(' ');
const valid=(g,s)=>g===generation&&s===sequence&&screen==='edit'&&!!selected;
function effectText(row,result){
 const before=state(result.before),after=state(result.after);
 const transition=before===after?'Resta '+after.toLowerCase()+':':'Da '+before.toLowerCase()+' a '+after.toLowerCase()+':';
 if(result.after.effective)return transition+' potrà '+row.effect+'.'+(row.id==='documents.manage'?' La scrittura richiede comunque la presa visione amministrativa.':'');
 if(result.after.requested)return transition+' l’eccezione non rende ancora disponibile l’accesso. '+(reasons(result.after)||'Restano necessari i vincoli previsti.');
 return transition+' non potrà '+row.effect+'.';
}
async function api(path='',body){
 const res=await fetch('/api/admin/permissions'+path,{cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
 const json=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(Error(json.error||'Permessi non disponibili.'),{status:res.status});return json;
}
function status(s){$('permission-status').textContent=s;}
function view(next,title){screen=next;$('permission-title').textContent=title;$('permission-rules').hidden=next!=='list';$('permission-edit').hidden=next!=='edit';$('permission-history').hidden=next!=='history';$('permission-body').scrollTop=0;}
function resetEditor(){++sequence;selected=null;preview=null;$('permission-impact-text').textContent='';$('permission-retry-preview').hidden=true;$('permission-save').disabled=true;}
function clear(){++generation;target=null;data=null;resetEditor();cursor=null;historyBusy=false;listScroll=0;view('list','Permessi utente');$('permission-list').replaceChildren();$('permission-history-list').replaceChildren();$('permission-target').textContent='';status('');}
function render(){
 const list=$('permission-list');list.replaceChildren();let area=null;
 for(const x of data.entries){
  if(x.area!==area){area=x.area;list.append(node('h3',area));}
  const row=node(x.editable?'button':'div','','btn btn-secondary permission-row');row.dataset.permissionId=x.id;
  const label=node('span','','permission-row-text');label.append(node('strong',x.label),node('small',describe(x.decision)));row.append(label);
  if(x.editable){row.type='button';row.setAttribute('aria-label',x.area+' · '+x.label+' · '+describe(x.decision));row.insertAdjacentHTML('beforeend','<svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-chevron-right"/></svg>');row.addEventListener('click',()=>edit(x));}
  else row.setAttribute('aria-disabled','true');
  list.append(row);
 }
 $('permission-history-open').disabled=!data.canAudit;
}
function focusRow(id){const row=[...$('permission-list').querySelectorAll('[data-permission-id]')].find(n=>n.dataset.permissionId===id);$('permission-body').scrollTop=listScroll;if(row){row.focus({preventScroll:true});row.scrollIntoView({block:'nearest'});}else $('permission-title').focus({preventScroll:true});}
function listView(id=null){resetEditor();view('list','Permessi utente');if(data)render();if(id)focusRow(id);}
async function fetchPanel(){return api('?targetType=exception&targetKey='+target.key);}
async function load(id=null,message=''){
 const token=++generation;resetEditor();view('list','Permessi utente');status('Caricamento permessi…');$('permission-list').replaceChildren();$('permission-history-open').disabled=true;$('permission-reload').hidden=true;
 try{const result=await withLoading('Caricamento permessi…',fetchPanel);if(token!==generation||!target)return;data=result;render();status(message);if(id)focusRow(id);}
 catch(e){if(token===generation){data=null;status(e.message);$('permission-reload').hidden=false;}}
}
export function openUserPermissions(u,b){
 if(!openDetailDialog('permission-dialog',b))return;
 target={key:Number(u.id)};listScroll=0;$('permission-target').textContent=[u.nome+' '+u.cognome,qualifications[u.professional_role]||'Qualifica non disponibile'].join(' · ');
 void load();
}
export function closePermissionPanel(){if($('permission-dialog')?.open)closeDetailDialog({navigate:true});}
function currentText(row){return 'Ora: '+describe(row.decision)+(row.decision.requested&&!row.decision.effective?' · '+reasons(row.decision):'');}
function edit(row){
 if(saving||!row.editable)return;listScroll=$('permission-body').scrollTop;selected=row;preview=null;status('');
 view('edit',row.area+' · '+row.label);$('permission-current').textContent=currentText(row);$('permission-note').textContent=row.note||'';
 $('permission-mode').value=row.mode;syncChoicePicker('permission-mode');$('permission-title').focus({preventScroll:true});void verify();
}
function body(){return {targetType:'exception',targetKey:target.key,capability:selected.id,mode:$('permission-mode').value,revision:data.revision};}
function updateSave(){ $('permission-save').disabled=saving||!preview||preview.result.previous===preview.result.next; }
async function conflict(g,id,wanted){
 if(g!==generation||screen!=='edit')return;
 try{const fresh=await withLoading('Aggiornamento permessi…',fetchPanel);if(g!==generation||screen!=='edit')return;data=fresh;selected=fresh.entries.find(r=>r.id===id);if(!selected?.editable){listView(id);status('Il permesso non è più modificabile.');return;}
 $('permission-current').textContent=currentText(selected);$('permission-mode').value=wanted;syncChoicePicker('permission-mode');await verify(false,'Le regole sono cambiate. Controlla la nuova anteprima prima di salvare.');
 }catch(e){if(g===generation){status(e.message);$('permission-retry-preview').hidden=false;}}
}
async function verify(recover=true,message=''){
 if(screen!=='edit'||!selected||!data)return;
 const payload=body(),g=generation,s=++sequence;preview=null;updateSave();$('permission-retry-preview').hidden=true;status(message);$('permission-impact-text').textContent='Calcolo dell’effetto…';
 try{const result=await withLoading('Aggiornamento anteprima…',()=>api('/preview',payload));if(!valid(g,s))return;preview={payload,result};$('permission-impact-text').textContent=effectText(selected,result);updateSave();}
 catch(e){if(!valid(g,s))return;$('permission-impact-text').textContent='Anteprima non disponibile.';status(e.message);if(e.status===409&&recover)await conflict(g,payload.capability,payload.mode);else $('permission-retry-preview').hidden=false;}
}
function cancel(){if(saving)return;const id=selected?.id;listView(id);status('');}
const sameEffect=(a,b)=>a.previous===b.previous&&a.next===b.next&&a.before.effective===b.before.effective&&a.after.effective===b.after.effective&&a.after.requested===b.after.requested&&JSON.stringify(a.after.reasons)===JSON.stringify(b.after.reasons);
async function save(){
 if(!preview||saving||screen!=='edit'||JSON.stringify(body())!==JSON.stringify(preview.payload))return;
 const initial=preview,payload=initial.payload,g=generation,s=sequence,id=selected.id,mode=$('permission-mode'),close=$('permission-dialog').querySelector('form[method="dialog"] button');
 const release=beginAction($('permission-save'),'Salvataggio…',[mode,$('permission-cancel'),close]);if(!release)return;
 saving=true;syncChoicePicker('permission-mode');status('');let saved=false;
 try{
  const verified=await api('/preview',payload);if(!valid(g,s))return;
  if(!sameEffect(initial.result,verified)){preview={payload,result:verified};$('permission-impact-text').textContent=effectText(selected,verified);status('L’effetto è cambiato. Controlla la nuova anteprima prima di salvare.');return;}
  await api('',payload);saved=true;if(!valid(g,s))return;
 }catch(e){if(valid(g,s)){status(e.message);if(e.status===409){preview=null;await conflict(g,id,payload.mode);}}}
 finally{saving=false;release();syncChoicePicker('permission-mode');updateSave();}
 if(saved&&valid(g,s)){await load(id,'Regola salvata e registrata.');showNotice('Permesso salvato.');}
}
async function historyPage(more=false){
 if(!target||historyBusy||saving)return;historyBusy=true;const token=generation;
 if(!more){listScroll=$('permission-body').scrollTop;view('history','Registro modifiche');cursor=null;$('permission-history-list').replaceChildren();$('permission-title').focus({preventScroll:true});}
 try{const result=await withLoading('Caricamento registro…',()=>api('/history?targetKey='+target.key+(cursor?'&before='+cursor:'')));if(token!==generation||screen!=='history')return;
  for(const e of result.items){const row=node('article','','machine-change-entry');row.append(node('strong',e.action_label),node('small',words[e.previous_mode]+' → '+words[e.next_mode]),node('small',e.actor_label+' · '+e.created_at+' UTC'));$('permission-history-list').append(row);}
  if(!$('permission-history-list').children.length)$('permission-history-list').append(node('p','Nessuna modifica registrata.','muted'));
  cursor=result.nextBefore;$('permission-history-more').hidden=!cursor;status('');
 }catch(e){if(token===generation&&screen==='history')status(e.message);}finally{if(token===generation)historyBusy=false;}
}
function backHistory(){view('list','Permessi utente');status('');$('permission-body').scrollTop=listScroll;$('permission-history-open').focus({preventScroll:true});}
export function initPermissionPanel(){
 setupChoicePicker('permission-mode');
 $('permission-dialog').addEventListener('detailclosed',()=>{closeChoicePickers();clear();});
 $('permission-dialog').addEventListener('cancel',e=>{if(saving||screen!=='list'){e.preventDefault();e.stopImmediatePropagation();if(!saving){if(screen==='edit')cancel();else backHistory();}}},true);
 $('permission-mode').addEventListener('change',()=>void verify());
 $('permission-retry-preview').addEventListener('click',()=>void verify());$('permission-reload').addEventListener('click',()=>void load());
 $('permission-save').addEventListener('click',save);$('permission-cancel').addEventListener('click',cancel);
 $('permission-history-open').addEventListener('click',()=>historyPage());$('permission-history-more').addEventListener('click',()=>historyPage(true));$('permission-history-back').addEventListener('click',backHistory);
}
