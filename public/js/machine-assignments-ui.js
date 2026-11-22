import { formatDate, setupShiftPickers, toIsoDate } from './shift-pickers.js';
import { veniceClock } from './schedule-motion.js';
import { transitAlertCopy } from './transit-alert-copy.js';
import { askConfirm, showNotice, beginAction } from './ui-feedback.js';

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
  current = data; loadedAt = Date.now();
  const byMachine = new Map(data.assignments.map(item => [item.machine_code, item]));
  $('machine-assignments-status').textContent = `${data.assignments.length} ${data.assignments.length === 1 ? 'barca assegnata' : 'barche assegnate'} per il servizio ${data.serviceDate}.`;
  $('machine-assignments-list').innerHTML = data.machines.map(code => {
    const item = byMachine.get(code);
    return `<div class="machine-assignment-row"><strong>${esc(code)}</strong><span>${item ? esc(item.nome) : 'Barca non assegnata'}</span>${item ? `<small>Inserita da ${esc(item.editor_nome)} ${esc(item.editor_cognome)}</small>` : ''}</div>`;
  }).join('') || '<p class="muted">Nessun turno macchina previsto per questa data.</p>';
  $('machine-code').innerHTML = '<option value="">Scegli il turno</option>' + data.machines.map(code => `<option value="${esc(code)}">${esc(code)}</option>`).join('');
  $('machine-boat').innerHTML = '<option value="">Scegli la barca</option>' + data.boats.map(boat => `<option value="${boat.id}">${esc(boat.nome)}</option>`).join('');
  $('machine-clear').disabled = true;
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
    const home = $('home-transit-alert'), detail = $('home-transit-detail'), panel = $('schedule-transit-alerts');
    const level = data.blocked || data.replacement ? 'blocked' : data.unknown || data.unassigned || data.unresolved || !data.forecast_available ? 'unknown' : 'clear';
    home.dataset.alert = level;
    home.textContent = data.blocked ? `${data.blocked} ${data.blocked === 1 ? 'transito oltre soglia' : 'transiti oltre soglia'}${data.replacement ? ` · ${data.replacement} ${data.replacement === 1 ? 'tratta con altra unità' : 'tratte con altra unità'}` : ''}`
      : data.replacement ? `${data.replacement} ${data.replacement === 1 ? 'tratta con altra unità necessaria' : 'tratte con altra unità necessaria'}`
      : data.unknown ? `${data.unknown} ${data.unknown === 1 ? 'transito da verificare' : 'transiti da verificare'}`
        : data.unassigned ? `${data.unassigned} ${data.unassigned === 1 ? 'macchina senza barca' : 'macchine senza barca'}`
        : data.unresolved ? `${data.unresolved} ${data.unresolved === 1 ? 'corsa con macchina da verificare' : 'corse con macchina da verificare'}`
          : !data.forecast_available ? 'Previsione da verificare'
          : 'Nessun superamento previsto';
    $('home-transit-places').textContent = Object.entries(data.byLocation || {}).map(([location, counts]) =>
      `${location}: ${counts.blocked ? `${counts.blocked} oltre soglia` : counts.replacement ? `${counts.replacement} con altra unità` : counts.unknown ? `${counts.unknown} da verificare` : counts.assessed ? 'regolari' : 'nessun passaggio'}`).join(' · ')
      + (data.unassigned ? ` · ${data.unassigned} senza barca` : '');
    const first = data.items[0];
    detail.textContent = first ? `${first.boat} · ${first.machine}${first.personnel ? ` / ${first.personnel}` : ''} · ${first.location} · ${when(first.from)}`
      : data.unassigned ? 'Assegna le barche per completare il controllo'
        : data.unresolved ? 'Controlla le associazioni dei turni nel prospetto'
        : 'Transiti valutati con i dati disponibili';
    const notes = [];
    if (data.unassigned) notes.push(`<p class="schedule-alert-note">Barca non assegnata: ${esc(data.unassignedMachines?.join(', ') || data.unassigned)}. Il transito non è valutabile.</p>`);
    if (data.unresolved) notes.push(`<p class="schedule-alert-note">${data.unresolved} corse hanno una macchina non determinabile dagli orari e dai turni: verifica il prospetto prima di valutare i transiti.</p>`);
    if (!data.forecast_available) notes.push('<p class="schedule-alert-note">Previsione marea non disponibile: gli orari futuri richiedono una verifica diretta.</p>');
    const byDate = new Map();
    for (const item of data.items) byDate.set(item.serviceDate, [...(byDate.get(item.serviceDate) || []), item]);
    panel.innerHTML = notes.join('') + (data.items.length ? [...byDate].map(([date, items]) =>
      `<section class="schedule-alert-day"><h4>${esc(dateLabel(date))}</h4><div class="schedule-alert-list">${items.map(item => {
        const clickable = item.kind === 'corsa' && item.tripId;
        const copy = transitAlertCopy(item);
        return `<${clickable ? 'button' : 'article'} class="schedule-alert-item" data-alert="${item.status}" data-kind="${item.kind}"${clickable ? ` type="button" data-trip="${esc(item.tripId)}" data-service-date="${esc(item.serviceDate)}" aria-label="Apri sulla mappa la corsa ${esc(item.machine)} a ${esc(item.location)}"` : ''}><div class="schedule-alert-head"><strong>${clock(item.from)}–${clock(item.to)} · ${esc(item.location)}</strong><span class="schedule-alert-state">${item.status === 'replacement' ? 'Altra unità' : item.status === 'blocked' ? 'Oltre soglia' : item.threshold == null ? 'Soglia assente' : 'Da verificare'}</span></div><span>${esc(item.boat)} · ${esc(lineLabel(item.line))}</span><small>${esc(item.machine)}${item.personnel ? ` · Personale ${esc(item.personnel)}` : ''}</small><div class="schedule-alert-meta"><span class="schedule-alert-kind">${item.kind === 'vuoto_stimato' ? 'A vuoto' : 'Corsa'}</span><span>${esc(item.direction)}</span><small>${item.threshold != null ? `Soglia ${item.threshold} cm` : 'Soglia da inserire nel CSV'}</small></div><small class="schedule-alert-instruction">${esc(copy.short)}. ${esc(copy.detail)}</small>${clickable ? '<span class="schedule-alert-open">Apri sulla mappa →</span>' : ''}</${clickable ? 'button' : 'article'}>`;
      }).join('')}</div></section>`).join('')
      : '<p class="muted">Nessun transito critico o incerto nelle prossime 3 ore per le barche assegnate.</p>');
    if (detailed && data.blocked + data.replacement + data.unknown > data.items.length)
      panel.insertAdjacentHTML('beforeend', `<p class="muted">Altri ${data.blocked + data.replacement + data.unknown - data.items.length} passaggi da verificare nel periodo.</p>`);
  } catch {
    if (request !== alertRequest) return;
    tripAlerts = [];
    document.dispatchEvent(new Event('transitalertschange'));
    $('home-transit-alert').textContent = 'Controllo transiti non disponibile';
    $('home-transit-alert').dataset.alert = 'unknown';
    $('home-transit-places').textContent = 'Tronchetto e Guglie: dati non disponibili';
    $('home-transit-detail').textContent = 'Riprova più tardi';
    $('schedule-transit-alerts').textContent = 'Dati non disponibili. Controlla manualmente la marea.';
  }
}

