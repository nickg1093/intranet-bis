import { renderTideChart } from './tide-chart.js';
import { moseEventTime } from './mose-event.js';
import { evaluateTransit } from './transit.js';
import { initSchedule, activateSchedule, deactivateSchedule, refreshScheduleIfNeeded } from './schedule-ui.js';
import { refreshTransitAlerts, setAssignmentRole } from './machine-assignments-ui.js';
import { activateShifts, refreshActiveShifts } from './shifts-ui.js';
import { askConfirm, showNotice } from './ui-feedback.js';
import { initOnboarding } from './onboarding.js';

document.addEventListener('DOMContentLoaded', () => {
  initOnboarding();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  const btnTheme = document.getElementById('btn-theme');
  btnTheme.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('intranet.theme', next); } catch { /* Preferenza solo temporanea. */ }
  });

  loadTide();
  loadMose();
  loadBoats();
  loadUser();
  loadReportSummary();
  loadHomeShifts();
  refreshSession();
  initSchedule();
  // La scheda aperta si aggiorna senza ricaricare la pagina. Le schede in
  // background sospendono il polling per contenere il traffico mensile.
  setInterval(() => {
    if (document.hidden) return;
    const view = [...document.querySelectorAll('.app-view')].find(panel => !panel.hidden)?.dataset.view || null;
    checkTide();
    if (Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
    if ((!view || view === 'flotta') && Date.now() - reportSummaryLoadedAt > 2 * 60_000) loadReportSummary();
    if (!view && Date.now() - homeShiftsLoadedAt > 2 * 60_000) loadHomeShifts();
    refreshSession();
    if (!document.getElementById('fleet-reports').hidden && !document.querySelector('[data-view="flotta"]').hidden) loadAllReports();
    if (!document.getElementById('modal-admin').hidden && !document.getElementById('modal-admin').contains(document.activeElement)) loadAdminUsers();
    refreshScheduleIfNeeded();
    refreshTransitAlerts(view === 'orari');
    if (view === 'turni') refreshActiveShifts();
  }, 60_000);
  // La sessione resta valida durante l'uso: il cookie si rinnova prima delle
  // 12 ore, senza conservare credenziali nel browser o in un dispositivo.
  setInterval(refreshSession, 30 * 60_000);
  // Il server condivide la cache della fonte MOSE tra tutti gli utenti.
  setInterval(() => { if (!document.hidden) loadMose(); }, 4 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    const view = [...document.querySelectorAll('.app-view')].find(panel => !panel.hidden)?.dataset.view || null;
    refreshSession();
    checkTide();
    loadMose();
    if (Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
    loadReportSummary();
    loadHomeShifts();
    if (!document.getElementById('fleet-reports').hidden && !document.querySelector('[data-view="flotta"]').hidden) loadAllReports();
    refreshScheduleIfNeeded();
    refreshTransitAlerts(view === 'orari');
    if (view === 'turni') refreshActiveShifts();
  });
  document.addEventListener('personalshiftschange', loadHomeShifts);

  const modalNewReport = document.getElementById('modal-new-report');
  const modalProfile = document.getElementById('modal-profile');
  const modalAdmin = document.getElementById('modal-admin');
  const modalReportAction = document.getElementById('modal-report-action');
  const modalFavorites = document.getElementById('modal-favorites');

  document.querySelectorAll('.modal-close-rep, .modal-close-prof, .modal-close-admin, .modal-close-action, .modal-close-favorites').forEach(btn => {
    btn.addEventListener('click', () => {
      modalNewReport.hidden = true;
      modalProfile.hidden = true;
      modalAdmin.hidden = true;
      modalReportAction.hidden = true;
      modalFavorites.hidden = true;
      pendingReportAction = null;
    });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') document.querySelectorAll('.modal-overlay').forEach(modal => { modal.hidden = true; });
  });
  document.getElementById('btn-favorites').addEventListener('click', () => {
    renderFavorites();
    modalFavorites.hidden = false;
  });
  document.getElementById('btn-confirm-report-action').addEventListener('click', submitReportAction);

  document.getElementById('btn-logout').addEventListener('click', async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    window.location.href = '/login.html';
  });

  document.getElementById('btn-profile').addEventListener('click', () => {
    modalProfile.hidden = false;
  });
  document.getElementById('profile-open-shifts').addEventListener('click', () => {
    modalProfile.hidden = true;
    openView('turni');
    document.getElementById('shift-editor').open = true;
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
  document.getElementById('btn-admin').addEventListener('click', () => { modalAdmin.hidden = false; loadAdminUsers(); loadAdminUsage(); });
  document.getElementById('admin-download-backup').addEventListener('click', async event => {
    const button = event.currentTarget; button.disabled = true;
    try {
      const response = await fetch('/api/admin/backup', { cache: 'no-store' });
      if (!response.ok) throw new Error((await response.json()).error || 'Backup non disponibile.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = `intranet-bis-${new Date().toISOString().slice(0, 10)}.enc`;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
      showNotice('Backup cifrato scaricato. Conserva separatamente la chiave di cifratura.');
    } catch (error) { showNotice(error.message, 'error'); }
    finally { button.disabled = false; }
  });
  document.getElementById('admin-search').addEventListener('input', renderAdminUsers);
  document.getElementById('admin-show-inactive').addEventListener('change', renderAdminUsers);
  document.getElementById('fleet-tab-vessel').addEventListener('click', () => showFleetTab('vessel'));
  document.getElementById('fleet-tab-reports').addEventListener('click', () => showFleetTab('reports'));
  document.querySelector('.fleet-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = document.getElementById('fleet-tab-vessel').getAttribute('aria-selected') === 'true' ? 'vessel' : 'reports';
    const next = event.key === 'Home' ? 'vessel' : event.key === 'End' ? 'reports' : current === 'vessel' ? 'reports' : 'vessel';
    showFleetTab(next);
    document.getElementById(`fleet-tab-${next}`).focus();
  });
  document.getElementById('btn-global-new-report').addEventListener('click', () => {
    if (!reportsReadOnly()) showFleetTab('vessel', true);
  });
  document.getElementById('all-reports-status').addEventListener('change', () => loadAllReports());
  document.getElementById('all-reports-query').addEventListener('input', () => {
    clearTimeout(reportSearchTimer);
    reportSearchTimer = setTimeout(() => loadAllReports(), 250);
  });
  document.getElementById('all-reports-more').addEventListener('click', () => loadAllReports(true));
  const vesselQuery = document.getElementById('vessel-query');
  bindVesselSearch(vesselQuery, document.getElementById('vessel-suggestions'));
  bindVesselSearch(document.getElementById('tide-vessel-query'), document.getElementById('tide-vessel-suggestions'));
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
let currentUser = null;
const reportsReadOnly = () => currentUser?.professional_role === 'sailor' && currentUser?.role !== 'admin';
let adminUsers = [];
let allReportsOffset = null;
let reportSearchTimer = null;
let allReportsRequest = 0;
let tideCheckedAt = 0, boatsLoadedAt = 0, reportSummaryLoadedAt = 0, homeShiftsLoadedAt = 0, homeShiftsRequest = 0, sessionRefreshedAt = 0;
let sessionRefreshAttemptAt = 0, sessionRefreshPromise = null;
let moseLoadedAt = 0, moseInFlight = null, moseState = null;

const veniceDate = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const nextDate = date => new Date(Date.parse(`${date}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);

async function loadHomeShifts() {
  const request = ++homeShiftsRequest;
  const today = veniceDate(), tomorrow = nextDate(today);
  try {
    const response = await fetch(`/api/shifts?from=${today}&to=${tomorrow}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`Turni HTTP ${response.status}`);
    const { items } = await response.json();
    if (request !== homeShiftsRequest || !Array.isArray(items)) return;
    for (const [date, id] of [[today, 'home-shift-today'], [tomorrow, 'home-shift-tomorrow']]) {
      const shifts = items.filter(item => item.shift_date === date);
      const label = shifts.length ? shifts.map(item => item.kind === 'work'
        ? `${item.code} · ${item.start_time}–${item.end_time}` : item.code).join(' · ') : 'Nessun turno inserito';
      const node = document.getElementById(id);
      if (node.textContent !== label) node.textContent = label;
    }
    homeShiftsLoadedAt = Date.now();
  } catch {
    if (!homeShiftsLoadedAt) for (const id of ['home-shift-today', 'home-shift-tomorrow'])
      document.getElementById(id).textContent = 'Turni temporaneamente non disponibili';
  }
}

async function refreshSession() {
  const now = Date.now();
  if (sessionRefreshPromise || now - sessionRefreshedAt < 20 * 60_000 || now - sessionRefreshAttemptAt < 5 * 60_000) return;
  sessionRefreshAttemptAt = now;
  sessionRefreshPromise = fetch('/api/auth/refresh', { method: 'POST', cache: 'no-store' })
    .then(response => {
      if (response.ok) sessionRefreshedAt = Date.now();
      else if (response.status === 401) window.location.assign('/login.html');
    }).catch(() => { /* Riprova al prossimo controllo, senza interrompere la pagina. */ })
    .finally(() => { sessionRefreshPromise = null; });
  await sessionRefreshPromise;
}

const views = new Set(['marea', 'flotta', 'orari', 'turni']);
function showView(name) {
  const active = views.has(name) ? name : null;
  document.getElementById('dashboard').hidden = Boolean(active);
  document.getElementById('view-toolbar').hidden = !active;
  document.getElementById('view-title').textContent = active ? active[0].toLocaleUpperCase('it') + active.slice(1) : '';
  document.querySelectorAll('.app-view').forEach(panel => { panel.hidden = panel.dataset.view !== active; });
  if ((!active || active === 'marea' || active === 'flotta') && Date.now() - tideCheckedAt > 60_000) checkTide();
  if ((!active || active === 'marea') && Date.now() - moseLoadedAt > 4 * 60_000) loadMose();
  if ((!active || active === 'marea' || active === 'flotta') && Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
  if ((!active || active === 'flotta') && Date.now() - reportSummaryLoadedAt > 60_000) loadReportSummary();
  if (!active && Date.now() - homeShiftsLoadedAt > 60_000) loadHomeShifts();
  if (active === 'orari') activateSchedule();
  else deactivateSchedule();
  if (active === 'marea' && tideData) requestAnimationFrame(() => renderTideSVG(tideData.punti, selectedBoat()));
  if (active === 'flotta' && !document.getElementById('fleet-reports').hidden) loadAllReports();
  if (active === 'turni') activateShifts(currentUser);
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
  for (const key of ['vessel', 'reports']) {
    const active = key === name;
    const tab = document.getElementById(`fleet-tab-${key}`);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(`fleet-${key}`).hidden = !active;
  }
  if (name === 'reports') loadAllReports();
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

const timeIT = value => new Date(value).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
const sqlDate = value => new Date(String(value).includes('T') ? value : String(value).replace(' ', 'T') + 'Z');
const dateTimeIT = value => sqlDate(value).toLocaleString('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' });
const reportActionLabel = { CONFERMA_PRESENTE: 'Problema ancora presente', MARCA_RISOLTO: 'Problema risolto', COMMENTO: 'Commento' };

// Escapa i valori provenienti dal database/API prima di inserirli in markup.
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
}

function renderTideTrend(trend) {
  const direction = ['up', 'down', 'steady'].includes(trend?.dir) ? trend.dir : 'steady';
  const rate = Number.isFinite(trend?.rate)
    ? ` · ${direction === 'down' ? '−' : '+'}${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 1 }).format(Math.abs(trend.rate))} cm/h`
    : '';
  const label = !trend ? 'Tendenza non disponibile'
    : direction === 'up' ? `In crescita${rate}`
      : direction === 'down' ? `In calo${rate}` : 'Stazionaria';
  const fullLabel = `${label}${trend?.basis === 'previsione' ? ' · da previsione' : ''}`;
  for (const [containerId, textId] of [['home-trend', 'home-trend-text'], ['tide-trend', 'tide-trend-text']]) {
    document.getElementById(textId).textContent = fullLabel;
    document.getElementById(containerId).querySelector('use')
      .setAttribute('href', `/icons/sprite.svg#i-trend-${direction}`);
  }
}

async function loadTide() {
  tideCheckedAt = Date.now();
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
    renderTideTrend(tide.available ? tide.trend : null);
    const nextPeak = tide.estremi?.[0];
    document.getElementById('home-peak').textContent = nextPeak
      ? `Prossima ${nextPeak.tipo === 'min' ? 'minima' : 'massima'} ${Math.round(nextPeak.valore)} cm · ${new Date(nextPeak.time).toLocaleString('it-IT', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}`
      : 'Prossimo picco non disponibile';
    document.getElementById('tide-source-state').dataset.state = tide.available ? tide.forecast_available ? 'current' : 'partial' : 'unavailable';
    document.getElementById('tide-source-state').textContent = tide.available
      ? tide.forecast_available ? 'Misura attuale e previsione disponibili' : 'Misura attuale disponibile · previsione non disponibile'
      : 'Misura attuale non disponibile';
    document.getElementById('tide-updated').textContent = tide.updated_at
      ? `Misura ${new Date(tide.updated_at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })} · ${tide.source || 'Centro Maree'}`
      : 'Centro Maree non raggiungibile';
    const forecastNotice = tide.forecast_cached && tide.forecast_updated_at
      ? `Ultimo bollettino ufficiale salvato, emesso il ${new Date(tide.forecast_updated_at).toLocaleString('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' })}.`
      : '';
    document.getElementById('tide-message').textContent = !tide.available
      ? 'Dato attuale non disponibile: il transito non è determinabile.'
      : !tide.forecast_available
        ? 'Previsione non disponibile: il grafico mostra solo le misure registrate.'
        : tide.forecast_covered_until && new Date(tide.forecast_covered_until).getTime() < Date.now() + 18 * 60 * 60 * 1000
          ? `${forecastNotice} Previsione ufficiale disponibile fino alle ${new Date(tide.forecast_covered_until).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.`.trim()
          : forecastNotice;
    renderTideExtrema(tide.estremi || []);
    renderTideSVG(tide.punti, selectedBoat());
    renderBoatSummary();
    renderTideTransitCards();
  } catch (e) {
    tideCheckedAt = 0;
    tideData = null;
    document.getElementById('tide-curr').textContent = 'Non disponibile';
    document.getElementById('tide-category').textContent = 'Non disponibile';
    document.getElementById('tide-category').className = 'tide-val tide-category category-unknown';
    document.getElementById('home-tide').textContent = 'Misura non disponibile';
    renderTideTrend(null);
    document.getElementById('home-peak').textContent = 'Previsione non disponibile';
    document.getElementById('tide-updated').textContent = 'Centro Maree non raggiungibile';
    document.getElementById('tide-source-state').dataset.state = 'unavailable';
    document.getElementById('tide-source-state').textContent = 'Fonte marea non raggiungibile';
    document.getElementById('tide-message').textContent = 'Dati marea non disponibili. Gli stati di transito non possono essere valutati.';
    document.getElementById('tide-chart-svg').replaceChildren();
    document.getElementById('tide-chart-markers').replaceChildren();
    renderTideExtrema([]);
    document.getElementById('tide-cursor-value').textContent = 'Grafico non disponibile.';
    renderTideTransitCards();
    console.error('Errore caricamento marea:', e);
  }
}

