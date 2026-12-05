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
    const overlay = element('div','','privacy-screen'); overlay.dataset.copyAllowed = '';
    const dialog = element('section','','privacy-dialog surface'); dialog.setAttribute('role','dialog'); dialog.setAttribute('aria-modal','true');
    dialog.setAttribute('aria-labelledby','privacy-dialog-title');
    const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');icon.setAttribute('class','ic privacy-hero');icon.setAttribute('aria-hidden','true');
    const use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href',`/icons/sprite.svg#${policy.icon}`);icon.append(use);
    const title=element('h2',policy.title);title.id='privacy-dialog-title';
    const kind=element('p',policy.kind==='acknowledgement'?'Presa visione · non è un consenso privacy':policy.kind==='explicit_consent'?'Consenso esplicito facoltativo · dati particolari':'Consenso facoltativo e separato','privacy-kind');
    const text=element('p',[policy.text,policy.supplement].filter(Boolean).join('\n\n'),'privacy-copy');
    const link=element('a','Apri l’informativa completa in una nuova scheda');link.href=policy.notice_url || '/legal.html';link.target='_blank';link.rel='noopener';
    const references = element('ul','','privacy-references');
    for (const ref of policy.references || []) {
      const item=element('li'), anchor=element('a',ref.label); anchor.href=ref.url; anchor.target='_blank'; anchor.rel='noopener noreferrer'; item.append(anchor); references.append(item);
    }
    const full = element('details','','privacy-full-notice');
    full.append(element('summary','Leggi qui l’informativa completa prima di scegliere'));
    const fullText = element('div','','privacy-notice-content'); full.append(fullText);
    let noticeLoaded = false;
    full.addEventListener('toggle', async () => {
      if (!full.open || noticeLoaded) return;
      noticeLoaded=true; fullText.textContent='Caricamento informativa…';
      try {
        const response=await originalFetch('/api/privacy/notice',{cache:'no-store'});
        const notice=await response.json();
        if (!response.ok || notice.hash!==policy.notice_hash) throw Error('L’informativa è cambiata: chiudi e riapri Privacy prima di scegliere.');
        const documentCopy=new DOMParser().parseFromString(notice.html,'text/html');
        const main=documentCopy.querySelector('main'); if (!main) throw Error('Informativa non disponibile. Usa il collegamento alla pagina completa.');
        // Il documento è una risorsa locale versionata. Anche qui escludiamo
        // elementi attivi: il pannello mostra soltanto testo e collegamenti.
        main.querySelectorAll('script,style,iframe,form,input,button,nav,a.btn').forEach(n=>n.remove());
        for (const n of main.querySelectorAll('*')) for (const attr of [...n.attributes]) if (!['href','target','rel'].includes(attr.name)) n.removeAttribute(attr.name);
        for (const a of main.querySelectorAll('a[href^="#"]')) a.href='/legal.html'+a.getAttribute('href');
        fullText.replaceChildren(...main.childNodes);
      } catch(error) { noticeLoaded=false; fullText.textContent=error.message; }
    });
    const warning=element('p','La cifratura protegge l’archivio remoto, ma il servizio deve decifrarlo per funzionare. Non equivale ad anonimato o accesso impossibile agli operatori tecnici.','legal-notice');
    const actions=element('div','','privacy-actions');
    const accept=element('button',policy.kind==='acknowledgement'?'Ho letto e compreso':'Presto il consenso','btn btn-secondary');accept.type='button';accept.disabled=data.state[key]?.available===false;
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
        const r=await originalFetch('/api/privacy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({purpose:key,choice,version:policy.version,policy_hash:policy.hash,...(['shift_swaps','shift_swap_roster','shift_swap_contact'].includes(key)?{swap_access:data.swap_access}:{})})});
        const result=await r.json();if(!r.ok)throw Error(result.error);
        Object.assign(data,result);if(choice==='accept')denied.delete(key);else denied.add(key);
        showNotice(choice === 'revoke' ? 'Revoca registrata. Dati rimossi dall’archivio attivo; verifica lo stato delle copie nella sezione Privacy.' : choice === 'accept' ? 'Scelta registrata. Funzione disponibile.' : 'Scelta registrata. Funzione non attivata.');
        finish(choice==='accept');document.dispatchEvent(new CustomEvent('privacychange',{detail:{purpose:key,choice}}));
      }catch(e){status.textContent=e.message;showNotice(e.message,'error');}
      finally { saving = false; release(); }
    };
    accept.addEventListener('click',()=>save('accept', accept));
    reject.addEventListener('click',()=>policy.no_deny?finish(false):save('deny', reject));reject.disabled=data.state[key]?.available===false&&!policy.no_deny;
    cancel.addEventListener('click',()=>{ if (!saving) finish(false); });
    if (managing && (data.state[key]?.choice==='accept' || data.state[key]?.previous_choice==='accept' || data.state[key]?.has_data) && policy.kind!=='acknowledgement') {
      const revoke=element('button','Revoca e cancella i dati della funzione','btn btn-secondary');revoke.type='button';
      revoke.addEventListener('click',()=>{
        warning.textContent=key==='shift_swap_contact'?'Confermi la revoca della reperibilità? Il tuo nome non sarà più selezionabile per nuovi inviti diretti; gli inviti ricevuti ancora in attesa saranno rimossi. Le offerte, la condivisione e gli accordi già accettati restano disciplinati dai rispettivi consensi.':key==='shift_swaps'?'Confermi la revoca? Richieste, trattative, revisioni, proposte, storico, bozze, matching, reperibilità e condivisione saranno rimossi o disattivati anche dalla vista dei colleghi. Il calendario personale non viene modificato. Le copie pregresse richiedono bonifica separata.':key==='shift_swap_roster'?'Confermi la disattivazione della condivisione? Le giornate condivise e le proposte dirette ancora in attesa vengono rimosse; gli accordi già accettati restano disciplinati dal consenso Cambi. Il calendario personale non cambia. Le copie pregresse richiedono bonifica separata.':key==='calendar'?'Confermi la revoca e la cancellazione di tutti i tuoi turni e serie dall’archivio attivo? La condivisione dei turni sarà disattivata, il controllo automatico del calendario disabilitato e le bozze collegate rimosse; richieste e accordi collegati possono essere annullati o ritirati. Le copie cifrate GitHub pregresse richiedono gestione separata.':key==='health'?'Confermi la revoca e la cancellazione di Malattia, Infortunio e L.104 dall’archivio attivo? Le copie pregresse richiedono gestione separata.':'Confermi la revoca e la rimozione dei tuoi testi dalle discussioni nell’archivio attivo? Restano i riferimenti minimi e le copie cifrate pregresse.';
        const confirm=element('button','Conferma revoca e cancellazione','btn btn-primary');confirm.type='button';confirm.addEventListener('click',()=>save('revoke',confirm));actions.replaceChildren(confirm,cancel);
      });if(data.state[key]?.choice!=='accept')actions.append(accept);actions.append(revoke);
    } else actions.append(accept,reject);
    if(data.state[key]?.available===false)status.textContent=data.state[key].reason;
    actions.append(cancel);dialog.append(icon,kind,title,text,warning,references,full,link,status,actions);overlay.append(dialog);document.body.append(overlay);
    overlay.addEventListener('keydown',event=>{
      if(event.key==='Escape'){event.preventDefault();event.stopPropagation();if(!saving)finish(false);}
      if(event.key==='Tab'){
        const focusable=[...dialog.querySelectorAll('a,summary,button:not(:disabled)')].filter(n=>n.getClientRects().length);const first=focusable[0],last=focusable.at(-1);
        if(event.shiftKey&&(document.activeElement===first || document.activeElement===title)){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    });
    // Inizia dal titolo, non dal pulsante finale: sui telefoni il focus in
    // fondo faceva scorrere via sintesi e riferimenti prima della lettura.
    title.tabIndex=-1;title.focus({preventScroll:true});dialog.scrollTop=0;
  });
  return active;
}
async function chooseSwapPreferences(){
 try{
  await refresh();
  const host=element('div','','privacy-screen'),dialog=element('section','','privacy-dialog surface');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Preferenze cambi turno e riposo');
  const pref=data.swap_preferences,access=data.swap_access;
  const title=element('h2','Preferenze cambi turno e riposo'),hint=element('p',pref.available?'Queste scelte sono facoltative e non autorizzano la condivisione del calendario.':'Attiva prima il consenso Cambi turno e riposo.','muted');
  const make=(label,checked)=>{const row=element('label','','shift-extra-flag'),check=element('input');check.type='checkbox';check.checked=checked;row.append(check,element('span',label));return {row,check};};
  const matching=make('Trova automaticamente cambi compatibili',pref.matching),calendar=make('Controlla possibili conflitti nel mio calendario',pref.calendar_check);
  matching.check.disabled=!pref.available;
  const sync=()=>{calendar.check.disabled=!pref.available||!pref.calendar||!matching.check.checked;if(calendar.check.disabled)calendar.check.checked=false;};matching.check.addEventListener('change',sync);sync();
  const mail=element('p','L’uso dell’email in Cc è autorizzabile e revocabile soltanto nella singola pratica prima dell’invio. Non esiste un consenso email generale.','muted');
  const actions=element('div','','privacy-actions'),save=element('button','Salva preferenze','btn btn-primary'),close=element('button','Chiudi','btn btn-secondary'),status=element('p','','muted');status.setAttribute('role','status');save.type=close.type='button';save.disabled=!pref.available;
  let saving=false;const finish=()=>{host.remove();document.querySelector('[aria-label="Privacy e consensi"]')?.focus();};close.addEventListener('click',()=>{if(!saving)finish();});
  host.addEventListener('keydown',e=>{if(e.key==='Escape'&&!saving){e.preventDefault();finish();}if(e.key==='Tab'){const nodes=[...dialog.querySelectorAll('input:not(:disabled),button:not(:disabled)')];if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0]?.focus();}}});
  save.addEventListener('click',async()=>{if(saving)return;const release=beginAction(save,'Salvataggio…',[save,close]);if(!release)return;saving=true;try{const response=await originalFetch('/api/privacy/swap-preferences',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({matching:matching.check.checked,calendar_check:calendar.check.checked,swap_access:access})});const result=await response.json();if(!response.ok)throw Error(result.error||'Salvataggio non riuscito.');Object.assign(data,result);finish();showNotice('Preferenze salvate.');document.dispatchEvent(new CustomEvent('privacychange',{detail:{purpose:'shift_swap_preferences',choice:'update'}}));}catch(e){status.textContent=e.message;showNotice(e.message,'error');}finally{saving=false;release();}});
  actions.append(save,close);dialog.append(title,hint,matching.row,calendar.row,mail,status,actions);host.append(dialog);document.body.append(host);title.tabIndex=-1;title.focus({preventScroll:true});
 }catch(e){showNotice(e.message,'error');}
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
        const state=data.state[key];
        const label=state.choice==='accept'?(state.available===false?'Consenso registrato · funzione non disponibile':'Attivo / confermato'):state.previous_choice==='accept'||state.has_data
          ? p.kind==='acknowledgement'?'Da rileggere':'Da riconfermare · revoca disponibile':'Non attivo';
        const b=element('button','','btn btn-secondary privacy-purpose-row');b.type='button';b.dataset.privacyPurpose=key;
        b.append(element('strong',p.title),element('small',label+(state.available===false&&state.reason?' · '+state.reason:'')));
        b.addEventListener('click',()=>{host.remove();choose(key,true);});dialog.append(b);
      }
      const prefs=element('button','Preferenze dei cambi turno e riposo','btn btn-secondary privacy-purpose-row');prefs.type='button';prefs.dataset.privacySwapPreferences='';prefs.addEventListener('click',()=>{host.remove();void chooseSwapPreferences();});dialog.append(prefs);
      const download=element('a','Scarica i miei dati','btn btn-secondary');download.href='/api/privacy/export';dialog.append(download);
      const close=element('button','Chiudi','btn btn-primary');close.type='button';close.addEventListener('click',()=>host.remove());dialog.append(close);host.append(dialog);document.body.append(host);close.focus();
    }catch(e){showNotice(e.message,'error');}
  });const menu=document.getElementById('nav-more-actions');if(menu)button.append(element('span','Privacy e consensi'));(menu||document.querySelector('.nav-actions')).prepend(button);
}
export async function ensurePrivacy(key) {
  try { return await choose(key); } catch { return false; }
}
