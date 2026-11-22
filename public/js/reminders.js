import { beginAction, showNotice } from './ui-feedback.js';
let preferences = {}, ready;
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
    modal.addEventListener('keydown',event=>{
      if(event.key==='Escape') {event.stopPropagation();modal.hidden=true;modal._reminderFocus?.focus({preventScroll:true});return;}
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
        modal.hidden=true;
        const prior=modal._reminderFocus; if(prior?.isConnected)prior.focus({preventScroll:true});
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
export async function showReminder(id) {
  await ready;
  if(preferences[id]?.hidden)return;
  const [modalId,buttonId]=definitions[id], modal=document.getElementById(modalId);
  // Evita la riapertura tardiva di un avviso dopo che si è lasciata la sezione.
  if(id==='discussion' && (document.querySelector('[data-view="flotta"]').hidden || document.getElementById('fleet-reports').hidden))return;
  modal._reminderFocus=document.activeElement;
  document.getElementById(`${modalId}-dismiss`).checked=false;
  modal.hidden=false; document.getElementById(buttonId).focus({preventScroll:true});
}
