import {crewCodesHTML} from './crew-ui.js?v=5';
import { formatInstant } from './date-format.js';
import { signalIcon } from './transit-table.js';
import { operationalLineState } from './operational-summary.js?v=3';
import { formatDate, setupShiftPickers, toIsoDate } from './shift-pickers.js?v=2';
import { veniceClock,secondsForService } from './schedule-motion.js?v=4';
import { transitAlertCopy } from './transit-alert-copy.js';
import { askConfirm, showNotice, beginAction } from './ui-feedback.js';
import {openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';
import {bandClock,bandName} from './machine-boat-display.js';
import {setupChoicePicker,syncChoicePicker,closeChoicePickers} from './choice-picker.js?v=5';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const when = value => new Date(value).toLocaleString('it-IT', {
  timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
});
const clock = value => new Date(value).toLocaleTimeString('it-IT', {
  timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit'
});
const dateLabel = date => date.split('-').reverse().join('/');
const lineLabel = line => line === 'A' ? 'Arancio' : line === 'B' ? 'Blu' : line || 'Linea da verificare';
let current = null, onUpdate = () => {}, role = 'member', loadedAt = 0, alertRequest = 0, tripAlerts = [];
let assignmentRequest=0,lastRows=null,lastCodes=null,lastRenderedDate=null;
const may=a=>Boolean(current?.permissions?.[a]);
const mayEdit=()=>['assign','change','correct','remove'].some(may);
export const getTripAlerts = (date, tripId,feedId,revision) => tripAlerts.filter(item => item.serviceDate === date && item.tripId === tripId&&(!feedId||item.feedId===feedId)&&(!revision||item.dataRevision===revision));

function renderAssignments(data) {
  const previousRevision=current?.authorization_revision,previousData=current?.dataRevision;current=data;loadedAt=Date.now();
  if(previousRevision!=null&&previousRevision!==data.authorization_revision||previousData&&previousData!==data.dataRevision){
   // Non conservare un'anteprima o una pagina storica autorizzata dalla revisione precedente.
   if($('machine-editor-dialog').open||$('machine-history-dialog').open)closeDetailDialog();
   editor=null;pending=null;++editorGeneration;++historyGeneration;historyBusy=false;
   $('machine-editor-bands').replaceChildren();$('machine-changes-list').replaceChildren();
  }
  const plans=data.plans||[];
  $('machine-copy-previous').hidden=!may('copy');$('machine-changes-details').hidden=!may('history');
  $('machine-operational-add').hidden=!may('confirm')||!data.feedAvailable||!data.availableCodes?.length;
   if($('machine-operational-add').hidden)$('machine-operational-add').open=false;
  const codes=data.availableCodes||[],codeKey=JSON.stringify(codes),sameDate=lastRenderedDate===data.serviceDate;
  if(!sameDate||lastCodes!==codeKey){
   const select=$('machine-operational-code'),previous=sameDate?select.value:'';
   select.replaceChildren(new Option('Scegli turno macchina',''),...codes.map(code=>new Option(code,code)));
   if(codes.includes(previous))select.value=previous;
   syncChoicePicker('machine-operational-code');lastCodes=codeKey;
  }
  $('machine-assignments-status').textContent=plans.filter(p=>p.hasAssignments).length+' turni con barca assegnata · '+dateLabel(data.serviceDate)+(data.feedAvailable?(data.operationalStatus==='unavailable'||data.operationalStatus==='partial'?' · Associazioni operative non ancora disponibili':''):' · Orari non disponibili');
  const markup=plans.map(p=>{
    const assigned=p.bands.filter(b=>b.nome&&b.verified),changes=assigned.slice(1).filter((b,i)=>b.boat_id!==assigned[i].boat_id).length;
    const c=veniceClock(),now=secondsForService(data.serviceDate,c);
    const active=now===null||p.mode!=='gtfs'?null:p.bands.find(b=>b.from<=now&&now<b.to);
    const summary=active?bandName(active):p.bands.length?p.bands.map(b=>bandName(b)).join(' → '):'Barca non assegnata';
    const count=changes?' ('+changes+' '+(changes===1?'modifica':'modifiche')+')':'';
    const warning=p.mode==='manual'?'Nessuna corsa associata':p.mode==='unavailable'?'Orari non disponibili':p.ambiguous||p.warnings.length?'Da verificare':'';
    const action=mayEdit()?(p.hasAssignments?'Modifica':'Assegna'):'Dettagli';
    const actionIcon=action==='Modifica'?'i-edit':action==='Assegna'?'i-plus':'i-chevron-right';
    return '<div class="machine-assignment-row"><strong>'+esc(p.machine)+'</strong><div class="machine-assignment-summary"><span>'+esc(summary+count)+'</span>'+(warning?'<small>'+esc(warning)+'</small>':'')+'</div><button type="button" class="btn btn-secondary" data-machine-plan="'+esc(p.machine)+'" data-reading-key="machine-'+esc(p.machine)+'" aria-label="'+esc(action+' '+p.machine)+'"><svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#'+actionIcon+'"/></svg> '+action+'</button></div>';
  }).join('')||'<p class="muted">Nessun turno macchina previsto per questa data.</p>';
  // Do not detach focused rows on repeated responses for the same service.
  const list=$('machine-assignments-list');
  if(!sameDate||lastRows!==markup||!list.hasChildNodes()){
   list.innerHTML=markup;lastRows=markup;
  }
  lastRenderedDate=data.serviceDate;
  onUpdate(data);
}
export async function loadMachineAssignments(date = toIsoDate($('machine-service-date').value)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const request=++assignmentRequest;
  const response = await fetch(`/api/machine-boats?date=${encodeURIComponent(date)}`, { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok){if(response.status===403&&request===assignmentRequest){current=null;lastRows=null;lastCodes=null;lastRenderedDate=null;$('machine-assignments-list').replaceChildren();$('machine-copy-previous').hidden=$('machine-changes-details').hidden=$('machine-operational-add').hidden=true;if($('machine-editor-dialog').open||$('machine-history-dialog').open)closeDetailDialog();onUpdate({serviceDate:date,tripAssignments:{}});}throw new Error(data.error || 'Assegnazioni non disponibili.');}
  if(request===assignmentRequest&&toIsoDate($('machine-service-date').value)===date)renderAssignments(data);
  return data;
}

export async function refreshTransitAlerts(detailed = false) {
  const request = ++alertRequest;
  try {
    const response = await fetch(`/api/machine-boats/alerts${detailed ? '?detail=1' : ''}`, { cache: 'no-store' });
    const data = await response.json();
    if (request !== alertRequest) return;
    if (!response.ok) throw new Error(data.error || 'Controllo transiti non disponibile');
    tripAlerts = Array.isArray(data.tripAlerts) ? data.tripAlerts : [];
    document.dispatchEvent(new Event('transitalertschange'));
    const home=$('home-transit-alert'),panel=$('schedule-transit-alerts');
    home.replaceChildren();
    const lineCodes=Object.keys(data.byLine||{});if(!lineCodes.length)lineCodes.push('B','A');
    for(const code of lineCodes){
      const state=operationalLineState(data.byLine?.[code]);
      const row=document.createElement('span');row.className='home-line-status';
      const label=document.createElement('strong');label.className='home-line-name';label.textContent=data.byLine?.[code]?.label||lineLabel(code);
      const value=document.createElement('span');value.className='home-line-result';value.textContent=state.title;
      const explanation=document.createElement('small');explanation.textContent=state.detail;
      row.append(label,signalIcon(state,lineLabel(code)+': '+state.title),value,explanation);home.append(row);
    }
    $('home-transit-detail').textContent=data.updated_at?'Valutazione '+clock(data.updated_at):'Ora della valutazione non disponibile';
    $('home-transit-detail').title='Controllo applicativo, non ora della misura di marea';
    const notes = [];
    const lineStates=lineCodes.map(code=>operationalLineState(data.byLine?.[code]));
    const emptyState=lineStates.some(s=>s.title==='Valutazione incompleta'||s.title==='Verifiche necessarie')?'Valutazione incompleta: verifica i dati indicati sopra.':lineStates.every(s=>s.title==='Nessun transito previsto')?'Nessun transito previsto nelle prossime 3 ore.':'Nessuna criticità rilevata nei transiti valutati delle prossime 3 ore.';
    if (data.unassigned) notes.push(`<p class="schedule-alert-note">Turni macchina non assegnati: ${esc(data.unassignedMachines?.join(', ') || data.unassigned)}. Il transito non è valutabile.</p>`);
    if (data.unresolved) notes.push(`<p class="schedule-alert-note">${data.unresolved} associazioni di corsa o passaggio non sono determinabili: verifica le fasce prima di valutare i transiti.</p>`);
    if (!data.forecast_available) notes.push('<p class="schedule-alert-note">Previsione marea non disponibile: gli orari futuri richiedono una verifica diretta.</p>');
    const byDate = new Map();
    for (const item of data.items) byDate.set(item.serviceDate, [...(byDate.get(item.serviceDate) || []), item]);
    panel.innerHTML = notes.join('') + (data.items.length ? [...byDate].map(([date, items]) =>
      `<section class="schedule-alert-day"><h4>${esc(dateLabel(date))}</h4><div class="schedule-alert-list">${items.map(item => {
        const clickable = item.kind === 'corsa' && item.tripId;
        const copy = transitAlertCopy(item);
        return `<div class="schedule-alert-entry"><${clickable ? 'button' : 'article'} class="schedule-alert-item" data-alert="${item.status}" data-kind="${item.kind}"${clickable ? ` type="button" data-trip="${esc(item.tripId)}" data-service-date="${esc(item.serviceDate)}" data-feed-id="${esc(item.feedId||'')}" data-data-revision="${esc(item.dataRevision||'')}" aria-label="Apri sulla mappa la corsa ${esc(item.machine)} a ${esc(item.location)}"` : ''}><div class="schedule-alert-head"><strong>${clock(item.from)}–${clock(item.to)} · ${esc(item.location)}</strong><span class="schedule-alert-state"><svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#${item.status==='unknown'?'i-help':'i-alert'}"/></svg>${item.status === 'replacement' ? 'Altra unità' : item.status === 'blocked' ? 'Oltre soglia' : item.assignmentUnresolved ? 'Da verificare' : item.threshold == null ? 'Soglia assente' : 'Da verificare'}</span></div><span>${esc(item.boat)} · ${esc(data.byLine?.[item.line]?.label||lineLabel(item.line))}</span><small>${esc(item.machine)}${!clickable&&item.personnel ? ` · Personale ${esc(item.personnel)}` : ''}</small><div class="schedule-alert-meta"><span class="schedule-alert-kind">${item.kind === 'vuoto_stimato' ? 'A vuoto' : 'Corsa'}</span><span>${esc(item.direction)}</span><small>${item.threshold != null ? `Soglia ${item.threshold} cm` : item.assignmentUnresolved?'Barca non determinabile':'Soglia da inserire nel CSV'}</small></div><small class="schedule-alert-instruction">${esc(copy.short)}. ${esc(copy.detail)}</small>${clickable ? '<span class="schedule-alert-open">Apri sulla mappa →</span>' : ''}</${clickable ? 'button' : 'article'}>${clickable&&item.personnel?'<div class="crew-code-line">Personale '+crewCodesHTML(item.personnel.split(' / '),item.serviceDate,item.tripId,item)+'</div>':''}</div>`;
      }).join('')}</div></section>`).join('')
      : `<p class="muted">${data.unassigned||data.unresolved||!data.forecast_available?'Valutazione incompleta: verifica i dati indicati sopra.':emptyState}</p>`);
    if (detailed && data.blocked + data.replacement + data.unknown > data.items.length)
      panel.insertAdjacentHTML('beforeend', `<p class="muted">Altri ${data.blocked + data.replacement + data.unknown - data.items.length} passaggi da verificare nel periodo.</p>`);
  } catch {
    if (request !== alertRequest) return;
    tripAlerts = [];
    document.dispatchEvent(new Event('transitalertschange'));
    const home=$('home-transit-alert');home.replaceChildren();
    for(const name of ['Blu','Arancio']){const row=document.createElement('span');row.className='home-line-status';const label=document.createElement('strong');label.textContent=name;const text=document.createElement('span');text.textContent='Valutazione incompleta';row.append(label,signalIcon({color:'gray'},name+': dati non disponibili'),text);home.append(row);}
    $('home-transit-alert').dataset.alert = 'unknown';

    $('home-transit-detail').textContent = 'Riprova più tardi';
    $('schedule-transit-alerts').textContent = 'Dati non disponibili. Controlla manualmente la marea.';
  }
}

export function setAssignmentRole(nextRole) {
  role=nextRole;
  $('machine-copy-previous').hidden=!may('copy');
  if(!may('confirm')||!current)$('machine-operational-add').hidden=true;
  $('machine-changes-details').hidden=!may('history');
  if(current)renderAssignments(current);
}
let editor=null,editorGeneration=0,pending=null;
const planPath=machine=>'/api/machine-boats/'+encodeURIComponent(machine);
const dateForCurrent=()=>toIsoDate($('machine-service-date').value);
async function jsonRequest(url,options={}){
 const response=await fetch(url,{cache:'no-store',...options}),data=await response.json();
 if(!response.ok){const error=Error(data.error||'Operazione non disponibile.');error.options=data.options;error.status=response.status;throw error;}
 return data;
}
const post=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
const civilClock=n=>bandClock(n%86400)+(n>=86400?' (+1 giorno)':'');
function bandText(b){const from=b.anchor_kind==='initial'?'Inizio servizio':civilClock(b.from);const to=b.to===editor?.plan.to?'Fine servizio':civilClock(b.to);return from+' – '+to+' · '+bandName(b)+(!b.verified&&b.stored_name?' (registrata: '+b.stored_name+')':'');}
function paintBands(host,bands){
 host.replaceChildren();
 for(const b of bands){
  const row=document.createElement('p');row.className='measurement-meta';
  row.textContent=bandText(b)+(b.anchor_kind==='stop'?' · Fermata programmata':b.anchor_kind==='departure'?' · Partenza programmata':'');
  if(b.stop_name)row.textContent+=' · '+b.stop_name+(b.route?' · '+lineLabel(b.route):'');
  host.append(row);
 }
}
function selectOptions(items){
 const select=$('machine-anchor'),count=items.length;
 $('machine-anchor-count').textContent=count+' '+(count===1?'partenza programmata':'partenze programmate')+' · intero servizio';
 select.replaceChildren(new Option('Scegli una partenza',''));
 const fromVenice=o=>/ferrovia|maria del giglio|giudecca|san marco|rialto|zattere|fondamente nove|madonna dell.orto/i.test(o.origin||'');
 const ordered=items.slice().sort((a,b)=>Number(fromVenice(b))-Number(fromVenice(a))||a.second-b.second||a.trip_id.localeCompare(b.trip_id));
 for(const [label,group] of [['Da Venezia',ordered.filter(fromVenice)],['Altre partenze',ordered.filter(o=>!fromVenice(o))]]){
  if(!group.length)continue;
  const optgroup=document.createElement('optgroup');optgroup.label=label;
  for(const o of group){
   const time=bandClock(o.second%86400)+(o.second>=86400?' (+1 giorno)':'');
   const text=time+' · '+lineLabel(o.route)+' · '+o.origin+' → '+o.destination;
   optgroup.append(new Option(text,JSON.stringify({kind:o.kind,trip_id:o.trip_id,stop_sequence:o.stop_sequence})));
  }
  select.append(optgroup);
 }
 syncChoicePicker('machine-anchor');
}
function paintEditor(){
 const {plan}=editor,permissions=plan.permissions||{};
 $('machine-editor-reload').hidden=true;
 $('machine-editor-title').textContent='Turno macchina '+plan.machine;
 $('machine-editor-context').textContent='Servizio '+dateLabel(editor.date);
 paintBands($('machine-editor-bands'),plan.bands);
 $('machine-editor-warning').textContent=[plan.mode==='manual'?'Nessuna corsa associata':plan.mode==='unavailable'?'Orari non disponibili':plan.ambiguous?'Associazione da verificare':'',...plan.warnings.map(w=>w.time+' · '+w.message)].filter(Boolean).join(' · ');
 const operations=[...(permissions.assign||permissions.change?[new Option(plan.hasAssignments?'Aggiungi cambio barca':'Assegna barca','add')]:[]),...(permissions.correct&&plan.bands.some(b=>b.recorded)?[new Option('Correggi assegnazione','correct')]:[]),...(permissions.remove&&plan.hasAssignments?[new Option('Rimuovi assegnazione','remove')]:[])];
 $('machine-assignments-form').hidden=!operations.length||plan.ambiguous;
 $('machine-operation').replaceChildren(...operations);
 $('machine-target').replaceChildren();
 $('machine-boat').replaceChildren(new Option('Scegli la barca',''),...current.boats.map(b=>new Option(b.nome,String(b.id))));
 $('machine-anchor-kind').replaceChildren(...(permissions.assign?[new Option('Da inizio servizio','initial')]:[]),...(permissions.change?[new Option(plan.mode==='manual'?'Da un orario':'Da una partenza',plan.mode==='manual'?'time':'departure')]:[]));
 const preferred=plan.hasAssignments?(plan.mode==='manual'?'time':'departure'):'initial';
 if([...$('machine-anchor-kind').options].some(o=>o.value===preferred))$('machine-anchor-kind').value=preferred;
 $('machine-time').value='';$('machine-next-day').checked=false;
 pending=null;$('machine-editor-preview').hidden=true;$('machine-editor-confirm').hidden=true;$('machine-editor-submit').hidden=false;
 $('machine-editor-status').textContent='';
 updateEditorFields();
 for(const id of ['machine-operation','machine-target','machine-anchor-kind','machine-anchor','machine-boat'])syncChoicePicker(id);
}
function updateEditorFields(){
 if(!editor)return;
 const op=$('machine-operation').value,kind=$('machine-anchor-kind').value;
 const target=$('machine-target'),previousTarget=target.value;
 target.replaceChildren(...editor.plan.bands.filter(b=>op==='remove'?b.recorded&&Boolean(b.stored_name||b.boat_id):b.recorded||b.from===editor.plan.from).map(b=>new Option(bandText(b),String(b.from))));
 if([...target.options].some(o=>o.value===previousTarget))target.value=previousTarget;
 syncChoicePicker('machine-target');
 $('machine-target-field').hidden=op==='add';$('machine-anchor-fields').hidden=op!=='add';
 $('machine-anchor-field').hidden=op!=='add'||kind!=='departure';
 $('machine-time-fields').hidden=op!=='add'||kind!=='time';
 $('machine-boat-field').hidden=op==='remove';$('machine-boat').required=false;
 $('machine-anchor').required=false;
 $('machine-target').required=false;
 $('machine-time').required=op==='add'&&kind==='time';
 if(kind==='departure')selectOptions((editor.plan.options||[]).filter(o=>o.kind==='departure'&&(editor.plan.permissions?.assign||o.second!==editor.plan.from)));
 if(op==='correct'){$('machine-boat').value=String(editor.plan.bands.find(b=>b.from===Number($('machine-target').value))?.boat_id||'');}
 syncChoicePicker('machine-boat');
 pending=null;$('machine-editor-preview').hidden=true;$('machine-editor-confirm').hidden=true;$('machine-editor-submit').hidden=false;
}
async function openEditor(button){
 const machine=button.dataset.machinePlan,date=current?.serviceDate;if(!date)return;
 if(!openDetailDialog('machine-editor-dialog',button))return;
 const token=++editorGeneration;editor=null;pending=null;
 $('machine-editor-title').textContent='Turno macchina '+machine;$('machine-editor-context').textContent='Servizio '+dateLabel(date);
 $('machine-editor-bands').replaceChildren();$('machine-editor-warning').textContent='';$('machine-editor-preview').hidden=true;$('machine-assignments-form').hidden=true;$('machine-editor-status').textContent='Caricamento fasce…';
 try{const plan=await jsonRequest(planPath(machine)+'/plan?date='+encodeURIComponent(date));if(token!==editorGeneration||!$('machine-editor-dialog').open)return;editor={date,plan};paintEditor();}
 catch(e){if(token===editorGeneration)$('machine-editor-status').textContent=e.message;}
}
function currentOperation(){
 const operation=$('machine-operation').value,kind=$('machine-anchor-kind').value;
 let start=null;
 if(operation==='add'){
  if(kind==='initial')start={kind};
  else if(kind==='time')start={kind,time:$('machine-time').value,next_day:$('machine-next-day').checked};
  else start=JSON.parse($('machine-anchor').value||'null');
 }
 return {service_date:editor.date,revision:editor.plan.revision,operation,start,target_start:Number($('machine-target').value),boat_id:Number($('machine-boat').value)};
}
async function previewEditor(event){
 event.preventDefault();if(!editor||!mayEdit())return;
 const token=editorGeneration,body=currentOperation(),button=$('machine-editor-submit'),release=beginAction(button,'Verifica…',[button]);
 if(!release)return;
 try{
  if(body.operation!=='remove'&&!body.boat_id)throw Error('Scegli l’imbarcazione.');
  if(body.operation==='add'&&!body.start)throw Error('Scegli la partenza.');
  if(body.operation!=='add'&&!$('machine-target').value)throw Error('Scegli la fascia da modificare.');
  const result=await jsonRequest(planPath(editor.plan.machine)+'/preview',post('POST',body));
  if(token!==editorGeneration||!$('machine-editor-dialog').open)return;
  pending=body;
  const host=$('machine-editor-preview');host.replaceChildren();
  const heading=document.createElement('h3');heading.textContent='Anteprima';host.append(heading);
  const before=result.before.find(b=>b.from<=result.from&&result.from<b.to);
  const after=result.after.find(b=>b.from<=result.from&&result.from<b.to);
  const prior=result.after.find(b=>b.to===result.from);
  for(const label of [prior?'Fino alle '+civilClock(result.from)+': '+bandName(prior)+'.':null,
    (result.from===editor.plan.from?'Da inizio servizio':'Dalle '+civilClock(result.from))+': '+bandName(after)+'.',
    result.to!==editor.plan.to?'Fino alle '+civilClock(result.to)+'. Le fasce successive non cambiano.':null,
    body.operation!=='add'?'Prima della modifica, nella stessa fascia: '+bandName(before)+'.':null].filter(Boolean)){
   const row=document.createElement('p');row.textContent=label;host.append(row);
  }
  host.hidden=false;$('machine-editor-submit').hidden=true;$('machine-editor-confirm').hidden=false;
  const confirm=$('machine-editor-confirm'),removing=body.operation==='remove';
 confirm.classList.toggle('btn-primary',!removing);confirm.classList.toggle('btn-secondary',removing);confirm.classList.toggle('btn-destructive',removing);
 confirm.innerHTML=removing?'<svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-trash"/></svg> Rimuovi':'Salva';
  $('machine-editor-status').textContent='Conferma la modifica, anche per le fasce già trascorse.';
 }catch(error){if(token===editorGeneration){if(error.status===403){closeDetailDialog({navigate:true});await loadMachineAssignments(dateForCurrent()).catch(()=>{});showNotice('Permesso non più disponibile.','warning');return;}$('machine-editor-status').textContent=error.message;
   if(error.status===409)$('machine-editor-reload').hidden=false;
 }}finally{release();}
}
async function saveEditor(){
 if(!editor||!pending||!mayEdit())return;
 const body=pending,machine=editor.plan.machine,date=editor.date,token=editorGeneration,button=$('machine-editor-confirm'),release=beginAction(button,'Salvataggio…',[button]);
 if(!release)return;
 try{
  await jsonRequest(planPath(machine)+'/plan',post('PUT',{...body,confirmed:true}));
  await loadMachineAssignments(date);await refreshTransitAlerts();
  if(token===editorGeneration){closeDetailDialog();showNotice('Assegnazione aggiornata.');}
 }catch(e){if(token===editorGeneration){if(e.status===403){closeDetailDialog({navigate:true});await loadMachineAssignments(date).catch(()=>{});showNotice('Permesso non più disponibile.','warning');return;}$('machine-editor-status').textContent=e.message;if(e.status===409)$('machine-editor-reload').hidden=false;}}finally{release();}
}
let historyCursor=null,historyGeneration=0,historyBusy=false,historyQuery='';
async function loadMachineChanges(more=false){
 if(!may('history')||historyBusy&&more)return;
 const date=toIsoDate($('machine-service-date').value),list=$('machine-changes-list'),button=$('machine-history-more');
 const token=++historyGeneration;historyBusy=true;button.disabled=true;
 $('machine-history-context').textContent='Servizio '+dateLabel(date);
 if(!more){historyCursor=null;historyQuery=$('machine-history-search').value.trim();list.textContent='Caricamento modifiche…';button.hidden=true;}
 const params=new URLSearchParams({date,q:historyQuery});if(more&&historyCursor)params.set('before',String(historyCursor));
 try{const data=await jsonRequest('/api/machine-boats/changes?'+params);
  if(token!==historyGeneration||!$('machine-history-dialog').open)return;if(!more)list.replaceChildren();
  historyCursor=data.nextBefore;button.hidden=!historyCursor;
  if(!data.items?.length){if(!more)list.textContent='Nessuna modifica corrispondente.';return;}
  for(const item of data.items){
   const row=document.createElement('div');row.className='machine-change-entry';
   const title=document.createElement('strong');title.textContent=item.machine_code+' · '+(!item.old_boat&&!item.new_boat&&!item.operation?'Turno confermato operativo':(item.old_boat||'Non assegnata')+' → '+(item.new_boat||'Non assegnata'));
   const detail=document.createElement('small');detail.textContent=(item.source==='copy'?'Copia':'Modifica')+' · '+(item.from_second!=null?(item.from_second===0?'Inizio servizio':civilClock(item.from_second))+'–'+(item.through_second===172800?'Fine servizio':civilClock(item.through_second))+' · ':'')+item.editor_name+' '+item.editor_surname+' · '+formatInstant(item.created_at);
   row.append(title,detail);list.append(row);
  }
 }catch(e){if(token===historyGeneration){if(!more||e.status===403)list.textContent=e.message;else showNotice(e.message,'error');if(e.status===403){button.hidden=true;historyCursor=null;}}}
 finally{if(token===historyGeneration){historyBusy=false;button.disabled=false;}}
}
export function initMachineAssignments(callback){
 onUpdate=callback;setupShiftPickers([['machine-service-date','date'],['machine-time','time']]);
 for(const id of ['machine-operation','machine-target','machine-anchor-kind','machine-anchor','machine-boat','machine-operational-code'])setupChoicePicker(id,{search:id==='machine-boat'});
 $('machine-operational-confirm').addEventListener('click',async()=>{
  const machine=$('machine-operational-code').value,date=toIsoDate($('machine-service-date').value);if(!may('confirm')||!machine||!date)return;
  if(!await askConfirm('Confermi che il turno macchina '+machine+' è operativo il '+dateLabel(date)+' senza corse associate?','Conferma turno'))return;
  if(date!==toIsoDate($('machine-service-date').value))return;
  const done=beginAction($('machine-operational-confirm'),'Salvataggio…');if(!done)return;
  try{await jsonRequest('/api/machine-boats/confirm-operational',post('POST',{service_date:date,machine_code:machine}));await loadMachineAssignments(date);$('machine-operational-add').open=false;}catch(e){showNotice(e.message,'error');}finally{done();}
 });
 $('machine-editor-cancel').addEventListener('click',()=>closeDetailDialog());
 $('machine-service-date').value=formatDate(veniceClock().date);
 $('machine-service-date').addEventListener('change',()=>loadMachineAssignments().catch(e=>{$('machine-assignments-status').textContent=e.message;$('machine-assignments-list').replaceChildren();}));
 $('machine-assignments-list').addEventListener('click',e=>{const b=e.target.closest('button[data-machine-plan]');if(b)void openEditor(b);});
 $('machine-editor-dialog').addEventListener('detailclosed',()=>{closeChoicePickers();editorGeneration++;editor=null;pending=null;});
 $('machine-changes-details').addEventListener('click',()=>{if(may('history')&&openDetailDialog('machine-history-dialog',$('machine-changes-details'))){$('machine-history-search').value='';void loadMachineChanges();}});
 $('machine-history-search-action').addEventListener('click',()=>void loadMachineChanges());
 $('machine-history-search').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void loadMachineChanges();}});
 $('machine-history-more').addEventListener('click',()=>void loadMachineChanges(true));
 $('machine-history-dialog').addEventListener('detailclosed',()=>{++historyGeneration;historyBusy=false;historyCursor=null;$('machine-changes-list').replaceChildren();});
 $('machine-operation').addEventListener('change',updateEditorFields);
 $('machine-anchor-kind').addEventListener('change',updateEditorFields);
 $('machine-target').addEventListener('change',updateEditorFields);
 for(const id of ['machine-boat','machine-anchor','machine-time','machine-next-day'])$(id).addEventListener('change',()=>{pending=null;$('machine-editor-preview').hidden=true;$('machine-editor-confirm').hidden=true;$('machine-editor-submit').hidden=false;});
 $('machine-assignments-form').addEventListener('submit',previewEditor);
 $('machine-editor-confirm').addEventListener('click',saveEditor);
 $('machine-editor-reload').addEventListener('click',async()=>{if(!editor)return;try{editor.plan=await jsonRequest(planPath(editor.plan.machine)+'/plan?date='+encodeURIComponent(editor.date));$('machine-editor-reload').hidden=true;paintEditor();}catch(e){$('machine-editor-status').textContent=e.message;}});
  $('machine-copy-previous').addEventListener('click', async () => {
    if (!may('copy')) return;
    const button = $('machine-copy-previous');
    const date = toIsoDate($('machine-service-date').value);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || button.disabled) return;
    const previewResponse = await fetch(
      '/api/machine-boats/copy-previous?date=' + encodeURIComponent(date),
      { cache: 'no-store' }
    ).catch(() => null);
    if (!previewResponse) {
      showNotice('Impossibile verificare le assegnazioni del giorno precedente.', 'error');
      return;
    }
    const preview = await previewResponse.json().catch(() => ({}));
    if (!previewResponse.ok) {
      showNotice(preview.error || 'Anteprima non disponibile.', 'error');
      return;
    }
    if (!preview.eligibleCount) {
      const message = preview.previousCount === 0
        ? 'Non ci sono assegnazioni da ripetere nel giorno precedente.'
        : 'Nessuna assegnazione da copiare: turni assenti nel servizio scelto o già compilati.';
      showNotice(message, 'warning');
      return;
    }
    const explanation =
      `Copiare ${preview.eligibleCount} assegnazioni da ${dateLabel(preview.previousDate)} a ${dateLabel(date)}?\n` +
      `Le ${preview.preservedCount} assegnazioni già presenti non saranno modificate.\n` +
      `Turni non presenti nel giorno scelto: ${preview.unmatchedCount}.\n` +
      `Turni senza barca iniziale: ${preview.lateOnlyCount||0}.\n` +
      `Copie previste: ${preview.items.map(i=>i.machine_code+' '+i.nome).join(', ')}.\n` +
      'Potrai modificare ogni assegnazione dopo la copia.';
    if (!await askConfirm(explanation, 'Copia assegnazioni')) return;
    // Il giorno potrebbe essere cambiato mentre era aperta la conferma.
    if (date !== toIsoDate($('machine-service-date').value)) {
      showNotice('La data è cambiata: ripeti l’operazione per il giorno selezionato.', 'warning');
      return;
    }
    const finish = beginAction(button, 'Copia in corso…', [button]);
    if (!finish) return;
    let saved = false;
    try {
      const response = await fetch('/api/machine-boats/copy-previous', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service_date: date, revision:preview.revision })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Copia non riuscita.');
      saved = true;
      await loadMachineAssignments(date);
      await refreshTransitAlerts();
      const message = result.copied
        ? `Copiate ${result.copied} assegnazioni. Puoi modificarle singolarmente.`
        : 'Le assegnazioni risultano già presenti: nessun dato sovrascritto.';
      showNotice(message, 'success');
    } catch (error) {
      showNotice(saved
        ? 'Copia completata. Aggiornamento della schermata temporaneamente non disponibile.'
        : error.message, saved ? 'warning' : 'error');
    } finally { finish(); }
  });
  loadMachineAssignments().catch(error=>{$('machine-assignments-status').textContent=error.message;});
  refreshTransitAlerts();
}

export function refreshAssignmentsIfNeeded(force=false) {
  if (force||Date.now() - loadedAt > 180_000) loadMachineAssignments().catch(() => {});
}
