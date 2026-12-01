import { formatInstant } from './date-format.js';
import { tideCategory } from './tide-category.js';
import { initUiPreferences } from './preferences-ui.js';
import { initDashboardLayout } from './dashboard-layout.js';
import { initExternalLinks } from './external-links.js';
import { renderTransitTable, signalIcon } from './transit-table.js';
import { withTideFreshness, mergeTideSnapshots } from './tide-freshness.js';
import { initDisclosures } from './disclosures.js';
import { initDialogFocus } from './dialog-focus.js';
import { initAppUpdates } from './app-update.js';
import { renderTideChart } from './tide-chart.js';
import { loadVisibility } from './visibility.js';
import { moseEventTime } from './mose-event.js';
import { initSchedule, activateSchedule, deactivateSchedule, refreshScheduleIfNeeded } from './schedule-ui.js';
import { refreshTransitAlerts, setAssignmentRole } from './machine-assignments-ui.js';
import { activateShifts, refreshActiveShifts } from './shifts-ui.js';
import { askConfirm, showNotice, beginAction } from './ui-feedback.js';
import { initOnboarding } from './onboarding.js';
import { activateReportWatermarks, deactivateReportWatermarks } from './report-watermark.js';
import { activateDiscussion, setDiscussionUser, openDiscussion } from './discussion.js';
import { initPrivacy, ensurePrivacy } from './privacy-ui.js';
import { initReminders, showReminder } from './reminders.js';
import { initContentGuard } from './content-guard.js';
import { discussionSummaryClient } from './discussion-summary.js';
import { initDiscussionBadges, setDiscussionBadgeUser, isBoatUnread, showUnreadDiscussions } from './discussion-badges.js';

function syncReportProtection() {
  deactivateReportWatermarks();
  if (reportsReadOnly() || document.querySelector('[data-view="flotta"]').hidden) return;
  const roots = [document.getElementById('fleet-reports')].filter(root => !root.hidden);
  if (roots.length) activateReportWatermarks(roots).catch(() => showNotice('Filigrana non disponibile. Esci e riapri Segnalazioni.', 'error'));
}

