// Calendario personale: tutte le richieste sono limitate all'utente della sessione sul server.
import { setupShiftPickers } from './shift-pickers.js';
const el = id => document.getElementById(id);
const dateOf = value => new Date(`${value}T12:00:00Z`);
const iso = date => date.toISOString().slice(0, 10);
const move = (date, days) => { const result = dateOf(date); result.setUTCDate(result.getUTCDate() + days); return iso(result); };
const pad = n => String(n).padStart(2, '0');
const fmt = n => n == null ? 'Da completare' : `${n < 0 ? '−' : ''}${Math.floor(Math.abs(n) / 60)}:${pad(Math.abs(n) % 60)}`;
const paid = value => { const match = /^(\d{1,2}):([0-5]\d)$/.exec(value); return match ? Number(match[1]) * 60 + Number(match[2]) : NaN; };
const span = () => { const start = paid(el('shift-start').value), end = paid(el('shift-end').value); return Number.isFinite(start) && Number.isFinite(end) && start !== end ? (end <= start ? end + 1440 : end) - start : NaN; };
const summaryGroups = [
  { title: 'Ore e saldo', fields: [['worked', 'Lavorate'], ['night', 'Notturne da orario'], ['overtime', 'Saldo straordinario']] },
  { title: 'Calcolo del saldo', fields: [['overtime_gross', 'Oltre 6h30'], ['shortfall', 'Sotto 6h30'], ['compensatory', 'Riposi compensativi']] },
  { title: 'Domeniche', fields: [['sunday', 'Lavorate di domenica'], ['sunday_night', 'Notturne di domenica'], ['sunday_overtime', 'Oltre 6h30 di domenica']] },
  { title: 'Festività nazionali e territoriali', fields: [['festive', 'Lavorate festive'], ['festive_night', 'Notturne festive'], ['festive_overtime', 'Oltre 6h30 festive']] }
];
let selected = iso(new Date()), view = 'month', items = [], catalog = [], specialDays = {}, initialized = false;
const dateLabel = date => dateOf(date).toLocaleDateString('it-IT', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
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
async function load() {
  const [from, to] = bounds();
  el('shift-status').textContent = 'Caricamento turni…';
  try {
    const data = await api(`?from=${from}&to=${to}`);
    items = data.items;
    specialDays = data.special_days || {};
    el('shift-period').textContent = view === 'month' ? dateOf(from).toLocaleDateString('it-IT', { timeZone: 'UTC', month: 'long', year: 'numeric' }) : `${dateLabel(from)}${from === to ? '' : ` – ${dateLabel(to)}`}`;
    const summary = [];
    for (const group of summaryGroups) {
      const heading = document.createElement('h3'); heading.className = 'shift-summary-heading'; heading.textContent = group.title; summary.push(heading);
      for (const [key, label] of group.fields) {
        const card = document.createElement('div'); card.className = 'shift-total';
        const title = document.createElement('span'); title.textContent = label;
        const number = document.createElement('strong'); number.textContent = fmt(data.totals[key]);
        card.append(title, number); summary.push(card);
      }
    }
    el('shift-summary').replaceChildren(...summary);
    el('shift-status').textContent = `${items.length} ${items.length === 1 ? 'voce' : 'voci'} nel periodo. Il saldo sottrae le ore sotto 6h30 e i riposi compensativi. Le fasce domenicali e festive sono dettagli delle ore lavorate; se coincidono, compaiono in entrambe.`;
    render(from, to);
  } catch (error) { el('shift-status').textContent = error.message; }
}
function render(from, to) {
  const host = el('shift-calendar'); host.replaceChildren(); host.className = `shift-calendar ${view}`;
  const grouped = new Map();
  for (const item of items) { const group = grouped.get(item.shift_date) || []; group.push(item); grouped.set(item.shift_date, group); }
  if (view === 'month') {
    for (const label of ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom']) {
      const heading = document.createElement('strong'); heading.className = 'shift-weekday'; heading.textContent = label; host.append(heading);
    }
    const weekday = dateOf(from).getUTCDay();
    for (let i = 0; i < (weekday === 0 ? 6 : weekday - 1); i++) { const gap = document.createElement('div'); gap.className = 'shift-gap'; host.append(gap); }
  }
  for (let date = from; date <= to; date = move(date, 1)) {
    const day = document.createElement('section'); day.className = 'shift-day';
    const special = specialDays[date];
    if (special?.holiday) day.classList.add('is-holiday');
    else if (special?.sunday) day.classList.add('is-sunday');
    const head = document.createElement(view === 'month' ? 'button' : 'strong');
    head.textContent = view === 'month' ? String(Number(date.slice(-2))) : dateLabel(date);
    if (view === 'month') {
      head.type = 'button'; head.className = 'shift-day-number'; head.setAttribute('aria-label', `Aggiungi turno il ${dateLabel(date)}`);
      head.addEventListener('click', () => { reset(); el('shift-date').value = date; el('shift-editor').open = true; el('shift-code').focus(); });
    }
    day.append(head);
    if (special) {
      const badge = document.createElement('small'); badge.className = 'shift-day-type';
      const description = special.holiday ? `${special.holiday.name}${special.sunday ? '; anche domenica' : ''}` : 'Domenica';
      badge.textContent = view === 'month' && special.holiday ? `Festa${special.sunday ? ' · Dom' : ''}` : description;
      badge.title = description; badge.setAttribute('aria-label', description);
      day.append(badge);
    }
    for (const item of grouped.get(date) || []) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'shift-chip';
      button.textContent = view === 'month' || item.kind !== 'work' ? item.code : `${item.code} · ${item.start_time}–${item.end_time} · ${fmt(item.paid_minutes)} h`;
      button.setAttribute('aria-label', item.kind === 'work' ? `${item.code}, ${dateLabel(item.shift_date)}, ${item.start_time}–${item.end_time}, ${fmt(item.paid_minutes)} ore lavorate. Modifica turno` : `${item.code}, ${dateLabel(item.shift_date)}. Modifica voce`);
      button.addEventListener('click', () => edit(item)); day.append(button);
    }
    if (view !== 'month') {
      const add = document.createElement('button'); add.className = 'shift-add-day'; add.type = 'button'; add.textContent = '+ Aggiungi turno';
      add.addEventListener('click', () => { reset(); el('shift-date').value = date; el('shift-editor').open = true; el('shift-code').focus(); }); day.append(add);
    }
    host.append(day);
  }
}
function reset() {
  el('shift-form').reset(); el('shift-id').value = ''; el('shift-date').value = selected;
  el('shift-editor').querySelector('summary').textContent = 'Inserisci un turno';
  el('shift-repeat-wrap').hidden = false; el('shift-until-wrap').hidden = false; el('shift-scope-wrap').hidden = true;
  el('shift-delete')?.remove(); el('shift-paid').dataset.reduction = '0';
  toggleKind(); closeCodeOptions();
}
function toggleKind() {
  const work = el('shift-kind').value === 'work';
  document.querySelectorAll('.shift-work-field').forEach(field => { field.hidden = !work; });
  for (const id of ['shift-code', 'shift-start', 'shift-end']) el(id).required = work;
}
function edit(item) {
  reset(); el('shift-editor').open = true; el('shift-editor').querySelector('summary').textContent = `Modifica ${item.code} · ${dateLabel(item.shift_date)}`;
  for (const [id, value] of Object.entries({ 'shift-id': item.id, 'shift-date': item.shift_date, 'shift-kind': item.kind || 'work', 'shift-code': item.kind === 'work' ? item.code : '',
    'shift-start': item.start_time, 'shift-end': item.end_time, 'shift-paid': item.kind === 'work' ? fmt(item.paid_minutes) : '',
    'shift-note': item.note })) el(id).value = value;
  el('shift-paid').dataset.reduction = String(Math.max(0, span() - item.paid_minutes));
  toggleKind();
  el('shift-repeat-wrap').hidden = true; el('shift-until-wrap').hidden = true;
  el('shift-scope-wrap').hidden = false;
  el('shift-scope').querySelector('[value="future"]').disabled = !item.series_id;
  const remove = document.createElement('button'); remove.id = 'shift-delete'; remove.type = 'button'; remove.className = 'btn btn-secondary'; remove.textContent = 'Elimina';
  remove.addEventListener('click', async () => {
    const scope = el('shift-scope').value;
    if (!confirm(scope === 'future' ? 'Eliminare questo turno e i successivi della stessa serie?' : scope === 'future_code' ? `Eliminare tutti i turni ${item.code} da questa data in poi?` : 'Eliminare questo turno?')) return;
    try { await api(`/${item.id}?scope=${scope}`, { method: 'DELETE' }); reset(); el('shift-editor').open = false; await load(); }
    catch (error) { el('shift-status').textContent = error.message; }
  });
  el('shift-form').append(remove); el('shift-editor').scrollIntoView({ block: 'nearest' });
}
export function activateShifts() { if (!initialized) init(); load(); }
function closeCodeOptions() { el('shift-code-options').hidden = true; el('shift-code').setAttribute('aria-expanded', 'false'); }
function showCodeOptions() {
  const host = el('shift-code-options'); host.replaceChildren();
  const query = el('shift-code').value.trim().toUpperCase(), date = el('shift-date').value;
  const matches = catalog.filter(item => (!date || date >= item.valido_dal && date <= item.valido_al) && item.codice.includes(query)).slice(0, 12);
  for (const item of matches) {
    const button = document.createElement('button'); button.type = 'button'; button.className = 'shift-code-option'; button.setAttribute('role', 'option');
    button.textContent = `${item.codice} · ${item.linea}${item.inizio ? ` · ${item.inizio}–${item.fine}` : ''}`;
    button.addEventListener('click', () => { el('shift-code').value = item.codice; applyTemplateFromCatalog(); closeCodeOptions(); el('shift-start').focus(); });
    host.append(button);
  }
  host.hidden = matches.length === 0; el('shift-code').setAttribute('aria-expanded', String(matches.length > 0));
}
function applyTemplateFromCatalog() {
  const date = el('shift-date').value;
  const template = catalog.find(item => item.codice.toUpperCase() === el('shift-code').value.trim().toUpperCase() && date >= item.valido_dal && date <= item.valido_al);
  if (!template) return;
  for (const [field, value] of [['shift-start', template.inizio], ['shift-end', template.fine], ['shift-paid', template.ore_retribuite]]) if (value) el(field).value = value;
  el('shift-paid').dataset.reduction = String(Math.max(0, span() - paid(el('shift-paid').value)) || 0);
}
function init() {
  initialized = true;
  setupShiftPickers();
  api('/catalog').then(data => {
    catalog = data.items;
    applyTemplateFromCatalog();
    if (document.activeElement === el('shift-code')) showCodeOptions();
  }).catch(() => { el('shift-status').textContent = 'Catalogo turni non disponibile; puoi comunque inserire un turno manualmente.'; });
  el('shift-kind').addEventListener('change', toggleKind);
  el('shift-code').addEventListener('focus', showCodeOptions);
  el('shift-code').addEventListener('input', () => { showCodeOptions(); applyTemplateFromCatalog(); });
  el('shift-code').addEventListener('keydown', event => { if (event.key === 'Escape') closeCodeOptions(); });
  document.addEventListener('click', event => { if (!event.target.closest('.shift-code-search')) closeCodeOptions(); });
  el('shift-paid').addEventListener('input', () => { const amount = paid(el('shift-paid').value); if (Number.isFinite(amount)) el('shift-paid').dataset.reduction = String(Math.max(0, span() - amount)); });
  for (const id of ['shift-start', 'shift-end']) el(id).addEventListener('change', () => {
    const duration = span(), reduction = Number(el('shift-paid').dataset.reduction || 0);
    if (Number.isFinite(duration) && el('shift-paid').value) el('shift-paid').value = fmt(Math.max(0, duration - reduction));
  });
  el('shift-view').addEventListener('change', () => { view = el('shift-view').value; load(); });
  el('shift-today').addEventListener('click', () => { selected = iso(new Date()); load(); });
  for (const [id, sign] of [['shift-prev', -1], ['shift-next', 1]]) el(id).addEventListener('click', () => {
    if (view === 'month') { const date = dateOf(selected); date.setUTCMonth(date.getUTCMonth() + sign, 1); selected = iso(date); }
    else selected = move(selected, sign * (view === 'week' ? 7 : 1));
    load();
  });
  el('shift-cancel').addEventListener('click', () => { reset(); el('shift-editor').open = false; });
  el('shift-form').addEventListener('submit', async event => {
    event.preventDefault();
    const id = el('shift-id').value;
    const input = { shift_date: el('shift-date').value, kind: el('shift-kind').value, code: el('shift-code').value.trim().toUpperCase(),
      start_time: el('shift-start').value, end_time: el('shift-end').value, paid_minutes: el('shift-paid').value ? paid(el('shift-paid').value) : null,
      note: el('shift-note').value.trim(), interval_days: el('shift-interval').value,
      until: el('shift-until').value || el('shift-date').value, scope: el('shift-scope').value };
    const submit = event.submitter; submit.disabled = true;
    try { await api(id ? `/${id}` : '/', { method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      selected = input.shift_date; reset(); el('shift-editor').open = false; await load(); }
    catch (error) { el('shift-status').textContent = error.message; }
    finally { submit.disabled = false; }
  });
}
