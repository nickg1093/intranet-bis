import { groupTripsByDestination, hhmm, routeStyle, veniceClock } from './schedule-motion.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
let schedule = null, loadedAt = 0, active = false, tab = 'map', visibleCount = 35;
let mapModule = null, mapLoading = null;
let stopNames = [];

const routeOf = trip => schedule?.routes.find(route => route.id === trip.routeId) || {};
const lineValue = () => $('gtfs-line-filter').value;
const tripButton = (trip, time = trip.departureTime, description = '') => {
  const route = routeOf(trip);
  return `<button class="schedule-trip-row" type="button" data-trip="${esc(trip.id)}" aria-label="Apri corsa ${esc(route.shortName || trip.routeId)} ${esc(trip.origin)} verso ${esc(trip.destination)}">
    <span class="gtfs-route-badge" style="${routeStyle(route)}">${esc(route.shortName || trip.routeId)}</span>
    <span class="schedule-trip-copy"><strong>${esc(description || `${trip.origin} → ${trip.destination}`)}</strong><small>${esc(trip.headsign || `${trip.stops.length} partenze`)} · programmato</small></span>
    <time>${esc(hhmm(time))}</time></button>`;
};

function updateStopNames() {
  const trips = schedule?.trips.filter(trip => !lineValue() || trip.routeId === lineValue()) || [];
  stopNames = [...new Set(trips.flatMap(trip => [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])].map(stop => stop.name)))].sort((a, b) => a.localeCompare(b, 'it'));
}

function closeStopSuggestions() {
  $('gtfs-stop-suggestions').hidden = true;
  $('gtfs-stop-filter').setAttribute('aria-expanded', 'false');
}

function renderStopSuggestions() {
  const input = $('gtfs-stop-filter'), list = $('gtfs-stop-suggestions');
  const query = input.value.trim().toLocaleLowerCase('it');
  const matches = query ? stopNames.filter(name => name.toLocaleLowerCase('it').includes(query)).slice(0, 10) : [];
  list.innerHTML = matches.length ? matches.map(name => `<button type="button" role="option" data-stop-name="${esc(name)}" aria-selected="${name.toLocaleLowerCase('it') === query}"><span>${esc(name)}</span></button>`).join('')
    : `<p class="muted">${query ? 'Nessuna fermata trovata.' : 'Scrivi il nome della fermata per cercare.'}</p>`;
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
}

function renderList() {
  if (!schedule?.available) return;
  const list = $('gtfs-list'), line = lineValue();
  const query = $('gtfs-stop-filter').value.trim().toLocaleLowerCase('it');
  const trips = schedule.trips.filter(trip => !line || trip.routeId === line);
  if (!query) {
    const groups = groupTripsByDestination(trips);
    const perDestination = Math.max(1, Math.ceil(visibleCount / Math.max(1, groups.length)));
    $('gtfs-list-status').textContent = `${trips.length} corse · ${groups.length} destinazioni`;
    list.innerHTML = groups.map(group => `<section class="schedule-destination" aria-label="Corse per ${esc(group.destination)}">
      <div class="schedule-destination-head"><h3>Per ${esc(group.destination)}</h3><span>${group.trips.length} ${group.trips.length === 1 ? 'corsa' : 'corse'}</span></div>
      <div class="schedule-destination-rows">${group.trips.slice(0, perDestination).map(trip => tripButton(trip, trip.departureTime, `Da ${trip.origin}`)).join('')}</div></section>`).join('') || '<p class="muted">Nessuna corsa per la linea scelta.</p>';
    $('gtfs-more').hidden = groups.every(group => group.trips.length <= perDestination);
    return;
  }
  // La scelta esatta dai suggerimenti prevale sui risultati parziali.
  const names = [...new Set(trips.flatMap(trip => [...trip.stops, trip.terminus].filter(Boolean).map(stop => stop.name)))];
  const exact = names.find(name => name.toLocaleLowerCase('it') === query);
  const matching = exact ? [exact] : names.filter(name => name.toLocaleLowerCase('it').includes(query)).slice(0, 6);
  const groups = new Map();
  for (const trip of trips) {
    for (const stop of [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])]) {
      if (!matching.includes(stop.name)) continue;
      const direction = trip.destination || trip.headsign || 'Direzione non indicata';
      const key = `${stop.name}\u0000${direction}`;
      if (!groups.has(key)) groups.set(key, { stop: stop.name, direction, rows: [] });
      groups.get(key).rows.push({ trip, stop });
    }
  }
  const sections = [...groups.values()].sort((a, b) => a.stop.localeCompare(b.stop, 'it') || a.direction.localeCompare(b.direction, 'it'));
  const all = sections.flatMap(section => section.rows);
  $('gtfs-list-status').textContent = matching.length
    ? `${all.length} transiti in ${matching.length} ${matching.length === 1 ? 'fermata' : 'fermate'} · raggruppati per direzione${!exact && names.filter(name => name.toLocaleLowerCase('it').includes(query)).length > 6 ? ' · affina la ricerca' : ''}`
    : 'Nessuna fermata trovata.';
  const perDirection = Math.max(1, Math.ceil(visibleCount / Math.max(1, sections.length)));
  list.innerHTML = sections.map(section => {
    const rows = section.rows.sort((a, b) => a.stop.time.localeCompare(b.stop.time));
    const shown = rows.slice(0, perDirection);
    return `<section class="schedule-direction"><h3>${esc(section.stop)} <span>verso ${esc(section.direction)}</span></h3>${shown.map(({ trip, stop }) => tripButton(trip, stop.time, stop.timeType === 'arrivo' ? 'Arrivo al capolinea' : `Partenza · ${stop.name}`)).join('')}</section>`;
  }).join('') || '<p class="muted">Nessun transito nella fermata cercata.</p>';
  $('gtfs-more').hidden = sections.every(section => section.rows.length <= perDirection);
}

