import {initFormValidation} from './form-validation-ui.js?v=1';
import {initPermissionPanel,openUserPermissions,closePermissionPanel} from './permissions-ui.js?v=4';
import {initCrewUI} from './crew-ui.js?v=5';
import {initDocuments,activateDocuments,deactivateDocuments,endDocumentSession,revealPublishedDocument} from './documents-ui.js?v=7';
import {initDetailDialogs,openDetailDialog,closeDetailDialog} from './detail-dialog.js?v=2';
import {initHeaderNavigation} from './header-navigation.js?v=2';
import {initNotifications,setNotificationUser,refreshNotifications} from './notifications-ui.js?v=73';
import {initCatalogReports,openCatalogReports,updateCatalogContributionAccess} from './shift-catalog-reports-ui.js?v=67';
import {initSwapActivity,setSwapActivityUser,clearSwapActivityNotice} from './shift-swap-activity.js?v=66';
import { formatInstant } from './date-format.js';
import { activateSwapView, deactivateSwapView, handleSwapBack, requestSwapHome, openNotificationProposal } from './shift-swaps-ui.js?v=94';
import {applyAccountTheme,fetchThemeAccount,saveAccountTheme} from './account-theme.js?v=60';
import { tideCategory } from './tide-category.js';
import { initUiPreferences,setPreferenceAccount } from './preferences-ui.js?v=62';
import { initDashboardLayout } from './dashboard-layout.js';
import { initExternalLinks } from './external-links.js';
import { renderTransitPassages } from './transit-table.js';
import { withTideFreshness, mergeTideSnapshots } from './tide-freshness.js';
import { initDisclosures } from './disclosures.js';
import { initDialogFocus } from './dialog-focus.js';
import { initAppUpdates } from './app-update.js';
import { renderTideChart } from './tide-chart.js?v=2';
import { loadVisibility } from './visibility.js?v=5';
import { moseEventTime } from './mose-event.js';
import { initSchedule, activateSchedule, deactivateSchedule, refreshScheduleIfNeeded,handleScheduleBack } from './schedule-ui.js?v=21';
import {setupChoicePicker,syncChoicePicker} from './choice-picker.js?v=7';
import { refreshTransitAlerts, setAssignmentRole, refreshAssignmentsIfNeeded } from './machine-assignments-ui.js?v=20';
import { activateShifts, refreshActiveShifts } from './shifts-ui.js?v=85';
import { askConfirm, showNotice, beginAction, withLoading } from './ui-feedback.js';
import { initOnboarding } from './onboarding.js?v=11';
import { activateReportWatermarks, deactivateReportWatermarks } from './report-watermark.js';
import { activateDiscussion, setDiscussionUser, openDiscussion } from './discussion.js?v=5';
import { initPrivacy, ensurePrivacy, openCrewPrivacy } from './privacy-ui.js?v=9';
import { initReminders, showReminder } from './reminders.js?v=2';
import { initContentGuard } from './content-guard.js';
import { discussionSummaryClient } from './discussion-summary.js';
import { initDiscussionBadges, setDiscussionBadgeUser, isBoatUnread, showUnreadDiscussions } from './discussion-badges.js?v=5';

function syncReportProtection() {
  deactivateReportWatermarks();
  if (reportsReadOnly() || document.querySelector('[data-view="flotta"]').hidden) return;
  const roots = [document.getElementById('fleet-reports')].filter(root => !root.hidden);
  if (roots.length) activateReportWatermarks(roots).catch(() => showNotice('Filigrana non disponibile. Esci e riapri Segnalazioni.', 'error'));
}

