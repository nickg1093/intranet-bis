import { setupShiftPickers, toIsoDate, formatDate } from './shift-pickers.js';
const $=id=>document.getElementById('swap-'+id);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
const btn=(text,action,primary=false)=>{const b=node('button',text,'btn '+(primary?'btn-primary':'btn-secondary'));b.type='button';b.addEventListener('click',()=>run(action));return b;};
const fmt=v=>formatDate(v)||'';
const role=v=>v==='captain'?'Comandante':'Marinaio';
const min=v=>v==null?'—':Math.floor(v/60)+'h '+String(v%60).padStart(2,'0')+'m';
const states={open:'Aperta',agreed:'Accordo tra colleghi',closed:'Conclusa',cancelled:'Annullata',pending:'Proposta in attesa',rejected:'Rifiutata',withdrawn:'Ritirata',approved:'Esito positivo dichiarato da entrambi',refused:'Esito negativo dichiarato'};
let data=null,consent=null,catalog=[],tab='board',proposal=null,pending=null,busy=false;
async function api(path='',method='GET',body){
 const r=await fetch('/api/shift-swaps'+path,{method,cache:'no-store',headers:body?{'Content-Type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
 if(r.status===401){location.replace('/login.html');throw Error('Sessione scaduta.');}
 const j=await r.json();if(!r.ok){const e=Error(j.error||'Operazione non riuscita.');e.status=r.status;throw e;}return j;
}
function status(s){$('status').textContent=s;}
async function run(fn){if(busy)return;busy=true;status('');try{await fn();}catch(e){status(e.message||'Operazione non riuscita.');}finally{busy=false;}}
function choice(){return consent.state.choice;}
async function loadConsent(){
 consent=await api('/consent');
 $('policy').textContent=consent.policy.text;
 $('choice-state').textContent='Versione '+consent.policy.version+' · Stato: '+({accept:'Attivo',deny:'Rifiutato',revoke:'Revocato',unset:'Da esprimere'}[choice()]||'Da esprimere')+(consent.state.created_at?' · '+new Date(consent.state.created_at.replace(' ','T')+'Z').toLocaleString('it-IT',{timeZone:'Europe/Rome',hour12:false}):'');
 $('consent').hidden=choice()==='accept'&&consent.eligible;
 $('accept').hidden=!consent.eligible||choice()==='accept';$('deny').hidden=choice()==='accept'||consent.state.previous==='accept';$('revoke').hidden=consent.state.previous!=='accept'&&choice()!=='accept';
 $('main').hidden=choice()!=='accept'||!consent.eligible;
 if(!consent.eligible)status('BETA riservata a Comandanti e Marinai approvati.');
 if(!$('main').hidden){catalog=await api('/catalog');fillLines();await refresh();}
}
async function setConsent(c){
 if(c==='revoke'&&!confirm('Revocare il consenso? Richieste, proposte e storico collegati verranno rimossi anche dalla vista degli altri partecipanti. Il calendario personale non sarà modificato.'))return;
 await api('/consent','PUT',{choice:c,version:consent.policy.version,hash:consent.hash});data=null;$('list').replaceChildren();$('editor').hidden=true;await loadConsent();
}
function fillLines(){
 const lines=[...new Set(catalog.map(x=>x.line))].sort();
 for(const id of ['filter-line','wanted-line']){const el=$(id),old=el.value;el.replaceChildren(new Option(id==='filter-line'?'Tutte':'Qualsiasi',''),...lines.map(x=>new Option(x,x)));el.value=old;}
}
async function refresh(){
 data=await api();$('matching').checked=!!data.preferences.matching;$('calendar-check').checked=!!data.preferences.calendar_check;
 $('calendar-check').disabled=!data.calendar||!$('matching').checked;$('load-calendar').disabled=!data.calendar;$('use-calendar').disabled=!data.calendar;
 render();
}
function offerText(o){return o.kind==='vacation'?'Ferie '+fmt(o.from)+' – '+fmt(o.to):o.code+' · '+fmt(o.from)+' · '+o.start_time+'–'+o.end_time+(o.end_time<=o.start_time?' (+1 giorno)':'')+' · '+o.line;}
function wantedText(w){return (w.mode==='same'?'Stessa giornata':w.mode==='open'?'Ricerca aperta':fmt(w.from)+' – '+fmt(w.to))+(w.start?' · dalle '+w.start:'')+(w.end?' · entro '+w.end:'')+(w.line?' · '+w.line:'');}
function pairText(a,b){const wrap=node('div',null,'swap-pair');for(const [label,text] of [['Offre',a],['Cerca / riceve',b]]){const box=node('div');box.append(node('strong',label),node('p',text));wrap.append(box);}return wrap;}
function compare(c){
 const wrap=node('div');wrap.append(node('h3','Confronto indicativo'));
 const t=node('table',null,'swap-preview-table'),h=node('tr');for(const v of ['Voce','Attuale','Proposto'])h.append(node('th',v));t.append(h);
 const a=c.offered,b=c.incoming;
 const rs=a.kind==='vacation'? [['Giorni di calendario',a.calendar_days,b.calendar_days]]:[['Presenza',min(a.presence_minutes),min(b.presence_minutes)],['Ore retribuite',min(a.paid_minutes),min(b.paid_minutes)],['Eccedenza',min(a.overtime),min(b.overtime)],['Carenza',min(a.shortfall),min(b.shortfall)],['Notturno',min(a.night),min(b.night)],['Indennità suggerite',a.allowances.join(', ')||'Nessuna',b.allowances.join(', ')||'Nessuna']];
 for(const r of rs){const row=node('tr');for(const v of r)row.append(node('td',v));t.append(row);}
 wrap.append(t);
 if(a.kind==='work'){const diff=b.paid_minutes-a.paid_minutes;wrap.append(node('p','Differenza ore retribuite: '+(diff>=0?'+':'−')+min(Math.abs(diff))));}
 wrap.append(node('p',a.kind==='vacation'?'Non sono calcolate le ferie contrattuali effettivamente scalate.':'Stime del singolo turno, non importi economici o conteggio mensile definitivo.','muted'));
 return wrap;
}
function filtered(r){
 const o=r.offer,date=toIsoDate($('filter-date').value),month=$('filter-month').value.trim(),kind=$('filter-kind').value,line=$('filter-line').value,time=$('filter-time').value;
 if(date&&(date<o.from||date>o.to))return false;
 if(month){const m=/^(0[1-9]|1[0-2])\/(\d{4})$/.exec(month);if(!m)return false;const key=m[2]+'-'+m[1];if(o.from.slice(0,7)>key||o.to.slice(0,7)<key)return false;}
 if(kind&&o.kind!==kind||line&&o.line!==line)return false;
 if(time&&(o.kind!=='work'||(time==='morning'&&o.start_time>='12:00')||(time==='afternoon'&&(o.start_time<'12:00'||o.start_time>='18:00'))||(time==='evening'&&o.start_time<'18:00')))return false;
 return true;
}
function reqCard(r,mine){
 const card=node('article',null,'surface swap-item');
 card.append(node('h3',r.offer.kind==='vacation'?'Ferie programmate':r.offer.code+' · '+r.offer.line),node('p',r.owner.name+' · '+role(r.owner.qualification)),pairText(offerText(r.offer),wantedText(r.wanted)));
 if(r.offer.kind==='work')card.append(node('p',[r.offer.pontile&&'Cambio: '+r.offer.pontile,r.offer.cavana&&'Cavana: '+r.offer.cavana].filter(Boolean).join(' · '),'muted'));
 const a=node('div',null,'swap-actions');
 if(mine){a.append(node('strong',r.expired&&r.status==='open'?'Scaduta':states[r.status]));if(r.status==='open')a.append(btn('Annulla',async()=>{if(confirm('Annullare questa richiesta?')){await api('/requests/'+r.id+'/cancel','POST',{});await refresh();}}));}
 else a.append(btn('Proponi cambio',()=>openEditor(r),true));
 card.append(a);return card;
}
function proposalCard(p){
 const c=node('article',null,'surface swap-item');c.append(node('h3',states[p.status]||p.status),node('p','Con '+(p.isOwner?p.proposer.name:p.owner.name)),pairText(offerText(p.offered),offerText(p.incoming)),compare(p.comparison));
 const a=node('div',null,'swap-actions');
 const act=async action=>{await api('/proposals/'+p.id+'/action','POST',{action});await refresh();};
 if(p.status==='pending'){if(p.isOwner){a.append(btn('Conferma accordo',async()=>{if(confirm('Accettare la proposta? Non costituisce autorizzazione aziendale.'))await act('accept');},true),btn('Rifiuta',()=>act('reject')));}else a.append(btn('Ritira',()=>act('withdraw')));}
 if(['agreed','approved','refused'].includes(p.status)){
  const s='Richiesta di cambio '+(p.offered.kind==='vacation'?'ferie programmate':'turno')+'\n'+p.owner.name+' e '+p.proposer.name+'\n'+(p.isOwner?p.owner.name:p.proposer.name)+' offre: '+offerText(p.offered)+'\n'+(p.isOwner?p.proposer.name:p.owner.name)+' offre: '+offerText(p.incoming)+'\nAccordo tra colleghi; si chiede verifica e autorizzazione dell’ufficio competente.';
  a.append(btn('Copia riepilogo',async()=>{if(navigator.clipboard){await navigator.clipboard.writeText(s);status('Riepilogo copiato.');}else{const area=node('textarea');area.value=s;c.append(area);area.select();status('Seleziona e copia il riepilogo.');}}));
 }
 if(p.status==='agreed'){c.append(node('p','Esito personale: '+(p.own_outcome||'in attesa')+' · collega: '+(p.other_outcome||'in attesa')));if(!p.own_outcome)a.append(btn('Autorizzazione ricevuta',async()=>{if(confirm('Dichiari di aver ricevuto la conferma aziendale effettiva?'))await act('company_yes');},true),btn('Esito negativo',async()=>{if(confirm('Registrare esito negativo?'))await act('company_no');}));}
 if(p.status==='approved'){
  if(p.applied)c.append(node('p','Calendario personale aggiornato.'));
  else if(data.calendar&&p.offered.kind==='work'&&!p.expired)a.append(btn('Verifica aggiornamento calendario',async()=>{
   const preview=await api('/proposals/'+p.id+'/calendar-preview','POST',{});
   if(preview.already){await refresh();return;}
   const review=preview.changes.map(x=>fmt(x.date)+': '+x.from+' → '+x.to+(x.start?' ('+x.start+'–'+x.end+')':'')).join('\n');
   if(confirm('Confermi queste modifiche al solo calendario personale, corrispondenti al prospetto autorizzato?\n\n'+review+'\n\nLe serie future e le note delle date non cambiano.')){
    await api('/proposals/'+p.id+'/calendar','POST',{token:preview.token});await refresh();
   }
  },true));
  else c.append(node('p','Per periodi di ferie o date trascorse verifica il nuovo prospetto e aggiorna manualmente il tuo calendario personale.','muted'));
 }
 c.append(a);return c;
}
function render(){
 if(!data)return;
 const list=$('list');list.replaceChildren();
 const matching=tab==='compatible';
 if(matching&&!data.preferences.matching)list.append(node('p','Attiva il matching nelle preferenze per vedere le corrispondenze.'));
 const items=(tab==='mine'?data.mine:matching?data.compatible:data.board).filter(filtered);
 if(!items.length)list.append(node('p','Nessuna richiesta per i filtri selezionati.'));
 for(const r of items)list.append(reqCard(r,tab==='mine'));
 if(tab==='mine'){list.append(node('h2','Proposte e accordi'));if(!data.proposals.length)list.append(node('p','Nessuna proposta.'));for(const p of data.proposals)list.append(proposalCard(p));}
}
function codes(){
 const date=toIsoDate($('from').value),old=$('code').value,items=catalog.filter(t=>date&&(!t.from||t.from<=date)&&(!t.to||t.to>=date));
 $('code').replaceChildren(new Option('Seleziona turno',''),...items.map(t=>new Option(t.code+' · '+t.line+' · '+t.start+'–'+t.end,t.code)));if(items.some(x=>x.code===old))$('code').value=old;
}
function formVisibility(){
 const vacation=$('kind').value==='vacation';
 $('to-wrap').hidden=!vacation;$('code-wrap').hidden=vacation;$('to').required=vacation;$('code').required=!vacation;
 const same=$('mode').querySelector('[value=same]');same.disabled=vacation;if(vacation&&$('mode').value==='same')$('mode').value='dates';
 const dates=$('mode').value==='dates'&&!proposal;
 $('wanted-from-wrap').hidden=!dates;$('wanted-to-wrap').hidden=!dates;$('wanted-from').required=dates;
 for(const id of ['wanted-line-wrap','start-wrap','end-wrap'])$(id).hidden=vacation;
 for(const id of ['wanted-from','wanted-to','start','end','wanted-line'])$(id).disabled=!!proposal;
 codes();
}
function openEditor(r=null){
 proposal=r;pending=null;$('form').reset();$('preview').hidden=true;$('preview').replaceChildren();$('editor-title').textContent=r?'Proponi un cambio':'Pubblica richiesta';$('wanted').hidden=!!r;$('kind').disabled=!!r;
 if(r)$('kind').value=r.offer.kind;
 $('submit').textContent=r?'Verifica proposta':'Pubblica';$('calendar-items').hidden=true;
 $('editor').hidden=false;formVisibility();$('editor').scrollIntoView({block:'start'});$('from').focus();
}
function payload(){
 const kind=$('kind').value,from=toIsoDate($('from').value),to=kind==='vacation'?toIsoDate($('to').value):from;
 if(!from||!to)throw Error('Inserisci date valide.');
 const offer={kind,from,to,code:$('code').value};
 const body={offer,calendar:$('use-calendar').checked};
 if(!proposal){const mode=$('mode').value;body.wanted={mode,from:toIsoDate($('wanted-from').value),to:toIsoDate($('wanted-to').value),line:$('wanted-line').value,start:$('start').value,end:$('end').value};}
 return body;
}
async function submit(){
 const body=payload(),signature=JSON.stringify(body);
 if(!pending||pending.signature!==signature){pending={signature,id:crypto.randomUUID(),reviewed:false};}
 if(proposal&&!pending.reviewed){
  const c=await api('/requests/'+proposal.id+'/preview','POST',body);
  $('preview').replaceChildren(compare(c));$('preview').hidden=false;pending.reviewed=true;$('submit').textContent='Invia e conferma proposta';return;
 }
 if(!confirm(proposal?'Confermi la disponibilità allo scambio proposto, subordinato all’autorizzazione aziendale?':'Pubblicare la richiesta visibile ai colleghi compatibili?'))return;
 await api(proposal?'/requests/'+proposal.id+'/proposals':'/requests','POST',{...body,id:pending.id});
 $('editor').hidden=true;pending=null;tab='mine';setTabs();await refresh();status('Operazione confermata.');
}
function setTabs(){for(const b of document.querySelectorAll('[data-tab]'))b.setAttribute('aria-pressed',String(b.dataset.tab===tab));render();}
setupShiftPickers([['swap-filter-date','date'],['swap-from','date'],['swap-to','date'],['swap-wanted-from','date'],['swap-wanted-to','date'],['swap-start','time'],['swap-end','time']]);
for(const id of ['accept','deny','revoke'])$(id).addEventListener('click',()=>run(()=>setConsent(id)));
$('show-policy').addEventListener('click',()=>{$('consent').hidden=false;$('consent').scrollIntoView();});
$('new').addEventListener('click',()=>openEditor());
$('refresh').addEventListener('click',()=>run(refresh));
$('cancel-editor').addEventListener('click',()=>{$('editor').hidden=true;pending=null;});
$('form').addEventListener('submit',e=>{e.preventDefault();run(submit);});
for(const id of ['kind','mode','from'])$(id).addEventListener('change',formVisibility);
for(const id of ['filter-date','filter-month','filter-kind','filter-line','filter-time'])$(id).addEventListener('input',render);
$('filter-date').addEventListener('change',render);
for(const b of document.querySelectorAll('[data-tab]'))b.addEventListener('click',()=>{tab=b.dataset.tab;setTabs();});
$('matching').addEventListener('change',()=>{$('calendar-check').disabled=!data?.calendar||!$('matching').checked;if(!$('matching').checked)$('calendar-check').checked=false;});
$('save-prefs').addEventListener('click',()=>run(async()=>{await api('/preferences','PUT',{matching:$('matching').checked,calendar_check:$('calendar-check').checked});await refresh();status('Preferenze salvate.');}));
$('load-calendar').addEventListener('click',()=>run(async()=>{
 const from=toIsoDate($('from').value);if(!from)throw Error('Indica la data iniziale da cercare nel calendario.');
 const to=$('kind').value==='vacation'?toIsoDate($('to').value)||from:from;
 const r=await fetch('/api/shifts?from='+encodeURIComponent(from)+'&to='+encodeURIComponent(to),{cache:'no-store'});
 if(!r.ok)throw Error('Calendario non disponibile.');
 const j=await r.json(),items=j.items.filter(x=>['work','vacation'].includes(x.kind)&&(!proposal||x.kind===proposal.offer.kind));
 $('calendar-items').replaceChildren(new Option('Seleziona voce',''),...items.map(x=>new Option(fmt(x.shift_date)+' · '+x.code,JSON.stringify({kind:x.kind,from:x.shift_date,code:x.code}))));
 $('calendar-items').hidden=false;if(!items.length)status('Nessuna voce di lavoro o ferie in queste date.');
}));
$('calendar-items').addEventListener('change',()=>{
 if(!$('calendar-items').value)return;const item=JSON.parse($('calendar-items').value);
 $('kind').value=item.kind;$('from').value=fmt(item.from);if(item.kind==='vacation'&&!toIsoDate($('to').value))$('to').value=fmt(item.from);
 formVisibility();if(item.kind==='work')$('code').value=item.code;$('use-calendar').checked=true;
});
run(loadConsent);
// Only the dedicated page refreshes its lists; no global badge, polling or
// service worker change. Do not replace form inputs or unsaved preferences.
async function autoRefresh(){
 if(document.hidden||busy||!data||!$('editor').hidden||$('main').hidden)return;
 busy=true;
 try{data=await api();render();}
 catch(e){if(e.status===403){data=null;$('list').replaceChildren();$('editor').hidden=true;await loadConsent();}}
 finally{busy=false;}
}
setInterval(()=>void autoRefresh(),45000);
document.addEventListener('visibilitychange',()=>{if(!document.hidden)void autoRefresh();});
window.addEventListener('online',()=>void autoRefresh());