document.addEventListener('DOMContentLoaded', () => {
  initContentGuard();
  initDisclosures();
  initDialogFocus();
  initPrivacy();
  initReminders();
  initDiscussionBadges();
  initExternalLinks();
  const more=document.getElementById('nav-more');
  document.addEventListener('click',event=>{
    if(more.open && (!more.contains(event.target)||event.target.closest('button')))more.open=false;
  });
  more.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();more.open=false;more.querySelector('summary').focus();}});
  initDashboardLayout();
  initUiPreferences();
  document.addEventListener('opendiscussion', async event => {
    if(reportsReadOnly())return;
    openView('flotta');await showFleetTab('reports');openDiscussion(event.detail.boatId);
  });

  try {
    const notice = sessionStorage.getItem('intranet.privacy-notice');
    sessionStorage.removeItem('intranet.privacy-notice');
    if (notice) showNotice(notice);
  } catch { /* Le scelte restano registrate sul server anche senza storage locale. */ }
  document.addEventListener('privacychange', event => {
    if(event.detail.choice==='revoke') {
      try { sessionStorage.setItem('intranet.privacy-notice', 'Revoca registrata. Dati rimossi dall’archivio attivo; verifica lo stato delle copie nella sezione Privacy.'); } catch { /* Storage non disponibile. */ }
      window.location.reload();
    }
  });
  initOnboarding();
  initAppUpdates();

  const btnTheme = document.getElementById('btn-theme');
  btnTheme.addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('intranet.theme', next); } catch { /* Preferenza solo temporanea. */ }
  });

  loadTide();
  loadMose();
  loadVisibility();
  loadBoats();
  loadUser();
  loadHomeShifts();
  refreshSession();
  initSchedule();
  // La scheda aperta si aggiorna senza ricaricare la pagina. Le schede in
  // background sospendono il polling per contenere il traffico mensile.
  setInterval(() => {
    if (document.hidden) return;
    const view = [...document.querySelectorAll('.app-view')].find(panel => !panel.hidden)?.dataset.view || null;
    checkTide();
    loadVisibility();
    if (Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
    if (!view && Date.now() - homeShiftsLoadedAt > 2 * 60_000) loadHomeShifts();
    refreshSession();
    if (!document.getElementById('fleet-reports').hidden && !document.querySelector('[data-view="flotta"]').hidden) loadAllReports();
    if (currentUser?.role === 'admin') loadAdminUsers();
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
    loadMose(true);
    loadVisibility(true);
    if (Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
    loadHomeShifts();
    if (!document.getElementById('fleet-reports').hidden && !document.querySelector('[data-view="flotta"]').hidden) loadAllReports();
    refreshScheduleIfNeeded();
    refreshTransitAlerts(view === 'orari');
    if (view === 'turni') refreshActiveShifts();
  });
  document.addEventListener('personalshiftschange', loadHomeShifts);
  window.addEventListener('pageshow', event => { if (event.persisted) checkTide(); });
  window.addEventListener('online', () => { checkTide(); loadMose(true); loadVisibility(true); });
  document.addEventListener('discussionchange', () => {
    discussionSummaryCache = null; discussionSummaryTime = 0;
    renderBoatSummary();
  });

  const modalNewReport = document.getElementById('modal-new-report');
  const modalProfile = document.getElementById('modal-profile');
  const modalAdmin = document.getElementById('modal-admin');
  const modalFavorites = document.getElementById('modal-favorites');


  document.querySelectorAll('.modal-close-rep, .modal-close-prof, .modal-close-admin, .modal-close-favorites').forEach(btn => {
    btn.addEventListener('click', () => {
      btn.closest('.modal-overlay').hidden = true;
    });
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    const top = [...document.querySelectorAll('.modal-overlay:not([hidden])')].at(-1);
    // Managed confirmation/reminder dialogs must resolve their own promise.
    const close = top?.querySelector('.modal-close-rep,.modal-close-prof,.modal-close-admin,.modal-close-favorites');
    if (close) { event.preventDefault(); close.click(); }
  });
  document.getElementById('btn-discussions').addEventListener('click', openUnreadDiscussion);
  document.getElementById('btn-favorites').addEventListener('click', () => {
    renderFavorites();
    modalFavorites.hidden = false;
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    const finish = beginAction(document.getElementById('btn-logout'), 'Uscita…'); if (!finish) return;
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Uscita non riuscita. Riprova.');
      window.location.href = '/login.html';
    } catch (error) { showNotice(error.message, 'error'); }
    finally { finish(); }
  });

  document.getElementById('btn-profile').addEventListener('click', () => {
    modalProfile.hidden = false;
  });
  document.getElementById('profile-open-shifts').addEventListener('click', () => {
    modalProfile.hidden = true;
    openView('turni');
    document.getElementById('shift-editor').open = true;
  });

  document.querySelectorAll('[data-open-view]').forEach(button => button.addEventListener('click', async () => {
    if(button.dataset.openView==='flotta' && !document.getElementById('home-discussion-unread').hidden) return openUnreadDiscussion();
    openView(button.dataset.openView);
    if(button.dataset.openView==='orari')document.getElementById('schedule-tab-transit').click();
    if(button.hasAttribute('data-focus-mose')) requestAnimationFrame(()=>{const panel=document.getElementById('mose-panel');panel.scrollIntoView({block:'center'});panel.focus({preventScroll:true});});
  }));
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
  document.getElementById('btn-admin').addEventListener('click', async () => { if(!await ensurePrivacy('administrative'))return; modalAdmin.hidden = false; await loadAdminUsers(); selectAdminTab(adminUsers.some(isPendingUser) ? 'pending' : 'users'); loadAdminUsage(); });
  document.getElementById('admin-download-backup').addEventListener('click', async event => {
    const finish = beginAction(event.currentTarget, 'Preparazione…'); if (!finish) return;
    try {
      const response = await fetch('/api/admin/backup', { cache: 'no-store' });
      if (!response.ok) throw new Error((await response.json()).error || 'Backup non disponibile.');
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement('a'); link.href = url; link.download = `intranet-bis-${new Date().toISOString().slice(0, 10)}.enc`;
      link.click(); setTimeout(() => URL.revokeObjectURL(url), 60_000);
      showNotice('Backup cifrato scaricato. Conserva separatamente la chiave di cifratura.');
    } catch (error) { showNotice(error.message, 'error'); }
    finally { finish(); }
  });
  document.querySelectorAll('[data-admin-tab]').forEach(button => button.addEventListener('click',()=>selectAdminTab(button.dataset.adminTab)));
  document.getElementById('admin-tabs').addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault(); selectAdminTab(event.key==='Home'?'pending':event.key==='End'?'users':adminTab==='pending'?'users':'pending');
    document.querySelector(`[data-admin-tab="${adminTab}"]`).focus();
  });
  document.getElementById('admin-search').addEventListener('input', renderAdminUsers);
  document.getElementById('admin-show-inactive').addEventListener('change', renderAdminUsers);
  document.getElementById('fleet-tab-vessel').addEventListener('click', () => showFleetTab('vessel'));
  document.getElementById('fleet-tab-reports').addEventListener('click', () => showFleetTab('reports'));
  document.querySelector('.fleet-tabs').addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    if (reportsReadOnly()) return;
    event.preventDefault();
    const current = document.getElementById('fleet-tab-vessel').getAttribute('aria-selected') === 'true' ? 'vessel' : 'reports';
    const next = event.key === 'Home' ? 'vessel' : event.key === 'End' ? 'reports' : current === 'vessel' ? 'reports' : 'vessel';
    showFleetTab(next);
    document.getElementById(`fleet-tab-${next}`).focus();
  });
  document.getElementById('btn-global-new-report').addEventListener('click', () => {
    if (!reportsReadOnly()) openChatComposer();
  });

  document.getElementById('all-reports-query').addEventListener('input', filterChatCards);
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
let currentUser = null;
const reportsReadOnly = () => !['captain', 'inspector'].includes(currentUser?.professional_role);
async function openUnreadDiscussion() {
  if(reportsReadOnly())return;
  if(await showUnreadDiscussions())return;
  openView('flotta');
  await showFleetTab('reports');
  try {
    const boats=await discussionSummaryClient.get(currentUser.id);
    const next=boats.find(boat=>isBoatUnread(boat.id));
    if(next)openDiscussion(next.id);
  } catch { /* The discussion chooser remains usable if the summary fails. */ }
}
let adminUsers = [];
let allReportsOffset = null;
let reportSearchTimer = null;
let allReportsRequest = 0;
let tideCheckedAt = 0, boatsLoadedAt = 0, homeShiftsLoadedAt = 0, homeShiftsRequest = 0, sessionRefreshedAt = 0;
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

