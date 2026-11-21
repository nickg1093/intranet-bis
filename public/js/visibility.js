// Meteo lagunare: presentazione delle letture, senza interpolazioni o classificazioni operative.
import { initializeMeteoHistory, showMeteoHistory, openMeteoHistory, refreshMeteoHistory } from './meteo-history-ui.js';
let lastLoad = 0;
let inflight = null;
const timeFormat = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric',
  hour: '2-digit', minute: '2-digit'
});
const safeTime = value => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? timeFormat.format(date) : '—';
};
function el(tag, className, value) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}
const format = (value, digits = 1) =>
  Number.isFinite(value) ? value.toLocaleString('it-IT', { maximumFractionDigits: digits }) : '—';

function sourceStatus(id, text, state) {
  const node = document.getElementById(id);
  if (!node) return;
  node.textContent = text;
  node.dataset.state = state;
}
function emptyMessage(text) {
  return el('p', 'meteo-empty', text);
}
function readingCard({ station, value, unit, observedAt, stale, valid, extra = [], metric }) {
  const card = el('article', 'meteo-reading');
  card.dataset.state = !valid ? 'missing' : stale ? 'stale' : 'current';

  const heading = el('div', 'meteo-reading-top');
  heading.append(el('h5', 'meteo-reading-station', station));
  const state = el('span', 'meteo-reading-state',
    !valid ? 'Non disponibile' : stale ? 'Non aggiornato' : 'Aggiornato');
  heading.append(state);
  card.append(heading);

  const metric = el('div', 'meteo-reading-main');
  metric.append(el('strong', 'meteo-reading-value', valid ? format(value, unit === 'm' ? 0 : 1) : '—'));
  if (valid) metric.append(el('span', 'meteo-reading-unit', unit));
  card.append(metric);

  if (extra.length) {
    const details = el('dl', 'meteo-reading-details');
    for (const item of extra) {
      const line = el('div', 'meteo-reading-detail');
      line.append(el('dt', null, item.label), el('dd', null, item.value));
      details.append(line);
    }
    card.append(details);
  }
  const timestamp = el('p', 'meteo-reading-time');
  timestamp.append(el('span', null, 'Rilevazione'));
  timestamp.append(el('time', null, safeTime(observedAt)));
  card.append(timestamp);
  if (metric) {
    const history = el('button', 'meteo-history-open', 'Storico');
    history.type = 'button';
    history.setAttribute('aria-label', 'Visualizza storico ' + station);
    history.addEventListener('click', () => openMeteoHistory(metric, station));
    card.append(history);
  }
  return card;
}

function renderVisibility(items) {
  const list = document.getElementById('visibility-list');
  if (!list) return;
  list.replaceChildren();
  if (!items.length) {
    const node = el('li', 'meteo-list-empty');
    node.append(emptyMessage('Visibilimetri temporaneamente non disponibili.'));
    list.append(node);
    return;
  }
  for (const reading of items) {
    const item = el('li', 'meteo-list-item');
    item.append(readingCard({
      station: reading.nome,
      value: reading.visibilita,
      unit: 'm',
      valid: Number.isFinite(reading.visibilita),
      stale: reading.stale,
      observedAt: reading.ultimoDato, metric: 'visibilita'
    }));
    list.append(item);
  }
}