async function checkTide() {
  tideCheckedAt = Date.now();
  if (!tideData) return loadTide();
  try {
    const response = await fetch('/api/tide/version', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Servizio marea HTTP ${response.status}`);
    const { version } = await response.json();
    if (version !== tideData.version) await loadTide();
  } catch {
    tideCheckedAt = 0;
    // Un dato conservato sullo schermo non può continuare a indicare transito
    // consentito se il collegamento è interrotto e la misura è ormai vecchia.
    if (tideData?.available && Date.now() - new Date(tideData.updated_at).getTime() > 15 * 60_000) loadTide();
  }
}

const MOSE_LABELS = {
  recesso: 'In recesso', programmato: 'Sollevamento programmato',
  sollevamento: 'In sollevamento', abbassamento: 'In abbassamento',
  sollevata: 'Sollevata', sconosciuto: 'Stato non riconosciuto'
};

function plannedMoseEvent(event) {
  const timestamp = moseEventTime(event);
  if (timestamp === null || timestamp < Date.now()) return '';
  const date = new Date(timestamp);
  const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  return `Sollevamento previsto ${day === veniceDate() ? 'oggi' : date.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit' })} alle ${timeIT(date)}`;
}

function renderMose(state) {
  const valid = state?.available && !state.stale;
  const colour = valid && ['verde', 'giallo', 'arancio', 'rosso'].includes(state.colore) ? state.colore : 'grigio';
  const home = document.getElementById('home-mose');
  const panel = document.querySelector('.mose-panel');
  home.dataset.colore = panel.dataset.colore = colour;
  const title = valid ? state.titolo : state?.available ? 'MOSE: ultimo stato non aggiornato' : 'MOSE: stato non disponibile';
  document.getElementById('home-mose-text').textContent = title;
  document.getElementById('mose-title').textContent = title;
  const event = document.getElementById('mose-event');
  event.textContent = valid && state.stato === 'programmato' ? plannedMoseEvent(state.evento) : '';
  event.hidden = !event.textContent;
  const updated = document.getElementById('mose-updated');
  updated.textContent = state?.letto
    ? `${state.stale ? 'Ultima lettura, non recente' : 'Letto'} alle ${new Date(state.letto).toLocaleString('it-IT', { timeZone: 'Europe/Rome', dateStyle: 'short', timeStyle: 'short' })}`
    : 'Lettura della fonte non disponibile';
  document.getElementById('mose-source-state').dataset.state = valid ? 'current' : state?.available ? 'partial' : 'unavailable';
  document.getElementById('mose-source-state').textContent = valid ? 'Stato MOSE aggiornato' : state?.available ? 'Stato MOSE non recente' : 'Stato MOSE non disponibile';

  const details = document.getElementById('mose-details');
  details.hidden = !Array.isArray(state?.barriere) || !state.barriere.length;
  if (details.hidden) return;
  const groups = new Map();
  for (const barrier of state.barriere) {
    const group = groups.get(barrier.bocca) || [];
    group.push(barrier);
    groups.set(barrier.bocca, group);
  }
  const cards = [];
  for (const [bocca, barriers] of groups) {
    const card = document.createElement('div'); card.className = 'mose-group';
    const heading = document.createElement('strong'); heading.textContent = bocca.replace(/^Bocca di /i, '');
    card.append(heading);
    for (const barrier of barriers) {
      const row = document.createElement('div'); row.className = 'mose-barrier';
      row.dataset.colore = valid ? barrier.colore : 'grigio';
      const dot = document.createElement('i'); dot.className = 'mose-dot'; dot.setAttribute('aria-hidden', 'true');
      const content = document.createElement('span');
      content.textContent = barrier.barriera.replace(/^Barriera di /i, '');
      const status = document.createElement('small'); status.textContent = MOSE_LABELS[barrier.stato] || barrier.testo || 'Non disponibile';
      content.append(status); row.append(dot, content); card.append(row);
    }
    cards.push(card);
  }
  document.getElementById('mose-list').replaceChildren(...cards);
}

async function loadMose() {
  if (moseInFlight || Date.now() - moseLoadedAt < 4 * 60_000) return moseInFlight;
  moseLoadedAt = Date.now();
  moseInFlight = fetch('/api/mose', { cache: 'no-store' })
    .then(async response => {
      if (!response.ok) throw new Error(`MOSE HTTP ${response.status}`);
      moseState = await response.json();
      renderMose(moseState);
      if (tideData && !document.querySelector('[data-view="marea"]').hidden) renderTideSVG(tideData.punti, selectedBoat());
    }).catch(() => {
      moseLoadedAt = 0;
      renderMose(moseState ? { ...moseState, stale: true } : { available: false });
      if (tideData && !document.querySelector('[data-view="marea"]').hidden) renderTideSVG(tideData.punti, selectedBoat());
    }).finally(() => { moseInFlight = null; });
  return moseInFlight;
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
    const dayKey = value => value.toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
    const day = dayKey(date) === dayKey(new Date()) ? '' : `${date.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: 'short' })} · `;
    const time = timeIT(date);
    return `<li class="tide-extremum"><span class="extremum-kind">${kind}</span><time datetime="${escapeHtml(date.toISOString())}">${escapeHtml(day + time)}</time><strong><i class="tide-level-dot category-${tideCategory(Number(point.valore)).css}" aria-hidden="true"></i>${escapeHtml(Math.round(point.valore))} cm</strong></li>`;
  }).join('');
}

function renderTideSVG(_points, boat = null) {
  renderTideChart(tideData, boat, moseState);
}

async function loadBoats() {
  boatsLoadedAt = Date.now();
  try {
    const res = await fetch('/api/boats');
    if (!res.ok) throw new Error(`Imbarcazioni HTTP ${res.status}`);
    const boats = await res.json();
    const favoritesResponse = await fetch('/api/favorites');
    const favorites = favoritesResponse.ok ? await favoritesResponse.json() : [];
    favoriteBoatIds = new Set(favorites.map(item => Number(item.boat_id)));
    boatRecords = boats.sort((a, b) => Number(favoriteBoatIds.has(b.id)) - Number(favoriteBoatIds.has(a.id)) || a.nome.localeCompare(b.nome, 'it'));
    document.getElementById('home-fleet').textContent = `${boatRecords.length} imbarcazioni registrate`;
    if (!boatRecords.length) {
      document.getElementById('boat-summary').textContent = 'Compilare resources/boats.csv e riavviare il servizio per caricare le schede.';
      renderTideTransitCards();
      return;
    }
    if (selectedBoatId && !boatRecords.some(boat => Number(boat.id) === selectedBoatId)) selectedBoatId = null;
    renderBoatSummary();
    if (!document.getElementById('vessel-suggestions').hidden) renderVesselSuggestions('vessel');
    if (!document.getElementById('tide-vessel-suggestions').hidden) renderVesselSuggestions('tide-vessel');
    renderTideTransitCards();
    if (!document.querySelector('[data-view="flotta"]').hidden && !document.getElementById('fleet-vessel').hidden) loadSelectedReports();
  } catch (e) {
    boatsLoadedAt = 0;
    console.error('Errore imbarcazioni:', e);
    document.getElementById('boat-summary').textContent = 'Non è stato possibile caricare le imbarcazioni.';
  }
}

function renderTideTransitCards() {
  const container = document.getElementById('tide-transit-cards');
  const boat = selectedBoat();
  container.classList.toggle('is-empty', !boat);
  if (!boat) { container.textContent = 'Seleziona un’imbarcazione per vedere i transiti.'; return; }
  const hour = timeIT;
  container.innerHTML = BRIDGES.map(([key, label]) => {
    const threshold = boat[`soglia_${key}`];
    const state = evaluateTransit(tideData, Number(threshold));
    const available = threshold != null && state;
    const status = !available ? 'Non determinabile' : state.allowed ? 'Consentito' : 'Non consentito';
    const detail = !available ? 'Soglia o dati marea non disponibili'
      : state.change ? `${state.changeKind === 'superamento' ? 'Soglia superata' : 'Transito di nuovo consentito'} alle ${hour(state.change)}`
        : state.covered ? 'Nessun cambio previsto nelle prossime 2 ore' : 'Previsione delle 2 ore incompleta';
    const since = available && !state.allowed ? `<p class="muted">Superamento iniziato: ${state.since ? hour(state.since) : 'prima delle misure disponibili'}</p>` : '';
    return `<article class="bridge-card"><h3>${label}</h3><p class="muted">Soglia ${threshold == null ? 'non indicata' : `${escapeHtml(Math.round(threshold))} cm`}</p>
      <p class="${available && !state.allowed ? 'status-warn' : available ? 'status-ok' : ''}"><strong>Ora</strong>${status}</p>${since}
      <p><strong>Prossime 2 ore</strong>${escapeHtml(detail)}</p></article>`;
  }).join('');
}

const BRIDGES = [['tronchetto', 'Tronchetto'], ['scomenzera', 'Scomenzera'], ['guglie', 'Guglie']];

function closeVesselSuggestions() {
  for (const key of ['vessel', 'tide-vessel']) {
    document.getElementById(`${key}-suggestions`).hidden = true;
    document.getElementById(`${key}-query`).setAttribute('aria-expanded', 'false');
  }
}

function bindVesselSearch(input, list) {
  const key = input.id === 'vessel-query' ? 'vessel' : 'tide-vessel';
  input.addEventListener('input', () => renderVesselSuggestions(key));
  input.addEventListener('focus', () => renderVesselSuggestions(key));
  input.addEventListener('keydown', event => {
    if (event.key === 'Escape') { closeVesselSuggestions(); return; }
    if (event.key === 'ArrowDown') { event.preventDefault(); list.querySelector('button')?.focus(); }
  });
  list.addEventListener('keydown', event => {
    const options = [...list.querySelectorAll('button')];
    const index = options.indexOf(document.activeElement);
    if (event.key === 'Escape') { closeVesselSuggestions(); input.focus(); }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && options.length) {
      event.preventDefault();
      options[(index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length].focus();
    }
  });
}

function renderVesselSuggestions(key = 'vessel') {
  const input = document.getElementById(`${key}-query`);
  const query = input.value.trim().toLocaleLowerCase('it');
  const matches = boatRecords.filter(boat => query ? boat.nome.toLocaleLowerCase('it').includes(query) : favoriteBoatIds.has(Number(boat.id))).slice(0, 10);
  const list = document.getElementById(`${key}-suggestions`);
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
  document.getElementById('tide-vessel-query').value = boat.nome;
  closeVesselSuggestions();
  renderBoatSummary();
  renderTideSVG(tideData?.punti || [], boat);
  renderTideTransitCards();
  loadSelectedReports();
}

function renderFavorites() {
  const favoriteBoats = boatRecords.filter(boat => favoriteBoatIds.has(Number(boat.id)));
  const container = document.getElementById('favorites-list');
  container.innerHTML = favoriteBoats.length ? favoriteBoats.map(boat => `<button class="favorite-choice" type="button" data-boat-id="${boat.id}"><svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg>${escapeHtml(boat.nome)}</button>`).join('')
    : '<p class="muted">Nessuna preferita. Apri una scheda imbarcazione e seleziona la stella.</p>';
  container.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
    selectBoat(Number(button.dataset.boatId));
    document.getElementById('modal-favorites').hidden = true;
    openView('marea');
  }));
}

