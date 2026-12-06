// Messaggi e conferme coerenti con il tema dell'app, senza finestre del browser.
// Una sola conferma visibile; il tempo decorre soltanto mentre è leggibile.
const noticeQueue=[];
let activeNotice=null;
const noticeDuration=(kind,options)=>options.critical?Infinity:kind==='error'?8000:kind==='warning'?6000:options.context==='copy'?2000:options.context==='update'?4000:3000;
const noticePriority=entry=>entry.options.critical?3:entry.kind==='error'?2:entry.kind==='warning'?1:0;
function mountNextNotice(){
  if(activeNotice||!noticeQueue.length)return;
  const entry=noticeQueue.shift();activeNotice=entry;
  const {message,kind,options}=entry;
  let host=document.getElementById('ui-notices');
  if(!host){host=document.createElement('div');host.id='ui-notices';host.className='ui-notices';host.setAttribute('aria-label','Messaggi temporanei dell’app');document.body.append(host);}
  const notice=document.createElement('div');notice.className='ui-notice';notice.dataset.kind=kind;
  const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
  icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('class','ic');icon.setAttribute('aria-hidden','true');
  const path=document.createElementNS(icon.namespaceURI,'path');
  path.setAttribute('d',kind==='success'?'M4 12l5 5L20 6':'M12 8v5m0 3h.01M4 20h16L12 4Z');icon.append(path);
  const text=document.createElement('span');text.setAttribute('role',kind==='error'?'alert':'status');text.setAttribute('aria-atomic','true');text.textContent=message;
  const close=document.createElement('button');close.type='button';close.className='ui-notice-close';close.setAttribute('aria-label','Chiudi messaggio');
  close.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg>';
  let remaining=noticeDuration(kind,options),timer=null,started=0,hover=false,focused=false,closing=false,previousFocus=null;
  function pause(){if(timer!==null){clearTimeout(timer);timer=null;remaining=Math.max(0,remaining-(performance.now()-started));}}
  function schedule(){if(closing||hover||focused||timer!==null||!Number.isFinite(remaining))return;started=performance.now();timer=setTimeout(()=>{timer=null;entry.dismiss();},remaining);}
  entry.close=()=>{
    if(closing)return;closing=true;pause();
    if(notice.contains(document.activeElement)&&previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
    const finish=()=>{notice.remove();if(activeNotice===entry)activeNotice=null;mountNextNotice();};
    if(window.matchMedia('(prefers-reduced-motion: reduce)').matches){finish();return;}
    notice.classList.add('ui-notice-leaving');setTimeout(finish,140);
  };
  close.addEventListener('click',entry.dismiss);
  notice.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch'){hover=true;pause();}});
  notice.addEventListener('pointerleave',()=>{hover=false;schedule();});
  notice.addEventListener('focusin',event=>{if(!notice.contains(event.relatedTarget))previousFocus=event.relatedTarget;focused=true;pause();});
  notice.addEventListener('focusout',event=>{if(notice.contains(event.relatedTarget))return;focused=false;schedule();});
  notice.append(icon,text,close);host.append(notice);schedule();
}
export function showNotice(message,kind='success',options={}){
  if(!message)return ()=>{};
  const existing=[activeNotice,...noticeQueue].find(entry=>entry&&!entry.dismissed&&entry.message===message&&entry.kind===kind&&!!entry.options.critical===!!options.critical);
  if(existing)return existing.dismiss;
  const entry={message,kind,options,dismissed:false,close:null};
  entry.dismiss=()=>{if(entry.dismissed)return;entry.dismissed=true;const index=noticeQueue.indexOf(entry);if(index>=0)noticeQueue.splice(index,1);if(activeNotice===entry)entry.close?.();};
  // Keep the latest ordinary confirmations; never discard warnings or errors.
  if(kind==='success'&&!options.critical){const ordinary=noticeQueue.filter(item=>item.kind==='success'&&!item.options.critical);if(ordinary.length>=3)ordinary[0].dismiss();}
  const index=noticeQueue.findIndex(item=>noticePriority(item)<noticePriority(entry));
  if(index<0)noticeQueue.push(entry);else noticeQueue.splice(index,0,entry);
  mountNextNotice();return entry.dismiss;
}

// Acquisisce il pulsante per una sola operazione. Conserva nodi, icone e stati
// precedenti; il chiamante deve sempre rilasciarlo nel finally.
export function beginAction(button, label = 'Salvataggio…', controls = []) {
  if (!button || button.dataset.pending === 'true') return null;
  const previousBusy = button.getAttribute('aria-busy');
  const states = [...new Set([button, ...controls])].map(control => [control, control.disabled]);
  button.dataset.pending = 'true'; button.setAttribute('aria-busy', 'true');
  const endLoading = beginLoading(label);
  states.forEach(([control]) => { control.disabled = true; });
  let released = false;
  return () => {
    if (released) return; released = true;
    endLoading(); delete button.dataset.pending;
    if (previousBusy == null) button.removeAttribute('aria-busy'); else button.setAttribute('aria-busy', previousBusy);
    states.forEach(([control, disabled]) => { control.disabled = disabled; });
  };
}

export function askConfirm(message, actionLabel = 'Conferma') {
  return new Promise(resolve => {
    const previous = document.activeElement;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay ui-confirm';
    const dialog = document.createElement('section');
    dialog.className = 'modal-body surface';
    dialog.setAttribute('role', 'alertdialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'ui-confirm-title');
    dialog.setAttribute('aria-describedby', 'ui-confirm-message');
    const title = document.createElement('h2'); title.id = 'ui-confirm-title'; title.textContent = 'Conferma operazione';
    const text = document.createElement('p'); text.id = 'ui-confirm-message'; text.textContent = message;
    const actions = document.createElement('div'); actions.className = 'ui-confirm-actions';
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn btn-secondary'; cancel.textContent = 'Annulla';
    const accept = document.createElement('button'); accept.type = 'button'; accept.className = 'btn btn-primary'; accept.textContent = actionLabel;
    const resumeLoading = pauseLoading();
    let settled = false;
    const finish = value => { if(settled)return;settled=true;overlay.remove();resumeLoading();if(previous?.isConnected)previous.focus();resolve(value); };
    cancel.addEventListener('click', () => finish(false));
    accept.addEventListener('click', () => finish(true));
    overlay.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); finish(false); }
      if (event.key === 'Tab') {
        if (event.shiftKey && document.activeElement === cancel) { event.preventDefault(); accept.focus(); }
        else if (!event.shiftKey && document.activeElement === accept) { event.preventDefault(); cancel.focus(); }
      }
    });
    actions.append(cancel, accept); dialog.append(title, text, actions); overlay.append(dialog); document.body.append(overlay);
    cancel.focus();
  });
}

