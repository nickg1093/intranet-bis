import {setupShiftPickers,formatDate,toIsoDate} from './shift-pickers.js?v=5';
import {setupChoicePicker,syncChoicePicker} from './choice-picker.js?v=7';
import {crewCodesHTML} from './crew-ui.js?v=5';
import { withLoading } from './ui-feedback.js';
import { formatCivilDate } from './date-format.js';
import { hhmm, routeStyle, secondsForService, secondsOf, veniceClock } from './schedule-motion.js';
import {departureScope,departureMatches,departureRows} from './schedule-departures.js';
import { getTripAlerts, initMachineAssignments, refreshAssignmentsIfNeeded, refreshTransitAlerts } from './machine-assignments-ui.js?v=20';
import { transitAlertCopy } from './transit-alert-copy.js';
import {boatAt} from './machine-boat-display.js';
import {mountTripDetail} from './schedule-trip-detail.js?v=3';
import {openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';

const $ = id => document.getElementById(id);
const formatFeedDate = value => /^\d{8}$/.test(value || '') ? `${value.slice(6, 8)}/${value.slice(4, 6)}/${value.slice(0, 4)}` : '—';
const previousDate = date => new Date(Date.parse(`${date}T12:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const tabs = ['transit', 'map', 'list', 'assignments'];
let manualDate='',scheduleRequest=0;
let schedule = null, loadedAt = 0, assignmentsLoadedAt = 0, active = false, tab = 'transit', visibleCount = 35, showAllTrips = false;
let mapModule = null, mapLoading = null;
let stopNames = [];
let tripNavigation=null,tripSerial=0,listDetail=null;
const tripHistoryKey='aliScheduleTrip';
function rememberTripNavigation(origin=null){
 if(tripNavigation)return;
 tripNavigation={origin,token:'trip-'+(++tripSerial),url:location.href};
 history.pushState({...history.state,[tripHistoryKey]:tripNavigation.token},'',location.href);
}
function releaseTripNavigation(){if(!tripNavigation)return false;const entry=tripNavigation;entry.origin=null;mapModule?.closeRail();if(history.state?.[tripHistoryKey]===entry.token)history.back();else tripNavigation=null;return true;}
export function handleScheduleBack(){if(!active||tab!=='map')return false;if(tripNavigation&&history.state?.[tripHistoryKey]===tripNavigation.token){history.back();return true;}if(!$('schedule-rail').hidden){mapModule?.closeRail();$('schedule-tab-map').focus({preventScroll:true});return true;}return false;}
function restoreTripNavigation(event){
 const entry=tripNavigation;if(!entry||event.state?.[tripHistoryKey]===entry.token)return;
 tripNavigation=null;mapModule?.closeRail();if(location.href!==entry.url)return;
 event.stopImmediatePropagation();
 if(entry.origin){const {tab:previous,trip,scroll,origin}=entry.origin;void selectTab(previous).then(()=>{requestAnimationFrame(()=>{const target=origin?.isConnected&&origin.getClientRects().length?origin:[...document.querySelectorAll(previous==='list'?'#gtfs-list button[data-trip]':'#schedule-transit-alerts button[data-trip]')].find(n=>n.dataset.trip===trip);target?.focus({preventScroll:true});window.scrollTo({top:scroll,behavior:'instant'});});});}
 else if(tab==='map')$('schedule-tab-map')?.focus({preventScroll:true});
}

const routeOf = trip => schedule?.routes.find(route => route.id === trip.routeId) || {};
const lineValue = () => $('gtfs-line-filter').value;
const machineValue = () => $('gtfs-machine-filter').value;
const dutyValue = () => $('gtfs-duty-filter').value;
const mapFilters=()=>({line:lineValue(),machine:machineValue(),duty:dutyValue()});
function updateMapFilters(){mapModule?.setMapFilters(mapFilters());renderActiveFilters();}
const filterFields=[['gtfs-line-filter','Linea'],['gtfs-machine-filter','Macchina'],['gtfs-duty-filter','Personale']];
function renderActiveFilters(){
 const host=$('gtfs-active-filters'),count=$('gtfs-filter-count');
 const selected=filterFields.map(([id,label])=>({id,label,value:$(id).value,text:$(id).selectedOptions[0]?.textContent})).filter(f=>f.value);
 count.textContent=String(selected.length);count.hidden=!selected.length;
 $('gtfs-filter-toggle').setAttribute('aria-label',selected.length?'Filtri, '+selected.length+' attivi':'Filtri');
 const markup=selected.map(f=>'<button type="button" class="shift-control" data-clear-filter="'+f.id+'" aria-label="Rimuovi filtro '+esc(f.label+' '+f.text)+'"><span>'+esc(f.label+': '+f.text)+'</span><svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg></button>').join('');
 if(host.dataset.markup!==markup){host.innerHTML=markup;host.dataset.markup=markup;}
 host.hidden=!selected.length;
}
const terminalKey = stop => /ferrovia/i.test(stop?.name || '') ? 'ferrovia'
  : /aeroporto/i.test(stop?.name || '') ? 'aeroporto' : stop?.stopId || stop?.name || '';
function machineHistory(trips) {
  const ordered = [...trips].sort((a, b) => a.departureTime.localeCompare(b.departureTime));
  const rows = [], gaps = [];
  for (const trip of ordered) {
    const previous = rows.at(-1)?.trip;
    if (previous) {
      const end = previous.terminus || previous.stops.at(-1), start = trip.stops[0];
      if (end&&start&&terminalKey(end) !== terminalKey(start)) {
        const gap = { from: end, to: start };
        gaps.push(gap);
        rows.push({ gap });
      }
    }
    rows.push({ trip });
  }
  return { rows, gaps };
}
const tripButton = (trip, time = trip.departureTime, description = '') => {
  const route = routeOf(trip);
  const tronchetto = getTripAlerts(schedule?.serviceDate, trip.id,schedule?.feedId,schedule?.dataRevision).find(item => item.location === 'Tronchetto');
  const warning = tronchetto ? `<small class="schedule-trip-warning">${esc(transitAlertCopy(tronchetto).short)}</small>` : '';
  return `<div class="schedule-trip-entry"><button class="schedule-trip-row" type="button" data-trip="${esc(trip.id)}" aria-label="Apri corsa ${esc(route.shortName || trip.routeId)}, macchina ${esc(trip.machineShift || 'non associata')}, ${esc(trip.origin)} verso ${esc(trip.destination)}${tronchetto ? `; ${esc(transitAlertCopy(tronchetto).short)}` : ''}">
    <span class="gtfs-route-badge" style="${routeStyle(route)}">${esc(route.shortName || trip.routeId)}</span>
    <span class="schedule-machine-badge">${esc(trip.machineShift || '—')}</span>
    <span class="schedule-trip-copy"><strong>${esc(description || `${trip.origin} → ${trip.destination}`)}</strong><small>${esc(boatAt(trip.boatBands,time,{arrival:true}))} · programmato</small>${warning}</span>
    <time>${esc(hhmm(time))}</time></button><div class="schedule-duty-label crew-code-line">${trip.duties?.some(d=>d.status==='cambio_da_verificare')?'Cambio da verificare: ':'Personale '}${crewCodesHTML((trip.duties||[]).map(d=>d.code),schedule.serviceDate,trip.id,trip)}</div></div>`;
};

function updateStopNames() {
  const trips = schedule?.trips.filter(trip => (!lineValue() || trip.routeId === lineValue()) &&
    (!machineValue() || trip.machineShift === machineValue()) &&
    (!dutyValue() || trip.duties?.some(duty => duty.code === dutyValue()))) || [];
  stopNames = [...new Set(trips.flatMap(trip => [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])].map(stop => stop.name)))].sort((a, b) => a.localeCompare(b, 'it'));
}

function refreshLineFilters() {
  if (!schedule?.available) return;
  const scoped = schedule.trips;
  for (const [id, values, label] of [
    ['gtfs-machine-filter', scoped.map(trip => trip.machineShift), 'Tutte le macchine'],
    ['gtfs-duty-filter', scoped.flatMap(trip => (trip.duties || []).map(duty => duty.code)), 'Tutto il personale']
  ]) {
    const select = $(id), previous = select.value;
    const codes = [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'it'));
    select.innerHTML = `<option value="">${label}</option>` + codes.map(code => `<option value="${esc(code)}">${esc(code)}</option>`).join('');
    if(previous&&!codes.includes(previous))select.append(new Option(previous,previous));
    if(previous)select.value=previous;
    syncChoicePicker(id);
  }
}

function applyAssignments(data) {
  mapModule?.updateBoatAssignments(data.serviceDate,data.tripAssignments||{},data.feedId,data.dataRevision);
  if (!schedule?.available || data.serviceDate !== schedule.serviceDate||schedule.feedId&&data.feedId!==schedule.feedId||schedule.dataRevision&&data.dataRevision!==schedule.dataRevision) return;
  for (const trip of schedule.trips) trip.boatBands=data.tripAssignments?.[trip.id]||[];
  if(listDetail)listDetail.update();
  renderList();
}
async function refreshCurrentAssignments() {
  if (!schedule?.available) return;
  const response = await fetch(`/api/machine-boats?date=${encodeURIComponent(schedule.serviceDate)}&compact=1`, { cache: 'no-store' });
  if (!response.ok) return;
  const data = await response.json();
  if (data.serviceDate !== schedule.serviceDate) return;
  if(schedule.feedId&&data.feedId!==schedule.feedId||schedule.dataRevision&&data.dataRevision!==schedule.dataRevision){loadedAt=0;return;}
  applyAssignments(data);
  assignmentsLoadedAt = Date.now();
}

function closeStopSuggestions() {
  $('gtfs-stop-suggestions').hidden = true;
  $('gtfs-stop-filter').setAttribute('aria-expanded', 'false');$('gtfs-stop-filter-trigger').setAttribute('aria-expanded','false');
}

function renderStopSuggestions(all=false) {
  const input = $('gtfs-stop-filter'), list = $('gtfs-stop-suggestions');
  const query = input.value.trim().toLocaleLowerCase('it');
  const matches = query ? stopNames.filter(name => name.toLocaleLowerCase('it').includes(query)).slice(0, 10) : all?stopNames:[];
  list.innerHTML = matches.length ? matches.map(name => `<button type="button" role="option" data-stop-name="${esc(name)}" aria-selected="${name.toLocaleLowerCase('it') === query}"><span>${esc(name)}</span></button>`).join('')
    : `<p class="muted">${query ? 'Nessuna fermata trovata.' : 'Scrivi il nome della fermata per cercare.'}</p>`;
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');$('gtfs-stop-filter-trigger').setAttribute('aria-expanded','true');
}

let lastListMarkup=null;
function setListMarkup(markup){
 const list=$('gtfs-list');if(lastListMarkup===markup&&list.childElementCount)return;
 lastListMarkup=markup;list.innerHTML=markup;
}
function renderList(){
 if($('schedule-trip-dialog').open||!schedule?.available)return;
 const list=$('gtfs-list'),focus=document.activeElement,entry=focus?.closest?.('.schedule-trip-entry');
 const row=entry?.querySelector('button.schedule-trip-row'),rows=[...list.querySelectorAll('button.schedule-trip-row')];
 const rowKey=button=>JSON.stringify([button.dataset.trip,button.querySelector('time')?.textContent,button.querySelector('.schedule-trip-copy strong')?.textContent]);
 const key=row&&list.contains(row)?rowKey(row):null,index=rows.indexOf(row),crewKey=focus?.dataset?.crewKey,x=window.scrollX,y=window.scrollY;
 renderListContent();
 if(key&&!focus.isConnected){
  const nextRows=[...list.querySelectorAll('button.schedule-trip-row')],next=nextRows.find(button=>rowKey(button)===key)||nextRows[Math.min(index,nextRows.length-1)];
  const crew=crewKey&&next?[...next.closest('.schedule-trip-entry').querySelectorAll('[data-crew-key]')].find(n=>n.dataset.crewKey===crewKey):null;
  (crew||next||$('gtfs-scope').querySelector('[aria-pressed=true]'))?.focus({preventScroll:true});
 }
 if(window.scrollX!==x||window.scrollY!==y)window.scrollTo({left:x,top:y,behavior:'instant'});
}
function renderListContent(){
 const line=lineValue(),machine=machineValue(),duty=dutyValue(),query=$('gtfs-stop-filter').value.trim().toLocaleLowerCase('it');
 const scope=departureScope(schedule.trips,schedule.serviceDate,veniceClock(),showAllTrips);
 const filtered=departureMatches(schedule.trips,{line,machine,duty});
 const rows=departureRows(filtered,{now:scope.now,machine,duty,query});
 for(const button of $('gtfs-scope').querySelectorAll('button[data-scope]')){
  const selected=(button.dataset.scope==='all')===showAllTrips;button.setAttribute('aria-pressed',String(selected));button.querySelector('.ic').style.visibility=selected?'visible':'hidden';
 }
 const note=$('gtfs-scope-note'),uncertain=duty&&filtered.some(t=>t.duties?.some(d=>d.code===duty&&d.status==='cambio_da_verificare'));
 note.textContent=(!scope.applicable&&!showAllTrips?'«Da ora» non applicabile alla data scelta: intero servizio.':'')+(uncertain&&scope.now!=null?' Cambi da verificare: consulta Tutte per le associazioni senza presenza determinabile.':'');
 note.hidden=!note.textContent.trim();
 const unit=query?(rows.length===1?'transito':'transiti'):duty?(rows.length===1?'tratto':'tratti'):(rows.length===1?'corsa':'corse');
 $('gtfs-list-status').textContent=rows.length+' '+unit;
 const groups=new Map();
 for(const row of rows){if(!groups.has(row.group))groups.set(row.group,[]);groups.get(row.group).push(row);}
 const order=(machine||duty)&&!query?(scope.all?['all']:['current','next']):[...groups.keys()].sort((a,b)=>a.localeCompare(b,'it'));
 const maxPerGroup=Math.max(1,Math.ceil(visibleCount/Math.max(1,groups.size)));
 const formatRow=row=>tripButton(row.trip,row.time,row.stop?(row.stop.timeType==='arrivo'?'Arrivo al capolinea':'Partenza · '+row.stop.name):row.segment?(row.segment.uncertain?'Tratto da verificare':row.segment.from+' → '+row.segment.to):machine?undefined:'Da '+row.trip.origin);
 const content=order.filter(k=>groups.has(k)).map(k=>{
  const group=groups.get(k),shown=group.slice(0,maxPerGroup);
  let title=query?k.split('\u0000').join(' verso '):machine||duty?({current:'In corso',next:'Prossime',all:'Intero servizio'})[k]:'Per '+k;
  let markup=shown.map(formatRow).join('');
  if(machine&&!duty&&!query){
   markup=machineHistory(shown.map(r=>r.trip)).rows.map(r=>r.trip?tripButton(r.trip):'<div class="schedule-transfer-gap"><strong>Collegamento non dichiarato</strong><span>'+esc(r.gap.from.name)+' '+esc(hhmm(r.gap.from.time))+' → '+esc(r.gap.to.name)+' '+esc(hhmm(r.gap.to.time))+'</span><small>Intervallo possibile, non una corsa programmata</small></div>').join('');
  }
  return '<section class="schedule-destination"><div class="schedule-destination-head"><h3>'+esc(title)+'</h3></div><div class="schedule-destination-rows">'+markup+'</div></section>';
 }).join('');
 setListMarkup(content||'<p class="muted">Nessun risultato per i filtri e l’intervallo selezionati.</p>');
 $('gtfs-more').hidden=[...groups.values()].every(g=>g.length<=maxPerGroup);
}

async function loadSchedule() {
  const request=++scheduleRequest,clock=veniceClock();
  let date=manualDate||clock.date;
  const response=await fetch('/api/gtfs/departures?date='+encodeURIComponent(date),{cache:'no-store'});
  if(!response.ok)throw Error('GTFS HTTP '+response.status);
  let data=await response.json();
  if(!manualDate&&clock.seconds<3*3600){
   const earlier=await fetch('/api/gtfs/departures?date='+previousDate(clock.date),{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);
   const second=earlier&&secondsForService(earlier.serviceDate,clock);
   if(earlier?.available&&(!data.dataRevision||earlier.dataRevision===data.dataRevision)&&earlier.trips.some(t=>(secondsOf(t.terminus?.time||t.departureTime)??-1)>second)){data=earlier;date=earlier.serviceDate;}
  }
  if(request!==scheduleRequest||$('schedule-trip-dialog').open)return;
  $('gtfs-service-date').value=formatDate(date);
  schedule = data; loadedAt = Date.now();
  const sourceState = $('gtfs-source-state');
  const partial=data.operationalStatus==='unavailable'||data.operationalStatus==='partial';
  sourceState.dataset.state = !data.available?'unavailable':partial?'partial':'current';
  sourceState.textContent = data.available
    ? `GTFS ${data.feedVersion || 'senza versione'} · valido ${formatFeedDate(data.validFrom)}–${formatFeedDate(data.validThrough)}${data.operationalStatus==='unavailable'||data.operationalStatus==='partial'?' · Associazioni operative non ancora disponibili per tutte le corse':''}`
    : `GTFS non valido per il servizio selezionato${data.validFrom ? ` · validità ${formatFeedDate(data.validFrom)}–${formatFeedDate(data.validThrough)}` : ''}`;
  $('gtfs-state-detail').textContent=sourceState.textContent;
  sourceState.hidden=data.available&&!partial;
  if(data.available&&partial)sourceState.textContent='Associazioni operative non ancora disponibili per tutte le corse';
  $('gtfs-status').hidden=true;
  if (!data.available) {
    lastListMarkup=null;mapModule?.setMapActive(false);
    if(data.message)sourceState.textContent+=' · '+data.message;
    $('gtfs-state-detail').textContent=sourceState.textContent;
    $('gtfs-status').textContent = data.message || 'Orari non disponibili.';
    document.querySelector('.schedule-map-shell').hidden=true;
    $('gtfs-more').hidden=true;$('gtfs-list-status').textContent='';$('gtfs-scope-note').hidden=true;
    $('gtfs-list').replaceChildren();
    $('schedule-map-status').textContent = 'Mappa non disponibile per questa data.';
    return;
  }
  document.querySelector('.schedule-map-shell').hidden=false;
  const line = lineValue(),lineLabel=$('gtfs-line-filter').selectedOptions[0]?.textContent||line;
  $('gtfs-line-filter').innerHTML = '<option value="">Tutte le linee</option>' + data.routes.map(route =>
    `<option value="${esc(route.id)}">${esc(route.shortName)} · ${esc(route.longName)}</option>`).join('');
  if(line&&!data.routes.some(route=>route.id===line))$('gtfs-line-filter').append(new Option(lineLabel,line));
  if(line)$('gtfs-line-filter').value=line;
  syncChoicePicker('gtfs-line-filter');
  refreshLineFilters();
  updateStopNames();renderActiveFilters();
  $('gtfs-status').textContent = `${data.tripCount} corse · ${data.departureCount} partenze · servizio ${formatCivilDate(data.serviceDate)} · GTFS ${data.feedVersion || 'senza versione'}. Orari programmati, senza dati in tempo reale. Le ore oltre 24:00 indicano il giorno dopo.`;
  renderList();
  await refreshCurrentAssignments();
}

async function selectTab(next) {
  tab = next;
  $('gtfs-view-controls').hidden=!['map','list'].includes(next);
  renderActiveFilters();
  $('gtfs-service-date-field').hidden=!['map','list'].includes(next);
  for (const key of tabs) {
    const selected = key === next, button = $(`schedule-tab-${key}`);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(`schedule-${key}-panel`).hidden = !selected;
  }
  if (next !== 'map') { mapModule?.setMapActive(false); return; }
  if (!schedule?.available) return;
  if (!mapLoading) mapLoading = import('./schedule-map.js?v=19').then(module => { mapModule = module; return module; });
  try {
    const module = await mapLoading;
    module.setMapFilters(mapFilters());
    await module.showScheduleMap(schedule);
    $('gtfs-status').hidden=true;
    if (!active || tab !== 'map') module.setMapActive(false);
  }
  catch { $('schedule-map-status').textContent = 'Mappa non disponibile. Usa la vista Elenco.'; }
}

function openDepartureDetail(button){
  if(!active||tab!=='list'||!schedule?.available||$('schedule-trip-dialog').open)return;
  const trip=schedule.trips.find(t=>t.id===button.dataset.trip);if(!trip)return;
  const dialog=$('schedule-trip-dialog'),root=$('schedule-list-rail');
  listDetail?.destroy();
  listDetail=mountTripDetail(root,{trip,date:schedule.serviceDate,routes:schedule.routes,feedId:schedule.feedId,dataRevision:schedule.dataRevision},{onClose:()=>closeDetailDialog(),autoTick:true});
  if(!openDetailDialog(dialog,button)){listDetail.destroy();listDetail=null;return;}
  root.querySelector('.schedule-rail-title button').focus({preventScroll:true});
  listDetail.update();
}

async function openTripOnMap(tripId, serviceDate, origin) {
  if(tab!=='map')rememberTripNavigation({tab,trip:tripId,origin,scroll:window.scrollY});
  await selectTab('map');
  if (!mapModule || !active || tab !== 'map') return;
  try {
    if (serviceDate !== schedule.serviceDate) {
      const response = await fetch(`/api/gtfs/departures?date=${encodeURIComponent(serviceDate)}`);
      if (!response.ok) throw new Error('Servizio non disponibile');
      const other = await response.json();
      if (!other.available) throw new Error('Servizio non disponibile');
      await mapModule.showScheduleMap(other);
      $('gtfs-status').hidden=false;$('gtfs-status').textContent = `Servizio della corsa: ${formatCivilDate(serviceDate)}.`;
    }
    if (!mapModule.openTrip(tripId, serviceDate)){
      const message=mapModule.tripExcludedByFilters(tripId,serviceDate)?'La corsa selezionata è esclusa dai filtri attivi. Modifica i filtri per visualizzarla.':'Corsa non disponibile nella mappa per questo servizio.';
      $('schedule-map-filter-status').hidden=false;$('schedule-map-filter-status').textContent=message;
    }
    else $('schedule-rail-close')?.focus({ preventScroll: true });
  } catch (error) {
    $('schedule-map-status').textContent = `Impossibile aprire la corsa: ${error.message}.`;
  }
}

export function initSchedule() {
  $('schedule-trip-dialog').addEventListener('detailclosed',()=>{listDetail?.destroy();listDetail=null;});
  $('gtfs-active-filters').addEventListener('click',event=>{const b=event.target.closest('[data-clear-filter]');if(!b)return;const select=$(b.dataset.clearFilter);select.value='';syncChoicePicker(select.id);select.dispatchEvent(new Event('change',{bubbles:true}));$('gtfs-filter-toggle').focus({preventScroll:true});});
  initMachineAssignments(applyAssignments);setupShiftPickers([['gtfs-service-date','date']]);
  $('gtfs-service-date').addEventListener('change',()=>{const raw=$('gtfs-service-date').value;const value=toIsoDate(raw);if(raw&&!value)return;if(value===manualDate)return;manualDate=value;void withLoading('Caricamento orari…',async()=>{await loadSchedule();if(tab==='map')await selectTab('map');});});
  for(const id of ['gtfs-line-filter','gtfs-machine-filter','gtfs-duty-filter'])setupChoicePicker(id,{allowEmpty:true});
  if(history.state?.[tripHistoryKey]){const state={...history.state};delete state[tripHistoryKey];history.replaceState(state,'',location.href);}
  window.addEventListener('popstate',restoreTripNavigation,true);
  document.addEventListener('scheduletripopened',()=>{if(active&&tab==='map')rememberTripNavigation();});
  document.addEventListener('scheduletripdismissed',()=>{if(tripNavigation&&!tripNavigation.origin)releaseTripNavigation();else $('schedule-tab-map').focus({preventScroll:true});});
  document.addEventListener('transitalertschange', () => { if (active && tab === 'list') renderList(); });
  for (const key of tabs) $(`schedule-tab-${key}`).addEventListener('click', () => {if(key!==tab)releaseTripNavigation();return key==='map'?withLoading('Caricamento mappa…',()=>selectTab(key)):selectTab(key);});
  document.querySelector('.schedule-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = tabs.indexOf(tab);
    const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1)
      : tabs[(index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
    if(next!==tab)releaseTripNavigation();if(next==='map')void withLoading('Caricamento mappa…',()=>selectTab(next));else void selectTab(next); $(`schedule-tab-${next}`).focus();
  });
  $('gtfs-line-filter').addEventListener('change', () => {
    visibleCount = 35; refreshLineFilters(); updateStopNames(); renderList(); updateMapFilters();
    if (!$('gtfs-stop-suggestions').hidden) renderStopSuggestions();
  });
  $('gtfs-duty-filter').addEventListener('change', () => {
    visibleCount = 35; updateStopNames(); renderList(); updateMapFilters();
    if (!$('gtfs-stop-suggestions').hidden) renderStopSuggestions();
  });
  $('gtfs-machine-filter').addEventListener('change', () => {
    visibleCount = 35; updateStopNames(); renderList(); updateMapFilters();
    if (!$('gtfs-stop-suggestions').hidden) renderStopSuggestions();
  });
  const stopInput = $('gtfs-stop-filter'), suggestions = $('gtfs-stop-suggestions');
  $('gtfs-stop-filter-trigger').addEventListener('click',()=>{if(suggestions.hidden){renderStopSuggestions(true);suggestions.querySelector('button')?.focus({preventScroll:true});}else closeStopSuggestions();});
  stopInput.addEventListener('focus', ()=>renderStopSuggestions());
  stopInput.addEventListener('input', () => { visibleCount = 35; renderList(); renderStopSuggestions(); });
  stopInput.addEventListener('keydown', event => {
    if (event.key === 'Escape') { closeStopSuggestions(); return; }
    if (event.key === 'ArrowDown') { event.preventDefault(); suggestions.querySelector('button')?.focus(); }
  });
  suggestions.addEventListener('click', event => {
    const button = event.target.closest('[data-stop-name]');
    if (!button) return;
    stopInput.value = button.dataset.stopName;
    stopInput.focus(); closeStopSuggestions(); visibleCount = 35; renderList();
  });
  suggestions.addEventListener('keydown', event => {
    const options = [...suggestions.querySelectorAll('button')];
    const index = options.indexOf(document.activeElement);
    if (event.key === 'Escape') { stopInput.focus(); closeStopSuggestions(); }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length) {
      event.preventDefault();
      options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.schedule-stop-search')) closeStopSuggestions();
  });
  $('gtfs-more').addEventListener('click', () => { visibleCount += 35; renderList(); });
  $('gtfs-scope').addEventListener('click', event => {const button=event.target.closest('button[data-scope]');if(!button)return;const next=button.dataset.scope==='all';if(next===showAllTrips)return;showAllTrips=next;visibleCount=35;renderList();});
  $('schedule-transit-alerts').addEventListener('click', async event => {
    const button = event.target.closest('button[data-trip][data-service-date]');
    if (!button) return;
    await withLoading('Apertura corsa…',()=>openTripOnMap(button.dataset.trip, button.dataset.serviceDate,button));
  });
  $('gtfs-list').addEventListener('click', event => {
    const button=event.target.closest('button.schedule-trip-row[data-trip]');
    if(button&&$('gtfs-list').contains(button))openDepartureDetail(button);
  });
}

export async function activateSchedule() {
  active = true;
  refreshTransitAlerts(true);
  try {
    if (!schedule || Date.now() - loadedAt > 5 * 60 * 1000 || schedule.serviceDate !== (manualDate||veniceClock().date)) await loadSchedule();
    if (tab === 'map' && schedule?.available) await selectTab('map');
  } catch (error) {
    mapModule?.setMapActive(false);document.querySelector('.schedule-map-shell').hidden=true;
    lastListMarkup=null;$('gtfs-list').replaceChildren();$('gtfs-list-status').textContent='';$('gtfs-more').hidden=true;
    $('gtfs-status').textContent = 'Orari GTFS non disponibili. Riprova più tardi.';
    $('gtfs-source-state').dataset.state = 'unavailable';
    $('gtfs-source-state').textContent = 'Fonte GTFS non disponibile';$('gtfs-source-state').hidden=false;$('gtfs-state-detail').textContent=$('gtfs-source-state').textContent;
    console.error('Caricamento orari:', error);
  }
}

export function deactivateSchedule() { active = false; if($('schedule-trip-dialog').open)closeDetailDialog({navigate:true});tripNavigation=null;mapModule?.setMapActive(false);mapModule?.closeRail(); }
export function refreshScheduleIfNeeded() {
  if($('schedule-trip-dialog').open){if(active&&Date.now()-assignmentsLoadedAt>120_000)refreshCurrentAssignments().catch(()=>{});if(active)refreshAssignmentsIfNeeded();return;}
  const clock = veniceClock();
  const previous=!manualDate&&clock.seconds<3*3600&&schedule?.serviceDate===previousDate(clock.date)&&schedule.trips.some(t=>(secondsOf(t.terminus?.time||t.departureTime)??-1)>secondsForService(schedule.serviceDate,clock));
  const serviceCurrent=schedule?.serviceDate===(manualDate||clock.date)||previous;
  if (active && (!schedule || !serviceCurrent || Date.now() - loadedAt > 5 * 60 * 1000)) activateSchedule();
  else if (active && Date.now() - assignmentsLoadedAt > 120_000) refreshCurrentAssignments().catch(() => {});
  if (active && tab === 'list' && schedule?.available) renderList();
  if (active) refreshAssignmentsIfNeeded();
}
