import {crewCodesHTML,crewHandoverHTML} from './crew-ui.js?v=5';
import {hhmm,personnelAt,railTrack,routeStyle,secondsForService,timedPositionAt,tripHandovers,veniceClock,TRIP_DETAIL_INTERVAL} from './schedule-motion.js?v=5';
import {getTripAlerts} from './machine-assignments-ui.js?v=20';
import {transitAlertCopy} from './transit-alert-copy.js';
import {boatAt,boatSummary} from './machine-boat-display.js';

const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const sprite=(name,cls='ic sm')=>'<svg class="'+cls+'" aria-hidden="true"><use href="/icons/sprite.svg#i-'+name+'"/></svg>';
// Resolve the actual theme-adjusted rail color (including color-mix in dark mode).
// Choose the stronger of black and white by WCAG relative luminance.
function railIconColor(value){
 const rgb=value.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
 const srgb=value.match(/^color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
 const channels=rgb?rgb.slice(1,4).map(n=>Number(n)/255):srgb?srgb.slice(1,4).map(Number):null;
 if(!channels)return null;
 const [r,g,b]=channels.map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);
 const lum=.2126*r+.7152*g+.0722*b;
 return (lum+.05)/.05>=1.05/(lum+.05)?'#000000':'#ffffff';
}
// One component, scoped to its host. No geographic data, Leaflet or network request.
export function mountTripDetail(root,item,{onClose,onCenter,autoTick=false}={}){
 const trip=item.trip,route=item.routes?.find(r=>r.id===trip.routeId)||{},prefix=root.id;
 const version={feedId:item.feedId,dataRevision:item.dataRevision};
 const stops=railTrack(trip),events=tripHandovers(trip.duties,stops);
 const handovers=new Map(events.map(event=>[event.time,event]));
 const handoverAt=stop=>handovers.get(hhmm(stop.time));
 const otherEvents=events.filter(event=>!event.stopName);
 const id=part=>prefix+'-'+part;
 root.innerHTML='<div class="schedule-rail-title"><h2 id="'+id('title')+'">Dettaglio corsa</h2><button id="'+id('close')+'" class="detail-control" type="button" aria-label="Chiudi dettaglio corsa">'+sprite('close')+'</button></div>'+
 '<div class="schedule-rail-content"><div class="schedule-rail-head"><div class="schedule-rail-head-main"><div class="schedule-rail-tags"><span class="schedule-route-label" style="'+routeStyle(route)+'">'+esc(route.shortName||trip.routeId)+'</span><span class="schedule-rail-machine">Macchina '+esc(trip.machineShift||'non associata')+'</span></div><strong class="schedule-rail-destination">'+esc(trip.origin)+' → '+esc(trip.destination)+'</strong><small id="'+id('boat')+'">'+esc(boatSummary(trip.boatBands))+'</small><div id="'+id('crew')+'" class="crew-code-line"></div><small>Posizione stimata da orario, non GPS</small><div id="'+id('general-notes')+'" hidden></div></div>'+
 (onCenter?'<div class="schedule-rail-actions"><button id="'+id('center')+'" class="detail-control" type="button" aria-label="Ricentra corsa">'+sprite('map')+'<span>Ricentra</span></button></div>':'')+'</div>'+
 '<div id="'+id('timeline')+'" class="schedule-rail-timeline" style="'+routeStyle(route)+'"><div id="'+id('line')+'" class="schedule-rail-line" aria-hidden="true"></div><div id="'+id('travel')+'" class="schedule-rail-travel" aria-hidden="true" hidden></div><div id="'+id('vehicle')+'" class="schedule-rail-vehicle" aria-hidden="true" hidden>'+sprite('boat','ic schedule-rail-boat-icon')+'</div>'+
 stops.map(stop=>'<div class="schedule-rail-stop"><span class="schedule-rail-dot" aria-hidden="true"></span><div class="schedule-rail-stop-main"><div class="schedule-rail-stop-name"><strong>'+esc(stop.name)+'</strong></div>'+(handoverAt(stop)?'<span class="schedule-handover-frame"><small class="schedule-handover">'+crewHandoverHTML(handoverAt(stop),trip.duties,item.date,trip.id,version)+'</small></span>':'')+'</div><time>'+esc(hhmm(stop.time))+'</time></div>').join('')+'</div>'+
 (otherEvents.length?'<div class="crew-other-handovers"><h4>Altri avvicendamenti</h4>'+otherEvents.map(event=>'<p>'+esc(event.time)+' · '+crewHandoverHTML(event,trip.duties,item.date,trip.id,version)+'</p>').join('')+'</div>':'')+'</div>';
 root.hidden=false;
 root.dataset.tripId=trip.id;root.dataset.serviceDate=item.date;
 const el=part=>root.querySelector('#'+id(part));
 const timeline=el('timeline'),line=el('line'),vehicle=el('vehicle'),travel=el('travel'),host=el('crew'),boat=el('boat');
 const rows=[...timeline.querySelectorAll('.schedule-rail-stop')];
 let destroyed=false,alertsKey=null,crewKey=null,current=item,position=null,completed=false,lastRailColor='';
 function updateContrast(){const color=getComputedStyle(travel).backgroundColor;if(color===lastRailColor)return;lastRailColor=color;const ink=railIconColor(color);if(ink)timeline.style.setProperty('--rail-icon-color',ink);else timeline.style.removeProperty('--rail-icon-color');}
 const visible=()=>!destroyed&&!root.hidden&&root.getClientRects().length>0&&!document.hidden;
 function draw(){
  if(!visible())return;
  updateContrast();
  const first=rows[0],last=rows.at(-1);
  if(!first||!last){line.hidden=true;vehicle.hidden=true;travel.hidden=true;return;}
  const origin=timeline.getBoundingClientRect();
  const center=row=>{const dot=row.querySelector('.schedule-rail-dot').getBoundingClientRect();return{x:dot.left-origin.left+dot.width/2,y:dot.top-origin.top+dot.height/2};};
  const start=center(first),end=center(last);
  line.hidden=false;line.style.left=start.x+'px';line.style.top=start.y+'px';line.style.height=Math.max(0,end.y-start.y)+'px';
  const a=position&&rows[stops[position.stopIndex]?.railIndex],b=position&&(rows[stops[position.stopIndex+1]?.railIndex]||a);
  if(!a||!b){
   vehicle.hidden=true;travel.hidden=!completed;
   if(completed){travel.style.left=start.x+'px';travel.style.top=start.y+'px';travel.style.height=Math.max(0,end.y-start.y)+'px';}
   return;
  }
  const y=center(a).y+(center(b).y-center(a).y)*position.fraction;
  vehicle.hidden=false;travel.hidden=false;
  vehicle.style.left=start.x+'px';vehicle.style.top=y+'px';
  travel.style.left=start.x+'px';travel.style.top=start.y+'px';travel.style.height=Math.max(0,y-start.y)+'px';
 }
 function update(next=current,clock=veniceClock()){
  if(destroyed)return;current=next;
  if(!visible())return;
  const seconds=secondsForService(item.date,clock);
  position=timedPositionAt(stops,seconds);
  completed=Number.isFinite(seconds)&&seconds>stops.at(-1)?.seconds&&!!timedPositionAt(stops,stops.at(-1)?.seconds);
  const personnel=personnelAt(current.trip,position?seconds:null),key=personnel.codes.join('|')+'|'+personnel.uncertain;
  if(key!==crewKey&&!host.contains(document.activeElement)){crewKey=key;host.innerHTML=(personnel.uncertain?'Cambio da verificare: ':'Personale ')+crewCodesHTML(personnel.codes,item.date,trip.id,version);}
  const summary=boatSummary(current.trip.boatBands),at=position?boatAt(current.trip.boatBands,seconds,{arrival:true}):null;
  const boatText=at&&summary!==at?'Barca prevista adesso: '+at+' · '+summary:summary;
  if(boat.textContent!==boatText)boat.textContent=boatText;
  const target=position?(position.fraction>0&&stops[position.stopIndex+1]?position.stopIndex+1:position.stopIndex):-1;
  rows.forEach((row,index)=>{row.classList.toggle('is-passed',completed||!!position&&stops[index].seconds<seconds);row.classList.toggle('is-next',index===target);if(index===target)row.setAttribute('aria-current','step');else row.removeAttribute('aria-current');});
  draw();
 }
 function updateAlerts(){
  if(destroyed)return;
  const alerts=getTripAlerts(item.date,trip.id,item.feedId,item.dataRevision);
  const key=JSON.stringify(alerts.map(alert=>[alert.status,transitAlertCopy(alert)]));if(key===alertsKey)return;alertsKey=key;
  const general=el('general-notes');general.replaceChildren();
  rows.forEach(row=>row.querySelectorAll('.schedule-rail-transit-note').forEach(note=>note.remove()));
  for(const alert of alerts){
   const copy=transitAlertCopy(alert);
   const matching=copy.stop?rows.filter((row,index)=>String(stops[index]?.name||'').toLocaleLowerCase('it').includes(copy.stop.toLocaleLowerCase('it'))):[];
   for(const target of matching.length?matching.map(row=>row.querySelector('.schedule-rail-stop-main')):[general]){
    const note=document.createElement('small');note.className='schedule-rail-transit-note';note.dataset.alert=alert.status;
    note.innerHTML=sprite('alert');note.append(document.createTextNode(copy.short));target.append(note);
   }
  }
  general.hidden=!general.childElementCount;draw();
 }
 host.addEventListener('focusout',()=>queueMicrotask(()=>update()));
 el('close').addEventListener('click',onClose);
 if(onCenter)el('center').addEventListener('click',onCenter);
 document.addEventListener('transitalertschange',updateAlerts);
 const onVisibility=()=>update();document.addEventListener('visibilitychange',onVisibility);
 const observer=new ResizeObserver(()=>{update();});observer.observe(timeline);observer.observe(root);
 const themeObserver=new MutationObserver(()=>{if(visible())updateContrast();});themeObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
 const timer=autoTick?setInterval(()=>update(),TRIP_DETAIL_INTERVAL):null;
 updateAlerts();update();
 return {update,alignCurrent(){if(!visible()||vehicle.hidden)return;const r=root.getBoundingClientRect(),v=vehicle.getBoundingClientRect();root.scrollTop=Math.max(0,root.scrollTop+v.top+v.height/2-r.top-root.clientHeight*.62);},destroy(){if(destroyed)return;destroyed=true;clearInterval(timer);observer.disconnect();themeObserver.disconnect();document.removeEventListener('transitalertschange',updateAlerts);document.removeEventListener('visibilitychange',onVisibility);root.hidden=true;root.replaceChildren();delete root.dataset.tripId;delete root.dataset.serviceDate;}};
}
