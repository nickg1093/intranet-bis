import {makeTrack,personnelAt,positionAt,routeStyle,secondsForService,veniceClock,TRIP_DETAIL_INTERVAL} from './schedule-motion.js?v=5';
import {mountTripDetail} from './schedule-trip-detail.js?v=1';
import {boatAt,markerBoatName} from './machine-boat-display.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const validColor = value => /^[0-9a-f]{6}$/i.test(value || '') ? `#${value}` : '#1763a6';
let leafletPromise, map, highlightLayer, markerLayer;
let schedule, geometry, mapBounds, previousTrips = [], active = false, timer;
const assignmentReadAt=new Map(),assignmentReads=new Set();
let selectedKey = null,filters={line:'',machine:'',duty:''};
const matches=trip=>(!filters.line||trip.routeId===filters.line)&&(!filters.machine||trip.machineShift===filters.machine)&&(!filters.duty||trip.duties?.some(d=>d.code===filters.duty));
let railDetail;
const markers = new Map(), tracks = new Map();

function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (!leafletPromise) leafletPromise = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.append(css);
    const script = document.createElement('script');
    script.src = '/vendor/leaflet/leaflet.js'; script.async = true;
    script.onload = () => window.L ? resolve(window.L) : reject(new Error('Libreria mappa non disponibile'));
    script.onerror = () => reject(new Error('Impossibile caricare la mappa'));
    document.head.append(script);
  });
  return leafletPromise;
}

function allTrips() {
  return schedule?[...schedule.trips.map(trip => ({ trip, date: schedule.serviceDate, geometry, routes:schedule.routes,feedId:schedule.feedId,dataRevision:schedule.dataRevision })), ...previousTrips]:[];
}
const keyOf = item => `${item.date}:${item.feedId||''}:${item.trip.id}`;
const routeOf = item => item.routes?.find(route => route.id === item.trip.routeId) || {};
function trackOf(item) {
  const key = keyOf(item);
  if (!tracks.has(key)) tracks.set(key, makeTrack(item.trip, item.geometry.shapes, item.geometry.stops));
  return tracks.get(key);
}

function createMap() {
  const L = window.L;
  const coordinates = Object.values(geometry.stops).filter(stop => Number.isFinite(stop.lat) && Number.isFinite(stop.lon))
    .map(stop => [stop.lat, stop.lon]);
  if (!coordinates.length) throw new Error('Coordinate delle fermate non presenti nel GTFS');
  const bounds = mapBounds=L.latLngBounds(coordinates).pad(0.14);
  map = L.map('schedule-map', { preferCanvas: true, zoomControl: true, maxBounds: bounds,
    maxBoundsViscosity: 1, maxZoom: 16, scrollWheelZoom: true });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
    maxZoom: 16, keepBuffer: 1, updateWhenZooming: false
  }).addTo(map);
  highlightLayer = L.layerGroup().addTo(map);
  markerLayer = L.layerGroup().addTo(map);
  map.on('zoomend', () => {
    $('schedule-map').classList.toggle('is-overview', map.getZoom() <= 12);
    tick();
  });
  const sizeMap = () => {
    if (!map || !$('schedule-map-panel') || $('schedule-map-panel').hidden) return;
    map.invalidateSize({ animate: false });
    map.setMinZoom(Math.min(16, Math.max(7, map.getBoundsZoom(mapBounds))));
    keepSelectedMarkerVisible();
  };
  new ResizeObserver(sizeMap).observe($('schedule-map'));
  map.fitBounds(bounds, { animate: false, maxZoom: 12 });
  $('schedule-map').classList.toggle('is-overview', map.getZoom() <= 12);
  sizeMap();
}

function removeMarker(key) {
  const marker = markers.get(key);
  if (marker) { marker.remove(); markers.delete(key); }
}

function railPadding() {
  const L = window.L;
  const mapRect = $('schedule-map').getBoundingClientRect();
  const railRect = $('schedule-rail').getBoundingClientRect();
  const right = railRect.left > mapRect.left + mapRect.width * .45 ? mapRect.right - railRect.left + 48 : 48;
  const bottom = railRect.top > mapRect.top + mapRect.height * .35 ? mapRect.bottom - railRect.top + 48 : 48;
  return { paddingTopLeft: L.point(48, 48), paddingBottomRight: L.point(right, bottom) };
}

function keepSelectedMarkerVisible() {
  if (!map || $('schedule-rail').hidden || !selectedKey) return;
  const marker = markers.get(selectedKey);
  if (marker) map.panInside(marker.getLatLng(), { ...railPadding(), animate: false });
}

