// Badge interni condivisi fra le sessioni dello stesso account.
import { discussionSummaryClient } from './discussion-summary.js';
const $ = id => document.getElementById(id);
let user = null, boats = [], inFlight = null, lastFetch = 0, started = false;
let unreadModal=null;
const eligible = value => Boolean(value?.discussion_access?.available);
export function unreadBoatIds(list) {
  const result = new Set();
  for (const boat of list) {
    const id = Number(boat.id), lastOther = Number(boat.latest_other_id || 0);
    if (Number.isSafeInteger(id) && id > 0 && lastOther > Number(boat.last_read_id || 0)) result.add(id);
  }
  return result;
}
function unread() {
  return eligible(user) ? unreadBoatIds(boats) : new Set();
}
export function isBoatUnread(boatId) { return unread().has(Number(boatId)); }
const pendingReads = new Map();
let savingReads = false;
export function markDiscussionRead(userId, boatId, messageId) {
  if (!eligible(user) || user.id !== userId) return;
  if (messageId <= (boats.find(boat => boat.id === boatId)?.last_read_id || 0)) return;
  pendingReads.set(boatId, Math.max(messageId, pendingReads.get(boatId) || 0));
  void syncReads();
}
async function syncReads() {
  if (savingReads || !eligible(user) || !pendingReads.size) return;
  savingReads = true;
  const owner = user.id;
  let changed = false;
  try {
    for (const [boatId, messageId] of [...pendingReads]) {
      if (user?.id !== owner) break;
      const response = await fetch(`/api/chat/boats/${boatId}/read`, {
        method:'PUT', cache:'no-store', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({last_read_id:messageId,account_id:owner})
      });
      if (user?.id !== owner) break;
      if (response.status === 401 || response.status === 403) { pendingReads.clear(); break; }
      if (!response.ok && response.status !== 400) continue;
      if (pendingReads.get(boatId) === messageId) pendingReads.delete(boatId);
      changed ||= response.ok;
    }
  } catch { /* Il prossimo aggiornamento ritenta le letture non confermate. */ }
  finally {
    savingReads = false;
    if (changed && user?.id === owner) {
      discussionSummaryClient.invalidate();
      document.dispatchEvent(new Event('notificationrefresh'));
    }
  }
}
function render() {
  const allowed = eligible(user), count = unread().size;
  const tab = $('fleet-discussion-count');
  if (tab) {tab.hidden = !allowed || !count;tab.textContent = count > 99 ? '99+' : String(count);}
  const home=$('home-discussion-unread');
  if(home){home.hidden=!allowed||!count;home.textContent=count+' '+(count===1?'discussione con novità':'discussioni con novità');}
  const action=$('home-discussion-unread-action');if(action)action.hidden=!allowed||!count;
  const countLabel=`${count} ${count===1?'discussione':'discussioni'} con messaggi non letti`;
  $('fleet-tab-reports')?.setAttribute('aria-label', count ? `Discussione: ${countLabel}` : 'Discussione');
  if(unreadModal && !unreadModal.hidden)renderUnreadList();
  for (const option of $('discussion-boat')?.options || []) {
    const name = option.textContent.replace(/ · nuovi messaggi$/, '');
    const label = isBoatUnread(option.value) ? name + ' · nuovi messaggi' : name;
    if (option.textContent !== label) option.textContent = label;
  }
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
  if(!ids.size){const empty=document.createElement('p');empty.textContent='Tutte le discussioni risultano lette.';list.append(empty);}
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
  const changed = user?.id !== value?.id||user?.discussion_access?.revision!==value?.discussion_access?.revision;
  user = value;
  if (changed) { boats = []; lastFetch = 0; pendingReads.clear();discussionSummaryClient.invalidate(); if(!eligible(user)&&unreadModal){unreadModal.hidden=true;renderUnreadList();} }
  render();
  if (eligible(user)) document.dispatchEvent(new Event('notificationrefresh'));
}
export async function refreshDiscussionBadges(force = false) {
  if (!eligible(user) || (!force && document.hidden)) return;
  if (inFlight) return inFlight;
  if (!force && Date.now() - lastFetch < 20_000) return;
  const owner = user.id, revision=user.discussion_access?.revision;
  inFlight = (async () => {
    try {
      const data = await discussionSummaryClient.get(owner);
      if (user?.id !== owner || user?.discussion_access?.revision!==revision || !eligible(user) || !Array.isArray(data)) return;
      boats = data;
      lastFetch = Date.now();
      render();
    } catch { /* Non mostrare avvisi esterni in caso di assenza rete. */ }
  })().finally(() => { inFlight = null; });
  return inFlight;
}
export function initDiscussionBadges() {
  if (started) return;
  started = true;
  document.addEventListener('notificationdata',event=>{
    if(event.detail.account_id!==user?.id)return;
    boats=event.detail.discussions||[];lastFetch=Date.now();render();
  });
  document.addEventListener('discussionchange',()=>discussionSummaryClient.invalidate());
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)void syncReads();});
  window.addEventListener('online',()=>void syncReads());
  setInterval(()=>{if(!document.hidden)void syncReads();},30_000);
}
