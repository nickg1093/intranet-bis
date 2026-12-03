import { getUiPreferences, refreshUiPreferences } from './preferences-ui.js';
import { colorPreferenceKey } from './shift-colors.js';
import { formatCivilDate,formatMonthPeriod } from './date-format.js';
import { applyShiftColor, initShiftPalette, setShiftColorValue } from './shift-colors.js';
// Calendario personale: tutte le richieste sono limitate all'utente della sessione sul server.
import { formatDate, setupShiftPickers, toIsoDate } from './shift-pickers.js';
import { repeatExamples } from './shift-repeat.js';
import { MEAL_ALLOWANCE, calculateAllowances } from './shift-allowances.js';
import { showNotice, beginAction } from './ui-feedback.js';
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
const paid = value => { const match = /^(\d{1,2}):([0-5]\d)$/.exec(value); return match ? Number(match[1]) * 60 + Number(match[2]) : NaN; };
const span = () => { const start = paid(el('shift-start').value), end = paid(el('shift-end').value); return Number.isFinite(start) && Number.isFinite(end) && start !== end ? (end <= start ? end + 1440 : end) - start : NaN; };
const summaryGroups = [
  { title: 'Giornate', type: 'counts', fields: [['rests', 'Riposi'], ['comp_rests', 'Riposi compensativi'], ['holiday_not_enjoyed', 'Festività non goduta'], ['non_worked_days', 'Giorni non lavorati'], ['sunday_work_days', 'Domeniche lavorate non festive']] },
  { title: 'Ore particolari', fields: [['missed_rest', 'Mancato riposo', 'missed_rest_days'], ['festive_work', 'Lavoro festivo', 'festive_work_days'], ['overtime_ferial', 'Straordinario feriale'], ['overtime_festive', 'Straordinario festivo'], ['night_ferial', 'Notturno feriale'], ['festive_night', 'Notturno festivo']] },
  { title: 'Indennità e buoni pasto', type: 'counts', fields: [[MEAL_ALLOWANCE.id,MEAL_ALLOWANCE.label]] },
  { title: 'Dettaglio giorni non lavorati', type: 'counts', fields: [['vacation_days', 'Ferie'], ['absence_days', 'Assenze generiche'], ['leave_days', 'Congedi'], ['sickness_days', 'Malattia'], ['injury_days', 'Infortunio'], ['law104_days', 'Permessi L.104']] }
];
let selected = todayInVenice(), view = 'month', items = [], catalog = [], allowanceRules = [], allowanceItems = [MEAL_ALLOWANCE], specialDays = {}, initialized = false, detailRequest = 0, professionalRole = 'sailor', extrasAutomatic = true;
let loadRequest = 0, lastSnapshot = '';
let activeSummaryDetail = null, summaryReturnFocus = null;
let preferenceIdentity=null;
function suggestPreferredColor(){
  const key=colorPreferenceKey(el('shift-kind').value,el('shift-code').value);
  if(key===preferenceIdentity)return;preferenceIdentity=key;
  const saved=getUiPreferences().colors.find(item=>item.key===key);
  setShiftColorValue(el('shift-color'),saved?.color||'blue');refreshPalette();
}
let pendingShiftSave = null, refreshPalette=()=>{}, activeDate=null;
function markSelectedDate(date){
  activeDate=date;
  for(const cell of el('shift-calendar').querySelectorAll('[data-date]')) {
    const head=cell.querySelector('.shift-day-number');if(!head)continue;
    head.dataset.selected=String(cell.dataset.date===date);
    if(head.tagName==='BUTTON')head.setAttribute('aria-label',`Aggiungi turno il ${dateLabel(cell.dataset.date)}${cell.dataset.date===date?' · giorno selezionato':''}`);
  }
}
function closeSummaryDetail() {
  const key = activeSummaryDetail?.key;
  el('shift-summary-modal').hidden = true;
  activeSummaryDetail = null;
  const currentRow = key && [...el('shift-summary').querySelectorAll('[data-summary-key]')].find(row => row.dataset.summaryKey === key);
  (summaryReturnFocus?.isConnected ? summaryReturnFocus : currentRow)?.focus?.();
}
function showSummaryDetail(key, label, type, daily, totals) {
  activeSummaryDetail = { key, label, type };
  const modal = el('shift-summary-modal');
  const opening=modal.hidden;
  if (opening) summaryReturnFocus = document.activeElement;
  el('shift-summary-dialog-title').textContent = label;
  const total = totals[key] || 0;
  el('shift-summary-dialog-total').textContent = `Totale: ${type === 'counts' ? total : decimalHours(total)}`;
  const breakdown = el('shift-summary-dialog-breakdown'); breakdown.replaceChildren();
  const parts = key === 'non_worked_days' ? summaryGroups.at(-1).fields : key === 'overtime' ?
    [['overtime_gross','Ore oltre le 6h30'], ['shortfall','Ore mancanti alle 6h30',-1], ['compensatory','Riposo compensativo',-1]] : [];
  breakdown.hidden = !parts.length;
  for (const [field, name, sign=1] of parts) {
    const row = document.createElement('div');
    const labelNode = document.createElement('span'); labelNode.textContent = name;
    const amount = document.createElement('strong');
    const value = (totals[field] || 0) * sign;
    amount.textContent = type === 'counts' ? String(value) : decimalHours(value);
    row.append(labelNode, amount); breakdown.append(row);
  }
  const list = el('shift-summary-dialog-list'); list.replaceChildren();
  for (const day of daily || []) {
    const value = day.totals[key] || 0;
    if (value === 0) continue;
    const row = document.createElement('div'); row.className = 'shift-summary-dialog-row';
    const context = document.createElement('div'); context.className = 'shift-summary-dialog-context';
    const date = document.createElement('strong'); date.textContent = formatDate(day.date);
    const causals = document.createElement('small'); causals.textContent = [day.holiday?.name, ...day.causals].filter(Boolean).join(' · ');
    context.append(date, causals);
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
  if (!list.childElementCount) { const empty = document.createElement('p'); empty.className = 'muted'; empty.textContent = 'Nessuna giornata con una quota diversa da zero.'; list.append(empty); }
  modal.hidden = false;
  if(opening)el('shift-summary-dialog-close').focus();
}
function setPane(name) {
  for (const button of document.querySelectorAll('[data-shift-pane]'))
    { const active=button.dataset.shiftPane===name;button.setAttribute('aria-pressed',String(active));
      if(button.getAttribute('role')==='tab'){button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;} }
  for (const pane of ['calendar', 'summary', 'editor']) el(`shift-pane-${pane}`).hidden = pane !== name;
}
const dateLabel = date => formatCivilDate(date);
function bounds() {
  if (view === 'day') return [selected, selected];
  if (view === 'week') { const day = dateOf(selected).getUTCDay(); const start = move(selected, -(day === 0 ? 6 : day - 1)); return [start, move(start, 6)]; }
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
  const monthFrom = selected.slice(0, 7) + '-01';
  const monthTo = iso(new Date(Date.UTC(Number(selected.slice(0, 4)), Number(selected.slice(5, 7)), 0, 12)));
  const request = ++loadRequest;
  if (!silent) el('shift-status').textContent = 'Caricamento turni…';
  try {
    const summaryVisible = !el('shift-pane-summary').hidden;
    const [data, monthData] = await Promise.all([api(`?from=${from}&to=${to}${summaryVisible && from === monthFrom && to === monthTo ? '&detail=1' : ''}`),
      from === monthFrom && to === monthTo || !summaryVisible ? Promise.resolve(null) : api(`?from=${monthFrom}&to=${monthTo}&detail=1`)]);
    if (request !== loadRequest) return false;
    const monthly = monthData || data;
    const snapshot = JSON.stringify([from, to, view, data.items, monthly.totals, monthly.daily_totals, data.special_days]);
    if (silent && snapshot === lastSnapshot) return true;
    lastSnapshot = snapshot;
    items = data.items;
    specialDays = data.special_days || {};
    el('shift-period').textContent = view === 'month' ? formatMonthPeriod(from) : `${dateLabel(from)}${from === to ? '' : ` – ${dateLabel(to)}`}`;
    el('shift-summary-period').textContent = formatMonthPeriod(monthFrom);
    const makeGroup = group => {
      const section = document.createElement('section'); section.className = `shift-summary-block ${group.type || 'breakdown'}`;
      const heading = document.createElement('h4'); heading.textContent = group.title;
      const grid = document.createElement('div'); grid.className = 'shift-summary-values';
      for (const [key, label, daysKey] of group.fields) {
        const row = document.createElement('button'); row.type = 'button'; row.className = 'shift-total';
        row.dataset.summaryKey = key;
        row.setAttribute('aria-label', `${label}, ${group.type === 'counts' ? monthly.totals[key] || 0 : durationLabel(monthly.totals[key])}. Apri il dettaglio per giornata`);
        row.addEventListener('click', () => showSummaryDetail(key, label, group.type, monthly.daily_totals, monthly.totals));
        const labelBox = document.createElement('div'); labelBox.className = 'shift-total-label';
        const title = document.createElement('span'); title.textContent = label; labelBox.append(title);
        if (daysKey) { const days = document.createElement('small'); days.textContent = (monthly.totals[daysKey] || 0)+' giorni'; days.setAttribute('aria-label', `${monthly.totals[daysKey] || 0} giorni`); labelBox.append(days); }
        const number = document.createElement('strong'); number.textContent = group.type === 'counts' ? String(monthly.totals[key] || 0) : decimalHours(monthly.totals[key]);
        row.append(labelBox, number);
        row.setAttribute('aria-haspopup','dialog');
        const hint=document.createElementNS('http://www.w3.org/2000/svg','svg');hint.classList.add('ic','summary-detail-icon');hint.setAttribute('aria-hidden','true');hint.innerHTML='<use href="/icons/sprite.svg#i-list"/>';row.append(hint);
        grid.append(row);
      }
      section.append(heading, grid);
      return section;
    };
    const totalFields = monthly.totals.worked_actual === monthly.totals.paid_total
      ? [['worked_actual', 'Ore lavorate e retribuite']]
      : [['worked_actual', 'Totale ore lavorate'], ['paid_total', 'Totale ore retribuite']];
    const summary = [makeGroup({ title: 'Totali', type: 'primary', fields: [...totalFields, ['overtime', 'Saldo straordinario']] }), ...summaryGroups.slice(0, -1).map(makeGroup)];
    el('shift-summary').replaceChildren(...summary);
    if (activeSummaryDetail) {
      const { key, label, type } = activeSummaryDetail;
      showSummaryDetail(key, label, type, monthly.daily_totals, monthly.totals);
    }
    const summaryActive = !el('shift-pane-summary').hidden;
    const count = summaryActive ? monthly.items.length : items.length;
    el('shift-status').textContent = `${count} ${count === 1 ? 'voce' : 'voci'} ${summaryActive ? 'nel mese' : 'nel periodo'}. Il turno oltre mezzanotte resta nel giorno di servizio in cui inizia.`;
    if(data.unavailable_catalog_dates)el('shift-status').textContent+=` ${data.unavailable_catalog_dates} date della serie senza prospetto: nessun orario inventato.`;
    render(from, to);
    return true;
  } catch (error) { if (!silent && request === loadRequest) el('shift-status').textContent = error.message; return false; }
}
function render(from, to) {
  const host = el('shift-calendar'); host.replaceChildren(); host.className = `shift-calendar ${view}`;
  const grouped = new Map();
  for (const item of items) { const group = grouped.get(item.shift_date) || []; group.push(item); grouped.set(item.shift_date, group); }
  if (view === 'month') {
    for (const [label,name] of [['Lu','Lunedì'],['Ma','Martedì'],['Me','Mercoledì'],['Gi','Giovedì'],['Ve','Venerdì'],['Sa','Sabato'],['Do','Domenica']]) {
      const heading = document.createElement('strong'); heading.className = 'shift-weekday'; heading.textContent = label;heading.setAttribute('aria-label',name);host.append(heading);
    }
    const weekday = dateOf(from).getUTCDay();
    for (let i = 0; i < (weekday === 0 ? 6 : weekday - 1); i++) { const gap = document.createElement('div'); gap.className = 'shift-gap'; host.append(gap); }
  }
  for (let date = from; date <= to; date = move(date, 1)) {
    const day = document.createElement('section'); day.className = 'shift-day';day.dataset.date=date;
    const special = specialDays[date];
    if (special?.holiday) day.classList.add('is-holiday', `is-${special.holiday.type}`);
    if (date === todayInVenice()) day.classList.add('is-today');
    const head = document.createElement(view === 'month' ? 'button' : 'strong');
    head.textContent = view === 'month' ? String(Number(date.slice(-2))) : dateLabel(date);
    if (view === 'month') {
      head.type = 'button'; head.className = 'shift-day-number';
      head.addEventListener('click', () => { selected=date;markSelectedDate(date);reset(); setDate('shift-date', date); setPane('editor'); el('shift-code').focus(); });
    }
    if(view!=='month'){
      head.textContent='';const number=document.createElement('span');number.className='shift-day-number';number.textContent=date.slice(-2);head.append(number,document.createTextNode(dateLabel(date).slice(2)));
    }
    const number=view==='month'?head:head.querySelector('.shift-day-number');
    if (special?.holiday) number.title = special.holiday.name;
    if(date===todayInVenice())number.setAttribute('aria-current','date');
    day.append(head);
    if (special?.holiday && view !== 'month') {
      const badge = document.createElement('small'); badge.className = 'shift-day-type';
      const description = special.holiday.name;
      badge.textContent = view === 'month' ? special.holiday.shortName || 'Festa' : description;
      badge.title = description; badge.setAttribute('aria-label', description);
      day.append(badge);
    }
    for (const item of grouped.get(date) || []) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'shift-chip';
      button.dataset.color = item.color || 'blue';applyShiftColor(button,item.color);
      button.textContent = view === 'month' || !['work', 'missed_rest'].includes(item.kind) ? item.code : `${item.code} · ${item.start_time}–${item.end_time} · ${durationLabel(item.paid_minutes)}`;
      button.setAttribute('aria-label', ['work', 'missed_rest'].includes(item.kind) ? `${item.code}, ${dateLabel(item.shift_date)}, ${item.start_time}–${item.end_time}, ${durationLabel(item.paid_minutes)} retribuite. Apri anteprima` : `${item.code}, ${dateLabel(item.shift_date)}. Apri anteprima`);
      if(view==='month'){const names={rest:'Rip.',comp_rest:'R. comp.',vacation:'Ferie',absence:'Assenza',missed_rest:'M. rip.'};if(names[item.kind])button.textContent=names[item.kind];button.title=item.code;}
      if(item.series_id) {
        const mark=document.createElementNS('http://www.w3.org/2000/svg','svg');mark.classList.add('ic','sm','shift-repeat-icon');mark.setAttribute('aria-hidden','true');
        const use=document.createElementNS('http://www.w3.org/2000/svg','use');use.setAttribute('href','/icons/sprite.svg#i-repeat');mark.append(use);button.prepend(mark);
        button.setAttribute('aria-label',`${button.getAttribute('aria-label')}. Turno di una serie ripetuta`);
      }
      button.addEventListener('click', () => preview(item)); day.append(button);
    }
    if (view !== 'month') {
      const add = document.createElement('button'); add.className = 'shift-add-day'; add.type = 'button'; add.textContent = '+ Aggiungi turno';
      add.addEventListener('click', () => { reset(); setDate('shift-date', date); setPane('editor'); el('shift-code').focus(); }); day.append(add);
    }
    host.append(day);
  }
  markSelectedDate(activeDate);
}
function reset() {
  detailRequest++;
  el('shift-detail').hidden = true; el('shift-detail').replaceChildren();
  el('shift-form').reset(); el('shift-id').value = ''; setDate('shift-date', selected);
  el('shift-id').dataset.series = '';
  preferenceIdentity=null;el('shift-color').value = 'blue';refreshPalette();
  el('shift-review-scope').value = 'single';
  el('shift-delete')?.remove(); el('shift-delete-confirm')?.remove(); el('shift-paid').dataset.reduction = '0';
  el('shift-follow-catalog').checked = false;
  extrasAutomatic = true;
  for(const input of document.querySelectorAll('[data-extra-id]')) input.checked=false;
  el('shift-review-modal').hidden = true; pendingShiftSave = null;
  toggleKind(); suggestPreferredColor();closeCodeOptions();
}
const detailNode = (tag, text, className = '') => {
  const node = document.createElement(tag); node.textContent = text;
  if (className) node.className = className;
  return node;
};
async function showShiftDetail(item) {
  const host = el('shift-detail'), request = ++detailRequest;
  host.hidden = false; host.replaceChildren(detailNode('p', 'Caricamento attività del turno…', 'muted'));
  if (item.kind && !['work', 'missed_rest'].includes(item.kind)) {
    host.replaceChildren(detailNode('h3', `${item.code} · ${dateLabel(item.shift_date)}`),
      detailNode('p', item.note || 'Nessuna corsa programmata.', 'muted'));
    return;
  }
  if (item.code === 'Turno libero' || item.kind === 'missed_rest') {
    const title = detailNode('h3', `${item.kind === 'missed_rest' ? 'Mancato riposo' : 'Turno libero'} · ${dateLabel(item.shift_date)}`);
    const hours = detailNode('p', `${item.start_time}–${item.end_time} · ${durationLabel(item.paid_minutes)} retribuite`);
    const flags = allowanceItems.map(x=>[x.id,x.label])
      .filter(([key]) => item.extras?.[key]).map(([, label]) => label).join(' · ');
    host.replaceChildren(title, hours, detailNode('p', item.note || 'Orario inserito manualmente.', 'muted'));
    if (flags) host.append(detailNode('p', flags, 'shift-detail-source'));
    return;
  }
  try {
    const detail = await api(`/detail?code=${encodeURIComponent(item.code)}&date=${encodeURIComponent(item.shift_date)}`);
    if (request !== detailRequest) return;
    const template = detail.template, header = document.createElement('div'); header.className = 'shift-detail-head';
    const title = detailNode('h3', `${template.codice} · ${template.linea}`);
    const subtitle = detailNode('p', `${dateLabel(item.shift_date)} · ${item.start_time}–${item.end_time} · ${durationLabel(item.paid_minutes)} dal tuo calendario`, 'muted');
    header.append(title, subtitle);
    const metadata = document.createElement('dl'); metadata.className = 'shift-detail-grid';
    for (const [label, value] of [
      ['Turno macchina principale', template.turno_macchina], ['Mezzo nel prospetto', template.mezzo_riferimento],
      ['Pontile di cambio', template.pontile_cambio], ['Cavana', template.cavana]
    ]) {
      if (!value) continue;
      const box = document.createElement('div'); box.append(detailNode('dt', label), detailNode('dd', value)); metadata.append(box);
    }
    const source = detailNode('p', `Fonte: ${detail.source}. Mezzo e cambi possono variare nella giornata effettiva.`, 'shift-detail-source');
    host.replaceChildren(header, metadata, source);
    if (item.note) host.append(detailNode('p', item.note, 'shift-detail-source'));
    const extras = item.extras || {};
    const extrasText = allowanceItems.map(x=>[x.id,x.label])
      .filter(([key]) => extras[key]).map(([key, label]) => `${label}: ${extras[key]}`).join(' · ');
    if (extrasText) host.append(detailNode('p', extrasText, 'shift-detail-source'));
    if (detail.activities.length) {
      host.append(detailNode('h4', 'Attività indicate nel prospetto'));
      const activities = document.createElement('ul'); activities.className = 'shift-activity-list';
      for (const action of detail.activities) activities.append(detailNode('li', action));
      host.append(activities);
    }
    host.append(detailNode('h4', `${detail.tripCount} ${detail.tripCount === 1 ? 'corsa' : 'corse'} associate al turno`));
    if (!detail.trips.length) host.append(detailNode('p', detail.feedMessage || 'Nessuna corsa GTFS associata per questa data.', 'muted'));
    const runs = document.createElement('div'); runs.className = 'shift-run-list';
    for (const trip of detail.trips) {
      const card = document.createElement('details'); card.className = 'shift-run';
      const summary = document.createElement('summary');
      summary.append(detailNode('span', trip.routeId, 'shift-run-line'),
        detailNode('strong', `${trip.start.slice(0, 5)} ${trip.from} → ${trip.end.slice(0, 5)} ${trip.to}`));
      const state = trip.status === 'cambio_da_verificare' ? 'Cambio da verificare' : trip.status === 'tratto' ? 'Tratto del turno' : 'Corsa intera';
      summary.append(detailNode('small', `${trip.machineShift ? `Macchina ${trip.machineShift} · ` : ''}${state}`)); card.append(summary);
      if (trip.note) card.append(detailNode('p', trip.note, 'shift-run-note'));
      const stops = document.createElement('ol'); stops.className = 'shift-run-stops';
      trip.stops.forEach((stop, index) => {
        const item = document.createElement('li');
        const role = index === 0 && trip.changedAtStart ? 'Monta' : index === trip.stops.length - 1 && trip.changedAtEnd ? 'Smonta'
          : stop.timeType === 'arrivo' ? 'Arrivo al capolinea' : 'Partenza';
        item.append(detailNode('time', stop.time.slice(0, 5)), detailNode('span', stop.name), detailNode('small', role)); stops.append(item);
      });
      card.append(stops); runs.append(card);
    }
    host.append(runs);
  } catch (error) {
    if (request === detailRequest) host.replaceChildren(detailNode('p', error.message === 'Dettaglio non presente nel catalogo per questa data.'
      ? 'Questo codice è personale: non è presente una scheda nel prospetto per la data scelta.' : error.message, 'muted'));
    if(request===detailRequest && item.note)host.append(detailNode('p',item.note,'shift-private-note'));
  }
}
async function preview(item) {
  selected=item.shift_date;
  markSelectedDate(item.shift_date);
  reset(); setPane('calendar');
  const task = showShiftDetail(item), request = detailRequest;
  await task;
  if (request !== detailRequest) return;
  const actions = document.createElement('div'); actions.className = 'shift-preview-actions';
  const change = detailNode('button', 'Modifica turno', 'btn btn-primary'); change.type = 'button';
  change.addEventListener('click', () => edit(item));
  const remove = detailNode('button', 'Elimina…', 'btn btn-secondary'); remove.type = 'button';
  remove.addEventListener('click', () => { edit(item); el('shift-delete').click(); });
  const close = detailNode('button', 'Chiudi anteprima', 'btn btn-secondary'); close.type = 'button';
  close.addEventListener('click', () => { detailRequest++; el('shift-detail').hidden = true; });
  const series=detailNode('p',item.series_id ? 'Questo turno fa parte di una serie. In modifica puoi scegliere solo questa data oppure questa e le successive della stessa serie.' : 'Questo turno è singolo: modificarlo non cambia altre date.','shift-series-info');
  el('shift-detail').append(series);
  actions.append(change, remove, close); el('shift-detail').append(actions);
  el('shift-detail').scrollIntoView({ block: 'nearest' });
}
function toggleKind() {
  const work = ['work', 'missed_rest'].includes(el('shift-kind').value);
  const catalogAllowed=el('shift-kind').value==='work';
  el('shift-follow-catalog').disabled=!catalogAllowed;
  document.querySelectorAll('.shift-catalog-field').forEach(field=>{field.hidden=!catalogAllowed;});
  if(!catalogAllowed)el('shift-follow-catalog').checked=false;
  if(!work){for(const id of ['shift-code','shift-start','shift-end','shift-paid'])el(id).value='';fillAllowanceFields({});extrasAutomatic=false;closeCodeOptions();}
  document.querySelectorAll('.shift-work-field').forEach(field => { field.hidden = !work; });
  for (const id of ['shift-start', 'shift-end']) el(id).required = work;
}
function edit(item) {
  reset(); setPane('editor');
  el('shift-id').dataset.series = item.series_id || '';
  for (const [id, value] of Object.entries({ 'shift-id': item.id, 'shift-date': item.shift_date, 'shift-kind': item.kind || 'work', 'shift-code': ['work', 'missed_rest'].includes(item.kind) && !['Turno libero', 'Mancato riposo'].includes(item.code) ? item.code : '',
    'shift-start': item.start_time, 'shift-end': item.end_time, 'shift-paid': ['work', 'missed_rest'].includes(item.kind) ? fmt(item.paid_minutes) : '',
    'shift-note': item.note })) el(id).value = value;
  setShiftColorValue(el('shift-color'),item.color);
  preferenceIdentity=colorPreferenceKey(item.kind,item.code);
  setDate('shift-date', item.shift_date);refreshPalette();
  for(const {id} of allowanceItems) {
    const input=document.querySelector('[data-extra-id="'+id+'"]');
    if(input) input.checked=Boolean(item.extras?.[id]);
  }
  extrasAutomatic = item.extras_auto === true;
  el('shift-paid').dataset.reduction = String(Math.max(0, span() - item.paid_minutes));
  toggleKind();
  el('shift-follow-catalog').checked = false;
  el('shift-review-scope').querySelector('[value="future"]').disabled = !item.series_id;
  const remove = document.createElement('button'); remove.id = 'shift-delete'; remove.type = 'button'; remove.className = 'btn btn-secondary'; remove.textContent = 'Elimina';
  const confirmation = document.createElement('div'); confirmation.id = 'shift-delete-confirm'; confirmation.className = 'shift-delete-confirm'; confirmation.hidden = true;
  const message = detailNode('p', '');
  let deleteScope = 'single';
  const approve = detailNode('button', 'Conferma eliminazione', 'btn btn-primary'); approve.type = 'button';
  const cancelDelete = detailNode('button', 'Annulla', 'btn btn-secondary'); cancelDelete.type = 'button';
  cancelDelete.addEventListener('click', () => { confirmation.hidden = true; remove.focus(); });
  remove.addEventListener('click', () => {
    deleteScope = item.series_id && el('shift-review-scope').value === 'future' ? 'future' : 'single';
    {
      const choice = document.createElement('select'); choice.id = 'shift-delete-scope';
      choice.append(new Option('Solo questo turno','single'));
      if(item.series_id)choice.append(new Option('Questo e i successivi della serie','future'));
      choice.append(new Option('Questo e i successivi con lo stesso codice','future_code'));
      confirmation.replaceChildren(choice, message, approve, cancelDelete);
      choice.addEventListener('change', () => { deleteScope = choice.value; message.textContent = deleteScope === 'future' ? 'Eliminare questo turno e i successivi della stessa serie?' : deleteScope==='future_code' ? `Eliminare tutti i turni ${item.code} da questa data in poi, anche in altre serie?` : 'Eliminare solo questo turno?'; });
    }
    message.textContent = deleteScope === 'future' ? 'Eliminare questo turno e i successivi della stessa serie?' : deleteScope === 'future_code' ? `Eliminare tutti i turni ${item.code} da questa data in poi?` : 'Eliminare solo questo turno?';
    confirmation.hidden = false; approve.focus();
  });
  approve.addEventListener('click', async () => {
    const finish = beginAction(approve, 'Eliminazione…', [...confirmation.querySelectorAll('button,select'), remove]); if (!finish) return;
    try {
      await api(`/${item.id}?scope=${deleteScope}`, { method: 'DELETE' }); reset(); setPane('calendar');
      const refreshed = await load();
      el('shift-status').textContent = refreshed ? 'Turno eliminato. Calendario aggiornato.' : 'Turno eliminato. Aggiornamento del calendario temporaneamente non disponibile.';
      showNotice(el('shift-status').textContent, refreshed ? 'success' : 'warning');
      document.dispatchEvent(new Event('personalshiftschange'));
    } catch (error) { el('shift-status').textContent = error.message; showNotice(error.message, 'error'); }
    finally { finish(); }
  });
  confirmation.append(message, approve, cancelDelete);
  el('shift-form').append(remove, confirmation); el('shift-editor').scrollIntoView({ block: 'nearest' });
}
export function activateShifts(user) { professionalRole = user?.professional_role || 'sailor'; if (!initialized) init(); load(); }
export function refreshActiveShifts() { if (initialized) load({ silent: true }); }
function closeCodeOptions() { el('shift-code-options').hidden = true; el('shift-code').setAttribute('aria-expanded', 'false'); }
const catalogValid=(item,date)=>!date || (!item.valido_dal || date>=item.valido_dal) && (!item.valido_al || date<=item.valido_al);
function showCodeOptions() {
  const host = el('shift-code-options'); host.replaceChildren();
  const query = el('shift-code').value.trim().toUpperCase(), date = dateValue('shift-date');
  // Il menu scorre: mostra tutti i codici validi, senza tagliare dopo i primi dodici.
  const matches = catalog.filter(item => catalogValid(item,date) && item.codice.includes(query));
  for (const item of matches) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'shift-code-option'; button.setAttribute('role', 'option');
    button.textContent = `${item.codice} · ${item.linea}${item.inizio ? ` · ${item.inizio}–${item.fine}` : ''}`;
    button.addEventListener('click', () => { el('shift-code').value = item.codice; applyTemplateFromCatalog();suggestPreferredColor(); closeCodeOptions(); el('shift-start').focus(); });
    host.append(button);
  }
  host.hidden = matches.length === 0; el('shift-code').setAttribute('aria-expanded', String(matches.length > 0));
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
  if(el('shift-kind').value!=='work'){el('shift-follow-catalog').checked=false;return;}
  const date=dateValue('shift-date');
  const template=catalog.find(item=>item.codice.toUpperCase()===el('shift-code').value.trim().toUpperCase() && catalogValid(item,date));
  if (!template){el('shift-follow-catalog').checked=false;applyAutomaticAllowances();return;}
  for(const [field,value] of [['shift-start',template.inizio],['shift-end',template.fine],['shift-paid',template.ore_retribuite]])if(value)el(field).value=value;
  el('shift-paid').dataset.reduction=String(Math.max(0,span()-paid(el('shift-paid').value))||0);
  el('shift-follow-catalog').checked=true;
  applyAutomaticAllowances();
}
function init() {
  initialized = true;
  setupShiftPickers();
  refreshPalette=initShiftPalette(el('shift-color'),el('shift-color-palette'),()=>getUiPreferences().colors);
  document.addEventListener('uipreferenceschange',()=>refreshPalette());
  for (const id of ['shift-review-close', 'shift-review-cancel']) el(id).addEventListener('click', () => { el('shift-review-modal').hidden = true; pendingShiftSave = null; });
  el('shift-forever').addEventListener('change', () => { el('shift-review-until-wrap').hidden = el('shift-forever').checked; updateRepeatPreview(); });
  for(const id of ['shift-interval','shift-until']) for(const event of ['input','change']) el(id).addEventListener(event,updateRepeatPreview);
  el('shift-review-confirm').addEventListener('click', commitReviewedShift);
  const summaryModal = el('shift-summary-modal');
  el('shift-summary-dialog-close').addEventListener('click', closeSummaryDetail);
  summaryModal.addEventListener('click', event => { if (event.target === summaryModal) closeSummaryDetail(); });
  summaryModal.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); closeSummaryDetail(); }
    if (event.key === 'Tab') { event.preventDefault(); el('shift-summary-dialog-close').focus(); }
  });
  document.querySelectorAll('[data-shift-pane]').forEach(button => button.addEventListener('click', () => {
    if(button.dataset.shiftPane==='editor'&&!el('shift-pane-editor').hidden){el('shift-date').focus();return;}
    if (button.dataset.shiftPane === 'editor') reset();
    setPane(button.dataset.shiftPane);
    if (button.dataset.shiftPane === 'summary') load({ silent: true });
  }));
  el('shift-tab-calendar').parentElement.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();
    const name=event.key==='Home'?'calendar':event.key==='End'?'summary':event.target.dataset.shiftPane==='calendar'?'summary':'calendar';
    setPane(name);el('shift-tab-'+name).focus();if(name==='summary')load({silent:true});
  });
  api('/catalog').then(data => {
    catalog=data.items;
    allowanceRules=data.allowances||[];
    allowanceItems=data.allowanceItems||[MEAL_ALLOWANCE];
    summaryGroups[2].fields=allowanceItems.map(x=>[x.id,x.label]);
    createDynamicAllowanceFields();
    applyTemplateFromCatalog();
    load({silent:true});
    if (document.activeElement === el('shift-code')) showCodeOptions();
  }).catch(() => { el('shift-status').textContent = 'Catalogo turni non disponibile; puoi comunque inserire un turno manualmente.'; });
  el('shift-kind').addEventListener('change', () => { toggleKind();applyTemplateFromCatalog();suggestPreferredColor(); });
  el('shift-code').addEventListener('focus', showCodeOptions);
  el('shift-code').addEventListener('input', () => { showCodeOptions(); applyTemplateFromCatalog();suggestPreferredColor(); });
  el('shift-date').addEventListener('change', applyTemplateFromCatalog);
  el('shift-code').addEventListener('keydown', event => { if (event.key === 'Escape') closeCodeOptions(); });
  document.addEventListener('click', event => { if (!event.target.closest('.shift-code-search')) closeCodeOptions(); });
  el('shift-paid').addEventListener('input', () => { el('shift-follow-catalog').checked = false; const amount = paid(el('shift-paid').value); if (Number.isFinite(amount)) el('shift-paid').dataset.reduction = String(Math.max(0, span() - amount)); if (!el('shift-id').value && el('shift-kind').value === 'work') applyAutomaticAllowances(); });
  for (const id of ['shift-start', 'shift-end']) el(id).addEventListener('change', () => {
    el('shift-follow-catalog').checked = false;
    const duration = span(), reduction = Number(el('shift-paid').dataset.reduction || 0);
    if (Number.isFinite(duration) && el('shift-paid').value) el('shift-paid').value = fmt(Math.max(0, duration - reduction));
    if (!el('shift-id').value && el('shift-kind').value === 'work') applyAutomaticAllowances();
  });
  document.querySelectorAll('[data-shift-view]').forEach(button => button.addEventListener('click', () => {
    view = button.dataset.shiftView;
    document.querySelectorAll('[data-shift-view]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    load();
  }));
  el('shift-today').addEventListener('click', () => { selected = todayInVenice();activeDate=selected;load(); });
  for (const [id, sign] of [['shift-prev', -1], ['shift-next', 1]]) el(id).addEventListener('click', () => {
    if (view === 'month') { const date = dateOf(selected); date.setUTCMonth(date.getUTCMonth() + sign, 1); selected = iso(date); }
    else selected = move(selected, sign * (view === 'week' ? 7 : 1));
    load();
  });
  el('shift-cancel').addEventListener('click', () => { reset(); setPane('calendar'); });
  el('shift-form').addEventListener('submit', event => {
    event.preventDefault();
    const id = el('shift-id').value;
    const input = { shift_date: dateValue('shift-date'), kind: el('shift-kind').value, code: el('shift-code').value.trim().toUpperCase(),
      start_time: el('shift-start').value, end_time: el('shift-end').value, paid_minutes: el('shift-paid').value ? paid(el('shift-paid').value) : null,
      extras:Object.fromEntries([...document.querySelectorAll('[data-extra-id]')].map(input=>[input.dataset.extraId,Number(input.checked)])),
      extras_auto:extrasAutomatic,
      note: el('shift-note').value.trim(), color: el('shift-color').value,
      follow_catalog: el('shift-kind').value==='work' && el('shift-follow-catalog').checked };
    pendingShiftSave = { id, input };
    const details = el('shift-review-data'); details.replaceChildren();
    const working = ['work','missed_rest'].includes(input.kind);
    for (const [label, value] of [['Data', formatDate(input.shift_date)], ['Giornata', el('shift-kind').selectedOptions[0].textContent],
      ...(working ? [['Turno', input.code || 'Turno libero']] : []), ...(working ? [['Orario', `${input.start_time}–${input.end_time}`], ['Retribuite', durationLabel(input.paid_minutes ?? span())]] : []),
      ['Serie', id ? el('shift-id').dataset.series ? 'Turno ripetuto' : 'Turno singolo' : 'Da scegliere qui sotto'],
      ['Colore', el('shift-color').selectedOptions[0].textContent], ...(input.note ? [['Nota privata', input.note]] : [])]) {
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
    await refreshUiPreferences().catch(()=>{});
    selected = input.shift_date; reset(); setPane('calendar'); const refreshed = await load();
    el('shift-status').textContent = refreshed ? 'Turno salvato. Calendario aggiornato.' : 'Turno salvato. Aggiornamento del calendario temporaneamente non disponibile.';
    showNotice(el('shift-status').textContent, refreshed ? 'success' : 'warning');
    document.dispatchEvent(new Event('personalshiftschange'));
  } catch (error) { el('shift-review-error').textContent = error.message; el('shift-review-error').hidden = false; showNotice(error.message, 'error'); }
  finally { finish(); }
}