function selectedBoat() {
  return boatRecords.find(boat => Number(boat.id) === selectedBoatId) || null;
}

function loadSelectedReports() {
  const boat = selectedBoat();
  currentBoatId = boat?.id ?? null;
  document.getElementById('reports-boat-name').textContent = boat ? boat.nome : 'Scegli un’imbarcazione';
  document.getElementById('btn-new-report').disabled = !boat || reportsReadOnly();
  if (!boat) { document.getElementById('reports-list').textContent = 'Scegli un’imbarcazione per consultare il registro.'; return; }
  if (boat) loadReports(boat.id).catch(error => {
    document.getElementById('reports-list').textContent = 'Segnalazioni non disponibili.';
    console.error('Errore registro segnalazioni:', error);
  });
}

function twoHourDescription(status) {
  if (!status) return 'Non determinabile';
  if (status.change) return `${status.changeKind === 'superamento' ? 'Soglia superata' : 'Transito di nuovo consentito'} alle ${timeIT(status.change)}`;
  return status.covered ? 'Nessun cambio previsto nelle prossime 2 ore' : 'Previsione delle 2 ore incompleta';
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
    const state = threshold == null ? null : evaluateTransit(tideData, Number(threshold));
    const current = state?.allowed ?? null;
    return `<article class="boat-bridge"><h4>${label}</h4><p>Soglia <strong>${threshold == null ? 'Non indicata' : `${escapeHtml(threshold)} cm`}</strong></p>
      <p class="${current == null ? 'status-unknown' : current ? 'status-ok' : 'status-warn'}">Ora <strong>${current == null ? 'Non determinabile' : current ? 'Consentito' : 'Soglia superata'}</strong></p>
      <p>Prossime 2 ore <strong>${escapeHtml(twoHourDescription(state))}</strong></p></article>`;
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
    if (!document.getElementById('vessel-suggestions').hidden) renderVesselSuggestions('vessel');
    if (!document.getElementById('tide-vessel-suggestions').hidden) renderVesselSuggestions('tide-vessel');
    renderFavorites();
  });
}

