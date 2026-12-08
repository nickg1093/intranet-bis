import {beginAction,askConfirm,showNotice,beginLoading} from './ui-feedback.js';
import {setupChoicePicker,syncChoicePicker} from './choice-picker.js?v=7';
import {openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';
import {fetchThemeAccount} from './account-theme.js?v=60';
import {openPdf,paintPdfPage,paintThumbnail,fetchDocument} from './documents-render.js?v=1';

const $=id=>document.getElementById(id);
let list,status,form,editor,preview,image,area,zoom,canvasHost;
let revision,items=[],editing=null,busy=false,account=null,ready=false,loading=null,access=null,collectionPermissions={},accessFlight=null;
let active=false,management=false,epoch=0,loadAbort=null,initialized=false,changeMode=()=>{};
let observer=null,thumbQueue=[],thumbAbort=null,thumbRunning=false,thumbEpoch=0;
let previewAbort=null,pdf=null,previewItem=null,pageNumber=1,painting=false,sessionChannel=null;
const make=(tag,text,cls)=>{const n=document.createElement(tag);if(text)n.textContent=text;if(cls)n.className=cls;return n;};
const icon=name=>{const svg=document.createElementNS('http://www.w3.org/2000/svg','svg'),use=document.createElementNS(svg.namespaceURI,'use');svg.setAttribute('class','ic');svg.setAttribute('aria-hidden','true');use.setAttribute('href','/icons/sprite.svg#i-'+name);svg.append(use);return svg;};
const button=(text,action,cls='btn btn-secondary',glyph)=>{const b=make('button',null,cls);b.type='button';if(glyph)b.append(icon(glyph));b.append(make('span',text));b.addEventListener('click',()=>action(b));return b;};
async function api(path='',options={}){
 const res=await fetch('/api/documents'+path,{cache:'no-store',...options});
 if(res.status===401){sessionExpired();throw Object.assign(Error('Sessione scaduta.'),{status:401});}
 const data=await res.json().catch(()=>({}));if(!res.ok)throw Object.assign(Error(data.error||'Operazione non riuscita.'),{status:res.status});return data;
}
const fileURL=id=>'/api/documents/'+encodeURIComponent(id)+'/file';
const size=n=>n>=1024*1024?(n/(1024*1024)).toLocaleString('it-IT',{maximumFractionDigits:1})+' MB':Math.ceil(n/1024)+' KB';
function reset(){editing=null;form.reset();$('document-visible').checked=Boolean(collectionPermissions.publish);$('document-file-name').textContent='Nessun file selezionato';$('documents-edit-title').textContent='Aggiungi documento';$('document-cancel').hidden=true;syncEditor();}
function syncEditor(){const p=editing?.permissions||{};editor.hidden=!management||!ready||(!editing&&!collectionPermissions.upload);$('document-title').disabled=Boolean(editing&&!p.edit);$('document-description').disabled=Boolean(editing&&!p.edit);$('document-file').disabled=$('document-pick').disabled=Boolean(editing&&!p.replace);$('document-visible').disabled=editing?!(editing.visible?p.hide:p.publish):!collectionPermissions.publish;}
function edit(d){editing=d;$('document-title').value=d.title;$('document-description').value=d.description;$('document-visible').checked=d.visible;$('document-file').value='';$('document-file-name').textContent='File attuale: '+size(d.size)+' · scegli un file solo per sostituirlo';$('documents-edit-title').textContent='Modifica documento';$('document-cancel').hidden=false;syncEditor();editor.scrollIntoView({block:'start'});$('document-title').focus();}

function setStatus(message,error=false){status.setAttribute('role',error?'alert':'status');status.textContent=message;}
function fileDownloadURL(id){return '/api/documents/'+encodeURIComponent(id)+'/download';}
function sessionExpired(){deactivateDocuments(true);location.replace('/login.html?returnTo=%2Fdocumenti');}
function stopThumbnails(){
 ++thumbEpoch;observer?.disconnect();observer=null;thumbQueue=[];
 thumbAbort?.abort();thumbAbort=null;
}
function scheduleThumbnails(){
 stopThumbnails();if(!active||!ready||preview.open||document.hidden)return;
 const pending=[...list.querySelectorAll('[data-thumb-state="pending"]')];
 const enqueue=node=>{if(!node.isConnected||node.dataset.thumbState!=='pending')return;observer?.unobserve(node);thumbQueue.push(node);};
 if(typeof IntersectionObserver==='function'){
  observer=new IntersectionObserver(entries=>{
   for(const entry of entries)if(entry.isIntersecting)enqueue(entry.target);
   void runThumbnails();
  },{rootMargin:'120px'});
  pending.forEach(node=>observer.observe(node));
 }else{pending.forEach(enqueue);void runThumbnails();}
}
async function runThumbnails(){
 if(thumbRunning||!active||preview.open||document.hidden)return;
 thumbRunning=true;
 try{
  while(thumbQueue.length&&active&&!preview.open&&!document.hidden){
   const host=thumbQueue.shift(),generation=thumbEpoch;
   if(!host.isConnected||host.dataset.thumbState!=='pending')continue;
   const d=items.find(item=>item.id===host.dataset.documentId);if(!d)continue;
   const abort=new AbortController();thumbAbort=abort;
   const canvas=host.querySelector('canvas'),fallback=host.querySelector('.document-thumb-fallback');
   try{
    await paintThumbnail(d,canvas,fileURL(d.id),abort.signal);
    if(generation!==thumbEpoch||abort.signal.aborted||!host.isConnected)continue;
    host.dataset.thumbState='ready';canvas.hidden=false;fallback.hidden=true;
   }catch(error){
    if(generation!==thumbEpoch||abort.signal.aborted||!host.isConnected)continue;
    if(error.status===401){sessionExpired();return;}
    canvas.width=0;canvas.height=0;canvas.hidden=true;
    host.dataset.thumbState='unavailable';fallback.querySelector('span').textContent='Anteprima non disponibile';
   }finally{if(thumbAbort===abort)thumbAbort=null;}
  }
 }finally{thumbRunning=false;if(thumbQueue.length&&active&&!preview.open&&!document.hidden)void runThumbnails();}
}
function thumbnail(d){
 const b=button('',origin=>void openPreview(d,origin),'btn btn-secondary document-thumbnail');
 b.replaceChildren();b.dataset.documentId=d.id;b.dataset.thumbState='pending';
 b.setAttribute('aria-label','Anteprima: '+d.title);b.setAttribute('aria-haspopup','dialog');
 const canvas=make('canvas');canvas.hidden=true;canvas.setAttribute('aria-hidden','true');
 const fallback=make('span',null,'document-thumb-fallback');
 fallback.append(icon(d.mime==='application/pdf'?'file-pdf':'file-image'),make('span','Anteprima'));
 b.append(canvas,fallback);return b;
}
function setZoom(on){
 area.dataset.zoom=String(on);zoom.setAttribute('aria-pressed',String(on));zoom.textContent=on?'Riduci':'Ingrandisci';
}
function clearPreview(){
 previewAbort?.abort();previewAbort=null;pdf?.close();pdf=null;previewItem=null;painting=false;
 image.onload=null;image.onerror=null;image.removeAttribute('src');image.alt='';image.hidden=true;
 for(const canvas of canvasHost.querySelectorAll('canvas')){canvas.width=0;canvas.height=0;}
 canvasHost.replaceChildren();canvasHost.hidden=true;
 $('document-pdf-controls').hidden=true;$('document-page-number').textContent='';
 $('document-preview-status').textContent='';$('document-open-original').removeAttribute('href');
 $('document-preview-retry').hidden=true;zoom.disabled=true;setZoom(false);
}
function previewError(message){
 $('document-preview-status').textContent=message;
 $('document-preview-retry').hidden=false;
 zoom.disabled=true;image.hidden=true;canvasHost.hidden=true;$('document-pdf-controls').hidden=true;
}
async function renderPdfPage(number){
 if(!pdf||!previewAbort||painting)return;
 const abort=previewAbort;painting=true;
 const statusNode=$('document-preview-status'),controls=$('document-pdf-controls'),prev=$('document-page-prev'),next=$('document-page-next');
 prev.disabled=true;next.disabled=true;zoom.disabled=true;statusNode.textContent='Caricamento pagina…';
 const canvas=make('canvas');canvas.setAttribute('role','img');canvas.setAttribute('aria-label','Pagina '+number+' di '+pdf.doc.numPages);
 const end=beginLoading('Caricamento pagina PDF…');
 try{
  const width=Math.min(2000,Math.max(320,area.clientWidth)*Math.min(3,Math.max(1.8,window.devicePixelRatio||1)));
  await paintPdfPage(pdf.doc,number,canvas,width,2600,abort.signal);
  if(abort!==previewAbort||abort.signal.aborted)return;
  for(const old of canvasHost.querySelectorAll('canvas')){old.width=0;old.height=0;}
  canvasHost.replaceChildren(canvas);canvasHost.hidden=false;pageNumber=number;
  $('document-page-number').textContent='Pagina '+number+' di '+pdf.doc.numPages;
  statusNode.textContent='';controls.hidden=false;prev.disabled=number<=1;next.disabled=number>=pdf.doc.numPages;
  zoom.disabled=false;$('document-preview-retry').hidden=true;area.scrollTop=0;area.scrollLeft=0;
 }catch(error){
  if(abort===previewAbort&&!abort.signal.aborted)previewError('Anteprima PDF non disponibile. Puoi scaricare il PDF.');
 }finally{end();if(abort===previewAbort)painting=false;}
}
async function loadPreview(d){
 clearPreview();previewItem=d;
 const abort=new AbortController();previewAbort=abort;
 const isPdf=d.mime==='application/pdf';
 $('document-preview-title').textContent=d.title;
 $('document-download-label').textContent=isPdf?'Scarica PDF':'Scarica immagine';
 $('document-open-original').hidden=!d.permissions?.download;if(d.permissions?.download)$('document-open-original').href=fileDownloadURL(d.id);
 $('document-preview-status').textContent=isPdf?'Caricamento PDF…':'Caricamento immagine…';
 const end=beginLoading(isPdf?'Caricamento PDF…':'Caricamento immagine…');
 try{
  if(!isPdf){
   const response=await fetchDocument(fileURL(d.id),abort.signal);
   const blob=await response.blob();abort.signal.throwIfAborted();
   // A data URL exists only on the active modal's image, never in storage.
   const data=await new Promise((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);
   });
   if(abort!==previewAbort||abort.signal.aborted)return;
   image.alt=d.title;image.src=data;await image.decode();
   if(abort!==previewAbort||abort.signal.aborted)return;
   image.hidden=false;$('document-preview-status').textContent='';zoom.disabled=false;
  }else{
   const opened=await openPdf(fileURL(d.id),abort.signal);
   if(abort!==previewAbort||abort.signal.aborted){opened.close();return;}
   pdf=opened;pageNumber=1;await renderPdfPage(1);
  }
 }catch(error){
  if(abort!==previewAbort||abort.signal.aborted)return;
  if(error.status===401){sessionExpired();return;}
  previewError(isPdf?'Anteprima PDF non disponibile. Puoi scaricare il PDF.':'Anteprima immagine non disponibile. Puoi scaricare il file.');
 }finally{end();}
}
async function openPreview(d,origin){
 if(!active||busy||!ready||preview.open||!d.permissions?.preview)return;
 stopThumbnails();$('document-preview-title').textContent=d.title;
 if(!openDetailDialog(preview,origin)){scheduleThumbnails();return;}
 await loadPreview(d);
}
function render(){
 stopThumbnails();list.replaceChildren();if(!ready||!active)return;
 const filter=$('documents-filter').value,query=$('documents-search').value.trim().toLocaleLowerCase('it');
 const visible=items.filter(d=>(management||d.visible)&&(filter==='all'||(filter==='pdf')===(d.mime==='application/pdf'))&&(!query||(d.title+' '+d.description).toLocaleLowerCase('it').includes(query)));
 setStatus(visible.length?visible.length+' '+(visible.length===1?'documento':'documenti'):items.length?'Nessun risultato per i filtri selezionati.':management?'Nessun documento. Aggiungi il primo file.':'Nessun documento disponibile.');
 for(const d of visible){
  const i=items.findIndex(x=>x.id===d.id),row=make('article',null,'surface document-row');row.dataset.documentId=d.id;
  const isPdf=d.mime==='application/pdf',type=make('p',(isPdf?'PDF':'Immagine')+' · '+size(d.size)+(management&&!d.visible?' · Nascosto':''),'measurement-meta');
  row.append(make('h2',d.title),type);if(d.description)row.append(make('p',d.description,'muted'));
  if(d.permissions?.preview)row.append(thumbnail(d));
  const actions=make('div',null,'shift-form-actions');
  const open=button('Apri file',b=>void openPreview(d,b),'btn btn-primary',isPdf?'file-pdf':'file-image');
  open.setAttribute('aria-label','Apri file '+(isPdf?'PDF: ':'immagine: ')+d.title);
  open.setAttribute('aria-haspopup','dialog');if(d.permissions?.preview)actions.append(open);else if(d.permissions?.download){const download=make('a','Scarica file','btn btn-primary');download.href=fileDownloadURL(d.id);actions.append(download);}if(actions.childElementCount)row.append(actions);
  if(management){
   const manage=make('div',null,'shift-form-actions document-manage-actions');
   manage.setAttribute('role','group');manage.setAttribute('aria-label','Gestione '+d.title);
   if(['edit','replace','publish','hide'].some(k=>d.permissions?.[k]))manage.append(button('Modifica',()=>edit(d)));
   if(d.permissions?.delete)manage.append(button('Elimina',async b=>{if(await askConfirm('Rimuovere '+d.title+' dalla raccolta?','Elimina'))await mutate(b,'/'+d.id,{method:'DELETE'});},'btn btn-secondary','trash'));
   if(collectionPermissions.reorder)for(const [delta,label] of [[-1,'Sposta su'],[1,'Sposta giù']]){
    const move=button(label,async b=>{const ids=items.map(x=>x.id);[ids[i],ids[i+delta]]=[ids[i+delta],ids[i]];await mutate(b,'/order',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});});
    move.disabled=i+delta<0||i+delta>=items.length;move.setAttribute('aria-label',label+' '+d.title);manage.append(move);
   }if(manage.childElementCount)row.append(manage);
  }list.append(row);
 }
 scheduleThumbnails();
}
async function load(){
 if(!active)return;
 if(loading)return loading;
 const generation=epoch,abort=new AbortController();loadAbort=abort;
 loading=(async()=>{
  const next=await fetchThemeAccount();if(!active||generation!==epoch||abort.signal.aborted)return;
  if(account&&account.id!==next.id){deactivateDocuments(true);location.reload();return;}
  account=next;
  const data=await api(management?'?gestione=1':'',{signal:abort.signal});
  if(!active||generation!==epoch||abort.signal.aborted)return;
  if(management&&!data.admin){
   management=false;const url=new URL(location.href);url.searchParams.delete('gestione');history.replaceState(history.state,'',url);
  }
  access={revision:data.authorization_revision,management_available:data.management_available,write_ack:data.write_ack};
  collectionPermissions=data.permissions||{};revision=data.revision;items=data.items;ready=true;
  $('documents-manage').hidden=!data.management_available||management;$('documents-consult').hidden=!management;
  reset();render();
 })().finally(()=>{if(loadAbort===abort){loading=null;loadAbort=null;}});
 return loading;
}
async function refresh(){
 if(!active||busy)return;
 const generation=epoch,end=beginLoading('Caricamento documenti…');
 try{await load();}
 catch(error){if(!active||generation!==epoch||error.name==='AbortError')return;if(error.status===401){sessionExpired();return;}ready=false;stopThumbnails();list.replaceChildren();setStatus(error.message,true);}
 finally{end();}
}
async function mutate(b,path,options){
 if(busy||!active||!management||!account)return;busy=true;const operationEpoch=epoch;const finish=beginAction(b,'Salvataggio documento…',[...form.querySelectorAll('input,textarea,button'),...list.querySelectorAll('button')]);
 try{await api(path,{...options,headers:{...options.headers,'X-Documents-Revision':String(revision),'X-Documents-Account':String(account.id)}});document.dispatchEvent(new Event('notificationrefresh'));if(active&&epoch===operationEpoch){reset();await load();showNotice('Raccolta aggiornata.');}}
 catch(e){if(active&&epoch===operationEpoch){showNotice(e.message,'error');try{await load();}catch{ready=false;stopThumbnails();list.replaceChildren();setStatus(e.message,true);}}}
 finally{finish?.();busy=false;}
}

