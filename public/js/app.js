import { renderTideChart } from './tide-chart.js';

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

  const modalNewReport = document.getElementById('modal-new-report');
  const modalProfile = document.getElementById('modal-profile');
  const modalAdmin = document.getElementById('modal-admin');
  const modalReportAction = document.getElementById('modal-report-action');

  document.querySelectorAll('.modal-close-rep, .modal-close-prof, .modal-close-admin').forEach(btn => {
    btn.addEventListener('click', () => {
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
  window.addEventListener('resize', () => {
    if (tideData && !document.querySelector('[data-view="marea"]').hidden) renderTideSVG(tideData.punti, selectedBoat());
  });
  showView(new URL(location.href).searchParams.get('view'));
  document.getElementById('btn-admin').addEventListener('click', () => { modalAdmin.hidden = false; loadAdminUsers(); });
  document.getElementById('admin-search').addEventListener('input', renderAdminUsers);
  document.getElementById('fleet-tab-overview').addEventListener('click', () => showFleetTab('overview'));
  document.getElementById('fleet-tab-vessel').addEventListener('click', () => showFleetTab('vessel'));
  document.getElementById('fleet-open-vessel').addEventListener('click', () => showFleetTab('vessel', true));
  const vesselQuery = document.getElementById('vessel-query');
  vesselQuery.addEventListener('input', renderVesselSuggestions);
  vesselQuery.addEventListener('focus', renderVesselSuggestions);
  vesselQuery.addEventListener('keydown', event => {
    if (event.key === 'Escape') { closeVesselSuggestions(); return; }
    if (event.key === 'ArrowDown') {
      const first = document.querySelector('#vessel-suggestions button');
      if (first) { event.preventDefault(); first.focus(); }
    }
  });
  document.getElementById('vessel-suggestions').addEventListener('keydown', event => {
    const options = [...document.querySelectorAll('#vessel-suggestions button')];
    const index = options.indexOf(document.activeElement);
    if (event.key === 'Escape') { closeVesselSuggestions(); vesselQuery.focus(); }
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length]?.focus();
    }
  });
  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.vessel-search')) closeVesselSuggestions();
  });
});

let currentBoatId = null;
let favoriteBoatIds = new Set();
let boatRecords = [];
let selectedBoatId = null;
let tideData = null;
let pendingReportAction = null;
let gtfsTrips = [];
let gtfsRoutes = new Map();
let gtfsLoadedAt = 0;
let currentUser = null;
let adminUsers = [];

const views = new Set(['marea', 'flotta', 'orari', 'turni']);
function showView(name) {
  const active = views.has(name) ? name : null;
  document.getElementById('dashboard').hidden = Boolean(active);
  document.getElementById('view-toolbar').hidden = !active;
  document.getElementById('view-title').textContent = active ? active[0].toLocaleUpperCase('it') + active.slice(1) : '';
  document.querySelectorAll('.app-view').forEach(panel => { panel.hidden = panel.dataset.view !== active; });
  if (active === 'orari' && Date.now() - gtfsLoadedAt > 60 * 60 * 1000) loadGTFS();
  if (active === 'marea' && tideData) requestAnimationFrame(() => renderTideSVG(tideData.punti, selectedBoat()));
  window.scrollTo(0, 0);
}
function openView(name) {
  if (!views.has(name)) return;
  const url = new URL(location.href);
  url.searchParams.set('view', name);
  history.pushState({ view: name }, '', url);
  showView(name);
}

