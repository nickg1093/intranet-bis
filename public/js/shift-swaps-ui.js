import { setupShiftPickers, toIsoDate, formatDate } from './shift-pickers.js';
import { askConfirm as sharedConfirm, beginAction, showNotice as sharedNotice } from './ui-feedback.js';
// Keep feedback local to this feature and avoid obsolete stacked messages.
let dismissNotice=null;
function clearNotice(){dismissNotice?.();dismissNotice=null;}
function showNotice(message,kind='success'){if(!viewActive)return;clearNotice();dismissNotice=sharedNotice(message,kind);}
import { formatInstant } from './date-format.js';
const $=id=>document.getElementById(id==='view-title'?'view-title':'swap-'+id);
let viewActive=false,viewEpoch=0,runFlight=null,swapConfirmation=null;
const readControllers=new Set();
function askConfirm(message,label){const epoch=viewEpoch,p=sharedConfirm(message,label);const overlay=[...document.querySelectorAll('.ui-confirm')].at(-1);swapConfirmation=overlay;return p.then(ok=>ok&&viewActive&&epoch===viewEpoch).finally(()=>{if(swapConfirmation===overlay)swapConfirmation=null;});}
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const svg=id=>{const s=document.createElementNS('http://www.w3.org/2000/svg','svg');s.setAttribute('class','ic sm');s.setAttribute('aria-hidden','true');const u=document.createElementNS(s.namespaceURI,'use');u.setAttribute('href','/icons/sprite.svg#i-'+id);s.append(u);return s;};
const btn=(text,action,primary=false,icon='check')=>{const b=node('button',null,'btn '+(primary?'btn-primary':'btn-secondary'));b.type='button';b.append(svg(icon),node('span',text));b.addEventListener('click',()=>run(action,b));return b;};
const dayAdd=(date,n)=>{const d=new Date(date+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
const today=()=>{const p=Object.fromEntries(new Intl.DateTimeFormat('it-IT',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(x=>[x.type,x.value]));return [p.year,p.month,p.day].join('-');};
const tomorrow=()=>dayAdd(today(),1);
const monthStart=d=>d.slice(0,7)+'-01';
const monthMove=(m,n)=>{const d=new Date(m+'T12:00:00Z');d.setUTCMonth(d.getUTCMonth()+n);return d.toISOString().slice(0,10);};
let linkedId=null;
const validLink=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)?value:null;
let linkedItem=null,linkedChecked=false;
const menus=[];
function positionOptions(options,anchor){const rect=anchor.getBoundingClientRect(),v=window.visualViewport?.height||innerHeight;const below=v-rect.bottom-12,above=rect.top-12;const up=below<190&&above>below;options.classList.toggle('opens-up',up);options.style.maxHeight=Math.max(110,Math.min(340,up?above:below))+'px';}
function setupMenu(id){
 const select=$(id),parent=select.parentElement,label=parent.querySelector('label');
 const wrap=node('div',null,'swap-menu'),trigger=node('button',null,'swap-menu-trigger'),options=node('div',null,'swap-menu-options');
 trigger.type='button';trigger.id=select.id+'-trigger';trigger.setAttribute('aria-haspopup','listbox');trigger.setAttribute('aria-controls',select.id+'-options');trigger.setAttribute('aria-expanded','false');
 options.id=select.id+'-options';options.setAttribute('role','listbox');options.hidden=true;
 if(label){label.htmlFor=trigger.id;label.id=select.id+'-label';trigger.setAttribute('aria-labelledby',label.id+' '+trigger.id+'-value');options.setAttribute('aria-labelledby',label.id);}
 const value=node('span');value.id=trigger.id+'-value';trigger.append(value,svg('chevron-down'));select.hidden=true;select.tabIndex=-1;wrap.append(trigger,options);parent.append(wrap);
 const close=(focus=false)=>{options.hidden=true;trigger.setAttribute('aria-expanded','false');if(focus)trigger.focus();};
 const sync=()=>{value.textContent=select.selectedOptions[0]?.textContent||'Seleziona';trigger.disabled=select.disabled;};
 const open=()=>{if(trigger.disabled)return;closeAllMenus();options.replaceChildren();
  for(const opt of select.options){const b=node('button',null,'swap-menu-option');b.type='button';b.setAttribute('role','option');b.setAttribute('aria-selected',String(opt.selected));b.disabled=opt.disabled;b.append(node('span',opt.textContent));if(opt.selected)b.append(svg('check'));b.addEventListener('click',()=>{select.value=opt.value;sync();close(true);select.dispatchEvent(new Event('change',{bubbles:true}));});options.append(b);}
  options.hidden=false;trigger.setAttribute('aria-expanded','true');positionOptions(options,trigger);const selected=options.querySelector('[aria-selected=true]:not(:disabled)')||options.querySelector('button:not(:disabled)');selected?.focus({preventScroll:true});if(selected)options.scrollTop=Math.max(0,selected.offsetTop-options.clientHeight/2);};
 trigger.addEventListener('click',()=>options.hidden?open():close(true));
 trigger.addEventListener('keydown',e=>{if(['ArrowDown','ArrowUp'].includes(e.key)){e.preventDefault();open();}});
 options.addEventListener('keydown',e=>{const a=[...options.querySelectorAll('button:not(:disabled)')],i=a.indexOf(document.activeElement);if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close(true);}else if(e.key==='Tab'){close(true);}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();a[e.key==='Home'?0:e.key==='End'?a.length-1:(i+(e.key==='ArrowDown'?1:-1)+a.length)%a.length]?.focus();}});
 select.addEventListener('change',sync);menus.push({wrap,close,sync,options,trigger});sync();
}
function closeAllMenus(){for(const m of menus)m.close();closeCodeOptions();}
function syncMenus(){for(const m of menus)m.sync();}
const fmt=v=>formatDate(v)||'';
const role=v=>v==='captain'?'Comandante':'Marinaio';
const min=v=>v==null?'—':Math.floor(v/60)+'h '+String(v%60).padStart(2,'0')+'m';
const outcome=v=>v==='yes'?'positivo':v==='no'?'negativo':'in attesa';
const states={open:'Aperta',agreed:'Accordo tra colleghi',closed:'Conclusa',cancelled:'Annullata',pending:'Proposta in attesa',rejected:'Rifiutata',withdrawn:'Ritirata',approved:'Esito positivo dichiarato da entrambi',refused:'Esito negativo dichiarato'};
let data=null,consent=null,catalog=[],vacationPeriods=[],vacationReady=false,catalogReady=false,tab='board',proposal=null,editing=null,pending=null,busy=false,calendarMonth='',chosenCalendar=null,lastCalendarRequest=0,reviewAction=null;
// Invalidate outstanding read responses when the account or consent changes.
let accessGeneration=0;
let draftRevision=null;
const systemTheme=()=>matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';
export function applyAccountTheme(theme){const root=document.documentElement;root.dataset.accountTheme=['light','dark'].includes(theme)?theme:'system';root.dataset.theme=root.dataset.accountTheme==='system'?systemTheme():root.dataset.accountTheme;}
function clearPrivateView(){
 accessGeneration++;lastCalendarRequest++;rosterSearchVersion++;
 data=null;linkedItem=null;linkedChecked=false;rosterResult=null;rosterState=null;recoveryItems=[];
 $('main').hidden=true;$('settings').disabled=true;$('refresh').disabled=false;
 $('recovery').hidden=true;$('draft-panel').hidden=true;$('draft-info').replaceChildren();draftRevision=null;clearRosterRange();resetAutoDraft();resetHistory();closeEditor();hideModal('settings-modal');
 $('roster-sharing').hidden=true;
 for(const id of ['roster-results','roster-mine','recent-list','calendar-items','review-data','review-comparison','proposal-context','search-results','code-options'])$(id).replaceChildren();
 $('form').reset();restAlternatives=[];editorOrigin=null;
 for(const id of ['auto-state','auto-info','roster-range-info','recovery-message','calendar-status','calendar-period','rest-alternatives','rest-detail','source-info','code-status','review-note','review-error','form-error'])$(id).replaceChildren();
 for(const id of ['offer-start','offer-end','offer-paid','rest-extra-date','roster-share-date','roster-range-from','roster-range-to','roster-code','roster-date','roster-second'])$(id).value='';
 for(const id of ['matching','calendar-check'])$(id).checked=false;
 $('auto-active').hidden=true;$('auto-new').hidden=true;$('roster-own').hidden=true;syncMenus();clearNotice();
}
async function api(path='',method='GET',body){
 if(!viewActive)throw Error('Sezione non attiva.');
 const generation=accessGeneration;
 const mutation=method!=='GET'&&!['/search','/roster/range-preview','/operations/status'].includes(path)&&!path.endsWith('/preview')&&!path.endsWith('/edit-preview')&&!path.endsWith('/calendar-preview');
 let r,j;
 const headers=body?{'Content-Type':'application/json'}:{};
 if(!(path==='/consent'&&method==='GET')){
  if(!consent?.account_scope)throw Error('Verifica prima l’account autenticato.');
  headers['X-Shift-Swap-Account']=consent.account_scope;
  if(path!=='/appearance'&&consent.access_revision)headers['X-Shift-Swap-Access']=consent.access_revision;
 }
 const controller=mutation?null:new AbortController();if(controller)readControllers.add(controller);
 const signal=controller?AbortSignal.any([controller.signal,AbortSignal.timeout(25000)]):AbortSignal.timeout(25000);
 try{r=await fetch('/api/shift-swaps'+path,{method,cache:'no-store',signal,headers,body:body?JSON.stringify(body):undefined});try{j=await r.json();}catch{j=null;}}
 catch(e){throw Object.assign(Error(mutation?'Connessione interrotta: esito non confermato. Riprova la stessa operazione senza modificare i dati, oppure controlla I miei cambi.':'Connessione non disponibile. Riprova.'),{uncertain:mutation});}
 finally{if(controller)readControllers.delete(controller);}
 // A response from a previous access generation must not change the current view, even on denial.
 if(!viewActive||generation!==accessGeneration)throw Object.assign(Error('Accesso cambiato. Aggiorna la pagina prima di continuare.'),{uncertain:mutation});
 if(r.status===401){clearPrivateView();location.replace('/login.html?returnTo='+encodeURIComponent('/cambi'+(linkedId?'?richiesta='+linkedId:'')));throw Error('Sessione scaduta.');}
 if(r.status===409&&['SWAP_ACCOUNT_CHANGED','SWAP_ACCESS_CHANGED'].includes(j?.code)){clearPrivateView();if(j.code==='SWAP_ACCOUNT_CHANGED'){consent=null;}status('Accesso o autorizzazioni cambiati. Usa Aggiorna per ricaricare l’area personale.');}
 if(r.status===403&&(j?.code==='SWAP_CONSENT_REQUIRED'||path==='')){clearPrivateView();status('Accesso non disponibile. Usa Aggiorna per verificare il consenso.');}
 if(!r.ok){const uncertain=mutation&&r.status>=500;const e=Error(uncertain?'Salvataggio non confermato. Riprova la stessa operazione senza modificare i dati, oppure controlla I miei cambi.':j?.error||(r.status===429?'Troppe richieste: riprova tra poco.':'Operazione non riuscita.'));e.status=r.status;e.code=j?.code;e.uncertain=uncertain;if(r.status===429){const retry=Number(r.headers.get('Retry-After'));e.retryMs=Number.isFinite(retry)&&retry>0?retry*1000:45000;}throw e;}
 if(!j||typeof j!=='object'||!r.headers.get('content-type')?.includes('json'))throw Object.assign(Error(mutation?'Risposta non valida: esito non confermato. Riprova lo stesso invio.':'Risposta del server non valida.'),{uncertain:mutation});
 return j;
}
// Recovery references are persisted by the authenticated account on the server.
let recoveryItems=[];
function displayRecovery(){
 const count=recoveryItems.filter(x=>x.recorded).length,unknown=recoveryItems.length-count;
 $('recovery').hidden=!recoveryItems.length;
 $('recovery-message').textContent=[count?count+' operazioni risultano registrate.':'',unknown?unknown+' invii non risultano registrati al momento della verifica. Controlla I miei cambi prima di inviarli nuovamente.':''].filter(Boolean).join(' ');
 $('recovery-check').hidden=!unknown;
 const roster=recoveryItems.filter(x=>x.type==='roster');
 $('recovery-roster').hidden=!roster.length;
 if(roster.length)$('recovery-message').textContent+=' '+roster.length+' riferimenti riguardano il Prospetto condiviso.';
}
async function recoverOperations(){
 if(!data)return;
 const generation=accessGeneration,result=await api('/operations/recovery');
 if(!Array.isArray(result.items)||result.items.length>20||new Set(result.items.map(x=>x?.id)).size!==result.items.length||result.items.some(x=>typeof x.id!=='string'||typeof x.recorded!=='boolean'))throw Error('Esito verifica non disponibile.');
 if(generation!==accessGeneration||!data)return;
 recoveryItems=result.items;displayRecovery();
}
async function dismissRecovery(){
 const ids=recoveryItems.map(x=>x.id);
 if(ids.length)await api('/operations/recovery/ack','POST',{ids});
 await recoverOperations();
}
async function acknowledgeOperation(id){
 try{await api('/operations/recovery/ack','POST',{ids:[id]});}catch{/* The confirmed business write remains confirmed; its marker can be checked later. */}
}
async function rosterMutation(kind,path,body={}){
 const id=crypto.randomUUID();
 try{
  const marker=await api('/operations/recovery','POST',{id,kind});
  if(marker.id!==id)throw Error('Riferimento non valido.');
 }catch{throw Error('Riferimento di recupero non confermato. Nessuna nuova modifica del prospetto inviata. Aggiorna per verificare.');}
 let result;
 try{result=await api(path,'POST',{...body,operation_id:id});}
 catch(e){
  if(e.uncertain){
   // A new interaction must use a fresh server preview, not blindly repeat an old operation.
   clearRosterRange();resetAutoDraft();
   try{await recoverOperations();if(data)await loadRosterState();}catch{}
   throw Error('Esito della modifica del prospetto non confermato. Verifica gli ultimi invii e lo stato del prospetto prima di riprovare.');
  }
  if(e.status>=400&&e.status<500)await acknowledgeOperation(id);
  throw e;
 }
 await acknowledgeOperation(id);
 return result;
}
function status(s){if(viewActive)$('status').textContent=s;}
function localError(id,message){const el=$(id);el.textContent=message||'';el.hidden=!message;}
async function run(fn,button=null){if(!viewActive||busy)return;busy=true;const epoch=viewEpoch;clearNotice();status('');let release=null;
 if(button)release=beginAction(button,'Attendi…');
 const task=(async()=>{try{await fn();}catch(e){if(!viewActive||epoch!==viewEpoch)return;const msg=e.message||'Operazione non riuscita.';if(!$('review-modal').hidden)localError('review-error',msg);else if(!$('editor').hidden)localError('form-error',msg);else status(msg);showNotice(msg,'error');}
 finally{release?.();busy=false;}})();runFlight=task;
 try{await task;}finally{if(runFlight===task)runFlight=null;}}
