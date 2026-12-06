import { beginAction, showNotice } from './ui-feedback.js';
import {renderLegalPreview} from './legal-preview.js?v=1';
let preferences = {}, ready, accessPromise=null;
const waiters=new Map(),previews=new Map();
function dismiss(id,modal){previews.get(id)?.(false);modal.hidden=true;modal._reminderFocus?.focus({preventScroll:true});const resolve=waiters.get(id);waiters.delete(id);resolve?.();}
const definitions = { access: ['access-notice','access-notice-ok'], discussion: ['chat-guidance','chat-guidance-ok'] };
async function request(method='GET', body) {
  const response = await fetch('/api/auth/reminders', { method, cache:'no-store',
    headers:{'Content-Type':'application/json'}, body:body ? JSON.stringify(body) : undefined });
  if (!response.ok) throw Error('Preferenza non salvata. Riprova.');
  return response.json();
}
export function initReminders() {
  ready = request().then(data => { preferences=data; }).catch(() => {});
  for (const [id,[modalId,buttonId]] of Object.entries(definitions)) {
    const modal=document.getElementById(modalId), button=document.getElementById(buttonId);
    if(id==='access'){
      const link=modal.querySelector('a[href="/legal.html"]'),dialog=modal.querySelector('[role=dialog]');
      link.addEventListener('click',async event=>{
        event.preventDefault();if(previews.has(id))return;
        const children=[...dialog.children].map(n=>[n,n.hidden]);const label=dialog.getAttribute('aria-labelledby');const top=dialog.scrollTop;
        const step=document.createElement('section');step.dataset.copyAllowed='';step.innerHTML='<header class="modal-header"><h2 id="reminder-legal-title" tabindex="-1">Informativa completa</h2><button class="ibtn" type="button" aria-label="Chiudi informativa"><svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg></button></header><div class="privacy-notice-content" data-legal-content>Caricamento informativa…</div><button class="btn btn-primary" type="button">Torna alla scelta</button>';
        for(const [n] of children)n.hidden=true;dialog.append(step);dialog.setAttribute('aria-labelledby','reminder-legal-title');dialog.scrollTop=0;
        const close=(restore=true)=>{step.remove();for(const [n,hidden] of children)n.hidden=hidden;dialog.setAttribute('aria-labelledby',label);previews.delete(id);dialog.scrollTop=top;if(restore)link.focus({preventScroll:true});};
        previews.set(id,close);for(const b of step.querySelectorAll('button'))b.addEventListener('click',()=>close());step.querySelector('h2').focus({preventScroll:true});
        const host=step.querySelector('[data-legal-content]');try{const response=await fetch('/legal.html',{cache:'no-store'});if(!response.ok)throw Error('Informativa non disponibile. Riprova.');renderLegalPreview(host,await response.text());}catch(e){host.textContent=e.message;}
      });
    }
    modal.addEventListener('keydown',event=>{
      if(event.key==='Escape') {event.preventDefault();event.stopPropagation();if(previews.has(id))previews.get(id)();else if(!button.disabled)dismiss(id,modal);return;}
      if(event.key!=='Tab')return;
      const targets=[...modal.querySelectorAll('a,button,input')].filter(node=>!node.disabled&&node.getClientRects().length);
      const first=targets[0],last=targets.at(-1);
      if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
    });
    button.addEventListener('click',async()=>{
      const finish=beginAction(button,'Conferma…'); if(!finish)return;
      try {
        if(document.getElementById(`${modalId}-dismiss`).checked) {
          if(!preferences[id]) { preferences=await request(); }
          preferences=await request('PUT',{id,version:preferences[id].version,hidden:true});
          showNotice('Promemoria nascosto. Puoi ripristinarlo nell’area personale.');
        }
        dismiss(id,modal);
      } catch(error) { showNotice(error.message,'error'); }
      finally { finish(); }
    });
  }
  document.getElementById('profile-reset-reminders').addEventListener('click',async event=>{
    const finish=beginAction(event.currentTarget,'Ripristino…');if(!finish)return;
    try { preferences=await request('DELETE'); showNotice('Promemoria ripristinati: appariranno al prossimo accesso alle relative sezioni.'); }
    catch(error){showNotice(error.message,'error');}finally{finish();}
  });
}
export function showReminder(id){
  if(id==='access')return accessPromise??=displayReminder(id);
  return displayReminder(id);
}
async function displayReminder(id) {
  await ready;
  if(preferences[id]?.hidden)return;
  const [modalId,buttonId]=definitions[id], modal=document.getElementById(modalId);
  // Evita la riapertura tardiva di un avviso dopo che si è lasciata la sezione.
  if(id==='discussion' && (document.querySelector('[data-view="flotta"]').hidden || document.getElementById('fleet-reports').hidden))return;
  modal._reminderFocus=document.activeElement;
  document.getElementById(`${modalId}-dismiss`).checked=false;
  if(waiters.has(id))return;
  return new Promise(resolve=>{waiters.set(id,resolve);modal.hidden=false;document.getElementById(buttonId).focus({preventScroll:true});});
}
