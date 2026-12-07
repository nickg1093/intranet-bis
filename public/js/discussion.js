import { formatInstant } from './date-format.js';
import { askConfirm, showNotice, beginAction } from './ui-feedback.js';
import { discussionSummaryClient } from './discussion-summary.js';
import { isBoatUnread, markDiscussionRead } from './discussion-badges.js?v=5';
let user, boat = '', reply = null, before = null, messages = [], request = 0, initialized = false, sending = false;
let snapshot = '', timer, loadedBoat = '', permissions={},accessRevision=null;
const node = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const $ = id => document.getElementById(id);
async function api(path, options) {
  const r = await fetch('/api/chat/' + path, { cache: 'no-store', ...options });
  const data = await r.json(); if (!r.ok) throw Object.assign(Error(data.error || 'Discussione non disponibile.'),{status:r.status}); return data;
}
export function setDiscussionUser(value) {const changed=user?.id!==value?.id||user?.discussion_access?.revision!==value?.discussion_access?.revision;user=value;if(changed&&initialized){permissions={};accessRevision=null;changeBoat();}}
export function openDiscussion(id) { if (sending) return; const next=String(id||'');if(next===boat&&loadedBoat===boat)return load();boat=next;document.dispatchEvent(new CustomEvent('discussionboatselected',{detail:boat}));if (initialized) { $('discussion-boat').value=boat;return changeBoat(); } }
// Il compositore resta un normale textarea accessibile, esterno alla filigrana.
function fitComposer() {
  const input = $('discussion-text');
  if (!input?.clientWidth) return;
  input.style.height = 'auto';
  const border = input.offsetHeight - input.clientHeight;
  input.style.height = `${input.scrollHeight + border}px`;
}
async function refreshBoats() {
  const boats = await discussionSummaryClient.get(user?.id), select = $('discussion-boat');
  select.replaceChildren(new Option('Scegli un’imbarcazione', ''), ...boats.map(b => new Option(`${b.nome}${b.message_count ? ` · ${b.message_count}` : ''}${isBoatUnread(b.id) ? ' · nuovi messaggi' : ''}`, b.id)));
  select.value = boat;
  if(boat&&!boats.some(b=>String(b.id)===boat)){boat='';changeBoat();$('discussion-status').textContent='Discussione non più autorizzata.';}
}
function syncDiscussionAvailability(ready) {
  const hasSelection=Boolean(boat),history=$('discussion-log').closest('.discussion-history');
  history.hidden=!hasSelection||!ready||!messages.length;
  const mayWrite=reply!==null?permissions.reply:permissions.publish;
  $('discussion-compose').hidden=!hasSelection||!ready||!mayWrite;
  $('discussion-text').disabled=!hasSelection||!ready||sending||!mayWrite;
  $('discussion-send').disabled=!hasSelection||!ready||sending||!mayWrite;
  if(ready&&hasSelection)fitComposer();
}
function discussionReadyStatus() {
  const name=$('discussion-boat').selectedOptions[0]?.textContent?.split(' · ')[0]||'Imbarcazione';
  $('discussion-status').textContent=name+' · '+(messages.length?'Discussione aggiornata':permissions.publish?'Nessun messaggio autorizzato. Puoi iniziare la discussione.':'Nessun messaggio autorizzato per questa imbarcazione.');
}
function notifyChange() {
  document.dispatchEvent(new CustomEvent('discussionchange', { detail: { boatId: Number(boat) } }));
}
function markRead() {
  if (!permissions.mark_read||!messages.length || !boat || !user || document.hidden ||
      $('fleet-reports').hidden || document.querySelector('[data-view="flotta"]').hidden) return;
  const latest = Math.max(...messages.map(m => m.id));
  markDiscussionRead(user.id, Number(boat), latest);
}
async function load(older = false) {
  if (!boat || !user) return;
  const current = ++request, selected = boat;
  try {
    const data = await api(`messages?boat_id=${boat}${older && before ? `&before=${before}` : ''}`);
    if (current !== request || selected !== boat) return false;
    if(accessRevision!==null&&accessRevision!==data.authorization_revision){messages=[];before=null;reply=null;snapshot='';$('discussion-reply').hidden=true;$('discussion-reply-text').textContent='';$('discussion-text').value='';$('discussion-log').replaceChildren();older=false;}
    accessRevision=data.authorization_revision;permissions=data.permissions||{};
    if(reply!==null&&(!permissions.reply||!messages.some(m=>m.id===reply&&!m.deleted_at))){reply=null;$('discussion-reply').hidden=true;$('discussion-reply-text').textContent='';}
    const fresh = JSON.stringify([data.items,permissions]);
    if (!older && snapshot === fresh) {
      loadedBoat=selected;syncDiscussionAvailability(true);discussionReadyStatus();
      const list = $('discussion-log');
      if (list.scrollHeight - list.scrollTop - list.clientHeight < 70) markRead();
      return true;
    }
    const list = $('discussion-log'), nearBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 70;
    const oldHeight = list.scrollHeight;
    if (older) messages = [...data.items.reverse(), ...messages].filter((m,i,a) => a.findIndex(v => v.id === m.id) === i);
    else { snapshot = fresh; messages = data.items.reverse(); }
    before = data.nextBefore; $('discussion-older').hidden = !before;
    render();loadedBoat=selected;syncDiscussionAvailability(true);
    if (older) list.scrollTop += list.scrollHeight - oldHeight;
    else if (nearBottom) { list.scrollTop = list.scrollHeight; markRead(); }
    else { $('discussion-new').hidden = false; $('discussion-new').textContent = 'Nuovi messaggi · vai in fondo'; }
    discussionReadyStatus();
    return true;
  } catch (error) { if (current === request) {loadedBoat='';if(error.status===401||error.status===403){messages=[];permissions={};snapshot='';before=null;reply=null;$('discussion-log').replaceChildren();$('discussion-text').value='';$('discussion-reply').hidden=true;$('discussion-reply-text').textContent='';$('discussion-older').hidden=true;$('discussion-new').hidden=true;}syncDiscussionAvailability(false);$('discussion-status').textContent = error.message + ' Riprovo automaticamente.';} return false; }
}
function render() {
  const list = $('discussion-log'); list.replaceChildren();
  let day = '';
  for (const m of messages) {
    const date = new Date(m.created_at.replace(' ', 'T') + (m.created_at.includes('T') ? '' : 'Z'));
    const label = formatInstant(date,{withTime:false});
    if (day !== label) { list.append(node('div', label, 'discussion-day')); day = label; }
    const row = node('article', '', 'discussion-message'); row.dataset.id = m.id;
    if (m.user_id === user.id) row.classList.add('is-own');
    row.append(node('strong', m.author, 'discussion-author'));
    if (m.reply_to) {
      const quote = node('button', m.reply_preview || 'Messaggio non più disponibile', 'discussion-quote'); quote.type = 'button';
      quote.addEventListener('click', () => list.querySelector(`[data-id="${m.reply_to}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })); row.append(quote);
    }
    row.append(node('p', m.body, 'chat-body'));
    const actions = node('div', '', 'discussion-message-actions');
    actions.append(node('time', date.toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour:'2-digit', minute:'2-digit' })));
    const respond = node('button', 'Rispondi'); respond.type = 'button'; respond.disabled = Boolean(m.deleted_at); respond.addEventListener('click', () => { if (sending||!permissions.reply) return; reply = m.id; $('discussion-reply').hidden = false; $('discussion-reply-text').textContent = `${m.author}: ${m.body.slice(0,120)}`;syncDiscussionAvailability(true); $('discussion-text').focus(); }); if(permissions.reply)actions.append(respond);
    if (permissions.moderate&&!m.deleted_at) {
      const remove = node('button', 'Rimuovi'); remove.type = 'button';
      remove.addEventListener('click', async () => {
        if (remove.disabled) return;
        if (!await askConfirm('Rimuovere questo messaggio dalla discussione?', 'Rimuovi')) return;
        const finish = beginAction(remove, 'Rimozione…'); if (!finish) return;
        try {
          await api(`messages/${m.id}`, { method: 'DELETE' });
          if (reply === m.id) { reply = null; $('discussion-reply').hidden = true; $('discussion-reply-text').textContent=''; }
          snapshot = ''; const refreshed = await load();
          notifyChange();
          await refreshBoats().catch(() => {});
          showNotice(refreshed ? 'Messaggio rimosso. Discussione aggiornata.' : 'Messaggio rimosso. La discussione si aggiornerà appena torna la connessione.', refreshed ? 'success' : 'warning');
        } catch(e) { showNotice(e.message, 'error'); }
        finally { finish(); }
      }); actions.append(remove);
    }
    row.append(actions); list.append(row);
  }
  if (!messages.length) list.append(node('p', 'Nessun messaggio per questa imbarcazione.', 'muted'));
}
function changeBoat() {
  request++; reply = null; before = null; messages = []; snapshot = ''; loadedBoat='';permissions={};accessRevision=null;
  $('discussion-reply').hidden = true; $('discussion-reply-text').textContent=''; $('discussion-log').replaceChildren(); $('discussion-text').value = '';
  syncDiscussionAvailability(false);$('discussion-older').hidden=true;
  $('discussion-new').hidden = true;
  $('discussion-status').textContent = boat ? 'Caricamento messaggi…' : 'Scegli un’imbarcazione per consultare i messaggi.';
  fitComposer();
  if (boat&&user?.discussion_access?.available) return load();
}
export async function activateDiscussion() {
  if (!user?.discussion_access?.available) return;
  if (!initialized) {
    initialized = true;
    const host = $('fleet-reports'); for (const child of [...host.children]) child.hidden = true;
    const shell = node('section', '', 'discussion-surface');
    shell.innerHTML = `<div class="field" hidden><label for="discussion-boat">Discussione imbarcazione</label><select id="discussion-boat"><option value="">Scegli un’imbarcazione</option></select></div><p id="discussion-status" class="muted" role="status">Scegli un’imbarcazione</p><button id="discussion-older" class="btn btn-secondary btn-sm" type="button" hidden>Messaggi precedenti</button><div id="discussion-log" class="discussion-log" role="log" aria-label="Messaggi della discussione" aria-live="polite"></div><button id="discussion-new" class="btn btn-secondary btn-sm" type="button" hidden>Nuovi messaggi</button><form id="discussion-compose"><div id="discussion-reply" class="discussion-reply" hidden><span id="discussion-reply-text"></span><button id="discussion-reply-cancel" type="button" aria-label="Annulla risposta">×</button></div><label for="discussion-text" class="muted">Messaggio</label><textarea id="discussion-text" rows="2" minlength="2" maxlength="2000" required disabled aria-describedby="discussion-audience" placeholder="Scrivi ai colleghi…"></textarea><p id="discussion-audience" class="measurement-meta">Visibile ai colleghi autorizzati alle Discussioni (comandanti e ispettori).</p><button id="discussion-send" class="btn btn-primary" type="submit" disabled>Invia</button></form><details class="meteo-sources-details"><summary>Informazioni sui messaggi</summary><p class="muted">Non sostituisce i canali ufficiali. Solo badge grafici all’interno dell’app, senza notifiche esterne o suoni. Conservazione: 30 giorni dopo la risposta più recente della catena. Ogni risposta rinnova la durata della catena.</p></details>`;
    host.append(shell);
    const history = node('div', '', 'discussion-history');
    for (const id of ['discussion-older','discussion-log','discussion-new']) history.append($(id));
    shell.insertBefore(history, $('discussion-compose'));
    syncDiscussionAvailability(false);
    $('discussion-text').addEventListener('input', fitComposer);
    // Un cambio di larghezza (telefono ruotato, pannello aperto) cambia le righe.
    let lastWidth = 0;
    const observer = new ResizeObserver(entries => {
      const width = entries[0].contentRect.width;
      if (width !== lastWidth) { lastWidth = width; fitComposer(); }
    });
    observer.observe($('discussion-compose'));
    $('discussion-boat').addEventListener('change', () => { boat = $('discussion-boat').value;document.dispatchEvent(new CustomEvent('discussionboatselected',{detail:boat}));changeBoat(); });
    $('discussion-older').addEventListener('click', () => load(true));
    $('discussion-log').addEventListener('scroll', event => {
      const list = event.currentTarget;
      if (!$('discussion-new').hidden && list.scrollHeight - list.scrollTop - list.clientHeight < 70) {
        $('discussion-new').hidden = true;
        markRead();
      }
    });
    $('discussion-reply-cancel').addEventListener('click', () => { if (sending) return; reply = null; $('discussion-reply').hidden = true; $('discussion-reply-text').textContent='';syncDiscussionAvailability(loadedBoat===boat); });
    $('discussion-new').addEventListener('click', () => { $('discussion-log').scrollTop = $('discussion-log').scrollHeight; $('discussion-new').hidden = true; markRead(); });
    $('discussion-compose').addEventListener('submit', async event => {
      event.preventDefault(); if (sending || !boat || loadedBoat!==boat||!(reply!==null?permissions.reply:permissions.publish)) return;
      const body = $('discussion-text').value.trim(); if (body.length < 2) return;
      const finish = beginAction($('discussion-send'), 'Invio…', [$('discussion-text'), $('discussion-boat'), $('discussion-reply-cancel')]);
      if (!finish) return;
      sending = true;
      const selected = boat, replyTo = reply;
      try {
        await api('messages', { method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ boat_id:Number(selected), body, reply_to:replyTo }) });
        let refreshed = true;
        if (selected === boat) { $('discussion-text').value = ''; fitComposer(); reply = null; $('discussion-reply').hidden = true; $('discussion-reply-text').textContent=''; snapshot = ''; refreshed = await load(); $('discussion-log').scrollTop = $('discussion-log').scrollHeight; markRead(); }
        notifyChange();
        await refreshBoats().catch(() => {});
        showNotice(refreshed ? 'Messaggio inviato. Discussione aggiornata.' : 'Messaggio inviato. La discussione si aggiornerà appena torna la connessione.', refreshed ? 'success' : 'warning');
      } catch(e) { showNotice(e.message, 'error'); }
      finally { sending = false; finish(); syncDiscussionAvailability(loadedBoat===boat&&Boolean(boat)); }
    });
    timer = setInterval(() => { if (!document.hidden && !$('fleet-reports').hidden && !document.querySelector('[data-view="flotta"]').hidden) load(); }, 15000);
    window.addEventListener('pagehide', () => { clearInterval(timer); observer.disconnect(); }, {once:true});
  }
  try {
    await refreshBoats();
    // L'apertura dalla scheda può scegliere la barca prima di montare la chat.
    // In quel caso changeBoat non è ancora passato dai controlli del compositore.
    if (!sending) syncDiscussionAvailability(loadedBoat===boat&&Boolean(boat));
    if (boat) {
      if(loadedBoat!==boat)$('discussion-status').textContent='Caricamento messaggi…';
      await load();
    } else $('discussion-status').textContent='Scegli un’imbarcazione per consultare i messaggi.';
  } catch(e) { $('discussion-status').textContent = e.message; }
}