function centerSelectedMarker(position) {
  if (!position || !map) return;
  const location = Array.isArray(position) ? position : [position.lat, position.lon];
  const zoom = Math.max(map.getZoom(), 13);
  const mapRect = $('schedule-map').getBoundingClientRect();
  const railRect = $('schedule-rail').getBoundingClientRect();
  const roomRight = railRect.left > mapRect.left + mapRect.width * .45
    ? Math.max(130, railRect.left - mapRect.left) : mapRect.width;
  const desiredX = roomRight / 2;
  const centerShift = mapRect.width / 2 - desiredX;
  const point = map.project(location, zoom).add([centerShift, 0]);
  map.setView(map.unproject(point, zoom), zoom, { animate: false });
  keepSelectedMarkerVisible();
}

// Scosta solo la grafica dei marcatori vicini: le coordinate GTFS restano intatte.
function separateOverlappingMarkers() {
  if (!map) return;
  const nearby = [];
  const compact = map.getZoom() <= 12;
  for (const [key, marker] of markers) {
    const point = map.latLngToContainerPoint(marker.getLatLng());
    const close = nearby.filter(item => item.point.distanceTo(point) < 76);
    const index = close.length;
    nearby.push({ point });
    const markerElement = marker.getElement();
    const badge = markerElement?.querySelector('.schedule-marker');
    if (!badge || !markerElement) continue;
    const angle = index * 2.4;
    const radius = index ? 43 * Math.ceil(index / 6) : 0;
    // Sposta anche l'area interattiva: il tocco apre il badge visibile.
    markerElement.style.marginLeft = `${-22 + Math.round(Math.cos(angle) * radius)}px`;
    markerElement.style.marginTop = `${-22 + Math.round(Math.sin(angle) * radius)}px`;
    badge.classList.toggle('is-overview', compact && key !== selectedKey);
  }
}

function tick() {
  if (!active || !map || document.hidden) return;
  const clock = veniceClock();
  void refreshVisibleAssignments();
  let count = 0;
  let selectedPreview = false;
  const keep = new Set();
  for (const item of allTrips().filter(item=>matches(item.trip))) {
    const nowSeconds = secondsForService(item.date, clock);
    const position = nowSeconds == null ? null : positionAt(trackOf(item), nowSeconds);
    const key = keyOf(item);
    if (key === selectedKey) railDetail?.update(item,clock);
    // Una corsa futura o passata selezionata ha comunque un riferimento in
    // mappa: la fermata iniziale, distinta dalla posizione simulata attuale.
    const preview = !position && key === selectedKey ? trackOf(item)?.timed[0]?.gps : null;
    if (!position && !preview) continue;
    if (preview) selectedPreview = true;
    keep.add(key);
    if (position) count++;
    const route = routeOf(item);
    const machine = item.trip.machineShift || 'non associato';
    const at = position ? nowSeconds : item.trip.departureTime;
    const label = markerBoatName(item.trip.boatBands,at);
    const personnel = personnelAt(item.trip, position?nowSeconds:null);
    const title = `${preview ? 'Fermata iniziale della corsa programmata. ' : ''}${boatAt(item.trip.boatBands,at,{arrival:true})}, turno macchina ${machine}, linea ${route.shortName || item.trip.routeId}, verso ${item.trip.destination}. ${personnel.label}`;
    let marker = markers.get(key);
    if (!marker) {
      const icon = window.L.divIcon({ className: 'schedule-marker-wrap', iconSize: [44, 44], iconAnchor: [22, 22],
        html: `<span class="schedule-marker${key === selectedKey ? ' is-selected' : ''}" style="${routeStyle(route)}"><strong>${esc(label)}</strong><small class="schedule-marker-personnel"></small></span>` });
      marker = window.L.marker([position?.lat ?? preview.lat, position?.lon ?? preview.lon], { icon, title, keyboard: true,
        zIndexOffset: key === selectedKey ? 1000 : 0 }).addTo(markerLayer);
      marker.on('click', () => openTrip(item.trip.id, item.date));
      markers.set(key, marker);
    } else marker.setLatLng([position?.lat ?? preview.lat, position?.lon ?? preview.lon]);
    const markerBody = marker.getElement();
    markerBody?.querySelector('.schedule-marker')?.classList.toggle('is-preview', Boolean(preview));
    const boat = markerBody?.querySelector('strong');
    if (boat && boat.textContent !== label) boat.textContent = label;
    const crew = markerBody?.querySelector('.schedule-marker-personnel');
    if (crew) crew.textContent = `Turno ${personnel.codes.join('/') || '—'}${personnel.uncertain ? ' ?' : ''}`;
    marker.getElement()?.setAttribute('data-trip-id',item.trip.id);
    marker.getElement()?.setAttribute('data-service-date',item.date);
    marker.getElement()?.setAttribute('aria-label', title);
    marker.getElement()?.setAttribute('title', title);
  }
  for (const key of markers.keys()) if (!keep.has(key)) removeMarker(key);
  separateOverlappingMarkers();
  keepSelectedMarkerVisible();
  $('schedule-map-status').textContent = `${count} ${count === 1 ? 'corsa programmata in svolgimento' : 'corse programmate in svolgimento'} · posizione stimata da orario, non GPS, aggiornata ogni 10 secondi.${selectedPreview ? ' La corsa selezionata è indicata alla fermata iniziale.' : ''}${allTrips().some(item=>keyOf(item)===selectedKey&&trackOf(item)?.approximate)?' Percorso approssimativo: geometria GTFS assente.':''}`;
}

