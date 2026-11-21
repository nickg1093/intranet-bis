let lastLoad = 0;
let inflight = null;
const timeFormat = new Intl.DateTimeFormat('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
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
function formatNumber(value, digits = 0) {
  return Number.isFinite(value)
    ? value.toLocaleString('it-IT', { maximumFractionDigits: digits }) : '—';
}
function renderVisibility(items) {
  const list = document.getElementById('visibility-list');
  if (!list) return;
  list.replaceChildren();
  for (const entry of items) {
    const item = document.createElement('li');
    item.className = 'visibility-item';
    if (entry.stale) item.dataset.stale = 'true';
    addText(item, 'strong', entry.nome);
    addText(item, 'span', Number.isFinite(entry.visibilita)
      ? formatNumber(entry.visibilita) + ' m' : 'Dato non disponibile', 'visibility-value');
    addText(item, 'small', 'Misura ' + safeTime(entry.ultimoDato) +
      (entry.stale ? ' · NON AGGIORNATA' : ''));
    list.append(item);
  }
}
function renderWind(items) {
  const list = document.getElementById('wind-list');
  if (!list) return;
  list.replaceChildren();
  for (const entry of items) {
    const item = document.createElement('li');
    item.className = 'visibility-item';
    if (entry.stale) item.dataset.stale = 'true';
    addText(item, 'strong', entry.nome);
    // Unità non ancora documentata ufficialmente: non convertire il valore.
    addText(item, 'span', Number.isFinite(entry.velocita)
      ? formatNumber(entry.velocita, 2) + ' (unità da verificare)'
      : 'Dato non disponibile', 'visibility-value');
    addText(item, 'span', 'Direzione: ' +
      (Number.isFinite(entry.direzione) ? formatNumber(entry.direzione) + '°' : '—'), 'wind-detail');
    addText(item, 'span', 'Raffica: ' +
      (Number.isFinite(entry.raffica) ? formatNumber(entry.raffica, 2) : 'non disponibile'), 'wind-detail');
    addText(item, 'small', 'Misura ' + safeTime(entry.ultimoDato) +
      (entry.stale ? ' · NON AGGIORNATA' : ''));
    list.append(item);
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
      if (!data.enabled) {
        paint('home-visibility', 'Fonte non attiva');
        paint('visibility-status', 'Fonte vePORTO disattivata nella configurazione del server (VEPORTO_ENABLED).');
        paint('wind-status', 'Fonte vePORTO disattivata nella configurazione del server.');
        renderVisibility([]);
        renderWind([]);
        return;
      }
      const vis = Array.isArray(data.stazioni) ? data.stazioni : [];
      const wind = Array.isArray(data.anemometri) ? data.anemometri : [];
      const freshVis = vis.filter(row => !row.stale).length;
      const freshWind = wind.filter(row => !row.stale).length;
      paint('home-visibility', data.available
        ? 'Visibilità ' + freshVis + '/3 · Vento ' + freshWind + '/4'
        : 'Dati non aggiornati');
      paint('visibility-status', data.available
        ? freshVis + '/3 stazioni aggiornate · lettura server ' + safeTime(data.updatedAt)
        : 'Fonte non disponibile: le eventuali misure precedenti sono contrassegnate come non aggiornate.');
      paint('wind-status', data.available
        ? freshWind + '/4 stazioni aggiornate · lettura server ' + safeTime(data.updatedAt)
        : 'Fonte non disponibile: le eventuali misure precedenti sono contrassegnate come non aggiornate.');
      renderVisibility(vis);
      renderWind(wind);
    } catch {
      paint('home-visibility', 'Fonte non disponibile');
      paint('visibility-status', 'Impossibile recuperare la visibilità.');
      paint('wind-status', 'Impossibile recuperare il vento.');
    }
  })().finally(() => { inflight = null; });
  return inflight;
}
