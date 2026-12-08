import {openDetailDialog} from './detail-dialog.js?v=2';
import {setupChoicePicker,syncChoicePicker,closeChoicePickers} from './choice-picker.js?v=7';
// Grafico e tabella delle misure reali degli ultimi 48h. Nessuna interpolazione.
// La cronologia è letta dal server (SQLite), non dalla cache del browser.
import { historyExtrema, windDirectionLabel } from './meteo-history-stats.js';
import { bindChartPointer } from './chart-pointer.js';
const NS = 'http://www.w3.org/2000/svg';
const hoursAvailable = [3, 6, 12, 24, 48];
const config = {
  visibilita: { metric: 'visibilita', stations: ['San Servolo', 'Marittima', "Sant'Andrea", 'LIPZ · Marco Polo'] },
  vento: { metric: 'vento', stations: ['San Giorgio', 'Misericordia', 'Marittima', "Sant'Andrea", 'LIPZ · Marco Polo'] },
  altri: { metric: 'temparia', stations: ['Palazzo Cavalli', 'San Giorgio'] }
};
const measures = {
  temparia: { label: 'Temperatura aria', stations: ['Palazzo Cavalli', 'San Giorgio'] },
  umidita: { label: 'Umidità', stations: ['Palazzo Cavalli', 'San Giorgio'] },
  pressione: { label: 'Pressione', stations: ['Palazzo Cavalli'] },
  tempacqua: { label: 'Temperatura acqua', stations: ['Punta Salute'] }
};
const state = Object.fromEntries(Object.entries(config).map(([key, value]) =>
  [key, { metric: value.metric, station: value.stations[0], hours: 3,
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
  for(const field of root.querySelectorAll('select[data-field]'))syncChoicePicker(field.id);
  for (const button of root.querySelectorAll('[data-mode]')) {
    button.setAttribute('aria-pressed', String(button.dataset.mode === item.mode));
  }
}
function renderExtrema(container, data) {
  const box = node('div', 'meteo-history-extrema');
  for (const stat of historyExtrema(data)) {
    const card = node('div', 'meteo-history-extrema-card');
    card.append(node('strong', 'meteo-history-extrema-title', stat.label));
    for (const [label, sample] of [['Min', stat.min], ['Max', stat.max]]) {
      const line = node('div', 'meteo-history-extrema-line');
      line.append(node('span', null, label));
      line.append(node('strong', null, sample
        ? fmt(sample.value, 1) + ' ' + stat.unit +
          (data.metric === 'vento' && Number.isFinite(sample.direction)
            ? ' · ' + windDirectionLabel(sample.direction) : '')
        : '—'));
      line.append(node('time', null, sample ? dateLabel(sample.time) : 'Nessuna misura'));
      card.append(line);
    }
    box.append(card);
  }
  container.append(box);
  if (data.station === 'LIPZ · Marco Polo') {
    container.append(node('p', 'meteo-history-note',
      'Gli estremi includono soltanto misure esatte: 9999/CAVOK significa ≥10 km, 0000 significa <50 m.'));
  }
}
function drawChart(container, data) {
  container.replaceChildren();
  renderExtrema(container, data);
  const raw = Array.isArray(data.points) ? data.points : [];
  const points = raw.map(p => ({ t: Date.parse(p.time), time: p.time, value: p.value,
    gust: p.gust, direction: p.direction, lowerBound: p.lowerBound, upperBound: p.upperBound }))
    .filter(p => Number.isFinite(p.t) && typeof p.value === 'number' && Number.isFinite(p.value))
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
  // Unità SVG proporzionate ai pixel disponibili: assi leggibili su telefono.
  const W = Math.max(220, Math.min(960, container.clientWidth - 2 || 360));
  const H = W < 480 ? 260 : 300, L = W < 480 ? 48 : 60, R = 16, T = 20, B = data.hours >= 24 ? 52 : 36;
  if (['visibilita','vento','umidita'].includes(data.metric)) lo = Math.max(0, lo);
  const X = time => L + (Math.max(from, Math.min(now, time)) - from) / (now - from) * (W - L - R);
  const Y = value => T + (hi - value) / (hi - lo) * (H - T - B);
  const wrap = node('div', 'meteo-history-chart-wrap');
  const svg = svgNode('svg', {
    class: 'meteo-history-svg', viewBox: `0 0 ${W} ${H}`, role: 'group', tabindex:0,
    'aria-label': `Grafico interattivo ${data.metric}, ${data.station}, ultime ${data.hours} ore.`
  });
  svg.append(svgNode('title', {}, `Andamento ${data.metric} – ${data.station}`));
  for (let index = 0; index <= 4; index++) {
    const value = lo + (hi - lo) * index / 4;
    const y = Y(value);
    svg.append(svgNode('line', { x1: L, y1: y, x2: W - R, y2: y, class: 'meteo-history-gridline' }));
    svg.append(svgNode('text', { x: L - 7, y: y + 4, class: 'meteo-history-axis', 'text-anchor': 'end' }, fmt(value)));
  }
  const steps = W < 480 ? 2 : data.hours >= 24 ? 3 : 4;
  for (let index = 0; index <= steps; index++) {
    const time = from + (now - from) * index / steps;
    const label = svgNode('text', { x:X(time), y:H - (data.hours >= 24 ? 28 : 12), class:'meteo-history-axis',
      'text-anchor':index === 0 ? 'start' : index === steps ? 'end' : 'middle' });
    if (data.hours >= 24) {
      label.append(svgNode('tspan', {x:X(time)}, new Date(time).toLocaleDateString('it-IT',{timeZone:'Europe/Rome',day:'2-digit',month:'2-digit'})),
        svgNode('tspan', {x:X(time),dy:16}, shortTime.format(new Date(time))));
    } else label.textContent=shortTime.format(new Date(time));
    svg.append(label);
  }
  // Non collegare punti che distano più di 20 minuti: niente dati inventati.
  const paths = (field, cls) => {
    let segment = [], previous = null;
    const flush = () => {
      if (segment.length >= 2) svg.append(svgNode('path', {
        d: segment.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p[field]).toFixed(1)}`).join(' '),
        class: cls
      }));
      segment = [];
    };
    for (const p of points) {
      if (!Number.isFinite(p[field]) || (field === 'value' && (p.lowerBound || p.upperBound))) {
        flush(); previous = null; continue;
      }
      if (previous && p.t - previous.t > 20 * 60_000) flush();
      segment.push(p);
      previous = p;
    }
    flush();
  };
  paths('value', 'meteo-history-line');
  if (data.metric === 'vento') paths('gust', 'meteo-history-gust');
  // Evidenzia gli estremi sul tracciato e nel riepilogo per l'intervallo scelto.
  // La direzione del vento, in gradi circolari, resta indicata nel riepilogo
  // senza sovrapporla all'asse delle velocità.
  for (const stat of historyExtrema(data).filter(item => item.key !== 'direction')) {
    for (const [kind, reading] of [['min', stat.min], ['max', stat.max]]) {
      if (!reading) continue;
      const t = Date.parse(reading.time);
      const dot = svgNode('circle', {
        cx: X(t), cy: Y(reading.value), r: 6,
        class: 'meteo-history-extreme-marker meteo-history-extreme-' + kind,
        'pointer-events': 'none'
      });
      dot.append(svgNode('title', {}, kind.toUpperCase() + ' ' + stat.label + ': ' +
        fmt(reading.value) + ' ' + stat.unit +
        (data.metric === 'vento' && Number.isFinite(reading.direction) ?
          ' · ' + windDirectionLabel(reading.direction) : '') + ' · ' + dateLabel(reading.time)));
      svg.append(dot);
    }
  }

  const selected = svgNode('line', { x1: X(points[0].t), y1: T, x2: X(points[0].t),
    y2: H - B, class: 'meteo-history-cursor', 'pointer-events': 'none' });
  svg.append(selected);
  for (const [i, p] of points.entries()) {
    const marker = svgNode('circle', { cx: X(p.t), cy: Y(p.value), r: 2.5,
      tabindex: -1, role: 'img', 'data-point-index': i, class: 'meteo-history-point',
      'aria-label': `Rilevazione ${dateLabel(p.time)}, ${p.lowerBound ? 'almeno ' : p.upperBound ? 'meno di ' : ''}${fmt(p.value)} ${data.unit}` });
    marker.append(svgNode('title', {}, `${dateLabel(p.time)}: ${p.lowerBound ? '≥ ' : p.upperBound ? '< ' : ''}${fmt(p.value)} ${data.unit}`));
    svg.append(marker);
  }
  wrap.append(svg);
  const detail = node('div', 'meteo-history-selection');
  detail.setAttribute('role', 'status');
  detail.setAttribute('aria-live', 'polite');
  const prev = node('button', 'ibtn');
  prev.setAttribute('aria-label','Rilevazione precedente');prev.title='Rilevazione precedente';prev.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-back"/></svg>';
  prev.type = 'button';
  const next = node('button', 'ibtn');
  next.setAttribute('aria-label','Rilevazione successiva');next.title='Rilevazione successiva';next.innerHTML='<svg class="ic icon-forward" aria-hidden="true"><use href="/icons/sprite.svg#i-back"/></svg>';
  next.type = 'button';
  const controls = node('div', 'meteo-history-point-controls');
  controls.append(prev, next);
  const detailText = node('div', 'meteo-history-selection-text');
  detail.append(detailText, controls);
  wrap.append(detail);
  let chosen = points.length - 1;
  function choose(index) {
    chosen = Math.max(0, Math.min(index, points.length - 1));
    const sample = points[chosen];
    const x = X(sample.t);
    selected.setAttribute('x1', x);
    selected.setAttribute('x2', x);
    detailText.replaceChildren();
    detailText.append(node('strong', null, dateLabel(sample.time)));
    detailText.append(node('span', null,
      (data.metric === 'vento' ? 'Media ' : 'Misura ') +
      (sample.lowerBound ? '≥ ' : sample.upperBound ? '< ' : '') + fmt(sample.value) + ' ' + data.unit));
    if (data.metric === 'vento') {
      detailText.append(node('span', null, 'Raffica ' +
        (Number.isFinite(sample.gust) ? fmt(sample.gust) + ' km/h' : '—')));
      detailText.append(node('span', null, 'Direzione ' + windDirectionLabel(sample.direction)));
    }
    prev.disabled = chosen === 0;
    next.disabled = chosen === points.length - 1;
    svg.querySelectorAll('.meteo-history-point').forEach((mark, i) =>
      mark.classList.toggle('is-selected', i === chosen));
  }
  prev.addEventListener('click', () => choose(chosen - 1));
  next.addEventListener('click', () => choose(chosen + 1));
  svg.addEventListener('click', event => {
    const mark = event.target.closest('[data-point-index]');
    if (mark) choose(Number(mark.dataset.pointIndex));
  });
  svg.addEventListener('focusin', event => {
    const mark = event.target.closest('[data-point-index]');
    if (mark) choose(Number(mark.dataset.pointIndex));
  });
  svg.addEventListener('keydown', event => {
    const mark = event.target.closest('[data-point-index]');
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault(); choose(mark ? Number(mark.dataset.pointIndex) : chosen);
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      choose(chosen + (event.key === 'ArrowRight' ? 1 : -1));
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault(); choose(event.key === 'Home' ? 0 : points.length-1);
    }
  });
  // Consultazione su touch: un tocco in qualunque posizione del grafico
  // seleziona il campione più vicino sull'asse temporale.
  bindChartPointer(svg, event => {
    const rect = svg.getBoundingClientRect();
    if (!rect.width) return;
    const svgX = (event.clientX - rect.left) * W / rect.width;
    let closest = 0, distance = Infinity;
    for (const [i, p] of points.entries()) {
      const delta = Math.abs(X(p.t) - svgX);
      if (delta < distance) { distance = delta; closest = i; }
    }
    choose(closest);
  });
  choose(chosen);
  container.append(wrap);
  container.append(node('p', 'meteo-history-note',
    points.length + ' rilevazioni · Tocca un punto, usa le frecce o seleziona una posizione del grafico.'));
  if (data.metric === 'vento') container.append(node('p', 'meteo-history-legend',
    'Linea continua: velocità media · Linea tratteggiata: raffica'));
}
function drawTable(container, data) {
  container.replaceChildren();
  renderExtrema(container, data);
  const raw = Array.isArray(data.points) ? data.points : [];
  if (!raw.length) {
    container.append(node('p', 'meteo-history-empty', 'Nessuna misurazione salvata.'));
    return;
  }
  const tableWrap = node('div', 'meteo-history-table-wrap');
  const table = node('table', 'meteo-history-table');
  const head = node('thead'); const tr = node('tr');
  const titles = data.metric === 'vento'
    ? ['Rilevazione', 'Media (km/h)', 'Raffica (km/h)', 'Direzione']
    : ['Rilevazione', 'Misura (' + data.unit + ')'];
  for (const title of titles) tr.append(node('th', null, title));
  head.append(tr); table.append(head);
  const extremes = historyExtrema(data);
  const minTimes = new Set(extremes.flatMap(s => s.min ? [s.min.time] : []));
  const maxTimes = new Set(extremes.flatMap(s => s.max ? [s.max.time] : []));
  const body = node('tbody');
  for (const point of [...raw].reverse()) {
    const line = node('tr');
    if (minTimes.has(point.time)) line.classList.add('meteo-history-row-min');
    if (maxTimes.has(point.time)) line.classList.add('meteo-history-row-max');
    line.append(node('td', null, dateLabel(point.time)));
    line.append(node('td', null, (point.lowerBound ? '≥ ' : point.upperBound ? '< ' : '') + fmt(point.value)));
    if (data.metric === 'vento') {
      line.append(node('td', null, point.gust == null ? '—' : fmt(point.gust)));
      line.append(node('td', null, windDirectionLabel(point.direction)));
    }
    body.append(line);
  }
  table.append(body); tableWrap.append(table); container.append(tableWrap);
  container.append(node('p', 'meteo-history-note',
    'Le righe con estremi sono evidenziate; i minimi e massimi per grandezza sono riepilogati sopra.'));
}
async function fetchHistory(key, force = false) {
  const item = state[key];
  const root = document.getElementById('meteo-history-' + key);
  if (!root || root.hidden || !document.getElementById('meteo-history-dialog')?.open) return;
  if (!force && Date.now() - item.lastLoad < 5 * 60_000 && sameData(item)) {
    renderHistory(key); return;
  }
  const pendingKey=[item.metric,item.station,item.hours].join('|');
  if(item.pendingKey===pendingKey)return;
  item.controller?.abort();
  const controller=new AbortController();item.controller=controller;
  item.pendingKey=pendingKey;
  const request = ++item.request;
  if(!sameData(item)){item.data=null;root.querySelector('[data-history-visual]').replaceChildren();}
  const status = root.querySelector('[data-history-status]');
  status.textContent = 'Recupero delle misurazioni…';
  if(sameData(item))renderHistory(key);
  try {
    const query = new URLSearchParams({ metric: item.metric, station: item.station, hours: String(item.hours) });
    const response = await fetch('/api/visibility/history?' + query, { cache: 'no-store',signal:controller.signal });
    if (!response.ok) throw new Error('Storico non disponibile');
    const data = await response.json();
    if (request !== item.request || root.hidden || !document.getElementById('meteo-history-dialog').open) return;
    if(data.metric!==item.metric||data.station!==item.station||Number(data.hours)!==item.hours)throw Error('Risposta storico non corrispondente');
    item.lastLoad = Date.now();
    item.data = data;
    status.textContent = 'Misurazioni salvate · ultime ' + item.hours + ' ore';
    renderHistory(key);
  } catch {
    if (request !== item.request) return;
    const previous=item.data;
    if (previous && previous.metric===item.metric && previous.station===item.station && previous.hours===item.hours) {
      status.textContent='Aggiornamento non disponibile. Restano visibili le ultime misurazioni caricate.';
      renderHistory(key);
    } else {
      item.data = null; status.textContent = 'Impossibile recuperare lo storico.';
      root.querySelector('[data-history-visual]').replaceChildren();
    }
  } finally {if(request===item.request){item.pendingKey=null;item.controller=null;}}
}

const sameData=item=>item.data&&item.data.metric===item.metric&&item.data.station===item.station&&Number(item.data.hours)===item.hours;
function renderHistory(key) {
  const root = document.getElementById('meteo-history-' + key);
  const item = state[key];
  const target = root?.querySelector('[data-history-visual]');
  if (!target || !sameData(item)) return;
  if (item.mode === 'table') drawTable(target, item.data);
  else drawChart(target, item.data);
}
function initRoot(key) {
  const root = document.getElementById('meteo-history-' + key);
  if (!root || root.dataset.ready) return;
  root.dataset.ready = 'true';

  const controls = node('div', 'meteo-history-controls');
  const field=(name,labelText)=>{
    const wrapper=node('div','meteo-history-field field'),label=node('label',null,labelText),select=node('select');
    select.id='meteo-history-'+key+'-'+name;select.dataset.field=name;label.htmlFor=select.id;
    wrapper.append(label,select);controls.append(wrapper);return select;
  };
  if(key==='altri')field('metric','Misura');
  field('station','Stazione');
  const hourSelect=field('hours','Intervallo');
  choices(hourSelect,hoursAvailable.map(n=>[String(n),String(n)+' ore']),String(state[key].hours));
  root.append(controls);
  for(const select of controls.querySelectorAll('select'))setupChoicePicker(select.id);
  const modes = node('div', 'admin-tabs meteo-history-mode-tabs');modes.setAttribute('role','group');modes.setAttribute('aria-label','Visualizzazione storico');
  for (const [mode, label] of [['chart', 'Grafico'], ['table', 'Tabella']]) {
    const btn = node('button', 'shift-control', label);
    btn.type = 'button';
    btn.dataset.mode = mode;
    modes.append(btn);
  }
  root.append(modes);
  const status = node('p', 'muted', 'Seleziona una stazione per visualizzare la cronologia.');
  status.dataset.historyStatus = 'true';status.setAttribute('role','status'); root.append(status);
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
  const dialog=document.getElementById('meteo-history-dialog');
  if(dialog&&!dialog.dataset.historyReady){dialog.dataset.historyReady='true';dialog.addEventListener('detailclosed',()=>{closeChoicePickers();for(const [key,item] of Object.entries(state)){item.request++;item.controller?.abort();item.controller=null;item.pendingKey=null;document.getElementById('meteo-history-'+key).hidden=true;}});}
}
export function openMeteoHistory(metric, station,origin=document.activeElement) {
  const key = metric === 'visibilita' ? 'visibilita' : metric === 'vento' ? 'vento' : 'altri';
  const root = document.getElementById('meteo-history-' + key);
  if (!root) return;
  initializeMeteoHistory();
  const item = state[key];
  item.metric = metric;
  item.station = station;
  item.lastLoad = 0;
  refreshControls(key);
  const dialog=document.getElementById('meteo-history-dialog');
  if(!openDetailDialog(dialog,origin))return;
  for(const name of Object.keys(config)){const section=document.getElementById('meteo-history-'+name);section.hidden=name!==key;if(name!==key){state[name].request++;state[name].controller?.abort();state[name].pendingKey=null;}}
  item.request++;item.controller?.abort();item.pendingKey=null;
  root.querySelector('[data-history-visual]').replaceChildren();
  fetchHistory(key, true);
}
export function showMeteoHistory(key) {
  if (!config[key]) return;
  initializeMeteoHistory();
  if (document.getElementById('meteo-history-dialog')?.open && (!state[key].data || Date.now() - state[key].lastLoad >= 5 * 60_000)) fetchHistory(key);
}
export function refreshMeteoHistory(force = false) {
  for (const [key, item] of Object.entries(state)) {
    if (item.data && (force || Date.now() - item.lastLoad >= 5 * 60_000)) fetchHistory(key, true);
  }
}

