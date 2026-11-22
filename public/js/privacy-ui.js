// Scelte granulari, mai preselezionate. La stessa autorizzazione è verificata
// sul server: nascondere il dialogo non abilita le API.
import { beginAction, showNotice } from './ui-feedback.js';
const originalFetch = window.fetch.bind(window);
let data = null, active = null;
const denied = new Set();
async function refresh() {
  const r = await originalFetch('/api/privacy', { cache:'no-store' });
  if (!r.ok) throw Error('Scelte privacy non disponibili.'); data = await r.json();
  for(const [key,event] of Object.entries(data.state)) if(['deny','revoke'].includes(event.choice))denied.add(key);else denied.delete(key);
  return data;
}
const element = (tag,text,cls) => { const n = document.createElement(tag); if (text) n.textContent=text; if(cls)n.className=cls;return n; };
async function choose(key, managing = false) {
  if (active) { await active; if(data?.state[key]?.choice==='accept')return true; return choose(key,managing); }
  if (!data) await refresh();
  // Le richieste iniziali possono attendere insieme la lettura delle policy:
  // ricontrolla il dialogo dopo quell'attesa, prima di crearne un altro.
  if(active) return choose(key,managing);
  if(!managing && data.state[key]?.choice==='accept')return true;
  if(!managing && denied.has(key))return false;
  const policy = data.policies[key]; if (!policy) return false;
  active = new Promise(resolve => {
    const previous = document.activeElement;
    const overlay = element('div','','privacy-screen');
    const dialog = element('section','','privacy-dialog surface'); dialog.setAttribute('role','dialog'); dialog.setAttribute('aria-modal','true');
    dialog.setAttribute('aria-labelledby','privacy-dialog-title');
    const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('class','ic privacy-hero');icon.setAttribute('aria-hidden','true');
    const use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href',`/icons/sprite.svg#${policy.icon}`);icon.append(use);
    const title=element('h2',policy.title);title.id='privacy-dialog-title';
    const kind=element('p',policy.kind==='acknowledgement'?'Presa visione · non è un consenso privacy':policy.kind==='explicit_consent'?'Consenso esplicito facoltativo · dati particolari':'Consenso facoltativo e separato','privacy-kind');
    const text=element('p',policy.text,'privacy-copy');
    const link=element('a','Informativa completa, diritti e fornitori');link.href='/legal.html';link.target='_blank';link.rel='noopener';
    const warning=element('p','La cifratura protegge l’archivio remoto, ma il servizio deve decifrarlo per funzionare. Non equivale ad anonimato o accesso impossibile agli operatori tecnici.','legal-notice');
    const actions=element('div','','privacy-actions');
    const accept=element('button',policy.kind==='acknowledgement'?'Ho letto e compreso':'Presto il consenso','btn btn-primary');accept.type='button';
    const reject=element('button','Non attivare questa funzione','btn btn-secondary');reject.type='button';
    const cancel=element('button','Chiudi','btn btn-secondary');cancel.type='button';
    const status=element('p','','muted');status.setAttribute('role','status');
    const finish=value=>{overlay.remove();active=null;previous?.focus?.();resolve(value);};
    let saving = false;
    const save=async (choice, button)=>{
      if (saving) return;
      const release = beginAction(button, choice === 'revoke' ? 'Cancellazione…' : 'Salvataggio…', actions.querySelectorAll('button'));
      if (!release) return;
      saving = true; status.textContent = 'Registrazione della scelta in corso…';
      try {
        const r=await originalFetch('/api/privacy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({purpose:key,choice,version:policy.version})});
        const result=await r.json();if(!r.ok)throw Error(result.error);
        data.state=result.state;if(choice==='accept')denied.delete(key);else denied.add(key);
        showNotice(choice === 'revoke' ? 'Revoca registrata. Dati rimossi dall’archivio attivo; verifica lo stato delle copie nella sezione Privacy.' : choice === 'accept' ? 'Scelta registrata. Funzione disponibile.' : 'Scelta registrata. Funzione non attivata.');
        document.dispatchEvent(new CustomEvent('privacychange',{detail:{purpose:key,choice}}));finish(choice==='accept');
      }catch(e){status.textContent=e.message;showNotice(e.message,'error');}
      finally { saving = false; release(); }
    };
    accept.addEventListener('click',()=>save('accept', accept));
    reject.addEventListener('click',()=>save('deny', reject));
    cancel.addEventListener('click',()=>{ if (!saving) finish(false); });
    if (managing && data.state[key]?.choice==='accept' && policy.kind!=='acknowledgement') {
      const revoke=element('button','Revoca e cancella i dati della funzione','btn btn-secondary');revoke.type='button';
      revoke.addEventListener('click',()=>{
        warning.textContent=key==='calendar'?'Confermi la revoca e la cancellazione di tutti i tuoi turni e serie dall’archivio attivo? Le copie cifrate GitHub pregresse richiedono gestione separata.':key==='health'?'Confermi la revoca e la cancellazione di Malattia, Infortunio e L.104 dall’archivio attivo? Le copie pregresse richiedono gestione separata.':'Confermi la revoca e la rimozione dei tuoi testi dalle discussioni nell’archivio attivo? Restano i riferimenti minimi e le copie cifrate pregresse.';
        const confirm=element('button','Conferma revoca e cancellazione','btn btn-primary');confirm.type='button';confirm.addEventListener('click',()=>save('revoke',confirm));actions.replaceChildren(confirm,cancel);
      });actions.append(revoke);
    } else actions.append(accept,reject);
    actions.append(cancel);dialog.append(icon,kind,title,text,warning,link,status,actions);overlay.append(dialog);document.body.append(overlay);
    overlay.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!saving)finish(false);}
      if(event.key==='Tab'){
        const focusable=[...dialog.querySelectorAll('a,button:not(:disabled)')];const first=focusable[0],last=focusable.at(-1);
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    });cancel.focus();
  });
  return active;
}
export function initPrivacy() {
  window.fetch=async(input,options)=>{
    const response=await originalFetch(input,options);
    const url=typeof input==='string'?input:input?.url;
    if(response.status!==403||!url?.startsWith('/api/'))return response;
    const error=await response.clone().json().catch(()=>null);
    if(error?.code!=='PRIVACY_REQUIRED'||error.purpose!=='operational'||denied.has(error.purpose))return response;
    try { if(await choose(error.purpose))return originalFetch(input,options); } catch { /* Nessuna abilitazione in caso di errore. */ }
    return response;
  };
  const button=element('button','','ibtn');button.type='button';button.title='Privacy e consensi';button.setAttribute('aria-label','Privacy e consensi');
  button.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-lock"/></svg>';
  button.addEventListener('click',async()=>{
    try{
      await refresh();
      const host=element('div','','privacy-screen'),dialog=element('section','','privacy-dialog surface');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Privacy e consensi');
      dialog.append(element('h2','Privacy e consensi'));
      if(data.erasures?.length) for(const job of data.erasures) dialog.append(element('p',`${job.purpose}: ${job.state==='provider_cleanup_required'?'Archivio attivo ripulito e cronologia del ramo dati distaccata. Oggetti storici GitHub e copie esterne richiedono ancora bonifica verificata.':'Cancellazione attiva registrata; bonifica storica in attesa di conferma.'}`,'legal-notice'));
      for(const [key,p]of Object.entries(data.policies)){
        const b=element('button',`${p.title} · ${data.state[key].choice==='accept'?'Attivo / confermato':'Non attivo'}`,'btn btn-secondary');b.type='button';b.addEventListener('click',()=>{host.remove();choose(key,true);});dialog.append(b);
      }
      const download=element('a','Scarica i miei dati','btn btn-secondary');download.href='/api/privacy/export';dialog.append(download);
      const close=element('button','Chiudi','btn btn-primary');close.type='button';close.addEventListener('click',()=>host.remove());dialog.append(close);host.append(dialog);document.body.append(host);close.focus();
    }catch(e){showNotice(e.message,'error');}
  });document.querySelector('.nav-actions').prepend(button);
}
export async function ensurePrivacy(key) {
  try { return await choose(key); } catch { return false; }
}
