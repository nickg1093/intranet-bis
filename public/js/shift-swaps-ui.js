import {setupChoicePicker,syncChoicePicker,closeChoicePickers} from './choice-picker.js?v=7';
import {createBundleUI} from './shift-swap-bundles-ui.js?v=9';
import {createSwapSheets} from './shift-swap-sheets.js?v=2';
import {applyShiftColor} from './shift-colors.js?v=2';
import {legacyBounds,validBounds,matchesTime} from './shift-swap-time.js?v=47';
import { setupShiftPickers, toIsoDate, formatDate } from './shift-pickers.js?v=5';
import { askConfirm as sharedConfirm, beginAction, withLoading, showNotice as sharedNotice } from './ui-feedback.js';
// Keep feedback local to this feature and avoid obsolete stacked messages.
let dismissNotice=null;
function clearNotice(){dismissNotice?.();dismissNotice=null;}
// Passive notifications must not replace an in-progress action or its result.
document.addEventListener('swapactivitynotice',e=>{if(viewActive&&!busy&&!dismissNotice&&typeof e.detail==='string')showNotice(e.detail);});
function showNotice(message,kind='success',options={}){if(!viewActive)return;clearNotice();dismissNotice=sharedNotice(message,kind,options);}
import { formatInstant, formatMonthName } from './date-format.js?v=2';
import { readRosterView as preferredRosterMode, writeRosterView } from './roster-view-preference.js?v=1';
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
let linkedId=null,calendarEntryContext=null;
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
const sharedFilterIds=['filter-month','filter-kind','filter-line'];
function closeAllMenus(){closeChoicePickers();for(const m of menus)m.close();closeCodeOptions();}
function syncMenus(){for(const id of sharedFilterIds)syncChoicePicker($(id).id);for(const m of menus)m.sync();syncRosterControls();}
const fmt=v=>formatDate(v)||'';
const role=v=>v==='captain'?'Comandante':'Marinaio';
const min=v=>v==null?'—':Math.floor(v/60)+'h '+String(v%60).padStart(2,'0')+'m';
const monthLabel=(date,heading=false)=>formatMonthName(date,{heading});
const outcome=v=>v==='yes'?'positivo':v==='no'?'negativo':'in attesa';
const states={open:'Aperta',agreed:'Accordo tra colleghi',closed:'Conclusa',cancelled:'Annullata',pending:'Proposta in attesa',rejected:'Rifiutata',withdrawn:'Ritirata',approved:'Autorizzazione dichiarata da entrambi',refused:'Esito negativo dichiarato'};
let data=null,consent=null,catalog=[],catalogReady=false,tab='board',proposal=null,editing=null,pending=null,busy=false,calendarMonth='',chosenCalendar=null,lastCalendarRequest=0,reviewAction=null;
// Invalidate outstanding read responses when the account or consent changes.
let accessGeneration=0;
let draftRevision=null;
import {applyAccountTheme} from './account-theme.js?v=60';
import {buildMailDraftLink,formatMailDraft,formatOfferAnnouncement} from './shift-swap-mail.js?v=62';
function clearPrivateView(){
 sheets.closeAll(false);
 calendarEntryContext=null;rosterEntry=null;
 accessGeneration++;lastCalendarRequest++;rosterSearchVersion++;
 data=null;linkedItem=null;linkedChecked=false;rosterResult=null;rosterState=null;recoveryItems=[];
 $('received-count').hidden=true;$('received-count').textContent='';$('tab-mine').setAttribute('aria-label','I miei cambi');
 $('main').hidden=true;$('new').disabled=true;$('refresh').disabled=false;cancelRosterLoad();
 $('recovery').hidden=true;$('draft-panel').hidden=true;$('draft-info').replaceChildren();draftRevision=null;resetHistory();closeEditor();
 $('roster-sharing').hidden=true;
 for(const id of ['roster-results','roster-state','recent-list','calendar-items','review-data','review-comparison','proposal-context','search-results','code-options'])$(id).replaceChildren();
 $('form').reset();restAlternatives=[];editorOrigin=null;
 for(const id of ['roster-policy','roster-summary','roster-sharing-detail','recovery-message','calendar-status','calendar-period','rest-alternatives','rest-detail','source-info','code-status','review-note','review-error','form-error'])$(id).replaceChildren();
 for(const id of ['offer-start','offer-end','offer-paid','rest-extra-date','roster-code','roster-date','roster-second','roster-start','roster-start-before','roster-end','filter-start','filter-start-before','filter-end'])$(id).value='';
 $('roster-accept').hidden=true;$('roster-revoke').hidden=true;syncMenus();clearNotice();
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
 if(r.status===409&&['SWAP_ACCOUNT_CHANGED','SWAP_ACCESS_CHANGED'].includes(j?.code)){clearPrivateView();if(j.code==='SWAP_ACCOUNT_CHANGED'){consent=null;}status('Accesso o autorizzazioni cambiati. Riprova aggiornamento per ricaricare l’area personale.');}
 if(r.status===403&&(j?.code==='SWAP_CONSENT_REQUIRED'||path==='')){clearPrivateView();status('Accesso non disponibile. Riprova aggiornamento per verificare il consenso.');}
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
function status(s,retry=false){if(!viewActive)return;if(navigator.onLine===false&&!s.startsWith('Connessione assente'))s='Connessione assente: i dati potrebbero non essere aggiornati.'+(s?' '+s:'');$('status').textContent=s;$('refresh').hidden=!(retry||s.includes('Riprova aggiornamento'));}
function localError(id,message){const el=$(id);el.textContent=message||'';el.hidden=!message;}
async function run(fn,button=null){if(!viewActive||busy)return;busy=true;const epoch=viewEpoch;clearNotice();status('');let release=null;
 if(button)release=beginAction(button,'Attendi…');
 const task=(async()=>{try{await fn();}catch(e){if(!viewActive||epoch!==viewEpoch)return;const msg=e.message||'Operazione non riuscita.';if(!$('review-modal').hidden)localError('review-error',msg);else if(!$('editor').hidden){if($('form').hidden)status(msg,true);else localError('form-error',msg);}else status(msg,!data||button===$('refresh'));showNotice(msg,'error',{critical:!!e.uncertain});}
 finally{release?.();busy=false;}})();runFlight=task;
 try{await task;}finally{if(runFlight===task)runFlight=null;}}
function choice(){return consent.state.choice;}
async function loadConsent(snapshot=null){
 const fresh=snapshot||await api('/consent');if(data&&(!fresh.eligible||fresh.state.choice!=='accept'||fresh.account_scope!==consent?.account_scope||fresh.access_revision!==consent?.access_revision))clearPrivateView();consent=fresh;accessRetryAt=0;applyAccountTheme(fresh.theme);
 if(calendarEntryContext){if(calendarEntryContext.scope&&calendarEntryContext.scope!==fresh.account_scope)calendarEntryContext=null;else calendarEntryContext.scope=fresh.account_scope;}
 $('policy').textContent=[consent.policy.display_text||consent.policy.text,consent.mail_notice?.text].filter(Boolean).join('\n\n');
 $('choice-state').textContent='Versione '+consent.policy.version+' · Stato: '+({accept:'Attivo',deny:'Rifiutato',revoke:'Revocato',unset:'Da esprimere'}[choice()]||'Da esprimere')+(consent.state.created_at?' · '+formatInstant(consent.state.created_at):'');
 $('consent').hidden=choice()==='accept'&&consent.eligible;
 $('accept').hidden=!consent.eligible||choice()==='accept';$('deny').hidden=choice()==='accept'||consent.state.previous==='accept';$('revoke').hidden=consent.state.previous!=='accept'&&choice()!=='accept';$('consent-close').hidden=choice()!=='accept'||!consent.eligible;
 $('main').hidden=choice()!=='accept'||!consent.eligible;
 if(!consent.eligible)status('Cambio turno è riservato a comandanti e marinai approvati.');
 $('refresh').disabled=false;
 if(!$('main').hidden){$('new').disabled=true;await Promise.all([refresh(),loadCatalog()]);$('new').disabled=false;if(tab==='roster'){await loadRosterState();queueRosterLoad();}try{await recoverOperations();}catch(e){status('Verifica degli ultimi invii non disponibile: seleziona Riprova aggiornamento.');}if(calendarEntryContext){const entry=calendarEntryContext;calendarEntryContext=null;if(data?.calendar)await startFromCalendar(entry);}}else {$('recovery').hidden=true;recoveryItems=[];data=null;linkedItem=null;linkedChecked=false;rosterResult=null;rosterState=null;recoveryItems=[];$('recovery').hidden=true;$('roster-results').replaceChildren();$('roster-state').replaceChildren();$('recent-list').replaceChildren();resetHistory();closeEditor();}if($('main').hidden)status(consent.eligible?'':'Cambio turno è riservato a comandanti e marinai approvati.');
}
async function setConsent(c){
 if(c==='revoke'&&!await askConfirm('Revocare il consenso? Richieste, proposte e storico collegati verranno rimossi anche dalla vista degli altri partecipanti. Il calendario personale non sarà modificato.'))return;
 const entry=c==='accept'&&calendarEntryContext?.scope===consent.account_scope?calendarEntryContext:null;
 await api('/consent','PUT',{choice:c,version:consent.policy.version,hash:consent.hash});document.dispatchEvent(new Event('swapactivitychange'));clearPrivateView();calendarEntryContext=entry;await loadConsent();
}
let catalogLoading=null;
async function loadCatalog(){
 if(catalogLoading)return catalogLoading;
 catalogLoading=(async()=>{try{const result=await api('/catalog');if(!Array.isArray(result))throw Error('Risposta catalogo non valida.');catalog=result;catalogReady=true;fillLines();if(!$('editor').hidden){formVisibility();if(!$('code-options').hidden)showCodeOptions();}}catch(e){catalogReady=false;status('Catalogo non disponibile: seleziona Riprova aggiornamento.');if(!$('editor').hidden)updateOfferFields();}})();
 try{await catalogLoading;}finally{catalogLoading=null;}
}
function fillLines(){
 const lines=[...new Set(catalog.map(x=>x.line))].sort();
 for(const id of ['filter-line','wanted-line']){const el=$(id),old=el.value;el.replaceChildren(new Option(id==='filter-line'?'Tutte':'Qualsiasi',''),...lines.map(x=>new Option(x,x)));el.value=old;}
 syncMenus();
}
async function fetchLinked(){if(!linkedId)return null;try{return await api('/requests/'+linkedId);}catch(e){if(e.status!==404)throw e;return null;}}
async function refresh(focus=''){
 data=await api();document.dispatchEvent(new Event('swapactivitychange'));boardRetryAt=0;linkedItem=await fetchLinked();linkedChecked=!!linkedId;
 $('load-calendar').disabled=!data.calendar;$('use-calendar').disabled=!data.calendar;
 $('calendar-hint').textContent=data.calendar?'':'Calendario personale non attivo. Puoi usare il catalogo.';
 $('calendar-link-wrap').hidden=!data.calendar;
 render();if(tab==='mine')await loadPractices({auto:!practiceExplicit,focus});
}
function offerText(o){return o.kind==='vacation'?(o.label||'Ferie (richiesta precedente)')+' · '+fmt(o.from)+' – '+fmt(o.to):o.code+' · '+fmt(o.from)+' · '+o.start_time+'–'+o.end_time+(o.end_time<=o.start_time?' (+1 giorno)':'')+(o.line?' · '+o.line:'');}
function wantedText(w){return (w.mode==='same'?'Stessa giornata':w.mode==='rest'?'Date alternative: '+(w.rest_dates||[w.from]).map(d=>fmt(d)+(w.comp_rest_dates?.includes(d)?' (RC)':'')).join(', '):w.mode==='open'?'Ricerca aperta':(w.label?w.label+' · ':'')+fmt(w.from)+' – '+fmt(w.to))+(w.code?' · '+w.code:'')+(w.band?' · '+({morning:'Mattina',afternoon:'Pomeriggio',evening:'Sera'}[w.band]):'')+(w.start?' · inizio dalle '+w.start:'')+(w.start_before?' · inizio entro '+w.start_before:'')+(w.end?' · fine entro '+w.end:'')+(w.line?' · '+w.line:'');}
function pairText(a,b,{personal=false,wanted=false}={}){
 const wrap=node('div',null,'swap-pair swap-pair-structured');
 for(const [index,value] of [a,b].entries()){
  const box=node('div',null,'swap-pair-side'),heading=node('strong');heading.append(svg(index?'exchange':'calendar'),node('span',personal?(index?'Ricevi':'Cedi'):(index?'Cerca':'Offre')));box.append(heading);
  if(typeof value==='string')box.append(node('p',value));
  else if(index===1&&wanted){
   box.append(node('strong',value.code||(value.mode==='rest'?'Altra giornata':'Qualsiasi turno'),'swap-pair-code'));
   box.append(node('p',wantedText(value),'swap-pair-description'));
  }else if(value?.kind==='work'){
   box.append(node('strong',value.code,'swap-pair-code'),node('time',fmt(value.from),'swap-pair-date'),node('span',value.start_time+' – '+value.end_time+(value.end_time<=value.start_time?' (+1 giorno)':''),'swap-pair-time'));
   if(Number.isFinite(value.paid_minutes))box.append(node('small',min(value.paid_minutes)+' retribuite','swap-pair-paid'));
   if(value.line)box.append(node('small',value.line,'swap-pair-line'));
  }else box.append(node('p',offerText(value)));
  wrap.append(box);
 }
 return wrap;
}
const restLabel=kind=>kind==='comp_rest'?'Riposo compensativo':'Riposo ordinario';
function restRows(off,inc,terms){
 if(off.kind!=='work'||inc.kind!=='work'||off.from===inc.from)return [];
 if(!terms)return [reviewRow('Riposo personale','Tipo da verificare')];
 const own=restLabel(terms.own),other=restLabel(terms.other);
 return [reviewRow('Tu · '+fmt(off.from),off.code+' → '+own),reviewRow('Tu · '+fmt(inc.from),own+' → '+inc.code),reviewRow('Collega · '+fmt(off.from),other+' → '+off.code),reviewRow('Collega · '+fmt(inc.from),inc.code+' → '+other)];
}
const allowanceText=e=>e.allowances_known===false?'Non determinabili':e.allowances.join(', ')||'Nessuna';
const impactLabels=[['worked_actual','Presenza'],['paid_total','Ore retribuite'],['overtime_gross','Straordinario lordo'],['shortfall','Carenza'],['compensatory','Recupero compensativo'],['overtime_ferial','Saldo straordinario feriale'],['overtime_festive','Straordinario festivo'],['overtime','Saldo straordinario complessivo'],['night','Notturno'],['night_ferial','Notturno feriale'],['festive_night','Notturno festivo'],['festive_work','Lavoro festivo ordinario'],['festive_work_days','Giornate festive lavorate',true],['holiday_not_enjoyed','Festività non godute',true],['sunday_work_days','Domeniche lavorate',true],['rests','Riposi ordinari',true],['comp_rests','Riposi compensativi',true]];
const signed=(v,count=false,delta=false)=>(v<0?'−':delta&&v>0?'+':'')+(count?String(Math.abs(v)):min(Math.abs(v)));
function comparisonTable(rows,headers=['Voce','Attuale','Proposto','Δ']){
 const t=node('table',null,'swap-preview-table'),h=node('tr');
 for(const v of headers){const th=node('th',v);th.scope='col';h.append(th);}
 const thead=node('thead');thead.append(h);t.append(thead);const tbody=node('tbody');t.append(tbody);
 for(const r of rows){const row=node('tr');for(const [i,v] of r.entries()){const cell=node(i===0?'th':'td',v);if(i===0)cell.scope='row';if(headers[i]==='Δ'&&typeof v==='string'){cell.classList.add(v.startsWith('+')?'swap-delta-up':v.startsWith('−')?'swap-delta-down':'swap-delta-zero');}row.append(cell);}tbody.append(row);}
 return t;
}
function impactRows(impact,includeAll=false){
 return impactLabels.filter(([k])=>includeAll||impact.current[k]||impact.proposed[k]).map(([k,label,count])=>[label,signed(impact.current[k],count),signed(impact.proposed[k],count),signed(impact.delta[k],count,true)]);
}
function compare(c,expanded=false){
 const wrap=node('div',null,'swap-comparison');wrap.append(node('h4','Confronto indicativo · prima e dopo'));
 const a=c.offered,b=c.incoming;
 const compact=[['Presenza',a.presence_minutes,b.presence_minutes],['Ore retribuite',a.paid_minutes,b.paid_minutes]].filter(([,x,y])=>Number.isFinite(x)&&Number.isFinite(y));
 if(compact.length)wrap.append(comparisonTable(compact.map(([label,x,y])=>[label,min(x),min(y),signed(y-x,false,true)]),['Voce','Cedi','Ricevi','Δ']));
 const full=node('section',null,'swap-comparison-full');full.append(node('h4','Ore e maggiorazioni'));if(expanded)wrap.append(full);else wrap.append(sheetButton('Dettaglio ore e maggiorazioni',()=>compare(c,true),'chart'));
 if(c.impact){
  full.append(comparisonTable(impactRows(c.impact,true)));
  if(c.months?.length>1)for(const m of c.months){const details=node('section',null,'swap-sheet-section');details.append(node('h4',monthLabel(m.month+'-01',true)),comparisonTable(impactRows(m)));full.append(details);}
 }else full.append(comparisonTable([['Presenza',min(a.presence_minutes),min(b.presence_minutes)],['Ore retribuite',min(a.paid_minutes),min(b.paid_minutes)],['Eccedenza',min(a.overtime),min(b.overtime)],['Carenza',min(a.shortfall),min(b.shortfall)],['Notturno',min(a.night),min(b.night)]],['Voce','Attuale','Proposto']));
 wrap.append(comparisonTable([[c.private_calendar?'Indennità personali':'Indennità suggerite',allowanceText(a),allowanceText(b)]],['Voce','Attuale','Proposto']));
 if(expanded&&c.calendar_months)for(const m of c.calendar_months){const details=node('section',null,'swap-sheet-section'),summary=node('h4','Calendario · '+monthLabel(m.month+'-01'));const counts=(c.allowance_items||[]).map(x=>[x.label,String(m.current[x.id]),String(m.proposed[x.id]),signed(m.delta[x.id],true,true)]);details.append(summary,comparisonTable([...impactRows(m),...counts]));if(m.unavailable)details.append(node('p','Alcune ricorrenze non sono disponibili nel prospetto: riepilogo parziale.','muted'));wrap.append(details);}
 if(!compact.length&&Number.isFinite(a.paid_minutes)&&Number.isFinite(b.paid_minutes))wrap.append(node('p','Differenza ore retribuite: '+signed(b.paid_minutes-a.paid_minutes,false,true)));
 if(c.rest)wrap.append(node('p','Il tipo di riposo personale viene conservato. Il compensativo vale −6h30 nel saldo straordinario feriale secondo il motore del calendario.'));
 wrap.append(node('p',c.private_calendar?'Simulazione con il motore del Calendario, sui dati disponibili nel tuo account. Le indennità scelte saranno salvate soltanto nel tuo calendario. Non è una liquidazione economica.':'Confronto delle sole giornate interessate, non liquidazione mensile né importo economico. Indennità suggerite da catalogo, da verificare con l’ufficio.','muted'));
 return wrap;
}
function readBounds(prefix=''){return {start:$(prefix+'start').value.trim(),start_before:$(prefix+'start-before').value.trim(),end:$(prefix+'end').value.trim()};}
function restoreBounds(w){const [lo,hi]=legacyBounds[w.band]||['',''];$('start').value=[lo,w.start||''].sort().at(-1);$('start-before').value=[hi,w.start_before||''].filter(Boolean).sort()[0]||'';$('end').value=w.end||'';}
function filtered(r){
 const o=r.offer,date=toIsoDate($('filter-date').value),month=$('filter-month').value.trim(),kind=$('filter-kind').value,line=$('filter-line').value,time=readBounds('filter-');
 if(date&&(date<o.from||date>o.to))return false;
 if(month){const m=/^(0[1-9]|1[0-2])\/(\d{4})$/.exec(month);if(!m)return false;const key=m[2]+'-'+m[1];if(o.from.slice(0,7)>key||o.to.slice(0,7)<key)return false;}
 if(kind&&r.wanted.mode!==kind||line&&o.line!==line)return false;
 if(!matchesTime(o,time))return false;
 return true;
}
function reqCard(r,mine){
 const card=node('article',null,'surface swap-item');
 const head=node('header'),h=node('h3');h.append(svg(r.wanted.mode==='rest'?'calendar-grid':'exchange'),node('span',('Cambio turno')+' · '+r.offer.code+(r.offer.line?' · '+r.offer.line:'')));head.append(h,node('time',fmt(r.offer.from),'swap-card-date'));card.append(head);const meta=node('p',null,'swap-meta');meta.append(svg('user'),node('span',r.owner.name+' · '+role(r.owner.qualification)));card.append(meta,pairText(r.offer,r.wanted,{wanted:true}));
 if(r.offer.kind==='work'&&(r.offer.pontile||r.offer.cavana))card.append(node('p',[r.offer.pontile&&'Cambio: '+r.offer.pontile,r.offer.cavana&&'Cavana: '+r.offer.cavana].filter(Boolean).join(' · '),'muted'));
 const a=node('div',null,'swap-actions');
 if(mine){a.append(node('strong',r.status==='open'?(r.expired?'Scaduta':r.stale?'Da aggiornare':states[r.status]):states[r.status]));if(r.stale)card.append(node('p','Il turno, il periodo o le date disponibili non sono più validi. Modifica la richiesta se possibile, oppure annullala e pubblicane una nuova.','muted'));if(r.status==='open'&&!r.expired&&!r.stale)a.append(btn('Copia per WhatsApp',async()=>{const message=formatOfferAnnouncement(r.offer,r.wanted,location.origin+'/cambi?richiesta='+encodeURIComponent(r.id));try{await navigator.clipboard.writeText(message);showNotice('Testo copiato per WhatsApp.','success',{context:'copy'});}catch{let area=card.querySelector('textarea[data-whatsapp-copy]');if(!area){area=node('textarea',null,'swap-copy-text');area.dataset.whatsappCopy='true';area.setAttribute('aria-label','Testo da copiare per WhatsApp');area.readOnly=true;card.append(area);}area.value=message;area.focus();area.select();}},false,'copy'));if(r.editable)a.append(btn('Modifica richiesta',async()=>openEdit(await api('/requests/'+r.id+'/edit')),false,'edit'));if(r.status==='open'&&!r.expired)a.append(btn('Annulla',async()=>{if(await askConfirm('Annullare questa richiesta?','Annulla richiesta')){await api('/requests/'+r.id+'/cancel','POST',{});await refresh();}},false,'trash'));}
 else a.append(btn('Proponi cambio',()=>openProposal(r),true,'exchange'));
 if(mine)secondaryActions(a,{preferFirst:true});card.append(a);return card;
}
// Historic v1 agreements are read-only; the negotiated package UI handles
// every new acceptance, outcome, and calendar write.
function proposalCard(p){
 const c=node('article',null,'surface swap-item');c.dataset.proposalId=p.id;
 const title=node('h3');title.append(svg('exchange'),node('span',states[p.status]||p.status));
 c.append(title,node('p','Con '+(p.isOwner?p.proposer.name:p.owner.name),'swap-meta'),pairText(p.offered,p.incoming,{personal:true}));
 if(p.offered.kind==='work'&&p.offered.from!==p.incoming.from){const detail=node('div',null,'shift-review-data');detail.append(...restRows(p.offered,p.incoming,p.comparison.rest));c.append(detail);}
 const details=sheetButton('Confronto ore e indennità',()=>compare(p.comparison,true),'chart');c.append(details,node('p','Pratica della versione precedente, consultabile nello storico.','muted'));
 return c;
}
function render(){
 if(!data)return;
 renderDraft();
 const received=data.bundle_actions||0;const badge=$('received-count');badge.hidden=!received;badge.textContent=String(received);$('tab-mine').setAttribute('aria-label','I miei cambi'+(received?', '+received+' cambi da gestire':''));
 $('history-controls').hidden=tab!=='mine';$('export-wrap').hidden=tab!=='mine';$('practice-pages').hidden=tab!=='mine'||!practiceData||(practiceData.page===1&&!practiceData.hasNext);if(tab!=='mine')resetHistory();$('filter-toggle').hidden=false;
 const roster=tab==='roster';$('roster-view').hidden=!roster;$('list').hidden=roster;$('goals').parentElement.hidden=false;$('filter-toggle').hidden=roster;if(roster)return;
 const list=$('recent-list');list.hidden=false;if(tab==='mine'){renderPractices();return;}list.replaceChildren();if(tab==='board'&&linkedId&&linkedChecked){const entry=node('div',null,'swap-section');entry.append(node('h3','Richiesta condivisa'));if(linkedItem)entry.append(reqCard(linkedItem,linkedItem.own));else entry.append(node('p','La richiesta condivisa non è più disponibile, è scaduta oppure non appartiene alla tua qualifica.','muted'));list.append(entry);}
 const matching=false;
 const items=(tab==='mine'?data.mine:[...data.board].sort((a,b)=>Number(data.compatible.some(x=>x.id===b.id))-Number(data.compatible.some(x=>x.id===a.id)))).filter(r=>filtered(r)&&!(tab==='board'&&linkedItem?.id===r.id));
 if(!items.length&&!(tab==='board'&&linkedItem)&&!(tab==='mine'&&data.proposals.length)){
  const empty=node('div',null,'swap-empty'),hasOffers=data.board.length>0;
  empty.append(svg('inbox'),node('p',hasOffers?'Nessuna offerta corrisponde ai filtri.':'Nessuna offerta disponibile al momento. Puoi pubblicarne una con Nuovo cambio.'));
  if(hasOffers)empty.append(btn('Azzera filtri',clearFilters,false,'close'));
  list.append(empty);
 }

 for(const r of items){const card=reqCard(r,false);if(data.compatible.some(x=>x.id===r.id))card.prepend(node('p','Compatibile con una tua richiesta','swap-meta'));if(new URLSearchParams(location.search).get('richiesta')===r.id){card.setAttribute('tabindex','-1');list.prepend(card);}else list.append(card);}

}

const catalogFor=date=>catalog.filter(t=>date&&(!t.from||t.from<=date)&&(!t.to||t.to>=date));
function closeCodeOptions(){const el=$('code-options');if(!el)return;el.hidden=true;$('code').setAttribute('aria-expanded','false');$('code-toggle').setAttribute('aria-expanded','false');}
function updateOfferFields(){
 const date=toIsoDate($('from').value),code=$('code').value.trim().toUpperCase();
 const found=catalogFor(date).find(t=>t.code===code),selected=chosenCalendar?.kind==='work'&&chosenCalendar.from===date&&chosenCalendar.code===code&&$('use-calendar').checked?chosenCalendar:editing?.offer.outside_catalog&&editing.offer.from===date&&code==='FUORI CATALOGO'&&$('use-calendar').checked?editing.offer:null;
 $('offer-start').value=selected?.start_time||found?.start||'';
 $('offer-end').value=selected?.end_time||found?.end||'';
 $('offer-paid').value=selected?String(Math.floor(selected.paid_minutes/60)).padStart(2,'0')+':'+String(selected.paid_minutes%60).padStart(2,'0'):found?.paid||'';
 $('code-status').textContent=code==='FUORI CATALOGO'&&$('use-calendar').checked?'Turno fuori catalogo: codice originale e note non condivisi. Indennità da verificare.':!catalogReady?'Catalogo non disponibile. Riprova quando torna la connessione.':!date?'Inserisci una data valida.':!catalogFor(date).length?'Nessun prospetto disponibile per questa data.':found?found.line+[found.pontile&&'Cambio: '+found.pontile,found.cavana&&'Cavana: '+found.cavana].filter(Boolean).map(x=>' · '+x).join(''):code?'Scegli un codice presente nel prospetto.':'Scegli fra '+catalogFor(date).length+' turni disponibili.';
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
 const manual=node('button',null,'shift-control swap-manual-option');manual.type='button';manual.append(svg('edit'),node('span','Turno non in elenco? Inseriscilo manualmente'));manual.addEventListener('click',()=>{$('manual').checked=true;formChange('manual');$('manual-start').focus();});host.append(manual);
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
 const manual=$('manual').checked;
 $('from').required=true;for(const id of ['manual-start','manual-end','manual-paid','manual-declare'])$(id).required=manual;
 $('manual-wrap').hidden=false;$('manual-fields').hidden=!manual;if(manual){$('use-calendar').checked=false;chosenCalendar=null;closeCodeOptions();}
 $('to-wrap').hidden=true;$('from-wrap').hidden=false;for(const id of ['code','offer-start','offer-end','offer-paid'])$(id+'-wrap').hidden=manual;$('load-calendar').parentElement.hidden=false;$('calendar-link-wrap').hidden=manual||!data?.calendar;$('submit').disabled=false;
 const ownDate=toIsoDate($('from').value),wantedDate=toIsoDate($('wanted-from').value);if(!proposal)$('mode').value=wantedDate&&ownDate&&wantedDate!==ownDate?'rest':'same';
 const mode=proposal?.wanted.mode||$('mode').value,rest=mode==='rest';
 $('wanted-from-wrap').hidden=!!proposal;$('rest-alternatives-wrap').hidden=!rest||!!proposal;renderRestAlternatives();$('wanted-to-wrap').hidden=true;
 $('rest-confirm-wrap').hidden=!rest;$('rest-detail').textContent=rest?'Riposo da cedere: '+(proposal?fmt(proposal.offer.from):[$('wanted-from').value,...restAlternatives.map(fmt)].filter(Boolean).join(', ')||'seleziona la data qui sotto')+'. Con il calendario collegato sono ammessi riposi ordinari e compensativi; senza collegamento soltanto riposi ordinari dichiarati. Le giornate senza dati non sono riposi verificati.':'';
 $('rest-confirm').disabled=$('use-calendar').checked;if($('use-calendar').checked)$('rest-confirm').checked=false;$('rest-confirm').parentElement.hidden=$('use-calendar').checked;
 const previous=$('wanted-code').value,desiredDate=rest?toIsoDate($('wanted-from').value):toIsoDate($('from').value);
 const bounds=readBounds(),line=$('wanted-line').value;
 const all=(rest?[desiredDate,...restAlternatives]:[desiredDate]).flatMap(d=>catalogFor(d));
 const compatible=all.filter(t=>(!line||t.line===line)&&matchesTime({kind:'work',start_time:t.start,end_time:t.end},bounds));
 const codes=[...new Set(compatible.map(t=>t.code))].sort((a,b)=>a.localeCompare(b,'it',{numeric:true}));
 $('wanted-code').replaceChildren(new Option('Qualsiasi codice',''),...codes.map(c=>{const times=[...new Set(compatible.filter(t=>t.code===c).map(t=>t.start+'–'+t.end))];return new Option(c+' · '+times.join(' / '),c);}));
 if(previous&&!codes.includes(previous))$('wanted-code').append(new Option(previous+' · fuori dai criteri',previous));
 $('wanted-code').value=previous||'';
 $('catalog-matches').textContent=!validBounds(bounds)?'Controlla gli orari inseriti.':!desiredDate?'Scegli la data del turno desiderato.':!catalogReady?'Catalogo non disponibile.':!codes.length?'Nessun codice del catalogo soddisfa i criteri. Puoi comunque cercare turni fuori catalogo.':codes.length+' codici del catalogo compatibili con gli orari e la linea.';
 $('wanted-code-wrap').hidden=false;$('wanted-line-wrap').hidden=false;
  for(const id of ['start-wrap','start-before-wrap','end-wrap'])$(id).hidden=false;
 $('search').hidden=true;$('search').disabled=!!proposal||!!editing;
 $('draft-save').hidden=true;$('draft-help').hidden=!!proposal||!!editing;$('more-editor').hidden=!!proposal||!!editing;$('final-step').textContent=proposal?'2':'3';$('final-label').textContent=proposal?'Verifica la proposta':editing?'Verifica le modifiche':'Verifica e pubblica';
 const count=[$('wanted-code').value,$('wanted-line').value,...Object.values(readBounds())].filter(Boolean).length;$('wanted-count').hidden=!count;$('wanted-count').textContent=String(count);$('draft-save').disabled=false;
 syncMenus();updateOfferFields();
}
const modalOrigins=new Map();
const sheets=createSwapSheets({node,svg,closeMenus:()=>{closeAllMenus();closePickers();},isActive:()=>viewActive});
function sheetButton(label,content,icon='help'){const b=node('button',null,'shift-control swap-sheet-trigger');b.type='button';b.setAttribute('aria-haspopup','dialog');b.append(svg(icon),node('span',label),svg('chevron-right'));b.addEventListener('click',()=>sheets.open(label,content(),{origin:b}));return b;}
function secondaryActions(actions,{preferFirst=false}={}){const buttons=[...actions.querySelectorAll(':scope > button')],primary=buttons.find(b=>b.classList.contains('btn-primary'))||(preferFirst?buttons[0]:null),secondary=buttons.filter(b=>b!==primary);if(!secondary.length||secondary.length===1&&!primary)return;if(primary&&secondary.length===1&&secondary[0].textContent.trim()==='Annulla')return;const menu=node('button',null,'shift-control swap-sheet-trigger swap-action-menu');menu.type='button';menu.setAttribute('aria-haspopup','dialog');menu.append(svg('more'),node('span','Altre azioni'));const list=node('div',null,'swap-sheet-actions');for(const b of secondary){b.remove();list.append(b);b.addEventListener('click',()=>sheets.closeAll(false),{capture:true});}menu.addEventListener('click',()=>sheets.open('Altre azioni',list,{origin:menu}));actions.append(menu);}

function openModal(id){sheets.closeAll(false);closeAllMenus();closePickers();const modal=$(id);if(modal.hidden)modalOrigins.set(id,document.activeElement);modal.hidden=false;const heading=modal.querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus({preventScroll:true});}}
function hideModal(id){closePickers();closeAllMenus();const modal=$(id),wasOpen=!modal.hidden;modal.hidden=true;const origin=modalOrigins.get(id);modalOrigins.delete(id);if(wasOpen&&origin)requestAnimationFrame(()=>{if(viewActive&&origin.isConnected&&origin.getClientRects().length&&!origin.disabled)origin.focus({preventScroll:true});});if(id==='review-modal'){reviewAction=null;$('review-mail-link').removeAttribute('href');$('review-mail-link').hidden=true;$('review-confirm').hidden=false;$('review-cancel').querySelector('span').textContent='Modifica';$('review-data').replaceChildren();$('review-comparison').replaceChildren();}}
let editorOrigin=null,rosterEntry=null;
const bundleUI=createBundleUI({node,svg,btn,api,fmt,min,run,askConfirm,showReview,reviewRow,hideModal,showNotice,root:$('editor'),panel:$('bundle-panel'),error:message=>status(message,true),formatMailDraft,buildMailDraftLink,finish:finishBundle,sheets,sheetButton,secondaryActions,monthLabel});
function closeEditor(){
 sheets.closeAll(false);bundleUI.clear();$('form').hidden=false;
 hideModal('review-modal');hideModal('calendar-modal');closeAllMenus();$('entry-summary').hidden=true;$('entry-summary').replaceChildren();$('editor').hidden=true;$('board-view').hidden=false;if(viewActive)$('view-title').textContent='Cambio turno';pending=null;chosenCalendar=null;proposal=null;editing=null;draftRevision=null;
}
function setEditorIntent(intent='offer'){
 $('editor').dataset.intent=intent;$('submit').classList.add('btn-primary');$('submit').classList.remove('btn-secondary');$('search').classList.remove('btn-primary');$('search').classList.add('btn-secondary');$('entry-summary').hidden=true;$('entry-summary').replaceChildren();
}
function openEditor(r=null){
 bundleUI.clear();$('form').hidden=false;
 setEditorIntent('offer');
 if($('editor').hidden)editorOrigin=document.activeElement;
 proposal=r;editing=null;pending=null;chosenCalendar=null;restAlternatives=[];draftRevision=null;$('form').reset();localError('form-error','');$('editor-title').textContent=r?'Proponi un cambio':'Cambio turno';$('guide-hint').hidden=!!r;$('guide-hint').textContent='Scegli un turno dal tuo calendario, oppure inserisci il codice e gli orari. Poi cerca un collega o pubblica una richiesta.';$('view-title').textContent=$('editor-title').textContent;$('wanted').hidden=!!r;$('kind').disabled=!!r;
 $('from').value=fmt((r?.wanted?.rest_dates||[r?.wanted?.from]).find(d=>d&&d>=tomorrow())||tomorrow());
 $('to').value=$('from').value;$('wanted-from').value=$('from').value;
 if(r)$('kind').value=r.offer.kind;
 $('submit').querySelector('span').textContent=r?'Verifica proposta':'Verifica offerta';$('search-results').hidden=true;$('search-results').replaceChildren();
 $('proposal-context').hidden=!r;$('proposal-context').replaceChildren();
 if(r)$('proposal-context').append(node('h3','Richiesta del collega'),pairText(r.offer,r.wanted,{wanted:true}));
 $('board-view').hidden=true;$('editor').hidden=false;formVisibility();window.scrollTo(0,0);$('from').focus({preventScroll:true});
 if(!catalogReady)void loadCatalog();
}
async function prefillCalendar(date){
 if(!data?.calendar||!date)return false;
 const epoch=viewEpoch,originalProposal=proposal;
 const result=await api('/calendar?from='+date+'&to='+date);
 if(epoch!==viewEpoch||proposal!==originalProposal||toIsoDate($('from').value)!==date||$('manual').checked||$('code').value.trim())return false;
 const item=result.items.find(x=>x.kind==='work'&&x.eligible&&x.from===date);
 if(!item||$('editor').hidden)return false;
 chooseCalendar(item);return true;
}
async function startFromCalendar(context){await openEntryChooser(context);}
async function finishBundle(id=null){
 closeEditor();editorOrigin=null;rosterEntry=null;if(id){tab='mine';setTabs(false);await refresh(id);$('tab-mine').focus({preventScroll:true});}else{$('new').focus({preventScroll:true});if(tab==='roster')queueRosterLoad();}
}
async function openEntryChooser(context=null){
 openEditor();$('form').hidden=true;$('editor-title').textContent='Nuovo cambio';$('view-title').textContent='Nuovo cambio';const host=$('bundle-panel');host.hidden=false;host.replaceChildren(node('h3','Come vuoi iniziare?'));
 if(context)host.append(node('p','Dal tuo calendario · '+fmt(context.date),'swap-entry-summary'));
 const action=(label,description,icon,fn)=>{const b=btn(label,fn,false,icon);b.className='shift-control swap-entry-choice';b.querySelector('span').append(node('small',description));b.append(svg('chevron-right'));host.append(b);};
 action('Offri un turno','Offerta pubblica per i colleghi della tua mansione','inbox',()=>openPublicOffer(context));
 action('Cerca nel prospetto','Consulta i turni condivisi, poi scegli un collega','calendar-grid',()=>{closeEditor();rosterEntry=context;tab='roster';if(context)$('roster-date').value=fmt(context.date);setTabs();$('tab-roster').focus();});
 action('Proponi a un collega','Trattativa privata con una persona','user',()=>chooseBundlePeer(context));
 host.append(btn('Annulla',leaveEditor,false,'close'));host.querySelector('button').focus({preventScroll:true});
}
async function openPublicOffer(context){
 openEditor();setEditorIntent('offer');$('editor-title').textContent='Offri un turno';$('view-title').textContent='Offri un turno';$('guide-hint').textContent='Scegli il turno che cedi e la data del turno desiderato. Gli altri criteri sono facoltativi.';
 if(context){
  if(context.kind==='work'){$('from').value=fmt(context.date);$('wanted-from').value=fmt(context.date);formVisibility();await prefillCalendar(context.date);}
  else{$('wanted-from').value=fmt(context.date);$('mode').value='rest';formVisibility();await openCalendar();}
 }
}
async function chooseBundlePeer(context=null){
 const peers=await api('/bundles/peers');openEditor();$('form').hidden=true;$('editor-title').textContent='Scegli un collega';$('view-title').textContent='Scegli un collega';
 const host=$('bundle-panel');host.hidden=false;host.replaceChildren(node('h3','Proponi a un collega'),node('p','Solo colleghi della tua mansione che hanno attivato la reperibilità o condiviso i turni.','muted'));
 const search=node('input');search.type='search';search.placeholder='Cerca collega';search.setAttribute('aria-label','Cerca collega');const list=node('div',null,'swap-bundle-peer-list');
 const paint=()=>{list.replaceChildren();const q=search.value.toLocaleLowerCase('it').trim();for(const peer of peers.filter(p=>p.name.toLocaleLowerCase('it').includes(q)))list.append(btn(peer.name,()=>beginBundle({peer,context}),false,'user'));if(!list.childElementCount)list.append(node('p','Nessun collega disponibile. Puoi attivare la reperibilità in Privacy e consensi, oppure cercare nel Prospetto.','muted'));};search.addEventListener('input',paint);host.append(search,list,btn('Indietro',()=>openEntryChooser(context),false,'chevron-left'));paint();search.focus();
}
async function beginBundle({peer=null,context=null,offer=null,share=null,ownDate='',otherDate='',original=null}={}){
 if(!data?.calendar)throw Error('Per uno scambio verificato attiva il Calendario personale in Privacy e consensi.');
 if(!peer){const result=await api('/bundles/peers?'+new URLSearchParams(offer?{offer:offer.id}:{share:share.id}));peer=result[0];if(!peer)throw Error('Collega non disponibile.');}
 openEditor();$('form').hidden=true;$('editor-title').textContent=original?'Controproposta':'Proposta di cambio';$('view-title').textContent=$('editor-title').textContent;
 const host=$('bundle-panel');host.hidden=false;host.replaceChildren(node('p','Caricamento delle giornate disponibili…','muted'));
 try{await withLoading('Caricamento giornate…',()=>bundleUI.start({peer,original,offer,share,ownDate:ownDate||(context?.kind==='work'?context.date:''),otherDate:otherDate||(context&&context.kind!=='work'?context.date:''),ownKind:context?.kind}));}catch(e){if(!$('editor').hidden&&!$('bundle-panel').hidden){host.replaceChildren(node('p',e.message,'muted'),btn('Indietro',()=>openEntryChooser(context),false,'chevron-left'));}throw e;}
}
async function openProposal(r){
 if(r.direct)return beginBundle({share:{id:r.target_share,date:r.offer.from,offer:r.offer},ownDate:r.wanted.from,otherDate:r.offer.from,context:rosterEntry});
 return beginBundle({offer:r,ownDate:r.wanted.from,otherDate:r.offer.from});
}
function openEdit(r){
 openEditor();setEditorIntent('offer');editing=r;$('guide-hint').hidden=true;
 $('editor-title').textContent='Modifica richiesta';$('view-title').textContent='Modifica richiesta';
 $('submit').querySelector('span').textContent='Verifica modifiche';
 $('kind').value=r.offer.kind;$('from').value=fmt(r.offer.from);$('code').value=r.offer.code||'';restoreManual(r.offer);if(r.calendar)chosenCalendar=r.offer;
 $('mode').value=r.wanted.mode;$('use-calendar').checked=r.calendar;
 $('wanted-from').value=fmt(r.wanted.from||r.offer.from);restAlternatives=(r.wanted.rest_dates||[]).slice(1);
 restoreBounds(r.wanted);$('wanted-line').value=r.wanted.line||'';
 formVisibility();
 if(r.wanted.code)$('wanted-code').value=r.wanted.code;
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
 if(r.direct)return beginBundle({share:{id:r.target_share,date:r.offer.from,offer:r.offer},ownDate:draft.offer.from,otherDate:r.offer.from});
 return beginBundle({offer:r,ownDate:draft.offer.from,otherDate:r.offer.from});
}
function dateInput(id,required=false){
 const raw=$(id).value.trim(),d=toIsoDate(raw);if((required||raw)&&!d)throw Error('Inserisci una data valida nel formato GG/MM/AAAA.');return d;
}
function payload(){
 const kind=$('kind').value;
 const from=dateInput('from',true),to=from,code=$('code').value.trim().toUpperCase();
 if(from<tomorrow()||to<from)throw Error('Scegli date future e un periodo valido.');
 const manual=$('manual').checked,outside=code==='FUORI CATALOGO'&&$('use-calendar').checked;
 if(kind==='work'&&!manual&&!outside&&!catalogFor(from).some(t=>t.code===code))throw Error('Scegli un codice dal catalogo o recupera un turno fuori catalogo dal tuo calendario.');
 const body={offer:{kind,from,to,code:kind==='work'?code:'',...(outside?{outside_catalog:true}:{})},calendar:$('use-calendar').checked};if(manual){
  const start=$('manual-start').value.trim(),end=$('manual-end').value.trim(),paid=manualMinutes($('manual-paid').value),a=manualMinutes(start),b=manualMinutes(end);
  if(a===b||paid>((b-a+1440)%1440)||!$('manual-declare').checked)throw Error('Verifica orari, ore retribuite e conferma del turno assegnato.');
  body.offer={kind:'work',from,to,code:'FUORI CATALOGO',outside_catalog:true,manual_declared:true,start_time:start,end_time:end,paid_minutes:paid};body.calendar=false;
 }if(proposal?.direct){body.target_share=proposal.target_share;if(proposal.target_rest_share)body.target_rest_share=proposal.target_rest_share;}
 if(!proposal){const desired=dateInput('wanted-from')||from,mode=desired===from?'same':'rest',bounds=readBounds();if(!validBounds(bounds))throw Error('Controlla gli orari desiderati: usa HH:MM e limiti coerenti.');body.wanted={mode,from:mode==='rest'?desired:'',target_date:desired,line:$('wanted-line').value,start:bounds.start,end:bounds.end,...(bounds.start_before?{start_before:bounds.start_before}:{})};if(mode==='rest'){const dates=[...new Set([body.wanted.from,...restAlternatives])].sort();if(dates.some(d=>d===from||d<tomorrow()))throw Error('I riposi alternativi devono essere futuri e diversi dalla giornata di lavoro.');body.wanted.from=dates[0];if(dates.length>1){body.wanted.to=dates.at(-1);body.wanted.rest_dates=dates;}}if($('wanted-code').value){const code=$('wanted-code').value,dates=mode==='rest'?[body.wanted.from,...restAlternatives]:[from];if(!dates.some(d=>catalogFor(d).some(t=>t.code===code&&(!body.wanted.line||t.line===body.wanted.line)&&matchesTime({kind:'work',start_time:t.start,end_time:t.end},bounds))))throw Error('Il codice scelto non soddisfa gli orari o la linea. Cambia codice oppure scegli Qualsiasi codice.');body.wanted.code=code;}}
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
 openEditor();draftRevision=d.revision;$('guide-hint').hidden=true;
 $('kind').value=o.kind;$('from').value=fmt(o.from);$('to').value=fmt(o.to);$('code').value=o.code||'';restoreManual(o);$('manual-declare').checked=false;
 $('mode').value=w.mode;$('use-calendar').checked=p.calendar===true;if(p.calendar)chosenCalendar=o;
 $('wanted-from').value=fmt(w.from||o.from);restAlternatives=(w.rest_dates||[]).slice(1);
 restoreBounds(w);$('wanted-line').value=w.line||'';
 formVisibility();
 if(w.code)$('wanted-code').value=w.code;
 $('rest-confirm').checked=false;formVisibility();showNotice('Bozza ripresa. Ricontrolla i dati e le dichiarazioni prima di pubblicare.');
}
async function discardPrivateDraft(){
 const revision=data?.draft?.revision;if(!revision)return;
 if(!await askConfirm('Eliminare la bozza privata da tutti i dispositivi?','Elimina bozza'))return;
 await api('/draft/discard','POST',{revision});data.draft=null;renderDraft();$('new').focus();showNotice('Bozza eliminata.');
}
function reviewRow(label,value){const r=node('div');r.append(node('span',label),node('strong',value));return r;}
function showReview({title,rows,comparison=null,label='Conferma',note='Accordo fra colleghi: non sostituisce l’autorizzazione dell’azienda.',action}){ $('review-mail-link').removeAttribute('href');$('review-mail-link').hidden=true;$('review-confirm').hidden=false;$('review-cancel').querySelector('span').textContent='Modifica';$('review-confirm').disabled=false;$('review-title').textContent=title;$('review-data').replaceChildren(...rows);$('review-comparison').replaceChildren();if(comparison)$('review-comparison').append(comparison);$('review-confirm').querySelector('span').textContent=label;$('review-note').textContent='Cosa succede dopo: '+note;reviewAction=action;localError('review-error','');openModal('review-modal');}
async function submit(){
 closeAllMenus();localError('form-error','');
 const body=submissionPayload();const signature=JSON.stringify(body);
 if(pending?.uncertain){if(pending.signature!==signature)throw Error('L’ultimo invio non è confermato. Ripristina i dati originali e riprova, oppure controlla I miei cambi prima di pubblicare altro.');reviewAction=commitReviewed;openModal('review-modal');localError('review-error','Esito non confermato: ripeti lo stesso invio.');return;}
 if(!pending||pending.signature!==signature)pending={signature,id:crypto.randomUUID()};
 const preview=await api(editing?'/requests/'+editing.id+'/edit-preview':proposal?.direct?'/direct/preview':proposal?'/requests/'+proposal.id+'/preview':'/requests/preview','POST',body);
 if(proposal?.direct&&preview.linked_request){const selected=chosenCalendar;await reviewSearchMatch(preview.linked_request,body,selected);return;}
 const offered=preview.offer;
 const reviewRows=[reviewRow('Cedi',offerText(offered)),reviewRow('Ricevi',proposal?offerText(proposal.offer):wantedText(preview.wanted)),reviewRow('Origine',offered.kind==='vacation'?'Prospetto aziendale · assegnazione dichiarata':body.calendar?'Calendario personale':offered.manual_declared?'Turno fuori catalogo · assegnazione dichiarata':'Catalogo turni')];
 if(offered.kind==='work')reviewRows.push(reviewRow('Ore retribuite',min(preview.offered.paid_minutes)));
 if((proposal?.wanted.mode||preview.wanted?.mode)==='rest'){if(proposal)reviewRows.push(...restRows(offered,proposal.offer,preview.rest));else for(const d of preview.wanted.rest_dates||[preview.wanted.from]){const kind=preview.wanted.comp_rest_dates?.includes(d)?'comp_rest':'rest';reviewRows.push(reviewRow('Alternativa · '+fmt(d),restLabel(kind)+' → turno del collega; '+fmt(offered.from)+' → '+restLabel(kind)));}}
 if(!proposal&&offered.kind==='work')reviewRows.push(reviewRow('Indennità suggerite',allowanceText(preview.offered)));
 pending.body=body;pending.reviewed=true;pending.token=preview.review_token;
 let comparison=proposal?compare(preview):null;
 if(proposal&&!proposal.direct){const label=node('label',null,'shift-extra-flag'),check=node('input');check.type='checkbox';label.append(check,node('span','Autorizzo chi ha pubblicato l’annuncio a inserire la mia email in Cc soltanto per questo cambio.'));comparison.append(label);check.addEventListener('change',()=>{if(pending&&!pending.uncertain)pending.body={...body,mail_cc:check.checked};});}
 showReview({title:editing?'Controlla la modifica':proposal?'Controlla la proposta':'Controlla la richiesta',rows:reviewRows,comparison,action:commitReviewed});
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
let rosterState=null,rosterResult=null,rosterSearchVersion=0,rosterLoadTimer=null,rosterFlight=null;
function saveRosterMode(){writeRosterView($('roster-mode').value);}
function rosterFeedback(message='',retry=false,loading=false){$('roster-feedback').textContent=message;$('roster-retry-wrap').hidden=!retry;$('roster-results').setAttribute('aria-busy',String(loading));}
function cancelRosterLoad(){clearTimeout(rosterLoadTimer);rosterLoadTimer=null;rosterSearchVersion++;rosterFlight=null;rosterFeedback();}
function queueRosterLoad(delay=120){clearTimeout(rosterLoadTimer);rosterLoadTimer=null;if(!viewActive||!data||tab!=='roster'||!$('editor').hidden)return;const epoch=viewEpoch;rosterLoadTimer=setTimeout(()=>{rosterLoadTimer=null;if(epoch===viewEpoch&&viewActive&&tab==='roster'&&$('editor').hidden)void searchRoster().catch(()=>{});},delay);}
const sharedText=s=>s.offer.kind==='rest'?'Riposo ordinario':s.offer.kind==='comp_rest'?'Riposo compensativo':offerText(s.offer);
function directDraft(r){const selected=r.second||r.first;return {direct:true,target_share:selected.id,target_rest_share:r.second?r.first.id:null,offer:selected.offer,wanted:{mode:r.second?'rest':'same',from:r.first.date,to:r.first.date},owner:r.owner};}
async function selectRosterDay(entry,owner){
 const rest=['rest','comp_rest'].includes(entry.offer.kind);
 return beginBundle({share:entry,context:rosterEntry,ownDate:rest?entry.date:'',otherDate:rest?'':entry.date});
}
function renderRoster(){
 const host=$('roster-results');host.replaceChildren();
 if(!rosterResult)return;
 if(!validBounds(readBounds('roster-'))){host.append(node('p','Controlla i limiti orari inseriti.','muted'));return;}
 if(rosterResult.from){renderRosterPeriod(host);return;}
 const q=$('roster-code').value.trim().toUpperCase(),bounds=readBounds('roster-');
 const items=rosterResult.items.filter(r=>{
  const selected=rosterResult.second?r.second:r.first;
  if(rosterResult.second&&(!['rest','comp_rest'].includes(r.first.offer.kind)||selected.offer.kind!=='work'))return false;
  const o=selected.offer;if(q&&o.code!==q)return false;
  if(!matchesTime(o,bounds))return false;
  return true;
 });
 host.append(node('p',items.length+' '+(items.length===1?'collega':'colleghi')+' con giornate condivise'+(rosterResult.second?' compatibili con le due date':'')+'. Non sono confermate disponibilità o autorizzazioni.','muted'));
 for(const r of items){
  const c=node('article',null,'surface swap-item');c.append(node('h3',r.owner.name),node('p',role(r.owner.qualification),'swap-meta'),reviewRow(fmt(r.first.date),sharedText(r.first)));
  if(r.second)c.append(reviewRow(fmt(r.second.date),sharedText(r.second)));
  const selected=r.second||r.first;
  if(selected.offer.kind==='work'){
   const fake=directDraft(r);
   const a=node('div',null,'swap-actions');a.append(btn('Proponi cambio',()=>r.second?openProposal(fake):selectRosterDay(selected,r.owner),true,'exchange'));c.append(a);
  }else if(['rest','comp_rest'].includes(selected.offer.kind)){const a=node('div',null,'swap-actions');a.append(btn('Proponi cambio',()=>selectRosterDay(selected,r.owner),true,'exchange'));c.append(a);}
  host.append(c);
 }
}
function rosterFilter(offer){
 const q=$('roster-code').value.trim().toUpperCase(),bounds=readBounds('roster-');
 return (!q||offer.code===q)&&matchesTime(offer,bounds);
}
function renderRosterPeriod(host){
 const result=rosterResult,dates=[],hasFilters=Boolean($('roster-code').value.trim()||Object.values(readBounds('roster-')).some(Boolean));
 for(let d=result.from;d<=result.to;d=dayAdd(d,1))dates.push(d);
 const filtered=result.items.filter(r=>r.entries.some(s=>rosterFilter(s.offer)));
 const heading=node('div',null,'swap-roster-result-heading');heading.append(node('strong',fmt(result.from)+' – '+fmt(result.to)),node('span',filtered.length+' '+(filtered.length===1?'collega':'colleghi')+(result.page>1||result.hasNext?' in questa pagina':''),'muted'));host.append(heading);
 if(hasFilters){const legend=node('p',null,'swap-roster-legend');legend.append(svg('check'),node('span','Turni corrispondenti evidenziati'));host.append(legend);}
 const scroll=node('div',null,'swap-roster-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Prospetto turni scorrevole orizzontalmente');
 const table=node('table',null,'swap-roster-table'),caption=node('caption','Turni e riposi condivisi','swap-visually-hidden'),thead=node('thead'),header=node('tr');
 const col=node('th','Collega');col.scope='col';header.append(col);
 for(const d of dates){const th=node('th'),weekday=new Intl.DateTimeFormat('it-IT',{weekday:'short',timeZone:'UTC'}).format(new Date(d+'T12:00:00Z')).toLocaleLowerCase('it-IT');th.append(node('span',weekday,'swap-roster-weekday'),node('strong',fmt(d).slice(0,5)));th.scope='col';th.setAttribute('aria-label',fmt(d));header.append(th);}
 thead.append(header);const tbody=node('tbody');
 for(const r of filtered){
  const tr=node('tr'),name=node('th');name.scope='row';const peerButton=btn(r.owner.name,()=>beginBundle({share:{...r.entries[0],date:''},context:rosterEntry}),false,'user');peerButton.className='shift-control swap-roster-peer';peerButton.setAttribute('aria-label','Proponi un cambio a '+r.owner.name);name.append(peerButton);tr.append(name);
  for(const d of dates){
   const td=node('td'),entry=r.entries.find(s=>s.date===d);
   if(!entry){const missing=node('span','—','muted');missing.setAttribute('aria-hidden','true');td.append(missing,node('span','Dato non condiviso','swap-visually-hidden'));}
   else if(['rest','comp_rest'].includes(entry.offer.kind)){const mark=node('button',entry.offer.kind==='rest'?'R':'RC',entry.offer.kind==='rest'?'swap-roster-rest swap-roster-rest-action':'swap-roster-comp swap-roster-rest-action');mark.type='button';mark.setAttribute('aria-label','Proponi cambio per '+restLabel(entry.offer.kind).toLowerCase()+' con '+r.owner.name+' il '+fmt(d));mark.addEventListener('click',()=>run(()=>selectRosterDay(entry,r.owner)));td.append(mark);}
   else if(entry.offer.kind==='work'){
    const b=node('button',null,'swap-roster-cell');b.type='button';b.disabled=!rosterFilter(entry.offer);b.append(node('strong',entry.offer.code),node('span',entry.offer.start_time+'–'+entry.offer.end_time));if(b.disabled)b.title='Fuori dai filtri selezionati';else if(hasFilters){b.classList.add('swap-roster-match');const mark=svg('check');mark.classList.add('swap-match-icon');b.append(mark);}
    b.setAttribute('aria-label','Proponi cambio con '+r.owner.name+' il '+fmt(d)+', '+entry.offer.code+', '+entry.offer.start_time+' – '+entry.offer.end_time+(entry.offer.line?', '+entry.offer.line:'')+(hasFilters&&!b.disabled?', corrisponde ai filtri':''));b.title=[entry.offer.code,entry.offer.start_time+'–'+entry.offer.end_time,entry.offer.line,hasFilters?(b.disabled?'Fuori dai filtri':'Corrisponde ai filtri'):''].filter(Boolean).join(' · ');
    b.addEventListener('click',()=>run(()=>selectRosterDay(entry,r.owner)));td.append(b);
   }
   tr.append(td);
  }
  tbody.append(tr);
 }
 table.append(caption,thead,tbody);scroll.append(table);
 if(filtered.length){host.append(node('p','R = Riposo · RC = Compensativo · — = Non condiviso (non indica disponibilità).','swap-roster-key muted'),scroll);}else host.append(node('p',hasFilters?'Nessuna giornata corrispondente ai filtri.':'Nessuna giornata condivisa nel periodo.','muted'));
 if(result.page>1||result.hasNext){
  const nav=node('nav',null,'swap-pagination');nav.setAttribute('aria-label','Pagine del prospetto');
  const prev=btn('Precedente',()=>searchRoster(result.page-1),false,'chevron-left'),next=btn('Successiva',()=>searchRoster(result.page+1),false,'chevron-right');
  for(const [b,label] of [[prev,'Pagina precedente'],[next,'Pagina successiva']]){b.className='shift-control';b.setAttribute('aria-label',label);}
  next.append(next.querySelector('svg'));prev.disabled=result.page===1;next.disabled=!result.hasNext;
  nav.append(prev,node('span','Pagina '+result.page,'swap-pagination-number'),next);host.append(nav);
 }
}
function rosterUrl(result){
 return result.from?'/roster/period?from='+encodeURIComponent(result.from)+'&to='+encodeURIComponent(result.to)+'&page='+result.page:'/roster?date='+encodeURIComponent(result.date)+'&second='+encodeURIComponent(result.second||'');
}
async function searchRoster(page=1){
 let date;const mode=$('roster-mode').value;try{date=dateInput('roster-date',true);}catch(e){rosterFeedback(e.message,true);return;}
 let query;
 if(mode==='day')query={date,second:''};
 else{
  const first=mode==='month'?monthStart(date):date;
  const from=first<tomorrow()?tomorrow():first;
  const last=mode==='month'?dayAdd(monthMove(first,1),-1):dayAdd(date,6),max=dayAdd(today(),366);
  query={from,to:last>max?max:last,page};
 }
 const key=rosterUrl(query);if(rosterFlight?.key===key&&rosterFlight.version===rosterSearchVersion)return rosterFlight.promise;
 const version=++rosterSearchVersion,epoch=viewEpoch,generation=accessGeneration;rosterResult=null;renderRoster();rosterFeedback('Caricamento turni dei colleghi…',false,true);
 const current=()=>version===rosterSearchVersion&&epoch===viewEpoch&&generation===accessGeneration&&viewActive&&tab==='roster';
 const promise=(async()=>{try{if(date<tomorrow()||date>dayAdd(today(),366))throw Error('Scegli una data futura entro un anno.');const result=await api(key);if(!current())return;rosterResult=result;rosterFeedback();renderRoster();}catch(e){if(current()){rosterFeedback(e.message||'Prospetto non disponibile.',true);if(e.status===403||['SWAP_ACCESS_CHANGED','SWAP_ACCOUNT_CHANGED'].includes(e.code))void checkAndRefresh();}throw e;}})().finally(()=>{if(rosterFlight?.promise===promise)rosterFlight=null;});rosterFlight={key,version,promise};return promise;
}
function syncRosterControls(){
 const mode=$('roster-mode').value,d=toIsoDate($('roster-date').value)||tomorrow(),minDate=tomorrow(),max=dayAdd(today(),366);
 $('roster-date-wrap').hidden=mode==='month';$('roster-month-wrap').hidden=mode!=='month';$('roster-date-label').textContent=mode==='week'?'Inizio settimana':'Data';$('roster-second-wrap').hidden=true;
 $('roster-month').value=monthStart(d);menus.find(m=>m.trigger.id==='swap-roster-month-trigger')?.sync();
 for(const b of $('roster-modes').querySelectorAll('[data-roster-mode]'))b.setAttribute('aria-pressed',String(b.dataset.rosterMode===mode));
 const first=mode==='month'?monthStart(d):d,last=mode==='month'?dayAdd(monthMove(first,1),-1):mode==='week'?dayAdd(d,6):d;
 const end=last>max?max:last;
 $('roster-period-label').textContent=mode==='month'?monthLabel(first,true):mode==='week'?(first.slice(0,4)===end.slice(0,4)?fmt(first).slice(0,5):fmt(first))+' – '+fmt(end):fmt(first);
 $('roster-prev-date').disabled=first<=minDate;$('roster-next-date').disabled=last>=max;
 syncRosterFilterCount();
}
function syncRosterFilterCount(){const count=['roster-code','roster-start','roster-start-before','roster-end'].filter(id=>$(id).value.trim()).length;const badge=$('roster-filter-count');badge.hidden=!count;badge.textContent=String(count);}
function rosterModeChanged(){
 $('roster-second-wrap').hidden=true;$('roster-second').value='';
 cancelRosterLoad();rosterResult=null;renderRoster();syncRosterControls();saveRosterMode();queueRosterLoad();
}
function renderRosterState(){
 const active=rosterState.active,legacy=!active&&rosterState.state.previous==='accept';
 $('roster-sharing').hidden=false;
 $('roster-policy').textContent=rosterState.policy.text;
 $('roster-state').textContent=active?'Attivo':'Non attivo';
 $('roster-state').dataset.active=String(active);$('roster-sharing').classList.toggle('swap-sharing-active',active);
 $('roster-summary').textContent=active?rosterState.count+' '+(rosterState.count===1?'giornata condivisa':'giornate condivise')+(rosterState.pending?' · aggiornamento in corso':''):legacy?'Informativa da aggiornare':'Gestisci condivisione e privacy';
 $('roster-sharing-detail').textContent=active?(rosterState.pending?'Aggiornamento automatico in corso. I dati non aggiornati restano nascosti.':'Le giornate si aggiornano automaticamente dal tuo calendario.'):'Condividi turni di lavoro validi, anche fuori catalogo, riposi e riposi compensativi futuri. Ferie, assenze e note restano private.'+(legacy?' Devi accettare la nuova informativa per riattivare il prospetto.':'');
 $('roster-accept').hidden=active;$('roster-accept').disabled=!rosterState.calendar;
 $('roster-revoke').hidden=!active&&!legacy;
 $('roster-revoke').querySelector('span').textContent=legacy?'Elimina vecchie condivisioni':'Disattiva condivisione';
 if(!rosterState.calendar)$('roster-sharing-detail').textContent+=' Attiva prima il consenso Calendario.';
}
let rosterStateFlight=null;
async function loadRosterState(){
 if(rosterStateFlight)return rosterStateFlight;
 const epoch=viewEpoch,generation=accessGeneration;
 rosterStateFlight=(async()=>{const result=await api('/roster/state');if(viewActive&&epoch===viewEpoch&&generation===accessGeneration){rosterState=result;renderRosterState();}})();
 try{await rosterStateFlight;}finally{rosterStateFlight=null;}
}
async function chooseRosterConsent(choice){
 if(!rosterState)return;
 const policy=rosterState.policy,hash=rosterState.hash;
 const message=choice==='accept'?policy.text:'Disattivare tutta la condivisione? Le giornate condivise e le proposte dirette ancora in attesa saranno rimosse. Gli accordi già accettati restano validi; il calendario personale non cambia.';
 if(!await askConfirm(message,choice==='accept'?'Attiva condivisione':'Disattiva'))return;
 try{
  const changed=await api('/roster/consent','PUT',{choice,version:policy.version,hash});
  if(consent)consent={...consent,roster:changed.state.choice,access_revision:changed.access_revision};
  rosterState=changed;renderRosterState();rosterResult=null;renderRoster();
  await refresh();queueRosterLoad();
  showNotice(choice==='accept'?'Condivisione calendario attivata.':'Condivisione calendario disattivata.');
 }catch(e){if(e.uncertain){try{await loadConsent();if(tab==='roster'&&!$('main').hidden)await loadRosterState();}catch{} }throw e;}
}
let practiceBucket='todo',practicePage=1,practiceVersion=0,practiceData=null,practiceExplicit=false,filterTimer=null,practiceSignature='',practiceFlight=null;
function resetHistory(){practiceVersion++;practiceFlight=null;practicePage=1;practiceData=null;practiceSignature='';practiceExplicit=false;practiceBucket='todo';clearTimeout(filterTimer);$('practice-status').textContent='';$('practice-pages').hidden=true;for(const b of $('practice-tabs').querySelectorAll('button')){b.setAttribute('aria-pressed',String(b.dataset.practice==='todo'));b.querySelector('[data-practice-count]').textContent='0';}}
function renderPractices(){
 const host=$('recent-list');
 const signature=JSON.stringify([practiceData,data?.calendar]);if(practiceSignature===signature)return;practiceSignature=signature;
 host.replaceChildren();
 if(!practiceData){$('practice-status').textContent='Caricamento pratiche…';$('practice-pages').hidden=true;return;}
 const {bucket,counts,items,page,hasNext}=practiceData;
 for(const button of $('practice-tabs').querySelectorAll('button')){const k=button.dataset.practice;button.setAttribute('aria-pressed',String(k===bucket));button.querySelector('[data-practice-count]').textContent=String(counts[k]);}
 $('practice-status').textContent=counts[bucket]+' '+(counts[bucket]===1?'pratica':'pratiche')+(counts[bucket]>20?' · pagina '+page:'');
 $('practice-pages').hidden=page===1&&!hasNext;$('practice-prev').disabled=page===1;$('practice-next').disabled=!hasNext;$('practice-page-number').textContent='Pagina '+page;
 if(!items.length){const empty=node('div',null,'swap-empty');empty.append(svg('inbox'),node('p',bucket==='todo'?'Nessuna pratica da gestire.':bucket==='active'?'Nessuna pratica in corso.':'Nessuna pratica conclusa.'));host.append(empty);return;}
 for(const item of items){
  if(item.bundle){host.append(bundleUI.card(item.bundle,t=>beginBundle({peer:t.peer,original:t})));continue;}
  if(item.request&&item.bundles?.length){
   const card=reqCard(item.request,true),threads=item.bundles,legacy=item.proposals||[];
   card.dataset.practiceId=item.id;
   card.querySelector('h3 span').prepend(document.createTextNode('La tua offerta · '));
   const count=new Set(threads.map(t=>t.peer.key)).size,pending=threads.filter(t=>t.bucket==='todo').length;
   const trigger=sheetButton(count+' '+(count===1?'collega interessato':'colleghi interessati'),()=>{
    const list=node('div',null,'swap-list');
    for(const t of [...threads].sort((a,b)=>({todo:0,active:1,closed:2}[a.bucket]-{todo:0,active:1,closed:2}[b.bucket]))){
     const entry=sheetButton(t.peer.name,()=>bundleUI.card(t,x=>beginBundle({peer:x.peer,original:x})),'user');
     entry.dataset.relatedId=t.id;
     entry.querySelector('span').append(node('small',bundleUI.label(t)+' · '+t.exchanges.length+' '+(t.exchanges.length===1?'scambio':'scambi'),'swap-reply-status'));
     list.append(entry);
    }
    for(const p of legacy)list.append(proposalCard(p));
    return list;
   },'inbox');
   trigger.dataset.relatedTrigger='true';
   card.dataset.relatedProposals=[...threads,...legacy].map(t=>t.id).join(',');
   if(pending)card.append(node('p',pending+' '+(pending===1?'trattativa da gestire':'trattative da gestire'),'swap-meta'));
   card.append(trigger);host.append(card);continue;
  }
  const related=item.proposals,main=related.find(p=>['agreed','approved','refused'].includes(p.status));
  let card;
  if(item.request&&main){card=proposalCard(main);card.querySelector('h3 span').prepend(document.createTextNode('Annuncio · '));}
  else if(item.request)card=reqCard(item.request,true);
  else if(related.length)card=proposalCard(related[0]);else continue;
  card.dataset.practiceId=item.id;
  const replies=item.request?related.filter(p=>p.id!==main?.id):[];
  if(replies.length){
   const count=replies.length;card.append(sheetButton('Altre risposte ('+count+')',()=>{const section=node('div',null,'swap-list');for(const p of replies)section.append(proposalCard(p));return section;},'inbox'));card.dataset.relatedProposals=replies.map(p=>p.id).join(',');
  }
  host.append(card);
 }
}
async function loadPractices({auto=false,page=practicePage,focus='',foreground=false}={}){
 const q=new URLSearchParams({bucket:auto?'auto':practiceBucket,page:String(page),...readBounds('filter-')});
 const date=toIsoDate($('filter-date').value),month=/^(0[1-9]|1[0-2])\/(\d{4})$/.exec($('filter-month').value.trim());
 if(date)q.set('date',date);if(month)q.set('month',month[2]+'-'+month[1]);if($('filter-kind').value)q.set('kind',$('filter-kind').value);if($('filter-line').value)q.set('line',$('filter-line').value);if(focus)q.set('focus',focus);
 const key=q.toString();if(practiceFlight?.key===key&&practiceFlight.version===practiceVersion)return practiceFlight.promise;
 const version=++practiceVersion;
 const work=async()=>{try{const result=await api('/practices?'+q);if(version!==practiceVersion||tab!=='mine'||!data)return;
 practiceData=result;practiceBucket=result.bucket;practicePage=result.page;
 const loaded=result.items.flatMap(g=>g.proposals);data.proposals=[...loaded,...data.proposals.filter(p=>!loaded.some(v=>v.id===p.id))];renderPractices();
 }catch(e){if(version===practiceVersion){$('practice-status').textContent=e.message;}throw e;}};
 const promise=(foreground?withLoading('Caricamento cambi…',work):work()).finally(()=>{if(practiceFlight?.promise===promise)practiceFlight=null;});practiceFlight={key,promise,version};return promise;
}
function loadMine(){if(tab==='mine'&&data)void loadPractices({auto:!practiceExplicit,foreground:true}).catch(e=>status(e.message,true));}
function setTabs(load=true){sheets.closeAll(false);cancelRosterLoad();for(const b of $('view').querySelectorAll('[data-tab]')){const active=b.dataset.tab===tab;b.setAttribute('aria-selected',String(active));b.tabIndex=active?0:-1;}$('list').setAttribute('aria-labelledby','swap-tab-'+tab);render();if(tab==='mine'&&load)loadMine();if(tab==='roster'){if(!$('roster-date').value)$('roster-date').value=fmt(tomorrow());syncRosterControls();rosterResult=null;renderRoster();if(data){void loadRosterState().catch(e=>status(e.message));if(load)queueRosterLoad();}}}
async function loadCalendarMonth(){
 const request=++lastCalendarRequest,from=calendarMonth,to=dayAdd(monthMove(from,1),-1);
 $('calendar-period').textContent=monthLabel(from,true);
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
 $('entry-summary').hidden=true;$('entry-summary').replaceChildren();
 if($('mode').value==='same'&&!proposal)$('wanted-from').value=fmt(item.from);
 $('manual').checked=false;$('manual-declare').checked=false;chosenCalendar=item;$('kind').value=item.kind;$('from').value=fmt(item.from);$('to').value=fmt(item.to);$('code').value=item.code||'';$('use-calendar').checked=true;
 formVisibility();hideModal('calendar-modal');$('entry-summary').hidden=false;$('entry-summary').replaceChildren(node('strong','Turno scelto · '+fmt(item.from)),node('span',item.code+' · '+item.start_time+'–'+item.end_time+' · '+min(item.paid_minutes)+' retribuite'));if(!proposal&&!editing)$('wanted-from').focus({preventScroll:true});else $('load-calendar').focus();localError('form-error','');
}
function openCalendar(){
 calendarMonth=monthStart(toIsoDate($('from').value)&&toIsoDate($('from').value)>=tomorrow()?toIsoDate($('from').value):tomorrow());
 openModal('calendar-modal');return loadCalendarMonth();
}
function clearFilters(){for(const id of ['filter-date','filter-month','filter-kind','filter-line','filter-start','filter-start-before','filter-end'])$(id).value='';syncMenus();updateFilters();}
function formChange(id){
 if(['kind','from','code','manual','use-calendar'].includes(id)){$('entry-summary').hidden=true;$('entry-summary').replaceChildren();}
 $('search-results').hidden=true;$('search-results').replaceChildren();if(['kind','mode','from','wanted-from','rest-extra'].includes(id))$('rest-confirm').checked=false;
 if(id==='wanted-from')restAlternatives=restAlternatives.filter(d=>d!==toIsoDate($('wanted-from').value));
 if(id==='from'&&chosenCalendar?.from===toIsoDate($('from').value))return;
 if(['kind','from','code','manual'].includes(id)){chosenCalendar=null;$('use-calendar').checked=false;}
 if(['kind','from','manual','manual-start','manual-end','manual-paid'].includes(id))$('manual-declare').checked=false;
 if(id==='from'){closeCodeOptions();const date=toIsoDate($('from').value);if(date&&$('mode').value==='same')$('wanted-from').value=fmt(date);if(date&&(!toIsoDate($('to').value)||toIsoDate($('to').value)<date))$('to').value=fmt(date);}
 if(!pending?.uncertain)pending=null;localError('form-error','');formVisibility();
}
const closePickers=setupShiftPickers([['swap-filter-date','date'],['swap-from','date'],['swap-wanted-from','date'],['swap-start','time'],['swap-end','time'],['swap-start-before','time'],['swap-filter-start','time'],['swap-filter-start-before','time'],['swap-filter-end','time'],['swap-roster-start','time'],['swap-roster-start-before','time'],['swap-roster-end','time'],['swap-roster-date','date'],['swap-rest-extra-date','date'],['swap-manual-start','time'],['swap-manual-end','time'],['swap-manual-paid','duration'],['swap-to','date'],['swap-wanted-to','date']]);
for(let m=monthStart(tomorrow());m<=monthStart(dayAdd(today(),366));m=monthMove(m,1)){const label=monthLabel(m);$('filter-month').append(new Option(label,m.slice(5,7)+'/'+m.slice(0,4)));}
for(let m=monthStart(tomorrow());m<=monthStart(dayAdd(today(),366));m=monthMove(m,1))$('roster-month').append(new Option(monthLabel(m),m));
for(const id of sharedFilterIds)setupChoicePicker($(id).id,{allowEmpty:true});
for(const id of ['kind','wanted-line','wanted-code','roster-month'])setupMenu(id);
document.addEventListener('click',e=>{if(!e.target.closest('.shift-code-search'))closeCodeOptions();for(const m of menus)if(!m.wrap.contains(e.target))m.close();});
function repositionMenus(){for(const m of menus)if(!m.options.hidden)positionOptions(m.options,m.trigger);if(!$('code-options').hidden)positionOptions($('code-options'),$('code'));}
window.addEventListener('resize',repositionMenus);window.visualViewport?.addEventListener('resize',repositionMenus);
for(const id of ['accept','deny','revoke'])$(id).addEventListener('click',()=>run(()=>setConsent(id),$(id)));
$('recovery-mine').addEventListener('click',()=>{tab='mine';setTabs();$('tab-mine').focus();});$('recovery-roster').addEventListener('click',()=>run(async()=>{tab='roster';setTabs();await loadRosterState();openRosterSharing();}));$('recovery-check').addEventListener('click',()=>run(recoverOperations,$('recovery-check')));$('recovery-dismiss').addEventListener('click',()=>run(dismissRecovery,$('recovery-dismiss')));
$('new').addEventListener('click',()=>run(()=>openEntryChooser(),$('new')));
$('draft-save').addEventListener('click',()=>run(savePrivateDraft,$('draft-save')));
$('draft-resume').addEventListener('click',()=>run(resumePrivateDraft,$('draft-resume')));
$('draft-discard').addEventListener('click',()=>run(discardPrivateDraft,$('draft-discard')));
$('refresh').addEventListener('click',()=>run(async()=>{await loadConsent();if(tab==='roster'&&!$('main').hidden){cancelRosterLoad();await searchRoster();}},$('refresh')));
$('cancel-bottom').addEventListener('click',()=>run(leaveEditor));
async function leaveEditor(){if((pending?.uncertain||bundleUI.uncertain())&&!await askConfirm('L’ultimo invio ha esito incerto. Controlla I miei cambi prima di creare una nuova richiesta.','Torna alla bacheca'))return;const origin=editorOrigin;closeEditor();editorOrigin=null;if(origin?.isConnected&&origin.getClientRects().length&&!origin.disabled)origin.focus();else (tab==='roster'?$('tab-roster'):$('new')).focus();if(tab==='roster'&&!rosterResult)queueRosterLoad();}
// Home is explicit; never leave an active submission or discard an editor silently.
export async function requestSwapHome(){if(!viewActive)return true;if(busy)return false;if($('editor').hidden)return true;if(!await askConfirm('Tornare alla Home? Le modifiche non salvate saranno abbandonate.','Torna alla Home'))return false;await run(leaveEditor);return $('editor').hidden;}
export function handleSwapBack(){if(!viewActive)return false;if(sheets.active()){sheets.close();return true;}const modal=['review-modal','calendar-modal'].find(id=>!$(id).hidden);if(modal){hideModal(modal);return true;}if($('editor').hidden)return false;void run(leaveEditor);return true;}
$('consent-close').addEventListener('click',()=>{$('consent').hidden=true;tab='mine';setTabs();$('tab-mine').focus({preventScroll:true});});
$('filter-toggle').addEventListener('click',()=>sheets.open('Filtri', $('filters'),{mount:true,origin:$('filter-toggle'),footerActions:[$('clear-filters')]}));
$('roster-filters-open').addEventListener('click',()=>sheets.open('Filtri del prospetto',$('roster-filters'),{mount:true,origin:$('roster-filters-open'),footerActions:[$('roster-clear-filters')]}));
function openRosterSharing(){sheets.open('Calendario condiviso',$('roster-policy-panel'),{mount:true,origin:$('roster-policy-open')});}
$('roster-policy-open').addEventListener('click',openRosterSharing);
$('roster-help-open').addEventListener('click',()=>sheets.open('Come leggere il prospetto',node('p','Puoi consultare soltanto le giornate condivise dai colleghi della tua mansione. Seleziona un turno o il nome di un collega. R = riposo ordinario; RC = riposo compensativo; — = dato non condiviso, non significa disponibilità. Il tuo tipo di riposo viene mantenuto. I filtri evidenziano i turni, non confermano la compatibilità. Non è il prospetto ufficiale aziendale.','muted'),{origin:$('roster-help-open')}));
$('roster-period-open').addEventListener('click',()=>sheets.open('Scegli '+($('roster-mode').value==='month'?'il mese':'la data'),$('roster-period-fields'),{mount:true,origin:$('roster-period-open')}));
$('wanted-advanced-open').addEventListener('click',()=>sheets.open('Preferenze del turno',$('wanted-advanced'),{mount:true,origin:$('wanted-advanced-open')}));
$('more-editor').addEventListener('click',()=>{const group=node('div',null,'swap-sheet-actions');const find=node('button',null,'btn btn-secondary');find.type='button';find.append(svg('search'),node('span','Trova colleghi compatibili'));find.addEventListener('click',()=>{sheets.closeAll(false);$('search').click();});const draft=btn('Salva bozza privata',()=>{sheets.closeAll(false);return savePrivateDraft();},false,'edit');const help=node('p',$('draft-help').textContent,'muted');group.append(find,draft,help);sheets.open('Altre azioni',group,{origin:$('more-editor')});});
$('clear-filters').addEventListener('click',clearFilters);
$('roster-modes').addEventListener('click',e=>{const b=e.target.closest('[data-roster-mode]');if(!b||busy)return;$('roster-mode').value=b.dataset.rosterMode;rosterModeChanged();});
for(const [id,delta] of [['roster-prev-date',-1],['roster-next-date',1]])$(id).addEventListener('click',()=>run(async()=>{const d=toIsoDate($('roster-date').value)||tomorrow(),mode=$('roster-mode').value;let next=mode==='month'?monthMove(monthStart(d),delta):dayAdd(d,delta*(mode==='week'?7:1));if(next<tomorrow())next=tomorrow();if(next>dayAdd(today(),366))return;$('roster-date').value=fmt(next);syncRosterControls();cancelRosterLoad();await withLoading('Caricamento prospetto…',()=>searchRoster());}));
$('roster-reset-period').addEventListener('click',()=>run(async()=>{$('roster-date').value=fmt(tomorrow());syncRosterControls();cancelRosterLoad();rosterResult=null;renderRoster();await withLoading('Caricamento prospetto…',()=>searchRoster());},$('roster-reset-period')));
$('roster-search').addEventListener('click',()=>run(()=>searchRoster(),$('roster-search')));$('roster-mode').addEventListener('change',rosterModeChanged);for(const id of ['roster-start','roster-start-before','roster-end']){ $(id).addEventListener('change',renderRoster);$(id).addEventListener('input',renderRoster); }for(const field of ['roster-date'])$(field).addEventListener('change',()=>{cancelRosterLoad();rosterResult=null;renderRoster();syncRosterControls();queueRosterLoad();});$('roster-code').addEventListener('input',renderRoster);
for(const id of ['roster-code','roster-start','roster-start-before','roster-end'])for(const event of ['input','change'])$(id).addEventListener(event,syncRosterFilterCount);
$('roster-clear-filters').addEventListener('click',()=>{for(const id of ['roster-code','roster-start','roster-start-before','roster-end'])$(id).value='';syncRosterFilterCount();renderRoster();});
$('roster-month').addEventListener('change',()=>{const month=$('roster-month').value;if(!month)return;$('roster-date').value=fmt(month<tomorrow()?tomorrow():month);cancelRosterLoad();rosterResult=null;renderRoster();syncRosterControls();queueRosterLoad();});
$('roster-accept').addEventListener('click',()=>run(async()=>{sheets.closeAll(false);await chooseRosterConsent('accept');$('roster-policy-open').focus({preventScroll:true});}));
$('roster-revoke').addEventListener('click',()=>run(async()=>{sheets.closeAll(false);await chooseRosterConsent('revoke');$('roster-policy-open').focus({preventScroll:true});}));
$('rest-extra-add').addEventListener('click',()=>run(()=>{const d=dateInput('rest-extra-date',true),primary=dateInput('wanted-from',true);if(d===primary||d===dateInput('from',true)||d<tomorrow()||d>dayAdd(today(),366)||restAlternatives.includes(d)||restAlternatives.length>=6)throw Error('Scegli un altro riposo futuro, non ancora inserito.');restAlternatives.push(d);restAlternatives.sort();$('rest-extra-date').value='';formChange('rest-extra');}));
$('search').addEventListener('click',()=>run(async()=>{const draft=payload(),selected=chosenCalendar,result=await api('/search','POST',draft);if($('editor').hidden)return;try{if(JSON.stringify(payload())!==JSON.stringify(draft))return;}catch{return;}const host=$('search-results');host.replaceChildren(node('h3','Colleghi compatibili'));host.hidden=false;if(!result.items.length&&!result.roster?.length)host.append(node('p','Nessun cambio trovato nelle richieste o giornate condivise. Puoi comunque pubblicare la tua ricerca.','muted'));for(const r of result.items){const c=reqCard(r,false);const action=c.querySelector('.swap-actions button');if(action){action.replaceWith(btn('Controlla proposta',()=>reviewSearchMatch(r,draft,selected),true,'exchange'));}host.append(c);}if(result.roster?.length){host.append(node('h3','Colleghi con turni condivisi'));for(const r of result.roster){const c=node('article',null,'surface swap-item');c.append(node('h3',r.owner.name),reviewRow(fmt(r.first.date),sharedText(r.first)));if(r.second)c.append(reviewRow(fmt(r.second.date),sharedText(r.second)));c.append(btn('Controlla proposta privata',()=>reviewSearchMatch(directDraft(r),draft,selected),true,'exchange'));host.append(c);}}},$('search')));
$('form').addEventListener('submit',e=>{e.preventDefault();run(submit,$('submit'));});
$('review-confirm').addEventListener('click',()=>run(confirmReview));
$('review-mail-link').addEventListener('click',e=>{if(!viewActive||busy||$('review-mail-link').hidden){e.preventDefault();return;}const epoch=viewEpoch;setTimeout(()=>{if(viewActive&&epoch===viewEpoch&&!$('review-mail-link').hidden)hideModal('review-modal');},0);});
for(const id of ['review-close','review-cancel'])$(id).addEventListener('click',()=>hideModal('review-modal'));
$('calendar-close').addEventListener('click',()=>hideModal('calendar-modal'));
for(const [id,n] of [['calendar-prev',-1],['calendar-next',1]])$(id).addEventListener('click',()=>run(async()=>{calendarMonth=monthMove(calendarMonth,n);await withLoading('Caricamento calendario…',()=>loadCalendarMonth());}));
$('calendar-today').addEventListener('click',()=>run(async()=>{calendarMonth=monthStart(tomorrow());await withLoading('Caricamento calendario…',()=>loadCalendarMonth());}));
$('load-calendar').addEventListener('click',()=>run(()=>withLoading('Caricamento calendario…',openCalendar)));
$('code').addEventListener('focus',()=>showCodeOptions());
$('code').addEventListener('input',()=>{formChange('code');showCodeOptions();});
$('code-toggle').addEventListener('click',()=>{if($('code-options').hidden){showCodeOptions(true);$('code-options').querySelector('button')?.focus({preventScroll:true});}else closeCodeOptions();});
$('code-toggle').addEventListener('keydown',e=>{if(e.key==='Escape'&&!$('code-options').hidden){e.preventDefault();closeCodeOptions();$('code').focus({preventScroll:true});closeCodeOptions();}else if(e.key==='ArrowDown'){e.preventDefault();showCodeOptions(true);$('code-options').querySelector('button')?.focus({preventScroll:true});}});
$('code').addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();closeCodeOptions();}else if(e.key==='ArrowDown'){e.preventDefault();showCodeOptions();$('code-options').querySelector('button')?.focus();}});
$('code-options').addEventListener('keydown',e=>{const a=[...$('code-options').querySelectorAll('button')],i=a.indexOf(document.activeElement);if(e.key==='Escape'){e.preventDefault();e.stopPropagation();$('code').focus();closeCodeOptions();}else if(e.key==='Tab'){$('code-toggle').focus();closeCodeOptions();}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&a.length){e.preventDefault();a[e.key==='Home'?0:e.key==='End'?a.length-1:(i+(e.key==='ArrowDown'?1:-1)+a.length)%a.length].focus();}});
for(const id of ['kind','mode','from','to','wanted-from','wanted-to','start','start-before','end','wanted-line','use-calendar','wanted-code','rest-confirm','manual','manual-start','manual-end','manual-paid','manual-declare'])$(id).addEventListener('change',()=>formChange(id));
$('from').addEventListener('input',()=>formChange('from'));
// Invalidate the declaration on typing, not just when focus leaves a field.
for(const id of ['manual-start','manual-end','manual-paid'])$(id).addEventListener('input',()=>{$('manual-declare').checked=false;if(!pending?.uncertain)pending=null;$('search-results').hidden=true;$('search-results').replaceChildren();});
function updateFilters(){const count=['filter-date','filter-month','filter-kind','filter-line','filter-start','filter-start-before','filter-end'].filter(id=>$(id).value.trim()).length;const badge=$('filter-count');badge.hidden=!count;badge.textContent=String(count);$('filter-toggle').setAttribute('aria-label','Filtri'+(count?', '+count+' attivi':''));if(tab!=='mine'){render();return;}clearTimeout(filterTimer);filterTimer=setTimeout(()=>{if(tab==='mine')void loadPractices({page:1}).catch(e=>status(e.message,true));},220);}
for(const id of ['filter-date','filter-month','filter-kind','filter-line','filter-start','filter-start-before','filter-end']){const change=()=>{if(id==='filter-date'&&toIsoDate($(id).value)){$('filter-month').value='';syncMenus();}else if(id==='filter-month'&&$(id).value)$('filter-date').value='';updateFilters();};$(id).addEventListener('input',change);$(id).addEventListener('change',change);}
$('practice-tabs').addEventListener('click',e=>{const b=e.target.closest('[data-practice]');if(!b||busy)return;practiceExplicit=true;practiceBucket=b.dataset.practice;practicePage=1;void loadPractices({page:1,foreground:true}).catch(e=>status(e.message,true));});
for(const [id,delta] of [['practice-prev',-1],['practice-next',1]])$(id).addEventListener('click',()=>void loadPractices({page:practicePage+delta,foreground:true}).catch(e=>status(e.message,true)));

