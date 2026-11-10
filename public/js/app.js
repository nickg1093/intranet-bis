document.addEventListener('DOMContentLoaded', () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  const btnTheme = document.getElementById('btn-theme');
  try {
    const savedTheme = localStorage.getItem('intranet.theme');
    if (savedTheme === 'light' || savedTheme === 'dark') document.documentElement.setAttribute('data-theme', savedTheme);
  } catch { /* Memoria browser non disponibile: si usa il tema iniziale. */ }
  btnTheme.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('intranet.theme', next); } catch { /* Preferenza solo temporanea. */ }
  });

  loadTide();
  loadBoats();
  loadUser();
  setInterval(async () => {
    await loadTide();
    await loadBoats();
  }, 5 * 60 * 1000);

  const modalBoat = document.getElementById('modal-boat');
  const modalNewReport = document.getElementById('modal-new-report');
  const modalProfile = document.getElementById('modal-profile');
  const modalAdmin = document.getElementById('modal-admin');
  const modalReportAction = document.getElementById('modal-report-action');

  document.querySelectorAll('.modal-close, .modal-close-rep, .modal-close-prof, .modal-close-admin').forEach(btn => {
    btn.addEventListener('click', () => {
      modalBoat.hidden = true;
      modalNewReport.hidden = true;
      modalProfile.hidden = true;
      modalAdmin.hidden = true;
      modalReportAction.hidden = true;
    });
  });
  document.getElementById('btn-confirm-report-action').addEventListener('click', submitReportAction);

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login.html';
  });

  document.getElementById('btn-profile').addEventListener('click', () => {
    modalProfile.hidden = false;
  });

  document.querySelectorAll('[data-open-view]').forEach(button => button.addEventListener('click', () => openView(button.dataset.openView)));
  document.getElementById('btn-back').addEventListener('click', () => {
    if (history.state?.view) return history.back();
    const url = new URL(location.href);
    url.searchParams.delete('view');
    history.replaceState(null, '', url);
    showView(null);
  });
  window.addEventListener('popstate', () => showView(new URL(location.href).searchParams.get('view')));
  showView(new URL(location.href).searchParams.get('view'));
  document.getElementById('btn-admin').addEventListener('click', () => { modalAdmin.hidden = false; loadAdminUsers(); });
});

let currentBoatId = null;
let favoriteBoatIds = new Set();
let boatRecords = [];
let showAllBoats = false;
let tideData = null;
let pendingReportAction = null;
let gtfsTrips = [];
let gtfsRoutes = new Map();
let gtfsLoadedAt = 0;
let currentUser = null;

const views = new Set(['marea', 'flotta', 'orari', 'turni']);
function showView(name) {
  const active = views.has(name) ? name : null;
  document.getElementById('dashboard').hidden = Boolean(active);
  document.getElementById('view-toolbar').hidden = !active;
  document.getElementById('view-title').textContent = active ? active[0].toLocaleUpperCase('it') + active.slice(1) : '';
  document.querySelectorAll('.app-view').forEach(panel => { panel.hidden = panel.dataset.view !== active; });
  if (active === 'orari' && Date.now() - gtfsLoadedAt > 60 * 60 * 1000) loadGTFS();
  window.scrollTo(0, 0);
}
function openView(name) {
  if (!views.has(name)) return;
  const url = new URL(location.href);
  url.searchParams.set('view', name);
  history.pushState({ view: name }, '', url);
  showView(name);
}

function tideCategory(level) {
  if (!Number.isFinite(level)) return { label: 'Dato non disponibile', css: 'unknown' };
  if (level < -90) return { label: 'Bassa eccezionale', css: 'low' };
  if (level < -50) return { label: 'Marea bassa', css: 'low' };
  if (level < 80) return { label: 'Marea normale', css: 'normal' };
  if (level < 110) return { label: 'Marea sostenuta', css: 'raised' };
  if (level < 140) return { label: 'Marea molto sostenuta', css: 'high' };
  return { label: 'Marea eccezionale', css: 'high' };
}

// Escapa i valori provenienti dal database/API prima di inserirli in markup.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

