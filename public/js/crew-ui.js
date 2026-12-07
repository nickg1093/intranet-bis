// Names live only in the active shared consultation panel. Never persisted.
import {openDetailDialog,openDetailPanel,closeDetailDialog} from './detail-dialog.js?v=2';
import {formatCivilDate} from './date-format.js';
import {HANDOVER_LABELS} from './schedule-motion.js?v=4';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
let enabled=false,ready=false,request=0,controller=null;
const panel=()=>document.getElementById('crew-panel'),result=()=>document.getElementById('crew-result');
const valid=(code,date,trip)=>/^[A-Z0-9]{1,32}$/.test(code||'')&&/^\d{4}-\d{2}-\d{2}$/.test(date||'')&&typeof trip==='string'&&trip.length>0;
export function crewCodeHTML(code,date,trip,at='',version={}){
 if(!valid(code,date,trip))return esc(code);
 return '<button type="button" class="shift-control crew-code" data-crew-code="'+esc(code)+'" data-crew-date="'+esc(date)+'" data-crew-trip="'+esc(trip)+'" data-crew-at="'+esc(at)+'" data-crew-feed="'+esc(version.feedId||'')+'" data-crew-revision="'+esc(version.dataRevision||'')+'" data-crew-key="'+esc([date,trip,code,at].join('|'))+'" aria-haspopup="dialog" aria-label="Equipaggio da calendario, turno '+esc(code)+(at?', avvicendamento '+esc(at):'')+'"'+(enabled?'':' disabled')+'>'+esc(code)+'</button>';
}
export function crewCodesHTML(codes,date,trip,version={}){
 const items=[...new Set(codes.filter(Boolean))];return items.length?items.map(code=>crewCodeHTML(code,date,trip,'',version)).join(' / '):'Turno non associato';
}
export function crewHandoverHTML(event,duties,date,trip,version={}){
 const parts=[];
 for(const [field,label] of Object.entries(HANDOVER_LABELS))for(const code of new Set((duties||[]).filter(d=>d[field]===event.time).map(d=>d.code)))parts.push(esc(label)+' '+crewCodeHTML(code,date,trip,event.time,version));
 return (parts.length?parts.join(' · '):esc(event.text))+(event.uncertain?' · Cambio da verificare':'');
}
function element(tag,text,cls){const node=document.createElement(tag);if(text!=null)node.textContent=text;if(cls)node.className=cls;return node;}
const stateText={
 missing:'Non risulta dal calendario',
 incomplete:'Equipaggio potenzialmente incompleto',
 multiple:'Più di due persone associate · composizione da verificare',
 uncertain:'Assegnazione da verificare'
};
function namesList(people){
 const list=element('ul',null,'crew-people');
 for(const p of people)list.append(element('li',p.nome+' '+p.cognome));
 return list;
}
function render(data){
 const host=result();host.replaceChildren();
 const trip=data.trip;host.append(element('p',formatCivilDate(data.serviceDate)+' · Linea '+trip.line+' · Turno '+data.code,'measurement-meta'),element('h3',trip.origin+' → '+trip.destination));
 if(data.handover){
  const h=data.handover;host.append(element('h3',h.time+(h.stopName?' · '+h.stopName:' · Fermata da verificare')));
  for(const [key,label] of [['before','Prima del cambio'],['after','Dopo il cambio']]){
   const side=h[key],section=element('section',null,'crew-roles');section.append(element('h4',label));
   if(side?.people?.length)section.append(namesList(side.people));
   if(!side?.people?.length||stateText[side?.state])section.append(element('p',stateText[side?.state]||stateText.missing,'measurement-meta'));
   host.append(section);
  }
  const changes=element('section',null,'crew-roles');changes.append(element('h4','Variazioni'));
  for(const [key,field,side] of [['leaves','through','before'],['joins','from','after']]){
   const people=h[key],label=HANDOVER_LABELS[field];
   changes.append(element('p',label,'measurement-meta'));
   if(people.length)changes.append(namesList(people));
   else changes.append(element('p',h.state==='uncertain'?stateText.uncertain:h[side]?.state==='missing'||!h[side]?stateText.missing:'Nessuna variazione identificata','measurement-meta'));
  }
  host.append(changes);
  if(h.state==='uncertain')host.append(element('p','Assegnazione da verificare.','measurement-meta'));
  return;
 }
 host.append(element('h3','Equipaggio della tratta'));
 for(const s of data.segments){
  const section=element('section',null,'crew-roles');
  section.append(element('h4',s.from+'–'+s.to));
  const stops=[s.fromStop,s.toStop].filter(Boolean).join(' → ');if(stops)section.append(element('p',stops,'measurement-meta'));
  if(s.people.length)section.append(namesList(s.people));
  if(stateText[s.state])section.append(element('p',stateText[s.state],'measurement-meta'));
  host.append(section);
 }
}
function clear(){request++;controller?.abort();controller=null;result()?.replaceChildren();const status=document.getElementById('crew-status');if(status)status.textContent='';}
async function open(button){
 if(!enabled)return;
 const p=panel(),dialog=document.getElementById('crew-dialog'),parent=button.closest('dialog[open]');
 if(parent&&parent!==dialog){if(!openDetailPanel(parent,p,button))return;}else if(!openDetailDialog(dialog,button))return;
 clear();const token=request,abort=new AbortController();controller=abort;
 const status=document.getElementById('crew-status');status.textContent='Caricamento equipaggio…';
 const q=new URLSearchParams({date:button.dataset.crewDate,code:button.dataset.crewCode,trip:button.dataset.crewTrip});if(button.dataset.crewAt)q.set('at',button.dataset.crewAt);if(button.dataset.crewFeed)q.set('feedId',button.dataset.crewFeed);if(button.dataset.crewRevision)q.set('revision',button.dataset.crewRevision);
 try{const response=await fetch('/api/crew?'+q,{cache:'no-store',signal:abort.signal});if(!response.ok){const error=await response.json().catch(()=>null);throw Error(error?.code==='CREW_DATE_SCOPE'?error.error:response.status===403?'Consultazione non abilitata.':'Equipaggio non disponibile. Riprova.');}
  const data=await response.json();if(token!==request||!p.closest('dialog[open]'))return;
  if(button.dataset.crewFeed&&data.feedId!==button.dataset.crewFeed||button.dataset.crewRevision&&data.dataRevision!==button.dataset.crewRevision||data.code!==button.dataset.crewCode||data.serviceDate!==button.dataset.crewDate||data.trip?.id!==button.dataset.crewTrip||!Array.isArray(data.segments)||!data.segments.every(s=>Array.isArray(s.people))||button.dataset.crewAt&&(!data.handover||data.handover.time!==button.dataset.crewAt))throw Error('Risposta non corrispondente alla corsa.');
  render(data);status.textContent='';
 }catch(e){if(token===request&&e.name!=='AbortError')status.textContent=e.message||'Impossibile recuperare l’equipaggio.';}
}
export function initCrewUI(){
 if(ready)return;ready=true;
 document.getElementById('crew-dialog').addEventListener('detailclosed',clear);
 panel().addEventListener('detailclosed',clear);
 panel().querySelector('[data-crew-close]').addEventListener('click',()=>closeDetailDialog());
 document.addEventListener('click',e=>{const b=e.target.closest('button[data-crew-code]');if(!b||b.disabled)return;e.preventDefault();e.stopPropagation();void open(b);});
 // Capability controls presentation only; the server authorizes every lookup.
 void fetch('/api/crew/access',{cache:'no-store'}).then(r=>r.ok?r.json():null).then(data=>{enabled=data?.enabled===true;document.querySelectorAll('button[data-crew-code]').forEach(b=>b.disabled=!enabled);}).catch(()=>{});
}