const views = new Set(['marea', 'flotta', 'orari', 'turni', 'visibilita']);
async function showView(name) {
  if(name==='turni' && !await ensurePrivacy('calendar')) { showView(null); return; }
  deactivateReportWatermarks();
  const active = views.has(name) ? name : null;
  document.getElementById('dashboard').hidden = Boolean(active);
  document.getElementById('view-toolbar').hidden = !active;
  document.getElementById('view-title').textContent = active === 'visibilita' ? 'Meteo lagunare' : active ? active[0].toLocaleUpperCase('it') + active.slice(1) : '';
  document.querySelectorAll('.app-view').forEach(panel => { panel.hidden = panel.dataset.view !== active; });
  if ((!active || active === 'marea' || active === 'flotta') && Date.now() - tideCheckedAt > 60_000) checkTide();
  if ((!active || active === 'marea') && Date.now() - moseLoadedAt > 4 * 60_000) loadMose();
  if ((!active || active === 'marea' || active === 'flotta') && Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
  if (!active && Date.now() - homeShiftsLoadedAt > 60_000) loadHomeShifts();
  if (!active || active === 'visibilita') loadVisibility();
  if (active === 'orari') activateSchedule();
  else deactivateSchedule();
  if (active === 'marea' && tideData) requestAnimationFrame(() => renderTideSVG(tideData.punti, selectedBoat()));
  if (active === 'flotta' && !document.getElementById('fleet-reports').hidden) loadAllReports();
  if (active === 'turni') activateShifts(currentUser);
  window.scrollTo(0, 0);
  syncReportProtection();
}
function openView(name) {
  if (!views.has(name)) return;
  const url = new URL(location.href);
  url.searchParams.set('view', name);
  history.pushState({ view: name }, '', url);
  showView(name);
}

async function showFleetTab(name, focusSearch = false) {
  if (name === 'reports' && reportsReadOnly()) return;
  if (name === 'reports' && !await ensurePrivacy('discussion')) return;
  for (const key of ['vessel', 'reports']) {
    const active = key === name;
    const tab = document.getElementById(`fleet-tab-${key}`);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
    document.getElementById(`fleet-${key}`).hidden = !active;
  }
  if (name === 'reports') { showChatGuidance(); loadAllReports(); }
  if (focusSearch) document.getElementById('vessel-query').focus();
  syncReportProtection();
}

function showChatGuidance() {
  showReminder('discussion');
}

const timeIT = value => new Date(value).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });
const dateTimeIT = value => formatInstant(value);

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
    if(containerId==='home-trend')document.getElementById(containerId).hidden=!trend;
    document.getElementById(textId).textContent = fullLabel;
    document.getElementById(containerId).title=fullLabel;
    document.getElementById(containerId).querySelector('use')
      .setAttribute('href', `/icons/sprite.svg#i-trend-${direction}`);
  }
}

