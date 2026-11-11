// Grafico marea: sei ore osservate, 18 ore future e mirino accessibile.
const HOUR = 3_600_000;
const MINUTE = 60_000;
let chosenTime = null;

const hhmm = time => new Date(time).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
const signed = value => `${value > 0 ? '+' : value < 0 ? '−' : ''}${Math.abs(Math.round(value))}`;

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

export function renderTideChart(data, boat = null) {
  const svg = document.getElementById('tide-chart-svg');
  const readout = document.getElementById('tide-cursor-value');
  const historyNote = document.getElementById('tide-history-note');
  if (!svg || !readout) return;
  const now = Date.now();
  const from = now - 6 * HOUR;
  const raw = Array.isArray(data?.punti) ? data.punti : [];
  const normalize = type => raw.filter(p => p.tipo === type).map(p => ({ t: Date.parse(p.time), v: Number(p.valore) }))
    .filter(p => Number.isFinite(p.t) && Number.isFinite(p.v)).sort((a, b) => a.t - b.t);
  const observed = normalize('osservazione').filter(p => p.t >= from && p.t <= now + 5 * MINUTE);
  const allForecast = normalize('previsione').filter(p => p.t >= now);
  if (data?.available && Number.isFinite(data.livello_attuale) && data.updated_at) {
    const t = Date.parse(data.updated_at);
    if (Number.isFinite(t) && !observed.some(point => point.t === t)) observed.push({ t, v: data.livello_attuale });
    observed.sort((a, b) => a.t - b.t);
  }
  if (!observed.length && !allForecast.length) {
    svg.replaceChildren();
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
  const L = 44, R = 12, T = 25, B = 34;
  const bridgeLines = [['tronchetto', 'Tronchetto'], ['scomenzera', 'Scomenzera'], ['guglie', 'Guglie']]
    .filter(([key]) => boat?.[`soglia_${key}`] != null)
    .map(([key, label]) => ({ label, value: Number(boat[`soglia_${key}`]) }))
    .filter(item => Number.isFinite(item.value));
  const values = [...observed, ...forecast].map(point => point.v).concat(bridgeLines.map(line => line.value));
  let low = Math.floor((Math.min(...values) - 10) / 20) * 20;
  let high = Math.ceil((Math.max(...values) + 10) / 20) * 20;
  if (high - low < 60) { low -= 20; high += 20; }
  const X = t => L + (t - from) / (to - from) * (width - L - R);
  const Y = v => T + (high - v) / (high - low) * (height - T - B);
  const pointPath = points => points.map((p, i) => `${i ? 'L' : 'M'}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`).join(' ');
  const obsPaths = segments(observed, 20 * MINUTE).map(group => `<path class="tide-observed" d="${pointPath(group)}"/>`).join('');
  const forecastStart = observed.at(-1) && now - observed.at(-1).t <= 30 * MINUTE ? [observed.at(-1), ...forecast] : forecast;
  const forecastPath = forecastStart.length > 1 ? `<path class="tide-forecast" d="${pointPath(forecastStart)}"/>` : '';
  const gridStep = high - low > 130 ? 40 : 20;
  let grid = '';
  for (let v = Math.ceil(low / gridStep) * gridStep; v <= high; v += gridStep) {
    grid += `<line class="tide-grid" x1="${L}" x2="${width - R}" y1="${Y(v)}" y2="${Y(v)}"/><text class="tide-axis" x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${signed(v)}</text>`;
  }
  const tickHours = width < 450 ? 6 : 3;
  for (let offset = -6; offset <= Math.ceil((to - now) / HOUR); offset += tickHours) {
    const t = now + offset * HOUR;
    if (t > to) break;
    const px = X(t);
    grid += `<line class="tide-grid" x1="${px}" x2="${px}" y1="${T}" y2="${height - B}"/><text class="tide-axis" x="${px}" y="${height - 10}" text-anchor="middle">${offset === 0 ? 'ora' : hhmm(t)}</text>`;
  }
  const extremes = (data?.estremi || []).filter(p => Number.isFinite(Number(p.valore)) && Date.parse(p.time) >= now && Date.parse(p.time) <= to).slice(0, 4);
  const marks = extremes.map(point => {
    const px = X(Date.parse(point.time)), py = Y(Number(point.valore));
    const place = point.tipo === 'min' ? 17 : -10;
    return `<circle class="tide-extreme" cx="${px}" cy="${py}" r="4"/><text class="tide-extreme-label" x="${px}" y="${py + place}" text-anchor="middle">${signed(point.valore)}</text>`;
  }).join('');
  const thresholds = bridgeLines.map((line, index) => `<line class="tide-threshold tide-threshold-${index}" x1="${L}" x2="${width - R}" y1="${Y(line.value)}" y2="${Y(line.value)}"/><text class="tide-threshold-label" x="${L + 4}" y="${Y(line.value) - 5}">${line.label} ${signed(line.value)}</text>`).join('');
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('aria-label', 'Marea nelle ultime sei ore e nelle prossime 18 ore. Tocca il grafico o usa le frecce per spostare il mirino.');
  svg.innerHTML = `<title>Livello di marea osservato e previsto</title>${grid}${thresholds}<line class="tide-now" x1="${X(now)}" x2="${X(now)}" y1="${T}" y2="${height - B}"/>${obsPaths}${forecastPath}${marks}<line id="tide-cursor-line" class="tide-cursor" y1="${T}" y2="${height - B}"/><circle id="tide-cursor-dot" class="tide-cursor-dot" r="6"/>`;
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
    const label = new Date(t).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    readout.textContent = `${label} · ${value == null ? 'nessun dato disponibile' : `${signed(value)} cm · ${kind}`}`;
    svg.setAttribute('aria-label', `Marea osservata e prevista. ${label}: ${value == null ? 'nessun dato' : `${signed(value)} centimetri, ${kind}`}`);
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
  svg.onpointerdown = event => { svg.focus(); svg.setPointerCapture?.(event.pointerId); setCursor(pointerTime(event)); };
  svg.onpointermove = event => { if (event.buttons) setCursor(pointerTime(event)); };
  setCursor(chosenTime ?? now);
}
