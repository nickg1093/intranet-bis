// Meteo lagunare: presentazione delle letture, senza interpolazioni o classificazioni operative.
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
function readingCard({ station, value, unit, observedAt, stale, valid, extra = [] }) {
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
      observedAt: reading.ultimoDato
    }));
    list.append(item);
  }
}

const categories = [
  { key: 'vento', title: 'Vento', subtitle: 'Velocità media, massima e direzione', className: 'meteo-category-wide' },
  { key: 'temparia', title: 'Temperatura aria', subtitle: 'Palazzo Cavalli · San Giorgio' },
  { key: 'umidita', title: 'Umidità relativa', subtitle: 'Palazzo Cavalli · San Giorgio' },
  { key: 'pressione', title: 'Pressione atmosferica', subtitle: 'Palazzo Cavalli' },
  { key: 'tempacqua', title: 'Temperatura acqua', subtitle: 'Punta Salute' }
];
function renderCpsm(data) {
  const target = document.getElementById('cpsm-cards');
  if (!target) return;
  target.replaceChildren();
  for (const category of categories) {
    const section = el('section', 'meteo-category ' + (category.className || ''));
    const heading = el('div', 'meteo-category-header');
    heading.append(el('h4', null, category.title), el('p', 'muted', category.subtitle));
    section.append(heading);
    const grid = el('div', 'meteo-category-readings');
    const readings = data?.categorie?.[category.key] || [];

    for (const reading of readings) {
      const wind = category.key === 'vento';
      const units = wind ? 'km/h'
        : category.key === 'pressione' ? 'hPa'
          : category.key === 'umidita' ? '%': '°C';
      const value = wind ? reading.velocitaKmh : reading.valore;
      const valid = Number.isFinite(value);
      const extra = wind ? [
        { label: 'Massima', value: Number.isFinite(reading.rafficaKmh) ? format(reading.rafficaKmh) + ' km/h' : '—' },
        { label: 'Direzione', value: Number.isFinite(reading.direzione) ? format(reading.direzione, 0) + '°' : '—' }
      ] : [];
      grid.append(readingCard({
        station: reading.nome,
        value,
        unit: units,
        valid,
        stale: reading.stale,
        observedAt: reading.ultimoDato,
        extra
      }));
    }
    if (!readings.length) grid.append(emptyMessage('Nessuna misura disponibile.'));
    section.append(grid);
    target.append(section);
  }
}

export async function loadVisibility(force = false) {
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

      const home = document.getElementById('home-visibility');
      if (home) home.textContent = 'Visibilità ' + freshVis + '/3 · Meteo ' + freshWeather + '/10';

      if (!data.enabled) sourceStatus('visibility-status', 'Fonte vePORTO disattivata nel server', 'unavailable');
      else if (!freshVis) sourceStatus('visibility-status', 'Misure non disponibili o non aggiornate', 'unavailable');
      else sourceStatus('visibility-status', freshVis + ' su 3 stazioni aggiornate', freshVis === 3 ? 'current' : 'partial');

      if (!freshWeather) sourceStatus('cpsm-status', 'Misure non disponibili o non aggiornate', 'unavailable');
      else sourceStatus('cpsm-status', freshWeather + ' su 10 misure aggiornate',
        freshWeather === 10 ? 'current' : 'partial');

      renderVisibility(vis);
      renderCpsm(cpsm);
    } catch {
      const home = document.getElementById('home-visibility');
      if (home) home.textContent = 'Dati non disponibili';
      sourceStatus('visibility-status', 'Impossibile recuperare la visibilità', 'unavailable');
      sourceStatus('cpsm-status', 'Impossibile recuperare i dati del Comune', 'unavailable');
    }
  })().finally(() => { inflight = null; });
  return inflight;
}