let tideRequest = null, tideCheckRequest = null;
const compactMeasureTime = value => {
  const sameDay = new Date(value).toLocaleDateString('en-CA',{timeZone:'Europe/Rome'}) === new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Rome'});
  return new Date(value).toLocaleString('it-IT',{timeZone:'Europe/Rome',...(sameDay?{}:{day:'2-digit',month:'2-digit'}),hour:'2-digit',minute:'2-digit'});
};
const formatTideTime = value => new Date(value).toLocaleString('it-IT', {timeZone:'Europe/Rome', day:'2-digit', month:'2-digit', year:'numeric', hour:'2-digit', minute:'2-digit'});
function paintTide(redraw = true) {
    const previousAvailable = tideData?.available;
    const previousForecast = tideData?.forecast_available;
    const tide = tideData = withTideFreshness(tideData || {livello_attuale:null, updated_at:null, punti:[], estremi:[]});
    const hasLevel = Number.isFinite(tide.livello_attuale);
    const tideValue=document.getElementById('tide-curr');
    tideValue.replaceChildren(document.createTextNode(hasLevel ? String(tide.livello_attuale) : '—'));
    const unit=document.createElement('small');unit.textContent='cm';tideValue.append(unit);
    const category = tideCategory(tide.available ? tide.livello_attuale : null);
    const categoryNode = document.getElementById('tide-category');
    document.getElementById('tide-curr').dataset.level=category.css;
    document.getElementById('home-tide-check').textContent=tide.checked_at?'Controllo '+compactMeasureTime(tide.checked_at):'Controllo non disponibile';
    const categoryDot=document.createElement('i');categoryDot.className='tide-level-dot category-'+category.css;categoryDot.setAttribute('aria-hidden','true');
    categoryNode.replaceChildren(categoryDot,document.createTextNode(hasLevel&&!tide.available?'Ultima misura':category.label));
    categoryNode.className = `tide-val tide-category category-${category.css}`;
    const homeTide = document.getElementById('home-tide');
    homeTide.textContent = hasLevel ? Math.round(tide.livello_attuale) : '—';
    homeTide.dataset.level = category.css;
    homeTide.parentElement.dataset.level=category.css;
    const condition=document.getElementById('home-tide-condition');
    condition.innerHTML=`<i class="tide-level-dot category-${category.css}" aria-hidden="true"></i>${tide.available?category.label:hasLevel?'Ultima misura disponibile':'Misura non disponibile'}`;
    renderTideTrend(tide.available ? tide.trend : null);
    const labels = {fresh:'Aggiornato', delayed:'In ritardo', stale:'Non aggiornato', unavailable:'Indisponibile'};
    const status = document.getElementById('tide-source-state');
    status.dataset.state = tide.freshness;
    status.textContent = labels[tide.freshness];
    const observed = tide.updated_at ? formatTideTime(tide.updated_at) : 'non disponibile';
    document.getElementById('tide-updated').textContent = 'Rilevazione ' + observed;
    document.getElementById('home-tide-time').textContent = tide.updated_at ? 'Misura ' + compactMeasureTime(tide.updated_at) : 'Ora non disponibile';
    document.getElementById('home-tide-time').dateTime = tide.updated_at || '';
    document.getElementById('home-tide-time').title = 'Rilevazione '+observed;
    const homeState=document.getElementById('home-tide-state');homeState.textContent=labels[tide.freshness];homeState.dataset.state=tide.freshness;homeState.hidden=tide.freshness==='fresh';
    document.getElementById('tide-updated').dateTime = tide.updated_at || '';
    document.getElementById('tide-check-time').textContent = tide.checked_at ? `${tide.error ? 'Ultimo tentativo fonte' : 'Ultimo controllo fonte'} ${formatTideTime(tide.checked_at)}` : 'Controllo fonte in corso';
    document.getElementById('tide-forecast-time').textContent = tide.forecast_updated_at ? 'Bollettino ' + formatTideTime(tide.forecast_updated_at) : 'Bollettino non disponibile';
    const forecastNotice = tide.forecast_cached ? 'Previsione ufficiale archiviata.' : '';
    const restoreNotice=tide.restored ? tide.error ? 'Fonti temporaneamente indisponibili: dati archiviati. ' : 'Dati ripristinati dall’archivio; aggiornamento in corso. ' : '';
    document.getElementById('tide-message').textContent = !tide.available
      ? 'Dato attuale non disponibile: il transito non è determinabile.'
      : !tide.forecast_available
        ? 'Previsione non disponibile: il grafico mostra solo le misure registrate.'
        : tide.forecast_covered_until && new Date(tide.forecast_covered_until).getTime() < Date.now() + 18 * 60 * 60 * 1000
          ? `${forecastNotice} Previsione ufficiale disponibile fino alle ${new Date(tide.forecast_covered_until).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.`.trim()
          : forecastNotice;
    document.getElementById('tide-message').textContent=restoreNotice+document.getElementById('tide-message').textContent;
    if(tide.forecast_available&&tide.forecast_source==='cpsm-web'){
      const message=document.getElementById('tide-message');
      const source=document.createElement('a');source.href='https://www.comune.venezia.it/it/content/centro-previsioni-e-segnalazioni-maree-beta';source.target='_blank';source.rel='noopener noreferrer';source.textContent='Bollettino CPSM (riserva web)';
      const license=document.createElement('a');license.href='https://creativecommons.org/licenses/by-nc-sa/3.0/it/';license.target='_blank';license.rel='noopener noreferrer';license.textContent='CC BY-NC-SA 3.0 IT';message.append(' ',source,' · ',license,'.');
    }
    renderTideExtrema(tide.estremi || []);
    if(tide.forecast_available && tide.forecast_source==='actv') {
      const source=document.createElement('a');source.href=tide.forecast_source_url;source.target='_blank';source.rel='noopener noreferrer';source.textContent='Previsione ACTV (riserva)';
      document.getElementById('tide-message').append(' ',source,'.');
    }
    if(tide.consulted) {
      document.getElementById('home-tide-condition').textContent='ACTV · valore consultato';
      document.getElementById('home-tide-time').textContent='Consultato '+compactMeasureTime(tide.consulted_at);
      document.getElementById('home-tide-time').dateTime=tide.consulted_at;
      document.getElementById('home-tide-time').title='Ora della misura non fornita da ACTV';
      document.getElementById('tide-updated').textContent='Ora della misura non fornita da ACTV';
      document.getElementById('tide-category').textContent='ACTV · valore consultato';
      document.getElementById('tide-message').prepend('Valore ACTV consultato: non è una misura con orario verificabile e non determina i transiti. ');
    }
    if (redraw || previousAvailable !== tide.available || previousForecast !== tide.forecast_available) {
      renderTideSVG(tide.punti, selectedBoat());
      renderBoatSummary();
      renderTideTransitCards();
    }
}
async function loadTide() {
  if (tideRequest) return tideRequest;
  tideCheckedAt = Date.now();
  tideRequest = (async () => {
    try {
      const res = await fetch('/api/tide', {cache:'no-store', signal:AbortSignal.timeout(15_000)});
      if (!res.ok) throw new Error('Servizio marea HTTP ' + res.status);
      const tide = await res.json();
      if (!tide || !Array.isArray(tide.punti)) throw new Error('Formato dati marea non valido');
      // Ignore an older response even if it arrived after the newer one.
      tideData = mergeTideSnapshots(tideData, tide);
      paintTide();
    } catch (error) {
      paintTide();
      document.getElementById('tide-message').textContent = 'Collegamento interrotto. Ultimi dati conservati: controlla l’ora di rilevazione prima di usarli.';
      console.warn('Caricamento marea:', error.message);
    }
  })().finally(() => { tideRequest = null; });
  return tideRequest;
}
async function checkTide() {
  // Expire safety indications immediately, also on foreground/offline return.
  paintTide(false);
  if (tideCheckRequest) return tideCheckRequest;
  if (!tideData?.version) return loadTide();
  tideCheckedAt = Date.now();
  tideCheckRequest = (async () => {
    try {
      const response = await fetch('/api/tide/version', {cache:'no-store', signal:AbortSignal.timeout(15_000)});
      if (!response.ok) throw new Error('Servizio marea HTTP ' + response.status);
      const state = await response.json();
      if (state.version !== tideData.version) await loadTide();
      else { tideData.checked_at = state.checked_at; tideData.error = state.source_error ? 'Fonte non disponibile' : null; paintTide(false); }
    } catch {
      paintTide(false);
      document.getElementById('tide-message').textContent = 'Aggiornamento non raggiungibile. Verifica l’ora della misura.';
    }
  })().finally(() => { tideCheckRequest = null; });
  return tideCheckRequest;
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
  const concise={recesso:'Barriere in recesso',programmato:'Sollevamento programmato',sollevamento:'Sollevamento in corso',sollevata:'Barriere sollevate',abbassamento:'Abbassamento in corso'};
  const homeMose=document.getElementById('home-mose');
  homeMose.querySelector('svg')?.remove();
  homeMose.prepend(signalIcon({color:!valid?'gray':state.colore==='verde'?'green':state.colore==='rosso'?'red':'amber'},'MOSE: '+(valid?concise[state.stato]||title:'Stato non disponibile')));
  document.getElementById('home-mose-text').textContent = 'MOSE · '+(valid ? concise[state.stato] || title : state?.available ? 'Stato non aggiornato' : 'Stato non disponibile');
  const homeEvent=document.getElementById('home-mose-event');homeEvent.textContent=valid&&state.stato==='programmato'?plannedMoseEvent(state.evento).replace('Sollevamento previsto ',''):'';homeEvent.hidden=!homeEvent.textContent;
  document.getElementById('home-mose-updated').textContent=state?.letto?'Controllo '+compactMeasureTime(state.letto):'Ora del controllo non disponibile';
  document.getElementById('home-mose-updated').dateTime=state?.letto || '';
  document.getElementById('mose-title').textContent = valid ? concise[state.stato] || title : state?.available ? 'Stato non aggiornato' : 'Stato non disponibile';
  const event = document.getElementById('mose-event');
  event.textContent = valid && state.stato === 'programmato' ? plannedMoseEvent(state.evento).replace('Sollevamento previsto ','') : '';
  event.hidden = !event.textContent;
  const updated = document.getElementById('mose-updated');
  updated.textContent = state?.letto
    ? `${state.stale ? 'Ultima lettura, non recente' : 'Letto'} alle ${formatInstant(state.letto)}`
    : 'Lettura della fonte non disponibile';
  document.getElementById('mose-source-state').dataset.state = valid ? 'current' : state?.available ? 'partial' : 'unavailable';
  document.getElementById('mose-source-state').textContent = valid ? 'Aggiornato' : state?.available ? 'Non aggiornato' : 'Indisponibile';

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

async function loadMose(force=false) {
  if (moseInFlight || !force && Date.now() - moseLoadedAt < 4 * 60_000) return moseInFlight;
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
  const next=(Array.isArray(extrema)?extrema:[]).filter(point=>Date.parse(point.time)>Date.now()).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time))[0];
  const homePeak=document.getElementById('home-peak');
  homePeak.textContent=tideData.forecast_available&&next?`${next.tipo==='min'?'Minima':'Massima'} prevista · ${compactMeasureTime(next.time)} · ${Math.round(next.valore)} cm`:'Prossimo estremo non disponibile';
  if (!Array.isArray(extrema) || !extrema.length) {
    container.innerHTML = '<li class="muted">Estremi ufficiali non disponibili.</li>';
    return;
  }
  container.innerHTML = extrema.slice(0, 4).map(point => {
    const date = new Date(point.time);
    const kind = point.tipo === 'min' ? 'Minima' : 'Massima';
    const dayKey = value => value.toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
    const day = dayKey(date) === dayKey(new Date()) ? '' : `${date.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit' })} · `;
    const time = timeIT(date);
    return `<li class="tide-extremum"><span class="extremum-kind">${kind}</span><time datetime="${escapeHtml(date.toISOString())}">${escapeHtml(day + time)}</time><strong><i class="tide-level-dot category-${tideCategory(Number(point.valore)).css}" aria-hidden="true"></i>${escapeHtml(Math.round(point.valore))} cm</strong></li>`;
  }).join('');
}