export function tripExcludedByFilters(tripId,date){const item=allTrips().find(x=>x.trip.id===tripId&&x.date===date);return Boolean(item&&!matches(item.trip));}
export function setMapFilters(next){filters={...next};const note=$('schedule-map-filter-status');if(note){note.hidden=true;note.textContent='';}const selected=allTrips().find(x=>keyOf(x)===selectedKey);if(selected&&!matches(selected.trip)){closeRail();if(note){note.hidden=false;note.textContent='La corsa selezionata è esclusa dai filtri attivi.';}}if(active)tick();}
export function openTrip(tripId, date = schedule?.serviceDate) {
  const item = allTrips().find(candidate => candidate.trip.id === tripId && candidate.date === date);
  if (!item || !map || !matches(item.trip)) {if(selectedKey)closeRail();return false;}
  $('schedule-map-filter-status').hidden=true;
  selectedKey = keyOf(item);
  const route=routeOf(item),track=trackOf(item),rail=$('schedule-rail');
  railDetail?.destroy();
  railDetail=mountTripDetail(rail,item,{
    onClose:()=>{closeRail();document.dispatchEvent(new Event('scheduletripdismissed'));},
    onCenter:()=>{const n=secondsForService(item.date,veniceClock());centerSelectedMarker((n==null?null:positionAt(track,n))||track?.points?.[0]);}
  });
  rail.scrollTop=0;
  document.dispatchEvent(new CustomEvent('scheduletripopened',{detail:{tripId,date}}));
  $('schedule-map').parentElement.classList.add('has-rail');
  map.invalidateSize({animate:false});
  if(active)tick();
  highlightLayer.clearLayers();
  if (track?.points?.length) {
    window.L.polyline(track.points, { color: '#fff', weight: 10, opacity: .86, dashArray:track.approximate?'9 8':null, interactive: false }).addTo(highlightLayer);
    window.L.polyline(track.points, { color: validColor(route.color), weight: 6, opacity: 1, dashArray:track.approximate?'9 8':null, interactive: false }).addTo(highlightLayer);
  }
  for (const [key, marker] of markers) {
    marker.setZIndexOffset(key === selectedKey ? 1000 : 0);
    marker.getElement()?.querySelector('.schedule-marker')?.classList.toggle('is-selected', key === selectedKey);
  }
  const nowSeconds = secondsForService(item.date, veniceClock());
  const currentPosition = nowSeconds == null ? null : positionAt(track, nowSeconds);
  const target = currentPosition || track?.points?.[0];
  requestAnimationFrame(() => {if(selectedKey===keyOf(item)){centerSelectedMarker(target);railDetail?.alignCurrent();}});
  separateOverlappingMarkers();
  railDetail?.update(item);
  return true;
}

export function closeRail() {
  selectedKey = null;
  railDetail?.destroy();railDetail=null;
  $('schedule-rail').hidden = true;
  $('schedule-map').parentElement.classList.remove('has-rail');
  requestAnimationFrame(() => map?.invalidateSize({ animate: false }));
  highlightLayer?.clearLayers();
  for (const marker of markers.values()) {
    marker.setZIndexOffset(0);
    marker.getElement()?.querySelector('.schedule-marker')?.classList.remove('is-selected');
  }
  if (active) tick();
}

