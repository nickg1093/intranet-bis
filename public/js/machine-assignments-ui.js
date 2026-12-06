import {crewCodesHTML} from './crew-ui.js?v=4';
import { formatInstant } from './date-format.js';
import { signalIcon } from './transit-table.js';
import { operationalLineState } from './operational-summary.js?v=2';
import { formatDate, setupShiftPickers, toIsoDate } from './shift-pickers.js';
import { veniceClock,secondsForService } from './schedule-motion.js?v=3';
import { transitAlertCopy } from './transit-alert-copy.js';
import { askConfirm, showNotice, beginAction } from './ui-feedback.js';
import {openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';
import {bandClock,bandName} from './machine-boat-display.js';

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
export const getTripAlerts = (date, tripId) => tripAlerts.filter(item => item.serviceDate === date && item.tripId === tripId);

function renderAssignments(data) {
  current=data;loadedAt=Date.now();
  const plans=data.plans||[];
  $('machine-assignments-status').textContent=plans.filter(p=>p.hasAssignments).length+' turni con barca assegnata · '+dateLabel(data.serviceDate);
  $('machine-assignments-list').innerHTML=plans.map(p=>{
    const assigned=p.bands.filter(b=>b.nome&&b.verified),changes=assigned.slice(1).filter((b,i)=>b.boat_id!==assigned[i].boat_id).length;
    const c=veniceClock(),now=secondsForService(data.serviceDate,c);
    const active=now===null?null:p.bands.find(b=>b.from<=now&&now<b.to);
    const summary=active?'Barca prevista adesso: '+bandName(active):p.bands.length?p.bands.map(b=>bandName(b)).join(' → '):'Barca non assegnata';
    const action=role==='admin'?(p.hasAssignments?'Modifica':'Assegna'):'Dettagli';
    return '<div class="machine-assignment-row"><strong>'+esc(p.machine)+'</strong><span>'+ esc(summary)+'</span><small>'+esc(changes?changes+' '+(changes===1?'cambio barca':'cambi barca'):'')+(p.warnings.length?' · Da verificare':'')+'</small><button type="button" class="btn btn-secondary" data-machine-plan="'+esc(p.machine)+'" data-reading-key="machine-'+esc(p.machine)+'" aria-label="'+esc(action+' '+p.machine)+'">'+action+'</button></div>';
  }).join('')||'<p class="muted">Nessun turno macchina previsto per questa data.</p>';
  onUpdate(data);
}
export async function loadMachineAssignments(date = toIsoDate($('machine-service-date').value)) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
  const response = await fetch(`/api/machine-boats?date=${encodeURIComponent(date)}`, { cache: 'no-store' });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'Assegnazioni non disponibili.');
  if (toIsoDate($('machine-service-date').value) === date) renderAssignments(data);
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
    for(const code of ['B','A']){
      const state=operationalLineState(data.byLine?.[code]);
      const row=document.createElement('span');row.className='home-line-status';
      const label=document.createElement('strong');label.className='home-line-name';label.textContent=lineLabel(code);
      const value=document.createElement('span');value.className='home-line-result';value.textContent=state.title;
      const explanation=document.createElement('small');explanation.textContent=state.detail;
      row.append(label,signalIcon(state,lineLabel(code)+': '+state.title),value,explanation);home.append(row);
    }
    $('home-transit-detail').textContent=data.updated_at?'Valutazione '+clock(data.updated_at):'Ora della valutazione non disponibile';
    $('home-transit-detail').title='Controllo applicativo, non ora della misura di marea';
    const notes = [];
    const lineStates=['B','A'].map(code=>operationalLineState(data.byLine?.[code]));
    const emptyState=lineStates.some(s=>s.title==='Valutazione incompleta'||s.title==='Verifiche necessarie')?'Valutazione incompleta: verifica i dati indicati sopra.':lineStates.every(s=>s.title==='Nessun transito previsto')?'Nessun transito previsto nelle prossime 3 ore.':'Nessuna criticità rilevata nei transiti valutati delle prossime 3 ore.';
    if (data.unassigned) notes.push(`<p class="schedule-alert-note">Turni macchina non assegnati: ${esc(data.unassignedMachines?.join(', ') || data.unassigned)}. Il transito non è valutabile.</p>`);
    if (data.unresolved) notes.push(`<p class="schedule-alert-note">${data.unresolved} corse hanno una macchina non determinabile dagli orari e dai turni: verifica il prospetto prima di valutare i transiti.</p>`);
    if (!data.forecast_available) notes.push('<p class="schedule-alert-note">Previsione marea non disponibile: gli orari futuri richiedono una verifica diretta.</p>');
    const byDate = new Map();
    for (const item of data.items) byDate.set(item.serviceDate, [...(byDate.get(item.serviceDate) || []), item]);
    panel.innerHTML = notes.join('') + (data.items.length ? [...byDate].map(([date, items]) =>
      `<section class="schedule-alert-day"><h4>${esc(dateLabel(date))}</h4><div class="schedule-alert-list">${items.map(item => {
        const clickable = item.kind === 'corsa' && item.tripId;
        const copy = transitAlertCopy(item);
        return `<div class="schedule-alert-entry"><${clickable ? 'button' : 'article'} class="schedule-alert-item" data-alert="${item.status}" data-kind="${item.kind}"${clickable ? ` type="button" data-trip="${esc(item.tripId)}" data-service-date="${esc(item.serviceDate)}" aria-label="Apri sulla mappa la corsa ${esc(item.machine)} a ${esc(item.location)}"` : ''}><div class="schedule-alert-head"><strong>${clock(item.from)}–${clock(item.to)} · ${esc(item.location)}</strong><span class="schedule-alert-state"><svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#${item.status==='unknown'?'i-help':'i-alert'}"/></svg>${item.status === 'replacement' ? 'Altra unità' : item.status === 'blocked' ? 'Oltre soglia' : item.threshold == null ? 'Soglia assente' : 'Da verificare'}</span></div><span>${esc(item.boat)} · ${esc(lineLabel(item.line))}</span><small>${esc(item.machine)}${!clickable&&item.personnel ? ` · Personale ${esc(item.personnel)}` : ''}</small><div class="schedule-alert-meta"><span class="schedule-alert-kind">${item.kind === 'vuoto_stimato' ? 'A vuoto' : 'Corsa'}</span><span>${esc(item.direction)}</span><small>${item.threshold != null ? `Soglia ${item.threshold} cm` : 'Soglia da inserire nel CSV'}</small></div><small class="schedule-alert-instruction">${esc(copy.short)}. ${esc(copy.detail)}</small>${clickable ? '<span class="schedule-alert-open">Apri sulla mappa →</span>' : ''}</${clickable ? 'button' : 'article'}>${clickable&&item.personnel?'<div class="crew-code-line">Personale '+crewCodesHTML(item.personnel.split(' / '),item.serviceDate,item.tripId)+'</div>':''}</div>`;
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
  $('machine-copy-previous').hidden=role!=='admin';
  $('machine-changes-details').hidden=role!=='admin';
  if(current)renderAssignments(current);
}
let editor=null,editorGeneration=0,pending=null;
const planPath=machine=>'/api/machine-boats/'+encodeURIComponent(machine);
async function jsonRequest(url,options={}){
 const response=await fetch(url,{cache:'no-store',...options}),data=await response.json();
 if(!response.ok){const error=Error(data.error||'Operazione non disponibile.');error.options=data.options;error.status=response.status;throw error;}
 return data;
}
const post=(method,body)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
function bandText(b){return bandClock(b.from)+'–'+bandClock(b.to)+' · '+bandName(b);}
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
 const select=$('machine-anchor'),departuresOnly=items.every(o=>o.kind==='departure')&&$('machine-anchor-kind').value==='departure';
 const count=items.length;
 $('machine-anchor-label').textContent=departuresOnly?'Partenza dal capolinea':'Partenza o fermata';
 $('machine-anchor-count').textContent=departuresOnly?(count+' '+(count===1?'partenza programmata':'partenze programmate')+' · intero servizio'):(count+' riferimenti programmati');
 select.replaceChildren(new Option(departuresOnly?'Scegli una partenza':'Scegli una partenza o fermata',''));
 const fromVenice=o=>/ferrovia|maria del giglio|giudecca|san marco|rialto|zattere|fondamente nove|madonna dell.orto/i.test(o.origin||'');
 const ordered=items.slice().sort((a,b)=>Number(fromVenice(b))-Number(fromVenice(a))||a.second-b.second||a.trip_id.localeCompare(b.trip_id));
 for(const [label,group] of [['Da Venezia',ordered.filter(fromVenice)],['Altre partenze',ordered.filter(o=>!fromVenice(o))]]){
  if(!group.length)continue;
  const optgroup=document.createElement('optgroup');optgroup.label=label;
  for(const o of group){
   const time=bandClock(o.second%86400)+(o.second>=86400?' (+1 giorno)':'');
   const text=o.kind==='departure'?time+' · '+lineLabel(o.route)+' · '+o.origin+' → '+o.destination:time+' · '+o.stop_name+' · '+lineLabel(o.route)+' · '+o.origin+' → '+o.destination;
   optgroup.append(new Option(text,JSON.stringify({kind:o.kind,trip_id:o.trip_id,stop_sequence:o.stop_sequence})));
  }
  select.append(optgroup);
 }
 updateAnchorPreview();
}
function updateAnchorPreview(){const selected=$('machine-anchor').selectedOptions[0];$('machine-anchor-preview').textContent=selected?.value?selected.textContent:'';}
function paintEditor(){
 const {plan}=editor,admin=role==='admin';
 $('machine-editor-reload').hidden=true;
 $('machine-editor-title').textContent='Turno macchina '+plan.machine;
 $('machine-editor-context').textContent='Servizio '+dateLabel(editor.date);
 paintBands($('machine-editor-bands'),plan.bands);
 $('machine-editor-warning').textContent=plan.warnings.map(w=>w.time+' · '+w.message).join(' ');
 $('machine-assignments-form').hidden=!admin||plan.ambiguous;
 $('machine-operation').replaceChildren(new Option(plan.hasAssignments?'Aggiungi cambio barca':'Assegna barca','add'),new Option('Correggi assegnazione','correct'),new Option('Rimuovi assegnazione','remove'));
 $('machine-target').replaceChildren(...plan.bands.filter(b=>b.recorded||b.from===plan.from).map(b=>new Option(bandText(b),String(b.from))));
 $('machine-boat').replaceChildren(new Option('Scegli la barca',''),...current.boats.map(b=>new Option(b.nome,String(b.id))));
 $('machine-anchor-kind').value=plan.hasAssignments?'departure':'initial';
 // Keep the entire service's departure list available even for a first assignment.
 $('machine-departures-count').textContent=(plan.options||[]).filter(o=>o.kind==='departure').length+' partenze programmate disponibili';
 $('machine-time').value='';$('machine-next-day').checked=false;
 pending=null;$('machine-editor-preview').hidden=true;$('machine-editor-confirm').hidden=true;$('machine-editor-submit').hidden=false;
 $('machine-editor-status').textContent='';
 updateEditorFields();
}
function updateEditorFields(){
 if(!editor)return;
 const op=$('machine-operation').value,kind=$('machine-anchor-kind').value;
 $('machine-target-field').hidden=op==='add';$('machine-anchor-fields').hidden=op!=='add';
 $('machine-anchor-field').hidden=op!=='add'||!['departure','stop'].includes(kind);
 $('machine-time-fields').hidden=op!=='add'||kind!=='time';
 $('machine-boat-field').hidden=op==='remove';$('machine-boat').required=op!=='remove';
 $('machine-anchor').required=op==='add'&&['departure','stop'].includes(kind);
 $('machine-target').required=op!=='add';
 $('machine-time').required=op==='add'&&kind==='time';
 if(['departure','stop'].includes(kind))selectOptions((editor.plan.options||[]).filter(o=>o.kind===kind));
 if(op==='correct'){$('machine-boat').value=String(editor.plan.bands.find(b=>b.from===Number($('machine-target').value))?.boat_id||'');}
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
 event.preventDefault();if(!editor||role!=='admin')return;
 const token=editorGeneration,body=currentOperation(),button=$('machine-editor-submit'),release=beginAction(button,'Verifica…',[button]);
 if(!release)return;
 try{
  const result=await jsonRequest(planPath(editor.plan.machine)+'/preview',post('POST',body));
  if(token!==editorGeneration||!$('machine-editor-dialog').open)return;
  pending=body;
  const host=$('machine-editor-preview');host.replaceChildren();
  const heading=document.createElement('h3');heading.textContent='Anteprima · '+bandClock(result.from)+'–'+bandClock(result.to);host.append(heading);
  for(const [label,bands] of [['Prima',result.before],['Dopo',result.after]]){
   const h=document.createElement('h4');h.textContent=label;host.append(h);
   const detail=document.createElement('div');paintBands(detail,bands);host.append(detail);
  }
  host.hidden=false;$('machine-editor-submit').hidden=true;$('machine-editor-confirm').hidden=false;
  $('machine-editor-status').textContent='Conferma solo se le fasce corrispondono alla modifica desiderata.';
 }catch(error){if(token===editorGeneration){$('machine-editor-status').textContent=error.message;
   if(error.options?.length){$('machine-anchor-kind').value='stop';updateEditorFields();selectOptions(error.options);$('machine-anchor').focus();}
   if(error.status===409)$('machine-editor-reload').hidden=false;
 }}finally{release();}
}
async function saveEditor(){
 if(!editor||!pending||role!=='admin')return;
 const body=pending,machine=editor.plan.machine,date=editor.date,token=editorGeneration,button=$('machine-editor-confirm'),release=beginAction(button,'Salvataggio…',[button]);
 if(!release)return;
 try{
  await jsonRequest(planPath(machine)+'/plan',post('PUT',body));
  await loadMachineAssignments(date);await refreshTransitAlerts();
  if(token===editorGeneration){closeDetailDialog();showNotice('Assegnazione aggiornata.');}
 }catch(e){if(token===editorGeneration){$('machine-editor-status').textContent=e.message;if(e.status===409)$('machine-editor-reload').hidden=false;}}finally{release();}
}
async function loadMachineChanges(){
 if(role!=='admin')return;
 const date=toIsoDate($('machine-service-date').value),list=$('machine-changes-list');
 $('machine-history-context').textContent='Servizio '+dateLabel(date);
 list.textContent='Caricamento modifiche…';
 try{const data=await jsonRequest('/api/machine-boats/changes?date='+encodeURIComponent(date));
  if(!$('machine-history-dialog').open)return;list.replaceChildren();
  if(!data.items?.length){list.textContent='Nessuna modifica registrata per questa data.';return;}
  for(const item of data.items){
   const row=document.createElement('div');row.className='machine-change-entry';
   const title=document.createElement('strong');title.textContent=item.machine_code+' · '+(item.old_boat||'Non assegnata')+' → '+(item.new_boat||'Non assegnata');
   const detail=document.createElement('small');detail.textContent=(item.source==='copy'?'Copia':'Modifica')+' · '+(item.from_second!=null?bandClock(item.from_second)+'–'+bandClock(item.through_second)+' · ':'')+item.editor_name+' '+item.editor_surname+' · '+formatInstant(item.created_at);
   row.append(title,detail);list.append(row);
  }
 }catch(e){list.textContent=e.message;}
}
export function initMachineAssignments(callback){
 onUpdate=callback;setupShiftPickers([['machine-service-date','date'],['machine-time','time']]);
 $('machine-service-date').value=formatDate(veniceClock().date);
 $('machine-service-date').addEventListener('change',()=>loadMachineAssignments().catch(e=>{$('machine-assignments-status').textContent=e.message;$('machine-assignments-list').replaceChildren();}));
 $('machine-assignments-list').addEventListener('click',e=>{const b=e.target.closest('button[data-machine-plan]');if(b)void openEditor(b);});
 $('machine-editor-dialog').addEventListener('detailclosed',()=>{editorGeneration++;editor=null;pending=null;});
 $('machine-changes-details').addEventListener('click',()=>{if(role==='admin'&&openDetailDialog('machine-history-dialog',$('machine-changes-details')))void loadMachineChanges();});
 $('machine-operation').addEventListener('change',updateEditorFields);
 $('machine-anchor-kind').addEventListener('change',updateEditorFields);
 $('machine-target').addEventListener('change',updateEditorFields);
 $('machine-anchor').addEventListener('change',updateAnchorPreview);
 for(const id of ['machine-boat','machine-anchor','machine-time','machine-next-day'])$(id).addEventListener('change',()=>{pending=null;$('machine-editor-preview').hidden=true;$('machine-editor-confirm').hidden=true;$('machine-editor-submit').hidden=false;});
 $('machine-assignments-form').addEventListener('submit',previewEditor);
 $('machine-editor-confirm').addEventListener('click',saveEditor);
 $('machine-editor-reload').addEventListener('click',async()=>{if(!editor)return;try{editor.plan=await jsonRequest(planPath(editor.plan.machine)+'/plan?date='+encodeURIComponent(editor.date));$('machine-editor-reload').hidden=true;paintEditor();}catch(e){$('machine-editor-status').textContent=e.message;}});
  $('machine-copy-previous').addEventListener('click', async () => {
    if (role !== 'admin') return;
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

export function refreshAssignmentsIfNeeded() {
  if (Date.now() - loadedAt > 180_000) loadMachineAssignments().catch(() => {});
}