export function deactivateDocuments(clearAccount=false){
 if(!initialized)return;
 if(!active&&!clearAccount)return;
 active=false;++epoch;loadAbort?.abort();loadAbort=null;loading=null;
 stopThumbnails();
 if(preview.open)closeDetailDialog({navigate:true});
 clearPreview();$('document-preview-title').textContent='';items=[];ready=false;revision=undefined;access=null;collectionPermissions={};
 list.replaceChildren();reset();editor.hidden=true;$('documents-manage').hidden=true;$('documents-consult').hidden=true;
 if(clearAccount){account=null;$('documents-search').value='';$('documents-filter').value='all';syncChoicePicker('documents-filter');}
}
export async function activateDocuments(manage=false){
 if(!initialized)initDocuments();
 if(active)deactivateDocuments();
 active=true;management=Boolean(manage);++epoch;setStatus('Caricamento documenti…');
 await refresh();
}
// A notification never bypasses the normal consultation list or the file ACL.
export function revealPublishedDocument(id){
 if(!active||!ready||!items.some(d=>d.id===id&&d.visible))throw Error('Documento non più disponibile. Ricarica la raccolta.');
 $('documents-search').value='';$('documents-filter').value='all';syncChoicePicker('documents-filter');render();
 const row=[...list.querySelectorAll('.document-row')].find(n=>n.dataset.documentId===id);
 if(!row)throw Error('Documento non più disponibile.');
 requestAnimationFrame(()=>{if(active&&row.isConnected){row.scrollIntoView({block:'center',behavior:'instant'});row.querySelector('button.btn-primary')?.focus({preventScroll:true});}});
}
export function endDocumentSession(){
 deactivateDocuments(true);
 try{sessionChannel?.postMessage({type:'logout'});}catch{}
}
// La revoca viene applicata non appena rilevata: elimina anteprime, immagini,
// canvas e bozze dal DOM prima della nuova richiesta. Il server resta autoritativo.
async function checkAccess(){
 if(!active||!ready||!access||accessFlight||document.hidden||busy)return;
 const generation=epoch,previous=access;
 const task=api('/access');accessFlight=task;
 try{
  const next=await task;if(!active||epoch!==generation||access!==previous)return;
  if(next.revision!==previous.revision||next.management_available!==previous.management_available||next.write_ack!==previous.write_ack){
   const manage=management;deactivateDocuments();await activateDocuments(manage&&next.management_available);
  }
 }catch(e){if(e.status===401)sessionExpired();}
 finally{if(accessFlight===task)accessFlight=null;}
}
export function initDocuments(options={}){
 if(initialized)return;
 initialized=true;changeMode=options.changeMode||changeMode;
 setInterval(()=>void checkAccess(),30000);
 list=$('documents-list');status=$('documents-status');form=$('documents-form');editor=$('documents-editor');
 preview=$('document-preview');image=$('document-preview-image');area=$('document-preview-area');zoom=$('document-zoom');canvasHost=$('document-preview-canvas');
 setupChoicePicker('documents-filter');
 $('documents-filter').addEventListener('change',render);
 $('documents-search').addEventListener('input',render);
 $('documents-manage').addEventListener('click',()=>{if(!busy)void changeMode(true);});
 $('documents-consult').addEventListener('click',()=>{if(!busy)void changeMode(false);});
 $('documents-refresh').addEventListener('click',()=>void refresh());
 preview.addEventListener('detailclosed',()=>{clearPreview();scheduleThumbnails();});
 zoom.addEventListener('click',()=>setZoom(area.dataset.zoom!=='true'));
 $('document-page-prev').addEventListener('click',()=>void renderPdfPage(Math.max(1,pageNumber-1)));
 $('document-page-next').addEventListener('click',()=>{if(pdf)void renderPdfPage(Math.min(pdf.doc.numPages,pageNumber+1));});
 $('document-preview-retry').addEventListener('click',()=>{if(previewItem)void loadPreview(previewItem);});
$('document-pick').addEventListener('click',()=>$('document-file').click());
$('document-file').addEventListener('change',()=>{const f=$('document-file').files[0];$('document-file-name').textContent=f?f.name+' · '+size(f.size):editing?'File attuale: '+size(editing.size):'Nessun file selezionato';});
form.addEventListener('submit',async e=>{e.preventDefault();const file=$('document-file').files[0],meta={title:$('document-title').value.trim(),description:$('document-description').value.trim(),visible:$('document-visible').checked};if(!file&&!editing){showNotice('Scegli un file.','error');$('document-pick').focus();return;}if(file&&file.size>15*1024*1024){showNotice('Il file supera 15 MB.','error');return;}
 if(file)await mutate($('document-save'),editing?'/'+editing.id+'/file':'',{method:editing?'PUT':'POST',headers:{'Content-Type':'application/octet-stream','X-Documents-Metadata':btoa(Array.from(new TextEncoder().encode(JSON.stringify(meta)),n=>String.fromCharCode(n)).join(''))},body:file});
 else await mutate($('document-save'),'/'+editing.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(meta)});
});
$('document-cancel').addEventListener('click',reset);

 window.addEventListener('pagehide',()=>deactivateDocuments(true));
 window.addEventListener('pageshow',event=>{if(event.persisted&&!document.querySelector('[data-view="documenti"]').hidden)void activateDocuments(new URL(location.href).searchParams.get('gestione')==='1');});
 document.addEventListener('visibilitychange',()=>{
  if(!active)return;
  if(document.hidden){stopThumbnails();return;}
  const generation=epoch;
  void fetchThemeAccount().then(next=>{
   if(!active||epoch!==generation||!account)return;
   if(next.id!==account.id||next.role!==account.role){deactivateDocuments(true);location.reload();return;}
   scheduleThumbnails();
  }).catch(error=>{if(active&&epoch===generation&&error.status===401)sessionExpired();});
  void checkAccess();
 });
 try{sessionChannel=new BroadcastChannel('ali-utility-documents-session');sessionChannel.onmessage=event=>{if(event.data?.type==='logout'&&active)sessionExpired();};}catch{}
}