function renderTideSVG(_points, boat = null) {
  renderTideChart(tideData, boat, moseState, {bridgeKey:graphBridge});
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

function transitBasis() {
  if (!tideData?.updated_at) return 'Rilevazione marea non disponibile · transiti non determinabili';
  return `Marea ${Math.round(tideData.livello_attuale)} cm · rilevazione ${formatTideTime(tideData.updated_at)}${tideData.available ? '' : ' · non aggiornata'}${tideData.forecast_available ? ` · bollettino ${formatTideTime(tideData.forecast_updated_at)}` : ' · previsione non disponibile'}`;
}
function renderTideTransitCards() {
  const container = document.getElementById('tide-transit-cards');
  const boat = selectedBoat();
  container.classList.toggle('is-empty', !boat);
  if (!boat) { container.textContent = 'Seleziona un’imbarcazione per vedere i transiti.'; return; }
  renderTransitTable(container,{boat,tide:tideData,basis:transitBasis(),onGraph:focusTideGraph});
}
let graphBridge = null;
function focusTideGraph(key) {
  graphBridge = key;
  if (document.querySelector('[data-view="marea"]').hidden) openView('marea');
  requestAnimationFrame(()=>{
    renderTideSVG(tideData?.punti || [],selectedBoat());
    const graph=document.getElementById('tide-chart-svg');
    graph.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    graph.focus({preventScroll:true});
  });
}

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
  list.innerHTML = matches.length ? matches.map(boat => `<button role="option" type="button" data-boat-id="${boat.id}" aria-selected="${Number(boat.id) === selectedBoatId}"><span>${favoriteBoatIds.has(Number(boat.id)) ? '<svg class="ic sm is-favorite" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg>' : ''}${escapeHtml(boat.nome)}</span><small>${boat.portata_passeggeri} passeggeri</small></button>`).join('')
    : `<p class="muted">${query ? 'Nessuna imbarcazione trovata.' : 'Nessuna preferita. Scrivi un nome per cercare.'}</p>`;
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  list.querySelectorAll('button').forEach(button => button.addEventListener('click', () => selectBoat(Number(button.dataset.boatId))));
}