// Delayed, reference-counted foreground feedback. Never use for polling or waiting on user confirmation.
const loadingOperations=new Map();
let loadingTimer=null,loadingHost=null,confirmationDepth=0;
function paintLoading(){
 if(!loadingOperations.size||confirmationDepth){if(loadingHost)loadingHost.hidden=true;return;}
 if(!loadingHost){
  loadingHost=document.createElement('div');loadingHost.id='ui-loading';loadingHost.className='ui-loading';loadingHost.hidden=true;
  const panel=document.createElement('div');panel.className='surface ui-loading-panel';panel.setAttribute('role','status');panel.setAttribute('aria-live','polite');panel.setAttribute('aria-atomic','true');
  panel.innerHTML='<svg class="ui-loading-icon ic" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" opacity=".22" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span></span>';
  loadingHost.append(panel);document.body.append(loadingHost);
 }
 const host=document.querySelector('dialog[open]')||document.body;
 if(loadingHost.parentNode!==host)host.append(loadingHost);
 loadingHost.querySelector('span').textContent=[...loadingOperations.values()].at(-1);loadingHost.hidden=false;
}
function syncLoading(){
 if(!loadingOperations.size||confirmationDepth){clearTimeout(loadingTimer);loadingTimer=null;if(loadingHost)loadingHost.hidden=true;return;}
 if(loadingHost&&!loadingHost.hidden)paintLoading();
 else if(loadingTimer===null)loadingTimer=setTimeout(()=>{loadingTimer=null;paintLoading();},180);
}
function pauseLoading(){
 confirmationDepth++;syncLoading();let resumed=false;
 return ()=>{if(resumed)return;resumed=true;confirmationDepth--;syncLoading();};
}
export function beginLoading(label='Caricamento…'){
 const token=Symbol();loadingOperations.set(token,label);syncLoading();
 let released=false;
 return ()=>{if(released)return;released=true;loadingOperations.delete(token);syncLoading();};
}
export async function withLoading(label,operation){const end=beginLoading(label);try{return await operation();}finally{end();}}