async function loadReports(boatId) {
  const res = await fetch('/api/reports/boat/' + boatId);
  if (!res.ok) throw new Error(`Registro HTTP ${res.status}`);
  const reports = await res.json();
  if (Number(currentBoatId) !== Number(boatId)) return;

  const container = document.getElementById('reports-list');
  if (reports.length === 0) {
    container.innerHTML = '<p class="muted">Nessuna segnalazione registrata per questa imbarcazione.</p>';
    return;
  }
  renderReportCards(reports, container);
}

function renderReportCards(reports, container, append = false) {
  if (!append) container.replaceChildren();
  reports.forEach(r => {
    const item = document.createElement('div');
    item.className = 'report-item';
    item.innerHTML = `
      <div class="report-head">
        <span class="report-code">${escapeHtml(r.code)}</span>${r.boat_name ? `<strong>${escapeHtml(r.boat_name)}</strong>` : ''}
        <span class="badge-status ${r.stato === 'APERT' ? 'warn' : 'ok'}">${r.stato === 'APERT' ? 'APERTA' : 'RISOLTA'}</span>
      </div>
      <div><strong>Ambito:</strong> ${escapeHtml(r.ambitos)} - <strong>${escapeHtml(r.descrizione_std)}</strong></div>
      ${r.dettaglio ? `<div class="muted" style="margin-top:4px;">"${escapeHtml(r.dettaglio)}"</div>` : ''}
      <div class="muted" style="margin-top:6px;">Segnalato da: ${escapeHtml(r.autore_nome)} (${escapeHtml(r.autore_matricola)}) il ${dateTimeIT(r.created_at)}</div>
      
      <div class="report-updates">
        ${(r.updates || []).map(u => `
          <div class="update-item">
          <strong>${escapeHtml(reportActionLabel[u.azione] || u.azione)}:</strong> ${escapeHtml(u.commento)} <span class="muted">(${escapeHtml(u.autore_nome)} - ${timeIT(sqlDate(u.created_at))})</span>
          </div>
        `).join('')}
      </div>

      ${reportsReadOnly() ? '' : `<div class="report-actions">
        <button class="btn btn-secondary btn-sm" data-report-action="CONFERMA_PRESENTE" type="button">Problema ancora presente</button>
        ${currentUser?.role === 'admin' && r.stato === 'APERT' ? '<button class="btn btn-primary btn-sm" data-report-action="MARCA_RISOLTO" type="button">Chiudi come risolto</button>' : ''}
        <button class="btn btn-secondary btn-sm" data-report-action="COMMENTO" type="button">Commenta</button>
      </div>`}
    `;
    item.querySelectorAll('[data-report-action]').forEach(button => button.addEventListener('click', () => openReportAction(r.id, button.dataset.reportAction)));
    container.appendChild(item);
  });
}