function selectBoat(id) {
  const boat = boatRecords.find(item => Number(item.id) === id);
  if (!boat) return;
  selectedBoatId = id;
  graphBridge = null;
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

function loadSelectedReports() { document.querySelector('.fleet-reports-panel').hidden = true; }

function renderBoatSummary() {
  const boat = selectedBoat();
  const container = document.getElementById('boat-summary');
  if (!boat) {
    container.textContent = 'Seleziona un’imbarcazione per vedere il riepilogo.';
    return;
  }
  const isFavorite = favoriteBoatIds.has(Number(boat.id));
  container.innerHTML = `
    <div class="boat-summary-head"><div><h3>${escapeHtml(boat.nome)}</h3></div>
      <button id="btn-boat-favorite" class="btn btn-secondary btn-sm" type="button" aria-pressed="${isFavorite}"><svg class="ic sm ${isFavorite ? 'is-favorite' : ''}" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg>${isFavorite ? 'Preferita' : 'Preferiti'}</button></div>
    <dl class="boat-facts"><div class="boat-capacity"><dt>Portata passeggeri</dt><dd>${escapeHtml(boat.portata_passeggeri)}</dd></div><div><dt>Equipaggio</dt><dd>${boat.equipaggio == null ? 'Non indicato' : escapeHtml(boat.equipaggio)}</dd></div><div><dt>Targa</dt><dd>${boat.targa ? escapeHtml(boat.targa) : 'Non indicata'}</dd></div></dl>
    <div class="transit-comparison" id="boat-transit-comparison"></div>`;
  const facts=container.querySelector('.boat-facts');
  for(const attribute of boat.attributes || []) {
    if(attribute.value==null||attribute.value==='')continue;
    const group=document.createElement('div'),term=document.createElement('dt'),value=document.createElement('dd');
    term.textContent=attribute.label;
    value.textContent=(typeof attribute.value==='boolean' ? attribute.value?'Sì':'No' :
      attribute.type==='date' ? attribute.value.split('-').reverse().join('/') : String(attribute.value))+(attribute.unit?' '+attribute.unit:'');
    group.append(term,value);facts.append(group);
  }
  renderTransitTable(container.querySelector('#boat-transit-comparison'),{boat,tide:tideData,basis:transitBasis(),onGraph:focusTideGraph});
  if (!reportsReadOnly()) appendBoatDiscussion(container, boat.id);
  container.querySelector('#btn-boat-favorite').addEventListener('click', async event => {
    const wasFavorite = favoriteBoatIds.has(Number(boat.id));
    if (!await askConfirm(`${wasFavorite ? 'Rimuovere' : 'Aggiungere'} ${boat.nome} ${wasFavorite ? 'dalle' : 'alle'} preferite?`, wasFavorite ? 'Rimuovi' : 'Aggiungi')) return;
    const finish = beginAction(event.currentTarget, 'Salvataggio…'); if (!finish) return;
    try {
      const response = await fetch(`/api/favorites/${boat.id}`, { method: wasFavorite ? 'DELETE' : 'PUT' });
      if (!response.ok) throw new Error((await response.json()).error || 'Preferiti non aggiornati.');
      if (wasFavorite) favoriteBoatIds.delete(Number(boat.id)); else favoriteBoatIds.add(Number(boat.id));
      renderBoatSummary();
      if (!document.getElementById('vessel-suggestions').hidden) renderVesselSuggestions('vessel');
      if (!document.getElementById('tide-vessel-suggestions').hidden) renderVesselSuggestions('tide-vessel');
      renderFavorites();
      showNotice(`${boat.nome} ${wasFavorite ? 'rimossa dalle' : 'aggiunta alle'} preferite.`);
    } catch (error) { showNotice(error.message || 'Preferiti non aggiornati.', 'error'); }
    finally { finish(); }
  });
}

let discussionSummaryCache = null, discussionSummaryTime = 0;
async function appendBoatDiscussion(container, boatId) {
  const box = document.createElement('div'); box.className = 'boat-discussion-summary';
  box.textContent = 'Caricamento discussione…'; container.append(box);
  try {
    if (!discussionSummaryCache || Date.now() - discussionSummaryTime > 30000) {
      discussionSummaryCache = await discussionSummaryClient.get(currentUser?.id); discussionSummaryTime = Date.now();
    }
    if (!box.isConnected || reportsReadOnly()) return;
    const entry = discussionSummaryCache.find(item => Number(item.id) === Number(boatId));
    const count = Number(entry?.message_count || 0);
    const label = document.createElement('strong'); label.textContent = `${count} ${count === 1 ? 'messaggio' : 'messaggi'} nella discussione`;
    const link = document.createElement('button'); link.type = 'button'; link.className = 'btn btn-primary btn-sm'; link.textContent = 'Apri Discussione';
    link.addEventListener('click', () => { openDiscussion(boatId); showFleetTab('reports'); });
    box.replaceChildren(label, link);
  } catch { if (box.isConnected) box.textContent = 'Riepilogo discussione non disponibile.'; }
}

function chatMessageCard(message) {
  const card = document.createElement('article');
  card.className = 'report-item chat-message';
  const head = document.createElement('div'); head.className = 'report-head';
  const boat = document.createElement('strong'); boat.textContent = message.boat_name;
  const meta = document.createElement('span'); meta.className = 'muted';
  const qualification = { captain: 'Comandante', inspector: 'Ispettore', sailor: 'Marinaio' }[message.qualification] || 'Qualifica non indicata';
  meta.textContent = `${message.author} · ${qualification} · ${dateTimeIT(message.created_at)}`;
  const body = document.createElement('p'); body.className = 'chat-body'; body.textContent = message.body;
  head.append(boat, meta); card.append(head, body);
  if (currentUser?.role === 'admin') {
    const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'btn btn-secondary btn-sm';
    remove.textContent = 'Rimuovi messaggio';
    remove.addEventListener('click', async () => {
      if (!await askConfirm('Rimuovere questo messaggio dalla vista dei colleghi? La traccia resta nell’archivio.', 'Rimuovi')) return;
      const finish = beginAction(remove, 'Rimozione…'); if (!finish) return;
      try {
        const response = await fetch(`/api/chat/messages/${message.id}`, { method: 'DELETE' });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error);
        card.remove(); document.dispatchEvent(new Event('discussionchange')); showNotice('Messaggio rimosso.');
      } catch (error) { showNotice(error.message || 'Rimozione non riuscita.', 'error'); }
      finally { finish(); }
    });
    card.append(remove);
  }
  return card;
}

async function loadReports(boatId) {
  if (reportsReadOnly()) return;
  const response = await fetch(`/api/chat/messages?boat_id=${encodeURIComponent(boatId)}`, { cache: 'no-store' });
  if (!response.ok) throw new Error('Messaggi non disponibili.');
  const { items } = await response.json();
  if (Number(currentBoatId) !== Number(boatId)) return;
  const host = document.getElementById('reports-list'); host.replaceChildren();
  if (!items.length) host.textContent = 'Nessun messaggio per questa imbarcazione.';
  for (const item of items) host.append(chatMessageCard(item));
}

async function loadAllReports() { await activateDiscussion(); syncReportProtection(); }

function filterChatCards() {
  const query = document.getElementById('all-reports-query').value.trim().toLocaleLowerCase('it');
  const cards = [...document.querySelectorAll('#all-reports-list .chat-message')];
  let visible = 0;
  for (const card of cards) { card.hidden = Boolean(query) && !card.textContent.toLocaleLowerCase('it').includes(query); if (!card.hidden) visible++; }
  document.getElementById('all-reports-count').textContent = `${visible} ${visible === 1 ? 'messaggio visualizzato' : 'messaggi visualizzati'}${query ? ' tra quelli caricati' : ''}`;
}

function openChatComposer() { openDiscussion(currentBoatId); showFleetTab('reports'); }

document.getElementById('btn-new-report').addEventListener('click', openChatComposer);
document.getElementById('form-create-report').addEventListener('submit', async event => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type="submit"]');
  const boatId = document.getElementById('rep-boat-id').value;
  const body = document.getElementById('rep-dettaglio').value.trim();
  if (!await askConfirm(`Pubblicare il messaggio per ${document.getElementById('rep-boat-id').selectedOptions[0].textContent}? Sarà visibile ai colleghi autorizzati.`, 'Pubblica')) return;
  const finish = beginAction(button, 'Pubblicazione…'); if (!finish) return;
  try {
    const response = await fetch('/api/chat/messages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ boat_id: boatId, body }) });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error);
    document.getElementById('modal-new-report').hidden = true;
    if (Number(currentBoatId) === Number(boatId)) await loadReports(boatId);
    await loadAllReports();
    showNotice('Messaggio pubblicato.');
  } catch (error) { showNotice(error.message || 'Pubblicazione non riuscita.', 'error'); }
  finally { finish(); }
});

