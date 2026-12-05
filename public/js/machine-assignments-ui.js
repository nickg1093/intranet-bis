import {crewCodesHTML} from './crew-ui.js?v=3';
import { formatInstant } from './date-format.js';
import { signalIcon } from './transit-table.js';
import { operationalLineState } from './operational-summary.js?v=2';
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
  $('machine-assignments-status').textContent = `${data.assignments.length} ${data.assignments.length === 1 ? 'barca assegnata' : 'barche assegnate'} per il servizio ${dateLabel(data.serviceDate)}.`;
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
  role = nextRole;
  $('machine-assignments-form').hidden = role !== 'admin';
  $('machine-copy-previous').hidden = role !== 'admin';
  $('machine-changes-details').hidden = role !== 'admin';
}


async function loadMachineChanges(){
  if(role!=='admin')return;
  const date=toIsoDate($('machine-service-date').value);
  const list=$('machine-changes-list');
  list.replaceChildren();
  const note=document.createElement('p');note.className='muted';note.textContent='Caricamento modifiche…';list.append(note);
  try{
    const response=await fetch('/api/machine-boats/changes?date='+encodeURIComponent(date),{cache:'no-store'});
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Storico non disponibile.');
    list.replaceChildren();
    if(!data.items?.length){note.textContent='Nessuna modifica registrata per questa data.';list.append(note);return;}
    for(const item of data.items){
      const row=document.createElement('div');row.className='machine-change-entry';
      const title=document.createElement('strong');
      title.textContent=item.machine_code+' · '+(item.old_boat||'Non assegnata')+' → '+(item.new_boat||'Non assegnata');
      const detail=document.createElement('small');
      detail.textContent=(item.source==='copy'?'Copia':'Modifica')+' · '+
        item.editor_name+' '+item.editor_surname+' · '+formatInstant(item.created_at);
      row.append(title,detail);list.append(row);
    }
  }catch(error){note.textContent=error.message;list.append(note);}
}

export function initMachineAssignments(callback) {
  onUpdate = callback;
  setupShiftPickers([['machine-service-date', 'date']]);
  $('machine-service-date').value = formatDate(veniceClock().date);
  $('machine-service-date').addEventListener('change', () => {
    if($('machine-changes-details').open)void loadMachineChanges();
    loadMachineAssignments().catch(error => {
    $('machine-assignments-status').textContent = error.message;
    $('machine-assignments-list').replaceChildren();
    });
  });
  $('machine-code').addEventListener('change', () => {
    const item = current?.assignments.find(row => row.machine_code === $('machine-code').value);
    $('machine-boat').value = item ? String(item.boat_id) : '';
    $('machine-clear').disabled = !item;
  });

  $('machine-changes-details').addEventListener('toggle',()=>{
    if($('machine-changes-details').open)void loadMachineChanges();
  });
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
        body: JSON.stringify({ service_date: date })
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