async function loadReportSummary() {
  reportSummaryLoadedAt = Date.now();
  try {
    const response = await fetch('/api/reports/summary', { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const summary = await response.json();
    document.getElementById('home-fleet-future').textContent = `${summary.total} ${summary.total === 1 ? 'segnalazione' : 'segnalazioni'} · ultima: ${summary.latest ? `${summary.latest.boat_name} · ${dateTimeIT(summary.latest.created_at)}` : 'nessuna'}`;
  } catch { reportSummaryLoadedAt = 0; document.getElementById('home-fleet-future').textContent = 'Segnalazioni temporaneamente non disponibili'; }
}

async function loadAllReports(more = false) {
  const token = ++allReportsRequest;
  const offset = more ? allReportsOffset : 0;
  if (more && offset == null) return;
  const params = new URLSearchParams({ offset: String(offset), status: document.getElementById('all-reports-status').value,
    q: document.getElementById('all-reports-query').value.trim() });
  try {
    const response = await fetch(`/api/reports/all?${params}`, { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    if (token !== allReportsRequest) return;
    const container = document.getElementById('all-reports-list');
    if (!data.total) container.innerHTML = '<p class="muted">Nessuna segnalazione per i filtri scelti.</p>';
    else renderReportCards(data.items, container, more);
    allReportsOffset = data.nextOffset;
    document.getElementById('all-reports-more').hidden = data.nextOffset == null;
    document.getElementById('all-reports-count').textContent = `${data.total} ${data.total === 1 ? 'segnalazione trovata' : 'segnalazioni trovate'}`;
  } catch {
    document.getElementById('all-reports-count').textContent = 'Elenco segnalazioni non disponibile. Riprova.';
  }
}

document.getElementById('btn-new-report').addEventListener('click', async () => {
  if (reportsReadOnly()) return;
  let options;
  try {
    const res = await fetch('/api/reports/standard-options');
    if (!res.ok) throw new Error();
    options = await res.json();
  } catch { showNotice('Categorie non disponibili. Riprova più tardi.', 'error'); return; }

  const selAmbito = document.getElementById('rep-ambito');
  const selComponente = document.getElementById('rep-componente');
  const selAnomalia = document.getElementById('rep-anomalia');

  const fillOptions = (select, labels, placeholder) => {
    select.replaceChildren(new Option(placeholder, ''), ...labels.map(label => new Option(label, label)));
    select.disabled = labels.length === 0;
  };
  fillOptions(selAmbito, Object.keys(options), 'Scegli un ambito');
  fillOptions(selComponente, [], 'Prima scegli un ambito');
  fillOptions(selAnomalia, [], 'Prima scegli un componente');

  document.getElementById('rep-boat-id').value = currentBoatId;
  document.getElementById('rep-preview').textContent = 'Seleziona ambito, componente e anomalia per controllare la segnalazione.';
  selAmbito.onchange = () => {
    fillOptions(selComponente, Object.keys(options[selAmbito.value] || {}), 'Scegli un componente');
    fillOptions(selAnomalia, [], 'Prima scegli un componente');
    updateNewReportPreview();
  };
  selComponente.onchange = () => {
    fillOptions(selAnomalia, options[selAmbito.value]?.[selComponente.value] || [], 'Scegli un’anomalia');
    updateNewReportPreview();
  };
  selAnomalia.onchange = updateNewReportPreview;
  document.getElementById('modal-new-report').hidden = false;
});

function updateNewReportPreview() {
  const boat = boatRecords.find(item => Number(item.id) === Number(currentBoatId));
  const ambito = document.getElementById('rep-ambito').value;
  const componente = document.getElementById('rep-componente').value;
  const anomalia = document.getElementById('rep-anomalia').value;
  const note = document.getElementById('rep-dettaglio').value.trim();
  document.getElementById('rep-preview').textContent = anomalia
    ? `Anteprima: ${boat?.nome || 'Imbarcazione'} · ${ambito} · ${componente} · ${anomalia}${note ? ` · Nota: ${note}` : ''}`
    : 'Seleziona ambito, componente e anomalia per controllare la segnalazione.';
}
document.getElementById('rep-dettaglio').addEventListener('input', updateNewReportPreview);

document.getElementById('form-create-report').addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = e.currentTarget.querySelector('button[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  const boat_id = document.getElementById('rep-boat-id').value;
  const ambito = document.getElementById('rep-ambito').value;
  const componente = document.getElementById('rep-componente').value;
  const anomalia = document.getElementById('rep-anomalia').value;
  const dettaglio = document.getElementById('rep-dettaglio').value;

  try {
    const response = await fetch('/api/reports/create', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ boat_id, ambito, componente, anomalia, dettaglio })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Impossibile registrare la segnalazione. Riprova.');
    document.getElementById('modal-new-report').hidden = true;
    document.getElementById('form-create-report').reset();
    showNotice(`Segnalazione registrata con codice ${result.code}.`);
    await loadReports(boat_id).catch(() => { document.getElementById('reports-list').textContent = 'Segnalazione salvata. Il registro sarà ricaricato al prossimo aggiornamento.'; });
    await Promise.all([loadReportSummary(), loadAllReports()]);
  } catch (error) { showNotice(error.message || 'Connessione non disponibile. Riprova.', 'error'); }
  finally { button.disabled = false; }
});

function openReportAction(report_id, azione) {
  if (reportsReadOnly()) return;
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
  document.getElementById('report-action-note').focus();
}

async function submitReportAction() {
  if (reportsReadOnly()) return;
  if (!pendingReportAction) return;
  const button = document.getElementById('btn-confirm-report-action');
  if (button.disabled) return;
  const commento = document.getElementById('report-action-note').value.trim();
  if (pendingReportAction.azione === 'COMMENTO' && !commento) {
    document.getElementById('report-action-note').focus();
    return;
  }
  button.disabled = true;
  try {
    const response = await fetch('/api/reports/update', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...pendingReportAction, commento })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Impossibile aggiornare la segnalazione.');
    document.getElementById('modal-report-action').hidden = true;
    pendingReportAction = null;
    if (currentBoatId) await loadReports(currentBoatId).catch(() => { document.getElementById('reports-list').textContent = 'Aggiornamento salvato. Il registro sarà ricaricato tra poco.'; });
    await Promise.all([loadReportSummary(), loadAllReports()]);
    showNotice('Segnalazione aggiornata.');
  } catch (error) { showNotice(error.message || 'Connessione non disponibile. Riprova.', 'error'); }
  finally { button.disabled = false; }
}

async function loadUser() {
  const res = await fetch('/api/auth/me');
  if (!res.ok) { location.href = '/login.html'; return; }
  const u = await res.json();
  currentUser = u;
  setAssignmentRole(u.role);
  document.getElementById('btn-admin').hidden = u.role !== 'admin';
  document.getElementById('btn-new-report').hidden = reportsReadOnly();
  document.getElementById('btn-global-new-report').hidden = reportsReadOnly();
  if (currentBoatId) loadSelectedReports();
  if (!document.getElementById('fleet-reports').hidden) loadAllReports();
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

async function loadAdminUsage() {
  const host = document.getElementById('admin-usage');
  try {
    const response = await fetch('/api/admin/usage', { cache: 'no-store' });
    if (!response.ok) throw new Error('Misura non disponibile');
    const data = await response.json();
    host.textContent = `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(data.responseBytes / 1048576)} MB in ${data.requests} risposte, dal ${new Date(data.startedAt).toLocaleString('it-IT')}. Misura parziale: confronta il consumo mensile in Render.`;
  } catch { host.textContent = 'Traffico non disponibile.'; }
}

function renderAdminUsers() {
  const query = document.getElementById('admin-search').value.trim().toLocaleLowerCase('it');
  const showInactive = document.getElementById('admin-show-inactive').checked;
  const users = adminUsers.filter(user => (showInactive || user.active) && [user.nome, user.cognome, user.matricola, user.email, user.group_name]
    .some(value => String(value || '').toLocaleLowerCase('it').includes(query)));
  document.getElementById('admin-count').textContent = `${users.length} utenti visualizzati`;
  const list = document.getElementById('admin-users');
  list.innerHTML = users.map(user => `<article class="admin-user">
    <div><strong>${escapeHtml(user.nome)} ${escapeHtml(user.cognome)}</strong><small>Matricola ${escapeHtml(user.matricola)} · ${escapeHtml(user.email)} · ${user.active ? 'Attivo' : 'Disattivato'}</small></div>
    <label>Gruppo<input data-field="group" data-id="${user.id}" value="${escapeHtml(user.group_name)}" maxlength="50"></label>
    <label>Qualifica<select data-field="professional_role" data-id="${user.id}"><option value="sailor" ${user.professional_role === 'sailor' ? 'selected' : ''}>Marinaio</option><option value="captain" ${user.professional_role === 'captain' ? 'selected' : ''}>Comandante</option><option value="inspector" ${user.professional_role === 'inspector' ? 'selected' : ''}>Ispettore</option></select></label>
    <label>Accesso<select data-field="role" data-id="${user.id}"><option value="member" ${user.role === 'member' ? 'selected' : ''}>Utente</option><option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Amministratore</option></select></label>
    <div class="admin-user-actions"><button class="btn btn-primary btn-sm" data-action="save" data-id="${user.id}" type="button">Salva</button>${user.id !== currentUser?.id ? `<button class="btn btn-secondary btn-sm" data-action="reset" data-id="${user.id}" type="button">Reset account</button><button class="btn btn-secondary btn-sm" data-action="delete" data-id="${user.id}" type="button">Elimina se senza cronologia</button>` : ''}</div>
  </article>`).join('');
  list.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', async () => {
    const id = button.dataset.id;
    const action = button.dataset.action;
    if (action !== 'save' && !await askConfirm(action === 'reset' ? 'Disattivare questo account? Potrà registrarsi di nuovo con la stessa matricola ed email.' : 'Eliminare questo account solo se privo di cronologia?', action === 'reset' ? 'Disattiva account' : 'Elimina account')) return;
    const role = list.querySelector(`[data-field="role"][data-id="${id}"]`).value;
    const professional_role = list.querySelector(`[data-field="professional_role"][data-id="${id}"]`).value;
    const group_name = list.querySelector(`[data-field="group"][data-id="${id}"]`).value.trim();
    try {
      const result = await fetch(`/api/admin/users/${id}${action === 'reset' ? '/reset' : ''}`, {
        method: action === 'save' ? 'PATCH' : action === 'reset' ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: action === 'save' ? JSON.stringify({ role, professional_role, group_name }) : undefined
      });
      const data = await result.json().catch(() => ({}));
      status.textContent = result.ok ? 'Modifica salvata.' : data.error || 'Operazione non riuscita.';
      showNotice(status.textContent, result.ok ? 'success' : 'error');
      if (result.ok) await loadAdminUsers();
    } catch { status.textContent = 'Connessione non disponibile.'; showNotice(status.textContent, 'error'); }
  }));
}

document.getElementById('btn-req-otp-prof').addEventListener('click', async () => {
  const response = await fetch('/api/auth/request-update-otp', { method: 'POST' });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) { showNotice(result.error || 'Invio del codice non riuscito.', 'error'); return; }
  document.getElementById('otp-sec-wrap').hidden = false;
  showNotice('Codice OTP di sicurezza inviato via mail.');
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
    showNotice('Profilo aggiornato con successo.');
    document.getElementById('modal-profile').hidden = true;
  } else {
    const result = await res.json().catch(() => ({}));
    showNotice(result.error || 'Errore aggiornamento profilo. Verificare OTP.', 'error');
  }
});