function showFleetTab(name, focusSearch = false) {
  const vessel = name === 'vessel';
  for (const [key, active] of [['overview', !vessel], ['vessel', vessel]]) {
    const tab = document.getElementById(`fleet-tab-${key}`);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(`fleet-${key}`).hidden = !active;
  }
  if (focusSearch) document.getElementById('vessel-query').focus();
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

function renderTideSVG(_points, boat = null) {
  renderTideChart(tideData, boat);
}

async function loadBoats() {
  try {
    const res = await fetch('/api/boats');
    if (!res.ok) throw new Error(`Imbarcazioni HTTP ${res.status}`);
    const boats = await res.json();
    const favoritesResponse = await fetch('/api/favorites');
    const favorites = favoritesResponse.ok ? await favoritesResponse.json() : [];
    favoriteBoatIds = new Set(favorites.map(item => Number(item.boat_id)));
    boatRecords = boats.sort((a, b) => Number(favoriteBoatIds.has(b.id)) - Number(favoriteBoatIds.has(a.id)) || a.nome.localeCompare(b.nome, 'it'));
    if (!boatRecords.length) {
      document.getElementById('boat-summary').textContent = 'Compilare resources/boats.csv e riavviare il servizio per caricare le schede.';
      renderFleetTransitSummary();
      return;
    }
    if (selectedBoatId && !boatRecords.some(boat => Number(boat.id) === selectedBoatId)) selectedBoatId = null;
    renderBoatSummary();
    if (!document.getElementById('vessel-suggestions').hidden) renderVesselSuggestions();
    renderFleetTransitSummary();
    loadSelectedReports();
  } catch (e) {
    console.error('Errore imbarcazioni:', e);
    document.getElementById('boat-summary').textContent = 'Non è stato possibile caricare le imbarcazioni.';
  }
}

function renderFleetTransitSummary() {
  const summaries = BRIDGES.map(([key, label]) => {
    const configured = boatRecords.filter(boat => boat[`soglia_${key}`] != null);
    const blocked = configured.filter(boat => boat.transito_attuale?.[key] === false);
    const upcoming = configured.filter(boat => boat.transito_attuale?.[key] !== false && boat.prossime_due_ore?.[key]?.consentito === false);
    const unknown = configured.filter(boat => boat.prossime_due_ore?.[key]?.consentito == null);
    return { key, label, configured, blocked, upcoming, unknown };
  });
  const totalBlocked = summaries.reduce((sum, item) => sum + item.blocked.length, 0);
  const totalUpcoming = summaries.reduce((sum, item) => sum + item.upcoming.length, 0);
  const totalConfigured = summaries.reduce((sum, item) => sum + item.configured.length, 0);
  document.getElementById('home-fleet').textContent = !tideData?.available ? 'Misura assente: transiti non determinabili'
    : totalConfigured === 0 ? 'Soglie dei ponti da compilare' : totalBlocked ? `${totalBlocked} transiti oltre soglia ora` : 'Nessun transito oltre soglia ora';
  document.getElementById('home-fleet-future').textContent = totalUpcoming
    ? `${totalUpcoming} ulteriori superamenti previsti entro 2 ore`
    : summaries.some(item => item.unknown.length) ? 'Previsione delle prossime 2 ore incompleta' : 'Nessun ulteriore superamento previsto entro 2 ore';
  document.getElementById('fleet-transit-summary').innerHTML = summaries.map(item => {
    const now = !item.configured.length ? 'Soglie non compilate' : !tideData?.available ? 'Misura non disponibile' : item.blocked.length ? `${item.blocked.length} oltre soglia` : 'Nessun superamento';
    const future = !item.configured.length ? 'Non determinabile' : item.upcoming.length ? `${item.upcoming.length} previsti entro 2 ore` : item.unknown.length ? 'Previsione incompleta' : 'Nessun nuovo superamento';
    const affected = [...item.blocked.map(boat => ({ boat, note: 'Ora' })), ...item.upcoming.map(boat => ({ boat, note: 'Entro 2 ore' }))];
    return `<article class="bridge-card"><h3>${escapeHtml(item.label)}</h3><p class="bridge-count">${item.configured.length} imbarcazioni con soglia</p>
      <p class="${item.blocked.length ? 'status-warn' : 'status-ok'}"><strong>Ora</strong> ${escapeHtml(now)}</p>
      <p class="${item.upcoming.length ? 'status-warn' : ''}"><strong>Prossime 2 ore</strong> ${escapeHtml(future)}</p>
      ${affected.length ? `<details><summary>Vedi ${affected.length} imbarcazioni interessate</summary><ul>${affected.map(({ boat, note }) => `<li><button class="bridge-vessel" type="button" data-boat-id="${boat.id}">${escapeHtml(boat.nome)}</button><span>${note}</span></li>`).join('')}</ul></details>` : ''}</article>`;
  }).join('');
  document.querySelectorAll('.bridge-vessel').forEach(button => button.addEventListener('click', () => {
    selectBoat(Number(button.dataset.boatId));
    showFleetTab('vessel');
  }));
}

const BRIDGES = [['tronchetto', 'Tronchetto'], ['scomenzera', 'Scomenzera'], ['guglie', 'Guglie']];

function closeVesselSuggestions() {
  const list = document.getElementById('vessel-suggestions');
  list.hidden = true;
  document.getElementById('vessel-query').setAttribute('aria-expanded', 'false');
}

function renderVesselSuggestions() {
  const input = document.getElementById('vessel-query');
  const query = input.value.trim().toLocaleLowerCase('it');
  const matches = boatRecords.filter(boat => query ? boat.nome.toLocaleLowerCase('it').includes(query) : favoriteBoatIds.has(Number(boat.id))).slice(0, 10);
  const list = document.getElementById('vessel-suggestions');
  list.innerHTML = matches.length ? matches.map(boat => `<button role="option" type="button" data-boat-id="${boat.id}" aria-selected="${Number(boat.id) === selectedBoatId}"><span>${favoriteBoatIds.has(Number(boat.id)) ? '★ ' : ''}${escapeHtml(boat.nome)}</span><small>${boat.portata_passeggeri} passeggeri</small></button>`).join('')
    : `<p class="muted">${query ? 'Nessuna imbarcazione trovata.' : 'Nessuna preferita. Scrivi un nome per cercare.'}</p>`;
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  list.querySelectorAll('button').forEach(button => button.addEventListener('click', () => selectBoat(Number(button.dataset.boatId))));
}

function selectBoat(id) {
  const boat = boatRecords.find(item => Number(item.id) === id);
  if (!boat) return;
  selectedBoatId = id;
  document.getElementById('vessel-query').value = boat.nome;
  closeVesselSuggestions();
  renderBoatSummary();
  renderTideSVG(tideData?.punti || [], boat);
  loadSelectedReports();
}

function selectedBoat() {
  return boatRecords.find(boat => Number(boat.id) === selectedBoatId) || null;
}

function loadSelectedReports() {
  const boat = selectedBoat();
  currentBoatId = boat?.id ?? null;
  document.getElementById('reports-boat-name').textContent = boat ? boat.nome : 'Scegli un’imbarcazione';
  document.getElementById('btn-new-report').disabled = !boat;
  if (!boat) { document.getElementById('reports-list').textContent = 'Scegli un’imbarcazione per consultare il registro.'; return; }
  if (boat) loadReports(boat.id).catch(error => {
    document.getElementById('reports-list').textContent = 'Segnalazioni non disponibili.';
    console.error('Errore registro segnalazioni:', error);
  });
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
  const thresholdCards = BRIDGES.map(([key, label]) => {
    const threshold = boat[`soglia_${key}`];
    const current = boat.transito_attuale?.[key];
    const future = boat.prossime_due_ore?.[key];
    return `<article class="boat-bridge"><h4>${label}</h4><p>Soglia <strong>${threshold == null ? 'Non indicata' : `${escapeHtml(threshold)} cm`}</strong></p>
      <p class="${current == null ? 'status-unknown' : current ? 'status-ok' : 'status-warn'}">Ora <strong>${current == null ? 'Non determinabile' : current ? 'Consentito' : 'Soglia superata'}</strong></p>
      <p>Prossime 2 ore <strong>${escapeHtml(twoHourDescription(future))}</strong></p></article>`;
  }).join('');
  container.innerHTML = `
    <div class="boat-summary-head"><div><h3>${escapeHtml(boat.nome)}</h3><p class="muted">${boat.targa ? `Targa ${escapeHtml(boat.targa)} · ` : ''}Portata ${escapeHtml(boat.portata_passeggeri)} passeggeri · Equipaggio ${boat.equipaggio == null ? 'non indicato' : escapeHtml(boat.equipaggio)}</p></div>
      <button id="btn-boat-favorite" class="btn btn-secondary btn-sm" type="button" aria-pressed="${isFavorite}"><svg class="ic sm ${isFavorite ? 'is-favorite' : ''}" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg>${isFavorite ? 'Preferita' : 'Preferiti'}</button></div>
    <div class="boat-summary-grid">${thresholdCards}</div>`;
  container.querySelector('#btn-boat-favorite').addEventListener('click', async () => {
    const wasFavorite = favoriteBoatIds.has(Number(boat.id));
    const response = await fetch(`/api/favorites/${boat.id}`, { method: wasFavorite ? 'DELETE' : 'PUT' });
    if (!response.ok) return;
    if (wasFavorite) favoriteBoatIds.delete(Number(boat.id)); else favoriteBoatIds.add(Number(boat.id));
    renderBoatSummary();
    if (!document.getElementById('vessel-suggestions').hidden) renderVesselSuggestions();
  });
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
  adminUsers = await response.json();
  renderAdminUsers();
}

function renderAdminUsers() {
  const query = document.getElementById('admin-search').value.trim().toLocaleLowerCase('it');
  const users = adminUsers.filter(user => [user.nome, user.cognome, user.matricola, user.email, user.group_name]
    .some(value => String(value || '').toLocaleLowerCase('it').includes(query)));
  document.getElementById('admin-count').textContent = `${users.length} di ${adminUsers.length} utenti`;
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
    if (result.ok) await loadAdminUsers();
  }));
}

document.getElementById('btn-req-otp-prof').addEventListener('click', async () => {
  const response = await fetch('/api/auth/request-update-otp', { method: 'POST' });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) { alert(result.error || 'Invio del codice non riuscito.'); return; }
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
    const result = await res.json().catch(() => ({}));
    alert(result.error || 'Errore aggiornamento profilo. Verificare OTP.');
  }
});