function choice(){return consent.state.choice;}
async function loadConsent(snapshot=null){
 const fresh=snapshot||await api('/consent');if(data&&(!fresh.eligible||fresh.state.choice!=='accept'||fresh.account_scope!==consent?.account_scope||fresh.access_revision!==consent?.access_revision))clearPrivateView();consent=fresh;accessRetryAt=0;applyAccountTheme(fresh.theme);
 $('policy').textContent=consent.policy.text;
 $('choice-state').textContent='Versione '+consent.policy.version+' · Stato: '+({accept:'Attivo',deny:'Rifiutato',revoke:'Revocato',unset:'Da esprimere'}[choice()]||'Da esprimere')+(consent.state.created_at?' · '+formatInstant(consent.state.created_at):'');
 $('consent').hidden=choice()==='accept'&&consent.eligible;
 $('accept').hidden=!consent.eligible||choice()==='accept';$('deny').hidden=choice()==='accept'||consent.state.previous==='accept';$('revoke').hidden=consent.state.previous!=='accept'&&choice()!=='accept';$('consent-close').hidden=choice()!=='accept'||!consent.eligible;
 $('main').hidden=choice()!=='accept'||!consent.eligible;
 if(!consent.eligible)status('BETA riservata a Comandanti e Marinai approvati.');
 $('settings').disabled=$('main').hidden;$('refresh').disabled=false;
 if(!$('main').hidden){$('new').disabled=true;await Promise.all([refresh(),loadCatalog(),loadVacationPeriods()]);$('new').disabled=false;try{await recoverOperations();}catch(e){status('Verifica degli ultimi invii non disponibile: usa Aggiorna per riprovare.');}}else {$('recovery').hidden=true;recoveryItems=[];data=null;linkedItem=null;linkedChecked=false;rosterResult=null;rosterState=null;recoveryItems=[];$('recovery').hidden=true;clearRosterRange();$('roster-results').replaceChildren();$('roster-mine').replaceChildren();$('recent-list').replaceChildren();resetHistory();closeEditor();}if($('main').hidden)status(consent.eligible?'':'BETA riservata a Comandanti e Marinai approvati.');
}
async function setConsent(c){
 if(c==='revoke'&&!await askConfirm('Revocare il consenso? Richieste, proposte e storico collegati verranno rimossi anche dalla vista degli altri partecipanti. Il calendario personale non sarà modificato.'))return;
 await api('/consent','PUT',{choice:c,version:consent.policy.version,hash:consent.hash});clearPrivateView();await loadConsent();
}
let catalogLoading=null;
async function loadCatalog(){
 if(catalogLoading)return catalogLoading;
 catalogLoading=(async()=>{try{const result=await api('/catalog');if(!Array.isArray(result))throw Error('Risposta catalogo non valida.');catalog=result;catalogReady=true;fillLines();if(!$('editor').hidden){updateOfferFields();if(!$('code-options').hidden)showCodeOptions();}}catch(e){catalogReady=false;status('Catalogo non disponibile: usa Aggiorna per riprovare.');if(!$('editor').hidden)updateOfferFields();}})();
 try{await catalogLoading;}finally{catalogLoading=null;}
}
async function loadVacationPeriods(){
 try{const p=await api('/vacation-periods');if(!Array.isArray(p))throw Error('Catalogo ferie non valido');vacationPeriods=p;vacationReady=true;}
 catch{vacationPeriods=[];vacationReady=false;}
 if(!$('editor').hidden)formVisibility();
}
const vacationLabel=p=>p.label+' · '+fmt(p.from)+' – '+fmt(p.to);
function vacationOptions(){
 const offer=$('vacation-period'),desired=$('wanted-period'),selected=offer.value,preferred=desired.value;
 const length=p=>(Date.parse(p.to)-Date.parse(p.from))/86400000+1;
 const compatible=(a,b)=>a&&b&&a.id!==b.id&&a.campaign===b.campaign&&(a.to<b.from||b.to<a.from)&&length(a)===length(b);
 const offered=vacationPeriods.filter(p=>!proposal||compatible({id:proposal.offer.period_id,campaign:proposal.offer.campaign,from:proposal.offer.from,to:proposal.offer.to},p)&&(!proposal.wanted.period_id||p.id===proposal.wanted.period_id));
 offer.replaceChildren(new Option('Seleziona un periodo',''),...offered.map(p=>new Option(vacationLabel(p),p.id)));offer.value=offered.some(p=>p.id===selected)?selected:'';
 const own=vacationPeriods.find(p=>p.id===offer.value),options=vacationPeriods.filter(p=>compatible(own,p));
 desired.replaceChildren(new Option('Seleziona un periodo',''),...options.map(p=>new Option(vacationLabel(p),p.id)));desired.value=options.some(p=>p.id===preferred)?preferred:'';
 $('vacation-status').textContent=!vacationReady?'Catalogo aziendale non disponibile. Riprova con Aggiorna.':!vacationPeriods.length?'Nessun periodo aziendale configurato: il cambio ferie non è ancora disponibile.':!offered.length?'Nessun periodo compatibile disponibile.':'Seleziona soltanto il periodo intero che ti è stato assegnato.';
 offer.disabled=!offered.length;desired.disabled=!options.length;
}
function fillLines(){
 const lines=[...new Set(catalog.map(x=>x.line))].sort();
 for(const id of ['filter-line','wanted-line']){const el=$(id),old=el.value;el.replaceChildren(new Option(id==='filter-line'?'Tutte':'Qualsiasi',''),...lines.map(x=>new Option(x,x)));el.value=old;}
 syncMenus();
}
async function fetchLinked(){if(!linkedId)return null;try{return await api('/requests/'+linkedId);}catch(e){if(e.status!==404)throw e;return null;}}
async function refresh(){
 data=await api();boardRetryAt=0;linkedItem=await fetchLinked();linkedChecked=!!linkedId; $('matching').checked=!!data.preferences.matching;$('calendar-check').checked=!!data.preferences.calendar_check;
 $('calendar-check').disabled=!data.calendar||!$('matching').checked;$('load-calendar').disabled=!data.calendar;$('use-calendar').disabled=!data.calendar;
 $('calendar-hint').textContent=data.calendar?'':'Calendario personale non attivo. Puoi usare il catalogo.';
 $('calendar-link-wrap').hidden=!data.calendar;
 render();if(tab==='mine'&&!$('history').hidden)await loadHistory(historyPage);
}
function offerText(o){return o.kind==='vacation'?(o.label||'Ferie (richiesta precedente)')+' · '+fmt(o.from)+' – '+fmt(o.to):o.code+' · '+fmt(o.from)+' · '+o.start_time+'–'+o.end_time+(o.end_time<=o.start_time?' (+1 giorno)':'')+(o.line?' · '+o.line:'');}
function wantedText(w){return (w.mode==='same'?'Stessa giornata':w.mode==='rest'?'Cambio riposo · cedo uno dei riposi: '+(w.rest_dates||[w.from]).map(fmt).join(', '):w.mode==='open'?'Ricerca aperta':(w.label?w.label+' · ':'')+fmt(w.from)+' – '+fmt(w.to))+(w.code?' · '+w.code:'')+(w.band?' · '+({morning:'Mattina',afternoon:'Pomeriggio',evening:'Sera'}[w.band]):'')+(w.start?' · dalle '+w.start:'')+(w.end?' · entro '+w.end:'')+(w.line?' · '+w.line:'');}
function pairText(a,b){const wrap=node('div',null,'swap-pair');for(const [label,text] of [['Offre',a],['Cerca / riceve',b]]){const box=node('div');const heading=node('strong');heading.append(svg(label==='Offre'?'calendar':'repeat'),node('span',label));box.append(heading,node('p',text));wrap.append(box);}return wrap;}
function restRows(off,inc){
 if(off.kind!=='work'||inc.kind!=='work'||off.from===inc.from)return [];
 return [reviewRow('Tu · '+fmt(off.from),off.code+' → Riposo'),reviewRow('Tu · '+fmt(inc.from),'Riposo → '+inc.code),reviewRow('Collega · '+fmt(off.from),'Riposo → '+off.code),reviewRow('Collega · '+fmt(inc.from),inc.code+' → Riposo')];
}
const allowanceText=e=>e.allowances_known===false?'Non determinabili':e.allowances.join(', ')||'Nessuna';
function compare(c){
 const wrap=node('div',null,'swap-comparison');wrap.append(node('h4','Confronto indicativo'));
 const t=node('table',null,'swap-preview-table'),h=node('tr');for(const v of ['Voce','Attuale','Proposto']){const th=node('th',v);th.scope='col';h.append(th);}const thead=node('thead');thead.append(h);t.append(thead);const tbody=node('tbody');t.append(tbody);
 const a=c.offered,b=c.incoming;
 const rs=a.kind==='vacation'? [['Giorni di calendario',a.calendar_days,b.calendar_days]]:[['Presenza',min(a.presence_minutes),min(b.presence_minutes)],['Ore retribuite',min(a.paid_minutes),min(b.paid_minutes)],['Eccedenza',min(a.overtime),min(b.overtime)],['Carenza',min(a.shortfall),min(b.shortfall)],['Notturno',min(a.night),min(b.night)],['Indennità suggerite',allowanceText(a),allowanceText(b)]];
 for(const r of rs){const row=node('tr');for(const [i,v] of r.entries()){const cell=node(i===0?'th':'td',v);if(i===0)cell.scope='row';row.append(cell);}tbody.append(row);}
 wrap.append(t);
 if(a.kind==='work'){const diff=b.paid_minutes-a.paid_minutes;wrap.append(node('p','Differenza ore retribuite: '+(diff>=0?'+':'−')+min(Math.abs(diff))));}
 wrap.append(node('p',a.kind==='vacation'?'Non sono calcolate le ferie contrattuali effettivamente scalate.':'Stime del singolo turno, non importi economici o conteggio mensile definitivo.','muted'));
 return wrap;
}
function filtered(r){
 const o=r.offer,date=toIsoDate($('filter-date').value),month=$('filter-month').value.trim(),kind=$('filter-kind').value,line=$('filter-line').value,time=$('filter-time').value;
 if(date&&(date<o.from||date>o.to))return false;
 if(month){const m=/^(0[1-9]|1[0-2])\/(\d{4})$/.exec(month);if(!m)return false;const key=m[2]+'-'+m[1];if(o.from.slice(0,7)>key||o.to.slice(0,7)<key)return false;}
 if(kind&&o.kind!==kind||line&&o.line!==line)return false;
 if(time&&(o.kind!=='work'||(time==='morning'&&o.start_time>='12:00')||(time==='afternoon'&&(o.start_time<'12:00'||o.start_time>='18:00'))||(time==='evening'&&o.start_time<'18:00')))return false;
 return true;
}
function reqCard(r,mine){
 const card=node('article',null,'surface swap-item');
 const head=node('header'),h=node('h3');h.append(svg(r.offer.kind==='vacation'?'calendar':'clock'),node('span',r.offer.kind==='vacation'?'Periodo ferie aziendale':r.offer.code+(r.offer.line?' · '+r.offer.line:'')));head.append(h);card.append(head);const meta=node('p',null,'swap-meta');meta.append(svg('user'),node('span',r.owner.name+' · '+role(r.owner.qualification)));card.append(meta,pairText(offerText(r.offer),wantedText(r.wanted)));
 if(r.offer.kind==='work'&&(r.offer.pontile||r.offer.cavana))card.append(node('p',[r.offer.pontile&&'Cambio: '+r.offer.pontile,r.offer.cavana&&'Cavana: '+r.offer.cavana].filter(Boolean).join(' · '),'muted'));
 const a=node('div',null,'swap-actions');
 if(mine){a.append(node('strong',r.status==='open'?(r.expired?'Scaduta':r.stale?'Da aggiornare':states[r.status]):states[r.status]));if(r.stale)card.append(node('p','Il turno, il periodo o le date disponibili non sono più validi. Modifica la richiesta se possibile, oppure annullala e pubblicane una nuova.','muted'));if(r.status==='open'&&!r.expired&&!r.stale)a.append(btn('Copia per WhatsApp',async()=>{const message='Cerco un cambio: offro '+offerText(r.offer)+'; cerco '+wantedText(r.wanted)+'. '+location.origin+'/cambi?richiesta='+encodeURIComponent(r.id);try{await navigator.clipboard.writeText(message);showNotice('Testo copiato per WhatsApp.');}catch{let area=node('textarea',message,'swap-copy-text');area.setAttribute('aria-label','Testo da copiare per WhatsApp');area.readOnly=true;area.value=message;card.append(area);area.focus();area.select();}},false,'copy'));if(r.editable)a.append(btn('Modifica richiesta',async()=>openEdit(await api('/requests/'+r.id+'/edit')),false,'edit'));if(r.status==='open')a.append(btn('Annulla',async()=>{if(await askConfirm('Annullare questa richiesta?','Annulla richiesta')){await api('/requests/'+r.id+'/cancel','POST',{});await refresh();}},false,'trash'));}
 else a.append(btn('Proponi cambio',()=>openEditor(r),true,'repeat'));
 card.append(a);return card;
}
function proposalCard(p){
 const c=node('article',null,'surface swap-item');const title=node('h3');title.append(svg('repeat'),node('span',(p.direct?'Proposta diretta · ':'')+(states[p.status]||p.status)));c.append(title,node('p','Con '+(p.isOwner?p.proposer.name:p.owner.name),'swap-meta'),pairText(offerText(p.offered),offerText(p.incoming)));if(p.offered.kind==='work'&&p.offered.from!==p.incoming.from){const detail=node('div',null,'shift-review-data');detail.append(...restRows(p.offered,p.incoming));c.append(detail);}const details=node('details'),summary=node('summary');summary.append(svg('chart'),node('span','Confronto ore e indennità'),svg('chevron-down'));details.append(summary,compare(p.comparison));c.append(details);
 const a=node('div',null,'swap-actions');
 const act=async action=>{await api('/proposals/'+p.id+'/action','POST',{action});await refresh();};
 if(p.status==='pending'){if(p.expired||p.stale)c.append(node('p',p.expired?'Date trascorse: non è più possibile confermare lo scambio.':'Turno o richiesta modificati: occorre una nuova proposta.','muted'));if(p.isOwner){if(!p.expired&&!p.stale)a.append(btn('Controlla proposta',()=>showReview({title:'Controlla il cambio',rows:[reviewRow('Offri',offerText(p.offered)),reviewRow('Ricevi',offerText(p.incoming)),...restRows(p.offered,p.incoming)],comparison:compare(p.comparison),label:'Conferma accordo',action:async()=>{await act('accept');hideModal('review-modal');showNotice('Accordo confermato.');}}),true));a.append(btn('Rifiuta',async()=>{if(await askConfirm('Rifiutare la proposta?','Rifiuta'))await act('reject');},false,'close'));}else a.append(btn('Ritira',async()=>{if(await askConfirm('Ritirare la proposta?','Ritira'))await act('withdraw');},false,'close'));}
 if(['agreed','approved','refused'].includes(p.status)){
  const s='Richiesta di cambio '+(p.offered.kind==='vacation'?'ferie programmate':'turno')+'\n'+p.owner.name+' e '+p.proposer.name+'\n'+(p.isOwner?p.owner.name:p.proposer.name)+' offre: '+offerText(p.offered)+'\n'+(p.isOwner?p.proposer.name:p.owner.name)+' offre: '+offerText(p.incoming)+(p.offered.kind==='work'&&p.offered.from!==p.incoming.from?'\nCambio riposo: '+fmt(p.offered.from)+' '+(p.isOwner?p.owner.name:p.proposer.name)+' da '+p.offered.code+' a riposo; '+(p.isOwner?p.proposer.name:p.owner.name)+' da riposo a '+p.offered.code+'.\n'+fmt(p.incoming.from)+' '+(p.isOwner?p.owner.name:p.proposer.name)+' da riposo a '+p.incoming.code+'; '+(p.isOwner?p.proposer.name:p.owner.name)+' da '+p.incoming.code+' a riposo.':'')+'\nAccordo tra colleghi; si chiede verifica e autorizzazione dell’ufficio competente.';
  a.append(btn('Copia riepilogo',async()=>{try{if(!navigator.clipboard)throw Error('Clipboard non disponibile');await navigator.clipboard.writeText(s);showNotice('Riepilogo copiato.');}catch{let area=c.querySelector('textarea');if(!area){area=node('textarea',null,'swap-copy-text');area.setAttribute('aria-label','Riepilogo dello scambio da copiare');area.readOnly=true;area.value=s;c.append(area);}area.focus();area.select();status('Seleziona e copia il riepilogo.');}},false,'copy'));
 }
 if(p.status==='agreed'){c.append(node('p','Esito personale: '+outcome(p.own_outcome)+' · collega: '+outcome(p.other_outcome)));if(!p.own_outcome&&!p.other_outcome)a.append(btn('Ritira accordo',async()=>{if(await askConfirm('Ritira l’accordo soltanto se non è stato autorizzato dall’azienda. L’altra parte vedrà l’annullamento.','Ritira accordo'))await act('cancel_agreement');},false,'close'));if(p.legacyVacation)c.append(node('p','Accordo ferie della versione precedente: verifica con l’ufficio. Non è possibile registrare un nuovo esito positivo.','muted'));if(!p.own_outcome&&!p.legacyVacation)a.append(btn('Autorizzazione ricevuta',async()=>{if(await askConfirm('Dichiari di aver ricevuto la conferma aziendale effettiva?','Registra esito'))await act('company_yes');},true));if(!p.own_outcome)a.append(btn('Esito negativo',async()=>{if(await askConfirm('Registrare esito negativo?','Registra esito'))await act('company_no');}));}
 if(p.status==='approved'){
  if(p.applied)c.append(node('p','Calendario personale aggiornato.'));
  else if(p.offered.outside_catalog||p.incoming.outside_catalog||p.incoming.calendar_actual)c.append(node('p','Turno fuori catalogo o con orari personali: dopo l’autorizzazione aggiorna manualmente il calendario.','muted'));
  else if(data.calendar&&p.offered.kind==='work'&&!p.expired)a.append(btn('Verifica aggiornamento calendario',async()=>{
   const preview=await api('/proposals/'+p.id+'/calendar-preview','POST',{});
   if(preview.already){await refresh();return;}
   showReview({title:'Controlla il calendario',rows:preview.changes.map(x=>reviewRow(fmt(x.date),x.from+' → '+x.to+(x.start?' ('+x.start+'–'+x.end+')':''))),label:'Aggiorna',note:'Le modifiche devono corrispondere al prospetto autorizzato. Le serie future e le note delle date non cambiano.',action:async()=>{await api('/proposals/'+p.id+'/calendar','POST',{token:preview.token});hideModal('review-modal');await refresh();showNotice('Calendario personale aggiornato.');}});
  },true));
  else c.append(node('p','Per periodi di ferie o date trascorse verifica il nuovo prospetto e aggiorna manualmente il tuo calendario personale.','muted'));
 }
 c.append(a);return c;
}
function render(){
 if(!data)return;
 renderDraft();
 $('history-controls').hidden=tab!=='mine';if(tab!=='mine')resetHistory();
 const archiveOpen=tab==='mine'&&!$('history').hidden;$('filter-toggle').hidden=archiveOpen;if(archiveOpen){$('filters').hidden=true;$('filter-toggle').setAttribute('aria-expanded','false');}
 const roster=tab==='roster';$('roster-view').hidden=!roster;$('list').hidden=roster;$('new').parentElement.hidden=roster;if(roster){$('filters').hidden=true;$('filter-toggle').setAttribute('aria-expanded','false');return;}
 const list=$('recent-list');list.hidden=tab==='mine'&&!$('history').hidden;list.replaceChildren();if(tab==='board'&&linkedId&&linkedChecked){const entry=node('div',null,'swap-section');entry.append(node('h3','Richiesta condivisa'));if(linkedItem)entry.append(reqCard(linkedItem,linkedItem.own));else entry.append(node('p','La richiesta condivisa non è più disponibile, è scaduta oppure non appartiene alla tua qualifica.','muted'));list.append(entry);}
 const matching=tab==='compatible';
 if(matching&&!data.preferences.matching){const empty=node('div',null,'swap-empty');empty.append(svg('repeat'),node('p','Attiva il matching automatico nelle preferenze per vedere le corrispondenze.'),btn('Apri preferenze',()=>openModal('settings-modal'),false,'settings'));list.append(empty);return;}
 const items=(tab==='mine'?data.mine:matching?data.compatible:data.board).filter(r=>filtered(r)&&!(tab==='board'&&linkedItem?.id===r.id));
 if(!items.length&&!(tab==='board'&&linkedItem)){const empty=node('div',null,'swap-empty');empty.append(svg(matching?'repeat':'list'),node('p',tab==='mine'?(data.mine.length?'Nessuna richiesta per i filtri selezionati.':'Non hai ancora pubblicato richieste.'):matching?'Nessuna corrispondenza per i filtri selezionati.':'Nessuna richiesta per i filtri selezionati.'));list.append(empty);}
 for(const r of items){const card=reqCard(r,tab==='mine');if(tab==='board'&&new URLSearchParams(location.search).get('richiesta')===r.id){card.setAttribute('tabindex','-1');list.prepend(card);}else list.append(card);}
 if(tab==='mine'){list.prepend(node('p','Riepilogo recente. Per consultare tutti i cambi usa Archivio completo.','muted'));list.append(node('h2','Proposte e accordi'));if(!data.proposals.length)list.append(node('p','Nessuna proposta.'));for(const p of data.proposals)list.append(proposalCard(p));}
}