async function loadUser({ announce = true } = {}) {
  const res = await fetch('/api/auth/me', { cache: 'no-store' });
  if (!res.ok) { location.href = '/login.html'; return; }
  const u = await res.json();
  currentUser = u;
  setDiscussionUser(u);
  setDiscussionBadgeUser(u);
  renderBoatSummary();
  syncReportProtection();
  if (announce) {
    showReminder('access');
  }
  setAssignmentRole(u.role);
  document.getElementById('btn-admin').hidden = u.role !== 'admin';
  document.getElementById('fleet-tab-reports').hidden = reportsReadOnly();
  document.querySelector('.fleet-reports-panel').hidden = true;
  if (reportsReadOnly()) showFleetTab('vessel');
  document.getElementById('btn-new-report').hidden = reportsReadOnly();
  document.getElementById('btn-global-new-report').hidden = reportsReadOnly();
  if (u.role === 'admin' && announce) loadAdminUsers();
  if (currentBoatId) loadSelectedReports();
  if (!document.getElementById('fleet-reports').hidden) loadAllReports();
  document.getElementById('prof-mat').textContent = u.matricola;
  document.getElementById('prof-nome').textContent = u.nome;
  document.getElementById('prof-cog').textContent = u.cognome;
}

// Conserva le bozze delle altre righe e scarta le risposte ormai superate.
let adminLoadRequest = 0, adminMutationPending = false;
const adminDrafts = new Map();
async function loadAdminUsers() {
  const request = ++adminLoadRequest;
  try {
    const response = await fetch('/api/admin/users', { cache: 'no-store' });
    if (!response.ok) throw new Error('Elenco utenti non disponibile.');
    const users = await response.json();
    if (request !== adminLoadRequest) return false;
    adminUsers = users;
    document.getElementById('admin-tab-count').textContent=users.filter(isPendingUser).length;
    const pending = users.filter(user => user.active && user.verified && !user.approved_at).length;
    const badge = document.getElementById('admin-pending-count');
    badge.hidden = pending === 0; badge.textContent = pending;
    document.getElementById('btn-admin').setAttribute('aria-label', pending ? `Gestione utenti: ${pending} in attesa di approvazione` : 'Gestione utenti');
    if (!adminMutationPending) renderAdminUsers();
    return true;
  } catch (error) {
    if (request === adminLoadRequest) document.getElementById('admin-status').textContent = error.message;
    return false;
  }
}

async function loadAdminUsage() {
  const host = document.getElementById('admin-usage');
  try {
    const response = await fetch('/api/admin/usage', { cache: 'no-store' });
    if (!response.ok) throw new Error('Misura non disponibile');
    const data = await response.json();
    host.textContent = `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(data.responseBytes / 1048576)} MB in ${data.requests} risposte, dal ${formatInstant(data.startedAt)}. Misura parziale: confronta il consumo mensile in Render.`;
  } catch { host.textContent = 'Traffico non disponibile.'; }
}

