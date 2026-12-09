import {isPendingAssignment,isUnassignedCode,pendingTimes,assignmentCalendarOption,ASSIGNMENT_PENDING_LABEL} from './shift-assignment.js';
import {setupChoicePicker,syncChoicePicker} from './choice-picker.js?v=7';
import {boatSummary} from './machine-boat-display.js';
import {crewCodesHTML,crewHandoverHTML} from './crew-ui.js?v=5';
import {openCatalogContribution} from './shift-catalog-reports-ui.js?v=67';
import { getUiPreferences, refreshUiPreferences } from './preferences-ui.js?v=62';
import { colorPreferenceKey } from './shift-colors.js?v=2';
import { formatCivilDate } from './date-format.js';
import { applyShiftColor, initShiftPalette, setShiftColorValue } from './shift-colors.js?v=2';
// Calendario personale: tutte le richieste sono limitate all'utente della sessione sul server.
import { formatDate, setupShiftPickers, toIsoDate } from './shift-pickers.js?v=5';
import { repeatExamples } from './shift-repeat.js';
import { MEAL_ALLOWANCE, calculateAllowances } from './shift-allowances.js';
import { showNotice, beginAction, withLoading } from './ui-feedback.js';
import { routeStyle } from './schedule-motion.js';
const el = id => document.getElementById(id);
const dateValue = id => toIsoDate(el(id).value);
const setDate = (id, value) => { el(id).value = formatDate(value); };
const dateOf = value => new Date(`${value}T12:00:00Z`);
const iso = date => date.toISOString().slice(0, 10);
const todayInVenice = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const move = (date, days) => { const result = dateOf(date); result.setUTCDate(result.getUTCDate() + days); return iso(result); };
const pad = n => String(n).padStart(2, '0');
const fmt = n => n == null ? 'Da completare' : `${n < 0 ? '−' : ''}${Math.floor(Math.abs(n) / 60)}:${pad(Math.abs(n) % 60)}`;
const durationLabel = n => n == null ? 'Da completare' : `${n < 0 ? '−' : ''}${Math.floor(Math.abs(n) / 60)} ore e ${Math.abs(n) % 60} minuti`;
const decimalHours = n => n == null ? 'Da completare' : `${new Intl.NumberFormat('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n / 60)} ore`;
const durationInput = n => Number.isSafeInteger(n)&&n>=0&&n<1440 ? pad(Math.floor(n/60))+':'+pad(n%60) : '';
const paid = value => { const match = /^(\d{1,2}):([0-5]\d)$/.exec(value); return match ? Number(match[1]) * 60 + Number(match[2]) : NaN; };
const span = () => { const start = paid(el('shift-start').value), end = paid(el('shift-end').value); return Number.isFinite(start) && Number.isFinite(end) && start !== end ? (end <= start ? end + 1440 : end) - start : NaN; };
const editorPending=()=>el('shift-kind').value==='work'&&isUnassignedCode(el('shift-code').value);
const summaryGroups = [
  { title: 'Giornate', type: 'counts', fields: [['rests', 'Riposi'], ['comp_rests', 'Riposi compensativi'], ['holiday_not_enjoyed', 'Festività non goduta'], ['non_worked_days', 'Giorni non lavorati'], ['vacation_days', 'Ferie'], ['sunday_work_days', 'Lavoro domenicale'], ['unassigned_days','DA ASS · Orario da assegnare']] },
  { title: 'Ore particolari', fields: [['missed_rest', 'Mancato riposo', 'missed_rest_days'], ['festive_work', 'Lavoro festivo', 'festive_work_days'], ['overtime_ferial', 'Straordinario feriale'], ['overtime_festive', 'Straordinario festivo'], ['night_ferial', 'Notturno feriale'], ['festive_night', 'Notturno festivo']] },
  { title: 'Indennità e buoni pasto', type: 'counts', fields: [[MEAL_ALLOWANCE.id,MEAL_ALLOWANCE.label]] },
  { title: 'Dettaglio giorni non lavorati', type: 'counts', fields: [['vacation_days', 'Ferie'], ['absence_days', 'Assenze generiche'], ['leave_days', 'Congedi'], ['sickness_days', 'Malattia'], ['injury_days', 'Infortunio'], ['law104_days', 'Permessi L.104']] }
];
let selected = todayInVenice(), summaryPeriod = 'month', items = [], catalog = [], allowanceRules = [], allowanceItems = [MEAL_ALLOWANCE], specialDays = {}, initialized = false, detailRequest = 0, professionalRole = 'sailor', catalogReportAllowed=false, extrasAutomatic = true;
let catalogLoaded=false, catalogFlight=null;
let previewDay = null, previewFocus = null, deletingShift = false, lastCalendarSnapshot = '';
const monthYear = new Intl.DateTimeFormat('it-IT', {month:'long', year:'numeric', timeZone:'UTC'});
const monthLabel = date => monthYear.format(dateOf(date)).replace(/^./u, initial => initial.toLocaleUpperCase('it-IT'));
let loadRequest = 0, lastSnapshot = '';
let activeSummaryDetail = null, summaryReturnFocus = null;
let preferenceIdentity=null,explicitColor=false,reviewPreparing=false;
function suggestPreferredColor({refresh=false}={}){
  const key=colorPreferenceKey(el('shift-kind').value,el('shift-code').value);
  const changed=key!==preferenceIdentity;
  if(changed){preferenceIdentity=key;explicitColor=false;}
  if(!changed&&(!refresh||explicitColor))return;
  const saved=getUiPreferences().colors.find(item=>item.key===key);
  setShiftColorValue(el('shift-color'),saved?.color||'blue');refreshPalette();
}
let assignmentEditorTransition=false;
let pendingShiftSave = null, refreshPalette=()=>{}, activeDate=null;
function markSelectedDate(date){
  activeDate=date;
  for(const cell of el('shift-calendar').querySelectorAll('[data-date]')) {
    const head=cell.querySelector('.shift-day-number');if(!head)continue;
    head.dataset.selected=String(cell.dataset.date===date);
    const feast = specialDays[cell.dataset.date]?.holiday?.name;
    head.setAttribute('aria-label',`Apri il ${dateLabel(cell.dataset.date)}${feast ? ` · ${feast}` : ''}`);
  }
}
function closeSummaryDetail() {
  const key = activeSummaryDetail?.key;
  el('shift-summary-modal').hidden = true;
  activeSummaryDetail = null;
  const currentRow = key && [...el('shift-summary').querySelectorAll('[data-summary-key]')].find(row => row.dataset.summaryKey === key);
  (summaryReturnFocus?.isConnected ? summaryReturnFocus : currentRow)?.focus?.();
}
function showSummaryDetail(key, label, type, rows, totals, annual) {
  activeSummaryDetail = { key, label, type };
  const modal = el('shift-summary-modal');
  const opening=modal.hidden;
  if (opening) summaryReturnFocus = document.activeElement;
  el('shift-summary-dialog-title').textContent = label;
  const total = totals[key] || 0;
  el('shift-summary-dialog-total').textContent = `Totale: ${type === 'counts' ? total : decimalHours(total)}`;
  const breakdown = el('shift-summary-dialog-breakdown'); breakdown.replaceChildren();
  const parts = key === 'non_worked_days' ? summaryGroups.at(-1).fields : [];
  breakdown.hidden = !parts.length;
  for (const [field, name] of parts) {
    const row = document.createElement('div');
    const labelNode = document.createElement('span'); labelNode.textContent = name;
    const amount = document.createElement('strong');
    amount.textContent = String(totals[field] || 0);
    row.append(labelNode, amount); breakdown.append(row);
  }
  const list = el('shift-summary-dialog-list'); list.replaceChildren();
  for (const day of rows || []) {
    const value = day.totals[key] || 0;
    if (value === 0) continue;
    const row = document.createElement('div'); row.className = 'shift-summary-dialog-row';
    const context = document.createElement('div'); context.className = 'shift-summary-dialog-context';
    const date = document.createElement('strong'); date.textContent = annual ? monthLabel(day.date) : formatDate(day.date);
    context.append(date);
    if (!annual) context.append(detailNode('small', [day.holiday?.name, ...day.causals].filter(Boolean).join(' · ')));
    for(const note of day.notes || []) {
      const text=document.createElement('p');text.className='shift-private-note';
      text.textContent=day.notes.length>1?note.code+': '+note.text:note.text;context.append(text);
    }
    const amount = document.createElement('div'); amount.className = 'shift-summary-dialog-amount';
    const number = document.createElement('strong'); number.textContent = type === 'counts' ? String(value) : decimalHours(value);
    amount.append(number);
    if (type !== 'counts') { const duration = document.createElement('small'); duration.textContent = durationLabel(value); amount.append(duration); }
    row.append(context, amount); list.append(row);
  }
  if (!list.childElementCount) list.append(detailNode('p', 'Nessuna voce nel periodo.', 'muted'));
  modal.hidden = false;
  if(opening)el('shift-summary-dialog-close').focus();
}
function setPane(name) {
  const activeTab = name === 'editor' ? 'calendar' : name;
  for (const button of document.querySelectorAll('[data-shift-pane]'))
    { const active=button.dataset.shiftPane===activeTab;button.setAttribute('aria-pressed',String(active));
      if(button.getAttribute('role')==='tab'){button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;} }
  for (const pane of ['calendar', 'summary', 'editor']) el(`shift-pane-${pane}`).hidden = pane !== name;
}
const dateLabel = date => formatCivilDate(date);
function bounds() {
  const start = selected.slice(0, 7) + '-01';
  const last = new Date(Date.UTC(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)), 0, 12));
  return [start, iso(last)];
}
async function api(path, options) {
  const response = await fetch('/api/shifts' + path, { cache: 'no-store', ...options });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Operazione non riuscita.');
  return data;
}
async function load({ silent = false } = {}) {
  const [from, to] = bounds();
  const year = from.slice(0,4);
  const request = ++loadRequest;
  if (!silent) el('shift-status').textContent = 'Caricamento turni…';
  try {
    const summaryVisible = !el('shift-pane-summary').hidden;
    const annual = summaryVisible && summaryPeriod === 'year';
    const data = await (annual ? api(`/annual?year=${year}`) : api(`?from=${from}&to=${to}${summaryVisible ? '&detail=1' : ''}`));
    if (request !== loadRequest) return false;
    const detailRows = annual ? data.months : data.daily_totals;
    const snapshot = JSON.stringify([from, to, summaryVisible, annual, data]);
    if (silent && snapshot === lastSnapshot) return true;
    lastSnapshot = snapshot;
    if (!annual) {
      items = data.items;
      specialDays = data.special_days || {};
      el('shift-period').textContent = monthLabel(from);
      const calendarSnapshot = JSON.stringify([from,to,items,specialDays]);
      if (calendarSnapshot !== lastCalendarSnapshot) { render(from,to); lastCalendarSnapshot = calendarSnapshot; }
      else markSelectedDate(activeDate);
    }
    el('shift-summary-period').textContent = annual ? year : monthLabel(from);
    const makeGroup = group => {
      const section = document.createElement('section'); section.className = `shift-summary-block ${group.type || 'breakdown'}`;
      const heading = document.createElement('h4'); heading.textContent = group.title;
      const grid = document.createElement('div'); grid.className = 'shift-summary-values';
      for (const [key, label, daysKey] of group.fields) {
        const row = document.createElement('button'); row.type = 'button'; row.className = 'shift-total';
        row.dataset.summaryKey = key;
        row.setAttribute('aria-label', `${label}, ${group.type === 'counts' ? data.totals[key] || 0 : durationLabel(data.totals[key])}. Apri il dettaglio ${annual ? 'per mese' : 'per giornata'}`);
        row.addEventListener('click', () => showSummaryDetail(key, label, group.type, detailRows, data.totals, annual));
        const labelBox = document.createElement('div'); labelBox.className = 'shift-total-label';
        const title = document.createElement('span'); title.textContent = label; labelBox.append(title);
        if (daysKey) { const days = document.createElement('small'); days.textContent = (data.totals[daysKey] || 0)+' giorni'; labelBox.append(days); }
        const number = document.createElement('strong'); number.textContent = group.type === 'counts' ? String(data.totals[key] || 0) : decimalHours(data.totals[key]);
        row.append(labelBox, number);
        row.setAttribute('aria-haspopup','dialog');
        const hint=document.createElementNS('http://www.w3.org/2000/svg','svg');hint.classList.add('ic','summary-detail-icon');hint.setAttribute('aria-hidden','true');hint.innerHTML='<use href="/icons/sprite.svg#i-list"/>';row.append(hint);
        grid.append(row);
      }
      section.append(heading, grid);
      return section;
    };
    const totalFields = [['worked_actual', 'Ore lavorate'], ['paid_total', 'Ore retribuite']];
    const summary = [makeGroup({ title: 'Totali', type: 'primary', fields: totalFields }), ...summaryGroups.slice(0, -1).map(makeGroup)];
    el('shift-summary').replaceChildren(...summary);
    if (activeSummaryDetail) {
      const { key, label, type } = activeSummaryDetail;
      showSummaryDetail(key, label, type, detailRows, data.totals, annual);
    }
    const count = annual ? data.item_count : items.length;
    el('shift-status').textContent = `${count} ${count === 1 ? 'voce' : 'voci'} ${annual ? 'nell’anno' : 'nel mese'}. Il turno oltre mezzanotte resta nel giorno di servizio in cui inizia.`;
    if(data.totals.unassigned_days)el('shift-status').textContent+=` ${data.totals.unassigned_days} giornate DA ASS: ore e indennità ancora da assegnare, escluse dai totali.`;
    if(data.unavailable_catalog_dates)el('shift-status').textContent+=` ${data.unavailable_catalog_dates} date della serie senza prospetto: nessun orario inventato.`;
    return true;
  } catch (error) { if (!silent && request === loadRequest) el('shift-status').textContent = error.message; return false; }
}
function render(from, to) {
  const host = el('shift-calendar'); host.replaceChildren(); host.className = 'shift-calendar month';
  const grouped = Map.groupBy(items, item => item.shift_date);
  for (const [label,name] of [['Lu','Lunedì'],['Ma','Martedì'],['Me','Mercoledì'],['Gi','Giovedì'],['Ve','Venerdì'],['Sa','Sabato'],['Do','Domenica']]) {
    const heading = detailNode('strong',label,'shift-weekday'); heading.setAttribute('aria-label',name);host.append(heading);
  }
  const weekday = dateOf(from).getUTCDay();
  for (let i = 0; i < (weekday + 6) % 7; i++) host.append(detailNode('div','','shift-gap'));
  for (let date = from; date <= to; date = move(date,1)) {
    const day = detailNode('section','','shift-day'); day.dataset.date=date;
    const feast = specialDays[date]?.holiday;
    if (feast) day.classList.add('is-holiday', `is-${feast.type}`);
    const head = detailNode('button',String(Number(date.slice(-2))),'shift-day-number'); head.type='button';
    if (date === todayInVenice()) { day.classList.add('is-today'); head.setAttribute('aria-current','date'); }
    if (feast) head.title=feast.name;
    head.setAttribute('aria-haspopup','dialog');
    head.addEventListener('click', () => openPreviewDay(date, head));
    day.append(head);
    for (const item of grouped.get(date) || []) {
      const names={rest:'Rip.',comp_rest:'R. comp.',vacation:'Ferie',absence:'Assenza',missed_rest:'M. rip.'};
      const button=detailNode('button',names[item.kind] || item.code,'shift-chip'); button.type='button';
      button.dataset.shiftItem=item.id;
      button.dataset.color=item.color || 'blue'; applyShiftColor(button,item.color);
      button.title=item.code;
      button.setAttribute('aria-haspopup','dialog');
      button.setAttribute('aria-label',`${item.code}, ${dateLabel(date)}${shiftHours(item) ? ', '+shiftHours(item) : ''}${item.series_id ? ', turno in serie' : ''}. Apri anteprima`);
      if(item.series_id) {
        const mark=document.createElementNS('http://www.w3.org/2000/svg','svg');mark.classList.add('ic','sm','shift-repeat-icon');mark.setAttribute('aria-hidden','true');
        const use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href','/icons/sprite.svg#i-repeat');mark.append(use);button.prepend(mark);
      }
      button.addEventListener('click', () => openPreviewDay(date,button,item)); day.append(button);
    }
    host.append(day);
  }
  markSelectedDate(activeDate);
}
function reset() {
  detailRequest++;
  el('shift-form').reset(); syncChoicePicker('shift-kind');el('shift-id').value = ''; setDate('shift-date', selected);
  el('shift-id').dataset.series = '';
  preferenceIdentity=null;explicitColor=false;el('shift-color').value = 'blue';refreshPalette();
  el('shift-review-scope').value = 'single';syncChoicePicker('shift-review-scope');
  el('shift-paid').dataset.reduction = '0';
  el('shift-follow-catalog').checked = false;
  extrasAutomatic = true;assignmentEditorTransition=false;
  for(const input of document.querySelectorAll('[data-extra-id]')) input.checked=false;
  el('shift-review-modal').hidden = true; pendingShiftSave = null;
  toggleKind(); suggestPreferredColor();closeCodeOptions();
}
const detailNode = (tag, text, className = '') => {
  const node = document.createElement(tag); node.textContent = text;
  if (className) node.className = className;
  return node;
};
function shiftHours(item) {
  if(isPendingAssignment(item))return ASSIGNMENT_PENDING_LABEL;
  return ['work','missed_rest'].includes(item.kind || 'work')
    ? `${item.start_time}–${item.end_time} · ${durationLabel(item.paid_minutes)} retribuite` : '';
}
async function showAssignedBoats(date, labels, request) {
  if (!labels.length) return;
  try {
    const response = await fetch(`/api/machine-boats?compact=1&date=${encodeURIComponent(date)}`, { cache:'no-store' });
    if (!response.ok) return;
    const { tripAssignments } = await response.json();
    if (request !== detailRequest) return;
    for (const [trip, label] of labels) {
      label.textContent = 'Barca: '+boatSummary(tripAssignments?.[trip.id],trip.start,trip.end);
      label.hidden = false;
    }
  } catch { /* Il prospetto resta disponibile anche se le assegnazioni non si caricano. */ }
}
const handoverLabel = event => event.uncertain ? `${event.text} · Cambio da verificare` : event.text;
function detailField(label, value) {
  const field = document.createElement('div');
  field.append(detailNode('dt', label), detailNode('dd', value));
  return field;
}
async function showShiftDetail(item) {
  const host = el('shift-detail'), request = ++detailRequest;
  const hours = shiftHours(item);
  const flags = allowanceItems.filter(({id}) => item.extras?.[id]).map(({label}) => label);
  host.replaceChildren();
  const facts = detailNode('dl', '', 'shift-detail-grid shift-preview-facts');
  if(isPendingAssignment(item)){facts.append(detailField('Orario',ASSIGNMENT_PENDING_LABEL));host.append(facts);}
  else if (hours) {
    facts.append(detailField('Orario', `${item.start_time}–${item.end_time}`), detailField('Ore retribuite', durationLabel(item.paid_minutes)));
    if (item.break_start && item.break_end) facts.append(detailField('Pausa', `${item.break_start}–${item.break_end}`));
    host.append(facts);
  }
  if (flags.length || item.note) {
    const annotations = detailNode('dl', '', 'shift-preview-annotations');
    if (flags.length) annotations.append(detailField('Indennità e buoni', flags.join(' · ')));
    if (item.note) {
      const note = detailField('Nota personale', item.note);
      note.querySelector('dd').classList.add('shift-private-note');
      annotations.append(note);
    }
    host.append(annotations);
  }
  if (isPendingAssignment(item) || !hours || item.code === 'Turno libero' || item.kind === 'missed_rest') return;
  const catalogDetail = detailNode('div','','shift-preview-catalog');
  catalogDetail.append(detailNode('p','Caricamento prospetto…','muted'));
  host.append(catalogDetail);
  try {
    const detail = await api(`/detail?code=${encodeURIComponent(item.code)}&date=${encodeURIComponent(item.shift_date)}`);
    if (request !== detailRequest) return;
    const template = detail.template;
    const title = detailNode('h3',`Prospetto · ${template.linea}`);
    const metadata = document.createElement('dl'); metadata.className = 'shift-detail-grid';
    const boatLabels = [];
    for (const [label, value, isMachine] of [
      ['Turno macchina principale', template.turno_macchina, true], ['Mezzo nel prospetto', template.mezzo_riferimento],
      ['Pontile di cambio', template.pontile_cambio], ['Cavana', template.cavana]
    ]) {
      if (!value) continue;
      const box = detailField(label, value);
      metadata.append(box);
      // The reference machine is not a time-specific boat assignment.
    }
    const source = detailNode('p', `Fonte: ${detail.source}. Mezzo e cambi possono variare nella giornata effettiva.`, 'shift-detail-source');
    catalogDetail.replaceChildren(title, metadata);
    if (detail.activities.length) {
      catalogDetail.append(detailNode('h4', 'Attività indicate nel prospetto'));
      const activities = document.createElement('ul'); activities.className = 'shift-activity-list';
      for (const action of detail.activities) activities.append(detailNode('li', action));
      catalogDetail.append(activities);
    }
    catalogDetail.append(detailNode('h4', `${detail.tripCount} ${detail.tripCount === 1 ? 'corsa' : 'corse'} associate al turno`));
    if (!detail.trips.length) catalogDetail.append(detailNode('p', detail.feedMessage || 'Nessuna corsa GTFS associata per questa data.', 'muted'));
    const runs = document.createElement('div'); runs.className = 'shift-run-list';
    for (const trip of detail.trips) {
      const card = document.createElement('details'); card.className = 'shift-run';
      const summary = document.createElement('summary');
      const line = detailNode('span', trip.routeName || trip.routeId, 'shift-run-line');
      const style = routeStyle({ color:trip.routeColor });
      card.setAttribute('style', style);
      const journey = detailNode('span', '', 'shift-run-journey');
      journey.append(detailNode('strong', `${trip.from} → ${trip.to}`),
        detailNode('small', `${trip.start.slice(0, 5)}–${trip.end.slice(0, 5)}`, 'shift-run-time'));
      summary.append(line, journey);
      const state = trip.status === 'cambio_da_verificare' ? 'Cambio da verificare' : trip.status === 'tratto' ? 'Tratto del turno' : 'Corsa intera';
      const context = detailNode('span', '', 'shift-run-context');
      context.append(detailNode('small', `${trip.machineShift ? `Macchina ${trip.machineShift} · ` : ''}${state}`));
      if (trip.machineShift) {
        const boat = detailNode('small', '', 'shift-run-boat'); boat.hidden = true;
        context.append(boat);
        boatLabels.push([trip, boat]);
      }
      summary.append(context); card.append(summary);
      const codes=detailNode('div','','crew-code-line');codes.innerHTML='Personale '+crewCodesHTML((trip.duties||[]).map(d=>d.code),item.shift_date,trip.id,trip);card.append(codes);
      if (trip.note) card.append(detailNode('p', trip.note, 'shift-run-note'));
      const itemDate=item.shift_date;
      const stops = document.createElement('ol'); stops.className = 'shift-run-stops';
      const handovers = new Map((trip.handovers || []).map(event => [event.time, event]));
      for (const stop of trip.stops) {
        const item = document.createElement('li');
        const time = stop.time.slice(0, 5);
        const stopName = detailNode('span', stop.name);
        const handover = handovers.get(time);
        if (handover) {
          const change=detailNode('span','','shift-handover');change.innerHTML=crewHandoverHTML(handover,trip.duties,itemDate,trip.id,trip);stopName.append(change);
          handovers.delete(time);
        }
        item.append(detailNode('time', time), stopName); stops.append(item);
      }
      card.append(stops);
      if (handovers.size) {
        const otherChanges = document.createElement('ul'); otherChanges.className = 'shift-run-handovers';
        for (const { time, stopName, ...event } of handovers.values()) {
          const change = document.createElement('li');
          const label=detailNode('span');if(stopName)label.append(document.createTextNode(stopName+' · '));const action=detailNode('span');action.innerHTML=crewHandoverHTML({time,stopName,...event},trip.duties,itemDate,trip.id,trip);label.append(action);change.append(detailNode('time', time),label);
          otherChanges.append(change);
        }
        card.append(detailNode('h5', 'Altri avvicendamenti della corsa', 'shift-run-handovers-title'), otherChanges);
      }
      runs.append(card);
    }
    catalogDetail.append(runs, source);
    void showAssignedBoats(item.shift_date, boatLabels, request);
  } catch (error) {
    if (request === detailRequest) catalogDetail.replaceChildren(detailNode('p', error.message === 'Dettaglio non presente nel catalogo per questa data.'
      ? 'Questo codice è personale: non è presente una scheda nel prospetto per la data scelta.' : error.message, 'muted'));
  }
}
function addShift(date = selected) {
  reset(); setDate('shift-date',date); setPane('editor'); el('shift-date').focus();
  void refreshUiPreferences().catch(()=>{});
}
function openPreviewDay(date, trigger, item = null) {
  selected=date; markSelectedDate(date);
  const dialog=el('shift-preview-modal');
  previewDay=date; previewFocus=trigger;
  const entries=items.filter(entry=>entry.shift_date===date);
  if (item || entries.length===1) showPreviewItem(item || entries[0]);
  else {
    const host=el('shift-detail');
    el('shift-preview-title').textContent=dateLabel(date);
    el('shift-preview-meta').hidden=true;
    el('shift-preview-actions').hidden=true;el('shift-preview-swap-actions').hidden=true;el('shift-report-missing').hidden=true;
    el('shift-preview-confirmation').replaceChildren();
    host.replaceChildren();
    for (const entry of entries) {
      const option=detailNode('button',entry.code,'shift-control shift-preview-choice'); option.type='button';
      if (shiftHours(entry)) option.append(detailNode('small',shiftHours(entry)));
      option.addEventListener('click',()=>{ showPreviewItem(entry); el('shift-preview-close').focus(); });
      host.append(option);
    }
    if (!entries.length) host.append(detailNode('p','Nessun turno in questa data.','muted'));
    const add=detailNode('button','Aggiungi turno','shift-control'); add.type='button';
    add.addEventListener('click',()=>{ closePreview(false); addShift(date); });host.append(add);
  }
  dialog.showModal(); dialog.scrollTop=0;
}
function showPreviewItem(item) {
  el('shift-preview-title').textContent=item.code;
  const date = el('shift-preview-date');
  date.dateTime = item.shift_date;
  date.textContent = dateLabel(item.shift_date);
  el('shift-preview-series').hidden = !item.series_id;
  el('shift-preview-meta').hidden = false;
  el('shift-preview-actions').hidden=false;
  const change=el('shift-preview-edit'), remove=el('shift-preview-delete');
  change.onclick=()=>{ closePreview(false); edit(item); el('shift-date').focus(); };
  bindShiftDeletion(item,remove,el('shift-preview-confirmation'));
  const today=todayInVenice();
  el('shift-preview-swap-actions').hidden=!(['captain','sailor'].includes(professionalRole)&&['work','rest','comp_rest'].includes(item.kind)&&item.shift_date>today&&items.filter(x=>x.shift_date===item.shift_date).length===1);
  el('shift-preview-swap-start').querySelector('span').textContent='Proponi un cambio';
  el('shift-preview-swap-start').onclick=()=>{closePreview(false);document.dispatchEvent(new CustomEvent('calendar-swap-start',{detail:{date:item.shift_date,kind:item.kind,action:'start'}}));};
  const code=String(item.code||'').trim().toUpperCase();
  const report=el('shift-report-missing');report.hidden=!(catalogLoaded&&catalogReportAllowed&&item.kind==='work'&&!isUnassignedCode(code)&&/^[A-Z0-9]{1,32}$/.test(code)&&!catalog.some(t=>t.codice===code&&catalogValid(t,item.shift_date)));
  report.onclick=()=>{closePreview();openCatalogContribution({codice:code,inizio:item.start_time,fine:item.end_time,ore_retribuite:pad(Math.floor(item.paid_minutes/60))+':'+pad(item.paid_minutes%60)},item.shift_date);};
  void showShiftDetail(item);
}
function closePreview(restoreFocus=true) {
  if (deletingShift) return;
  const dialog=el('shift-preview-modal');
  if (!dialog.open) return;
  detailRequest++;
  dialog.close();
  el('shift-preview-confirmation').replaceChildren();
  if (restoreFocus) focusPreviewTrigger();
}
function focusPreviewTrigger() {
  const day=el('shift-calendar').querySelector(`[data-date="${previewDay}"] .shift-day-number`);
  (previewFocus?.isConnected ? previewFocus : day || el('shift-add')).focus();
}
function toggleKind() {
  const work = ['work', 'missed_rest'].includes(el('shift-kind').value);
  const pending=editorPending(),catalogAllowed=el('shift-kind').value==='work'&&!pending;
  el('shift-assignment-status').hidden=!pending;
  if(pending){assignmentEditorTransition=true;for(const id of ['shift-start','shift-end','shift-paid'])el(id).value='';el('shift-paid').dataset.reduction='0';fillAllowanceFields({});extrasAutomatic=true;}
  el('shift-follow-catalog').disabled=!catalogAllowed;
  document.querySelectorAll('.shift-catalog-field').forEach(field=>{field.hidden=!catalogAllowed;});
  if(!catalogAllowed)el('shift-follow-catalog').checked=false;
  if(!work){for(const id of ['shift-code','shift-start','shift-end','shift-paid'])el(id).value='';fillAllowanceFields({});extrasAutomatic=false;closeCodeOptions();}
  document.querySelectorAll('.shift-work-field').forEach(field => { field.hidden = !work || (pending&&!field.classList.contains('shift-code-field')); });
  for (const id of ['shift-start', 'shift-end']) el(id).required = work&&!pending;
}
function edit(item) {
  reset(); setPane('editor');
  el('shift-id').dataset.series = item.series_id || '';
  for (const [id, value] of Object.entries({ 'shift-id': item.id, 'shift-date': item.shift_date, 'shift-kind': item.kind || 'work', 'shift-code': ['work', 'missed_rest'].includes(item.kind) && !['Turno libero', 'Mancato riposo'].includes(item.code) ? item.code : '',
    'shift-start': item.start_time, 'shift-end': item.end_time, 'shift-paid': ['work', 'missed_rest'].includes(item.kind) ? durationInput(item.paid_minutes) : '',
    'shift-note': item.note })) el(id).value = value??'';
  setShiftColorValue(el('shift-color'),item.color);
  preferenceIdentity=colorPreferenceKey(item.kind,item.code);explicitColor=true;syncChoicePicker('shift-kind');
  setDate('shift-date', item.shift_date);refreshPalette();
  for(const {id} of allowanceItems) {
    const input=document.querySelector('[data-extra-id="'+id+'"]');
    if(input) input.checked=Boolean(item.extras?.[id]);
  }
  extrasAutomatic = item.extras_auto === true;
  el('shift-paid').dataset.reduction = String(Math.max(0, span() - item.paid_minutes));
  toggleKind();
  el('shift-follow-catalog').checked = false;
  el('shift-review-scope').querySelector('[value="future"]').disabled = !item.series_id;syncChoicePicker('shift-review-scope');
}
function bindShiftDeletion(item, remove, host) {
  const confirmation=detailNode('div','','shift-delete-confirm');
  confirmation.id='shift-delete-confirm'; confirmation.hidden=true;
  const message=detailNode('p','');
  const label=detailNode('label','Turni da eliminare'); label.htmlFor='shift-delete-scope';
  const choice=document.createElement('select'); choice.id='shift-delete-scope';
  choice.append(new Option('Solo questo turno','single'));
  if (item.series_id) choice.append(new Option('Questo e i successivi della serie','future'));
  choice.append(new Option('Questo e i successivi con lo stesso codice','future_code'));
  const approve=detailNode('button','Conferma eliminazione','btn btn-primary'); approve.type='button';
  const cancel=detailNode('button','Annulla','shift-control'); cancel.type='button';
  const actions=detailNode('div','','shift-form-actions'); actions.append(approve,cancel);
  const field=detailNode('div','','field');field.append(label,choice);confirmation.append(field,message,actions); host.replaceChildren(confirmation);setupChoicePicker(choice.id);
  const describe=()=>{ message.textContent=choice.value==='future' ? 'Eliminare anche i turni successivi della stessa serie?' :
    choice.value==='future_code' ? `Eliminare tutti i turni ${item.code} da questa data in poi, anche in altre serie?` : 'Eliminare solo questo turno?'; };
  choice.addEventListener('change',describe);
  remove.onclick=()=>{ choice.value='single'; describe(); confirmation.hidden=false; syncChoicePicker(choice.id);el(choice.id+'-trigger').focus(); };
  cancel.addEventListener('click',()=>{ confirmation.hidden=true; remove.focus(); });
  approve.addEventListener('click',async()=>{
    const finish=beginAction(approve,'Eliminazione…',[choice,cancel,remove,el('shift-preview-close'),el('shift-preview-edit')]);
    if(!finish)return;
    deletingShift=true;
    try {
      await api(`/${item.id}?scope=${choice.value}`,{method:'DELETE'});
      deletingShift=false; closePreview(false);
      const refreshed=await load(); focusPreviewTrigger();
      const status=refreshed ? 'Turno eliminato.' : 'Turno eliminato. Aggiornamento del calendario temporaneamente non disponibile.';
      el('shift-status').textContent=status; showNotice(status,refreshed?'success':'warning');
      document.dispatchEvent(new Event('personalshiftschange'));
    } catch (error) { message.textContent=error.message; showNotice(error.message,'error'); }
    finally { deletingShift=false; finish(); }
  });
}
export function activateShifts(user) { professionalRole = user?.professional_role || 'sailor'; catalogReportAllowed=Boolean(user?.catalog_report); if (!initialized) init(); else void refreshCatalog(); return load(); }
export function refreshActiveShifts(user) { if(user&&catalogReportAllowed!==Boolean(user.catalog_report)){catalogReportAllowed=Boolean(user.catalog_report);if(initialized){closePreview(false);el('shift-report-missing').hidden=true;}} if (initialized) load({ silent: true }); }
function closeCodeOptions() { el('shift-code-options').hidden = true; el('shift-code').setAttribute('aria-expanded', 'false');el('shift-code-toggle').setAttribute('aria-expanded','false'); }
const catalogValid=(item,date)=>!date || (!item.valido_dal || date>=item.valido_dal) && (!item.valido_al || date<=item.valido_al);
function showCodeOptions() {
  const host = el('shift-code-options'); host.replaceChildren();
  const query = el('shift-code').value.trim().toUpperCase(), date = dateValue('shift-date');
  // Il menu scorre: mostra tutti i codici validi, senza tagliare dopo i primi dodici.
  const matches = (el('shift-kind').value==='work'?[assignmentCalendarOption,...catalog]:catalog).filter(item => catalogValid(item,date) && item.codice.includes(query));
  for (const item of matches) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'shift-code-option'; button.setAttribute('role', 'option');
    button.textContent = `${item.codice} · ${item.linea}${item.inizio ? ` · ${item.inizio}–${item.fine}` : ''}`;
    button.addEventListener('click', () => { el('shift-code').value = item.codice; applyTemplateFromCatalog();suggestPreferredColor(); closeCodeOptions(); (editorPending()?el('shift-code'):el('shift-start')).focus();if(editorPending())closeCodeOptions(); });
    host.append(button);
  }
  if(!matches.length){const empty=detailNode('p','Nessun turno trovato. Puoi inserire il codice manualmente.','muted');host.append(empty);}
  host.hidden=false;el('shift-code').setAttribute('aria-expanded','true');el('shift-code-toggle').setAttribute('aria-expanded','true');
}
const baseExtraIds={meal:'shift-meal'};
function fillAllowanceFields(flags) {
  for (const {id} of allowanceItems) {
    const input = document.querySelector('[data-extra-id="'+id+'"]');
    if(input)input.checked=Boolean(flags[id]);
  }
}
function allowanceSuggestions() {
  const date=dateValue('shift-date'),code=el('shift-code').value.trim().toUpperCase();
  const template=catalog.find(item=>item.codice.toUpperCase()===code && catalogValid(item,date));
  return calculateAllowances(allowanceRules,{linea:template?.linea||'*',codice:code,
    qualifica:professionalRole,date,paidMinutes:Number.isFinite(paid(el('shift-paid').value))?paid(el('shift-paid').value):span()});
}
function applyAutomaticAllowances() {
  if(!el('shift-id').value && extrasAutomatic && el('shift-kind').value==='work')
    fillAllowanceFields(allowanceSuggestions());
}
function createDynamicAllowanceFields() {
  const host=el('shift-extra-dynamic'); host.replaceChildren();
  for(const item of allowanceItems) {
    const old=baseExtraIds[item.id];
    if(old) {
      const original=el(old);
      if(original){original.dataset.extraId=item.id;original.parentElement.querySelector('span').textContent=item.label;}
      continue;
    }
    const label=document.createElement('label');label.className='shift-extra-flag';
    const input=document.createElement('input');input.type='checkbox';input.dataset.extraId=item.id;
    const caption=document.createElement('span');caption.textContent=item.label;
    label.append(input,caption);host.append(label);
  }
  for(const input of document.querySelectorAll('[data-extra-id]'))
    input.addEventListener('change',()=>{extrasAutomatic=false;});
}
function applyTemplateFromCatalog() {
  toggleKind();if(editorPending())return;
  if(el('shift-kind').value!=='work'){el('shift-follow-catalog').checked=false;return;}
  const date=dateValue('shift-date');
  const template=catalog.find(item=>item.codice.toUpperCase()===el('shift-code').value.trim().toUpperCase() && catalogValid(item,date));
  if (!template){el('shift-follow-catalog').checked=false;applyAutomaticAllowances();return;}
  for(const [field,value] of [['shift-start',template.inizio],['shift-end',template.fine],['shift-paid',template.ore_retribuite]])if(value)el(field).value=value;
  el('shift-paid').dataset.reduction=String(Math.max(0,span()-paid(el('shift-paid').value))||0);
  el('shift-follow-catalog').checked=true;
  if(assignmentEditorTransition){extrasAutomatic=true;fillAllowanceFields(allowanceSuggestions());assignmentEditorTransition=false;}else applyAutomaticAllowances();
}
function refreshCatalog(initial=false){
 if(catalogFlight)return catalogFlight;
 catalogFlight=api('/catalog').then(data=>{
   if(!Array.isArray(data.items))throw Error('Catalogo non disponibile.');
   const first=!catalogLoaded;catalog=data.items;catalogLoaded=true;
   if(first||el('shift-pane-editor').hidden&&(JSON.stringify(allowanceRules)!==JSON.stringify(data.allowances||[])||JSON.stringify(allowanceItems)!==JSON.stringify(data.allowanceItems||[MEAL_ALLOWANCE]))){allowanceRules=data.allowances||[];allowanceItems=data.allowanceItems||[MEAL_ALLOWANCE];summaryGroups[2].fields=allowanceItems.map(x=>[x.id,x.label]);createDynamicAllowanceFields();if(first)applyTemplateFromCatalog();load({silent:true});}
   if(document.activeElement===el('shift-code'))showCodeOptions();
 }).catch(()=>{if(initial)el('shift-status').textContent='Catalogo turni non disponibile; puoi comunque inserire un turno manualmente.';}).finally(()=>{catalogFlight=null;});
 return catalogFlight;
}
function init() {
  initialized = true;
  setupShiftPickers();setupChoicePicker('shift-kind');setupChoicePicker('shift-review-scope');
  refreshPalette=initShiftPalette(el('shift-color'),el('shift-color-palette'),()=>getUiPreferences().colors);
  el('shift-color').addEventListener('change',()=>{explicitColor=true;});
  document.addEventListener('uipreferenceschange',()=>{
    if(!el('shift-pane-editor').hidden&&!pendingShiftSave)suggestPreferredColor({refresh:true});
    refreshPalette();
  });
  for (const id of ['shift-review-close', 'shift-review-cancel']) el(id).addEventListener('click', () => { el('shift-review-modal').hidden = true; pendingShiftSave = null; suggestPreferredColor({refresh:true}); });
  el('shift-forever').addEventListener('change', () => { el('shift-review-until-wrap').hidden = el('shift-forever').checked; updateRepeatPreview(); });
  for(const id of ['shift-interval','shift-until']) for(const event of ['input','change']) el(id).addEventListener(event,updateRepeatPreview);
  el('shift-review-confirm').addEventListener('click', commitReviewedShift);
  const summaryModal = el('shift-summary-modal');
  const previewDialog = el('shift-preview-modal');
  el('shift-preview-close').addEventListener('click',()=>closePreview());
  previewDialog.addEventListener('cancel',event=>{ event.preventDefault(); closePreview(); });
  el('shift-add').addEventListener('click',()=>addShift());
  el('shift-summary-dialog-close').addEventListener('click', closeSummaryDetail);
  summaryModal.addEventListener('click', event => { if (event.target === summaryModal) closeSummaryDetail(); });
  summaryModal.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeSummaryDetail(); }
    if (event.key === 'Tab') { event.preventDefault(); el('shift-summary-dialog-close').focus(); }
  });
  document.querySelectorAll('[data-shift-pane]').forEach(button => button.addEventListener('click', () => {
    setPane(button.dataset.shiftPane);
    void withLoading('Caricamento turni…',()=>load());
  }));
  el('shift-tab-calendar').parentElement.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();
    const name=event.key==='Home'?'calendar':event.key==='End'?'summary':event.target.dataset.shiftPane==='calendar'?'summary':'calendar';
    setPane(name);el('shift-tab-'+name).focus();void withLoading('Caricamento turni…',()=>load());
  });
  void refreshCatalog(true);
  el('shift-kind').addEventListener('change', () => { toggleKind();applyTemplateFromCatalog();suggestPreferredColor(); });
  el('shift-code').addEventListener('focus', showCodeOptions);
  el('shift-code-toggle').addEventListener('click',()=>{if(el('shift-code-options').hidden){showCodeOptions();el('shift-code-options').querySelector('button')?.focus({preventScroll:true});}else closeCodeOptions();});
  el('shift-code-options').addEventListener('keydown',e=>{const a=[...el('shift-code-options').querySelectorAll('button')],i=a.indexOf(document.activeElement);if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeCodeOptions();el('shift-code-toggle').focus();}else if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)&&a.length){e.preventDefault();a[e.key==='Home'?0:e.key==='End'?a.length-1:(i+(e.key==='ArrowDown'?1:-1)+a.length)%a.length].focus();}});
  el('shift-code').addEventListener('input', () => { showCodeOptions(); applyTemplateFromCatalog();suggestPreferredColor(); });
  el('shift-date').addEventListener('change', applyTemplateFromCatalog);
  el('shift-code').addEventListener('keydown', event => { if (event.key === 'Escape') closeCodeOptions(); });
  document.addEventListener('pointerdown', event => { if (!event.target.closest('.shift-code-search')) closeCodeOptions(); });
  el('shift-code').closest('.shift-code-search').addEventListener('focusout',event=>{if(!event.currentTarget.contains(event.relatedTarget))closeCodeOptions();});
  el('shift-paid').addEventListener('input', () => { el('shift-follow-catalog').checked = false; const amount = paid(el('shift-paid').value); if (Number.isFinite(amount)) el('shift-paid').dataset.reduction = String(Math.max(0, span() - amount)); if (!el('shift-id').value && el('shift-kind').value === 'work') applyAutomaticAllowances(); });
  for (const id of ['shift-start', 'shift-end']) el(id).addEventListener('change', () => {
    el('shift-follow-catalog').checked = false;
    const duration = span(), reduction = Number(el('shift-paid').dataset.reduction || 0);
    if (Number.isFinite(duration) && el('shift-paid').value) el('shift-paid').value = durationInput(Math.max(0, duration - reduction));
    if (!el('shift-id').value && el('shift-kind').value === 'work') applyAutomaticAllowances();
  });
  document.querySelectorAll('[data-shift-summary]').forEach(button => button.addEventListener('click', () => {
    summaryPeriod = button.dataset.shiftSummary;
    document.querySelectorAll('[data-shift-summary]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    const period = summaryPeriod === 'year' ? 'Anno' : 'Mese';
    el('shift-summary-prev').setAttribute('aria-label',`${period} precedente`);
    el('shift-summary-next').setAttribute('aria-label',`${period} successivo`);
    void withLoading('Caricamento riepilogo…',()=>load());
  }));
  el('shift-today').addEventListener('click', () => { selected = todayInVenice();activeDate=selected;void withLoading('Caricamento calendario…',()=>load()); });
  for (const prefix of ['shift-','shift-summary-']) {
    for (const [id, sign] of [['prev',-1],['next',1]]) el(prefix+id).addEventListener('click', () => {
      const date = dateOf(selected);
      const step = prefix === 'shift-summary-' && summaryPeriod === 'year' ? 12 : 1;
      date.setUTCMonth(date.getUTCMonth() + step * sign,1);
      if (date.getUTCFullYear()<1000 || date.getUTCFullYear()>9999) return;
      selected=iso(date); activeDate=selected; void withLoading('Caricamento turni…',()=>load());
    });
  }
  el('shift-summary-prev').setAttribute('aria-label','Mese precedente');
  el('shift-summary-next').setAttribute('aria-label','Mese successivo');
  el('shift-cancel').addEventListener('click', () => { reset(); setPane('calendar'); el('shift-add').focus(); });
  el('shift-form').addEventListener('submit', async event => {
    event.preventDefault();
    if(reviewPreparing||pendingShiftSave)return;
    closeCodeOptions();
    if(!dateValue('shift-date')){showNotice('Inserisci una data di calendario valida.','error');el('shift-date').focus();return;}
    if(!editorPending()&&['work','missed_rest'].includes(el('shift-kind').value)&&(!Number.isFinite(span())||span()<=0||(el('shift-paid').value&&(!Number.isFinite(paid(el('shift-paid').value))||paid(el('shift-paid').value)>span())))){showNotice('Controlla orari e ore retribuite: la durata deve essere positiva e le ore retribuite non possono superarla.','error');return;}
    // Do not save an accidental default while the account preferences are
    // still arriving. An explicit color (including an existing shift) is kept.
    if(!explicitColor){
      reviewPreparing=true;
      try{
        await withLoading('Caricamento preferenze…',()=>refreshUiPreferences());
        if(el('shift-pane-editor').hidden)return;
        suggestPreferredColor({refresh:true});
      }catch(error){
        if(!explicitColor){showNotice('Colori memorizzati non disponibili. Riprova o scegli un colore.','error');return;}
      }finally{reviewPreparing=false;}
    }
    const id = el('shift-id').value;
    const input = { shift_date: dateValue('shift-date'), kind: el('shift-kind').value, code: el('shift-code').value.trim().toUpperCase(),
      start_time: el('shift-start').value, end_time: el('shift-end').value, paid_minutes: el('shift-paid').value ? paid(el('shift-paid').value) : null,
      extras:Object.fromEntries([...document.querySelectorAll('[data-extra-id]')].map(input=>[input.dataset.extraId,Number(input.checked)])),
      extras_auto:extrasAutomatic,
      note: el('shift-note').value.trim(), color: el('shift-color').value,
      follow_catalog: el('shift-kind').value==='work' && el('shift-follow-catalog').checked };
    if(editorPending())Object.assign(input,pendingTimes(),{follow_catalog:false});
    pendingShiftSave = { id, input };
    const details = el('shift-review-data'); details.replaceChildren();
    const working = ['work','missed_rest'].includes(input.kind);
    for (const [label, value] of [['Data', formatDate(input.shift_date)], ['Giornata', el('shift-kind').selectedOptions[0].textContent],
      ...(working ? [['Turno', input.code || 'Turno libero']] : []), ...(editorPending()?[['Orario',ASSIGNMENT_PENDING_LABEL]]:working ? [['Orario', `${input.start_time}–${input.end_time}`], ['Retribuite', durationLabel(input.paid_minutes ?? span())+(input.paid_minutes===null?' · Calcolo automatico':'')]] : []),
      ...(working&&!editorPending() ? [['Indennità', extrasAutomatic?'Calcolo automatico':'Impostate manualmente']] : []),
      ['Serie', id ? el('shift-id').dataset.series ? 'Turno ripetuto' : 'Turno singolo' : 'Da scegliere qui sotto'],
      ['Colore', el('shift-color').selectedOptions[0].textContent+(!explicitColor&&getUiPreferences().colors.some(item=>item.key===colorPreferenceKey(input.kind,input.code))?' · Ricordato per codice o causale':'')], ...(input.note ? [['Nota privata', input.note]] : [])]) {
      const row = document.createElement('div'); const title = document.createElement('span'); title.textContent = label;
      const content = document.createElement('strong'); content.textContent = value; row.append(title, content); details.append(row);
    }
    el('shift-review-repeat-fields').hidden = Boolean(id);
    el('shift-review-scope-wrap').hidden = !id;
    if (!id) {
      el('shift-interval').value = ''; el('shift-forever').checked = false; el('shift-review-until-wrap').hidden = false;
      const template = catalog.find(item => item.codice.toUpperCase() === input.code && catalogValid(item,input.shift_date));
      const suggested = template?.valido_al || move(input.shift_date, 365);
      setDate('shift-until', suggested);
      el('shift-review-suggestion').textContent = template?.valido_al ? `Data finale suggerita dal prospetto: ${formatDate(template.valido_al)}. Puoi scegliere un’altra data o una serie senza scadenza.` : 'Prospetto senza scadenza: scegli una data finale o una serie senza scadenza.';
    }
    updateRepeatPreview();
    el('shift-review-error').hidden = true;
    el('shift-review-modal').hidden = false; el('shift-review-title').tabIndex=-1; el('shift-review-title').focus({preventScroll:true});
    el('shift-review-modal').querySelector('.modal-body').scrollTop=0;
  });
}

