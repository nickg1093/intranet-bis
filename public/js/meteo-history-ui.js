// Grafico e tabella delle misure reali degli ultimi 48h. Nessuna interpolazione.
// La cronologia è letta dal server (SQLite), non dalla cache del browser.
const NS = 'http://www.w3.org/2000/svg';
const hoursAvailable = [6, 12, 24, 48];
const config = {
  visibilita: { metric: 'visibilita', stations: ['San Servolo', 'Marittima', "Sant'Andrea"] },
  vento: { metric: 'vento', stations: ['San Giorgio', 'Misericordia', 'Marittima', "Sant'Andrea"] },
  altri: { metric: 'temparia', stations: ['Palazzo Cavalli', 'San Giorgio'] }
};
const measures = {
  temparia: { label: 'Temperatura aria', stations: ['Palazzo Cavalli', 'San Giorgio'] },
  umidita: { label: 'Umidità', stations: ['Palazzo Cavalli', 'San Giorgio'] },
  pressione: { label: 'Pressione', stations: ['Palazzo Cavalli'] },
  tempacqua: { label: 'Temperatura acqua', stations: ['Punta Salute'] }
};
const state = Object.fromEntries(Object.entries(config).map(([key, value]) =>
  [key, { metric: value.metric, station: value.stations[0], hours: 48,
    mode: 'chart', lastLoad: 0, data: null, request: 0 }]));
const dateTime = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
});
const shortTime = new Intl.DateTimeFormat('it-IT', {
  timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit'
});
const fmt = (value, digits = 1) => Number.isFinite(value)
  ? value.toLocaleString('it-IT', { maximumFractionDigits: digits }) : '—';