async function loadTide() {
  try {
    const res = await fetch('/api/tide', { cache: 'no-store' });
    if (!res.ok) throw new Error(`Servizio marea HTTP ${res.status}`);
    const tide = await res.json();
    if (!tide || !Array.isArray(tide.punti)) throw new Error('Formato dati marea non valido.');
    tideData = tide;

    const hasLevel = Number.isFinite(tide.livello_attuale);
    document.getElementById('tide-curr').textContent = hasLevel
      ? `${tide.livello_attuale} cm${tide.available ? '' : ' · ultimo dato locale'}`
      : 'Non disponibile';
    const category = tideCategory(tide.available ? tide.livello_attuale : null);
    const categoryNode = document.getElementById('tide-category');
    categoryNode.textContent = category.label;
    categoryNode.className = `tide-val tide-category category-${category.css}`;
    const homeTide = document.getElementById('home-tide');
    homeTide.textContent = tide.available ? `${Math.round(tide.livello_attuale)} cm · ${category.label}` : 'Misura non disponibile';
    homeTide.dataset.level = category.css;
    const nextPeak = tide.estremi?.[0];
    document.getElementById('home-peak').textContent = nextPeak
      ? `Prossima ${nextPeak.tipo === 'min' ? 'minima' : 'massima'} ${Math.round(nextPeak.valore)} cm · ${new Date(nextPeak.time).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
      : 'Prossimo picco non disponibile';
    document.getElementById('tide-updated').textContent = tide.updated_at
      ? `Misura ${new Date(tide.updated_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} · ${tide.source || 'Centro Maree'}`
      : 'Centro Maree non raggiungibile';
    document.getElementById('tide-message').textContent = !tide.available
      ? 'Dato attuale non disponibile: il transito non è determinabile.'
      : !tide.forecast_available
        ? 'Previsione non disponibile: il grafico mostra solo le misure registrate.'
        : tide.forecast_covered_until && new Date(tide.forecast_covered_until).getTime() < Date.now() + 18 * 60 * 60 * 1000
          ? `Previsione ufficiale disponibile fino alle ${new Date(tide.forecast_covered_until).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.`
          : '';
    renderTideExtrema(tide.estremi || []);
    renderTideSVG(tide.punti, selectedBoat());
    renderBoatSummary();
    renderFleetTransitSummary();
  } catch (e) {
    document.getElementById('tide-curr').textContent = 'Non disponibile';
    document.getElementById('tide-category').textContent = 'Non disponibile';
    document.getElementById('home-tide').textContent = 'Misura non disponibile';
    document.getElementById('home-peak').textContent = 'Previsione non disponibile';
    document.getElementById('tide-updated').textContent = 'Centro Maree non raggiungibile';
    document.getElementById('tide-message').textContent = 'Dati marea non disponibili. Gli stati di transito non possono essere valutati.';
    document.getElementById('tide-chart-svg').replaceChildren();
    renderTideExtrema([]);
    document.getElementById('tide-scrubber').disabled = true;
    document.getElementById('tide-scrubber-value').textContent = 'Grafico non disponibile.';
    console.error('Errore caricamento marea:', e);
  }
}

function renderTideExtrema(extrema) {
  const container = document.getElementById('tide-extrema');
  if (!Array.isArray(extrema) || !extrema.length) {
    container.innerHTML = '<li class="muted">Estremi ufficiali non disponibili.</li>';
    return;
  }
  container.innerHTML = extrema.slice(0, 4).map(point => {
    const date = new Date(point.time);
    const kind = point.tipo === 'min' ? 'Minima' : 'Massima';
    return `<li class="tide-extremum ${point.tipo === 'min' ? 'is-low' : 'is-high'}"><span class="extremum-kind">${kind}</span><time datetime="${escapeHtml(date.toISOString())}">${escapeHtml(date.toLocaleString('it-IT', { weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))}</time><strong>${escapeHtml(point.valore)} cm</strong></li>`;
  }).join('');
}

function renderTideSVG(punti, boat = null) {
  const svg = document.getElementById('tide-chart-svg');
  const usable = (punti || []).filter(point => Number.isFinite(Number(point.valore)) && Number.isFinite(new Date(point.time).getTime()));
  if (tideData?.available && Number.isFinite(tideData.livello_attuale)) {
    usable.push({ time: new Date().toISOString(), valore: tideData.livello_attuale, tipo: 'attuale' });
    usable.sort((a, b) => new Date(a.time) - new Date(b.time));
  }
  const slider = document.getElementById('tide-scrubber');
  const label = document.getElementById('tide-scrubber-value');
  if (usable.length < 2) {
    svg.replaceChildren();
    slider.disabled = true;
    label.textContent = 'Non ci sono ancora misure sufficienti per tracciare la curva.';
    return;
  }

  const width = 600, height = 210, left = 48, right = 14, top = 19, bottom = 29;
  const times = usable.map(point => new Date(point.time).getTime());
  const now = Date.now();
  const startTime = Math.min(...times, now - 6 * 60 * 60 * 1000);
  const endTime = Math.max(...times, now + 18 * 60 * 60 * 1000);
  const thresholds = boat ? [
    { label: 'Tronchetto', value: boat.soglia_tronchetto, color: 'var(--warn)' },
    { label: 'Scomenzera', value: boat.soglia_scomenzera, color: 'var(--late)' }
  ].filter(item => item.value != null && Number.isFinite(Number(item.value))).map(item => ({ ...item, value: Number(item.value) })) : [];
  const values = usable.map(point => Number(point.valore)).concat(thresholds.map(item => item.value));
  const minVal = Math.min(0, ...values) - 10;
  const maxVal = Math.max(80, ...values) + 10;
  const x = time => left + ((time - startTime) / (endTime - startTime)) * (width - left - right);
  const y = value => height - bottom - ((value - minVal) / Math.max(1, maxVal - minVal)) * (height - top - bottom);
  const smoothCurve = group => {
    const coords = group.map(point => [x(new Date(point.time).getTime()), y(Number(point.valore))]);
    if (coords.length < 3) return coords.map((point, index) => `${index ? 'L' : 'M'} ${point[0].toFixed(1)} ${point[1].toFixed(1)}`).join(' ');
    let path = `M ${coords[0][0].toFixed(1)} ${coords[0][1].toFixed(1)}`;
    for (let i = 0; i < coords.length - 1; i++) {
      const p0 = coords[Math.max(0, i - 1)], p1 = coords[i], p2 = coords[i + 1], p3 = coords[Math.min(coords.length - 1, i + 2)];
      const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
      const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
      path += ` C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
    }
    return path;
  };
  const past = usable.filter(point => point.tipo !== 'previsione');
  const future = usable.filter(point => point.tipo === 'previsione');
  const currentPoint = usable.find(point => point.tipo === 'attuale');
  const futureCurve = currentPoint ? [currentPoint, ...future] : future;
  const thresholdLines = thresholds.map(item => `<line x1="${left}" y1="${y(item.value)}" x2="${width - right}" y2="${y(item.value)}" stroke="${item.color}" stroke-dasharray="5 4"/><text x="${left + 4}" y="${y(item.value) - 4}" fill="${item.color}" font-size="10">${item.label} ${item.value} cm</text>`).join('');
  const initialIndex = usable.reduce((best, point, index) => Math.abs(new Date(point.time).getTime() - now) < Math.abs(new Date(usable[best].time).getTime() - now) ? index : best, 0);
  const selected = slider.disabled ? initialIndex : Math.min(Number(slider.value) || 0, usable.length - 1);
  const selectedPoint = usable[selected];
  const markerX = x(new Date(selectedPoint.time).getTime());
  const markerY = y(Number(selectedPoint.valore));
  const grid = Array.from({ length: 4 }, (_, index) => {
    const value = minVal + (maxVal - minVal) * index / 3;
    return `<line x1="${left}" y1="${y(value)}" x2="${width - right}" y2="${y(value)}" stroke="var(--line)"/><text x="${left - 6}" y="${y(value) + 3}" text-anchor="end" fill="var(--muted)" font-size="10">${Math.round(value)}</text>`;
  }).join('');
  const timeGrid = Array.from({ length: 5 }, (_, index) => {
    const tick = startTime + (endTime - startTime) * index / 4;
    const px = x(tick);
    const label = new Date(tick).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
    return `<line x1="${px}" y1="${top}" x2="${px}" y2="${height - bottom}" stroke="var(--line)"/><text x="${px}" y="${height - 8}" text-anchor="middle" fill="var(--muted)" font-size="11">${label}</text>`;
  }).join('');
  const extremaMarks = (tideData?.estremi || []).filter(point => Number.isFinite(Number(point.valore)) && new Date(point.time).getTime() <= endTime).map(point => {
    const px = x(new Date(point.time).getTime()), py = y(Number(point.valore));
    const label = point.tipo === 'min' ? 'B' : 'A';
    const color = point.tipo === 'min' ? 'var(--ok)' : 'var(--warn)';
    return `<circle cx="${px}" cy="${py}" r="4" fill="${color}" stroke="var(--surface)" stroke-width="2"><title>${label} · ${point.valore} cm</title></circle><text x="${px}" y="${py - 8}" text-anchor="middle" fill="${color}" font-size="10" font-weight="700">${label} ${point.valore}</text>`;
  }).join('');
  const nowX = x(now);
  svg.innerHTML = `${grid}${timeGrid}<line x1="${left}" y1="${y(0)}" x2="${width - right}" y2="${y(0)}" stroke="var(--line-strong)" stroke-dasharray="3 4"/>${thresholdLines}<line x1="${nowX}" y1="${top}" x2="${nowX}" y2="${height - bottom}" stroke="var(--accent)" stroke-opacity=".6"/><path d="${smoothCurve(past)}" fill="none" stroke="var(--accent)" stroke-width="3.5" stroke-linecap="round"/><path d="${smoothCurve(futureCurve)}" fill="none" stroke="var(--accent)" stroke-width="3" stroke-linecap="round" stroke-dasharray="7 5"/>${extremaMarks}<line x1="${markerX}" y1="${top}" x2="${markerX}" y2="${height - bottom}" stroke="var(--fg)" stroke-opacity=".45"/><circle cx="${markerX}" cy="${markerY}" r="5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/>`;
  slider.max = String(usable.length - 1);
  slider.value = String(selected);
  slider.disabled = false;
  label.textContent = `${new Date(selectedPoint.time).toLocaleString('it-IT')} · ${selectedPoint.valore} cm${selectedPoint.tipo === 'previsione' ? ' · previsione' : ' · misura'}`;
}

document.getElementById('tide-scrubber').addEventListener('input', () => renderTideSVG(tideData?.punti || [], selectedBoat()));

async function loadBoats() {
  try {
    const res = await fetch('/api/boats');
    if (!res.ok) throw new Error(`Imbarcazioni HTTP ${res.status}`);
    const boats = await res.json();
    const favoritesResponse = await fetch('/api/favorites');
    const favorites = favoritesResponse.ok ? await favoritesResponse.json() : [];
    favoriteBoatIds = new Set(favorites.map(item => Number(item.boat_id)));
    boatRecords = boats.sort((a, b) => Number(favoriteBoatIds.has(b.id)) - Number(favoriteBoatIds.has(a.id)) || a.nome.localeCompare(b.nome, 'it'));
    const selector = document.getElementById('boat-select');
    const previous = selector.value;
    if (!boatRecords.length) {
      selector.innerHTML = '<option value="">Nessuna imbarcazione configurata</option>';
      selector.disabled = true;
      document.getElementById('boat-summary').textContent = 'Compilare resources/boats.csv e riavviare il servizio per caricare le schede.';
      return;
    }
    selector.disabled = false;
    selector.innerHTML = '<option value="">Seleziona un’imbarcazione</option>' + boatRecords.map(boat =>
      `<option value="${escapeHtml(boat.id)}">${favoriteBoatIds.has(boat.id) ? 'Preferita · ' : ''}${escapeHtml(boat.nome)}${boat.targa ? ` · ${escapeHtml(boat.targa)}` : ''}</option>`
    ).join('');
    const preferred = boatRecords.find(boat => String(boat.id) === previous) || boatRecords.find(boat => favoriteBoatIds.has(boat.id)) || boatRecords[0];
    selector.value = String(preferred.id);
    // La proprietà assegna un solo listener anche dopo aggiornamenti della lista.
    selector.onchange = () => {
      renderBoatSummary();
      renderTideSVG(tideData?.punti || [], selectedBoat());
      renderBoatDirectory();
      loadSelectedReports();
    };
    renderBoatSummary();
    renderBoatDirectory();
    renderFleetTransitSummary();
    loadSelectedReports();
  } catch (e) {
    console.error('Errore imbarcazioni:', e);
    document.getElementById('boat-select').innerHTML = '<option value="">Imbarcazioni non disponibili</option>';
    document.getElementById('boat-summary').textContent = 'Non è stato possibile caricare le imbarcazioni.';
  }
}

function renderFleetTransitSummary() {
  const nowBlocked = [];
  const soonBlocked = [];
  let configured = 0;
  for (const boat of boatRecords) {
    for (const [key, label] of [['tronchetto', 'Tronchetto'], ['scomenzera', 'Scomenzera']]) {
      if (boat[`soglia_${key}`] == null) continue;
      configured++;
      if (boat.transito_attuale?.[key] === false) nowBlocked.push(`${boat.nome} · ${label}`);
      const forecast = boat.prossime_due_ore?.[key];
      if (forecast?.consentito === false && boat.transito_attuale?.[key] !== false) {
        const time = forecast.primo_superamento?.time;
        soonBlocked.push(`${boat.nome} · ${label}${time ? ` dalle ${new Date(time).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : ''}`);
      }
    }
  }
  const nowText = configured === 0 ? 'Soglie dei ponti da compilare nel CSV'
    : !tideData?.available ? 'Transiti non determinabili: misura non disponibile'
      : nowBlocked.length ? `${nowBlocked.length} transiti oltre soglia ora` : 'Nessun transito oltre soglia ora';
  document.getElementById('home-fleet').textContent = nowText;
  const forecastComplete = configured > 0 && boatRecords.every(boat =>
    [['tronchetto', boat.soglia_tronchetto], ['scomenzera', boat.soglia_scomenzera]]
      .every(([key, threshold]) => threshold == null || boat.prossime_due_ore?.[key]?.consentito != null));
  const futureText = soonBlocked.length
    ? `${soonBlocked.length} ulteriori transiti oltre soglia entro 2 ore`
    : configured === 0 ? 'Soglie di Tronchetto e Scomenzera da definire'
      : forecastComplete ? 'Nessun ulteriore superamento previsto entro 2 ore' : 'Previsione delle prossime 2 ore incompleta';
  document.getElementById('home-fleet-future').textContent = futureText;
  document.getElementById('fleet-transit-summary').innerHTML = `
    <div><h3>Transito attuale</h3>${nowBlocked.length ? `<ul>${nowBlocked.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : `<p>${escapeHtml(nowText)}</p>`}</div>
    <div><h3>Prossime 2 ore</h3>${soonBlocked.length ? `<ul>${soonBlocked.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>` : `<p>${escapeHtml(futureText)}</p>`}</div>`;
}

function renderBoatDirectory() {
  const query = document.getElementById('fleet-filter').value.trim().toLocaleLowerCase('it');
  const filtered = boatRecords.filter(boat => boat.nome.toLocaleLowerCase('it').includes(query));
  const visible = query || showAllBoats ? filtered : filtered.slice(0, 12);
  const selectedId = selectedBoat()?.id;
  document.getElementById('fleet-count').textContent = `${boatRecords.length} imbarcazioni · ${filtered.length} visualizzate dal filtro`;
  const more = document.getElementById('fleet-more');
  more.hidden = Boolean(query) || showAllBoats || filtered.length <= 12;
  const list = document.getElementById('fleet-list');
  if (!visible.length) { list.textContent = 'Nessuna imbarcazione trovata.'; return; }
  list.innerHTML = visible.map(boat => `<button class="fleet-item ${Number(boat.id) === Number(selectedId) ? 'is-selected' : ''}" type="button" data-boat-id="${escapeHtml(boat.id)}" aria-label="Apri scheda ${escapeHtml(boat.nome)}">
    <span class="fleet-icon" aria-hidden="true"><svg class="ic"><use href="/icons/sprite.svg#i-boat"/></svg></span>
    <span class="fleet-copy"><strong>${escapeHtml(boat.nome)}</strong><small>${escapeHtml(boat.portata_passeggeri)} passeggeri${boat.targa ? ` · ${escapeHtml(boat.targa)}` : ''}</small></span>
    <span class="fleet-state">${boat.soglia_tronchetto == null && boat.soglia_scomenzera == null ? 'Soglie da inserire' : 'Apri scheda'}</span>
  </button>`).join('');
  list.querySelectorAll('[data-boat-id]').forEach(button => button.addEventListener('click', () => {
    document.getElementById('boat-select').value = button.dataset.boatId;
    renderBoatSummary();
    renderTideSVG(tideData?.punti || [], selectedBoat());
    renderBoatDirectory();
    loadSelectedReports();
    document.getElementById('boat-summary').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }));
}
document.getElementById('fleet-filter').addEventListener('input', renderBoatDirectory);
document.getElementById('fleet-more').addEventListener('click', () => { showAllBoats = true; renderBoatDirectory(); });

function selectedBoat() {
  const id = Number(document.getElementById('boat-select')?.value);
  return boatRecords.find(boat => Number(boat.id) === id) || null;
}

function loadSelectedReports() {
  const boat = selectedBoat();
  currentBoatId = boat?.id ?? null;
  document.getElementById('reports-boat-name').textContent = boat ? boat.nome : 'Scegli un’imbarcazione';
  document.getElementById('btn-new-report').disabled = !boat;
  if (boat) loadReports(boat.id).catch(error => {
    document.getElementById('reports-list').textContent = 'Segnalazioni non disponibili.';
    console.error('Errore registro segnalazioni:', error);
  });
}

function transitDescription(status, location) {
  if (status == null) return `${location ? `${location}: ` : ''}soglia da inserire o misura non disponibile.`;
  return `${location ? `${location}: ` : ''}${status ? 'transito consentito' : 'soglia superata'}.`;
}

function forecastDescription(status, location) {
  const prefix = location ? `${location}: ` : '';
  if (!tideData?.available || !status || status.consentito_previsione === null) return `${prefix}soglia da inserire o previsione non disponibile.`;
  if (status.primo_superamento) {
    const when = new Date(status.primo_superamento.time).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    return `${prefix}soglia superata dalle ${when} (${status.primo_superamento.valore} cm).`;
  }
  if (!status.consentito_previsione) return `${prefix}previsione da verificare.`;
  return `${prefix}soglia rispettata per l’intero intervallo previsto.`;
}

function twoHourDescription(status) {
  if (!status || status.consentito === null) return 'Non determinabile';
  if (status.consentito) return 'Transito consentito nelle prossime 2 ore';
  return `Soglia superata${status.primo_superamento ? ` dalle ${new Date(status.primo_superamento.time).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}` : ''}`;
}

function renderBoatSummary() {
  const boat = selectedBoat();
  const container = document.getElementById('boat-summary');
  if (!boat) {
    container.textContent = 'Seleziona un’imbarcazione per vedere il riepilogo.';
    return;
  }
  const isFavorite = favoriteBoatIds.has(Number(boat.id));
  const currentT = boat.transito_attuale?.tronchetto;
  const currentS = boat.transito_attuale?.scomenzera;
  const hasThreshold = boat.soglia_tronchetto != null || boat.soglia_scomenzera != null;
  const thresholdCards = hasThreshold ? `
      <p><strong>Soglia Tronchetto</strong><span>${boat.soglia_tronchetto == null ? 'Da inserire' : `${escapeHtml(boat.soglia_tronchetto)} cm`}</span></p>
      <p><strong>Soglia Scomenzera</strong><span>${boat.soglia_scomenzera == null ? 'Da inserire' : `${escapeHtml(boat.soglia_scomenzera)} cm`}</span></p>
      <p class="${currentT == null ? 'status-unknown' : currentT ? 'status-ok' : 'status-warn'}"><strong>Transito attuale · Tronchetto</strong><span>${currentT == null ? 'Non determinabile' : currentT ? 'Consentito' : 'Soglia superata'}</span></p>
      <p class="${currentS == null ? 'status-unknown' : currentS ? 'status-ok' : 'status-warn'}"><strong>Transito attuale · Scomenzera</strong><span>${currentS == null ? 'Non determinabile' : currentS ? 'Consentito' : 'Soglia superata'}</span></p>
      <p><strong>Previsione · Tronchetto</strong><span>${escapeHtml(forecastDescription(boat.previsione_tronchetto, ''))}</span></p>
      <p><strong>Previsione · Scomenzera</strong><span>${escapeHtml(forecastDescription(boat.previsione_scomenzera, ''))}</span></p>
      <p><strong>Prossime 2 ore · Tronchetto</strong><span>${escapeHtml(twoHourDescription(boat.prossime_due_ore?.tronchetto))}</span></p>
      <p><strong>Prossime 2 ore · Scomenzera</strong><span>${escapeHtml(twoHourDescription(boat.prossime_due_ore?.scomenzera))}</span></p>`
    : '<p class="boat-no-threshold"><strong>Marea e transito</strong><span>Le soglie di questo mezzo devono ancora essere inserite. I dati del Centro Maree restano consultabili nel grafico.</span></p>';
  container.innerHTML = `
    <div class="boat-summary-head"><div><h3>${escapeHtml(boat.nome)}</h3><p class="muted">${boat.targa ? `Targa ${escapeHtml(boat.targa)} · ` : ''}Portata ${escapeHtml(boat.portata_passeggeri)} passeggeri</p></div>
      <button id="btn-boat-favorite" class="btn btn-secondary btn-sm" type="button" aria-pressed="${isFavorite}"><svg class="ic sm ${isFavorite ? 'is-favorite' : ''}" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg>${isFavorite ? 'Preferita' : 'Preferiti'}</button></div>
    <div class="boat-summary-grid">
      ${thresholdCards}
    </div>
    <button id="btn-open-boat-details" class="btn btn-secondary" type="button">Scheda completa</button>`;
  container.querySelector('#btn-open-boat-details').addEventListener('click', () => openBoatDetails(boat.id));
  container.querySelector('#btn-boat-favorite').addEventListener('click', async () => {
    const wasFavorite = favoriteBoatIds.has(Number(boat.id));
    const response = await fetch(`/api/favorites/${boat.id}`, { method: wasFavorite ? 'DELETE' : 'PUT' });
    if (!response.ok) return;
    if (wasFavorite) favoriteBoatIds.delete(Number(boat.id)); else favoriteBoatIds.add(Number(boat.id));
    const selector = document.getElementById('boat-select');
    const selectedId = selector.value;
    selector.innerHTML = '<option value="">Seleziona un’imbarcazione</option>' + [...boatRecords]
      .sort((a, b) => Number(favoriteBoatIds.has(Number(b.id))) - Number(favoriteBoatIds.has(Number(a.id))) || a.nome.localeCompare(b.nome, 'it'))
      .map(item => `<option value="${escapeHtml(item.id)}">${favoriteBoatIds.has(Number(item.id)) ? 'Preferita · ' : ''}${escapeHtml(item.nome)}${item.targa ? ` · ${escapeHtml(item.targa)}` : ''}</option>`).join('');
    selector.value = selectedId;
    renderBoatSummary();
  });
}

async function openBoatDetails(boatId) {
  currentBoatId = boatId;
  const res = await fetch('/api/boats/' + boatId);
  if (!res.ok) return;
  const { boat, tide } = await res.json();

  document.getElementById('mb-title').textContent = boat.nome + (boat.targa ? ` (${boat.targa})` : '');
  document.getElementById('mb-specs').innerHTML = `
    <p><strong>Portata Passeggeri:</strong> ${escapeHtml(boat.portata_passeggeri)} persone</p>
    ${boat.soglia_tronchetto != null || boat.soglia_scomenzera != null ? `<p><strong>Soglia Marea Tronchetto:</strong> ${boat.soglia_tronchetto == null ? 'Da inserire' : `${escapeHtml(boat.soglia_tronchetto)} cm`}</p>
    <p><strong>Soglia Marea Scomenzera:</strong> ${boat.soglia_scomenzera == null ? 'Da inserire' : `${escapeHtml(boat.soglia_scomenzera)} cm`}</p>
    <p><strong>Stato attuale:</strong> ${escapeHtml(transitDescription(boat.transito_attuale?.tronchetto, 'Tronchetto'))} ${escapeHtml(transitDescription(boat.transito_attuale?.scomenzera, 'Scomenzera'))}</p>
    <p><strong>Previsione fino a 18 ore:</strong> ${escapeHtml(forecastDescription(boat.previsione_tronchetto, 'Tronchetto'))} ${escapeHtml(forecastDescription(boat.previsione_scomenzera, 'Scomenzera'))}</p>` : '<p class="muted">Soglie di transito da inserire. La marea resta visibile nel grafico.</p>'}
  `;
  renderTideSVG(tide.punti, boat);

  document.getElementById('modal-boat').hidden = false;
}

async function loadReports(boatId) {
  const res = await fetch('/api/reports/boat/' + boatId);
  if (!res.ok) throw new Error(`Registro HTTP ${res.status}`);
  const reports = await res.json();
  if (Number(currentBoatId) !== Number(boatId)) return;

  const container = document.getElementById('reports-list');
  container.innerHTML = '';

  if (reports.length === 0) {
    container.innerHTML = '<p class="muted">Nessuna segnalazione registrata per questa imbarcazione.</p>';
    return;
  }

  reports.forEach(r => {
    const item = document.createElement('div');
    item.className = 'report-item';
    item.innerHTML = `
      <div class="report-head">
        <span class="report-code">${escapeHtml(r.code)}</span>
        <span class="badge-status ${r.stato === 'APERT' ? 'warn' : 'ok'}">${r.stato === 'APERT' ? 'APERTA' : 'RISOLTA'}</span>
      </div>
      <div><strong>Ambito:</strong> ${escapeHtml(r.ambitos)} - <strong>${escapeHtml(r.descrizione_std)}</strong></div>
      ${r.dettaglio ? `<div class="muted" style="margin-top:4px;">"${escapeHtml(r.dettaglio)}"</div>` : ''}
      <div class="muted" style="margin-top:6px;">Segnalato da: ${escapeHtml(r.autore_nome)} (${escapeHtml(r.autore_matricola)}) il ${new Date(r.created_at).toLocaleString()}</div>
      
      <div class="report-updates">
        ${(r.updates || []).map(u => `
          <div class="update-item">
          <strong>${escapeHtml(u.azione)}:</strong> ${escapeHtml(u.commento)} <span class="muted">(${escapeHtml(u.autore_nome)} - ${new Date(u.created_at).toLocaleTimeString()})</span>
          </div>
        `).join('')}
      </div>

      <div style="margin-top:10px; display:flex; gap:8px;">
        <button class="btn btn-secondary btn-sm" onclick="updateReportStatus(${r.id}, 'CONFERMA_PRESENTE')">Problema ancora presente</button>
        ${currentUser?.role === 'admin' && r.stato === 'APERT' ? `<button class="btn btn-primary btn-sm" onclick="updateReportStatus(${r.id}, 'MARCA_RISOLTO')">Chiudi come risolto</button>` : ''}
        <button class="btn btn-secondary btn-sm" onclick="updateReportStatus(${r.id}, 'COMMENTO')">Commenta</button>
      </div>
    `;
    container.appendChild(item);
  });
}

document.getElementById('btn-new-report').addEventListener('click', async () => {
  const res = await fetch('/api/reports/standard-options');
  const options = await res.json();

  const selAmbito = document.getElementById('rep-ambito');
  const selAnomalia = document.getElementById('rep-anomalia');

  selAmbito.innerHTML = '<option value="">-- Seleziona Ambito --</option>';
  Object.keys(options).forEach(a => {
    selAmbito.innerHTML += `<option value="${escapeHtml(a)}">${escapeHtml(a)}</option>`;
  });

  document.getElementById('rep-boat-id').value = currentBoatId;
  document.getElementById('rep-preview').textContent = 'Seleziona ambito e anomalia per controllare la segnalazione.';
  selAmbito.onchange = () => {
    const selected = selAmbito.value;
    if (!selected) { selAnomalia.disabled = true; selAnomalia.innerHTML = '<option value="">Prima scegli un ambito</option>'; }
    else {
      selAnomalia.disabled = false;
      selAnomalia.innerHTML = '<option value="">Scegli un’anomalia</option>' + options[selected].map(anom => `<option value="${escapeHtml(anom)}">${escapeHtml(anom)}</option>`).join('');
    }
    updateNewReportPreview();
  };
  selAnomalia.onchange = updateNewReportPreview;
  document.getElementById('modal-new-report').hidden = false;
});

function updateNewReportPreview() {
  const boat = boatRecords.find(item => Number(item.id) === Number(currentBoatId));
  const ambito = document.getElementById('rep-ambito').value;
  const anomalia = document.getElementById('rep-anomalia').value;
  const note = document.getElementById('rep-dettaglio').value.trim();
  document.getElementById('rep-preview').textContent = anomalia
    ? `Anteprima: ${boat?.nome || 'Imbarcazione'} · ${ambito} · ${anomalia}${note ? ` · Nota: ${note}` : ''}`
    : 'Seleziona ambito e anomalia per controllare la segnalazione.';
}
document.getElementById('rep-dettaglio').addEventListener('input', updateNewReportPreview);

document.getElementById('form-create-report').addEventListener('submit', async (e) => {
  e.preventDefault();
  const boat_id = document.getElementById('rep-boat-id').value;
  const ambito = document.getElementById('rep-ambito').value;
  const descrizione_std = document.getElementById('rep-anomalia').value;
  const dettaglio = document.getElementById('rep-dettaglio').value;

  const response = await fetch('/api/reports/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ boat_id, ambito, descrizione_std, dettaglio })
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    alert(error.error || 'Impossibile registrare la segnalazione. Riprova.');
    return;
  }
  const result = await response.json();
  document.getElementById('modal-new-report').hidden = true;
  document.getElementById('form-create-report').reset();
  alert(`Segnalazione registrata con codice ${result.code}.`);
  await loadReports(boat_id);
});

window.updateReportStatus = async function(report_id, azione) {
  pendingReportAction = { report_id, azione };
  const title = azione === 'MARCA_RISOLTO' ? 'Conferma problema risolto'
    : azione === 'CONFERMA_PRESENTE' ? 'Conferma problema ancora presente'
      : 'Commenta la segnalazione';
  document.getElementById('report-action-title').textContent = title;
  document.getElementById('report-action-note').value = '';
  document.getElementById('report-action-note').required = azione === 'COMMENTO';
  document.getElementById('report-action-hint').textContent = azione === 'COMMENTO'
    ? 'Il commento sarà aggiunto alla cronologia della segnalazione.'
    : 'Puoi aggiungere una nota facoltativa; l’aggiornamento sarà visibile a tutti.';
  document.getElementById('modal-report-action').hidden = false;
};

async function submitReportAction() {
  if (!pendingReportAction) return;
  const commento = document.getElementById('report-action-note').value.trim();
  if (pendingReportAction.azione === 'COMMENTO' && !commento) {
    document.getElementById('report-action-note').focus();
    return;
  }
  const response = await fetch('/api/reports/update', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...pendingReportAction, commento })
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    alert(error.error || 'Impossibile aggiornare la segnalazione.');
    return;
  }
  document.getElementById('modal-report-action').hidden = true;
  pendingReportAction = null;
  await loadReports(currentBoatId);
}

async function loadGTFS() {
  const container = document.getElementById('gtfs-list');
  const status = document.getElementById('gtfs-status');
  try {
    const res = await fetch('/api/gtfs/departures', { cache: 'no-store' });
    if (!res.ok) throw new Error(`GTFS HTTP ${res.status}`);
    const data = await res.json();
    if (!data.available) {
      status.textContent = data.message || 'Orari non disponibili per la data selezionata.';
      container.textContent = data.validFrom ? `Feed valido dal ${data.validFrom} al ${data.validThrough}.` : '';
      return;
    }
    gtfsTrips = data.trips;
    gtfsLoadedAt = Date.now();
    gtfsRoutes = new Map(data.routes.map(route => [route.id, route]));
    const lineFilter = document.getElementById('gtfs-line-filter');
    lineFilter.innerHTML = '<option value="">Tutte le linee</option>' + data.routes.map(route =>
      `<option value="${escapeHtml(route.id)}">${escapeHtml(route.shortName)} · ${escapeHtml(route.longName)}</option>`
    ).join('');
    status.textContent = `${data.tripCount} corse · ${data.departureCount} partenze · servizio ${escapeHtml(data.serviceDate)} · GTFS ${escapeHtml(data.feedVersion || '')}. Gli orari oltre le 24:00 appartengono al giorno di servizio.`;
    document.getElementById('home-trips').textContent = `${data.tripCount} corse disponibili`;
    renderGTFS();
  } catch (error) {
    status.textContent = 'Orari GTFS non disponibili.';
    container.textContent = 'Non è stato possibile caricare le corse. Riprova più tardi.';
    console.error('Errore caricamento GTFS:', error);
  }
}

function renderGTFS() {
  const container = document.getElementById('gtfs-list');
  const line = document.getElementById('gtfs-line-filter').value;
  const query = document.getElementById('gtfs-stop-filter').value.trim().toLocaleLowerCase('it');
  const trips = gtfsTrips.filter(trip => {
    const route = gtfsRoutes.get(trip.routeId);
    const searchable = `${trip.origin} ${trip.destination} ${trip.headsign} ${trip.stops.map(stop => stop.name).join(' ')} ${route?.shortName || ''} ${route?.longName || ''}`.toLocaleLowerCase('it');
    return (!line || trip.routeId === line) && (!query || searchable.includes(query));
  });
  if (!trips.length) {
    container.textContent = 'Nessun orario trovato per i filtri scelti.';
    return;
  }
  container.innerHTML = trips.map(trip => {
    const route = gtfsRoutes.get(trip.routeId);
    const destination = trip.destination || trip.headsign || 'Direzione non specificata';
    return `<details class="gtfs-trip">
      <summary><span class="gtfs-route-badge">${escapeHtml(route?.shortName || trip.routeId)}</span><span class="gtfs-trip-heading"><strong>${escapeHtml(trip.origin)} → ${escapeHtml(destination)}</strong><small>${escapeHtml(trip.headsign || route?.longName || '')}</small></span><time>${escapeHtml(trip.departureTime)}</time></summary>
      <ol class="gtfs-stop-list">${trip.stops.map(stop => `<li><time>${escapeHtml(stop.time)}</time><span>${escapeHtml(stop.name)}</span></li>`).join('')}</ol>
    </details>`;
  }).join('');
}

document.getElementById('gtfs-line-filter').addEventListener('change', renderGTFS);
document.getElementById('gtfs-stop-filter').addEventListener('input', renderGTFS);

async function loadUser() {
  const res = await fetch('/api/auth/me');
  if (!res.ok) { location.href = '/login.html'; return; }
  const u = await res.json();
  currentUser = u;
  document.getElementById('btn-admin').hidden = u.role !== 'admin';
  document.getElementById('prof-mat').textContent = u.matricola;
  document.getElementById('prof-nome').textContent = u.nome;
  document.getElementById('prof-cog').textContent = u.cognome;
}

async function loadAdminUsers() {
  const status = document.getElementById('admin-status');
  const response = await fetch('/api/admin/users');
  if (!response.ok) { status.textContent = 'Elenco utenti non disponibile.'; return; }
  const users = await response.json();
  const list = document.getElementById('admin-users');
  list.innerHTML = users.map(user => `<article class="admin-user">
    <div><strong>${escapeHtml(user.nome)} ${escapeHtml(user.cognome)}</strong><small>Matricola ${escapeHtml(user.matricola)} · ${escapeHtml(user.email)} · ${user.active ? 'Attivo' : 'Disattivato'}</small></div>
    <label>Gruppo<input data-field="group" data-id="${user.id}" value="${escapeHtml(user.group_name)}" maxlength="50"></label>
    <label>Ruolo<select data-field="role" data-id="${user.id}"><option value="member" ${user.role === 'member' ? 'selected' : ''}>Dipendente</option><option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Amministratore</option></select></label>
    <div class="admin-user-actions"><button class="btn btn-primary btn-sm" data-action="save" data-id="${user.id}" type="button">Salva</button>${user.id !== currentUser?.id ? `<button class="btn btn-secondary btn-sm" data-action="reset" data-id="${user.id}" type="button">Reset account</button><button class="btn btn-secondary btn-sm" data-action="delete" data-id="${user.id}" type="button">Elimina se senza cronologia</button>` : ''}</div>
  </article>`).join('');
  list.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', async () => {
    const id = button.dataset.id;
    const action = button.dataset.action;
    if (action !== 'save' && !confirm(action === 'reset' ? 'Disattivare questo account? Potrà registrarsi di nuovo con la stessa matricola ed email.' : 'Eliminare questo account solo se privo di cronologia?')) return;
    const role = list.querySelector(`[data-field="role"][data-id="${id}"]`).value;
    const group_name = list.querySelector(`[data-field="group"][data-id="${id}"]`).value.trim();
    const result = await fetch(`/api/admin/users/${id}${action === 'reset' ? '/reset' : ''}`, {
      method: action === 'save' ? 'PATCH' : action === 'reset' ? 'POST' : 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: action === 'save' ? JSON.stringify({ role, group_name }) : undefined
    });
    const data = await result.json().catch(() => ({}));
    status.textContent = result.ok ? 'Modifica salvata.' : data.error || 'Operazione non riuscita.';
    if (result.ok) loadAdminUsers();
  }));
}

document.getElementById('btn-req-otp-prof').addEventListener('click', async () => {
  await fetch('/api/auth/request-update-otp', { method: 'POST' });
  document.getElementById('otp-sec-wrap').hidden = false;
  alert('Codice OTP di sicurezza inviato via mail.');
});

document.getElementById('form-update-profile').addEventListener('submit', async (e) => {
  e.preventDefault();
  const newEmail = document.getElementById('prof-email').value;
  const newPassword = document.getElementById('prof-pass').value;
  const otp = document.getElementById('prof-otp').value;

  const res = await fetch('/api/auth/update-profile', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ otp, newEmail, newPassword })
  });

  if (res.ok) {
    alert('Profilo aggiornato con successo.');
    document.getElementById('modal-profile').hidden = true;
  } else {
    alert('Errore aggiornamento profilo. Verificare OTP.');
  }
});