const isPendingUser = user => Boolean(user.active && user.verified && !user.approved_at);
let adminTab = 'users';
function selectAdminTab(tab) {
  if(adminMutationPending)return;
  adminTab=tab;
  document.querySelectorAll('[data-admin-tab]').forEach(button=>{
    const active=button.dataset.adminTab===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
  });
  document.getElementById('admin-show-inactive').closest('label').hidden=tab==='pending';
  document.getElementById('admin-users').setAttribute('aria-labelledby',`admin-tab-${tab}`);
  renderAdminUsers();
}
function renderAdminUsers() {
  if (adminMutationPending) return;
  const query = document.getElementById('admin-search').value.trim().toLocaleLowerCase('it');
  const showInactive = document.getElementById('admin-show-inactive').checked;
  const users = adminUsers.map(user => ({ ...user, ...adminDrafts.get(String(user.id)) })).filter(user => (adminTab === 'pending' ? isPendingUser(user) : !isPendingUser(user) && (showInactive || user.active)) && [user.nome, user.cognome, user.matricola, user.email, user.group_name]
    .some(value => String(value || '').toLocaleLowerCase('it').includes(query)));
  document.getElementById('admin-count').textContent = users.length ? `${users.length} ${adminTab === 'pending' ? users.length===1?'richiesta da approvare':'richieste da approvare' : users.length===1?'utente visualizzato':'utenti visualizzati'}` : adminTab === 'pending' ? 'Nessuna richiesta in attesa di approvazione.' : 'Nessun utente corrisponde alla ricerca.';
  const list = document.getElementById('admin-users');
  list.innerHTML = users.map(user => `<article class="admin-user" data-user-id="${user.id}">
    <div><strong>${escapeHtml(user.nome)} ${escapeHtml(user.cognome)}</strong><small>Matricola ${escapeHtml(user.matricola)} · ${escapeHtml(user.email)} · ${!user.active ? 'Disattivato' : !user.approved_at ? 'In attesa di approvazione' : 'Attivo'}</small></div>
    <label>Gruppo<input data-field="group" data-id="${user.id}" value="${escapeHtml(user.group_name)}" maxlength="50"></label>
    <label>Qualifica<select data-field="professional_role" data-id="${user.id}"><option value="sailor" ${user.professional_role === 'sailor' ? 'selected' : ''}>Marinaio</option><option value="captain" ${user.professional_role === 'captain' ? 'selected' : ''}>Comandante</option><option value="inspector" ${user.professional_role === 'inspector' ? 'selected' : ''}>Ispettore</option></select></label>
    <label>Accesso<select data-field="role" data-id="${user.id}"><option value="member" ${user.role === 'member' ? 'selected' : ''}>Utente</option><option value="admin" ${user.role === 'admin' ? 'selected' : ''}>Amministratore</option></select></label>
    <div class="admin-user-actions">${user.active && user.verified && !user.approved_at ? `<button class="btn btn-primary btn-sm" data-action="approve" data-id="${user.id}" type="button">Approva accesso</button>` : `<button class="btn btn-primary btn-sm" data-action="save" data-id="${user.id}" type="button">Salva</button>`}${user.id !== currentUser?.id ? `<button class="btn btn-secondary btn-sm" data-action="reset" data-id="${user.id}" type="button">Reset account</button><button class="btn btn-secondary btn-sm" data-action="delete" data-id="${user.id}" type="button">Elimina se senza cronologia</button>` : ''}</div>
  </article>`).join('');
  list.querySelectorAll('[data-field]').forEach(control => control.addEventListener('input', () => {
    const id = control.dataset.id, field = control.dataset.field === 'group' ? 'group_name' : control.dataset.field;
    adminDrafts.set(id, { ...adminDrafts.get(id), [field]: control.value });
  }));
  list.querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', async () => {
    if (adminMutationPending) return;
    adminMutationPending = true;
    const id = button.dataset.id;
    const action = button.dataset.action;
    const status = document.getElementById('admin-status');
    const role = list.querySelector(`[data-field="role"][data-id="${id}"]`).value;
    const professional_role = list.querySelector(`[data-field="professional_role"][data-id="${id}"]`).value;
    const group_name = list.querySelector(`[data-field="group"][data-id="${id}"]`).value.trim();
    const qualification = { sailor: 'Marinaio', captain: 'Comandante', inspector: 'Ispettore' }[professional_role];
    const message = action === 'approve' ? `Approvare l’accesso a questo account come ${qualification}?` : action === 'save' ? 'Salvare qualifica, accesso e gruppo di questo account?' : action === 'reset' ? 'Disattivare questo account? Potrà registrarsi di nuovo con la stessa matricola ed email.' : 'Eliminare questo account solo se privo di cronologia?';
    const success = { save: 'Modifiche utente salvate.', approve: 'Accesso approvato.', reset: 'Account disattivato.', delete: 'Account eliminato.' }[action];
    let finish;
    try {
      if (!await askConfirm(message, action === 'approve' ? 'Approva' : action === 'save' ? 'Salva' : action === 'reset' ? 'Disattiva' : 'Elimina')) return;
      finish = beginAction(button, action === 'delete' ? 'Eliminazione…' : action === 'reset' ? 'Disattivazione…' : 'Salvataggio…', [...list.querySelectorAll('button,input,select'), document.getElementById('admin-search'), document.getElementById('admin-show-inactive')]);
      if (!finish) return;
      status.textContent = 'Operazione in corso…';
      const result = await fetch(`/api/admin/users/${id}${action === 'reset' ? '/reset' : action === 'approve' ? '/approve' : ''}`, {
        method: action === 'save' ? 'PATCH' : action === 'reset' || action === 'approve' ? 'POST' : 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: ['save', 'approve'].includes(action) ? JSON.stringify({ role, professional_role, group_name }) : undefined
      });
      const data = await result.json().catch(() => ({}));
      if (!result.ok) throw new Error(data.error || 'Operazione non riuscita.');
      adminDrafts.delete(id);
      // Esito immediato anche se il successivo aggiornamento di rete fallisce.
      if (action === 'delete') adminUsers = adminUsers.filter(user => String(user.id) !== id);
      else adminUsers = adminUsers.map(user => String(user.id) !== id ? user : action === 'reset'
        ? { ...user, active: 0, verified: 0, approved_at: null, role: 'member' }
        : { ...user, role, professional_role, group_name, ...(action === 'approve' ? { approved_at: new Date().toISOString() } : {}) });
      const refreshed = await loadAdminUsers();
      if (Number(id) === currentUser?.id) await loadUser({ announce: false }).catch(() => {});
      status.textContent = success + (refreshed ? ' Elenco aggiornato.' : ' Sincronizzazione dell’elenco temporaneamente non disponibile.');
      showNotice(status.textContent, refreshed ? 'success' : 'warning');
    } catch (error) {
      status.textContent = error.message || 'Connessione non disponibile. Riprova.';
      showNotice(status.textContent, 'error');
    } finally { adminMutationPending = false; finish?.(); renderAdminUsers(); }
  }));
}

document.getElementById('btn-req-otp-prof').addEventListener('click', async event => {
  const finish = beginAction(event.currentTarget, 'Invio codice…'); if (!finish) return;
  try {
    const response = await fetch('/api/auth/request-update-otp', { method: 'POST' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Invio del codice non riuscito.');
    document.getElementById('otp-sec-wrap').hidden = false;
    document.getElementById('prof-otp').focus();
    showNotice('Codice OTP di sicurezza inviato via email.');
  } catch (error) { showNotice(error.message, 'error'); }
  finally { finish(); }
});

document.getElementById('form-update-profile').addEventListener('submit', async (e) => {
  e.preventDefault();
  const form = e.currentTarget, button = form.querySelector('[type="submit"]');
  if (button.disabled) return;
  const newEmail = document.getElementById('prof-email').value;
  const newPassword = document.getElementById('prof-pass').value;
  const otp = document.getElementById('prof-otp').value;
  if (!await askConfirm('Salvare la modifica di email o password dopo la verifica del codice?', 'Salva profilo')) return;
  const finish = beginAction(button, 'Salvataggio…', form.querySelectorAll('input,button')); if (!finish) return;
  try {
    const res = await fetch('/api/auth/update-profile', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ otp, newEmail, newPassword })
    });
    const result = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(result.error || 'Profilo non aggiornato. Verifica il codice OTP.');
    form.reset(); document.getElementById('otp-sec-wrap').hidden = true;
    await loadUser({ announce: false }).catch(() => {});
    if (currentUser?.role === 'admin') await loadAdminUsers();
    showNotice('Profilo aggiornato con successo.');
    document.getElementById('modal-profile').hidden = true;
  } catch (error) { showNotice(error.message || 'Profilo non aggiornato. Riprova.', 'error'); }
  finally { finish(); }
});