async function loadSchedule() {
  const response = await fetch('/api/gtfs/departures');
  if (!response.ok) throw new Error(`GTFS HTTP ${response.status}`);
  const data = await response.json();
  schedule = data; loadedAt = Date.now();
  if (!data.available) {
    $('gtfs-status').textContent = data.message || 'Orari non disponibili.';
    $('gtfs-list').textContent = data.validFrom ? `Feed valido dal ${data.validFrom} al ${data.validThrough}.` : '';
    $('schedule-map-status').textContent = 'Mappa non disponibile per questa data.';
    return;
  }
  const line = lineValue();
  $('gtfs-line-filter').innerHTML = '<option value="">Tutte le linee</option>' + data.routes.map(route =>
    `<option value="${esc(route.id)}">${esc(route.shortName)} · ${esc(route.longName)}</option>`).join('');
  if (data.routes.some(route => route.id === line)) $('gtfs-line-filter').value = line;
  updateStopNames();
  $('gtfs-status').textContent = `${data.tripCount} corse · ${data.departureCount} partenze · servizio ${data.serviceDate} · GTFS ${data.feedVersion || 'senza versione'}. Orari programmati, senza dati in tempo reale. Le ore oltre 24:00 indicano il giorno dopo.`;
  $('home-trips').textContent = `${data.tripCount} corse disponibili`;
  renderList();
}

async function selectTab(next) {
  tab = next;
  for (const key of ['map', 'list']) {
    const selected = key === next, button = $(`schedule-tab-${key}`);
    button.setAttribute('aria-selected', String(selected));
    button.tabIndex = selected ? 0 : -1;
    $(`schedule-${key}-panel`).hidden = !selected;
  }
  if (next !== 'map') { mapModule?.setMapActive(false); return; }
  if (!schedule?.available) return;
  if (!mapLoading) mapLoading = import('./schedule-map.js').then(module => { mapModule = module; return module; });
  try {
    const module = await mapLoading;
    await module.showScheduleMap(schedule);
    if (!active || tab !== 'map') module.setMapActive(false);
  }
  catch { $('schedule-map-status').textContent = 'Mappa non disponibile. Usa la vista Elenco.'; }
}

export function initSchedule() {
  for (const key of ['map', 'list']) $(`schedule-tab-${key}`).addEventListener('click', () => selectTab(key));
  document.querySelector('.schedule-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 'map' : event.key === 'End' ? 'list' : tab === 'map' ? 'list' : 'map';
    selectTab(next); $(`schedule-tab-${next}`).focus();
  });
  $('gtfs-line-filter').addEventListener('change', () => {
    visibleCount = 35; updateStopNames(); renderList();
    if (!$('gtfs-stop-suggestions').hidden) renderStopSuggestions();
  });
  const stopInput = $('gtfs-stop-filter'), suggestions = $('gtfs-stop-suggestions');
  stopInput.addEventListener('focus', renderStopSuggestions);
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
  $('gtfs-list').addEventListener('click', async event => {
    const button = event.target.closest('[data-trip]');
    if (!button) return;
    await selectTab('map');
    mapModule?.openTrip(button.dataset.trip);
  });
}

export async function activateSchedule() {
  active = true;
  try {
    if (!schedule || Date.now() - loadedAt > 60 * 60 * 1000 || schedule.serviceDate !== veniceClock().date) await loadSchedule();
    if (tab === 'map' && schedule?.available) await selectTab('map');
  } catch (error) {
    $('gtfs-status').textContent = 'Orari GTFS non disponibili. Riprova più tardi.';
    console.error('Caricamento orari:', error);
  }
}

export function deactivateSchedule() { active = false; mapModule?.setMapActive(false); }
export function refreshScheduleIfNeeded() {
  if (active && (!schedule || schedule.serviceDate !== veniceClock().date || Date.now() - loadedAt > 60 * 60 * 1000)) activateSchedule();
}
