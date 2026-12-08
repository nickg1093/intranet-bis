import { weatherReadingStale, withWeatherAge } from './weather-state.js';
// Meteo lagunare: presentazione delle letture, senza interpolazioni o classificazioni operative.
import { initializeMeteoHistory, showMeteoHistory, openMeteoHistory, refreshMeteoHistory } from './meteo-history-ui.js?v=4';
import { windDirectionLabel } from './meteo-history-stats.js';
import { meteoAlert } from './meteo-alerts.js';
const FORCE_REFRESH_MS = 5 * 60_000;
let lastLoad = 0;
let inflight = null;
let lastMeasurementsSignature = null;
let lastObservationSignature = null;
let lastCardsDrawnAt = 0;
let lastHistoryDrawnAt = 0;
// Un nuovo dato aggiorna subito alla prima rilevazione del polling;
// in assenza di variazioni le viste sono comunque riallineate ogni 5 min.
export function shouldRefreshMeteoView(signature, previous, lastDrawnAt, now) {
  return previous === null || signature !== previous ||
    !lastDrawnAt || now - lastDrawnAt >= FORCE_REFRESH_MS;
}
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
function readingCard({ station, value, unit, observedAt, stale, valid, extra = [], metric, lowerBound = false, upperBound = false, source = null, restored = false }) {
  stale = weatherReadingStale({nome:station,ultimoDato:observedAt,stale});
  const card = el('article', 'meteo-reading');
  card.dataset.readingKey=metric+':'+station;
  card.dataset.state = !valid ? 'missing' : stale ? 'stale' : 'current';

  const heading = el('div', 'meteo-reading-top');
  heading.append(el('h5', 'meteo-reading-station', station));
  const state = el('span', 'meteo-reading-state',
    !valid ? 'Non disponibile' : stale ? 'Non aggiornato' : 'Aggiornato');
  const stateIcon=document.createElementNS('http://www.w3.org/2000/svg','svg');stateIcon.setAttribute('class','ic sm');stateIcon.setAttribute('aria-hidden','true');const stateUse=document.createElementNS(stateIcon.namespaceURI,'use');stateUse.setAttribute('href','/icons/sprite.svg#i-'+(!valid||stale?'alert':'check'));stateIcon.append(stateUse);state.prepend(stateIcon);heading.append(state);
  const alert = valid && !stale ? meteoAlert(metric, value) : null;
  if (alert) {
    card.dataset.alert = 'warning';
    const warning = el('span', 'meteo-warning');
    warning.setAttribute('role', 'img');
    warning.setAttribute('aria-label', alert.label);
    warning.title = alert.label;
    const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    icon.classList.add('ic');
    icon.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '/icons/sprite.svg#i-alert');
    icon.append(use);
    warning.append(icon,el('span','meteo-warning-label',alert.label));
    heading.append(warning);
  }
  card.append(heading);

  const metricDisplay = el('div', 'meteo-reading-main');
  const visibleValue = !valid ? '—' : (lowerBound ? '≥ ' : upperBound ? '< ' : '') + format(value, unit === 'm' ? 0 : 1);
  metricDisplay.append(el('strong', 'meteo-reading-value', visibleValue));
  if (valid) metricDisplay.append(el('span', 'meteo-reading-unit', unit));
  const timestamp = el('p', 'meteo-reading-time');
  timestamp.setAttribute('aria-label','Orario della misura');
  timestamp.append(el('time', null, safeTime(observedAt)));
  timestamp.querySelector('time').dateTime = observedAt || '';
  metricDisplay.append(timestamp);
  card.append(metricDisplay);
  if (source) {card.title=source;card.append(el('p','meteo-reading-source','Aeroporto · METAR'));}
  if (restored) card.append(el('small', 'meteo-reading-source', 'Misura ripristinata dall’archivio'));
  if (lowerBound) card.setAttribute('aria-description','Limite minimo METAR: non è una misura esatta.');
  if (upperBound) card.setAttribute('aria-description','Limite massimo METAR: visibilità inferiore al valore riportato.');

  if (extra.length) {
    const details = el('dl', 'meteo-reading-details');
    for (const item of extra) {
      const line = el('div', 'meteo-reading-detail');
      line.append(el('dt', null, item.label), el('dd', null, item.value));
      details.append(line);
    }
    card.append(details);
  }
  if (metric) {
    // La scheda intera è il controllo: niente bottone annidato o spazio sprecato.
    // Accessibile anche con Tab + Invio/Spazio.
    card.classList.add('meteo-reading-interactive');
    card.setAttribute('role', 'button');
    card.tabIndex = 0;
    card.setAttribute('aria-label', 'Apri storico ' + station + ' · ' +
      (metric === 'visibilita' ? 'Visibilità' : metric === 'vento' ? 'Vento' : metric));
    card.setAttribute('aria-haspopup','dialog');
    const open = () => openMeteoHistory(metric, station,card);
    card.addEventListener('click', open);
    card.addEventListener('keydown', event => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      open();
    });
    const chevron = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    chevron.classList.add('ic', 'meteo-reading-chevron');
    chevron.setAttribute('aria-hidden', 'true');
    const chevronUse = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    chevronUse.setAttribute('href', '/icons/sprite.svg#i-chart');
    chevron.append(chevronUse);
    const hint=el('span','meteo-history-hint','Storico');hint.append(chevron);card.append(hint);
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
      observedAt: reading.ultimoDato, metric: 'visibilita',
      lowerBound: reading.limiteInferiore, upperBound: reading.limiteSuperiore,
      source: reading.nome.startsWith('LIPZ') ? 'NOAA · METAR aeroportuale, non visibilità lagunare' : null, restored:reading.restored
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
      heading.append(el('h4', null, category.title));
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
        { label: 'Raffica', value: Number.isFinite(reading.rafficaKmh) ?
          format(reading.rafficaKmh) + ' km/h' : '—' },
        { label: 'Direzione', value: reading.direzioneVariabile
          ? 'Variabile (VRB)' : windDirectionLabel(reading.direzione) }
      ] : [];
      grid.append(readingCard({
        station: reading.nome, value, unit: units, valid, stale: reading.stale,
        observedAt: reading.ultimoDato, extra, metric: category.key, restored:reading.restored
      }));
    }
    if (!readings.length) grid.append(emptyMessage('Nessuna misura pubblicata dalla fonte.'));
    section.append(grid);
    target.append(section);
  }
}


