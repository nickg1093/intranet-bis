// Native modal consultation windows. A nested crew panel may return to its managed trip dialog.
let active=null,closing=false,initialized=false,serial=0;
const key='aliDetail';
function stateWithoutDetail(){const state={...history.state};delete state[key];return state;}
function copyDetails(dialog){for(const node of dialog.querySelectorAll('[data-detail-copy]')){const source=document.getElementById(node.dataset.detailCopy);node.textContent=source?.textContent||'';node.hidden=!node.textContent||!!source?.hidden;}}
function finish(){
 const entry=active;if(!entry)return;
 active=entry.parent||null;closing=false;entry.observer?.disconnect();
 if(entry.internal){
  entry.panel.dispatchEvent(new Event('detailclosed'));
  entry.anchor.after(entry.panel);entry.anchor.remove();
  for(const [child,wasHidden] of entry.children)child.hidden=wasHidden;
  if(entry.label===null)entry.dialog.removeAttribute('aria-labelledby');else entry.dialog.setAttribute('aria-labelledby',entry.label);
  entry.dialog.removeEventListener('cancel',entry.cancel,true);entry.dialog.removeEventListener('close',entry.parentClosed);
  entry.dialog.scrollTop=entry.dialogScroll;
  if(entry.contentScroller)entry.contentScroller.scrollTop=entry.contentScroll;
 }else{if(entry.dialog.open)entry.dialog.close();entry.dialog.dispatchEvent(new Event('detailclosed'));}
 if(!active)document.documentElement.classList.remove('ui-detail-open');
 const origin=entry.origin?.isConnected?entry.origin:entry.readingKey?[...document.querySelectorAll('[data-reading-key]')].find(e=>e.dataset.readingKey===entry.readingKey):entry.crewKey?[...document.querySelectorAll('[data-crew-key]')].find(e=>e.dataset.crewKey===entry.crewKey&&e.getClientRects().length):null;
 if(origin?.getClientRects().length)origin.focus({preventScroll:true});
 if(entry.previousRestoration!==undefined){
  const restore=()=>window.scrollTo({left:entry.x,top:entry.y,behavior:'instant'});
  restore();requestAnimationFrame(()=>{if(!active){restore();history.scrollRestoration=entry.previousRestoration;}});
 }else window.scrollTo(entry.x,entry.y);
}
export function closeDetailDialog({navigate=false}={}){
 if(!active)return false;
 if(navigate){if(history.state?.[key]===active.token)history.replaceState(stateWithoutDetail(),'',location.href);while(active)finish();return true;}
 if(closing)return true;
 if(history.state?.[key]===active.token){closing=true;history.back();}
 else finish();
 return true;
}
export function openDetailDialog(dialog,origin=document.activeElement){
 if(typeof dialog==='string')dialog=document.getElementById(dialog);
 if(!dialog||dialog.tagName!=='DIALOG'||!dialog.hasAttribute('data-managed-detail'))return false;
 initDetailDialogs();
 if(active?.dialog===dialog)return !closing;
 if(active||document.querySelector('dialog[open]'))return false;
 const token='detail-'+(++serial),entry={dialog,origin,readingKey:origin?.dataset.readingKey,crewKey:origin?.dataset.crewKey,x:window.scrollX,y:window.scrollY,token};
 if(dialog.id==='schedule-trip-dialog'){entry.previousRestoration=history.scrollRestoration;history.scrollRestoration='manual';}
 active=entry;copyDetails(dialog);
 history.pushState({...stateWithoutDetail(),[key]:token},'',location.href);
 document.documentElement.classList.add('ui-detail-open');
 dialog.showModal();dialog.scrollTop=0;
 const observer=new MutationObserver(()=>copyDetails(dialog));entry.observer=observer;
 for(const node of dialog.querySelectorAll('[data-detail-copy]')){const source=document.getElementById(node.dataset.detailCopy);if(source)observer.observe(source,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden']});}
 dialog.dispatchEvent(new Event('detailopened'));
 return true;
}
export function openDetailPanel(dialog,panel,origin=document.activeElement){
 initDetailDialogs();
 const parent=active;
 if(closing||!dialog?.open||!panel||!dialog.contains(origin)||parent&&(parent.dialog!==dialog||parent.internal||dialog.id!=='schedule-trip-dialog'))return false;
 const anchor=document.createComment('internal detail panel'),token='detail-'+(++serial);
 panel.before(anchor);
 const children=[...dialog.children].map(child=>[child,child.hidden]),label=dialog.getAttribute('aria-labelledby');
 const entry={dialog,panel,anchor,children,label,parent,internal:true,dialogScroll:dialog.scrollTop,origin,crewKey:origin?.dataset.crewKey,x:window.scrollX,y:window.scrollY,token};
 entry.cancel=e=>{e.preventDefault();e.stopImmediatePropagation();closeDetailDialog();};
 entry.parentClosed=()=>{if(active===entry)closeDetailDialog({navigate:true});};
 entry.contentScroller=dialog.querySelector('#schedule-list-rail .schedule-rail-content');entry.contentScroll=entry.contentScroller?.scrollTop;
 active=entry;history.pushState({...stateWithoutDetail(),[key]:token},'',location.href);
 document.documentElement.classList.add('ui-detail-open');
 for(const [child] of children)child.hidden=true;
 dialog.append(panel);dialog.setAttribute('aria-labelledby',panel.querySelector('h2').id);
 dialog.addEventListener('cancel',entry.cancel,true);dialog.addEventListener('close',entry.parentClosed);
 dialog.scrollTop=0;panel.querySelector('button').focus({preventScroll:true});
 return true;
}
export function initDetailDialogs(){
 if(initialized)return;initialized=true;
 // A stale marker (e.g. reload/forward) must not act as an open window.
 if(history.state?.[key])history.replaceState(stateWithoutDetail(),'',location.href);
 window.addEventListener('popstate',event=>{
  if(active){event.stopImmediatePropagation();if(event.state?.[key]===active.token)return;finish();if(active&&event.state?.[key]!==active.token)finish();return;}
  if(event.state?.[key]){history.replaceState(stateWithoutDetail(),'',location.href);event.stopImmediatePropagation();}
 },true);
 document.addEventListener('click',event=>{
  const button=event.target.closest('[data-detail-dialog],[data-tide-dialog]');if(!button)return;
  const dialog=document.getElementById(button.dataset.detailDialog||button.dataset.tideDialog);
  if(!dialog?.hasAttribute('data-managed-detail'))return;
  event.preventDefault();openDetailDialog(dialog,button);
 });
 for(const dialog of document.querySelectorAll('dialog[data-managed-detail]')){
  dialog.addEventListener('cancel',e=>{e.preventDefault();closeDetailDialog();});
  dialog.addEventListener('submit',e=>{if(e.target.getAttribute('method')==='dialog'){e.preventDefault();closeDetailDialog();}});
  dialog.addEventListener('close',()=>{if(active?.dialog===dialog&&!dialog.open)closeDetailDialog({navigate:true});});
 }
}
