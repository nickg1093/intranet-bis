// Messaggi e conferme coerenti con il tema dell'app, senza finestre del browser.
export function showNotice(message, kind = 'success') {
  let host = document.getElementById('ui-notices');
  if (!host) {
    host = document.createElement('div');
    host.id = 'ui-notices';
    host.className = 'ui-notices';
    host.setAttribute('aria-label', 'Notifiche dell’app');
    document.body.append(host);
  }
  const notice = document.createElement('div');
  notice.className = 'ui-notice';
  notice.dataset.kind = kind;
  // Testo e simbolo rendono distinguibili gli esiti anche senza percepire il colore.
  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 24 24');
  icon.setAttribute('class', 'ic'); icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(icon.namespaceURI, 'path');
  path.setAttribute('d', kind === 'error' ? 'M12 8v5m0 3h.01M4 20h16L12 4Z' : kind === 'warning' ? 'M12 8v5m0 3h.01M4 20h16L12 4Z' : 'M4 12l5 5L20 6');
  icon.append(path);
  const text = document.createElement('span');
  text.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  text.setAttribute('aria-atomic', 'true'); text.textContent = message;
  const close = document.createElement('button'); close.type = 'button';
  close.className = 'ui-notice-close'; close.setAttribute('aria-label', 'Chiudi notifica');
  close.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg>';
  let timeout;
  const dismiss = () => { clearTimeout(timeout); notice.remove(); };
  const schedule = () => { clearTimeout(timeout); timeout = setTimeout(dismiss, kind === 'success' ? 8000 : 14000); };
  close.addEventListener('click', dismiss);
  notice.addEventListener('pointerenter', () => clearTimeout(timeout));
  notice.addEventListener('pointerleave', schedule);
  notice.addEventListener('focusin', () => clearTimeout(timeout));
  notice.addEventListener('focusout', schedule);
  notice.append(icon, text, close);
  // Coda limitata: le conferme vicine non si cancellano a vicenda.
  while (host.children.length >= 3) host.firstElementChild.remove();
  host.append(notice); schedule();
  return dismiss;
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