// La home mostra due righe indipendenti: un visibilimetro e un anemometro
// a rotazione ogni 5 secondi. Data, stazione e valore cambiano insieme.
const preview = {
  vis: { readings: [], index: 0 },
  wind: { readings: [], index: 0 }
};
let previewTimer = null;
function setPreviewText(id, value) {
  const element = document.getElementById(id);
  if (element) element.textContent = value;
}
function paintPreviewRow(kind) {
  const item = preview[kind];
  const isVisibility = kind === 'vis';
  const id = isVisibility ? 'home-meteo-vis' : 'home-meteo-wind';
  const row = document.getElementById(isVisibility ? 'home-meteo-visibility-row' : 'home-meteo-wind-row');
  const unit = isVisibility ? 'm' : 'km/h';
  const rawSelected = item.readings.length ? item.readings[item.index % item.readings.length] : null;
  const selected = rawSelected ? {...rawSelected,stale:weatherReadingStale(rawSelected)} : null;
  const value = selected && (isVisibility ? selected.visibilita : selected.velocitaKmh);
  const valid = Number.isFinite(value);
  const time = selected?.ultimoDato;
  if (row) {
    row.dataset.state = !valid ? 'missing' : selected.stale ? 'stale' : 'current';
    const warning = valid && !selected?.stale && meteoAlert(isVisibility ? 'visibilita' : 'vento', value);
    row.dataset.alert = warning ? 'warning' : 'none';
    let mark = row.querySelector('.home-meteo-alert');
    if (warning && !mark) {
      mark = document.createElement('span');
      mark.className = 'home-meteo-alert';
      mark.setAttribute('role', 'img');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.classList.add('ic');
      svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
      use.setAttribute('href', '/icons/sprite.svg#i-alert');
      svg.append(use);
      mark.append(svg);
      row.append(mark);
    }
    if (mark) {
      mark.hidden = !warning;
      if (warning) { mark.setAttribute('aria-label', warning.label); mark.title = warning.label; }
    }
  }
  setPreviewText(id + '-station', selected?.nome || 'Nessuna stazione');
  const qualifier = isVisibility && selected ? (selected.limiteInferiore ? '≥ ' : selected.limiteSuperiore ? '< ' : '') : '';
  setPreviewText(id + '-value', (valid ? qualifier + format(value, isVisibility ? 0 : 1) : '—') + ' ' + unit);
  setPreviewText(id + '-time',
    time ? 'Rilevazione ' + safeTime(time) + (selected.stale ? ' · Non aggiornata' : selected.restored ? ' · Archivio' : '')
      : 'Rilevazione non disponibile');
}
function refreshMeteoPreview(visibility, wind) {
  // Mantieni anche stazioni senza valore: la home indica chiaramente
  // quando un sensore è assente invece di nasconderlo.
  preview.vis.readings = Array.isArray(visibility) ? visibility : [];
  preview.wind.readings = Array.isArray(wind) ? wind : [];
  for (const kind of ['vis', 'wind']) {
    const data = preview[kind];
    if (data.readings.length) data.index %= data.readings.length;
    else data.index = 0;
    paintPreviewRow(kind);
  }
  if (previewTimer === null) {
    previewTimer = setInterval(() => {
      const dashboard = document.getElementById('dashboard');
      if (document.hidden || !dashboard || dashboard.hidden) return;
      for (const kind of ['vis', 'wind']) {
        const data = preview[kind];
        if (data.readings.length > 1) data.index = (data.index + 1) % data.readings.length;
        paintPreviewRow(kind);
      }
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
let meteoEtag = null, lastPayload = null, lastView = null;
export async function loadVisibility(force = false) {
  initializeMeteoHistory();
  initTabs();
  if (!force && Date.now() - lastLoad < 60_000) return;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const response = await fetch('/api/visibility', { cache: 'no-store', headers:meteoEtag?{'If-None-Match':meteoEtag}:{} });
      if (!response.ok && response.status!==304) throw new Error('HTTP ' + response.status);
      const data = response.status===304 ? lastPayload : await response.json();
      if(!data)throw new Error('Dati meteo assenti');
      meteoEtag=response.headers.get('ETag')||meteoEtag;lastPayload=data;
      lastLoad = Date.now();
      const vis = withWeatherAge([
        ...(Array.isArray(data.stazioni) ? data.stazioni : []),
        ...(Array.isArray(data.metar?.stazioni) ? data.metar.stazioni : [])
      ]);
      const freshVis = vis.filter(v => !v.stale && Number.isFinite(v.visibilita)).length;
      const cpsm = {...data.cpsm,categorie:Object.fromEntries(
        Object.entries(data.cpsm?.categorie || {}).map(([key,rows])=>[key,withWeatherAge(rows)]))};



      if (!data.enabled) sourceStatus('visibility-status', 'Fonte vePORTO disattivata nel server', 'unavailable');
      else if (!freshVis) sourceStatus('visibility-status', 'Misure non disponibili o non aggiornate', 'unavailable');
      else sourceStatus('visibility-status', (data.restored ? 'Archivio · ' : '') + freshVis + ' su 4 stazioni aggiornate', freshVis === 4 ? 'current' : 'partial');

      const lipzWind = vis.find(row=>row.nome.startsWith('LIPZ'));
      const windRows = [
        ...(cpsm?.categorie?.vento || []),
        ...(lipzWind ? [{
          nome: lipzWind.nome,
          velocitaKmh: lipzWind.velocitaKmh,
          rafficaKmh: lipzWind.rafficaKmh,
          direzione: lipzWind.direzione,
          direzioneVariabile: lipzWind.direzioneVariabile,
          ultimoDato: lipzWind.ultimoDato,
          restored:lipzWind.restored,
          stale: lipzWind.stale || !Number.isFinite(lipzWind.velocitaKmh)
        }] : [])
      ];
      const otherRows = Object.entries(cpsm?.categorie || {})
        .filter(([name]) => name !== 'vento').flatMap(([, rows]) => rows);
      const windFresh = windRows.filter(row => !row.stale && Number.isFinite(row.velocitaKmh)).length;
      const otherFresh = otherRows.filter(row => !row.stale && Number.isFinite(row.valore)).length;
      sourceStatus('cpsm-status',
        windFresh ? windFresh + ' su 5 stazioni aggiornate' : 'Vento non disponibile o non aggiornato',
        windFresh === 5 ? 'current' : windFresh ? 'partial' : 'unavailable');
      sourceStatus('cpsm-other-status',
        otherFresh ? otherFresh + ' su 6 misure aggiornate' : 'Misure non disponibili o non aggiornate',
        otherFresh === 6 ? 'current' : otherFresh ? 'partial' : 'unavailable');

      lastView = {vis,windRows,cpsm:{...cpsm,categorie:{...cpsm?.categorie,vento:windRows}}};
      // Il polling consulta la fonte; il frontend aggiorna quando cambia
      // una misura o scadono i cinque minuti dall'ultimo aggiornamento.
      // Includi "stale" per segnalare correttamente letture diventate vecchie.
      const signature = JSON.stringify([
        ...vis.map(r => [r.nome, r.ultimoDato, r.visibilita, r.stale, r.limiteInferiore, r.limiteSuperiore]),
        ...windRows.filter(r => r.nome.startsWith('LIPZ')).map(r =>
          ['metar-vento', r.nome, r.ultimoDato, r.velocitaKmh, r.rafficaKmh, r.direzione, r.stale]),
        ...Object.entries(cpsm?.categorie || {}).flatMap(([metric, rows]) =>
          rows.map(r => [metric, r.nome, r.ultimoDato, r.valore,
            r.velocitaKmh, r.rafficaKmh, r.direzione, r.stale]))
      ]);
      const checkedAt = Date.now();
      const checks=[['vePORTO',data.checked_at,data.last_check_ok===false],['CPSM',data.cpsm?.checked_at,Object.values(data.cpsm?.checks||{}).some(check=>check.ok===false)],['METAR',data.metar?.checked_at,data.metar?.last_check_ok===false]]
        .map(([label,time,failed])=>label+' '+(time?safeTime(time):'non disponibile')+(failed?' · fonte non raggiungibile':''));
      document.getElementById('meteo-check-time').textContent='Ultimo controllo · '+checks.join(' · ')+'. Orari nelle righe: misura originale.';
      if (shouldRefreshMeteoView(signature, lastMeasurementsSignature, lastCardsDrawnAt, checkedAt)) {
        lastMeasurementsSignature = signature;
        lastCardsDrawnAt = checkedAt;
        const focusKey=document.activeElement?.dataset.readingKey;
        renderVisibility(vis);
        renderCpsm({ ...cpsm, categorie: { ...cpsm?.categorie, vento: windRows } });
        refreshMeteoPreview(vis, windRows);
        if(focusKey)[...document.querySelectorAll('[data-reading-key]')].find(node=>node.dataset.readingKey===focusKey)?.focus({preventScroll:true});
      }
      // Ricarica gli storici alla comparsa di nuovi timestamp o, comunque,
      // almeno ogni cinque minuti per aggiornare la finestra mobile.
      const observationSignature = JSON.stringify([
        ...vis.map(r => [r.nome, r.ultimoDato]),
        ...windRows.filter(r => r.nome.startsWith('LIPZ')).map(r => ['metar-vento', r.nome, r.ultimoDato]),
        ...Object.entries(cpsm?.categorie || {}).flatMap(([metric, rows]) =>
          rows.map(r => [metric, r.nome, r.ultimoDato]))
      ]);
      if (shouldRefreshMeteoView(observationSignature, lastObservationSignature, lastHistoryDrawnAt, checkedAt)) {
        lastObservationSignature = observationSignature;
        lastHistoryDrawnAt = checkedAt;
        refreshMeteoHistory(true);
      }
    } catch {
      if(lastView) {renderVisibility(lastView.vis);renderCpsm(lastView.cpsm);refreshMeteoPreview(lastView.vis,lastView.windRows);} else refreshMeteoPreview([], []);
      document.getElementById('meteo-check-time').textContent='Ultimo tentativo di controllo non riuscito. Gli orari nelle righe restano quelli delle misure.';
      sourceStatus('visibility-status', 'Impossibile recuperare la visibilità', 'unavailable');
      sourceStatus('cpsm-status', 'Impossibile recuperare il vento', 'unavailable');
      sourceStatus('cpsm-other-status', 'Impossibile recuperare i dati del Comune', 'unavailable');
    }
  })().finally(() => { inflight = null; });
  return inflight;
}