const catalogFor=date=>catalog.filter(t=>date&&(!t.from||t.from<=date)&&(!t.to||t.to>=date));
function closeCodeOptions(){const el=$('code-options');if(!el)return;el.hidden=true;$('code').setAttribute('aria-expanded','false');$('code-toggle').setAttribute('aria-expanded','false');}
function updateOfferFields(){
 const vacation=$('kind').value==='vacation',date=toIsoDate($('from').value),code=$('code').value.trim().toUpperCase();
 const found=catalogFor(date).find(t=>t.code===code),selected=chosenCalendar?.kind==='work'&&chosenCalendar.from===date&&chosenCalendar.code===code&&$('use-calendar').checked?chosenCalendar:editing?.offer.outside_catalog&&editing.offer.from===date&&code==='FUORI CATALOGO'&&$('use-calendar').checked?editing.offer:null;
 $('offer-start').value=vacation?'':selected?.start_time||found?.start||'';
 $('offer-end').value=vacation?'':selected?.end_time||found?.end||'';
 $('offer-paid').value=vacation?'':selected?String(Math.floor(selected.paid_minutes/60)).padStart(2,'0')+':'+String(selected.paid_minutes%60).padStart(2,'0'):found?.paid||'';
 $('code-status').textContent=vacation?'':code==='FUORI CATALOGO'&&$('use-calendar').checked?'Turno fuori catalogo: codice originale e note non condivisi. Indennità da verificare.':!catalogReady?'Catalogo non disponibile. Riprova con Aggiorna.':!date?'Inserisci una data valida.':!catalogFor(date).length?'Nessun prospetto disponibile per questa data.':found?found.line+[found.pontile&&'Cambio: '+found.pontile,found.cavana&&'Cavana: '+found.cavana].filter(Boolean).map(x=>' · '+x).join(''):code?'Scegli un codice presente nel prospetto.':'Scegli fra '+catalogFor(date).length+' turni disponibili.';
 $('source-info').textContent=$('manual').checked?'Assegnazione dichiarata da te, non verificata dal calendario.':chosenCalendar&&$('use-calendar').checked?(chosenCalendar.actual?'Selezionato dal calendario: orari e ore retribuite personali, diversi dal prospetto.':'Selezionato dal calendario personale. Le note rimangono private.'):$('use-calendar').checked?'Il server verificherà la corrispondenza con il calendario.':'';
}
function showCodeOptions(all=false){
 if($('kind').value!=='work')return;
 for(const m of menus)m.close();
 const host=$('code-options'),date=toIsoDate($('from').value),q=all?'':$('code').value.trim().toUpperCase();
 const list=catalogFor(date).filter(t=>t.code.includes(q)||t.line.toUpperCase().includes(q)).sort((a,b)=>a.code.localeCompare(b.code,'it',{numeric:true}));
 host.replaceChildren();
 for(const t of list){
  const b=node('button',null,'shift-code-option');b.type='button';b.setAttribute('role','option');b.setAttribute('aria-selected',String(t.code===$('code').value));b.append(node('strong',t.code),node('span',t.start+'–'+t.end),node('small',t.line+(t.pontile?' · '+t.pontile:'')));
  b.addEventListener('click',()=>{chosenCalendar=null;$('use-calendar').checked=false;$('code').value=t.code;updateOfferFields();$('code').focus({preventScroll:true});closeCodeOptions();});
  host.append(b);
 }
 if(!list.length){const message=node('p',!catalogReady?'Catalogo non disponibile.':!date?'Inserisci una data valida.':!catalogFor(date).length?'Nessun prospetto valido per questa data.':'Nessun turno trovato.','muted');host.append(message);}
 host.hidden=false;$('code').setAttribute('aria-expanded','true');$('code-toggle').setAttribute('aria-expanded','true');positionOptions(host,$('code'));
}
let restAlternatives=[];
function renderRestAlternatives(){
 const host=$('rest-alternatives');host.replaceChildren();
 for(const date of restAlternatives){
  const r=node('div',null,'swap-rest-alt');r.append(node('span',fmt(date)),btn('Rimuovi '+fmt(date),()=>{restAlternatives=restAlternatives.filter(d=>d!==date);$('rest-confirm').checked=false;formChange('rest-extra');},false,'close'));host.append(r);
 }
 $('rest-extra-add').disabled=restAlternatives.length>=6;
}
function formVisibility(){
 const vacation=$('kind').value==='vacation',manual=!vacation&&$('manual').checked;
 $('manual-wrap').hidden=vacation;$('manual-fields').hidden=!manual;if(manual){$('use-calendar').checked=false;chosenCalendar=null;closeCodeOptions();}
 $('to-wrap').hidden=true;$('from-wrap').hidden=vacation;for(const id of ['code','offer-start','offer-end','offer-paid'])$(id+'-wrap').hidden=vacation||manual;$('vacation-period-wrap').hidden=!vacation;$('load-calendar').parentElement.hidden=vacation;$('calendar-link-wrap').hidden=vacation||manual||!data?.calendar;if(vacation){$('use-calendar').checked=false;chosenCalendar=null;vacationOptions();}$('submit').disabled=vacation&&!vacationPeriods.length;
 for(const opt of $('mode').options)opt.disabled=vacation?['same','rest'].includes(opt.value):['dates','open'].includes(opt.value);
 if($('mode').selectedOptions[0]?.disabled)$('mode').value=vacation?'dates':'same';
 const mode=proposal?.wanted.mode||$('mode').value,rest=!vacation&&mode==='rest';
 $('wanted-from-wrap').hidden=!rest||!!proposal;$('rest-alternatives-wrap').hidden=!rest||!!proposal;renderRestAlternatives();$('wanted-to-wrap').hidden=true;$('wanted-period-wrap').hidden=vacation?mode!=='dates'||!!proposal:true;
 $('rest-confirm-wrap').hidden=!rest;$('rest-detail').textContent=rest?'Riposo da cedere: '+(proposal?fmt(proposal.offer.from):[$('wanted-from').value,...restAlternatives.map(fmt)].filter(Boolean).join(', ')||'seleziona la data qui sotto')+'. Le giornate senza dati non sono riposi verificati.':'';
 $('rest-confirm').disabled=$('use-calendar').checked;if($('use-calendar').checked)$('rest-confirm').checked=false;$('rest-confirm').parentElement.hidden=$('use-calendar').checked;
 const type=$('wanted-type').value,previous=$('wanted-code').value,desiredDate=rest?toIsoDate($('wanted-from').value):toIsoDate($('from').value);
 const codes=[...new Set((rest?[desiredDate,...restAlternatives]:[desiredDate]).flatMap(d=>catalogFor(d).map(x=>x.code)))].sort();
 $('wanted-code').replaceChildren(new Option('Scegli codice',''),...codes.map(c=>new Option(c,c)));$('wanted-code').value=codes.includes(previous)?previous:'';
 $('wanted-type-wrap').hidden=vacation;$('wanted-code-wrap').hidden=vacation||type!=='exact';$('wanted-line-wrap').hidden=vacation;
 for(const id of ['start-wrap','end-wrap'])$(id).hidden=vacation||type!=='custom';
 $('search').hidden=!!proposal||!!editing;$('search').disabled=vacation&&!vacationPeriods.length;
 $('draft-save').hidden=!!proposal||!!editing;$('draft-help').hidden=!!proposal||!!editing;$('draft-save').disabled=vacation&&!vacationPeriods.length;
 syncMenus();updateOfferFields();
}
function openModal(id){closeAllMenus();$(id).hidden=false;}
function hideModal(id){$(id).hidden=true;if(id==='review-modal')reviewAction=null;}
let editorOrigin=null;
function closeEditor(){
 hideModal('review-modal');hideModal('calendar-modal');closeAllMenus();$('editor').hidden=true;$('board-view').hidden=false;if(viewActive)$('view-title').textContent='Cambi turno e ferie';pending=null;chosenCalendar=null;proposal=null;editing=null;draftRevision=null;
}
function openEditor(r=null){
 if($('editor').hidden)editorOrigin=document.activeElement;
 proposal=r;editing=null;pending=null;chosenCalendar=null;restAlternatives=[];draftRevision=null;$('form').reset();localError('form-error','');$('editor-title').textContent=r?'Proponi un cambio':'Pubblica richiesta';$('view-title').textContent=$('editor-title').textContent;$('wanted').hidden=!!r;$('kind').disabled=!!r;
 $('from').value=fmt((r?.wanted?.rest_dates||[r?.wanted?.from]).find(d=>d&&d>=tomorrow())||tomorrow());
 $('to').value=$('from').value;
 if(r)$('kind').value=r.offer.kind;
 $('submit').querySelector('span').textContent=r?'Controlla proposta':'Controlla / pubblica';$('search-results').hidden=true;$('search-results').replaceChildren();
 $('proposal-context').hidden=!r;$('proposal-context').replaceChildren();
 if(r)$('proposal-context').append(node('h3','Richiesta del collega'),pairText(offerText(r.offer),wantedText(r.wanted)));
 $('board-view').hidden=true;$('editor').hidden=false;formVisibility();window.scrollTo(0,0);($('kind').value==='vacation'?$('vacation-period-trigger'):$('from')).focus({preventScroll:true});
 if(!catalogReady)void loadCatalog();
}
function openEdit(r){
 openEditor();editing=r;
 $('editor-title').textContent='Modifica richiesta';$('view-title').textContent='Modifica richiesta';
 $('submit').querySelector('span').textContent='Controlla / salva';
 $('kind').value=r.offer.kind;$('from').value=fmt(r.offer.from);$('code').value=r.offer.code||'';restoreManual(r.offer);if(r.calendar)chosenCalendar=r.offer;
 $('mode').value=r.wanted.mode;$('use-calendar').checked=r.calendar;
 $('wanted-from').value=fmt(r.wanted.from);restAlternatives=(r.wanted.rest_dates||[]).slice(1);
 $('wanted-type').value=r.wanted.code?'exact':r.wanted.band||(r.wanted.start||r.wanted.end?'custom':'any');
 $('start').value=r.wanted.start||'';$('end').value=r.wanted.end||'';$('wanted-line').value=r.wanted.line||'';
 formVisibility();
 if(r.offer.kind==='vacation'){
  $('vacation-period').value=r.offer.period_id||'';vacationOptions();$('wanted-period').value=r.wanted.period_id||'';
 }else if(r.wanted.code)$('wanted-code').value=r.wanted.code;
 $('search').hidden=true;syncMenus();
}
function restoreManual(offer){
 const manual=offer?.manual_declared===true;
 $('manual').checked=manual;
 if(manual){$('manual-start').value=offer.start_time;$('manual-end').value=offer.end_time;$('manual-paid').value=String(Math.floor(offer.paid_minutes/60)).padStart(2,'0')+':'+String(offer.paid_minutes%60).padStart(2,'0');$('manual-declare').checked=true;}
}
function manualMinutes(text){
 const m=/^(\d{2}):([0-5]\d)$/.exec(text.trim());
 if(!m||Number(m[1])>23)throw Error('Inserisci ore e minuti nel formato HH:MM.');
 return Number(m[1])*60+Number(m[2]);
}
async function reviewSearchMatch(r,draft,selected){
 openEditor(r);
 $('from').value=fmt(draft.offer.from);$('code').value=draft.offer.code||'';
 $('use-calendar').checked=draft.calendar===true;chosenCalendar=selected;restoreManual(draft.offer);
 $('rest-confirm').checked=draft.rest_confirmed===true;
 if(draft.offer.kind==='vacation'){$('vacation-period').value=draft.offer.period_id;$('vacation-assigned').checked=true;}
 formVisibility();
 await submit();
}
function dateInput(id,required=false){
 const raw=$(id).value.trim(),d=toIsoDate(raw);if((required||raw)&&!d)throw Error('Inserisci una data valida nel formato GG/MM/AAAA.');return d;
}
function payload(){
 const kind=$('kind').value;
 if(kind==='vacation'){
  const p=vacationPeriods.find(p=>p.id===$('vacation-period').value);if(!p||!$('vacation-assigned').checked)throw Error('Seleziona il periodo aziendale intero e conferma che ti è stato assegnato.');
  const body={offer:{kind,from:p.from,to:p.to,period_id:p.id,assigned:true},calendar:false};
  if(!proposal){const mode=$('mode').value;body.wanted={mode};if(mode==='dates'){const desired=vacationPeriods.find(x=>x.id===$('wanted-period').value);if(!desired)throw Error('Seleziona il periodo aziendale desiderato.');body.wanted.period_id=desired.id;}}return body;
 }
 const from=dateInput('from',true),to=from,code=$('code').value.trim().toUpperCase();
 if(from<tomorrow()||to<from)throw Error('Scegli date future e un periodo valido.');
 const manual=$('manual').checked,outside=code==='FUORI CATALOGO'&&$('use-calendar').checked;
 if(kind==='work'&&!manual&&!outside&&!catalogFor(from).some(t=>t.code===code))throw Error('Scegli un codice dal catalogo o recupera un turno fuori catalogo dal tuo calendario.');
 const body={offer:{kind,from,to,code:kind==='work'?code:'',...(outside?{outside_catalog:true}:{})},calendar:$('use-calendar').checked};if(manual){
  const start=$('manual-start').value.trim(),end=$('manual-end').value.trim(),paid=manualMinutes($('manual-paid').value),a=manualMinutes(start),b=manualMinutes(end);
  if(a===b||paid>((b-a+1440)%1440)||!$('manual-declare').checked)throw Error('Verifica orari, ore retribuite e conferma del turno assegnato.');
  body.offer={kind:'work',from,to,code:'FUORI CATALOGO',outside_catalog:true,manual_declared:true,start_time:start,end_time:end,paid_minutes:paid};body.calendar=false;
 }if(proposal?.direct){body.target_share=proposal.target_share;if(proposal.target_rest_share)body.target_rest_share=proposal.target_rest_share;}
 if(!proposal){const mode=$('mode').value,type=$('wanted-type').value;body.wanted={mode,from:mode==='rest'?dateInput('wanted-from',true):'',line:$('wanted-line').value,start:type==='custom'?$('start').value.trim():'',end:type==='custom'?$('end').value.trim():''};if(mode==='rest'){const dates=[...new Set([body.wanted.from,...restAlternatives])].sort();if(dates.some(d=>d===from||d<tomorrow()))throw Error('I riposi alternativi devono essere futuri e diversi dalla giornata di lavoro.');body.wanted.from=dates[0];if(dates.length>1){body.wanted.to=dates.at(-1);body.wanted.rest_dates=dates;}}if(type==='exact'){if(!$('wanted-code').value)throw Error('Scegli il codice desiderato.');body.wanted.code=$('wanted-code').value;}if(['morning','afternoon','evening'].includes(type))body.wanted.band=type;}
 if((proposal?.wanted.mode||$('mode').value)==='rest')body.rest_confirmed=$('rest-confirm').checked;
 return body;
}
function submissionPayload(){const body=payload();if(editing)body.revision=editing.revision;else if(!proposal&&draftRevision)body.draft_revision=draftRevision;return body;}
function renderDraft(){const draft=data?.draft;$('draft-panel').hidden=!draft;$('draft-resume').disabled=!!draft?.unavailable;$('draft-info').textContent=draft?(draft.unavailable?'Bozza collegata al calendario non disponibile con le autorizzazioni attuali. Puoi eliminarla.':'Salvata nella tua area personale · '+formatInstant(draft.updated_at)+'. Non pubblicata.'):'';}
async function savePrivateDraft(){
 if(proposal||editing||pending?.uncertain)throw Error('Concludi o verifica l’operazione corrente prima di salvare una bozza.');
 const body=payload(),revision=draftRevision||data?.draft?.revision||null;
 if(!draftRevision&&revision&&!await askConfirm('Sostituire la bozza privata già salvata nell’area personale?','Sostituisci bozza'))return;
 let result;
 try{result=await api('/draft','PUT',{revision,payload:body});}catch(e){if(e.uncertain)throw Error('Salvataggio bozza non confermato. Usa Aggiorna per verificare la bozza dell’area personale prima di riprovare.');throw e;}
 data.draft=result.draft;closeEditor();editorOrigin=null;renderDraft();$('draft-resume').focus();showNotice('Bozza privata salvata nell’area personale.');
}
async function resumePrivateDraft(){
 const result=await api('/draft');if(!result.draft){await refresh();throw Error('La bozza non è più disponibile.');}
 const d=result.draft,p=d.payload;if(d.unavailable||!p)throw Error('Bozza collegata al calendario non disponibile. Puoi eliminarla dall’area personale.');
 // A saved draft never carries a previous confirmation token. Check current calendar/catalog now.
 const preview=await api('/requests/preview','POST',p),o=preview.offer,w=preview.wanted;
 openEditor();draftRevision=d.revision;
 $('kind').value=o.kind;$('from').value=fmt(o.from);$('to').value=fmt(o.to);$('code').value=o.code||'';restoreManual(o);$('manual-declare').checked=false;
 $('mode').value=w.mode;$('use-calendar').checked=p.calendar===true;if(p.calendar)chosenCalendar=o;
 $('wanted-from').value=fmt(w.from);restAlternatives=(w.rest_dates||[]).slice(1);
 $('wanted-type').value=w.code?'exact':w.band||(w.start||w.end?'custom':'any');
 $('start').value=w.start||'';$('end').value=w.end||'';$('wanted-line').value=w.line||'';
 formVisibility();
 if(o.kind==='vacation'){$('vacation-period').value=o.period_id||'';vacationOptions();$('wanted-period').value=w.period_id||'';$('vacation-assigned').checked=false;}
 else if(w.code)$('wanted-code').value=w.code;
 $('rest-confirm').checked=false;syncMenus();updateOfferFields();showNotice('Bozza ripresa. Ricontrolla i dati e le dichiarazioni prima di pubblicare.');
}
async function discardPrivateDraft(){
 const revision=data?.draft?.revision;if(!revision)return;
 if(!await askConfirm('Eliminare la bozza privata da tutti i dispositivi?','Elimina bozza'))return;
 await api('/draft/discard','POST',{revision});data.draft=null;renderDraft();$('new').focus();showNotice('Bozza eliminata.');
}
function reviewRow(label,value){const r=node('div');r.append(node('span',label),node('strong',value));return r;}
function showReview({title,rows,comparison=null,label='Conferma',note='Accordo fra colleghi: non sostituisce l’autorizzazione dell’azienda.',action}){ $('review-title').textContent=title;$('review-data').replaceChildren(...rows);$('review-comparison').replaceChildren();if(comparison)$('review-comparison').append(comparison);$('review-confirm').querySelector('span').textContent=label;$('review-note').textContent=note;reviewAction=action;localError('review-error','');openModal('review-modal');}
async function submit(){
 closeAllMenus();localError('form-error','');
 const body=submissionPayload();const signature=JSON.stringify(body);
 if(pending?.uncertain){if(pending.signature!==signature)throw Error('L’ultimo invio non è confermato. Ripristina i dati originali e riprova, oppure controlla I miei cambi prima di pubblicare altro.');reviewAction=commitReviewed;openModal('review-modal');localError('review-error','Esito non confermato: ripeti lo stesso invio.');return;}
 if(!pending||pending.signature!==signature)pending={signature,id:crypto.randomUUID()};
 const preview=await api(editing?'/requests/'+editing.id+'/edit-preview':proposal?.direct?'/direct/preview':proposal?'/requests/'+proposal.id+'/preview':'/requests/preview','POST',body);
 const offered=preview.offer;
 const reviewRows=[reviewRow('Offri',offerText(offered)),reviewRow('Cerchi',proposal?offerText(proposal.offer):wantedText(preview.wanted)),reviewRow('Origine',offered.kind==='vacation'?'Prospetto aziendale · assegnazione dichiarata':body.calendar?'Calendario personale':offered.manual_declared?'Turno fuori catalogo · assegnazione dichiarata':'Catalogo turni')];
 if(offered.kind==='work')reviewRows.push(reviewRow('Ore retribuite',min(preview.offered.paid_minutes)));
 if((proposal?.wanted.mode||preview.wanted?.mode)==='rest'){if(proposal)reviewRows.push(...restRows(offered,proposal.offer));else reviewRows.push(reviewRow('Tu · '+fmt(offered.from),offered.code+' → Riposo'),reviewRow('Tu · una data tra '+(preview.wanted.rest_dates||[preview.wanted.from]).map(fmt).join(', '),'Riposo → Turno del collega'));}
 if(!proposal&&offered.kind==='work')reviewRows.push(reviewRow('Indennità suggerite',allowanceText(preview.offered)));
 if(!proposal&&offered.kind==='vacation')reviewRows.push(reviewRow('Giorni di calendario',String(preview.offered.calendar_days)));
 pending.body=body;pending.reviewed=true;pending.token=preview.review_token;
 showReview({title:editing?'Controlla la modifica':proposal?'Controlla la proposta':'Controlla la richiesta',rows:reviewRows,comparison:proposal?compare(preview):null,action:commitReviewed});
}
async function commitReviewed(){
 if(!pending?.reviewed)return;
 const body=submissionPayload();if(JSON.stringify(body)!==pending.signature){hideModal('review-modal');throw Error('La richiesta è cambiata. Controllala di nuovo.');}
 const key=pending.id;
 try{const marker=await api('/operations/recovery','POST',{id:key});if(marker.id!==key)throw Error('Riferimento non valido.');}catch{throw Error('Non è stato possibile registrare il riferimento di recupero nell’area personale. Nessun nuovo invio effettuato.');}
 try{const saved=await api(editing?'/requests/'+editing.id+'/edit':proposal?.direct?'/direct':proposal?'/requests/'+proposal.id+'/proposals':'/requests',editing?'PUT':'POST',{...pending.body,id:key,review_token:pending.token});if(saved.id!==key)throw Object.assign(Error('Salvataggio non confermato. Verifica I miei cambi.'),{uncertain:true});}catch(e){if(e.uncertain||pending?.uncertain){if(pending)pending.uncertain=true;}else if(e.status&&e.status>=400&&e.status<500)await acknowledgeOperation(key);throw e;}
 await acknowledgeOperation(key);
 closeEditor();editorOrigin=null;tab='mine';setTabs();await refresh();$('tab-mine').focus();showNotice('Operazione confermata.');
}
async function confirmReview(){
 if(!reviewAction)return;
 localError('review-error','');
 const release=beginAction($('review-confirm'),'Salvataggio…',[$('review-cancel'),$('review-close')]);if(!release)return;
 try{await reviewAction();}finally{release();}
}
let rosterState=null,rosterResult=null,rosterRange=null,rosterSearchVersion=0;
const sharedText=s=>s.offer.kind==='rest'?'Riposo ordinario':s.offer.kind==='comp_rest'?'Riposo compensativo':offerText(s.offer);
function directDraft(r){const selected=r.second||r.first;return {direct:true,target_share:selected.id,target_rest_share:r.second?r.first.id:null,offer:selected.offer,wanted:{mode:r.second?'rest':'same',from:r.first.date,to:r.first.date},owner:r.owner};}
function renderRoster(){
 const host=$('roster-results');host.replaceChildren();
 if(!rosterResult)return;
 if(rosterResult.from){renderRosterPeriod(host);return;}
 const q=$('roster-code').value.trim().toUpperCase(),band=$('roster-band').value;
 const items=rosterResult.items.filter(r=>{
  const selected=rosterResult.second?r.second:r.first;
  if(rosterResult.second&&(r.first.offer.kind!=='rest'||selected.offer.kind!=='work'))return false;
  const o=selected.offer;if(q&&o.code!==q)return false;
  if(band&&(o.kind!=='work'||(o.start_time<'12:00'?'morning':o.start_time<'18:00'?'afternoon':'evening')!==band))return false;
  return true;
 });
 host.append(node('p',items.length+' colleghi con giornate condivise'+(rosterResult.second?' compatibili con le due date':'')+'. Non sono confermate disponibilità o autorizzazioni.','muted'));
 for(const r of items){
  const c=node('article',null,'surface swap-item');c.append(node('h3',r.owner.name),node('p',role(r.owner.qualification),'swap-meta'),reviewRow(fmt(r.first.date),sharedText(r.first)));
  if(r.second)c.append(reviewRow(fmt(r.second.date),sharedText(r.second)));
  const selected=r.second||r.first;
  if(selected.offer.kind==='work'){
   const fake=directDraft(r);
   const a=node('div',null,'swap-actions');a.append(btn('Proponi cambio privato',()=>openEditor(fake),true,'repeat'));c.append(a);
  }
  host.append(c);
 }
}
function rosterFilter(offer){
 const q=$('roster-code').value.trim().toUpperCase(),band=$('roster-band').value;
 return (!q||offer.code===q)&&(!band||offer.kind==='work'&&(offer.start_time<'12:00'?'morning':offer.start_time<'18:00'?'afternoon':'evening')===band);
}
function renderRosterPeriod(host){
 const result=rosterResult,dates=[];
 for(let d=result.from;d<=result.to;d=dayAdd(d,1))dates.push(d);
 const filtered=result.items.filter(r=>r.entries.some(s=>rosterFilter(s.offer)));
 host.append(node('p',fmt(result.from)+' – '+fmt(result.to)+' · '+filtered.length+' colleghi in questa pagina. RC = riposo compensativo (solo consultazione). Il trattino indica un dato non condiviso, non un riposo.','muted'));
 const scroll=node('div',null,'swap-roster-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Prospetto turni scorrevole orizzontalmente');
 const table=node('table',null,'swap-roster-table'),caption=node('caption','Turni e riposi condivisi','swap-visually-hidden'),thead=node('thead'),header=node('tr');
 const col=node('th','Collega');col.scope='col';header.append(col);
 for(const d of dates){const th=node('th',fmt(d).slice(0,5));th.scope='col';th.setAttribute('aria-label',fmt(d));header.append(th);}
 thead.append(header);const tbody=node('tbody');
 for(const r of filtered){
  const tr=node('tr'),name=node('th',r.owner.name);name.scope='row';tr.append(name);
  for(const d of dates){
   const td=node('td'),entry=r.entries.find(s=>s.date===d);
   if(!entry)td.append(node('span','—','muted'));
   else if(entry.offer.kind==='rest')td.append(node('span','Riposo','swap-roster-rest'));
   else if(entry.offer.kind==='comp_rest'){const mark=node('span','RC','swap-roster-comp');mark.title='Riposo compensativo';mark.setAttribute('aria-label','Riposo compensativo');td.append(mark);}
   else if(entry.offer.kind==='work'){
    const b=node('button',null,'swap-roster-cell');b.type='button';b.append(node('strong',entry.offer.code),node('span',entry.offer.start_time+'–'+entry.offer.end_time));
    b.setAttribute('aria-label','Proponi cambio con '+r.owner.name+' il '+fmt(d)+', '+entry.offer.code+', '+entry.offer.start_time+' – '+entry.offer.end_time);
    b.addEventListener('click',()=>openEditor(directDraft({first:entry,owner:r.owner})));td.append(b);
   }
   tr.append(td);
  }
  tbody.append(tr);
 }
 table.append(caption,thead,tbody);scroll.append(table);
 if(filtered.length)host.append(scroll);else host.append(node('p','Nessuna giornata condivisa corrispondente in questa pagina.','muted'));
 const nav=node('div',null,'shift-form-actions'),prev=btn('Pagina precedente',()=>searchRoster(result.page-1),false,'chevron-left'),next=btn('Pagina successiva',()=>searchRoster(result.page+1),false,'chevron-right');
 prev.disabled=result.page===1;next.disabled=!result.hasNext;nav.append(prev,node('span','Pagina '+result.page),next);host.append(nav);
}
function rosterUrl(result){
 return result.from?'/roster/period?from='+encodeURIComponent(result.from)+'&to='+encodeURIComponent(result.to)+'&page='+result.page:'/roster?date='+encodeURIComponent(result.date)+'&second='+encodeURIComponent(result.second||'');
}
async function searchRoster(page=1){
 const date=dateInput('roster-date',true),mode=$('roster-mode').value;
 let query;
 if(mode==='day')query={date,second:dateInput('roster-second')};
 else{
  const first=mode==='month'?monthStart(date):date;
  const from=first<tomorrow()?tomorrow():first;
  const last=mode==='month'?dayAdd(monthMove(first,1),-1):dayAdd(date,6),max=dayAdd(today(),366);
  query={from,to:last>max?max:last,page};
 }
 const version=++rosterSearchVersion;rosterResult=null;renderRoster();const result=await api(rosterUrl(query));if(version!==rosterSearchVersion||tab!=='roster')return;rosterResult=result;renderRoster();
}
function rosterModeChanged(){
 const period=$('roster-mode').value!=='day';
 $('roster-second-wrap').hidden=period;$('roster-period-hint').hidden=!period;
 rosterSearchVersion++;rosterResult=null;renderRoster();
}
function clearRosterRange(){
 rosterRange=null;$('roster-range-result').hidden=true;$('roster-range-items').replaceChildren();$('roster-range-confirm').disabled=true;
}
function selectedRosterDates(){return [...$('roster-range-items').querySelectorAll('input:checked:not(:disabled)')].map(e=>e.value);}
function updateRosterRangeSelection(){
 const n=selectedRosterDates().length;
 $('roster-range-confirm').disabled=!n;
 $('roster-range-confirm').querySelector('span').textContent='Condividi '+n+' giornate';
}
async function previewRosterRange(){
 clearRosterRange();
 const from=dateInput('roster-range-from',true),to=dateInput('roster-range-to',true);
 const preview=await api('/roster/range-preview','POST',{from,to});
 rosterRange={from,to,token:preview.token};
 $('roster-range-result').hidden=false;
 $('roster-range-info').textContent=preview.items.length+' giornate condivisibili · '+preview.skipped+' non condivisibili (escluse).';
 for(const item of preview.items){
  const label=node('label',null,'shift-catalog-choice swap-range-choice'),check=node('input');check.type='checkbox';check.value=item.date;check.checked=true;check.disabled=item.already;
  check.addEventListener('change',updateRosterRangeSelection);
  label.append(check,node('span',fmt(item.date)+' · '+sharedText(item)+(item.already?' · Già condivisa':'')));
  $('roster-range-items').append(label);
 }
 updateRosterRangeSelection();
}
async function confirmRosterRange(){
 if(!rosterRange)return;
 const dates=selectedRosterDates();if(!dates.length)return;
 if(!await askConfirm('Condividere '+dates.length+' giornate selezionate con i colleghi della stessa qualifica?','Condividi'))return;
 const result=await rosterMutation('share','/roster/range-share',{...rosterRange,dates});
 clearRosterRange();await loadRosterState();showNotice(result.shared+' giornate condivise.');
}
let autoDraft=null;
function resetAutoDraft(){
 autoDraft=null;$('auto-review').hidden=true;$('auto-items').replaceChildren();$('auto-confirm').checked=false;$('auto-activate').disabled=true;
}
function renderAuto(){
 resetAutoDraft();
 const a=rosterState.auto,r=a.rule;
 $('auto-policy').textContent=a.policy.text;
 $('auto-active').hidden=!r;$('auto-new').hidden=!!r;
 if(r){$('auto-state').textContent=(r.active?'Attiva':'Non attiva / scaduta')+' · '+fmt(r.from)+' – '+fmt(r.to)+(r.active?(r.pending===0?' · Prospetto aggiornato':r.pending>0?' · '+r.pending+' giornate da riallineare. Usa Sincronizza ora.':''):'')+(r.excluded.length?' · Date escluse: '+r.excluded.map(fmt).join(', '):'');$('auto-sync').disabled=!r.active;}
}
async function previewAuto(){
 resetAutoDraft();
 const from=dateInput('roster-range-from',true),to=dateInput('roster-range-to',true);
 const preview=await api('/roster/auto/preview','POST',{from,to});
 autoDraft={from,to,token:preview.token};
 $('auto-info').textContent=fmt(from)+' – '+fmt(to)+' · '+preview.items.length+' giornate attualmente ammissibili; '+preview.skipped+' non ammissibili o senza dati. Anche i futuri turni ammissibili in queste date saranno condivisi.';
 for(const item of preview.items)$('auto-items').append(node('p',fmt(item.date)+' · '+sharedText(item),'muted'));
 $('auto-review').hidden=false;
}
async function activateAuto(){
 if(!autoDraft||!$('auto-confirm').checked)return;
 const a=rosterState.auto;
 await rosterMutation('activate','/roster/auto/activate',{...autoDraft,version:a.policy.version,hash:a.hash,confirm:true});await loadRosterState();showNotice('Condivisione continuativa attivata.');
}
async function loadRosterState(){
 rosterState=await api('/roster/state');$('roster-policy').textContent=rosterState.policy.text;
 const active=rosterState.state.choice==='accept';if(!active)clearRosterRange();renderAuto();
 $('roster-accept').hidden=active;$('roster-accept').disabled=!rosterState.calendar;$('roster-revoke').hidden=!active&&rosterState.state.previous!=='accept';$('roster-own').hidden=!active;
 if(!rosterState.calendar)$('roster-policy').textContent+=' Attiva prima il consenso Calendario per condividere giornate.';
 const host=$('roster-mine');host.replaceChildren();
 for(const r of rosterState.mine){const c=node('article',null,'surface swap-item');c.append(node('strong',fmt(r.date)+' · '+sharedText(r)),node('p',r.current?'Condivisa':'Modificata: non più visibile agli altri','muted'));if(!r.current)c.append(btn('Controlla e aggiorna',async()=>{const preview=await api('/roster/'+r.id+'/refresh-preview','POST',{});if(!preview.items.length){showNotice('La giornata non è più condivisibile. Puoi rimuoverla.');return;}const next=preview.items[0];if(await askConfirm('Prima: '+sharedText(r)+'\nOra: '+sharedText(next)+'\nLe proposte dirette ancora in attesa sulla vecchia giornata saranno eliminate.','Aggiorna condivisione')){await rosterMutation('refresh','/roster/'+r.id+'/refresh',{token:preview.token});await loadRosterState();showNotice('Condivisione aggiornata.');}},true,'refresh'));c.append(btn('Rimuovi condivisione',async()=>{if(await askConfirm('Rimuovere questa giornata? Le proposte dirette in attesa collegate saranno eliminate. Se rientra nell’intervallo continuativo, sarà esclusa anche dalla sincronizzazione.','Rimuovi')){await rosterMutation('unshare','/roster/'+r.id+'/unshare');await loadRosterState();}},false,'trash'));host.append(c);}
}
async function chooseRosterConsent(choice){
 if(choice==='revoke'&&!await askConfirm('Revocare il consenso al prospetto e rimuovere tutte le giornate condivise e le proposte dirette ancora in attesa?','Revoca'))return;
 const changed=await api('/roster/consent','PUT',{choice,version:rosterState.policy.version,hash:rosterState.hash});if(consent)consent={...consent,roster:changed.state.choice,access_revision:changed.access_revision};await loadRosterState();rosterResult=null;renderRoster();
}
let historyPage=1,historyVersion=0;
function resetHistory(){historyVersion++;historyPage=1;$('history').hidden=true;$('history-toggle').setAttribute('aria-expanded','false');$('history-toggle').querySelector('span').textContent='Archivio completo';$('history-items').replaceChildren();$('history-status').textContent='';$('history-prev').disabled=true;$('history-next').disabled=true;$('recent-list').hidden=false;}
async function loadHistory(page=1){
 const version=++historyVersion;const q=new URLSearchParams({type:$('history-type').value,kind:$('history-kind').value,state:$('history-state').value,page:String(page)});$('history-items').replaceChildren();$('history-status').textContent='Caricamento storico…';$('history-prev').disabled=true;$('history-next').disabled=true;
 try{const result=await api('/history?'+q);if(version!==historyVersion||tab!=='mine'||$('history').hidden)return;historyPage=result.page;$('history-status').textContent='Pagina '+result.page+' · '+result.items.length+(result.items.length===1?' elemento':' elementi')+(result.hasNext?' · altri disponibili':'')+(!result.items.length?' · Nessun elemento per questi filtri.':'');for(const r of result.items){const c=result.type==='requests'?reqCard(r,true):proposalCard(r);c.prepend(node('p','Registrazione: '+formatInstant(r.created_at),'swap-meta'));$('history-items').append(c);}$('history-prev').disabled=result.page<=1;$('history-next').disabled=!result.hasNext;}catch(e){if(version===historyVersion){$('history-items').replaceChildren();$('history-status').textContent=e.message;}throw e;}
}
function setTabs(){rosterSearchVersion++;for(const b of $('view').querySelectorAll('[data-tab]')){const active=b.dataset.tab===tab;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;}$('list').setAttribute('aria-labelledby','swap-tab-'+tab);render();if(tab==='roster'){if(!$('roster-date').value)$('roster-date').value=fmt(tomorrow());rosterResult=null;renderRoster();}}
async function loadCalendarMonth(){
 const request=++lastCalendarRequest,from=calendarMonth,to=dayAdd(monthMove(from,1),-1);
 $('calendar-period').textContent=new Intl.DateTimeFormat('it-IT',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(from+'T12:00:00Z'));
 $('calendar-prev').disabled=from<=monthStart(tomorrow());$('calendar-next').disabled=monthMove(from,1)>monthStart(dayAdd(today(),366));
 $('calendar-status').textContent='Caricamento turni personali…';$('calendar-items').replaceChildren();
 const end=to>dayAdd(today(),366)?dayAdd(today(),366):to;
 try{
  const result=await api('/calendar?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(end));
  if(request!==lastCalendarRequest||$('calendar-modal').hidden)return;
  const items=result.items.filter(x=>x.kind==='work'&&(!proposal||x.kind===proposal.offer.kind));
  $('calendar-status').textContent=(items.length?items.length+' turni di lavoro':'Nessun turno di lavoro futuro in questo mese.')+(result.unavailable_catalog_dates?' '+result.unavailable_catalog_dates+' date ricorrenti prive di prospetto: orari non inventati.':'');
  for(const item of items){
   const b=node('button',null,'shift-control shift-preview-choice');b.type='button';b.disabled=!item.eligible;const detail=node('span');
   detail.append(node('strong',item.kind==='work'?fmt(item.from)+' · '+item.code:fmt(item.from)+(item.to!==item.from?' – '+fmt(item.to):'')+' · Ferie'),node('small',item.kind==='work'?item.start_time+'–'+item.end_time+' · '+min(item.paid_minutes)+(item.line?' · '+item.line:'')+(item.actual?' · Orari personali':''):'Ferie programmate'));
   if(item.reason)detail.append(node('small',item.reason));
   b.append(detail,svg('chevron-right'));b.addEventListener('click',()=>chooseCalendar(item));$('calendar-items').append(b);
  }
 }catch(e){if(request===lastCalendarRequest)$('calendar-status').textContent=e.message;}
}
function chooseCalendar(item){
 if(!item.eligible||item.kind!=='work')return;
 $('manual').checked=false;$('manual-declare').checked=false;chosenCalendar=item;$('kind').value=item.kind;$('from').value=fmt(item.from);$('to').value=fmt(item.to);$('code').value=item.code||'';$('use-calendar').checked=true;
 formVisibility();hideModal('calendar-modal');$('load-calendar').focus();localError('form-error','');
}
function openCalendar(){
 calendarMonth=monthStart(toIsoDate($('from').value)&&toIsoDate($('from').value)>=tomorrow()?toIsoDate($('from').value):tomorrow());
 openModal('calendar-modal');return loadCalendarMonth();
}
function clearFilters(){for(const id of ['filter-date','filter-month','filter-kind','filter-line','filter-time'])$(id).value='';syncMenus();render();}
function formChange(id){
 $('search-results').hidden=true;$('search-results').replaceChildren();if(['kind','mode','from','wanted-from','rest-extra'].includes(id))$('rest-confirm').checked=false;
 if(id==='wanted-from')restAlternatives=restAlternatives.filter(d=>d!==toIsoDate($('wanted-from').value));
 if(id==='vacation-period'||id==='kind')$('vacation-assigned').checked=false;
 if(id==='from'&&chosenCalendar?.from===toIsoDate($('from').value))return;
 if(['kind','from','code','manual'].includes(id)){chosenCalendar=null;$('use-calendar').checked=false;}
 if(['kind','from','manual','manual-start','manual-end','manual-paid'].includes(id))$('manual-declare').checked=false;
 if(id==='from'){closeCodeOptions();const date=toIsoDate($('from').value);if(date&&(!toIsoDate($('to').value)||toIsoDate($('to').value)<date))$('to').value=fmt(date);}
 if(!pending?.uncertain)pending=null;localError('form-error','');formVisibility();
}
const closePickers=setupShiftPickers([['swap-filter-date','date'],['swap-from','date'],['swap-to','date'],['swap-wanted-from','date'],['swap-wanted-to','date'],['swap-start','time'],['swap-end','time'],['swap-roster-date','date'],['swap-roster-second','date'],['swap-roster-share-date','date'],['swap-roster-range-from','date'],['swap-roster-range-to','date'],['swap-rest-extra-date','date'],['swap-manual-start','time'],['swap-manual-end','time']]);
for(let m=monthStart(tomorrow());m<=monthStart(dayAdd(today(),366));m=monthMove(m,1)){const label=new Intl.DateTimeFormat('it-IT',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(m+'T12:00:00Z'));$('filter-month').append(new Option(label,m.slice(5,7)+'/'+m.slice(0,4)));}
for(const id of ['filter-month','filter-kind','filter-line','filter-time','kind','mode','wanted-line','vacation-period','wanted-period','wanted-type','wanted-code','roster-band','roster-mode','history-type','history-kind','history-state'])setupMenu(id);
document.addEventListener('click',e=>{if(!e.target.closest('.shift-code-search'))closeCodeOptions();for(const m of menus)if(!m.wrap.contains(e.target))m.close();});
function repositionMenus(){for(const m of menus)if(!m.options.hidden)positionOptions(m.options,m.trigger);if(!$('code-options').hidden)positionOptions($('code-options'),$('code'));}
window.addEventListener('resize',repositionMenus);window.visualViewport?.addEventListener('resize',repositionMenus);
for(const id of ['accept','deny','revoke'])$(id).addEventListener('click',()=>run(()=>setConsent(id),$(id)));
$('settings').addEventListener('click',()=>openModal('settings-modal'));
$('show-policy').addEventListener('click',()=>{hideModal('settings-modal');$('consent').hidden=false;$('consent').scrollIntoView();});
$('recovery-mine').addEventListener('click',()=>{tab='mine';setTabs();$('tab-mine').focus();});$('recovery-roster').addEventListener('click',()=>run(async()=>{tab='roster';setTabs();$('roster-sharing').hidden=false;await loadRosterState();$('roster-manage').focus();}));$('recovery-check').addEventListener('click',()=>run(recoverOperations,$('recovery-check')));$('recovery-dismiss').addEventListener('click',()=>run(dismissRecovery,$('recovery-dismiss')));
$('new').addEventListener('click',()=>openEditor());
$('draft-save').addEventListener('click',()=>run(savePrivateDraft,$('draft-save')));
$('draft-resume').addEventListener('click',()=>run(resumePrivateDraft,$('draft-resume')));
$('draft-discard').addEventListener('click',()=>run(discardPrivateDraft,$('draft-discard')));
$('refresh').addEventListener('click',()=>run(async()=>{await loadConsent();if(tab==='roster'&&!$('main').hidden){if(rosterResult)await searchRoster();if(!$('roster-sharing').hidden)await loadRosterState();}}));
$('cancel-bottom').addEventListener('click',()=>run(leaveEditor));
async function leaveEditor(){if(pending?.uncertain&&!await askConfirm('L’ultimo invio ha esito incerto. Controlla I miei cambi prima di creare una nuova richiesta.','Torna alla bacheca'))return;const origin=editorOrigin;closeEditor();editorOrigin=null;if(origin?.isConnected&&origin.getClientRects().length&&!origin.disabled)origin.focus();else (tab==='roster'?$('tab-roster'):$('new')).focus();}
export function handleSwapBack(){if(!viewActive||$('editor').hidden)return false;void run(leaveEditor);return true;}
$('consent-close').addEventListener('click',()=>{$('consent').hidden=true;$('settings').focus();});
$('filter-toggle').addEventListener('click',()=>{$('filters').hidden=!$('filters').hidden;$('filter-toggle').setAttribute('aria-expanded',String(!$('filters').hidden));});
$('clear-filters').addEventListener('click',clearFilters);
$('roster-search').addEventListener('click',()=>run(()=>searchRoster(),$('roster-search')));$('roster-mode').addEventListener('change',rosterModeChanged);$('roster-band').addEventListener('change',renderRoster);for(const field of ['roster-date','roster-second'])$(field).addEventListener('change',()=>{rosterSearchVersion++;rosterResult=null;renderRoster();});$('roster-code').addEventListener('input',renderRoster);
$('roster-manage').addEventListener('click',()=>run(async()=>{$('roster-sharing').hidden=!$('roster-sharing').hidden;if(!$('roster-sharing').hidden){$('roster-share-date').value=$('roster-date').value||fmt(tomorrow());$('roster-range-from').value=$('roster-share-date').value;$('roster-range-to').value=fmt(dayAdd(toIsoDate($('roster-range-from').value),29));clearRosterRange();await loadRosterState();}}));
for(const field of ['roster-range-from','roster-range-to'])$(field).addEventListener('change',()=>{clearRosterRange();resetAutoDraft();});
$('auto-preview').addEventListener('click',()=>run(previewAuto,$('auto-preview')));
$('auto-confirm').addEventListener('change',()=>{$('auto-activate').disabled=!autoDraft||!$('auto-confirm').checked;});
$('auto-activate').addEventListener('click',()=>run(activateAuto,$('auto-activate')));
$('auto-sync').addEventListener('click',()=>run(async()=>{const result=await rosterMutation('sync','/roster/auto/sync');await loadRosterState();showNotice('Prospetto sincronizzato: '+result.updated+' giornate aggiornate, '+result.removed+' rimosse.');},$('auto-sync')));
$('auto-stop').addEventListener('click',()=>run(async()=>{if(!await askConfirm('Disattivare la condivisione continuativa e rimuovere tutte le giornate condivise nell’intervallo, incluse quelle già condivise manualmente?','Disattiva e rimuovi'))return;await rosterMutation('stop','/roster/auto/stop');await loadRosterState();showNotice('Condivisione continuativa disattivata.');},$('auto-stop')));
$('roster-range-preview').addEventListener('click',()=>run(previewRosterRange,$('roster-range-preview')));
$('roster-range-confirm').addEventListener('click',()=>run(confirmRosterRange,$('roster-range-confirm')));
for(const [id,checked] of [['roster-range-all',true],['roster-range-none',false]])$(id).addEventListener('click',()=>{for(const e of $('roster-range-items').querySelectorAll('input:not(:disabled)'))e.checked=checked;updateRosterRangeSelection();});
$('roster-accept').addEventListener('click',()=>run(()=>chooseRosterConsent('accept'),$('roster-accept')));$('roster-revoke').addEventListener('click',()=>run(()=>chooseRosterConsent('revoke'),$('roster-revoke')));$('roster-share').addEventListener('click',()=>run(async()=>{const date=dateInput('roster-share-date',true);const preview=await api('/roster/range-preview','POST',{from:date,to:date});if(!preview.items.length)throw Error('Nessun turno o riposo univoco condivisibile in questa giornata.');if(!await askConfirm('Condividere con i colleghi della stessa qualifica?\n'+fmt(date)+' · '+sharedText(preview.items[0]),'Condividi'))return;await rosterMutation('share','/roster/range-share',{from:date,to:date,dates:[date],token:preview.token});await loadRosterState();showNotice('Giornata condivisa.');},$('roster-share')));
$('rest-extra-add').addEventListener('click',()=>run(()=>{const d=dateInput('rest-extra-date',true),primary=dateInput('wanted-from',true);if(d===primary||d===dateInput('from',true)||d<tomorrow()||d>dayAdd(today(),366)||restAlternatives.includes(d)||restAlternatives.length>=6)throw Error('Scegli un altro riposo futuro, non ancora inserito.');restAlternatives.push(d);restAlternatives.sort();$('rest-extra-date').value='';formChange('rest-extra');}));
$('search').addEventListener('click',()=>run(async()=>{const draft=payload(),selected=chosenCalendar,result=await api('/search','POST',draft);if($('editor').hidden)return;try{if(JSON.stringify(payload())!==JSON.stringify(draft))return;}catch{return;}const host=$('search-results');host.replaceChildren(node('h3','Richieste compatibili'));host.hidden=false;if(!result.items.length&&!result.roster?.length)host.append(node('p','Nessun cambio trovato nelle richieste o giornate condivise. Puoi comunque pubblicare la tua ricerca.','muted'));for(const r of result.items){const c=reqCard(r,false);const action=c.querySelector('.swap-actions button');if(action){action.replaceWith(btn('Controlla proposta',()=>reviewSearchMatch(r,draft,selected),true,'repeat'));}host.append(c);}if(result.roster?.length){host.append(node('h3','Colleghi dal prospetto condiviso'));for(const r of result.roster){const c=node('article',null,'surface swap-item');c.append(node('h3',r.owner.name),reviewRow(fmt(r.first.date),sharedText(r.first)));if(r.second)c.append(reviewRow(fmt(r.second.date),sharedText(r.second)));c.append(btn('Controlla proposta privata',()=>reviewSearchMatch(directDraft(r),draft,selected),true,'repeat'));host.append(c);}}},$('search')));
$('form').addEventListener('submit',e=>{e.preventDefault();run(submit,$('submit'));});
$('review-confirm').addEventListener('click',()=>run(confirmReview));
for(const id of ['review-close','review-cancel'])$(id).addEventListener('click',()=>hideModal('review-modal'));
$('settings-close').addEventListener('click',()=>hideModal('settings-modal'));
$('calendar-close').addEventListener('click',()=>hideModal('calendar-modal'));
for(const [id,n] of [['calendar-prev',-1],['calendar-next',1]])$(id).addEventListener('click',()=>run(async()=>{calendarMonth=monthMove(calendarMonth,n);await loadCalendarMonth();}));
$('calendar-today').addEventListener('click',()=>run(async()=>{calendarMonth=monthStart(tomorrow());await loadCalendarMonth();}));
$('load-calendar').addEventListener('click',()=>run(openCalendar));
$('code').addEventListener('focus',()=>showCodeOptions());
$('code').addEventListener('input',()=>{formChange('code');showCodeOptions();});
$('code-toggle').addEventListener('click',()=>{if($('code-options').hidden){showCodeOptions(true);$('code-options').querySelector('button')?.focus({preventScroll:true});}else closeCodeOptions();});
$('code-toggle').addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('code-options').hidden){e.preventDefault();closeCodeOptions();$('code').focus({preventScroll:true});closeCodeOptions();}else if(e.key==='ArrowDown'){e.preventDefault();showCodeOptions(true);$('code-options').querySelector('button')?.focus({preventScroll:true});}});
$('code').addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeCodeOptions();}else if(e.key==='ArrowDown'){e.preventDefault();showCodeOptions();$('code-options').querySelector('button')?.focus();}});
$('code-options').addEventListener('keydown',e=>{const a=[...$('code-options').querySelectorAll('button')],i=a.indexOf(document.activeElement);if(e.key==='Escape'){e.preventDefault();e.stopPropagation();$('code').focus();closeCodeOptions();}else if(e.key==='Tab'){$('code-toggle').focus();closeCodeOptions();}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&a.length){e.preventDefault();a[e.key==='Home'?0:e.key==='End'?a.length-1:(i+(e.key==='ArrowDown'?1:-1)+a.length)%a.length].focus();}});
for(const id of ['kind','mode','from','to','wanted-from','wanted-to','start','end','wanted-line','use-calendar','vacation-period','wanted-period','vacation-assigned','wanted-type','wanted-code','rest-confirm','manual','manual-start','manual-end','manual-paid','manual-declare'])$(id).addEventListener('change',()=>formChange(id));
$('from').addEventListener('input',()=>formChange('from'));
// Invalidate the declaration on typing, not just when focus leaves a field.
for(const id of ['manual-start','manual-end','manual-paid'])$(id).addEventListener('input',()=>{$('manual-declare').checked=false;if(!pending?.uncertain)pending=null;$('search-results').hidden=true;$('search-results').replaceChildren();});
for(const id of ['filter-date','filter-month','filter-kind','filter-line','filter-time']){ $(id).addEventListener('input',render);$(id).addEventListener('change',render); }
$('history-toggle').addEventListener('click',()=>run(async()=>{if(!$('history').hidden){resetHistory();render();return;}$('history').hidden=false;$('history-toggle').setAttribute('aria-expanded','true');$('history-toggle').querySelector('span').textContent='Torna al riepilogo';render();await loadHistory();}));
for(const id of ['history-type','history-kind','history-state'])$(id).addEventListener('change',()=>{if(tab==='mine'&&!$('history').hidden)void loadHistory().catch(e=>{if(e.status===403)void run(loadConsent);});});
$('history-prev').addEventListener('click',()=>run(async()=>{await loadHistory(historyPage-1);$('history-status').focus();}));$('history-next').addEventListener('click',()=>run(async()=>{await loadHistory(historyPage+1);$('history-status').focus();}));
const tabs=[...$('view').querySelectorAll('[data-tab]')];for(const b of tabs)b.addEventListener('click',()=>{tab=b.dataset.tab;setTabs();});
tabs[0].parentElement.addEventListener('keydown',e=>{const i=tabs.indexOf(document.activeElement);if(i<0||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const next=tabs[e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];tab=next.dataset.tab;setTabs();next.focus();});
$('matching').addEventListener('change',()=>{$('calendar-check').disabled=!data?.calendar||!$('matching').checked;if(!$('matching').checked)$('calendar-check').checked=false;});
$('save-prefs').addEventListener('click',()=>run(async()=>{await api('/preferences','PUT',{matching:$('matching').checked,calendar_check:$('calendar-check').checked});hideModal('settings-modal');await refresh();showNotice('Preferenze salvate.');},$('save-prefs')));
document.addEventListener('keydown',e=>{if(e.key!=='Escape'||e.defaultPrevented||busy)return;for(const id of ['review-modal','calendar-modal','settings-modal'])if(!$(id).hidden){hideModal(id);return;}});
$('refresh').disabled=false;
let passiveRefresh=false,boardRetryAt=0;
const canAutoRefresh=()=>viewActive&&performance.now()>=boardRetryAt&&!document.hidden&&!busy&&data&&$('editor').hidden&&!$('main').hidden&&$('settings-modal').hidden&&$('review-modal').hidden&&$('consent').hidden&&!['list','roster-view','draft-panel','recovery'].some(id=>$(id).contains(document.activeElement));
async function autoRefresh(){
 if(passiveRefresh||!canAutoRefresh())return;
 passiveRefresh=true;const previous=data;
 try{const next=await api(),nextLinked=await fetchLinked();const oldRoster=tab==='roster'?rosterResult:null;let newRoster=null;if(oldRoster){newRoster=await api(rosterUrl(oldRoster));}if(canAutoRefresh()&&oldRoster&&rosterResult===oldRoster&&JSON.stringify(newRoster)!==JSON.stringify(oldRoster)){rosterResult=newRoster;renderRoster();}if(canAutoRefresh()&&data===previous&&(JSON.stringify(next)!==JSON.stringify(data)||JSON.stringify(nextLinked)!==JSON.stringify(linkedItem))){data=next;linkedItem=nextLinked;linkedChecked=!!linkedId;render();$('load-calendar').disabled=!data.calendar;$('use-calendar').disabled=!data.calendar;$('calendar-link-wrap').hidden=!data.calendar;$('calendar-hint').textContent=data.calendar?'':'Calendario personale non attivo. Puoi usare il catalogo.';}if(canAutoRefresh()&&tab==='mine'&&!$('history').hidden)await loadHistory(historyPage);}
 catch(e){if(e.status===429){boardRetryAt=performance.now()+Math.max(45000,Math.min(e.retryMs||45000,15*60*1000));if(!busy)status('Aggiornamento automatico sospeso per limite richieste. I dati potrebbero non essere aggiornati.');}else if((e.status===403||['SWAP_ACCESS_CHANGED','SWAP_ACCOUNT_CHANGED'].includes(e.code))&&!busy){if(data===previous)clearPrivateView();await run(loadConsent);}}
 finally{passiveRefresh=false;}
}
// Authorization checks must not depend on editor visibility, focused controls
// or whether a passive board refresh is safe. They never publish data.
// Coalesce overlapping focus/visibility/timer events, rather than starting
// a second board refresh before an existing authorization probe completes.
let accessProbe=null,refreshCycle=null,accessRetryAt=0;
function checkAccess(){
 if(!viewActive)return Promise.resolve(false);
 if(accessProbe)return accessProbe;
 if(document.hidden||busy||!consent||navigator.onLine===false||performance.now()<accessRetryAt)return Promise.resolve(false);
 const generation=accessGeneration;
 accessProbe=(async()=>{
  try{
   const fresh=await api('/consent');
   if(generation!==accessGeneration||busy||!consent)return false;
   const permissionsChanged=fresh.account_scope!==consent.account_scope||fresh.access_revision!==consent.access_revision||fresh.qualification!==consent.qualification||fresh.calendar!==consent.calendar||fresh.roster!==consent.roster||fresh.state.choice!==consent.state.choice;
   const shouldBeActive=fresh.eligible&&fresh.state.choice==='accept';
   if(!permissionsChanged&&fresh.theme!==consent.theme){consent.theme=fresh.theme;applyAccountTheme(fresh.theme);}
   if(permissionsChanged||Boolean(data)!==shouldBeActive){
    clearPrivateView();await run(()=>loadConsent(fresh));
    if(!$('main').hidden&&permissionsChanged)status('Autorizzazioni dell’area personale aggiornate. Controlla i dati prima di proseguire.');
    return false;
   }
   return true;
  }catch(e){
   if(e.status===429)accessRetryAt=performance.now()+Math.max(45000,Math.min(e.retryMs||45000,15*60*1000));
   if(generation===accessGeneration&&!busy)status('Verifica del consenso non disponibile. Usa Aggiorna per riprovare.');
   return false;
  }
 })().finally(()=>{accessProbe=null;});
 return accessProbe;
}
function checkAndRefresh(){
 if(!viewActive)return Promise.resolve();
 if(refreshCycle)return refreshCycle;
 refreshCycle=(async()=>{if(await checkAccess())await autoRefresh();})().finally(()=>{refreshCycle=null;});
 return refreshCycle;
}
let viewTimer=null;
export function deactivateSwapView(){
 if(!viewActive&&!viewTimer&&$('view').hidden){viewEpoch++;return;}
 viewEpoch++;viewActive=false;clearInterval(viewTimer);viewTimer=null;
 for(const controller of readControllers)controller.abort();
 swapConfirmation?.querySelector('.btn-secondary')?.click();closePickers();
 clearPrivateView();consent=null;linkedId=null;catalog=[];catalogReady=false;vacationPeriods=[];vacationReady=false;
 $('consent').hidden=true;$('choice-state').textContent='';$('status').textContent='Caricamento…';
 $('settings').disabled=true;$('refresh').disabled=true;
}
export async function activateSwapView(requestId=null){
 const next=validLink(requestId);
 if(viewActive&&linkedId===next)return;
 if(viewActive)deactivateSwapView();
 const epoch=++viewEpoch;
 await Promise.allSettled([runFlight,accessProbe,refreshCycle,catalogLoading].filter(Boolean));
 if(epoch!==viewEpoch||$('view').hidden)return;
 viewActive=true;linkedId=next;tab='board';setTabs();$('refresh').disabled=false;
 viewTimer=setInterval(()=>void checkAndRefresh(),45000);
 await run(loadConsent);
}
document.addEventListener('visibilitychange',()=>{if(viewActive&&!document.hidden)void checkAndRefresh();});
window.addEventListener('focus',()=>{if(viewActive)void checkAccess();});
window.addEventListener('online',()=>{if(!viewActive)return;if(!busy&&$('main').hidden)void run(loadConsent);else void checkAndRefresh();});
window.addEventListener('offline',()=>{if(viewActive)status('Connessione assente: i dati visualizzati potrebbero non essere aggiornati. Nessun invio automatico.');});
// Back/forward cache may restore a previously authenticated DOM. Revalidate it.
window.addEventListener('pageshow',e=>{if(e.persisted&&viewActive){clearPrivateView();void run(loadConsent);}});
