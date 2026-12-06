import {beginAction,askConfirm,showNotice,beginLoading} from './ui-feedback.js';
import {setupChoicePicker} from './choice-picker.js?v=5';
import {initDetailDialogs,openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';
import {initHeaderNavigation} from './header-navigation.js?v=2';
import {applyAccountTheme,fetchThemeAccount,saveAccountTheme} from './account-theme.js?v=60';
const $=id=>document.getElementById(id),list=$('documents-list'),status=$('documents-status'),form=$('documents-form'),editor=$('documents-editor'),management=new URLSearchParams(location.search).get('gestione')==='1';
let revision,items=[],editing=null,busy=false,account=null,ready=false,loading=null;
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const icon=name=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS(svg.namespaceURI,'use');svg.setAttribute('class','ic');svg.setAttribute('aria-hidden','true');use.setAttribute('href','/icons/sprite.svg#i-'+name);svg.append(use);return svg;};
const button=(text,action,cls='btn btn-secondary',glyph)=>{const b=make('button',null,cls);b.type='button';if(glyph)b.append(icon(glyph));b.append(make('span',text));b.addEventListener('click',()=>action(b));return b;};
async function api(path='',options={}){
 const res=await fetch('/api/documents'+path,{cache:'no-store',...options});
 if(res.status===401){list.replaceChildren();location.replace('/login.html?returnTo=%2Fdocumenti');throw Error('Sessione scaduta.');}
 const data=await res.json().catch(()=>({}));if(!res.ok)throw Error(data.error||'Operazione non riuscita.');return data;
}
const fileURL=id=>'/api/documents/'+encodeURIComponent(id)+'/file';
const size=n=>n>=1024*1024?(n/(1024*1024)).toLocaleString('it-IT',{maximumFractionDigits:1})+' MB':Math.ceil(n/1024)+' KB';
function reset(){editing=null;form.reset();$('document-visible').checked=true;$('document-file-name').textContent='Nessun file selezionato';$('documents-edit-title').textContent='Aggiungi documento';$('document-cancel').hidden=true;}
function edit(d){editing=d;$('document-title').value=d.title;$('document-description').value=d.description;$('document-visible').checked=d.visible;$('document-file').value='';$('document-file-name').textContent='File attuale: '+size(d.size)+' · scegli un file solo per sostituirlo';$('documents-edit-title').textContent='Modifica documento';$('document-cancel').hidden=false;editor.scrollIntoView({block:'start'});$('document-title').focus();}
const preview=$('document-preview'),image=$('document-preview-image'),area=$('document-preview-area'),zoom=$('document-zoom');
function setZoom(on){area.dataset.zoom=String(on);zoom.setAttribute('aria-pressed',String(on));zoom.textContent=on?'Riduci':'Ingrandisci';}
function viewImage(d,b){$('document-preview-title').textContent=d.title;image.alt=d.title;$('document-preview-status').textContent='Caricamento immagine…';$('document-open-original').href=fileURL(d.id);setZoom(false);if(openDetailDialog(preview,b))image.src=fileURL(d.id);}
image.addEventListener('load',()=>{$('document-preview-status').textContent='';});
image.addEventListener('error',()=>{$('document-preview-status').textContent='Immagine non disponibile. Riprova.';});
preview.addEventListener('detailclosed',()=>{image.removeAttribute('src');setZoom(false);});
zoom.addEventListener('click',()=>setZoom(area.dataset.zoom!=='true'));
function render(){
 list.replaceChildren();if(!ready)return;
 const filter=$('documents-filter').value;
 const visible=items.filter(d=>(management||d.visible)&&(filter==='all'||(filter==='pdf')===(d.mime==='application/pdf')));
 status.textContent=visible.length?visible.length+' '+(visible.length===1?'documento':'documenti'):items.length?'Nessun risultato per il filtro selezionato.':management?'Nessun documento. Aggiungi il primo file.':'Nessun documento disponibile.';
 visible.forEach(d=>{
  const i=items.findIndex(x=>x.id===d.id),row=make('article',null,'surface document-row');row.dataset.documentId=d.id;
  const type=make('p',(d.mime==='application/pdf'?'PDF':'Immagine')+' · '+size(d.size)+(management&&!d.visible?' · Nascosto':''),'measurement-meta');
  row.append(make('h2',d.title),type);if(d.description)row.append(make('p',d.description,'muted'));
  const actions=make('div',null,'shift-form-actions');
  if(d.mime==='application/pdf'){
   const open=make('a',null,'btn btn-primary');
   open.href=fileURL(d.id);open.target='_blank';open.rel='noopener';
   open.setAttribute('aria-label','Apri file PDF: '+d.title+' (nuova scheda)');
   open.append(icon('file-pdf'),make('span','Apri file'));
   actions.append(open);
  }else{
   const open=button('Apri file',b=>viewImage(d,b),'btn btn-primary','file-image');
   open.setAttribute('aria-label','Apri file immagine: '+d.title);
   open.setAttribute('aria-haspopup','dialog');
   actions.append(open);
  }
  if(management){actions.append(button('Modifica',()=>edit(d)),button('Elimina',async b=>{if(await askConfirm('Rimuovere '+d.title+' dalla raccolta?','Elimina'))await mutate(b,'/'+d.id,{method:'DELETE'});},'btn btn-secondary','trash'));
   for(const [delta,label,glyph] of [[-1,'Sposta su',null],[1,'Sposta giù',null]]){const move=button(label,async b=>{const ids=items.map(x=>x.id);[ids[i],ids[i+delta]]=[ids[i+delta],ids[i]];await mutate(b,'/order',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});},'btn btn-secondary',glyph);move.disabled=i+delta<0||i+delta>=items.length;move.setAttribute('aria-label',label+' '+d.title);actions.append(move);}
  }row.append(actions);list.append(row);
 });
}
async function load(){
 if(loading)return loading;
 loading=(async()=>{const next=await fetchThemeAccount();if(account&&account.id!==next.id){list.replaceChildren();location.reload();return;}account=next;applyAccountTheme(next.theme);const data=await api(management?'?gestione=1':'');revision=data.revision;items=data.items;if(management&&!data.admin)throw Error('Accesso riservato agli amministratori.');$('documents-manage').hidden=next.role!=='admin'||management;$('documents-consult').hidden=!management;editor.hidden=!management;ready=true;render();})().finally(()=>{loading=null;});return loading;
}
async function refresh(){const done=beginLoading('Caricamento documenti…');try{await load();}catch(e){if(e.status===401)location.replace('/login.html?returnTo=%2Fdocumenti');ready=false;list.replaceChildren();status.textContent=e.message;status.setAttribute('role','alert');}finally{done();}}
async function mutate(b,path,options){
 if(busy)return;busy=true;const finish=beginAction(b,'Salvataggio documento…',[...form.querySelectorAll('input,textarea,button'),...list.querySelectorAll('button')]);
 try{await api(path,{...options,headers:{...options.headers,'X-Documents-Revision':String(revision),'X-Documents-Account':String(account.id)}});reset();await load();showNotice('Raccolta aggiornata.');}
 catch(e){showNotice(e.message,'error');try{await load();}catch{ready=false;list.replaceChildren();status.textContent=e.message;}}
 finally{finish?.();busy=false;}
}
$('document-pick').addEventListener('click',()=>$('document-file').click());
$('document-file').addEventListener('change',()=>{const f=$('document-file').files[0];$('document-file-name').textContent=f?f.name+' · '+size(f.size):editing?'File attuale: '+size(editing.size):'Nessun file selezionato';});
form.addEventListener('submit',async e=>{e.preventDefault();const file=$('document-file').files[0],meta={title:$('document-title').value.trim(),description:$('document-description').value.trim(),visible:$('document-visible').checked};if(!file&&!editing){showNotice('Scegli un file.','error');$('document-pick').focus();return;}if(file&&file.size>15*1024*1024){showNotice('Il file supera 15 MB.','error');return;}
 if(file)await mutate($('document-save'),editing?'/'+editing.id+'/file':'',{method:editing?'PUT':'POST',headers:{'Content-Type':'application/octet-stream','X-Documents-Metadata':btoa(Array.from(new TextEncoder().encode(JSON.stringify(meta)),n=>String.fromCharCode(n)).join(''))},body:file});
 else await mutate($('document-save'),'/'+editing.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(meta)});
});
$('document-cancel').addEventListener('click',reset);
$('documents-back').href=management?'/documenti':'/';
if(management)$('documents-title').textContent='Gestisci documenti';
initHeaderNavigation();initDetailDialogs();setupChoicePicker('documents-filter');
$('documents-filter').addEventListener('change',render);
for(const id of ['documents-back','documents-home'])$(id).addEventListener('click',e=>{if(closeDetailDialog())e.preventDefault();});
$('documents-refresh').addEventListener('click',refresh);
$('documents-theme').addEventListener('click',async()=>{if(!account||busy)return;const b=$('documents-theme'),finish=beginAction(b,'Salvataggio tema…');if(!finish)return;try{const next=document.documentElement.dataset.theme==='dark'?'light':'dark';applyAccountTheme(await saveAccountTheme(account.id,next));}catch(e){showNotice(e.message,'error');}finally{finish();}});
window.addEventListener('pagehide',()=>{image.removeAttribute('src');list.replaceChildren();});
window.addEventListener('pageshow',e=>{if(e.persisted){list.replaceChildren();void refresh();}});
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!busy)void refresh();});
await refresh();
