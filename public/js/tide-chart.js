import { formatInstant } from './date-format.js';
import { boatPassages } from './transit-signals.js';
// Grafico marea: sei ore osservate, 18 ore future e mirino accessibile.
import { MOSE_REFERENCE_CM, moseEventTime } from './mose-event.js';
import { bindChartPointer, clearChartPointer } from './chart-pointer.js';
const HOUR = 3_600_000;
const MINUTE = 60_000;
let chosenTime = null;

const hhmm = time => new Date(time).toLocaleTimeString('it-IT', { timeZone:'Europe/Rome', hour: '2-digit', minute: '2-digit' });
const signed = value => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(Math.round(value))}`;
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

// Le etichette degli estremi sono facoltative: il valore rimane sempre nei
// quattro riquadri sopra il grafico. Non si stampa un testo se si sovrappone.
export function placeExtremeLabels(points, { X, Y, left, right, top, bottom, eventX = null, thresholdYs = [] }) {
  const placed = [];
  return points.map(point => {
    const text = signed(point.valore), half = Math.max(20, text.length * 3.6 + 4);
    const px = X(Date.parse(point.time)), py = Y(Number(point.valore));
    const horizontal = [px, px - half - 10, px + half + 10];
    const vertical = point.tipo === 'min' ? [py + 19, py - 10] : [py - 10, py + 19];
    for (const y of vertical) for (const rawX of horizontal) {
      const x = clamp(rawX, left + half, right - half);
      const box = { left: x - half - 3, right: x + half + 3, top: y - 13, bottom: y + 4 };
      if (box.top < top + 2 || box.bottom > bottom - 2) continue;
      if (eventX !== null && eventX >= box.left && eventX <= box.right) continue;
      if (thresholdYs.some(lineY => lineY >= box.top && lineY <= box.bottom)) continue;
      if (placed.some(other => box.left < other.right && box.right > other.left && box.top < other.bottom && box.bottom > other.top)) continue;
      placed.push(box);
      return { x, y, text };
    }
    return null;
  });
}

function segments(points, maxGap) {
  const result = [];
  let current = [];
  for (const point of points) {
    if (current.length && point.t - current.at(-1).t > maxGap) {
      if (current.length > 1) result.push(current);
      current = [];
    }
    current.push(point);
  }
  if (current.length > 1) result.push(current);
  return result;
}

function between(points, time, maxGap = Infinity) {
  for (let index = 0; index < points.length; index++) {
    const right = points[index];
    if (time === right.t) return right.v;
    if (index && time < right.t) {
      const left = points[index - 1];
      if (time < left.t || right.t - left.t > maxGap) return null;
      return left.v + (right.v - left.v) * (time - left.t) / (right.t - left.t);
    }
  }
  return null;
}

export function renderTideChart(data, boat = null, mose = null, {bridgeKey = null} = {}) {
  const svg = document.getElementById('tide-chart-svg');
  if (svg) clearChartPointer(svg);
  const readout = document.getElementById('tide-cursor-value');
  const historyNote = document.getElementById('tide-history-note');
  const markerList = document.getElementById('tide-chart-markers');
  if (!svg || !readout) return;
  const now = Date.now();
  const from = now - 6 * HOUR;
  const raw = Array.isArray(data?.punti) ? data.punti : [];
  const normalize = type => raw.filter(p => p.tipo === type).map(p => ({ t: Date.parse(p.time), v: Number(p.valore) }))
    .filter(p => Number.isFinite(p.t) && Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
  const observed = normalize('osservazione').filter(p => p.t >= from && p.t <= now + 5 * MINUTE);
  const allForecast = normalize('previsione').filter(p => p.t >= now);
  if(data?.consulted && data.available && Number.isFinite(data.livello_attuale) && allForecast.length)
    allForecast.unshift({t:now,v:data.livello_attuale});
  if (data?.available && !data.consulted && Number.isFinite(data.livello_attuale) && data.updated_at) {
    const t = Date.parse(data.updated_at);
    if (Number.isFinite(t) && !observed.some(point => point.t === t)) observed.push({ t, v: data.livello_attuale });
    observed.sort((a, b) => a.t - b.t);
  }
  if (!observed.length && !allForecast.length) {
    svg.replaceChildren();
    markerList?.replaceChildren();
    readout.textContent = 'Misure e previsioni non disponibili.';
    historyNote.textContent = 'La cronologia osservata non è disponibile.';
    return;
  }
  const observationGaps = observed.length < 2 || observed[0].t > from + 30 * MINUTE
    || observed.some((point, index) => index > 0 && point.t - observed[index - 1].t > 20 * MINUTE);
  historyNote.textContent = observationGaps
    ? 'Cronologia osservata parziale: i tratti senza misure restano vuoti. Il CSV ufficiale viene usato quando disponibile.'
    : 'Linea continua: misure osservate. Linea tratteggiata: curva ricavata dalla previsione ufficiale.';

  const to = now + 18 * HOUR;
  const forecast = allForecast.filter(point => point.t <= to);
  const width = svg.parentElement.clientWidth ? Math.max(1, svg.parentElement.clientWidth - 22) : 360;
  const height = width < 450 ? 250 : 290;
  const L = 44, R = 14, T = 42, B = 34;
  const bridgeLines = boatPassages(boat).filter(([key])=>!bridgeKey || key===bridgeKey)
    .filter(([key]) => boat?.[`soglia_${key}`] != null)
    .map(([key, label]) => ({ label, value: Number(boat[`soglia_${key}`]) }))
    .filter(item => Number.isFinite(item.value));
  const values = [...observed, ...forecast].map(point => point.v).concat(bridgeLines.map(line => line.value), MOSE_REFERENCE_CM);
  let low = Math.floor((Math.min(...values) - 10) / 20) * 20;
  let high = Math.ceil((Math.max(...values) + 10) / 20) * 20;
  if (high - low < 60) { low -= 20; high += 20; }
  const X = t => L + (t - from) / (to - from) * (width - L - R);
  const Y = v => T + (high - v) / (high - low) * (height - T - B);
  const eventTime = mose?.available && !mose.stale && mose.stato === 'programmato' ? moseEventTime(mose.evento) : null;
  const planned = eventTime !== null && eventTime >= now && eventTime <= to;
  const eventX = planned ? X(eventTime) : null;
  const pointPath = points => points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(' ');
  const obsPaths = segments(observed, 20 * MINUTE).map(group => `<path class="tide-observed" d="${pointPath(group)}"/>`).join('');
  const forecastStart = !data?.consulted && observed.at(-1) && now - observed.at(-1).t <= 30 * MINUTE ? [observed.at(-1), ...forecast] : forecast;
  const forecastPath = forecastStart.length > 1 ? `<path class="tide-forecast" d="${pointPath(forecastStart)}"/>` : '';
  const gridStep = high - low > 130 ? 40 : 20;
  let grid = '';
  for (let v = Math.ceil(low / gridStep) * gridStep; v <= high; v += gridStep) {
    grid += `<line class="tide-grid" x1="${L}" x2="${width - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="tide-axis" x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${signed(v)}</text>`;
  }
  const tickHours = width < 450 ? 6 : 3;
  let lastTickRight = -Infinity;
  for (let offset = -6; offset <= Math.ceil((to - now) / HOUR); offset += tickHours) {
    const t = now + offset * HOUR;
    if (t > to) break;
    const px = X(t);
    grid += `<line class="tide-grid" x1="${px}" x2="${px}" y1="${T}" y2="${height - B}"/>`;
    const label = offset === 0 ? 'ora' : hhmm(t);
    const labelHalf = label === 'ora' ? 10 : 17;
    const labelX = clamp(px, L + labelHalf, width - R - labelHalf);
    if (labelX - labelHalf > lastTickRight + 5) {
      grid += `<text class="tide-axis" x="${labelX}" y="${height - 10}" text-anchor="middle">${label}</text>`;
      lastTickRight = labelX + labelHalf;
    }
  }
  const extremes = (data?.estremi || []).filter(p => Number.isFinite(Number(p.valore)) && Date.parse(p.time) >= now && Date.parse(p.time) <= to).slice(0, 4);
  const labelPositions = placeExtremeLabels(extremes, { X, Y, left: L, right: width - R, top: T, bottom: height - B,
    eventX, thresholdYs: [Y(MOSE_REFERENCE_CM), ...bridgeLines.map(line => Y(line.value))] });
  const marks = extremes.map((point, index) => {
    const px = X(Date.parse(point.time)), py = Y(Number(point.valore));
    const label = labelPositions[index];
    return `<circle class="tide-extreme" cx="${px}" cy="${py}" r="4"/>${label ? `<text class="tide-extreme-label" x="${label.x}" y="${label.y}" text-anchor="middle">${label.text}</text>` : ''}`;
  }).join('');
  const thresholds = bridgeLines.map((line, index) => `<line class="tide-threshold tide-threshold-${index}" x1="${L}" x2="${width - R}" y1="${Y(line.value)}" y2="${Y(line.value)}"/>`).join('');
  const focusBand = bridgeKey ? `<rect class="tide-focus-band" x="${X(now)}" y="${T}" width="${X(now+2*HOUR)-X(now)}" height="${height-T-B}"/>` : '';
  const moseLines = `<line class="tide-mose-reference" x1="${L}" x2="${width - R}" y1="${Y(MOSE_REFERENCE_CM)}" y2="${Y(MOSE_REFERENCE_CM)}"/>${planned
    ? `<line class="tide-mose-planned" x1="${eventX}" x2="${eventX}" y1="${T}" y2="${height - B}"/><text class="tide-mose-time" x="${clamp(eventX, L + 45, width - R - 45)}" y="20" text-anchor="middle">MOSE ${hhmm(eventTime)}</text>` : ''}`;
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('aria-label', `Marea nelle ultime sei ore e nelle prossime 18 ore. Riferimento MOSE ${MOSE_REFERENCE_CM} centimetri.${planned ? ` Sollevamento programmato alle ${hhmm(eventTime)}.` : ''} Tocca il grafico o usa le frecce per spostare il mirino.`);
  svg.innerHTML = `<title>Livello di marea osservato e previsto</title>${focusBand}${grid}${thresholds}${moseLines}<line class="tide-now" x1="${X(now)}" x2="${X(now)}" y1="${T}" y2="${height - B}"/>${obsPaths}${forecastPath}${marks}<line id="tide-cursor-line" class="tide-cursor" y1="${T}" y2="${height - B}"/><circle id="tide-cursor-dot" class="tide-cursor-dot" r="6"/>`;
  if (markerList) {
    const markers = [{ className: 'tide-marker-mose', text: `MOSE · riferimento ${signed(MOSE_REFERENCE_CM)} cm` },
      ...bridgeLines.map((line, index) => ({ className: `tide-marker-bridge tide-marker-bridge-${index}`, text: `${line.label} ${signed(line.value)} cm` }))];
    if(bridgeKey)markers.push({className:'tide-marker-focus',text:'Fascia evidenziata: prossime 2 ore'});
    for (const marker of markers) {
      const item = document.createElement('span'); item.className = marker.className;
      const swatch = document.createElement('i'); swatch.setAttribute('aria-hidden', 'true');
      item.append(swatch, document.createTextNode(marker.text));
      marker.node = item;
    }
    markerList.replaceChildren(...markers.map(marker => marker.node));
  }
  const setCursor = time => {
    const t = Math.max(from, Math.min(to, time));
    chosenTime = Math.abs(t - now) < 2 * MINUTE ? null : t;
    const lastObserved = observed.at(-1)?.t ?? -Infinity;
    const value = t <= lastObserved ? between(observed, t, 20 * MINUTE) : between(forecastStart, t);
    const kind = t <= lastObserved ? 'osservato' : 'previsto';
    const px = X(t);
    svg.querySelector('#tide-cursor-line').setAttribute('x1', px);
    svg.querySelector('#tide-cursor-line').setAttribute('x2', px);
    const dot = svg.querySelector('#tide-cursor-dot');
    dot.hidden = value == null;
    if (value != null) { dot.setAttribute('cx', px); dot.setAttribute('cy', Y(value)); }
    const label = formatInstant(t,{shortDate:true});
    readout.textContent = `${label} · ${value == null ? 'nessun dato disponibile' : `${signed(value)} cm · ${kind}`}`;
    svg.setAttribute('aria-label', `Marea osservata e prevista. Riferimento MOSE ${MOSE_REFERENCE_CM} centimetri.${planned ? ` Sollevamento programmato alle ${hhmm(eventTime)}.` : ''} ${label}: ${value == null ? 'nessun dato' : `${signed(value)} centimetri, ${kind}`}`);
  };
  svg.onkeydown = event => {
    const delta = { ArrowLeft: -5 * MINUTE, ArrowDown: -5 * MINUTE,
      ArrowRight: 5 * MINUTE, ArrowUp: 5 * MINUTE, PageDown: -30 * MINUTE, PageUp: 30 * MINUTE }[event.key];
    if (delta == null && event.key !== 'Home' && event.key !== 'End') return;
    event.preventDefault();
    setCursor(event.key === 'Home' ? from : event.key === 'End' ? to : (chosenTime ?? now) + delta);
  };
  const pointerTime = event => {
    const rect = svg.getBoundingClientRect();
    return from + ((event.clientX - rect.left) / rect.width * width - L) / (width - L - R) * (to - from);
  };
  bindChartPointer(svg, event => setCursor(pointerTime(event)));
  svg.onselectstart = event => event.preventDefault();
  setCursor(chosenTime ?? now);
}