function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text !== undefined) el.textContent = text;
  return el;
}
function svgNode(tag, attrs = {}, text) {
  const el = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, String(value));
  if (text !== undefined) el.textContent = text;
  return el;
}
function dateLabel(value) {
  const time = new Date(value);
  return Number.isFinite(time.getTime()) ? dateTime.format(time) : '—';
}
function choices(select, items, selected) {
  select.replaceChildren();
  for (const [value, label] of items) {
    const option = node('option', null, label);
    option.value = value;
    option.selected = value === selected;
    select.append(option);
  }
}
function refreshControls(key) {
  const root = document.getElementById('meteo-history-' + key);
  if (!root) return;
  const item = state[key];
  const station = root.querySelector('[data-field="station"]');
  const metric = root.querySelector('[data-field="metric"]');
  if (metric) choices(metric, Object.entries(measures).map(([id, m]) => [id, m.label]), item.metric);
  const stations = key === 'altri' ? measures[item.metric].stations : config[key].stations;
  if (!stations.includes(item.station)) item.station = stations[0];
  choices(station, stations.map(x => [x, x]), item.station);
  for (const button of root.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === item.mode));
  }
}
function drawChart(container, data) {
  container.replaceChildren();
  const raw = Array.isArray(data.points) ? data.points : [];
  const points = raw.map(p => ({ t: Date.parse(p.time), value: Number(p.value),
    gust: p.gust == null ? null : Number(p.gust) }))
    .filter(p => Number.isFinite(p.t) && Number.isFinite(p.value))
    .sort((a, b) => a.t - b.t);
  if (!points.length) {
    container.append(node('p', 'meteo-history-empty',
      'Nessuna misurazione salvata per questa stazione nell’intervallo selezionato.'));
    return;
  }
  const now = Date.now(), from = now - data.hours * 3600_000;
  const values = points.flatMap(p => Number.isFinite(p.gust) ? [p.value, p.gust] : [p.value]);
  let lo = Math.min(...values), hi = Math.max(...values);
  const pad = Math.max((hi - lo) * .12, data.unit === 'm' ? 20 : .5);
  lo -= pad; hi += pad;
  if (hi === lo) hi = lo + 1;
  const W = 720, H = 270, L = 54, R = 18, T = 18, B = 43;
  const X = time => L + (Math.max(from, Math.min(now, time)) - from) / (now - from) * (W - L - R);
  const Y = value => T + (hi - value) / (hi - lo) * (H - T - B);
  const svg = svgNode('svg', {
    class: 'meteo-history-svg', viewBox: `0 0 ${W} ${H}`, role: 'img',
    'aria-label': `Grafico osservazioni ${data.metric}, ${data.station}, ultime ${data.hours} ore.`
  });
  svg.append(svgNode('title', {}, `Andamento ${data.metric} – ${data.station}`));
  for (let index = 0; index <= 4; index++) {
    const value = lo + (hi - lo) * index / 4;
    const y = Y(value);
    svg.append(svgNode('line', { x1: L, y1: y, x2: W - R, y2: y, class: 'meteo-history-gridline' }));
    svg.append(svgNode('text', { x: L - 7, y: y + 4, class: 'meteo-history-axis', 'text-anchor': 'end' },
      fmt(value)));
  }
  const steps = data.hours >= 24 ? 3 : 4;
  for (let index = 0; index <= steps; index++) {
    const time = from + (now - from) * index / steps;
    svg.append(svgNode('text', { x: X(time), y: H - 12, class: 'meteo-history-axis',
      'text-anchor': index === 0 ? 'start' : index === steps ? 'end' : 'middle' },
      (data.hours >= 24 ? dateTime : shortTime).format(new Date(time))));
  }
  // Non collegare punti che distano più di 20 minuti.
  const paths = (field, cls) => {
    let segment = [], previous = null;
    const flush = () => {
      if (segment.length < 2) {
        for (const p of segment) svg.append(svgNode('circle',
          { cx: X(p.t), cy: Y(p[field]), r: 3.5, class: cls + '-dot' }));
      } else {
        svg.append(svgNode('path', {
          d: segment.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p[field]).toFixed(1)}`).join(' '),
          class: cls
        }));
      }
      segment = [];
    };
    for (const p of points) {
      if (!Number.isFinite(p[field])) { flush(); previous = null; continue; }
      if (previous && p.t - previous.t > 20 * 60_000) flush();
      segment.push(p);
      previous = p;
    }
    flush();
  };
  paths('value', 'meteo-history-line');
  if (data.metric === 'vento') paths('gust', 'meteo-history-gust');
  container.append(svg);
  const explanation = node('p', 'meteo-history-note',
    points.length + ' rilevazioni · Eventuali intervalli senza dati restano vuoti.');
  container.append(explanation);
  if (data.metric === 'vento') {
    container.append(node('p', 'meteo-history-legend', 'Linea continua: velocità media · Linea tratteggiata: raffica'));
  }
}
function drawTable(container, data) {
  container.replaceChildren();
  const raw = Array.isArray(data.points) ? data.points : [];
  if (!raw.length) {
    container.append(node('p', 'meteo-history-empty', 'Nessuna misurazione salvata.'));
    return;
  }
  const tableWrap = node('div', 'meteo-history-table-wrap');
  const table = node('table', 'meteo-history-table');
  const head = node('thead'); const tr = node('tr');
  const titles = data.metric === 'vento'
    ? ['Rilevazione', 'Media (km/h)', 'Raffica (km/h)', 'Direzione (°)']
    : ['Rilevazione', 'Misura (' + data.unit + ')'];
  for (const title of titles) tr.append(node('th', null, title));
  head.append(tr); table.append(head);
  const body = node('tbody');
  for (const point of [...raw].reverse()) {
    const line = node('tr');
    line.append(node('td', null, dateLabel(point.time)));
    line.append(node('td', null, fmt(point.value)));
    if (data.metric === 'vento') {
      line.append(node('td', null, point.gust == null ? '—' : fmt(point.gust)));
      line.append(node('td', null, point.direction == null ? '—' : fmt(point.direction, 0)));
    }
    body.append(line);
  }
  table.append(body); tableWrap.append(table); container.append(tableWrap);
}
async function fetchHistory(key, force = false) {
  const item = state[key];
  const root = document.getElementById('meteo-history-' + key);
  if (!root || root.hidden) return;
  if (!force && Date.now() - item.lastLoad < 5 * 60_000 && item.data) {
    renderHistory(key); return;
  }
  const request = ++item.request;
  const status = root.querySelector('[data-history-status]');
  status.textContent = 'Recupero delle misurazioni…';
  try {
    const query = new URLSearchParams({ metric: item.metric, station: item.station, hours: String(item.hours) });
    const response = await fetch('/api/visibility/history?' + query, { cache: 'no-store' });
    if (!response.ok) throw new Error('Storico non disponibile');
    const data = await response.json();
    if (request !== item.request) return;
    item.lastLoad = Date.now();
    item.data = data;
    status.textContent = 'Misurazioni salvate · ultime ' + item.hours + ' ore';
    renderHistory(key);
  } catch {
    if (request !== item.request) return;
    item.data = null;
    status.textContent = 'Impossibile recuperare lo storico.';
    root.querySelector('[data-history-visual]').replaceChildren();
  }
}
function renderHistory(key) {
  const root = document.getElementById('meteo-history-' + key);
  const item = state[key];
  const target = root?.querySelector('[data-history-visual]');
  if (!target || !item.data) return;
  if (item.mode === 'table') drawTable(target, item.data);
  else drawChart(target, item.data);
}
function initRoot(key) {
  const root = document.getElementById('meteo-history-' + key);
  if (!root || root.dataset.ready) return;
  root.dataset.ready = 'true';
  const head = node('div', 'meteo-history-head');
  head.append(node('h4', null, 'Storico delle misurazioni'));
  head.append(node('span', 'muted', 'Finestra mobile · 48 ore'));
  root.append(head);
  const controls = node('div', 'meteo-history-controls');
  if (key === 'altri') {
    const metric = node('label', 'meteo-history-field', 'Misura');
    const select = node('select');
    select.dataset.field = 'metric';
    metric.append(select);
    controls.append(metric);
  }
  const station = node('label', 'meteo-history-field', 'Stazione');
  const select = node('select'); select.dataset.field = 'station';
  station.append(select); controls.append(station);
  const hours = node('label', 'meteo-history-field', 'Intervallo');
  const hourSelect = node('select');
  hourSelect.dataset.field = 'hours';
  choices(hourSelect, hoursAvailable.map(n => [String(n), String(n) + ' ore']), '48');
  hours.append(hourSelect); controls.append(hours);
  root.append(controls);
  const modes = node('div', 'meteo-history-modes');
  for (const [mode, label] of [['chart', 'Grafico'], ['table', 'Tabella']]) {
    const btn = node('button', 'btn btn-secondary btn-sm', label);
    btn.type = 'button';
    btn.dataset.mode = mode;
    modes.append(btn);
  }
  root.append(modes);
  const status = node('p', 'muted', 'Seleziona una stazione per visualizzare la cronologia.');
  status.dataset.historyStatus = 'true'; root.append(status);
  const visualization = node('div', 'meteo-history-visual');
  visualization.dataset.historyVisual = 'true'; root.append(visualization);
  refreshControls(key);
  root.addEventListener('change', event => {
    const field = event.target.dataset.field;
    if (!['metric', 'station', 'hours'].includes(field)) return;
    const item = state[key];
    if (field === 'metric') {
      item.metric = event.target.value;
      item.station = measures[item.metric].stations[0];
    } else if (field === 'station') item.station = event.target.value;
    else item.hours = Number(event.target.value);
    item.lastLoad = 0;
    refreshControls(key);
    fetchHistory(key, true);
  });
  root.addEventListener('click', event => {
    const mode = event.target.closest('[data-mode]')?.dataset.mode;
    if (!mode || !['chart', 'table'].includes(mode)) return;
    state[key].mode = mode;
    refreshControls(key);
    renderHistory(key);
  });
}
export function initializeMeteoHistory() {
  for (const key of Object.keys(config)) initRoot(key);
}
export function openMeteoHistory(metric, station) {
  const key = metric === 'visibilita' ? 'visibilita' : metric === 'vento' ? 'vento' : 'altri';
  const root = document.getElementById('meteo-history-' + key);
  if (!root) return;
  initializeMeteoHistory();
  const item = state[key];
  item.metric = metric;
  item.station = station;
  item.lastLoad = 0;
  refreshControls(key);
  // Il grafico si trova subito dopo le schede della categoria.
  root.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  fetchHistory(key, true);
}
export function showMeteoHistory(key) {
  if (!config[key]) return;
  initializeMeteoHistory();
  if (!state[key].data || Date.now() - state[key].lastLoad >= 5 * 60_000) fetchHistory(key);
}
export function refreshMeteoHistory() {
  for (const [key, item] of Object.entries(state)) {
    if (item.data && Date.now() - item.lastLoad >= 5 * 60_000) fetchHistory(key, true);
  }
}