export function setMapActive(value) {
  active = value;
  clearInterval(timer);
  if (active && map) {
    requestAnimationFrame(() => { map.invalidateSize({ animate: false }); tick(); });
    timer = setInterval(tick, TRIP_DETAIL_INTERVAL);
  }
}

let mapRequest=0;
async function readGeometry(data){
 const q=new URLSearchParams({date:data.serviceDate});
 if(data.feedId)q.set('feedId',data.feedId);
 if(data.dataRevision)q.set('revision',data.dataRevision);
 const response=await fetch('/api/gtfs/map?'+q,{cache:'no-store'});
 if(!response.ok)throw Error('Geografia GTFS HTTP '+response.status);
 const value=await response.json();
 if(!value.available||data.feedId&&value.feedId!==data.feedId||data.dataRevision&&value.dataRevision!==data.dataRevision)throw Error('Geografia non corrispondente alla versione degli orari');
 return value;
}
export async function showScheduleMap(data) {
 const request=++mapRequest;
 try {
  await loadLeaflet();
  const next=geometry?.serviceDate===data.serviceDate&&geometry?.feedId===data.feedId&&geometry?.dataRevision===data.dataRevision?geometry:await readGeometry(data);
  const oldTrips=[];
  const clock=veniceClock();
  if(data.serviceDate===clock.date){
   const date=new Date(data.serviceDate+'T12:00:00Z');date.setUTCDate(date.getUTCDate()-1);
   const previousDate=date.toISOString().slice(0,10);
   const prev=await fetch('/api/gtfs/departures?date='+previousDate,{cache:'no-store'}).then(res=>res.ok?res.json():null).catch(()=>null);
   if(prev?.available&&(!data.dataRevision||prev.dataRevision===data.dataRevision)){
    const tail=prev.trips.filter(t=>Number((t.terminus?.time||'00:00').split(':')[0])>=24);
    if(tail.length){
     const oldGeometry=prev.feedId===data.feedId?next:await readGeometry(prev).catch(()=>null);
     if(oldGeometry)oldTrips.push(...tail.map(trip=>({trip,date:previousDate,geometry:oldGeometry,routes:prev.routes,feedId:prev.feedId,dataRevision:prev.dataRevision})));
    }
   }
  }
  if(request!==mapRequest)return;
  if(schedule?.serviceDate!==data.serviceDate||schedule?.feedId!==data.feedId||schedule?.dataRevision!==data.dataRevision){if(selectedKey)closeRail();for(const key of markers.keys())removeMarker(key);}
  schedule=data;geometry=next;previousTrips=oldTrips;
  assignmentReadAt.set(data.serviceDate,Date.now());
  tracks.clear();
  if(!map)createMap();
  const coordinates=[...Object.values(geometry.stops),...previousTrips.flatMap(item=>Object.values(item.geometry.stops))].filter(s=>Number.isFinite(s.lat)&&Number.isFinite(s.lon)).map(s=>[s.lat,s.lon]);
  if(coordinates.length){mapBounds=window.L.latLngBounds(coordinates).pad(.14);map.setMaxBounds(mapBounds);}
  map.invalidateSize({animate:false});setMapActive(true);
 }catch(error){if(request===mapRequest){setMapActive(false);$('schedule-map-status').textContent='Mappa non disponibile: '+error.message+'. Usa la vista Elenco.';}}
}

async function refreshVisibleAssignments(){
 if(!schedule||!active)return;
 const dates=new Set(allTrips().map(item=>item.date));
 for(const date of dates){
  if(assignmentReads.has(date)||Date.now()-(assignmentReadAt.get(date)??0)<120000)continue;
  assignmentReads.add(date);const requestSchedule=schedule;assignmentReadAt.set(date,Date.now());
  try{const response=await fetch('/api/machine-boats?date='+encodeURIComponent(date)+'&compact=1',{cache:'no-store'});if(!response.ok)continue;const data=await response.json();if(schedule===requestSchedule&&data.serviceDate===date&&data.tripAssignments)updateBoatAssignments(date,data.tripAssignments,data.feedId,data.dataRevision);}catch{}finally{assignmentReads.delete(date);}
 }
}
export function updateBoatAssignments(date,projection,feedId,revision){
 if(!schedule)return;
 assignmentReadAt.set(date,Date.now());
 for(const item of allTrips())if(item.date===date&&(!item.feedId||item.feedId===feedId)&&(!item.dataRevision||item.dataRevision===revision))item.trip.boatBands=projection[item.trip.id]||[];
 if(active)tick();
}
