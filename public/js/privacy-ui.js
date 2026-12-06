// Scelte granulari, mai preselezionate. La stessa autorizzazione è verificata
// sul server: nascondere il dialogo non abilita le API.
import { beginAction, showNotice } from './ui-feedback.js';
import {openDetailDialog} from './detail-dialog.js?v=2';
import {showReminder} from './reminders.js?v=2';
import {renderLegalPreview} from './legal-preview.js?v=1';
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
  if(!managing){await showReminder('access');if(active)return choose(key,managing);if(data.state[key]?.choice==='accept')return true;if(denied.has(key))return false;}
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
    const text=element('p',[policy.display_text||policy.text,policy.supplement].filter(Boolean).join('\n\n'),'privacy-copy');
    const link=element('a','Apri l’informativa completa in una nuova scheda');link.href=policy.notice_url || '/legal.html';link.target='_blank';link.rel='noopener';
    const references = element('ul','','privacy-references');
    for (const ref of policy.references || []) {
      const item=element('li'), anchor=element('a',ref.label); anchor.href=ref.url; anchor.target='_blank'; anchor.rel='noopener noreferrer'; item.append(anchor); references.append(item);
    }
    const full=element('button','Leggi l’informativa completa','btn btn-secondary privacy-notice-open');full.type='button';full.setAttribute('aria-haspopup','dialog');
    let noticeWindow=null;
    const closeNotice=(restore=true)=>{if(!noticeWindow)return;noticeWindow.remove();noticeWindow=null;overlay.hidden=false;if(restore)full.focus({preventScroll:true});};
    full.addEventListener('click',async()=>{
      if(noticeWindow)return;
      const window=element('div','','privacy-screen'),panel=element('section','','privacy-dialog surface privacy-notice-window'),header=element('div','','modal-header'),heading=element('h2','Informativa completa'),close=element('button','','ibtn'),done=element('button','Chiudi','btn btn-primary'),content=element('div','Caricamento informativa…','privacy-notice-content');
      heading.id='privacy-full-title';heading.tabIndex=-1;panel.setAttribute('role','dialog');panel.setAttribute('aria-modal','true');panel.setAttribute('aria-labelledby',heading.id);close.type=done.type='button';close.setAttribute('aria-label','Chiudi informativa');close.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg>';header.append(heading,close);panel.append(header,content,done);window.append(panel);noticeWindow=window;overlay.hidden=true;document.body.append(window);heading.focus({preventScroll:true});
      close.addEventListener('click',()=>closeNotice());done.addEventListener('click',()=>closeNotice());
      window.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeNotice();}else if(e.key==='Tab'){const items=[...panel.querySelectorAll('a[href],button:not(:disabled)')].filter(n=>n.getClientRects().length),index=items.indexOf(document.activeElement);if(e.shiftKey&&index<=0){e.preventDefault();items.at(-1)?.focus();}else if(!e.shiftKey&&(index<0||index===items.length-1)){e.preventDefault();items[0]?.focus();}}});
      try{
        const response=await originalFetch('/api/privacy/notice',{cache:'no-store'}),notice=await response.json();
        if(!response.ok||notice.hash!==policy.notice_hash)throw Error('L’informativa è cambiata: chiudi e riapri Privacy prima di scegliere.');
        if(noticeWindow===window)renderLegalPreview(content,notice.html);
      }catch(error){if(noticeWindow===window)content.textContent=error.message;}
    });
    const warning=element('p','La cifratura protegge l’archivio remoto, ma il servizio deve decifrarlo per funzionare. Non equivale ad anonimato o accesso impossibile agli operatori tecnici.','legal-notice');
    const actions=element('div','','privacy-actions');
    const accept=element('button',policy.kind==='acknowledgement'?'Ho letto e compreso':'Presto il consenso','btn btn-secondary');accept.type='button';accept.disabled=data.state[key]?.available===false;
    const reject=element('button','Non attivare questa funzione','btn btn-secondary');reject.type='button';
    const cancel=element('button','Chiudi','btn btn-secondary');cancel.type='button';
    const status=element('p','','muted');status.setAttribute('role','status');
    const finish=value=>{closeNotice(false);overlay.remove();active=null;if(previous?.isConnected&&previous.getClientRects().length)previous.focus();else document.querySelector('#nav-more summary')?.focus();resolve(value);};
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
    actions.append(cancel);dialog.append(icon,kind,title);
    if(key==='calendar'){const summary=element('div','','privacy-summary');summary.append(element('strong','A cosa serve'),element('p','Registri e consulti i tuoi turni e il riepilogo delle ore.'),element('strong','Chi vede cosa'),element('p','Il Calendario è personale. La condivisione di turni e la visualizzazione del nominativo nell’Equipaggio richiedono scelte separate.'));dialog.append(summary);}
    dialog.append(text,warning,references,full,link);
    if(['calendar','operational'].includes(key)){const crew=element('a','Equipaggio da calendario · Informativa');crew.href='/legal.html#crew-calendar';crew.target='_blank';crew.rel='noopener';dialog.append(crew);}
    dialog.append(status,actions);overlay.append(dialog);document.body.append(overlay);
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
  const host=element('div','','privacy-screen'),dialog=element('section','','privacy-dialog surface');dialog.setAttribute('role','dialog');dialog.setAttribute('aria-modal','true');dialog.setAttribute('aria-label','Preferenze cambio turno');
  const pref=data.swap_preferences,access=data.swap_access;
  const title=element('h2','Preferenze cambio turno'),hint=element('p',pref.available?'Queste scelte sono facoltative e non autorizzano la condivisione del calendario.':'Attiva prima il consenso Cambio turno.','muted');
  const make=(label,checked)=>{const row=element('label','','shift-extra-flag'),check=element('input');check.type='checkbox';check.checked=checked;row.append(check,element('span',label));return {row,check};};
  const matching=make('Trova automaticamente cambi compatibili',pref.matching),calendar=make('Controlla possibili conflitti nel mio calendario',pref.calendar_check);
  matching.check.disabled=!pref.available;
  const sync=()=>{calendar.check.disabled=!pref.available||!pref.calendar||!matching.check.checked;if(calendar.check.disabled)calendar.check.checked=false;};matching.check.addEventListener('change',sync);sync();
  const mail=element('p','L’uso dell’email in Cc è autorizzabile e revocabile soltanto nella singola pratica prima dell’invio. Non esiste un consenso email generale.','muted');
  const actions=element('div','','privacy-actions'),save=element('button','Salva preferenze','btn btn-primary'),close=element('button','Chiudi','btn btn-secondary'),status=element('p','','muted');status.setAttribute('role','status');save.type=close.type='button';save.disabled=!pref.available;
  let saving=false;const finish=()=>{host.remove();document.querySelector('#nav-more summary')?.focus();};close.addEventListener('click',()=>{if(!saving)finish();});
  host.addEventListener('keydown',e=>{if(e.key==='Escape'&&!saving){e.preventDefault();finish();}if(e.key==='Tab'){const nodes=[...dialog.querySelectorAll('input:not(:disabled),button:not(:disabled)')];if(e.shiftKey&&document.activeElement===nodes[0]){e.preventDefault();nodes.at(-1)?.focus();}else if(!e.shiftKey&&document.activeElement===nodes.at(-1)){e.preventDefault();nodes[0]?.focus();}}});
  save.addEventListener('click',async()=>{if(saving)return;const release=beginAction(save,'Salvataggio…',[save,close]);if(!release)return;saving=true;try{const response=await originalFetch('/api/privacy/swap-preferences',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({matching:matching.check.checked,calendar_check:calendar.check.checked,swap_access:access})});const result=await response.json();if(!response.ok)throw Error(result.error||'Salvataggio non riuscito.');Object.assign(data,result);finish();showNotice('Preferenze salvate.');document.dispatchEvent(new CustomEvent('privacychange',{detail:{purpose:'shift_swap_preferences',choice:'update'}}));}catch(e){status.textContent=e.message;showNotice(e.message,'error');}finally{saving=false;release();}});
  actions.append(save,close);dialog.append(title,hint,matching.row,calendar.row,mail,status,actions);host.append(dialog);document.body.append(host);title.tabIndex=-1;title.focus({preventScroll:true});
 }catch(e){showNotice(e.message,'error');}
}
export function openCrewPrivacy(origin=document.activeElement){
 return openDetailDialog('crew-privacy-dialog',origin);
}
function initCrewPrivacy(){
 const dialog=document.getElementById('crew-privacy-dialog');if(!dialog)return;
 const content=document.getElementById('crew-privacy-content'),action=document.getElementById('crew-authorize'),status=document.getElementById('crew-authorization-status');let generation=0,controller=null,choiceData=null;
 function paintChoice(snapshot){
  choiceData=snapshot;const state=snapshot.state.crew_calendar,accepted=state.choice==='accept';
  action.textContent=accepted?'Revoca autorizzazione':'Autorizza la visualizzazione del mio nominativo';
  action.disabled=!accepted&&!state.available;
  status.textContent=accepted?'Autorizzazione registrata. Puoi revocarla senza cancellare i turni.':state.available?'Non autorizzato: i tuoi nominativi non sono condivisi. Le altre funzioni restano disponibili.':state.reason;
 }
 action.addEventListener('click',async()=>{
  if(!choiceData||action.disabled)return;
  const token=generation,snapshot=choiceData,policy=snapshot.policies.crew_calendar,choice=snapshot.state.crew_calendar.choice==='accept'?'revoke':'accept';
  action.disabled=true;status.textContent='Registrazione della scelta…';
  try{
   const response=await originalFetch('/api/privacy',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({purpose:'crew_calendar',choice,version:policy.version,policy_hash:policy.hash,account_id:snapshot.account_id})});
   const result=await response.json();if(!response.ok)throw Error(result.error||'Scelta non registrata.');
   if(dialog.open&&token===generation)paintChoice({...snapshot,...result});
   document.dispatchEvent(new CustomEvent('privacychange',{detail:{purpose:'crew_calendar',choice}}));
  }catch(e){if(dialog.open&&token===generation){status.textContent=e.message;action.disabled=false;}}
 });
 dialog.addEventListener('detailclosed',()=>{generation++;controller?.abort();content.replaceChildren();});
 dialog.addEventListener('detailopened',async()=>{
  const token=++generation;controller?.abort();controller=new AbortController();content.textContent='Caricamento informativa…';choiceData=null;action.disabled=true;status.textContent='Verifica autorizzazione…';
  try{
   const response=await originalFetch('/api/privacy/notice',{cache:'no-store',signal:controller.signal});
   if(!response.ok)throw Error('Informativa temporaneamente non disponibile.');
   const notice=await response.json();const stateResponse=await originalFetch('/api/privacy',{cache:'no-store',signal:controller.signal});if(!stateResponse.ok)throw Error('Autorizzazione non disponibile.');const snapshot=await stateResponse.json();if(snapshot.policies.crew_calendar.notice_hash!==notice.hash)throw Error('Informativa aggiornata. Riapri la finestra.');const doc=new DOMParser().parseFromString(notice.html,'text/html'),section=doc.querySelector('main > #crew-calendar');
   if(!section||doc.querySelectorAll('#crew-calendar').length!==1)throw Error('Sezione non disponibile. Apri l’informativa completa.');
   const copy=element('div');
   copy.append(element('p','Informativa · versione '+notice.version,'measurement-meta'));
   for(const paragraph of section.querySelectorAll(':scope > p')){
    const safe=element('p');
    for(const child of paragraph.childNodes){
     if(child.nodeType===Node.TEXT_NODE)safe.append(document.createTextNode(child.textContent));
     else if(child.tagName==='STRONG')safe.append(element('strong',child.textContent));
     else if(child.tagName==='A'&&child.getAttribute('href')==='#rights'){const a=element('a',child.textContent);a.href='/legal.html#rights';a.target='_blank';a.rel='noopener';safe.append(a);}
     else safe.append(document.createTextNode(child.textContent));
    }
    copy.append(safe);
   }
   if(token===generation&&dialog.open){content.replaceChildren(...copy.childNodes);paintChoice(snapshot);}
  }catch(e){if(token===generation&&dialog.open&&e.name!=='AbortError')content.textContent=e.message;}
 });
}
export function initPrivacy() {
  initCrewPrivacy();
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
      const heading=element('h2','Privacy e consensi');heading.tabIndex=-1;dialog.append(heading);
      if(data.erasures?.length) for(const job of data.erasures) dialog.append(element('p',`${job.purpose}: ${job.state==='provider_cleanup_required'?'Archivio attivo ripulito e cronologia del ramo dati distaccata. Oggetti storici GitHub e copie esterne richiedono ancora bonifica verificata.':'Cancellazione attiva registrata; bonifica storica in attesa di conferma.'}`,'legal-notice'));
      for(const [key,p]of Object.entries(data.policies)){
        if(key==='crew_calendar')continue;
        const state=data.state[key];
        const label=state.choice==='accept'?(state.available===false?'Consenso registrato · funzione non disponibile':'Attivo / confermato'):state.previous_choice==='accept'||state.has_data
          ? p.kind==='acknowledgement'?'Da rileggere':'Da riconfermare · revoca disponibile':'Non attivo';
        const b=element('button','','btn btn-secondary privacy-purpose-row');b.type='button';b.dataset.privacyPurpose=key;
        b.append(element('strong',p.title),element('small',label+(state.available===false&&state.reason?' · '+state.reason:'')));
        b.addEventListener('click',()=>{host.remove();choose(key,true);});dialog.append(b);
      }
      const crew=element('button','','btn btn-secondary privacy-purpose-row');crew.type='button';crew.dataset.privacyInformation='crew-calendar';crew.append(element('strong','Equipaggio da calendario'),element('small','Informativa e autorizzazione facoltativa'));crew.addEventListener('click',()=>{host.remove();openCrewPrivacy(button.getClientRects().length?button:document.querySelector('#nav-more summary'));});dialog.append(crew);
      const prefs=element('button','Preferenze cambio turno','btn btn-secondary privacy-purpose-row');prefs.type='button';prefs.dataset.privacySwapPreferences='';prefs.addEventListener('click',()=>{host.remove();void chooseSwapPreferences();});dialog.append(prefs);
      const download=element('a','Scarica i miei dati','btn btn-secondary');download.href='/api/privacy/export';dialog.append(download);
      const close=element('button','Chiudi','btn btn-primary');close.type='button';const finish=()=>{host.remove();if(button.getClientRects().length)button.focus({preventScroll:true});else document.querySelector('#nav-more summary')?.focus({preventScroll:true});};close.addEventListener('click',finish);dialog.append(close);host.append(dialog);document.body.append(host);heading.focus({preventScroll:true});host.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish();}else if(e.key==='Tab'){const items=[...dialog.querySelectorAll('button:not(:disabled),a[href]')].filter(n=>n.getClientRects().length),i=items.indexOf(document.activeElement);if(e.shiftKey&&i<=0){e.preventDefault();items.at(-1)?.focus();}else if(!e.shiftKey&&(i<0||i===items.length-1)){e.preventDefault();items[0]?.focus();}}});
    }catch(e){showNotice(e.message,'error');}
  });const menu=document.getElementById('nav-more-actions');if(menu)button.append(element('span','Privacy e consensi'));(menu||document.querySelector('.nav-actions')).prepend(button);
}
export async function ensurePrivacy(key) {
  try { return await choose(key); } catch { return false; }
}