const tabs=[...$('view').querySelectorAll('[data-tab]')];for(const b of tabs)b.addEventListener('click',()=>{if(b.dataset.tab!=='roster')rosterEntry=null;tab=b.dataset.tab;setTabs();void checkAndRefresh();});
tabs[0].parentElement.addEventListener('keydown',e=>{const i=tabs.indexOf(document.activeElement);if(i<0||!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;e.preventDefault();const next=tabs[e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length];if(next.dataset.tab!=='roster')rosterEntry=null;tab=next.dataset.tab;setTabs();next.focus();void checkAndRefresh();});
document.addEventListener('keydown',e=>{if(e.defaultPrevented||busy||sheets.active())return;const id=['review-modal','calendar-modal'].find(id=>!$(id).hidden);if(!id)return;if(e.key==='Escape'){e.preventDefault();hideModal(id);return;}if(e.key==='Tab'){const items=[...$(id).querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),a[href],summary,[tabindex="0"]')].filter(el=>el.getClientRects().length);if(!items.length)return;const i=items.indexOf(document.activeElement);if(e.shiftKey&&i<=0){e.preventDefault();items.at(-1).focus();}else if(!e.shiftKey&&(i===-1||i===items.length-1)){e.preventDefault();items[0].focus();}}});
$('refresh').disabled=false;
let passiveRefresh=false,boardRetryAt=0;
const canAutoRefresh=()=>viewActive&&performance.now()>=boardRetryAt&&!document.hidden&&!busy&&data&&$('editor').hidden&&!$('main').hidden&&$('review-modal').hidden&&!sheets.active()&&$('consent').hidden&&!['list','roster-view','draft-panel','recovery'].some(id=>$(id).contains(document.activeElement));
async function autoRefresh(){
 if(passiveRefresh||!canAutoRefresh())return;
 passiveRefresh=true;const previous=data;
 try{const next=await api(),nextLinked=await fetchLinked();const oldRoster=tab==='roster'?rosterResult:null;let newRoster=null;if(oldRoster){newRoster=await api(rosterUrl(oldRoster));}if(canAutoRefresh()&&oldRoster&&rosterResult===oldRoster&&JSON.stringify(newRoster)!==JSON.stringify(oldRoster)){rosterResult=newRoster;renderRoster();}if(canAutoRefresh()&&data===previous&&(JSON.stringify(next)!==JSON.stringify(data)||JSON.stringify(nextLinked)!==JSON.stringify(linkedItem))){data=next;linkedItem=nextLinked;linkedChecked=!!linkedId;render();$('load-calendar').disabled=!data.calendar;$('use-calendar').disabled=!data.calendar;$('calendar-link-wrap').hidden=!data.calendar;$('calendar-hint').textContent=data.calendar?'':'Calendario personale non attivo. Puoi usare il catalogo.';}if(canAutoRefresh()&&tab==='mine'&&!practiceFlight)await loadPractices({auto:!practiceExplicit});if(canAutoRefresh()&&tab==='roster')await loadRosterState();if(canAutoRefresh()&&!catalogReady)await loadCatalog();if(canAutoRefresh()&&/^(Aggiornamento non disponibile|Connessione assente|Aggiornamento automatico sospeso|Verifica del consenso non disponibile)/.test($('status').textContent))status('');}
 catch(e){if(e.status===429){boardRetryAt=performance.now()+Math.max(45000,Math.min(e.retryMs||45000,15*60*1000));if(!busy)status('Aggiornamento automatico sospeso per limite richieste. I dati potrebbero non essere aggiornati.');}else if((e.status===403||['SWAP_ACCESS_CHANGED','SWAP_ACCOUNT_CHANGED'].includes(e.code))&&!busy){if(data===previous)clearPrivateView();await run(loadConsent);}else if(!busy){status('Aggiornamento non disponibile. Riprova aggiornamento.');}}
 finally{passiveRefresh=false;}
}
// Authorization checks must not depend on editor visibility, focused controls
// or whether a passive board refresh is safe. They never publish data.
// Coalesce overlapping focus/visibility/timer events, rather than starting
// a second board refresh before an existing authorization probe completes.
let accessProbe=null,refreshCycle=null,refreshQueued=false,accessRetryAt=0;
function checkAccess(){
 if(!viewActive)return Promise.resolve(false);
 if(accessProbe)return accessProbe;
 if(document.hidden||busy||!consent||navigator.onLine===false||performance.now()<accessRetryAt)return Promise.resolve(false);
 const generation=accessGeneration;
 accessProbe=(async()=>{
  try{
   const fresh=await api('/consent');
   if(generation!==accessGeneration||!consent)return false;
   if(busy){refreshQueued=true;return false;}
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
   if(generation===accessGeneration&&!busy)status('Verifica del consenso non disponibile. Seleziona Riprova aggiornamento.');
   return false;
  }
 })().finally(()=>{accessProbe=null;});
 return accessProbe;
}
document.addEventListener('privacychange',event=>{if(!viewActive||!['shift_swaps','shift_swap_roster','shift_swap_contact','shift_swap_preferences'].includes(event.detail?.purpose))return;if(event.detail.purpose==='shift_swap_preferences'){if(data&&!busy&&$('editor').hidden)void run(()=>refresh());else void checkAndRefresh();}else void checkAndRefresh();});
function checkAndRefresh(){
 if(!viewActive)return Promise.resolve();
 if(refreshCycle){refreshQueued=true;return refreshCycle;}
 const epoch=viewEpoch;
 refreshCycle=(async()=>{
  do {
   refreshQueued=false;
   // A focus event during a mutation must not lose the authorization check.
   if(busy&&runFlight)await runFlight;
   if(!viewActive||viewEpoch!==epoch||document.hidden||navigator.onLine===false)break;
   if(!consent&&!busy)await run(loadConsent);
   else if(await checkAccess())await autoRefresh();
  }while(refreshQueued&&viewActive&&viewEpoch===epoch);
 })().finally(()=>{refreshCycle=null;refreshQueued=false;});
 return refreshCycle;
}
let viewTimer=null;
export function deactivateSwapView(){
 if(!viewActive&&!viewTimer&&$('view').hidden){viewEpoch++;return;}
 viewEpoch++;viewActive=false;refreshQueued=false;clearInterval(viewTimer);viewTimer=null;
 for(const controller of readControllers)controller.abort();
 swapConfirmation?.querySelector('.btn-secondary')?.click();closePickers();
 clearPrivateView();consent=null;linkedId=null;catalog=[];catalogReady=false;
 $('consent').hidden=true;$('choice-state').textContent='';$('status').textContent='Caricamento…';
 $('refresh').disabled=true;$('refresh').hidden=true;
}
export async function openNotificationProposal(id){
 if(!viewActive||!data||$('main').hidden)throw Error('Area cambi non disponibile.');
 if(busy||!$('editor').hidden)throw Error('Completa l’operazione aperta, poi riapri la notifica.');
 const epoch=viewEpoch;let result;try{const bundle=await api('/bundles/'+encodeURIComponent(id));if(bundle){for(const key of ['filter-date','filter-month','filter-kind','filter-line','filter-start','filter-start-before','filter-end'])$(key).value='';syncMenus();resetHistory();tab='mine';setTabs(false);await loadPractices({focus:id});const card=[...$('recent-list').querySelectorAll('[data-proposal-id]')].find(n=>n.dataset.proposalId===id);practiceExplicit=true;if(!card){const parent=[...$('recent-list').querySelectorAll('[data-related-proposals]')].find(n=>n.dataset.relatedProposals.split(',').includes(id));if(!parent)throw Error('Pratica non disponibile.');parent.querySelector('[data-related-trigger]')?.click();[...document.querySelectorAll('[data-related-id]')].find(n=>n.dataset.relatedId===id)?.click();return;}card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'center'});return;}}catch(e){if(e.status!==404)throw e;}result=await api('/proposals/'+encodeURIComponent(id));
 if(epoch!==viewEpoch||!viewActive)return;
 if(!result.proposal)throw Error('Pratica non disponibile.');
 data.proposals=[result.proposal,...data.proposals.filter(p=>p.id!==id)];
 if(result.request&&!data.mine.some(r=>r.id===result.request.id))data.mine.unshift(result.request);
 for(const key of ['filter-date','filter-month','filter-kind','filter-line','filter-start','filter-start-before','filter-end'])$(key).value='';
 syncMenus();resetHistory();tab='mine';setTabs(false);await loadPractices({focus:id});
 const card=[...$('recent-list').querySelectorAll('[data-proposal-id]')].find(n=>n.dataset.proposalId===id);
 if(!card){const parent=[...$('recent-list').querySelectorAll('[data-related-proposals]')].find(n=>n.dataset.relatedProposals.split(',').includes(id));if(!parent)throw Error('Pratica non disponibile.');practiceExplicit=true;(parent.querySelector('[data-related-trigger]')||parent.querySelector('.swap-sheet-trigger:last-child'))?.click();return;}practiceExplicit=true;
 card.tabIndex=-1;card.focus({preventScroll:true});card.scrollIntoView({block:'center'});
}
export async function activateSwapView(requestId=null,context=null){
 const next=validLink(requestId);
 if(viewActive&&linkedId===next)return;
 if(viewActive)deactivateSwapView();
 const epoch=++viewEpoch;
 await Promise.allSettled([runFlight,accessProbe,refreshCycle,catalogLoading,rosterStateFlight].filter(Boolean));
 if(epoch!==viewEpoch||$('view').hidden)return;
 viewActive=true;linkedId=next;calendarEntryContext=context&&/^\d{4}-\d{2}-\d{2}$/.test(context.date)&&context.date>=tomorrow()&&context.date<=dayAdd(today(),366)&&['work','rest','comp_rest'].includes(context.kind)&&['search','offer','start'].includes(context.action)?{date:context.date,kind:context.kind,action:context.action,scope:null}:null;tab='board';$('roster-mode').value=preferredRosterMode();syncRosterControls();setTabs();$('refresh').disabled=false;
 viewTimer=setInterval(()=>void checkAndRefresh(),45000);
 await run(loadConsent);

}
document.addEventListener('visibilitychange',()=>{if(viewActive&&!document.hidden)void checkAndRefresh();});
window.addEventListener('focus',()=>{if(viewActive)void checkAndRefresh();});
window.addEventListener('online',()=>{if(!viewActive)return;if(!busy&&$('main').hidden)void run(loadConsent);else void checkAndRefresh();});
window.addEventListener('offline',()=>{if(viewActive)status('Connessione assente: i dati visualizzati potrebbero non essere aggiornati. Nessun invio automatico.');});
// Back/forward cache may restore a previously authenticated DOM. Revalidate it.
window.addEventListener('pageshow',e=>{if(e.persisted&&viewActive){clearPrivateView();void run(loadConsent);}});