const categories = [
  { key: 'vento', title: 'Vento', subtitle: 'Velocità media, raffica e direzione', className: 'meteo-category-wide' },
  { key: 'temparia', title: 'Temperatura aria', subtitle: 'Palazzo Cavalli · San Giorgio' },
  { key: 'umidita', title: 'Umidità relativa', subtitle: 'Palazzo Cavalli · San Giorgio' },
  { key: 'pressione', title: 'Pressione atmosferica', subtitle: 'Palazzo Cavalli' },
  { key: 'tempacqua', title: 'Temperatura acqua', subtitle: 'Punta Salute' }
];
function renderCpsm(data) {
  const windTarget = document.getElementById('cpsm-wind-cards');
  const otherTarget = document.getElementById('cpsm-other-cards');
  if (!windTarget || !otherTarget) return;
  windTarget.replaceChildren();
  otherTarget.replaceChildren();
  for (const category of categories) {
    const target = category.key === 'vento' ? windTarget : otherTarget;
    const section = el('section', 'meteo-category ' + (category.className || ''));
    const heading = el('div', 'meteo-category-header');
    if (category.key !== 'vento') {
      heading.append(el('h4', null, category.title), el('p', 'muted', category.subtitle));
      section.append(heading);
    }
    const grid = el('div', 'meteo-category-readings');
    const readings = data?.categorie?.[category.key] || [];
    for (const reading of readings) {
      const wind = category.key === 'vento';
      const units = wind ? 'km/h'
        : category.key === 'pressione' ? 'hPa'
          : category.key === 'umidita' ? '%' : '°C';
      const value = wind ? reading.velocitaKmh : reading.valore;
      const valid = Number.isFinite(value);
      const extra = wind ? [
        { label: 'Raffica', value: Number.isFinite(reading.rafficaKmh) ? format(reading.rafficaKmh) + ' km/h' : '—' },
        { label: 'Direzione', value: Number.isFinite(reading.direzione) ? format(reading.direzione, 0) + '°' : '—' }
      ] : [];
      grid.append(readingCard({
        station: reading.nome, value, unit: units, valid, stale: reading.stale,
        observedAt: reading.ultimoDato, extra, metric: category.key
      }));
    }
    if (!readings.length) grid.append(emptyMessage('Nessuna misura pubblicata dalla fonte.'));
    section.append(grid);
    target.append(section);
  }
}


// Ruota le singole stazioni di visibilità e vento, alternando la categoria
// ogni cinque secondi. Non presenta dati obsoleti come misure correnti.
let previewFrames = [];
let previewIndex = 0;
let previewTimer = null;
function paintMeteoPreview() {
  if (!previewFrames.length) return;
  const frame = previewFrames[previewIndex % previewFrames.length];
  previewIndex++;
  const type = document.getElementById('home-meteo-type');
  const value = document.getElementById('home-visibility');
  const station = document.getElementById('home-meteo-station');
  const when = document.getElementById('home-meteo-time');
  if (type) type.textContent = frame.type;
  if (value) value.textContent = format(frame.value, frame.unit === 'm' ? 0 : 1) + ' ' + frame.unit;
  if (station) station.textContent = frame.station;
  if (when) when.textContent = 'Rilevazione ' + safeTime(frame.observedAt) +
    (frame.stale ? ' · Non aggiornata' : '');
}
function updateMeteoPreview(visibility, wind) {
  const visible = (visibility || []).filter(v => Number.isFinite(v.visibilita)).map(v => ({
    type: 'Visibilità', value: v.visibilita, unit: 'm',
    station: v.nome, observedAt: v.ultimoDato, stale: v.stale
  }));
  const windy = (wind || []).filter(v => Number.isFinite(v.velocitaKmh)).map(v => ({
    type: 'Vento', value: v.velocitaKmh, unit: 'km/h',
    station: v.nome, observedAt: v.ultimoDato, stale: v.stale
  }));
  previewFrames = [];
  for (let i = 0; i < Math.max(visible.length, windy.length); i++) {
    if (i < visible.length) previewFrames.push(visible[i]);
    if (i < windy.length) previewFrames.push(windy[i]);
  }
  // Preferisci letture attuali, ma segnala sempre i dati vecchi se presenti.
  previewFrames.sort((a,b) => Number(a.stale) - Number(b.stale));
  if (!previewFrames.length) {
    const type = document.getElementById('home-meteo-type');
    const value = document.getElementById('home-visibility');
    const station = document.getElementById('home-meteo-station');
    const when = document.getElementById('home-meteo-time');
    if (type) type.textContent = 'Visibilità e vento';
    if (value) value.textContent = 'Nessuna misura';
    if (station) station.textContent = 'Fonti temporaneamente non disponibili';
    if (when) when.textContent = 'Rilevazioni da verificare';
    return;
  }
  previewIndex = Math.min(previewIndex, previewFrames.length - 1);
  paintMeteoPreview();
  if (!previewTimer) {
    previewTimer = setInterval(() => {
      if (document.hidden || !document.getElementById('dashboard') ||
        document.getElementById('dashboard').hidden) return;
      paintMeteoPreview();
    }, 5_000);
  }
}

