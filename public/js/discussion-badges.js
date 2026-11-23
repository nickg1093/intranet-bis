// Badge grafici locali. Nessuna Web Push, nessun suono e nessun dato di lettura nel database.
import { discussionSummaryClient } from './discussion-summary.js';
const $ = id => document.getElementById(id);
let user = null, boats = [], inFlight = null, lastFetch = 0, started = false;
let unreadModal=null;
const eligible = value => Boolean(value && ['captain', 'inspector'].includes(value.professional_role));
export const readKey = (userId, boatId) => `discussion.read.${userId}.${boatId}`;
export function unreadBoatIds(list, userId, getRead) {
  const result = new Set();
  for (const boat of list) {
    const id = Number(boat.id), lastOther = Number(boat.latest_other_id || 0);
    if (Number.isSafeInteger(id) && id > 0 && lastOther > Number(getRead(readKey(userId, id)) || 0)) result.add(id);
  }
  return result;
}
export function initializeLocalReads(list, userId, storage) {
  const key = `discussion.badges.initialized.${userId}`;
  if (storage.getItem(key) === '1') return;
  for (const boat of list) {
    const marker = readKey(userId, boat.id);
    if (storage.getItem(marker) === null) storage.setItem(marker, String(Number(boat.latest_id || 0)));
  }
  storage.setItem(key, '1');
}
function unread() {
  if (!eligible(user)) return new Set();
  try { return unreadBoatIds(boats, user.id, key => localStorage.getItem(key)); }
  catch { return new Set(); }
}
export function isBoatUnread(boatId) { return unread().has(Number(boatId)); }
function render() {
  const allowed = eligible(user), count = unread().size;
  const top = $('btn-discussions'), badge = $('discussion-count'), tab = $('fleet-discussion-count');
  if (!top || !badge || !tab) return;
  top.hidden = !allowed;
  badge.hidden = !allowed || !count;
  tab.hidden = !allowed || !count;
  badge.textContent = tab.textContent = count > 99 ? '99+' : String(count);
  const home=$('home-discussion-unread');
  if(home){home.hidden=!allowed||!count;home.textContent=count+' '+(count===1?'discussione con novità':'discussioni con novità');}
  const countLabel=`${count} ${count===1?'discussione':'discussioni'} con messaggi non letti`;
  top.setAttribute('aria-label', count ? `Apri discussioni: ${countLabel}` : 'Apri discussioni');
  $('fleet-tab-reports')?.setAttribute('aria-label', count ? `Discussione: ${countLabel}` : 'Discussione');
  if(unreadModal && !unreadModal.hidden)renderUnreadList();
}

function renderUnreadList(){
  const list=unreadModal.querySelector('.unread-discussions-list');list.replaceChildren();
  const ids=unread();
  for(const boat of boats.filter(item=>ids.has(Number(item.id))).sort((a,b)=>a.nome.localeCompare(b.nome,'it'))){
    const button=document.createElement('button');button.type='button';
    const label=document.createElement('strong');label.textContent=boat.nome;
    button.setAttribute('aria-label','Apri discussione di '+boat.nome);
    button.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-chat"/></svg>';button.prepend(label);
    button.addEventListener('click',()=>{
      unreadModal.hidden=true;
      document.dispatchEvent(new CustomEvent('opendiscussion',{detail:{boatId:Number(boat.id)}}));
    });list.append(button);
  }
  if(!ids.size){const empty=document.createElement('p');empty.textContent='Tutte le discussioni risultano lette su questo dispositivo.';list.append(empty);}
}
export async function showUnreadDiscussions(){
  if(!eligible(user))return false;
  await refreshDiscussionBadges(true);
  if(!unread().size)return false;
  if(!unreadModal){
    unreadModal=document.createElement('div');unreadModal.className='modal-overlay';unreadModal.hidden=true;
    unreadModal.innerHTML='<section class="modal-body surface" role="dialog" aria-modal="true" aria-labelledby="unread-discussions-title"><div class="modal-header"><h2 id="unread-discussions-title">Discussioni non lette</h2><button type="button" class="ibtn" aria-label="Chiudi discussioni non lette"><svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg></button></div><p class="muted">Scegli un’imbarcazione per leggere i messaggi. Il badge conta le discussioni con novità.</p><div class="unread-discussions-list"></div></section>';
    unreadModal.querySelector('button').addEventListener('click',()=>{unreadModal.hidden=true;});
    unreadModal.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();unreadModal.hidden=true;}});
    document.body.append(unreadModal);
  }
  renderUnreadList();unreadModal.hidden=false;return true;
}
export function setDiscussionBadgeUser(value) {
  const changed = user?.id !== value?.id;
  user = value;
  if (changed) { boats = []; lastFetch = 0; }
  render();
  if (eligible(user)) void refreshDiscussionBadges(true);
}
export async function refreshDiscussionBadges(force = false) {
  if (!eligible(user) || (!force && document.hidden)) return;
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastFetch < 20_000) return;
  const owner = user.id;
  inFlight = (async () => {
    try {
      const data = await discussionSummaryClient.get(owner);
      if (user?.id !== owner || !Array.isArray(data)) return;
      boats = data;
      try { initializeLocalReads(boats, owner, localStorage); } catch {}
      lastFetch = Date.now();
      render();
    } catch { /* Non mostrare avvisi esterni in caso di assenza rete. */ }
  })().finally(() => { inFlight = null; });
  return inFlight;
}
export function initDiscussionBadges() {
  if (started) return;
  started = true;
  document.addEventListener('discussionread', render);
  document.addEventListener('discussionchange', () => { discussionSummaryClient.invalidate(); void refreshDiscussionBadges(true); });
  document.addEventListener('privacychange', () => { void refreshDiscussionBadges(true); });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) void refreshDiscussionBadges(true);
  });
  window.addEventListener('storage', event => {
    if (event.key?.startsWith('discussion.read.')) render();
  });
  setInterval(() => { void refreshDiscussionBadges(); }, 30_000);
}
