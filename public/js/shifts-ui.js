// Calendario personale: tutte le richieste sono limitate all'utente della sessione sul server.
const el = id => document.getElementById(id);
const dateOf = value => new Date(`${value}T12:00:00Z`);
const iso = date => date.toISOString().slice(0, 10);
const move = (date, days) => { const result = dateOf(date); result.setUTCDate(result.getUTCDate() + days); return iso(result); };
const pad = n => String(n).padStart(2, '0');
const fmt = n => n == null ? 'Da completare' : `${Math.floor(n / 60)}:${pad(n % 60)}`;
const paid = value => { const match = /^(\d{1,2}):([0-5]\d)$/.exec(value); return match ? Number(match[1]) * 60 + Number(match[2]) : NaN; };
const labels = { worked: 'Retribuite', night: 'Notturne', overtime: 'Straordinario', festive: 'Festive', festive_night: 'Notturne festive', festive_overtime: 'Straordinario festivo' };
let selected = iso(new Date()), view = 'month', items = [], catalog = [], initialized = false;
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
    el('shift-period').textContent = view === 'month' ? dateOf(from).toLocaleDateString('it-IT', { timeZone: 'UTC', month: 'long', year: 'numeric' }) : `${dateLabel(from)}${from === to ? '' : ` – ${dateLabel(to)}`}`;
    el('shift-summary').replaceChildren(...Object.entries(labels).map(([key, label]) => {
      const card = document.createElement('div'); card.className = 'shift-total';
      const title = document.createElement('span'); title.textContent = label;
      const number = document.createElement('strong'); number.textContent = fmt(data.totals[key]);
      card.append(title, number); return card;
    }));
    el('shift-status').textContent = data.totals.night == null ? 'Fasce da completare: indica gli orari delle pause per i turni con ore retribuite inferiori alla presenza.' : `${items.length} ${items.length === 1 ? 'turno' : 'turni'} nel periodo.`;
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
    const head = document.createElement(view === 'month' ? 'button' : 'strong');
    head.textContent = view === 'month' ? String(Number(date.slice(-2))) : dateLabel(date);
    if (view === 'month') {
      head.type = 'button'; head.className = 'shift-day-number'; head.setAttribute('aria-label', `Aggiungi turno il ${dateLabel(date)}`);
      head.addEventListener('click', () => { reset(); el('shift-date').value = date; el('shift-editor').open = true; el('shift-code').focus(); });
    }
    day.append(head);
    for (const item of grouped.get(date) || []) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'shift-chip';
      button.textContent = view === 'month' ? item.code : `${item.code} · ${item.start_time}–${item.end_time} · ${fmt(item.paid_minutes)} h`;
      button.setAttribute('aria-label', `${item.code}, ${dateLabel(item.shift_date)}, ${item.start_time}–${item.end_time}, ${fmt(item.paid_minutes)} ore retribuite. Modifica turno`);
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
  el('shift-delete')?.remove();
}
function edit(item) {
  reset(); el('shift-editor').open = true; el('shift-editor').querySelector('summary').textContent = `Modifica ${item.code} · ${dateLabel(item.shift_date)}`;
  for (const [id, value] of Object.entries({ 'shift-id': item.id, 'shift-date': item.shift_date, 'shift-code': item.code,
    'shift-start': item.start_time, 'shift-end': item.end_time, 'shift-paid': fmt(item.paid_minutes),
    'shift-break-start': item.break_start || '', 'shift-break-end': item.break_end || '', 'shift-note': item.note })) el(id).value = value;
  el('shift-repeat-wrap').hidden = true; el('shift-until-wrap').hidden = true;
  el('shift-scope-wrap').hidden = false;
  el('shift-scope').querySelector('[value="future"]').disabled = !item.series_id;
  const remove = document.createElement('button'); remove.id = 'shift-delete'; remove.type = 'button'; remove.className = 'btn btn-secondary'; remove.textContent = 'Elimina';
  remove.addEventListener('click', async () => {
    const scope = item.series_id ? el('shift-scope').value : 'single';
    if (!confirm(scope === 'future' ? 'Eliminare questo turno e i successivi della stessa serie?' : scope === 'future_code' ? `Eliminare tutti i turni ${item.code} da questa data in poi?` : 'Eliminare questo turno?')) return;
    try { await api(`/${item.id}?scope=${scope}`, { method: 'DELETE' }); reset(); el('shift-editor').open = false; await load(); }
    catch (error) { el('shift-status').textContent = error.message; }
  });
  el('shift-form').append(remove); el('shift-editor').scrollIntoView({ block: 'nearest' });
}
export function activateShifts() { if (!initialized) init(); load(); }
function init() {
  initialized = true;
  api('/catalog').then(data => {
    catalog = data.items;
    el('shift-codes').replaceChildren(...catalog.map(item => { const option = document.createElement('option'); option.value = item.codice; option.label = item.linea; return option; }));
    applyTemplate();
  }).catch(() => { el('shift-status').textContent = 'Catalogo turni non disponibile; puoi comunque inserire un turno manualmente.'; });
  const applyTemplate = () => {
    const date = el('shift-date').value;
    const template = catalog.find(item => item.codice.toUpperCase() === el('shift-code').value.trim().toUpperCase() && date >= item.valido_dal && date <= item.valido_al);
    if (!template) return;
    for (const [field, value] of [['shift-start', template.inizio], ['shift-end', template.fine], ['shift-paid', template.ore_retribuite],
      ['shift-break-start', template.pausa_inizio], ['shift-break-end', template.pausa_fine]]) if (value) el(field).value = value;
  };
  el('shift-code').addEventListener('input', applyTemplate);
  el('shift-code').addEventListener('change', applyTemplate);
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
    const input = { shift_date: el('shift-date').value, code: el('shift-code').value.trim().toUpperCase(),
      start_time: el('shift-start').value, end_time: el('shift-end').value, paid_minutes: paid(el('shift-paid').value),
      break_start: el('shift-break-start').value || null, break_end: el('shift-break-end').value || null,
      note: el('shift-note').value.trim(), repeat: el('shift-repeat').value,
      until: el('shift-until').value || el('shift-date').value, scope: el('shift-scope').value };
    const submit = event.submitter; submit.disabled = true;
    try { await api(id ? `/${id}` : '/', { method: id ? 'PUT' : 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
      selected = input.shift_date; reset(); el('shift-editor').open = false; await load(); }
    catch (error) { el('shift-status').textContent = error.message; }
    finally { submit.disabled = false; }
  });
}
