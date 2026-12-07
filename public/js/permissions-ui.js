import {openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';
import {setupChoicePicker,syncChoicePicker,closeChoicePickers} from './choice-picker.js?v=5';
import {withLoading,beginAction,showNotice} from './ui-feedback.js';
const $=id=>document.getElementById(id);
let target=null,data=null,selected=null,preview=null,cursor=null,generation=0,busy=false;
const words={inherit:'Eredita',allow:'Consenti',deny:'Nega'};
const node=(tag,value,cls)=>{const n=document.createElement(tag);n.textContent=value;if(cls)n.className=cls;return n;};
const describe=d=>(d.effective?'Consentito':'Non consentito')+' · '+d.origin+(d.reasons?.length?' · '+d.reasons.join(' '):'');
async function api(path='',body){
 const res=await fetch('/api/admin/permissions'+path,{cache:'no-store',...(body===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}),signal:AbortSignal.timeout(20000)});
 const json=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(Error(json.error||'Permessi non disponibili.'),{status:res.status});return json;
}
function status(s){$('permission-status').textContent=s;}
function resetEditor(){selected=null;preview=null;$('permission-edit').hidden=true;$('permission-impact').hidden=true;$('permission-impact-text').textContent='';}
function clear(){++generation;target=null;data=null;resetEditor();cursor=null;$('permission-list').replaceChildren();$('permission-history-list').replaceChildren();$('permission-target').textContent='';status('');}
function render(){
 const list=$('permission-list');list.replaceChildren();let area=null;
 for(const x of data.entries){
  if(x.area!==area){area=x.area;list.append(node('h3',area));}
  const row=node('article','','machine-change-entry');row.dataset.permissionId=x.id;
  row.append(node('strong',x.label),node('small',describe(x.decision)),node('small','Regola: '+words[x.mode]));
  if(x.note)row.append(node('small',x.note));
  if(x.editable){const b=node('button','Modifica permesso','btn btn-secondary btn-sm');b.type='button';b.setAttribute('aria-label','Modifica permesso: '+x.area+' · '+x.label);b.addEventListener('click',()=>edit(x));row.append(b);}
  list.append(row);
 }
}
async function load(){
 const t=target,token=++generation;resetEditor();status('Caricamento permessi…');$('permission-list').replaceChildren();
 try{const result=await withLoading('Caricamento permessi…',()=>api('?targetType=exception&targetKey='+t.key));if(token!==generation||!target)return;data=result;status('');render();}
 catch(e){if(token===generation){data=null;status(e.message);}}
}
export function openUserPermissions(u,b){
 if(!openDetailDialog('permission-dialog',b))return;
 target={key:Number(u.id)};$('permission-target').textContent=u.nome+' '+u.cognome+' · '+u.matricola;
 $('permission-rules').hidden=false;$('permission-history').hidden=true;void load();
}
export function closePermissionPanel(){if($('permission-dialog')?.open)closeDetailDialog({navigate:true});}
function edit(row){
 selected=row;preview=null;$('permission-action').textContent=row.area+' · '+row.label;$('permission-current').textContent=describe(row.decision);
 $('permission-mode').value=row.mode;syncChoicePicker('permission-mode');$('permission-impact').hidden=true;$('permission-edit').hidden=false;
 $('permission-edit').scrollIntoView({block:'start'});$('permission-mode-trigger').focus({preventScroll:true});
}
function body(){return {targetType:'exception',targetKey:target.key,capability:selected.id,mode:$('permission-mode').value,revision:data.revision};}
async function verify(){
 if(!selected||!data||busy)return;const payload=body(),release=beginAction($('permission-preview'),'Verifica modifica…');if(!release)return;busy=true;const token=generation;
 try{const result=await api('/preview',payload);if(token!==generation)return;preview={payload,result};$('permission-impact-text').textContent=result.statement;$('permission-impact').hidden=false;$('permission-save').disabled=result.previous===result.next;status('');}
 catch(e){status(e.message);if(e.status===409)await load();}finally{busy=false;release();}
}
async function save(){
 if(!preview||busy||JSON.stringify(body())!==JSON.stringify(preview.payload))return;
 const release=beginAction($('permission-save'),'Salvataggio…');if(!release)return;busy=true;const token=generation;
 try{await api('',preview.payload);if(token!==generation)return;await load();status('Regola salvata e registrata.');showNotice('Permesso salvato.');}
 catch(e){if(e.status===409)await load();status(e.message);}finally{busy=false;release();}
}
async function historyPage(more=false){
 if(!target||busy)return;busy=true;const token=generation;
 $('permission-rules').hidden=true;$('permission-history').hidden=false;
 if(!more){cursor=null;$('permission-history-list').replaceChildren();}
 try{const result=await withLoading('Caricamento registro…',()=>api('/history?targetKey='+target.key+(cursor?'&before='+cursor:'')));if(token!==generation)return;
  for(const e of result.items){const row=node('article','','machine-change-entry');row.append(node('strong',e.action_label),node('small',words[e.previous_mode]+' → '+words[e.next_mode]),node('small',e.actor_label+' · '+e.created_at+' UTC'));$('permission-history-list').append(row);}
  if(!$('permission-history-list').children.length)$('permission-history-list').append(node('p','Nessuna modifica registrata.','muted'));
  cursor=result.nextBefore;$('permission-history-more').hidden=!cursor;status('');
 }catch(e){status(e.message);}finally{busy=false;}
}
export function initPermissionPanel(){
 setupChoicePicker('permission-mode');
 $('permission-dialog').addEventListener('detailclosed',()=>{closeChoicePickers();clear();});
 $('permission-mode').addEventListener('change',()=>{preview=null;$('permission-impact').hidden=true;});
 $('permission-preview').addEventListener('click',verify);$('permission-save').addEventListener('click',save);$('permission-cancel').addEventListener('click',resetEditor);
 $('permission-history-open').addEventListener('click',()=>historyPage());$('permission-history-more').addEventListener('click',()=>historyPage(true));$('permission-history-back').addEventListener('click',()=>{$('permission-history').hidden=true;$('permission-rules').hidden=false;void load();});
}
