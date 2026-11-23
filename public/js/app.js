import { renderTideChart } from './tide-chart.js';
import { loadVisibility } from './visibility.js';
import { moseEventTime } from './mose-event.js';
import { evaluateTransit } from './transit.js';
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
import { initNotifications, setNotificationUser, refreshNotifications, unregisterPushDeviceForLogout } from './notifications-ui.js';

function syncReportProtection() {
  deactivateReportWatermarks();
  if (reportsReadOnly() || document.querySelector('[data-view="flotta"]').hidden) return;
  const roots = [document.getElementById('fleet-reports')].filter(root => !root.hidden);
  if (roots.length) activateReportWatermarks(roots).catch(() => showNotice('Filigrana non disponibile. Esci e riapri Segnalazioni.', 'error'));
}

document.addEventListener('DOMContentLoaded', () => {
  initContentGuard();
  initPrivacy();
  initReminders();
  initNotifications({onNavigate:async item=>{
    if(item.event_type==='registration'){
      document.getElementById('btn-admin')?.click();
    }else if(item.event_type==='machine'){
      openView('orari');
      document.getElementById('schedule-tab-assignments')?.click();
    }else if(['chat','reply'].includes(item.event_type)){
      openView('flotta');
      await showFleetTab('reports');
      if(item.boat_id&&!document.getElementById('fleet-reports').hidden){
        openDiscussion(item.boat_id);
      }
    }
  }});

  // La barra espone soltanto le azioni frequenti; le altre sono in un
  // menu leggero che usa gli stessi pulsanti e relativi handler esistenti.
  const accountMenu=document.getElementById('account-menu');
  const accountTrigger=document.getElementById('btn-account-menu');
  const setAccountMenu=(open,focusTrigger=false)=>{
    accountMenu.hidden=!open;
    accountTrigger.setAttribute('aria-expanded',String(open));
    accountTrigger.setAttribute('aria-label',open?'Chiudi menu e impostazioni':'Apri menu e impostazioni');
    if(focusTrigger)accountTrigger.focus();
  };
  accountTrigger.addEventListener('click',()=>{
    setAccountMenu(accountMenu.hidden);
    if(!accountMenu.hidden)accountMenu.querySelector('button:not([hidden])')?.focus();
  });
  accountMenu.addEventListener('click',event=>{
    const clicked=event.target.closest('button');
    if(!clicked)return;
    setAccountMenu(false);
    // Mai lasciare il focus su un elemento che ora è nascosto.
    if(clicked.id==='btn-profile')document.querySelector('.modal-close-prof')?.focus();
    else if(clicked.id==='btn-theme'||clicked.id==='btn-logout')accountTrigger.focus();
  });
  document.addEventListener('pointerdown',event=>{
    if(!accountMenu.hidden && !event.target.closest('#account-menu, #btn-account-menu'))
      setAccountMenu(false);
  });
  document.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&!accountMenu.hidden){
      event.stopPropagation();setAccountMenu(false,true);
    }
  });
  document.getElementById('btn-home').addEventListener('click',()=>{
    setAccountMenu(false);goHome();
  });
  document.querySelectorAll('[data-quick-action]').forEach(button=>{
    button.addEventListener('click',async()=>{
      const action=button.dataset.quickAction;
      if(action==='boat'){
        openView('flotta');
        await showFleetTab('vessel',true);
      }else if(action==='discussion'){
        if(reportsReadOnly())return;
        openView('flotta');
        await showFleetTab('reports');
        if(!document.getElementById('fleet-reports').hidden)
          document.getElementById('all-reports-query').focus();
      }else if(action==='machine'){
        openView('orari');
        document.getElementById('schedule-tab-assignments').click();
        document.getElementById('machine-service-date').focus();
      }else if(action==='notification-settings'){
        document.getElementById('btn-notifications').click();
        document.getElementById('notifications-settings').open=true;
      }
    });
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
  loadVisibility();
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
    if (!view || view === 'visibilita') loadVisibility();
    if (Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
    if ((!view || view === 'flotta') && Date.now() - reportSummaryLoadedAt > 2 * 60_000) loadReportSummary();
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
    loadMose();
    if (!view || view === 'visibilita') loadVisibility();
    if (Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
    loadReportSummary();
    loadHomeShifts();
    if (!document.getElementById('fleet-reports').hidden && !document.querySelector('[data-view="flotta"]').hidden) loadAllReports();
    refreshScheduleIfNeeded();
    refreshTransitAlerts(view === 'orari');
    if (view === 'turni') refreshActiveShifts();
  });
  document.addEventListener('personalshiftschange', loadHomeShifts);
  document.addEventListener('notificationcounts',event=>{
    unreadByBoat=new Map((event.detail?.boatUnread||[]).map(item=>
      [Number(item.boat_id),Number(item.count)||0]));
    if(!document.getElementById('modal-favorites').hidden)renderFavorites();
  });
  document.addEventListener('discussionchange', () => {
    discussionSummaryCache = null; discussionSummaryTime = 0;
    loadReportSummary(); renderBoatSummary();
  });

  const modalNewReport = document.getElementById('modal-new-report');
  const modalProfile = document.getElementById('modal-profile');
  const modalAdmin = document.getElementById('modal-admin');
  const modalFavorites = document.getElementById('modal-favorites');


  document.querySelectorAll('.modal-close-rep, .modal-close-prof, .modal-close-admin, .modal-close-favorites').forEach(btn => {
    btn.addEventListener('click', () => {
      modalNewReport.hidden = true;
      modalProfile.hidden = true;
      modalAdmin.hidden = true;
      modalFavorites.hidden = true;
    });
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') document.querySelectorAll('.modal-overlay').forEach(modal => { modal.hidden = true; });
  });
  document.getElementById('btn-favorites').addEventListener('click', () => {
    renderFavorites();
    modalFavorites.hidden = false;
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    const finish = beginAction(document.getElementById('btn-logout'), 'Uscita…'); if (!finish) return;
    try {
      // Il dispositivo condiviso non deve ricevere più avvisi dell'account uscito.
      if(!await unregisterPushDeviceForLogout())throw Error('Non è stato possibile disattivare le notifiche push su questo dispositivo. Riprova per uscire in sicurezza.');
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
let unreadByBoat = new Map();
let boatRecords = [];
let selectedBoatId = null;
let tideData = null;
let currentUser = null;
const reportsReadOnly = () => !['captain', 'inspector'].includes(currentUser?.professional_role);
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

const views = new Set(['marea', 'flotta', 'orari', 'turni', 'visibilita']);
async function showView(name) {
  if(name==='turni' && !await ensurePrivacy('calendar')) { showView(null); return; }
  deactivateReportWatermarks();
  const active = views.has(name) ? name : null;
  document.getElementById('dashboard').hidden = Boolean(active);
  document.getElementById('quick-actions').hidden=Boolean(active);
  document.getElementById('view-toolbar').hidden = !active;
  const viewLabels={marea:'Marea',flotta:'Imbarcazioni',orari:'Orari e turni macchina',turni:'Turni personali',visibilita:'Meteo lagunare'};
  document.getElementById('view-title').textContent=active?viewLabels[active]:'';
  document.querySelectorAll('.app-view').forEach(panel => { panel.hidden = panel.dataset.view !== active; });
  if ((!active || active === 'marea' || active === 'flotta') && Date.now() - tideCheckedAt > 60_000) checkTide();
  if ((!active || active === 'marea') && Date.now() - moseLoadedAt > 4 * 60_000) loadMose();
  if ((!active || active === 'marea' || active === 'flotta') && Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
  if ((!active || active === 'flotta') && Date.now() - reportSummaryLoadedAt > 60_000) loadReportSummary();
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
function goHome(){
  const url=new URL(location.href);
  url.searchParams.delete('view');
  if(!url.searchParams.has('view') && !document.getElementById('dashboard').hidden)return;
  history.pushState({view:null},'',url);
  void showView(null);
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
    const restoreNotice=tide.restored ? tide.error ? 'Fonti temporaneamente indisponibili: dati archiviati. ' : 'Dati ripristinati dall’archivio; aggiornamento in corso. ' : '';
    document.getElementById('tide-message').textContent = !tide.available
      ? 'Dato attuale non disponibile: il transito non è determinabile.'
      : !tide.forecast_available
        ? 'Previsione non disponibile: il grafico mostra solo le misure registrate.'
        : tide.forecast_covered_until && new Date(tide.forecast_covered_until).getTime() < Date.now() + 18 * 60 * 60 * 1000
          ? `${forecastNotice} Previsione ufficiale disponibile fino alle ${new Date(tide.forecast_covered_until).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })}.`.trim()
          : forecastNotice;
    document.getElementById('tide-message').textContent=restoreNotice+document.getElementById('tide-message').textContent;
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
  container.innerHTML = favoriteBoats.length ? favoriteBoats.map(boat => {
    const unread=unreadByBoat.get(Number(boat.id))||0;
    const badge=unread ? `<span class="favorite-unread-count" aria-label="${unread} notifiche da leggere">${unread>99?'99+':unread}</span>` : '';
    return `<button class="favorite-choice" type="button" data-boat-id="${boat.id}" aria-label="Apri ${escapeHtml(boat.nome)}${unread ? ', '+unread+' notifiche da leggere' : ''}"><svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg><span>${escapeHtml(boat.nome)}</span>${badge}</button>`;
  }).join('')
    : '<p class="muted">Nessuna preferita. Apri una scheda imbarcazione e seleziona la stella.</p>';
  container.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
    selectBoat(Number(button.dataset.boatId));
    document.getElementById('modal-favorites').hidden = true;
    openView('flotta');
    void showFleetTab('vessel').then(()=>{
      document.getElementById('boat-summary')?.focus({preventScroll:true});
    });
  }));
}

function selectedBoat() {
  return boatRecords.find(boat => Number(boat.id) === selectedBoatId) || null;
}

function loadSelectedReports() { document.querySelector('.fleet-reports-panel').hidden = true; }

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
    <div class="boat-summary-head"><div><h3>${escapeHtml(boat.nome)}</h3></div>
      <button id="btn-boat-favorite" class="btn btn-secondary btn-sm" type="button" aria-pressed="${isFavorite}"><svg class="ic sm ${isFavorite ? 'is-favorite' : ''}" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg>${isFavorite ? 'Preferita' : 'Preferiti'}</button></div>
    <dl class="boat-facts"><div class="boat-capacity"><dt>Portata passeggeri</dt><dd>${escapeHtml(boat.portata_passeggeri)}</dd></div><div><dt>Equipaggio</dt><dd>${boat.equipaggio == null ? 'Non indicato' : escapeHtml(boat.equipaggio)}</dd></div><div><dt>Targa</dt><dd>${boat.targa ? escapeHtml(boat.targa) : 'Non indicata'}</dd></div></dl>
    <div class="boat-summary-grid">${thresholdCards}</div>`;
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
      const response = await fetch('/api/chat/boats', { cache:'no-store' });
      if (!response.ok) throw Error();
      discussionSummaryCache = await response.json(); discussionSummaryTime = Date.now();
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

async function loadReportSummary() {
  if (reportsReadOnly()) { document.getElementById('home-fleet-future').textContent = 'Messaggi riservati a comandanti e ispettori'; return; }
  reportSummaryLoadedAt = Date.now();
  try {
    const response = await fetch('/api/chat/summary', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    const data = await response.json();
    document.getElementById('home-fleet-future').textContent = `${data.total} messaggi · ultimo: ${data.latest ? `${data.latest.boat_name} · ${dateTimeIT(data.latest.created_at)}` : 'nessuno'}`;
  } catch { reportSummaryLoadedAt = 0; document.getElementById('home-fleet-future').textContent = 'Messaggi temporaneamente non disponibili'; }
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
    await Promise.all([loadAllReports(), loadReportSummary()]);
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
  setNotificationUser(u);
  renderBoatSummary();
  syncReportProtection();
  if (announce) {
    showReminder('access');
  }
  setAssignmentRole(u.role);
  document.getElementById('btn-admin').hidden = u.role !== 'admin';
  document.getElementById('fleet-tab-reports').hidden = reportsReadOnly();
  document.querySelector('[data-quick-action="discussion"]').hidden=reportsReadOnly();
  document.querySelector('.fleet-reports-panel').hidden = true;
  if (reportsReadOnly()) showFleetTab('vessel');
  document.getElementById('btn-new-report').hidden = reportsReadOnly();
  document.getElementById('btn-global-new-report').hidden = reportsReadOnly();
  if (u.role === 'admin' && announce) loadAdminUsers();
  loadReportSummary();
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
    host.textContent = `${new Intl.NumberFormat('it-IT', { maximumFractionDigits: 2 }).format(data.responseBytes / 1048576)} MB in ${data.requests} risposte, dal ${new Date(data.startedAt).toLocaleString('it-IT')}. Misura parziale: confronta il consumo mensile in Render.`;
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