export function setAssignmentRole(nextRole) {
  role = nextRole;
  $('machine-assignments-form').hidden = role !== 'admin';
}

export function initMachineAssignments(callback) {
  onUpdate = callback;
  setupShiftPickers([['machine-service-date', 'date']]);
  $('machine-service-date').value = formatDate(veniceClock().date);
  $('machine-service-date').addEventListener('change', () => loadMachineAssignments().catch(error => {
    $('machine-assignments-status').textContent = error.message;
    $('machine-assignments-list').replaceChildren();
  }));
  $('machine-code').addEventListener('change', () => {
    const item = current?.assignments.find(row => row.machine_code === $('machine-code').value);
    $('machine-boat').value = item ? String(item.boat_id) : '';
    $('machine-clear').disabled = !item;
  });
  $('machine-assignments-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (role !== 'admin') return;
    const button = event.submitter || event.currentTarget.querySelector('[type="submit"]'), date = toIsoDate($('machine-service-date').value), code = $('machine-code').value;
    if (button.disabled) return;
    const boatId = Number($('machine-boat').value);
    const boatName = $('machine-boat').selectedOptions[0]?.textContent || 'imbarcazione selezionata';
    if (!await askConfirm(`Associare ${boatName} al turno macchina ${code} del ${dateLabel(date)}?`, 'Salva assegnazione')) return;
    const finish = beginAction(button, 'Salvataggio…', document.querySelectorAll('#machine-assignments-form input,#machine-assignments-form select,#machine-assignments-form button')); if (!finish) return;
    let saved = false;
    try {
      const response = await fetch(`/api/machine-boats/${encodeURIComponent(code)}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ service_date: date, boat_id: boatId })
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Salvataggio non riuscito.');
      saved = true;
      await loadMachineAssignments(date); await refreshTransitAlerts();
      $('machine-code').value = code; $('machine-code').dispatchEvent(new Event('change'));
      showNotice('Imbarcazione assegnata al turno macchina.');
    } catch (error) { const message = saved ? 'Assegnazione salvata. Aggiornamento della vista temporaneamente non disponibile.' : error.message; $('machine-assignments-status').textContent = message; showNotice(message, saved ? 'warning' : 'error'); }
    finally { finish(); $('machine-clear').disabled = !current?.assignments.some(item => item.machine_code === $('machine-code').value); }
  });
  $('machine-clear').addEventListener('click', async () => {
    if (role !== 'admin') return;
    const date = toIsoDate($('machine-service-date').value), code = $('machine-code').value;
    if (!code || !await askConfirm(`Rimuovere l’imbarcazione dal turno ${code} del ${dateLabel(date)}?`, 'Rimuovi assegnazione')) return;
    const finish = beginAction($('machine-clear'), 'Rimozione…', document.querySelectorAll('#machine-assignments-form input,#machine-assignments-form select,#machine-assignments-form button')); if (!finish) return;
    let saved = false;
    try {
      const response = await fetch(`/api/machine-boats/${encodeURIComponent(code)}?date=${encodeURIComponent(date)}`, { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Rimozione non riuscita.');
      saved = true;
      await loadMachineAssignments(date); await refreshTransitAlerts();
      $('machine-code').value = code; $('machine-code').dispatchEvent(new Event('change'));
      showNotice('Assegnazione rimossa.');
    } catch (error) { const message = saved ? 'Assegnazione rimossa. Aggiornamento della vista temporaneamente non disponibile.' : error.message; $('machine-assignments-status').textContent = message; showNotice(message, saved ? 'warning' : 'error'); }
    finally { finish(); $('machine-clear').disabled = !current?.assignments.some(item => item.machine_code === $('machine-code').value); }
  });
  loadMachineAssignments().catch(error => { $('machine-assignments-status').textContent = error.message; });
  refreshTransitAlerts();
}

export function refreshAssignmentsIfNeeded() {
  if (Date.now() - loadedAt > 180_000) loadMachineAssignments().catch(() => {});
}