function updateRepeatPreview() {
  if(!pendingShiftSave || pendingShiftSave.id)return;
  const {input}=pendingShiftSave, host=el('shift-repeat-preview'), step=Number(el('shift-interval').value);
  host.replaceChildren();
  if(!el('shift-interval').value) {
    host.append(detailNode('strong',`Solo ${formatDate(input.shift_date)}`),detailNode('p','Lascia vuoto per salvare una sola giornata. Esempio: inserisci 4 per ripetere lavoro, riposo o assenza ogni quattro giorni.'));return;
  }
  const end=el('shift-forever').checked?null:dateValue('shift-until');
  const dates=repeatExamples(input.shift_date,step,end);
  if(!dates.length) { host.append(detailNode('p','Inserisci un intervallo da 1 a 366 giorni e una data finale successiva o uguale alla prima.')); return; }
  const name=el('shift-kind').selectedOptions[0].textContent;
  host.append(detailNode('strong',`${name} · ogni ${step} ${step===1?'giorno':'giorni'}`));
  const row=detailNode('div','','shift-repeat-dates');for(const date of dates)row.append(detailNode('span',formatDate(date)));host.append(row);
  host.append(detailNode('p',end?`Si ripete fino al ${formatDate(end)}, solo nelle date della sequenza.`:'La serie prosegue senza scadenza. Puoi interromperla da una data con “Questo e i successivi della serie”.'));
}
async function commitReviewedShift() {
  if (!pendingShiftSave) return;
  const { id, input } = pendingShiftSave;
  const interval = el('shift-interval').value;
  const forever = el('shift-forever').checked;
  input.interval_days = id ? '' : interval;
  input.repeat_forever = !id && Boolean(interval) && forever;
  input.until = id || !interval || forever ? input.shift_date : dateValue('shift-until');
  input.scope = id ? el('shift-review-scope').value : 'single';
  if (!id && interval && !forever && !input.until) { el('shift-review-error').textContent = 'Scegli fino a quando ripetere il turno.'; el('shift-review-error').hidden = false; return; }
  const button = el('shift-review-confirm');
  const finish = beginAction(button, 'Salvataggio…', el('shift-review-modal').querySelectorAll('button,input,select')); if (!finish) return;
  try {
    await api(id ? `/${id}` : '/', { method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
    await refreshUiPreferences({afterWrite:true}).catch(()=>{});
    selected = input.shift_date; reset(); setPane('calendar'); const refreshed = await load();
    el('shift-status').textContent = refreshed ? 'Turno salvato. Calendario aggiornato.' : 'Turno salvato. Aggiornamento del calendario temporaneamente non disponibile.';
    showNotice(el('shift-status').textContent, refreshed ? 'success' : 'warning');
    document.dispatchEvent(new Event('personalshiftschange'));
  } catch (error) { el('shift-review-error').textContent = error.message; el('shift-review-error').hidden = false; showNotice(error.message, 'error'); }
  finally { finish(); }
}