document.addEventListener('DOMContentLoaded', () => {
  initContentGuard();
  initDisclosures();initFormValidation();
  initDetailDialogs();
  document.querySelector('.legal-footer a')?.addEventListener('click',event=>{if(event.button||event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;event.preventDefault();const url=new URL(event.currentTarget.href);url.searchParams.set('return','app');history.replaceState({...history.state,aliLegalReturn:{view:new URL(location.href).searchParams.get('view'),interval:document.getElementById('tide-interval').value,scroll:window.scrollY}},'',location.href);location.assign(url);});
  initCrewUI();
  const enlarged=document.getElementById('tide-enlarge-dialog'),chart=document.getElementById('tide-chart-section'),zoomHost=document.getElementById('tide-enlarge-host');
  enlarged.addEventListener('detailopened',()=>{
    const zoom=chart.cloneNode(true);
    zoom.querySelectorAll('[data-detail-dialog],.tide-interval').forEach(node=>node.remove());
    for(const node of [zoom,...zoom.querySelectorAll('[id]')])if(node.id)node.id='zoom-'+node.id;
    for(const node of [zoom,...zoom.querySelectorAll('[aria-describedby],[aria-labelledby]')])for(const attr of ['aria-describedby','aria-labelledby'])if(node.hasAttribute(attr))node.setAttribute(attr,node.getAttribute(attr).split(/\s+/).map(id=>'zoom-'+id).join(' '));
    zoom.querySelector('svg[id="zoom-tide-chart-svg"]').replaceChildren();
    zoomHost.replaceChildren(zoom);
    renderTideSVG();
  });
  enlarged.addEventListener('detailclosed',()=>{zoomHost.replaceChildren();renderTideSVG();});
  setupChoicePicker('tide-interval');
  document.getElementById('tide-interval').addEventListener('change', renderTideSVG);
  document.getElementById('tide-open-operational').addEventListener('click', () => {
    closeDetailDialog({navigate:true});
    openView('orari');
    const tab = document.getElementById('schedule-tab-transit');
    tab.click(); tab.focus();
  });
  document.getElementById('schedule-check-vessel-transits').addEventListener('click', () => {
    openView('marea');
    const trigger = document.querySelector('[data-tide-dialog="tide-transit-dialog"]');
    trigger.focus(); trigger.click();
  });
  initDialogFocus();
  initCatalogReports();
  initPrivacy();
  initReminders();
  initDiscussionBadges();
  initSwapActivity();
  initNotifications(openNotificationTarget);
  initExternalLinks();
  syncHeaderNavigation=initHeaderNavigation();
  initDocuments({changeMode:async manage=>{if(manage&&!await ensurePrivacy('administrative'))return;await openView('documenti',null,manage);}});
  document.getElementById('home-cambi').addEventListener('click',()=>{
    if(['captain','sailor'].includes(currentUser?.professional_role))openView('cambi');
  });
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
    // Crew revocation removes only nominative visibility, not calendar data.
    // Keep the consultation dialog open; the server immediately excludes the user.
    if(event.detail.choice==='revoke' && event.detail.purpose!=='crew_calendar') {
      try { sessionStorage.setItem('intranet.privacy-notice', 'Revoca registrata. Dati rimossi dall’archivio attivo; verifica lo stato delle copie nella sezione Privacy.'); } catch { /* Storage non disponibile. */ }
      window.location.reload();
    }
  });
  initOnboarding({getAccount:()=>currentUser});
  initAppUpdates();

  const btnTheme = document.getElementById('btn-theme');
  btnTheme.addEventListener('click', async () => {
    if(!currentUser)return;
    const finish=beginAction(btnTheme);if(!finish)return;
    try{
      const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';
      const account=currentUser.id;++themeRevision;const saved=await saveAccountTheme(account,theme);
      if(currentUser?.id===account)applyAccountTheme(saved);
    }catch(error){showNotice(error.message,'error');}finally{finish();}
  });

  loadTide();
  loadMose();
  loadVisibility();
  loadBoats();
  loadUser();
  loadHomeShifts();
  refreshSession();
  initSchedule();
  document.getElementById('schedule-open-ordinances').addEventListener('click',async event=>{
    const button=event.currentTarget;if(button.disabled)return;button.disabled=true;
    try{if(await ensurePrivacy('operational'))location.assign('/ordinanze?from=orari');}
    finally{button.disabled=false;}
  });
  // La scheda aperta si aggiorna senza ricaricare la pagina. Le schede in
  // background sospendono il polling per contenere il traffico mensile.
  setInterval(() => {
    if (document.hidden) return;
    const view = [...document.querySelectorAll('.app-view')].find(panel => !panel.hidden)?.dataset.view || null;
    checkTide();
    loadVisibility();
    if (Date.now() - boatsLoadedAt > 5 * 60_000) loadBoats();
    if (!view && Date.now() - homeShiftsLoadedAt > 2 * 60_000) loadHomeShifts();
    refreshSession();
    void loadUser({announce:false}).catch(()=>{});
    if (!document.getElementById('fleet-reports').hidden && !document.querySelector('[data-view="flotta"]').hidden) loadAllReports();
    if (currentUser?.role === 'admin' && !document.getElementById('modal-admin').hidden) loadAdminUsers();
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
    void loadUser({announce:false}).catch(()=>{});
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
  window.addEventListener('pageshow', event => { if (event.persisted) { checkTide(); loadUser({announce:false}).catch(()=>{}); } });
  window.addEventListener('focus',()=>void refreshPersonalTheme());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshPersonalTheme();});
  window.addEventListener('online', () => { checkTide(); loadMose(true); loadVisibility(true); void refreshPersonalTheme(); });
  document.addEventListener('discussionboatselected',e=>{const id=Number(e.detail);if(id&&id!==selectedBoatId)selectBoat(id,{syncDiscussion:false});});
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
    if (event.key !== 'Escape' || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    const top = [...document.querySelectorAll('.modal-overlay:not([hidden])')].at(-1);
    // Managed confirmation/reminder dialogs must resolve their own promise.
    const close = top?.querySelector('.modal-close-rep,.modal-close-prof,.modal-close-admin,.modal-close-favorites');
    if (close) { event.preventDefault(); close.click(); }
  });
  document.getElementById('btn-favorites').addEventListener('click', () => {
    renderFavorites();
    modalFavorites.hidden = false;
  });

  document.getElementById('btn-logout').addEventListener('click', async () => {
    const finish = beginAction(document.getElementById('btn-logout'), 'Uscita…'); if (!finish) return;
    try {
      const response = await fetch('/api/auth/logout', { method: 'POST' });
      if (!response.ok) throw new Error('Uscita non riuscita. Riprova.');
      endDocumentSession();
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

  document.getElementById('home-discussion-unread-action').addEventListener('click',()=>void openUnreadDiscussion());
  document.querySelectorAll('[data-open-view]').forEach(button => button.addEventListener('click', async () => {
    // Choose the Home destination tab before asynchronous activation. Never
    // reset a tab the user has selected while data is loading.
    if(button.dataset.openView==='flotta')void showFleetTab('vessel');
    if(button.dataset.openView==='orari')document.getElementById('schedule-tab-transit').click();
    await openView(button.dataset.openView);
    if(button.hasAttribute('data-focus-mose')) requestAnimationFrame(()=>{const panel=document.getElementById('mose-panel');panel.scrollIntoView({block:'center'});panel.focus({preventScroll:true});});
  }));
  document.addEventListener('calendar-swap-start',e=>{if(['captain','sailor'].includes(currentUser?.professional_role)&&!document.querySelector('[data-view="turni"]').hidden)openView('cambi',e.detail);});
  document.getElementById('btn-back').addEventListener('click', () => {
    if(closeDetailDialog())return;
    if(handleScheduleBack())return;
    if(handleSwapBack())return;
    if (history.state?.view) return history.back();
    const url = new URL(location.href);
    url.searchParams.delete('view');url.searchParams.delete('richiesta');url.searchParams.delete('gestione');
    history.replaceState(null, '', url);
    showView(null);
  });
  document.getElementById('btn-home').addEventListener('click',async ()=>{
    if(closeDetailDialog())return;
    if(!await requestSwapHome())return;
    if(document.getElementById('dashboard').hidden){
      const url=new URL(location.href);url.searchParams.delete('view');url.searchParams.delete('richiesta');url.searchParams.delete('gestione');
      history.pushState({view:null},'',url);await showView(null);
      document.getElementById('home-customize')?.focus({preventScroll:true});
    }
  });
  window.addEventListener('popstate', () => showView(new URL(location.href).searchParams.get('view')));
  window.addEventListener('resize', () => {
    if (tideData && !document.querySelector('[data-view="marea"]').hidden) renderTideSVG();
  });
  const initialContext=history.state?.aliLegalReturn;
  if(initialContext?.view==='marea'&&['24','48','72'].includes(initialContext.interval)){document.getElementById('tide-interval').value=initialContext.interval;syncChoicePicker('tide-interval');}
  void showView(new URL(location.href).searchParams.get('view')).then(()=>{if(initialContext){const state={...history.state};delete state.aliLegalReturn;history.replaceState(state,'',location.href);requestAnimationFrame(()=>window.scrollTo({top:initialContext.scroll||0,behavior:'instant'}));}});
  document.getElementById('btn-admin').addEventListener('click', async () => { if(!await ensurePrivacy('administrative'))return; modalAdmin.hidden = false; await withLoading('Caricamento amministrazione…',async()=>{await Promise.all([loadAdminUsers(),loadAdminUsage()]); selectAdminTab(adminUsers.some(isPendingUser) ? 'pending' : adminAttempts.length ? 'verify' : 'users');}); });
  document.getElementById('admin-documents').addEventListener('click',async()=>{if(!await ensurePrivacy('administrative'))return;modalAdmin.hidden=true;await openView('documenti',null,true);});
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
    event.preventDefault();const tabs=['verify','pending','users'],index=tabs.indexOf(adminTab);selectAdminTab(event.key==='Home'?tabs[0]:event.key==='End'?tabs[2]:tabs[(index+(event.key==='ArrowRight'?1:2))%3]);
    document.querySelector(`[data-admin-tab="${adminTab}"]`).focus();
  });
  document.getElementById('admin-search').addEventListener('input', renderAdminUsers);
  document.getElementById('admin-show-inactive').addEventListener('change', renderAdminUsers);
  setupChoicePicker('rep-boat-id',{search:true});initAdminEditor();initPermissionPanel();initAssistedOtp();initRegistrationAttempts();initSeasonalRecovery();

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
let boatLoadRequest=0;
let boatRecords = [];
let selectedBoatId = null;
let tideData = null;
let currentUser = null,themeFlight=null,themeRevision=0;
function refreshPersonalTheme(){
 if(!currentUser||document.hidden||themeFlight||document.getElementById('btn-theme').disabled)return themeFlight;
 const id=currentUser.id,revision=themeRevision;
 themeFlight=fetchThemeAccount().then(u=>{if(currentUser?.id!==id||revision!==themeRevision)return;if(u.id!==id){location.reload();return;}if(!document.getElementById('btn-theme').disabled)applyAccountTheme(u.theme);}).catch(e=>{if(e.status===401)location.replace('/login.html');}).finally(()=>{themeFlight=null;});return themeFlight;
}
const reportsReadOnly = () => !currentUser?.discussion_access?.available;
async function openNotificationTarget(target){
 if(!currentUser||!target)throw Error('Elemento non disponibile.');
 if(target.kind==='notice'&&target.section==='crew-calendar'){if(!openCrewPrivacy())throw Error('Chiudi la finestra aperta e riprova.');return;}
 if(target.kind==='document'){
  if(!document.getElementById('swap-view').hidden&&!document.getElementById('swap-editor').hidden)throw Error('Completa o chiudi la richiesta aperta, poi riapri la notifica.');
  await openView('documenti');revealPublishedDocument(target.id);return;
 }
 if(target.kind==='swap'){
  if(!document.getElementById('swap-view').hidden&&!document.getElementById('swap-editor').hidden)throw Error('Completa o chiudi la richiesta aperta, poi riapri la notifica.');
  await withLoading('Apertura pratica di cambio…',async()=>{await openView('cambi');await openNotificationProposal(target.id);});return;
 }
 if(target.kind==='discussion'){
  if(reportsReadOnly())throw Error('Discussione non disponibile.');
  if(!await ensurePrivacy('discussion'))throw Error('Discussioni non attivate.');
  await openView('flotta');await showFleetTab('reports');const opened=await withLoading('Apertura discussione…',()=>openDiscussion(Number(target.id)));if(opened!==true)throw Error('Discussione non disponibile. Riprova.');return;
 }
 if(['registration','catalog'].includes(target.kind)){
  if(currentUser.role!=='admin'||!await ensurePrivacy('administrative'))throw Error('Area amministrativa non disponibile.');
  return withLoading(target.kind==='catalog'?'Caricamento segnalazione…':'Caricamento registrazione…',async()=>{
  if(target.kind==='catalog'){await openCatalogReports(Number(target.id));return;}
  if(!await loadAdminUsers())throw Error('Elenco utenti non disponibile.');
  document.getElementById('admin-search').value='';selectAdminTab('pending');loadAdminUsage();
  const row=[...document.querySelectorAll('#admin-users [data-user-id]')].find(n=>Number(n.dataset.userId)===target.id);
  if(!row)throw Error('Registrazione già gestita o non disponibile.');
  document.getElementById('modal-admin').hidden=false;
  row.tabIndex=-1;row.focus({preventScroll:true});row.scrollIntoView({block:'center'});return;
  });
 }
 throw Error('Elemento non disponibile.');
}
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
    if (!response.ok) {if(response.status===403&&request===homeShiftsRequest){homeShiftsLoadedAt=0;for(const id of ['home-shift-today','home-shift-tomorrow'])document.getElementById(id).textContent='Calendario non autorizzato.';return;}throw new Error(`Turni HTTP ${response.status}`);}
    const { items } = await response.json();
    if (request !== homeShiftsRequest || !Array.isArray(items)) return;
    for (const [date, id] of [[today, 'home-shift-today'], [tomorrow, 'home-shift-tomorrow']]) {
      const shifts = items.filter(item => item.shift_date === date);
      const label = shifts.length ? shifts.map(item => item.kind === 'work'
        ? (item.detail_available===false?item.code:`${item.code} · ${item.start_time}–${item.end_time}`) : item.code).join(' · ') : 'Nessun turno inserito';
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

const views = new Set(['marea', 'flotta', 'orari', 'turni', 'visibilita','cambi','documenti']);
let viewRevision=0,syncHeaderNavigation=()=>{};
async function showView(name,swapContext=null) {
  const revision=++viewRevision;
  if(name==='turni' && !await ensurePrivacy('calendar')) { if(revision===viewRevision){const url=new URL(location.href);url.searchParams.delete('view');url.searchParams.delete('richiesta');url.searchParams.delete('gestione');history.replaceState({view:null},'',url);showView(null);} return; }
  if(revision!==viewRevision)return;
  deactivateReportWatermarks();
  const active = views.has(name) ? name : null;
  if(active!=='cambi')deactivateSwapView();
  if(active!=='documenti')deactivateDocuments();
  document.getElementById('dashboard').hidden = Boolean(active);
  document.getElementById('view-toolbar').hidden = !active;
  document.getElementById('nav-section-actions').hidden=!active;
  syncHeaderNavigation();
  document.getElementById('view-title').textContent = active === 'visibilita' ? 'Meteo lagunare' : active==='cambi'?'Cambio turno':active==='turni'?'Calendario turni':active==='documenti'?'Documenti utili':active ? active[0].toLocaleUpperCase('it') + active.slice(1) : '';
  document.querySelectorAll('.app-view').forEach(panel => { panel.hidden = panel.dataset.view !== active; });
  // Reset only on navigation, never after a delayed data request: the user may
  // already be reading, scrolling or opening a choice in the new view.
  window.scrollTo({top:0,left:0,behavior:'instant'});
  if ((!active || active === 'marea' || active === 'flotta') && Date.now() - tideCheckedAt > 60_000) checkTide();
  if ((!active || active === 'marea') && Date.now() - moseLoadedAt > 4 * 60_000) loadMose();
  if ((!active || active === 'marea' || active === 'flotta') && Date.now() - boatsLoadedAt > 10 * 60_000) loadBoats();
  if (!active && Date.now() - homeShiftsLoadedAt > 60_000) loadHomeShifts();
  if (!active || active === 'visibilita') loadVisibility();
  if (active === 'orari') await withLoading('Caricamento orari…',()=>activateSchedule());
  else deactivateSchedule();
  if (active === 'marea' && tideData) requestAnimationFrame(renderTideSVG);
  if (active === 'flotta' && !document.getElementById('fleet-reports').hidden) loadAllReports();
  if (active === 'turni') await withLoading('Caricamento calendario…',()=>activateShifts(currentUser));
  if(active==='cambi'){clearSwapActivityNotice();await withLoading('Caricamento cambi…',()=>activateSwapView(new URL(location.href).searchParams.get('richiesta'),swapContext));}
  if(active==='documenti')await withLoading('Caricamento documenti…',()=>activateDocuments(new URL(location.href).searchParams.get('gestione')==='1'));
  if(revision===viewRevision)syncReportProtection();
}
function openView(name,swapContext=null,documentsManagement=false) {
  if (!views.has(name)) return;
  const url = new URL(location.href);
  url.searchParams.set('view', name);url.searchParams.delete('richiesta');url.searchParams.delete('gestione');
  if(name==='documenti'&&documentsManagement)url.searchParams.set('gestione','1');
  history.pushState({ view: name }, '', url);
  return showView(name,swapContext);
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
  if (name === 'vessel') await loadBoats();
  if (name === 'reports') { await withLoading('Caricamento discussioni…',async()=>{await loadAllReports();if(selectedBoatId)await openDiscussion(selectedBoatId);}); showChatGuidance(); }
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
    const icon = document.getElementById(containerId);
    icon.toggleAttribute('hidden', !trend);
    document.getElementById(textId).textContent = fullLabel;
    icon.querySelector('use').setAttribute('href', `/icons/sprite.svg#i-trend-${direction}`);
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
    tideValue.textContent = hasLevel ? String(tide.livello_attuale) : '—';
    const category = tideCategory(tide.available ? tide.livello_attuale : null);
    const categoryNode = document.getElementById('tide-category');
    tideValue.parentElement.dataset.level = category.css;
    const categoryDot=document.createElement('i');categoryDot.className='tide-level-dot category-'+category.css;categoryDot.setAttribute('aria-hidden','true');
    categoryNode.replaceChildren(categoryDot,document.createTextNode(hasLevel&&!tide.available?'Ultima misura':category.label));
    const homeTide = document.getElementById('home-tide');
    homeTide.textContent = hasLevel ? Math.round(tide.livello_attuale) : '—';
    homeTide.parentElement.dataset.level = category.css;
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
    document.getElementById('tide-check-time').textContent='Ultimo controllo della fonte · '+(tide.checked_at?formatTideTime(tide.checked_at):'non disponibile')+(tide.error?' · Fonte non raggiungibile':'');
    const bulletin = document.getElementById('tide-forecast-time');
    bulletin.textContent = tide.forecast_updated_at ? 'Bollettino ' + formatTideTime(tide.forecast_updated_at) : 'Bollettino non disponibile';
    bulletin.dateTime = tide.forecast_updated_at || '';
    const forecastNotice = tide.forecast_cached ? 'Previsione ufficiale archiviata.' : '';
    const restoreNotice=tide.restored ? tide.error ? 'Fonti temporaneamente indisponibili: dati archiviati. ' : 'Dati ripristinati dall’archivio; aggiornamento in corso. ' : '';
    document.getElementById('tide-message').textContent = !tide.available
      ? 'Dato attuale non disponibile: il transito non è determinabile.'
      : !tide.forecast_available
        ? 'Previsione non disponibile: il grafico mostra solo le misure registrate.'
        : forecastNotice;
    document.getElementById('tide-message').textContent=restoreNotice+document.getElementById('tide-message').textContent;
    if(tide.forecast_available&&tide.forecast_source==='cpsm-web'){
      const message=document.getElementById('tide-message');
      const source=document.createElement('a');source.href='https://www.comune.venezia.it/it/content/centro-previsioni-e-segnalazioni-maree-beta';source.target='_blank';source.rel='noopener noreferrer';source.textContent='Bollettino CPSM (riserva web)';
      const license=document.createElement('a');license.href='https://creativecommons.org/licenses/by-nc-sa/3.0/it/';license.target='_blank';license.rel='noopener noreferrer';license.textContent='CC BY-NC-SA 3.0 IT';message.append(' ',source,' · ',license,'.');
    }
    renderTideExtrema(tide.forecast_available ? tide.estremi || [] : []);
    if (redraw || previousAvailable !== tide.available || previousForecast !== tide.forecast_available) {
      renderTideSVG();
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
  const concise={recesso:'Barriere in recesso',programmato:'Sollevamento programmato',sollevamento:'Sollevamento in corso',sollevata:'Barriere sollevate',abbassamento:'Abbassamento in corso'};
  const title = valid ? concise[state.stato] || state.titolo : state?.available ? 'Stato non aggiornato' : 'Stato non disponibile';
  for (const id of ['home-mose-signal', 'mose-signal']) {
    document.getElementById(id).dataset.state = valid ? state.stato : '';
  }
  document.getElementById('home-mose-text').textContent = 'MOSE · '+title;
  document.getElementById('mose-title').textContent = title;
  const planned = valid && state.stato === 'programmato' ? plannedMoseEvent(state.evento).replace('Sollevamento previsto ','') : '';
  for (const id of ['home-mose-event', 'mose-event']) {
    const event = document.getElementById(id);
    event.textContent = planned;
    event.hidden = !planned;
  }

  const barriers = Array.isArray(state?.barriere) ? state.barriere : [];
  const listStatus = document.getElementById('mose-list-status');
  listStatus.hidden = valid && barriers.length > 0;
  listStatus.textContent = !barriers.length ? 'Dettagli delle barriere non disponibili.' : 'Ultimo stato disponibile, non aggiornato.';
  const groups = new Map();
  for (const barrier of barriers) {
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
      const signal = document.createElement('span'); signal.className = 'mose-signal'; signal.setAttribute('aria-hidden', 'true');
      signal.dataset.state = valid ? barrier.stato : '';
      signal.append(document.createElement('i'));
      const content = document.createElement('span');
      content.textContent = barrier.barriera.replace(/^Barriera di /i, '');
      const status = document.createElement('small'); status.textContent = MOSE_LABELS[barrier.stato] || barrier.testo || 'Non disponibile';
      content.append(status); row.append(signal, content); card.append(row);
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
      if (tideData && !document.querySelector('[data-view="marea"]').hidden) renderTideSVG();
    }).catch(() => {
      moseLoadedAt = 0;
      renderMose(moseState ? { ...moseState, stale: true } : { available: false });
      if (tideData && !document.querySelector('[data-view="marea"]').hidden) renderTideSVG();
    }).finally(() => { moseInFlight = null; });
  return moseInFlight;
}

function renderTideExtrema(extrema) {
  const container = document.getElementById('tide-extrema');
  const now = new Date();
  const future = (Array.isArray(extrema) ? extrema : []).filter(point => Date.parse(point.time) > +now && Number.isFinite(point.valore))
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  const [next] = future;
  const preview = next ? `${next.tipo === 'min' ? 'Minima' : 'Massima'} prevista · ${compactMeasureTime(next.time)} · ${Math.round(next.valore)} cm` : 'Prossimo estremo non disponibile';
  for (const id of ['home-peak', 'tide-next-extremum']) document.getElementById(id).textContent = preview;
  if (!future.length) {
    container.innerHTML = '<li class="muted">Estremi ufficiali non disponibili.</li>';
    return;
  }
  container.innerHTML = future.map(point => {
    const date = new Date(point.time);
    const kind = point.tipo === 'min' ? 'Minima' : 'Massima';
    const day = date.toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit' });
    const time = timeIT(date);
    return `<li class="tide-extremum"><span class="extremum-kind">${kind}</span><time datetime="${escapeHtml(date.toISOString())}"><span>${escapeHtml(day)}</span> <span>${escapeHtml(time)}</span></time><strong>${escapeHtml(Math.round(point.valore))} cm</strong><i class="tide-level-dot category-${tideCategory(point.valore).css}" aria-hidden="true"></i></li>`;
  }).join('');
}

function renderTideSVG() {
  const futureHours = Number(document.getElementById('tide-interval').value);
  renderTideChart(tideData, selectedBoat(), moseState, {bridgeKey:graphBridge, futureHours});
  if(document.getElementById('zoom-tide-chart-svg'))renderTideChart(tideData, selectedBoat(), moseState, {bridgeKey:graphBridge,futureHours,idPrefix:'zoom-'});
}

async function loadBoats() {
  const request=++boatLoadRequest;
  boatsLoadedAt = Date.now();
  try {
    const res = await fetch('/api/boats',{cache:'no-store'});
    if (!res.ok) throw new Error(`Imbarcazioni HTTP ${res.status}`);
    const boats = await res.json();
    const favoritesResponse = await fetch('/api/favorites');
    const favorites = favoritesResponse.ok ? await favoritesResponse.json() : [];
    if(request!==boatLoadRequest)return;
    favoriteBoatIds = new Set(favorites.map(item => Number(item.boat_id)));
    boatRecords = boats.sort((a, b) => Number(favoriteBoatIds.has(b.id)) - Number(favoriteBoatIds.has(a.id)) || a.nome.localeCompare(b.nome, 'it'));
    document.getElementById('home-fleet').textContent = `${boatRecords.length} imbarcazioni registrate`;
    if (selectedBoatId && !boatRecords.some(boat => Number(boat.id) === selectedBoatId)) {
      selectedBoatId=null;graphBridge=null;document.getElementById('vessel-query').value='';document.getElementById('tide-vessel-query').value='';
    }
    renderFavorites();
    renderTideSVG();
    if (!boatRecords.length) document.getElementById('boat-summary').textContent = 'Nessuna imbarcazione disponibile nel tuo perimetro.';
    renderBoatSummary();
    if (!document.getElementById('vessel-suggestions').hidden) renderVesselSuggestions('vessel');
    if (!document.getElementById('tide-vessel-suggestions').hidden) renderVesselSuggestions('tide-vessel');
    renderTideTransitCards();
    if (!document.querySelector('[data-view="flotta"]').hidden && !document.getElementById('fleet-vessel').hidden) loadSelectedReports();
  } catch (e) {
    if(request!==boatLoadRequest)return;
    boatsLoadedAt = 0;boatRecords=[];favoriteBoatIds.clear();selectedBoatId=null;graphBridge=null;
    closeVesselSuggestions();document.getElementById('vessel-query').value='';document.getElementById('tide-vessel-query').value='';
    document.getElementById('home-fleet').textContent='Imbarcazioni non disponibili';renderFavorites();renderTideSVG();renderTideTransitCards();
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
  document.getElementById('tide-transit-preview').textContent = boat ? `${boat.nome} · Adesso e prossime 2 ore` : 'Misura attuale e prossime 2 ore';
  container.classList.toggle('is-empty', !boat);
  if (!boat) { container.textContent = 'Seleziona un’imbarcazione per vedere i transiti.'; return; }
  if(boat.detail_available===false){container.textContent='Dettaglio e soglie della barca non autorizzati.';return;}
  renderTransitPassages(container,{boat,tide:tideData,basis:transitBasis(),onGraph:key=>{
    document.getElementById('tide-transit-dialog').close();
    focusTideGraph(key);
  }});
}
let graphBridge = null;
function focusTideGraph(key) {
  graphBridge = key;
  if (document.querySelector('[data-view="marea"]').hidden) openView('marea');
  requestAnimationFrame(()=>{
    renderTideSVG();
    const graph=document.getElementById('tide-chart-svg');
    graph.scrollIntoView({block:'center',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'});
    graph.focus({preventScroll:true});
  });
}

function closeVesselSuggestions() {
  for (const key of ['vessel', 'tide-vessel']) {
    document.getElementById(`${key}-suggestions`).hidden = true;
    document.getElementById(`${key}-query`).setAttribute('aria-expanded', 'false');
    document.getElementById(`${key}-query-trigger`).setAttribute('aria-expanded','false');
  }
}

function bindVesselSearch(input, list) {
  const key = input.id === 'vessel-query' ? 'vessel' : 'tide-vessel';
  const trigger=document.getElementById(input.id+'-trigger');
  trigger.addEventListener('click',()=>{if(list.hidden){renderVesselSuggestions(key);list.querySelector('button')?.focus({preventScroll:true});}else closeVesselSuggestions();});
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
  list.innerHTML = matches.length ? matches.map(boat => `<button role="option" type="button" data-boat-id="${boat.id}" aria-selected="${Number(boat.id) === selectedBoatId}"><span>${favoriteBoatIds.has(Number(boat.id)) ? '<svg class="ic sm is-favorite" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg>' : ''}${escapeHtml(boat.nome)}</span>${boat.detail_available===false?'<small>Solo elenco</small>':`<small>${boat.portata_passeggeri} passeggeri</small>`}</button>`).join('')
    : `<p class="muted">${query ? 'Nessuna imbarcazione trovata.' : 'Nessuna preferita. Scrivi un nome per cercare.'}</p>`;
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  document.getElementById(input.id+'-trigger').setAttribute('aria-expanded','true');
  list.querySelectorAll('button').forEach(button => button.addEventListener('click', () => selectBoat(Number(button.dataset.boatId))));
}

function selectBoat(id,{syncDiscussion=true}={}) {
  const boat = boatRecords.find(item => Number(item.id) === id);
  if (!boat) return;
  selectedBoatId = id;
  graphBridge = null;
  document.getElementById('vessel-query').value = boat.nome;
  document.getElementById('tide-vessel-query').value = boat.nome;
  closeVesselSuggestions();
  renderBoatSummary();
  renderTideSVG();
  renderTideTransitCards();
  loadSelectedReports();
  if(syncDiscussion&&!document.getElementById('fleet-reports').hidden)void openDiscussion(id);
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
  if(boat.detail_available===false){container.replaceChildren();const title=document.createElement('h3');title.textContent=boat.nome;const msg=document.createElement('p');msg.textContent='Scheda imbarcazione non autorizzata.';container.append(title,msg);return;}
  const isFavorite = favoriteBoatIds.has(Number(boat.id));
  container.innerHTML = `
    <div class="boat-summary-head"><div><h3>${escapeHtml(boat.nome)}</h3></div>
      <button id="btn-boat-favorite" class="btn btn-secondary btn-sm" type="button" aria-pressed="${isFavorite}"><svg class="ic sm ${isFavorite ? 'is-favorite' : ''}" aria-hidden="true"><use href="/icons/sprite.svg#i-star"/></svg>${isFavorite ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti'}</button></div>
    <dl class="boat-facts"><div class="boat-capacity"><dt>Portata passeggeri</dt><dd>${escapeHtml(boat.portata_passeggeri)}</dd></div><div><dt>Equipaggio (dato scheda)</dt><dd>${boat.equipaggio == null ? 'Non indicato' : escapeHtml(boat.equipaggio)}</dd></div><div><dt>Targa</dt><dd>${boat.targa ? escapeHtml(boat.targa) : 'Non indicata'}</dd></div></dl>
    <section class="boat-transit-section" aria-labelledby="boat-transit-title"><h4 id="boat-transit-title">Transiti sotto i ponti</h4><div class="transit-comparison" id="boat-transit-comparison"></div></section>`;
  const facts=container.querySelector('.boat-facts');
  for(const attribute of boat.attributes || []) {
    if(attribute.value==null||attribute.value==='')continue;
    const group=document.createElement('div'),term=document.createElement('dt'),value=document.createElement('dd');
    term.textContent=attribute.label;
    value.textContent=(typeof attribute.value==='boolean' ? attribute.value?'Sì':'No' :
      attribute.type==='date' ? attribute.value.split('-').reverse().join('/') : String(attribute.value))+(attribute.unit?' '+attribute.unit:'');
    group.append(term,value);facts.append(group);
  }
  renderTransitPassages(container.querySelector('#boat-transit-comparison'),{boat,tide:tideData,basis:transitBasis(),onGraph:focusTideGraph,headingTag:'h5'});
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
    if(!entry){box.remove();return;}
    const count = Number(entry?.message_count || 0);
    const label = document.createElement('strong'); label.textContent = `${count} ${count === 1 ? 'messaggio' : 'messaggi'} nella discussione`;
    const link = document.createElement('button'); link.type = 'button'; link.className = 'btn btn-primary btn-sm'; link.textContent = 'Apri Discussione';
    link.addEventListener('click', () => { selectBoat(Number(boatId)); void showFleetTab('reports'); });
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
  if (currentUser?.discussion_access?.moderate) {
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
  if(!boatId){document.getElementById('rep-boat-id-trigger')?.focus();return;}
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
  if(currentUser&&currentUser.id!==u.id){location.reload();return;}
  const changed=currentUser&&currentUser.authorization_revision!==u.authorization_revision;
  currentUser = u;
  updateCatalogContributionAccess(u.catalog_report);
  

  if(u.role!=='admin'){closePermissionPanel();if(adminEdit)finishAdminEditor();document.getElementById('modal-admin').hidden=true;adminUsers=[];adminAttempts=[];if(adminEl('registration-attempt-dialog')?.open)closeDetailDialog({navigate:true});++adminLoadRequest;}
  setPreferenceAccount(u.id);
  applyAccountTheme(u.theme);
  const canUseSwaps=['captain','sailor'].includes(u.professional_role);
  document.getElementById('home-cambi').hidden=!canUseSwaps;
  setDiscussionUser(u);
  setDiscussionBadgeUser(u);
  setSwapActivityUser(u);
  setNotificationUser(u);
  renderBoatSummary();
  syncReportProtection();
  if (announce) {
    showReminder('access');
  }
  setAssignmentRole(u.role);
  if(changed){refreshAssignmentsIfNeeded(true);if(!document.querySelector('[data-view="turni"]').hidden)refreshActiveShifts(u);}
  document.getElementById('btn-admin').hidden = u.role !== 'admin';
  document.getElementById('fleet-tab-reports').hidden = reportsReadOnly();
  document.querySelector('.fleet-reports-panel').hidden = true;
  if (reportsReadOnly()) showFleetTab('vessel');
  document.getElementById('btn-new-report').hidden = !currentUser?.discussion_access?.write_available;
  document.getElementById('btn-global-new-report').hidden = !currentUser?.discussion_access?.write_available;
  if (u.role === 'admin' && announce && !document.getElementById('modal-admin').hidden) loadAdminUsers();
  if (currentBoatId) loadSelectedReports();
  if (!document.getElementById('fleet-reports').hidden) loadAllReports();
  document.getElementById('prof-mat').textContent = u.matricola;
  document.getElementById('prof-nome').textContent = u.nome;
  document.getElementById('prof-cog').textContent = u.cognome;
}

// Le bozze restano nella finestra, non alterano l’elenco. Le risposte obsolete non sostituiscono i dati di un altro account.
let adminAttempts=[],registrationAttempt=null,registrationConfirming=false;
let adminLoadRequest = 0, adminMutationPending = false, adminEdit=null, adminClosing=false;
const adminHistoryKey='aliAdminEdit';
const adminEl=id=>document.getElementById(id);
const qualificationNames={sailor:'Marinaio',captain:'Comandante',inspector:'Ispettore'};
async function loadAdminUsers() {
  const request = ++adminLoadRequest, accountId=currentUser?.id;
  try {
    const [response,attemptResponse]=await Promise.all(['/api/admin/users','/api/admin/registration-attempts'].map(url=>fetch(url,{cache:'no-store'})));
    if (!response.ok||!attemptResponse.ok) throw new Error('Elenco utenti o registrazioni non disponibile.');
    const [users,attempts]=await Promise.all([response.json(),attemptResponse.json()]);
    if (request !== adminLoadRequest||currentUser?.id!==accountId||currentUser?.role!=='admin') return false;
    adminUsers = users;adminAttempts=attempts;
    adminEl('admin-verify-count').textContent=attempts.length;

    document.getElementById('admin-tab-count').textContent=users.filter(isPendingUser).length;
    const pending = users.filter(user => user.active && user.verified && !user.approved_at).length;
    const badge = document.getElementById('admin-pending-count');
    badge.hidden = true; badge.textContent = pending;
    document.getElementById('btn-admin').setAttribute('aria-label', pending ? `Gestione utenti: ${pending} in attesa di approvazione` : 'Gestione utenti');
    if (!adminMutationPending&&!adminEdit&&!registrationAttempt&&!document.getElementById('permission-dialog').open) renderAdminUsers();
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
  if(adminMutationPending||registrationAttempt)return;
  adminTab=tab;
  document.querySelectorAll('[data-admin-tab]').forEach(button=>{
    const active=button.dataset.adminTab===tab;button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
  });
  document.getElementById('admin-show-inactive').closest('label').hidden=tab!=='users';
  document.getElementById('admin-users').setAttribute('aria-labelledby',`admin-tab-${tab}`);
  renderAdminUsers();
}
function renderAdminUsers() {
  if (adminMutationPending||adminEdit||registrationAttempt) return;
  const query = adminEl('admin-search').value.trim().toLocaleLowerCase('it');
  if(adminTab==='verify'){renderRegistrationAttempts(query);return;}
  const showInactive = adminEl('admin-show-inactive').checked;
  const users = adminUsers.filter(user => (adminTab === 'pending' ? isPendingUser(user) : !isPendingUser(user) && (showInactive || user.active)) && [user.nome, user.cognome, user.matricola, user.email, user.group_name].some(value => String(value || '').toLocaleLowerCase('it').includes(query)));
  adminEl('admin-count').textContent = users.length ? users.length+' '+(adminTab==='pending'?(users.length===1?'richiesta da approvare':'richieste da approvare'):(users.length===1?'utente visualizzato':'utenti visualizzati')) : adminTab==='pending'?'Nessuna richiesta in attesa di approvazione.':'Nessun utente corrisponde alla ricerca.';
  const list=adminEl('admin-users');
  list.innerHTML=users.map(user=>'<article class="admin-user" data-user-id="'+user.id+'"><div class="admin-user-identity"><strong>'+escapeHtml(user.nome)+' '+escapeHtml(user.cognome)+'</strong><small>Matricola '+escapeHtml(user.matricola)+'</small><small>'+escapeHtml(user.email)+'</small></div><div class="admin-user-actions"><button class="btn btn-secondary btn-sm admin-edit-open" data-id="'+user.id+'" type="button"><svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-edit"/></svg>Modifica account</button>'+(currentUser?.permission_management&&user.active&&user.approved_at?'<button class="btn btn-secondary btn-sm admin-permissions-open" data-id="'+user.id+'" type="button"><svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-lock"/></svg>Permessi</button>':'')+'</div><div class="admin-user-meta"><span><small>Qualifica</small>'+escapeHtml(qualificationNames[user.professional_role]||'Non definita')+'</span><span><small>Accesso</small>'+(user.role==='admin'?'Amministratore':'Utente')+'</span><span><small>Stato</small>'+(!user.active?'Disattivato':!user.approved_at?'In attesa di approvazione':'Attivo')+'</span>'+(user.group_name?'<span><small>Gruppo</small>'+escapeHtml(user.group_name)+'</span>':'')+'</div></article>').join('');
  for(const button of list.querySelectorAll('.admin-edit-open'))button.addEventListener('click',()=>openAdminEditor(button));
  for(const button of list.querySelectorAll('.admin-permissions-open'))button.addEventListener('click',()=>{const u=adminUsers.find(u=>String(u.id)===button.dataset.id);if(u)void openUserPermissions(u,button);});
}
function registrationAttemptState(a){
 if(a.issued_at&&a.expires_at&&Date.parse(a.expires_at)>Date.now())return 'Codice assistito emesso';
 if(!a.usable)return 'Richiesta scaduta o codice non più utilizzabile';
 return a.delivery==='unconfirmed'?'Invio email non confermato':a.delivery==='accepted'?'Invio accettato, verifica non completata':'Invio in attesa di conferma';
}
function renderRegistrationAttempts(query){
 const rows=adminAttempts.filter(a=>[a.nome,a.cognome,a.matricola,a.email].some(v=>String(v||'').toLocaleLowerCase('it').includes(query)));
 adminEl('admin-count').textContent=rows.length?rows.length+' '+(rows.length===1?'richiesta da verificare':'richieste da verificare'):'Nessuna registrazione incompleta.';
 const list=adminEl('admin-users');list.replaceChildren();
 for(const a of rows){
  const card=document.createElement('article');card.className='admin-user';card.dataset.registrationAttemptId=String(a.id);
  const identity=document.createElement('div');identity.className='admin-user-identity';
  const name=document.createElement('strong');name.textContent=a.nome+' '+a.cognome;identity.append(name);
  for(const label of ['Matricola '+a.matricola,a.email,registrationAttemptState(a),new Date(a.created_at).toLocaleString('it-IT',{timeZone:'Europe/Rome'})]){
   const small=document.createElement('small');small.textContent=label;identity.append(small);
  }
  const button=document.createElement('button');button.type='button';button.className='btn btn-secondary btn-sm admin-edit-open';
  button.innerHTML='<svg class="ic sm" aria-hidden="true"><use href="/icons/sprite.svg#i-edit"/></svg>Gestisci';
  button.addEventListener('click',()=>openRegistrationAttempt(a,button));card.append(identity,button);list.append(card);
 }
}
function openRegistrationAttempt(a,button){
 if(registrationAttempt||registrationConfirming||adminMutationPending||currentUser?.role!=='admin')return false;
 const d=adminEl('registration-attempt-dialog');registrationAttempt={id:a.id,email:a.email,button,accountId:currentUser.id};
 adminEl('registration-attempt-person').textContent=a.nome+' '+a.cognome+' · Matricola '+a.matricola;
 adminEl('registration-attempt-state').textContent=registrationAttemptState(a);
 adminEl('registration-attempt-email').value=a.email;adminEl('registration-attempt-email').readOnly=!a.usable;
 adminEl('registration-attempt-active').hidden=!a.usable;
 adminEl('registration-attempt-reference').value='';
 adminEl('registration-attempt-code').hidden=true;adminEl('registration-attempt-code').textContent='';
 adminEl('registration-attempt-status').textContent=a.usable?'':registrationAttemptState(a)==='Codice assistito emesso'?'Il collega può completare la verifica con il codice già emesso.':'Chiedi al collega di ripetere la registrazione. Il tentativo può essere eliminato.';
 if(!openDetailDialog(d,button)){registrationAttempt=null;return false;}
 adminEl('registration-attempt-title').focus();return true;
}
function initRegistrationAttempts(){
 const d=adminEl('registration-attempt-dialog'),email=adminEl('registration-attempt-email'),ref=adminEl('registration-attempt-reference'),status=adminEl('registration-attempt-status'),code=adminEl('registration-attempt-code');
 d.addEventListener('detailclosed',()=>{const old=registrationAttempt;registrationAttempt=null;ref.value='';code.textContent='';code.hidden=true;renderAdminUsers();if(!adminEl('modal-admin').hidden){(adminEl('admin-users').querySelector('[data-registration-attempt-id="'+old?.id+'"] button')||adminEl('admin-search')).focus({preventScroll:true});}});
 new MutationObserver(()=>{if(adminEl('modal-admin').hidden&&d.open)closeDetailDialog({navigate:true});}).observe(adminEl('modal-admin'),{attributes:true,attributeFilter:['hidden']});
 async function action(kind,button){
  const a=registrationAttempt;if(!a||registrationConfirming||currentUser?.role!=='admin')return;
  const reference=ref.value.trim().toUpperCase(),target=email.value.trim().toLowerCase();
  if(kind!=='delete'&&!/^[A-F0-9]{24}$/.test(reference)){status.textContent='Inserisci il riferimento completo.';ref.focus();return;}
  if(kind==='assist'&&target!==a.email.toLowerCase()){status.textContent='Salva prima la correzione email e reinvia il codice.';return;}
  if(kind==='resend'&&(!target||!email.checkValidity())){status.textContent='Inserisci un indirizzo email valido.';email.focus();email.reportValidity();return;}
  const message=kind==='delete'?'Eliminare questa richiesta incompleta? Il collega dovrà registrarsi nuovamente.':'Confermi di aver verificato personalmente l’identità del collega tramite un recapito già conosciuto e il riferimento della richiesta?';
  // Use the existing managed dialog history and the shared confirmation.
  registrationConfirming=true;
  let ok=false;
  try{
   await new Promise(resolve=>{d.addEventListener('detailclosed',resolve,{once:true});closeDetailDialog();});
   if(currentUser?.id!==a.accountId||currentUser?.role!=='admin'||adminEl('modal-admin').hidden)return;
   ok=await askConfirm(message,kind==='delete'?'Elimina':kind==='assist'?'Genera codice':'Reinvia codice');
  }finally{registrationConfirming=false;}
  if(currentUser?.id!==a.accountId||currentUser?.role!=='admin'||adminEl('modal-admin').hidden)return;
  const latest=adminAttempts.find(x=>x.id===a.id);if(!latest)return;
  const origin=adminEl('admin-users').querySelector('[data-registration-attempt-id="'+a.id+'"] button')||adminEl('admin-search');
  if(!openRegistrationAttempt(latest,origin))return;
  ref.value=reference;email.value=target;
  if(!ok)return;
  const active=registrationAttempt;
  const finish=beginAction(button,'Operazione in corso…',d.querySelectorAll('input,button'));if(!finish)return;
  try{
   let url='/api/admin/registration-attempts/'+a.id,method='DELETE',body;
   if(kind==='resend'){url+='/resend';method='POST';body={reference,email:target,confirmed:true};}
   if(kind==='assist'){url+='/assist';method='POST';body={reference,confirmed:true};}
   const r=await fetch(url,{method,headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
   const data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||'Operazione non riuscita.');
   await loadAdminUsers();
   if(registrationAttempt!==active||!d.open)return;
   if(kind==='delete'){closeDetailDialog();showNotice('Richiesta eliminata.');return;}
   if(kind==='assist'){code.textContent='Codice monouso: '+data.code+' · Valido 10 minuti. Comunicalo soltanto al collega verificato.';code.hidden=false;adminEl('registration-attempt-active').hidden=true;email.readOnly=true;}
   else{active.email=data.email;email.value=data.email;const updated=adminAttempts.find(x=>x.id===a.id);if(updated)adminEl('registration-attempt-state').textContent=registrationAttemptState(updated);status.textContent=data.delivered?'Invio accettato. Il collega può usare il nuovo codice.':'Invio email non confermato. Puoi utilizzare la verifica assistita.';}
  }catch(e){if(registrationAttempt===active)status.textContent=e.message;}finally{finish();}
 }
 for(const kind of ['resend','assist','delete'])adminEl('registration-attempt-'+kind).addEventListener('click',e=>void action(kind,e.currentTarget));
}
function initSeasonalRecovery(){
 const tools=adminEl('admin-seasonal-tools'),status=adminEl('admin-seasonal-status'),button=adminEl('admin-seasonal-check'),file=adminEl('admin-seasonal-file'),pick=adminEl('admin-seasonal-pick'),filename=adminEl('admin-seasonal-filename'),preview=adminEl('admin-seasonal-preview'),result=adminEl('admin-seasonal-result'),summary=adminEl('admin-seasonal-summary'),importButton=adminEl('admin-seasonal-import'),cancel=adminEl('admin-seasonal-cancel'),modal=adminEl('modal-admin');
 const root='/api/admin/seasonal-recovery';
 let busy=false,enabled=false,staged=null,generation=0,poll=null;
 const paint=()=>{button.disabled=pick.disabled=!enabled||busy;preview.disabled=!enabled||busy||!file.files.length;importButton.disabled=!enabled||busy||!staged;};
 async function request(url,options){const r=await fetch(root+url,options),data=await r.json().catch(()=>({}));if(!r.ok)throw Error(data.error||'Operazione non disponibile.');return data;}
 const json=data=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 function discard(){clearTimeout(poll);poll=null;const old=staged;staged=null;result.hidden=true;summary.textContent='';importButton.hidden=true;file.value='';filename.textContent='Nessun file selezionato';generation++;paint();if(old)void request('/cancel',json({id:old})).catch(()=>{});}
 async function refresh(){
  const rev=generation;
  try{const data=await request('',{cache:'no-store'});if(rev!==generation||!tools.open||modal.hidden)return;
   status.textContent=(data.archive.through?'Archivio '+(data.archive.version?'versione '+data.archive.version+' ':'')+'valido fino al '+data.archive.through.split('-').reverse().join('/')+'. ':'Nessun archivio valido per oggi. ')+(data.running?'Verifica in corso. ':data.last?data.last.detail+' ':'')+(data.last?.at?new Date(data.last.at).toLocaleString('it-IT',{timeZone:'Europe/Rome'}):'');
   enabled=data.enabled&&!data.running;
   clearTimeout(poll);poll=data.running?setTimeout(refresh,5000):null;
  }catch(e){if(rev===generation){status.textContent=e.message;enabled=false;}}finally{paint();}
 }
 tools.addEventListener('toggle',()=>{if(tools.open)void refresh();else discard();});
 new MutationObserver(()=>{if(modal.hidden){discard();tools.open=false;}}).observe(modal,{attributes:true,attributeFilter:['hidden']});
 pick.addEventListener('click',()=>file.click());
 file.addEventListener('change',()=>{const old=staged;staged=null;generation++;if(old)void request('/cancel',json({id:old})).catch(()=>{});result.hidden=true;importButton.hidden=true;const selected=file.files[0];filename.textContent=selected?selected.name:'Nessun file selezionato';if(selected&&(!/\.zip$/i.test(selected.name)||selected.size>5*1024*1024)){file.value='';filename.textContent='Seleziona un file ZIP di massimo 5 MB.';}paint();});
 cancel.addEventListener('click',discard);
 async function perform(control,label,work,refreshAfter=false){
  if(busy||!enabled)return;
  busy=true;const rev=generation,finish=beginAction(control,label,[button,pick,preview,importButton,cancel]);if(!finish){busy=false;paint();return;}
  try{await work(rev);}catch(e){if(rev===generation&&!modal.hidden){result.hidden=false;summary.textContent=e.message;importButton.hidden=true;staged=null;}}
  finally{busy=false;finish();paint();if(refreshAfter)await refresh();}
 }
 button.addEventListener('click',async()=>{
  if(busy||!await askConfirm('Verificare subito il GTFS ufficiale e i CSV, pubblicando soltanto i dati validati?','Verifica aggiornamenti')||modal.hidden||!tools.open)return;
  discard();await perform(button,'Verifica…',async rev=>{const data=await request('',json({confirmed:true}));if(rev===generation)status.textContent=data.detail;},true);
 });
 preview.addEventListener('click',async()=>{
  const selected=file.files[0];if(!selected)return;
  await perform(preview,'Verifica file…',async rev=>{
   const previous=staged;staged=null;if(previous)await request('/cancel',json({id:previous}));
   const data=await request('/preview',{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:selected});
   if(rev!==generation||modal.hidden||!tools.open){if(data.id)void request('/cancel',json({id:data.id})).catch(()=>{});return;}
   const s=data.summary,dates=x=>x.split('-').reverse().join('/');
   summary.textContent='Versione '+(s.version||'non indicata')+' · '+dates(s.from)+' – '+dates(s.through)+' · '+s.routes+(s.routes===1?' linea, ':' linee, ')+s.trips+(s.trips===1?' corsa, ':' corse, ')+s.stops+(s.stops===1?' fermata. ':' fermate. ')+(s.conflicts?'Conflitti di decorrenza: '+s.conflicts+'. ':'')+'CSV: '+({valid:'validi',waiting:'in attesa', 'waiting-open':'in attesa',error:'errori'}[s.csvStatus]||s.csvStatus)+'. '+(s.selected.length?'Periodi selezionati: '+s.selected.map(r=>dates(r.from)+' – '+dates(r.through)).join(', ')+'. ':'Nessun periodo attivabile automaticamente. ')+(data.allowed?(s.changed?'Conferma entro 10 minuti per pubblicare.':'Dati già presenti; nessuna variazione prevista.'):'Importazione bloccata dalla validazione.');
   result.hidden=false;staged=data.id||null;importButton.hidden=!data.allowed;
  });
 });
 importButton.addEventListener('click',async()=>{
  const id=staged,rev=generation;if(!id||busy)return;
  if(!await askConfirm('Confermi che il file ZIP proviene dal sito ufficiale di Alilaguna? Pubblicare l’archivio verificato senza modificare il codice?','Importa GTFS')||rev!==generation||modal.hidden||!tools.open)return;
  await perform(importButton,'Importazione…',async revision=>{
   const data=await request('/import',json({id,confirmed:true}));
   if(revision!==generation)return;
   staged=null;importButton.hidden=true;file.value='';filename.textContent='Nessun file selezionato';summary.textContent=data.detail;result.hidden=false;
  },true);
 });
}
function initAssistedOtp(){
 const input=adminEl('admin-otp-reference'),result=adminEl('admin-otp-result'),code=adminEl('admin-otp-code'),issue=adminEl('admin-otp-issue'),inspect=adminEl('admin-otp-inspect'),tools=adminEl('admin-otp-tools');
 let reference=null,generation=0;
 const clear=()=>{generation++;reference=null;result.textContent='';code.textContent='';code.hidden=true;issue.hidden=true;};
 input.addEventListener('input',clear);
 tools.addEventListener('toggle',()=>{if(!tools.open){clear();input.value='';}});
 const modal=adminEl('modal-admin'),history=adminEl('admin-otp-history'),historyList=adminEl('admin-otp-history-list'),historyStatus=adminEl('admin-otp-history-status'),historyRefresh=adminEl('admin-otp-history-refresh');
 let historyGeneration=0;
 const clearHistory=()=>{historyGeneration++;historyList.replaceChildren();historyStatus.textContent='';};
 async function loadHistory(){
  const finish=beginAction(historyRefresh,'Aggiornamento…');if(!finish)return;
  const revision=++historyGeneration;
  try{
   const response=await fetch('/api/admin/assisted-otp/history',{cache:'no-store'});
   if(!response.ok)throw Error('Elenco non disponibile.');
   const rows=await response.json();if(revision!==historyGeneration||modal.hidden||!history.open||!tools.open)return;
   historyList.replaceChildren();
   for(const row of rows){
    const li=document.createElement('li');
    const status=row.completed_at?'Completata':Date.parse(row.expires_at)<=Date.now()?'Scaduta':'In attesa';
    li.textContent=(row.purpose==='REGISTER'?'Registrazione':'Modifica profilo')+' · '+row.target_matricola+' · '+status+' · '+new Date(row.created_at).toLocaleString('it-IT',{timeZone:'Europe/Rome'})+' · Admin '+row.actor;
    historyList.append(li);
   }
   historyStatus.textContent=rows.length?'Ultime '+rows.length+' verifiche.':'Nessuna verifica assistita.';
  }catch(e){if(revision===historyGeneration)historyStatus.textContent=e.message;}finally{finish();}
 }
 history.addEventListener('toggle',()=>{if(history.open&&tools.open&&!modal.hidden)void loadHistory();else clearHistory();});
 historyRefresh.addEventListener('click',()=>void loadHistory());
 tools.addEventListener('toggle',()=>{if(!tools.open){history.open=false;clearHistory();}});
 new MutationObserver(()=>{if(modal.hidden){clear();clearHistory();input.value='';tools.open=false;history.open=false;}}).observe(modal,{attributes:true,attributeFilter:['hidden']});
 const request=async(action,body)=>{
  const response=await fetch('/api/admin/assisted-otp/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  const data=await response.json().catch(()=>({}));if(!response.ok)throw Error(data.error||'Verifica non disponibile.');return data;
 };
 inspect.addEventListener('click',async()=>{
  clear();const revision=generation,ref=input.value.trim().toUpperCase();
  if(!/^[A-F0-9]{24}$/.test(ref)){result.textContent='Inserisci il riferimento completo.';return;}
  const finish=beginAction(inspect,'Verifica…',[input,issue]);if(!finish)return;
  try{const data=await request('inspect',{reference:ref});if(revision!==generation||modal.hidden)return;
   reference=ref;result.textContent=(data.type==='REGISTER'?'Registrazione':'Modifica profilo')+' · '+data.nome+' '+data.cognome+' · Matricola '+data.matricola+' · '+data.email;
   issue.hidden=false;
  }catch(e){if(revision===generation)result.textContent=e.message;}finally{finish();}
 });
 issue.addEventListener('click',async()=>{
  const ref=reference,revision=generation;if(!ref)return;
  if(!await askConfirm('Confermi di aver verificato personalmente l’identità del collega tramite un recapito già conosciuto e che il riferimento corrisponde alla sua richiesta?','Genera codice'))return;
  if(revision!==generation||modal.hidden)return;
  const finish=beginAction(issue,'Generazione…',[input,inspect]);if(!finish)return;
  try{const data=await request('issue',{reference:ref,confirmed:true});if(revision!==generation||modal.hidden)return;
   code.textContent='Codice monouso: '+data.code+' · Valido 10 minuti. Comunicalo soltanto al collega verificato.';code.hidden=false;issue.hidden=true;reference=null;
   if(history.open)void loadHistory();
  }catch(e){if(revision===generation){result.textContent=e.message;issue.hidden=true;reference=null;}}finally{finish();}
 });
}
function adminValues(){
  return {professional_role:adminEl('admin-edit-qualification').value,role:adminEl('admin-edit-access').value,group_name:adminEl('admin-edit-group').value.trim()};
}
function adminChanged(){
  const v=adminValues(),old=adminEdit?.original;
  return !!old&&(v.professional_role!==String(old.professional_role??'')||v.role!==old.role||v.group_name!==String(old.group_name??'').trim());
}
function adminValid(){
  const v=adminValues(),old=adminEdit?.original;if(!old)return false;
  return !!qualificationNames[v.professional_role]&&['member','admin'].includes(v.role)&&!(Number(old.id)===currentUser?.id&&v.role!=='admin')&&(v.group_name===String(old.group_name??'').trim()||v.group_name.length>=2&&v.group_name.length<=50);
}
function paintAdminEditor(){
  if(!adminEdit)return;
  const pending=isPendingUser(adminEdit.original),changed=adminChanged(),valid=adminValid();
  adminEl('admin-edit-save').disabled=adminMutationPending||adminClosing||!valid||!pending&&(!changed||!adminEdit.original.approved_at);
  adminEl('admin-edit-dirty').hidden=!changed;
  syncChoicePicker('admin-edit-qualification');syncChoicePicker('admin-edit-access');
}
function openAdminEditor(button){
  if(adminEdit||adminMutationPending||currentUser?.role!=='admin')return;
  const original=adminUsers.find(u=>String(u.id)===button.dataset.id);if(!original)return;
  const outer=adminEl('modal-admin'),shell=outer.querySelector('.admin-modal');
  adminEdit={original:{...original},accountId:currentUser.id,scroll:shell.scrollTop,origin:button,id:String(original.id)};
  adminEl('admin-edit-name').textContent=original.nome+' '+original.cognome+' · Matricola '+original.matricola;
  adminEl('admin-edit-qualification').value=original.professional_role||'';
  adminEl('admin-edit-access').value=original.role;
  adminEl('admin-edit-group').value=original.group_name||'';
  adminEl('admin-edit-status').textContent='';
  adminEl('admin-edit-save').querySelector('span').textContent=isPendingUser(original)?'Approva accesso':'Salva modifiche';
  adminEl('admin-edit-reset').hidden=adminEl('admin-edit-delete').hidden=Number(original.id)===currentUser.id;
  outer.inert=true;outer.setAttribute('aria-hidden','true');
  adminEl('admin-edit-modal').hidden=false;
  history.pushState({...history.state,[adminHistoryKey]:adminEdit.id},'',location.href);
  paintAdminEditor();adminEl('admin-edit-close').focus({preventScroll:true});
}
function finishAdminEditor(){
  const edit=adminEdit;if(!edit)return;
  adminEdit=null;adminClosing=false;
  adminEl('admin-edit-modal').hidden=true;
  const outer=adminEl('modal-admin'),shell=outer.querySelector('.admin-modal');
  outer.inert=false;outer.removeAttribute('aria-hidden');
  if(history.state?.[adminHistoryKey]){const state={...history.state};delete state[adminHistoryKey];history.replaceState(state,'',location.href);}
  renderAdminUsers();
  shell.scrollTop=edit.scroll;
  const row=[...adminEl('admin-users').querySelectorAll('[data-user-id]')].find(n=>n.dataset.userId===edit.id);
  (row?.querySelector('.admin-edit-open')||adminEl('admin-search')).focus({preventScroll:true});
  shell.scrollTop=edit.scroll;
}
async function requestAdminClose(){
  if(!adminEdit||adminMutationPending||adminClosing)return;
  adminClosing=true;paintAdminEditor();
  if(adminChanged()&&!await askConfirm('Chiudere senza salvare le modifiche a questo account?','Esci senza salvare')){adminClosing=false;paintAdminEditor();return;}
  if(history.state?.[adminHistoryKey])history.back();else finishAdminEditor();
}
function initAdminEditor(){
  const modal=adminEl('admin-edit-modal');
  setupChoicePicker('admin-edit-qualification');setupChoicePicker('admin-edit-access');
  for(const id of ['admin-edit-qualification','admin-edit-access','admin-edit-group']){
   adminEl(id).addEventListener('input',paintAdminEditor);adminEl(id).addEventListener('change',paintAdminEditor);
  }
  adminEl('admin-edit-close').addEventListener('click',()=>void requestAdminClose());
  adminEl('admin-edit-cancel').addEventListener('click',()=>void requestAdminClose());
  adminEl('admin-edit-save').addEventListener('click',()=>void mutateAdmin(isPendingUser(adminEdit?.original||{})?'approve':'save',adminEl('admin-edit-save')));
  adminEl('admin-edit-reset').addEventListener('click',()=>void mutateAdmin('reset',adminEl('admin-edit-reset')));
  adminEl('admin-edit-delete').addEventListener('click',()=>void mutateAdmin('delete',adminEl('admin-edit-delete')));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&adminEdit&&!document.querySelector('.ui-confirm')){e.preventDefault();e.stopImmediatePropagation();void requestAdminClose();}},true);
  // Il selettore condiviso intercetta per primo Indietro; la finestra protegge poi le modifiche non salvate.
  window.addEventListener('popstate',e=>{
   if(adminEdit){
    e.stopImmediatePropagation();
    if(adminClosing&&!adminMutationPending){finishAdminEditor();return;}
    if(!history.state?.[adminHistoryKey])history.pushState({...history.state,[adminHistoryKey]:adminEdit.id},'',location.href);
    if(!adminMutationPending)void requestAdminClose();
   }else if(e.state?.[adminHistoryKey]){const state={...history.state};delete state[adminHistoryKey];history.replaceState(state,'',location.href);e.stopImmediatePropagation();}
  },true);
  if(history.state?.[adminHistoryKey]){const state={...history.state};delete state[adminHistoryKey];history.replaceState(state,'',location.href);}
}
async function mutateAdmin(action,button){
  const edit=adminEdit;if(!edit||adminMutationPending||adminClosing||currentUser?.role!=='admin'||edit.accountId!==currentUser.id)return;
  if(['save','approve'].includes(action)&&!adminValid())return;
  adminMutationPending=true;
  const id=edit.id,v=adminValues(),accountName=edit.original.nome+' '+edit.original.cognome;
  const message=action==='approve'?'Approvare l’accesso a questo account come '+qualificationNames[v.professional_role]+'?':action==='save'?'Salvare qualifica, accesso e gruppo di '+accountName+'?':action==='reset'?'Disattivare '+accountName+'? Potrà registrarsi di nuovo con la stessa matricola ed email.':'Eliminare definitivamente '+accountName+' se privo di cronologia?';
  const success={save:'Modifiche utente salvate.',approve:'Accesso approvato.',reset:'Account disattivato.',delete:'Account eliminato.'}[action];
  let release,done=false;
  try{
   if(!await askConfirm(message,action==='approve'?'Approva':action==='save'?'Salva':action==='reset'?'Disattiva':'Elimina'))return;
   if(adminEdit!==edit||edit.accountId!==currentUser?.id||currentUser.role!=='admin')return;
   release=beginAction(button,action==='delete'?'Eliminazione…':action==='reset'?'Disattivazione…':'Salvataggio…',[...adminEl('admin-edit-modal').querySelectorAll('button,input,select')]);if(!release)return;
   adminEl('admin-edit-status').textContent='Operazione in corso…';
   const body={role:v.role,professional_role:v.professional_role};
   // Il gruppo invariato può essere assente negli account storici; non inviare un valore vuoto non ammesso dall’API.
   if(v.group_name!==String(edit.original.group_name??'').trim())body.group_name=v.group_name;
   const result=await fetch('/api/admin/users/'+id+(action==='reset'?'/reset':action==='approve'?'/approve':''),{method:action==='save'?'PATCH':action==='reset'||action==='approve'?'POST':'DELETE',headers:{'Content-Type':'application/json'},body:['save','approve'].includes(action)?JSON.stringify(body):undefined,signal:AbortSignal.timeout(25000)});
   const data=await result.json().catch(()=>({}));if(!result.ok)throw Error(data.error||'Operazione non riuscita.');
   if(adminEdit!==edit||currentUser?.id!==edit.accountId||currentUser.role!=='admin')return;
   if(action==='delete')adminUsers=adminUsers.filter(u=>String(u.id)!==id);
   else adminUsers=adminUsers.map(u=>String(u.id)!==id?u:action==='reset'?{...u,active:0,verified:0,approved_at:null,role:'member'}:{...u,...v,...(action==='approve'?{approved_at:new Date().toISOString()}:{})});
   const refreshed=await loadAdminUsers();void refreshNotifications(true);
   if(Number(id)===currentUser?.id)await loadUser({announce:false}).catch(()=>{});
   const successMessage=success+(refreshed?' Elenco aggiornato.':' Sincronizzazione dell’elenco temporaneamente non disponibile.');
   adminEl('admin-status').textContent=successMessage;showNotice(successMessage,refreshed?'success':'warning');done=true;
  }catch(e){if(adminEdit===edit){adminEl('admin-edit-status').textContent=e.message||'Connessione non disponibile. Riprova.';showNotice(adminEl('admin-edit-status').textContent,'error');}}
  finally{
   adminMutationPending=false;release?.();
   if(adminEdit===edit){if(done){adminClosing=true;if(history.state?.[adminHistoryKey])history.back();else finishAdminEditor();}else paintAdminEditor();}
  }
}
function profileOtpFeedback(message){
 const status=document.getElementById('profile-otp-feedback');status.textContent=message;status.hidden=!message;
}
document.getElementById('btn-req-otp-prof').addEventListener('click', async event => {
  const finish = beginAction(event.currentTarget, 'Invio codice…'); if (!finish) return;
  profileOtpFeedback('');document.getElementById('profile-copy-feedback').textContent='';
  try {
    const response = await fetch('/api/auth/request-update-otp', { method: 'POST' });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Invio del codice non riuscito.');
    document.getElementById('otp-sec-wrap').hidden = false;
    document.getElementById('prof-otp').value='';
    const help=document.getElementById('profile-assistance');
    help.hidden=!result.reference;
    help.open=Boolean(result.reference&&result.delivered===false);
    document.getElementById('profile-otp-reference').value=result.reference||'';
    profileOtpFeedback(result.delivered===false?'Invio email non confermato. Puoi usare la verifica assistita.':'Codice di sicurezza inviato via email.');
    (result.delivered===false?help.querySelector('summary'):document.getElementById('prof-otp')).focus();
  } catch (error) { profileOtpFeedback(error.message); }
  finally { finish(); }
});

document.getElementById('profile-otp-copy').addEventListener('click',async()=>{
  const input=document.getElementById('profile-otp-reference');
  if(!input.value)return;
  const feedback=document.getElementById('profile-copy-feedback');
  try{await navigator.clipboard.writeText(input.value);feedback.textContent='Riferimento copiato.';}
  catch{input.focus();input.select();feedback.textContent='Copia il riferimento selezionato.';}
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
    form.reset(); document.getElementById('otp-sec-wrap').hidden = true;profileOtpFeedback('');document.getElementById('profile-otp-reference').value='';document.getElementById('profile-copy-feedback').textContent='';
    await loadUser({ announce: false }).catch(() => {});
    if (currentUser?.role === 'admin') await loadAdminUsers();
    showNotice('Profilo aggiornato con successo.');
    document.getElementById('modal-profile').hidden = true;
  } catch (error) { profileOtpFeedback(error.message || 'Profilo non aggiornato. Riprova.'); }
  finally { finish(); }
});
