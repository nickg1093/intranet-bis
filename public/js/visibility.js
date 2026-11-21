let lastLoad = 0;
let inflight = null;
const timeFormat = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
});
const safeTime = value => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? timeFormat.format(date) : '—';
};
const paint = (id, text) => {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
};
function addText(node, tag, value, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  el.textContent = value;
  node.append(el);
  return el;
}
function number(value, digits = 1) {
  return Number.isFinite(value)
    ? value.toLocaleString('it-IT', { maximumFractionDigits: digits }) : '—';
}
function measurement(card, label, measure, unit, decimals = 1) {
  const line = document.createElement('div');
  line.className = 'cpsm-metric';
  addText(line, 'span', label, 'muted');
  addText(line, 'strong', Number.isFinite(measure?.valore)
    ? number(measure.valore, decimals) + ' ' + unit
    : 'Dato non disponibile');
  addText(line, 'small', 'Misura ' + safeTime(measure?.ultimoDato) +
    (measure?.stale ? ' · NON AGGIORNATA' : ''));
  if (measure?.stale || !measure) line.dataset.stale = 'true';
  card.append(line);
}
function windMeasurement(card, measure) {
  const line = document.createElement('div');
  line.className = 'cpsm-metric';
  addText(line, 'span', 'Velocità media del vento', 'muted');
  addText(line, 'strong', Number.isFinite(measure?.velocitaKmh)
    ? number(measure.velocitaKmh) + ' km/h'
    : 'Dato non disponibile');
  addText(line, 'span', 'Velocità massima: ' +
    (Number.isFinite(measure?.rafficaKmh) ? number(measure.rafficaKmh) + ' km/h' : '—'));
  addText(line, 'span', 'Direzione: ' +
    (Number.isFinite(measure?.direzione) ? number(measure.direzione, 0) + '°' : '—'));
  addText(line, 'small', 'Misura ' + safeTime(measure?.ultimoDato) +
    (measure?.stale ? ' · NON AGGIORNATA' : ''));
  if (measure?.stale || !measure) line.dataset.stale = 'true';
  card.append(line);
}
function renderVisibility(items) {
  const list = document.getElementById('visibility-list');
  if (!list) return;
  list.replaceChildren();
  if (!items.length) {
    const item = document.createElement('li');
    item.textContent = 'Visibilità temporaneamente non disponibile.';
    list.append(item);
    return;
  }
  for (const entry of items) {
    const item = document.createElement('li');
    item.className = 'visibility-item';
    if (entry.stale) item.dataset.stale = 'true';
    addText(item, 'strong', entry.nome);
    addText(item, 'span', Number.isFinite(entry.visibilita)
      ? number(entry.visibilita, 0) + ' m' : 'Dato non disponibile', 'visibility-value');
    addText(item, 'small', 'Misura ' + safeTime(entry.ultimoDato) +
      (entry.stale ? ' · NON AGGIORNATA' : ''));
    list.append(item);
  }
}
function renderCpsm(cpsm) {
  const target = document.getElementById('cpsm-cards');
  if (!target) return;
  target.replaceChildren();
  const groups = [
    { key: 'vento', title: 'Vento', unit: 'km/h' },
    { key: 'pressione', title: 'Pressione atmosferica', unit: 'hPa', decimals: 1 },
    { key: 'tempacqua', title: 'Temperatura acqua', unit: '°C', decimals: 1 },
    { key: 'umidita', title: 'Umidità relativa', unit: '%', decimals: 0 },
    { key: 'temparia', title: 'Temperatura aria', unit: '°C', decimals: 1 }
  ];
  for (const group of groups) {
    const section = document.createElement('section');
    section.className = 'cpsm-station';
    addText(section, 'h4', group.title);
    const list = document.createElement('div');
    list.className = 'cpsm-category-list';
    const rows = cpsm?.categorie?.[group.key] || [];
    for (const row of rows) {
      const card = document.createElement('div');
      card.className = 'cpsm-sensor';
      addText(card, 'strong', row.nome);
      if (group.key === 'vento') {
        windMeasurement(card, row);
      } else {
        measurement(card, group.title, row, group.unit, group.decimals);
      }
      if (row.stale) card.dataset.stale = 'true';
      list.append(card);
    }
    if (!rows.length) addText(list, 'p', 'Misure non disponibili');
    section.append(list);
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
      const freshVis = vis.filter(x => !x.stale).length;
      const cpsm = data.cpsm;
      const meteo = cpsm?.categorie || {};
      const allMeteo = Object.values(meteo).flat();
      const freshCpsm = allMeteo.filter(x => !x.stale).length;
      paint('home-visibility', 'Visibilità ' + freshVis + '/3 · Meteo ' + freshCpsm + '/10');
      paint('visibility-status', !data.enabled
        ? 'Fonte vePORTO disattivata nella configurazione del server.'
        : data.available
          ? freshVis + '/3 stazioni aggiornate · lettura server ' + safeTime(data.updatedAt)
          : 'Fonte non disponibile o misure non aggiornate.');
      paint('cpsm-status', cpsm?.available
        ? freshCpsm + '/10 misure aggiornate · lettura server ' + safeTime(cpsm.updatedAt)
        : 'Dati CPSM non disponibili o non aggiornati.');
      renderVisibility(vis);
      renderCpsm(cpsm);
    } catch {
      paint('home-visibility', 'Dati non disponibili');
      paint('visibility-status', 'Impossibile recuperare la visibilità.');
      paint('cpsm-status', 'Impossibile recuperare le misure CPSM.');
    }
  })().finally(() => { inflight = null; });
  return inflight;
}