const tabKeys = ['visibilita', 'vento', 'altri'];
let activeTab = 'visibilita';
function switchTab(key, focus = false) {
  if (!tabKeys.includes(key)) return;
  activeTab = key;
  for (const name of tabKeys) {
    const tab = document.getElementById('meteo-tab-' + name);
    const panel = document.getElementById('meteo-panel-' + name);
    if (!tab || !panel) continue;
    const selected = key === name;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
    panel.hidden = !selected;
    if (selected && focus) tab.focus();
  }
  showMeteoHistory(key);
}
function initTabs() {
  const tabs = document.querySelector('.meteo-tabs');
  if (!tabs || tabs.dataset.ready) return;
  tabs.dataset.ready = 'true';
  tabs.addEventListener('click', event => {
    const key = tabKeys.find(name => event.target.closest('#meteo-tab-' + name));
    if (key) switchTab(key);
  });
  tabs.addEventListener('keydown', event => {
    const current = tabKeys.indexOf(activeTab);
    let index;
    if (event.key === 'ArrowRight') index = (current + 1) % tabKeys.length;
    else if (event.key === 'ArrowLeft') index = (current - 1 + tabKeys.length) % tabKeys.length;
    else if (event.key === 'Home') index = 0;
    else if (event.key === 'End') index = tabKeys.length - 1;
    else return;
    event.preventDefault();
    switchTab(tabKeys[index], true);
  });
  switchTab(activeTab);
}
export async function loadVisibility(force = false) {
  initializeMeteoHistory();
  initTabs();
  if (!force && Date.now() - lastLoad < 60_000) return;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const response = await fetch('/api/visibility', { cache: 'no-store' });
      if (!response.ok) throw new Error('HTTP ' + response.status);
      const data = await response.json();
      lastLoad = Date.now();
      const vis = Array.isArray(data.stazioni) ? data.stazioni : [];
      const freshVis = vis.filter(v => !v.stale && Number.isFinite(v.visibilita)).length;
      const cpsm = data.cpsm;
      const weather = Object.values(cpsm?.categorie || {}).flat();
      const freshWeather = weather.filter(r => !r.stale).length;



      if (!data.enabled) sourceStatus('visibility-status', 'Fonte vePORTO disattivata nel server', 'unavailable');
      else if (!freshVis) sourceStatus('visibility-status', 'Misure non disponibili o non aggiornate', 'unavailable');
      else sourceStatus('visibility-status', freshVis + ' su 3 stazioni aggiornate', freshVis === 3 ? 'current' : 'partial');

      const windRows = cpsm?.categorie?.vento || [];
      const otherRows = Object.entries(cpsm?.categorie || {})
        .filter(([name]) => name !== 'vento').flatMap(([, rows]) => rows);
      const windFresh = windRows.filter(row => !row.stale).length;
      const otherFresh = otherRows.filter(row => !row.stale).length;
      sourceStatus('cpsm-status',
        windFresh ? windFresh + ' su 4 stazioni aggiornate' : 'Vento non disponibile o non aggiornato',
        windFresh === 4 ? 'current' : windFresh ? 'partial' : 'unavailable');
      sourceStatus('cpsm-other-status',
        otherFresh ? otherFresh + ' su 6 misure aggiornate' : 'Misure non disponibili o non aggiornate',
        otherFresh === 6 ? 'current' : otherFresh ? 'partial' : 'unavailable');

      renderVisibility(vis);
      renderCpsm(cpsm);
      updateMeteoPreview(vis, cpsm?.categorie?.vento || []);
      refreshMeteoHistory();
    } catch {
      updateMeteoPreview([], []);
      sourceStatus('visibility-status', 'Impossibile recuperare la visibilità', 'unavailable');
      sourceStatus('cpsm-status', 'Impossibile recuperare il vento', 'unavailable');
      sourceStatus('cpsm-other-status', 'Impossibile recuperare i dati del Comune', 'unavailable');
    }
  })().finally(() => { inflight = null; });
  return inflight;
}
