import { hhmm, makeTrack, positionAt, routeStyle, secondsForService, veniceClock } from './schedule-motion.js';

const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const validColor = value => /^[0-9a-f]{6}$/i.test(value || '') ? `#${value}` : '#1763a6';
let leafletPromise, map, highlightLayer, markerLayer;
let schedule, geometry, previousTrips = [], active = false, timer;
let selectedKey = null;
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
  return [...schedule.trips.map(trip => ({ trip, date: schedule.serviceDate })), ...previousTrips];
}
const keyOf = item => `${item.date}:${item.trip.id}`;
const routeOf = trip => schedule.routes.find(route => route.id === trip.routeId) || {};

function trackOf(item) {
  const key = keyOf(item);
  if (!tracks.has(key)) tracks.set(key, makeTrack(item.trip, geometry.shapes, geometry.stops));
  return tracks.get(key);
}

function createMap() {
  const L = window.L;
  const coordinates = Object.values(geometry.stops).filter(stop => Number.isFinite(stop.lat) && Number.isFinite(stop.lon))
    .map(stop => [stop.lat, stop.lon]);
  if (!coordinates.length) throw new Error('Coordinate delle fermate non presenti nel GTFS');
  const bounds = L.latLngBounds(coordinates).pad(0.14);
  map = L.map('schedule-map', { preferCanvas: true, zoomControl: true, maxBounds: bounds,
    maxBoundsViscosity: 1, maxZoom: 16, scrollWheelZoom: false });
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>',
    maxZoom: 16, keepBuffer: 1, updateWhenZooming: false
  }).addTo(map);
  highlightLayer = L.layerGroup().addTo(map);
  markerLayer = L.layerGroup().addTo(map);
  const sizeMap = () => {
    if (!map || !$('schedule-map-panel') || $('schedule-map-panel').hidden) return;
    map.invalidateSize({ animate: false });
    map.setMinZoom(Math.min(16, Math.max(7, map.getBoundsZoom(bounds))));
    keepSelectedMarkerVisible();
  };
  new ResizeObserver(sizeMap).observe($('schedule-map'));
  map.fitBounds(bounds, { animate: false, maxZoom: 12 });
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
  const right = railRect.left > mapRect.left + mapRect.width * .45 ? mapRect.right - railRect.left + 18 : 24;
  const bottom = railRect.top > mapRect.top + mapRect.height * .35 ? mapRect.bottom - railRect.top + 18 : 24;
  return { paddingTopLeft: L.point(24, 24), paddingBottomRight: L.point(right, bottom) };
}

function keepSelectedMarkerVisible() {
  if (!map || $('schedule-rail').hidden || !selectedKey) return;
  const marker = markers.get(selectedKey);
  if (marker) map.panInside(marker.getLatLng(), { ...railPadding(), animate: false });
}

function statusFor(item, nowSeconds) {
  const times = trackOf(item)?.timed;
  if (!times?.length || nowSeconds == null) return 'Orario programmato';
  if (nowSeconds < times[0].seconds) return 'Corsa non ancora iniziata';
  if (nowSeconds > times.at(-1).seconds) return 'Corsa conclusa';
  return 'Posizione simulata da orario';
}

function updateRail(item, position, nowSeconds, align = false) {
  const rail = $('schedule-rail');
  if (rail.hidden || selectedKey !== keyOf(item)) return;
  $('schedule-rail-state').textContent = statusFor(item, nowSeconds);
  const vehicle = $('schedule-rail-vehicle');
  const travel = $('schedule-rail-travel');
  const timeline = $('schedule-rail-timeline');
  if (!position || !timeline) { vehicle.hidden = true; travel.hidden = true; return; }
  const rows = [...timeline.querySelectorAll('.schedule-rail-stop')];
  const timed = trackOf(item)?.timed || [];
  const first = rows[timed[0]?.railIndex];
  const a = rows[timed[position.stopIndex]?.railIndex];
  const b = rows[timed[position.stopIndex + 1]?.railIndex] || a;
  if (!first || !a) return;
  // offsetTop del pallino è relativo alla singola riga. Sommiamo l'offset
  // della riga nella rail, altrimenti ogni fermata risulta allo stesso livello.
  const center = row => row.offsetTop + row.querySelector('.schedule-rail-dot').offsetTop
    + row.querySelector('.schedule-rail-dot').offsetHeight / 2;
  const y = center(a) + (center(b) - center(a)) * position.fraction;
  const start = center(first);
  vehicle.hidden = false; travel.hidden = false;
  vehicle.style.top = `${y}px`;
  travel.style.top = `${start}px`;
  travel.style.height = `${Math.max(0, y - start)}px`;
  if (align) rail.scrollTop = Math.max(0, timeline.offsetTop + y - rail.clientHeight * .42);
}

function tick() {
  if (!active || !map || document.hidden) return;
  const clock = veniceClock();
  let count = 0;
  const keep = new Set();
  for (const item of allTrips()) {
    const nowSeconds = secondsForService(item.date, clock);
    if (nowSeconds == null) continue;
    const position = positionAt(trackOf(item), nowSeconds);
    const key = keyOf(item);
    if (key === selectedKey) updateRail(item, position, nowSeconds);
    if (!position) continue;
    keep.add(key); count++;
    const route = routeOf(item.trip);
    const label = route.shortName || item.trip.routeId;
    let marker = markers.get(key);
    if (!marker) {
      const icon = window.L.divIcon({ className: 'schedule-marker-wrap', iconSize: [38, 38], iconAnchor: [19, 19],
        html: `<span class="schedule-marker${key === selectedKey ? ' is-selected' : ''}" style="${routeStyle(route)}">${esc(label)}</span>` });
      marker = window.L.marker([position.lat, position.lon], { icon, title: `Linea ${label}, ${item.trip.destination}. Posizione simulata`, keyboard: true,
        zIndexOffset: key === selectedKey ? 1000 : 0 }).addTo(markerLayer);
      marker.getElement()?.setAttribute('aria-label', `Linea ${label}, verso ${item.trip.destination}. Posizione simulata`);
      marker.on('click', () => openTrip(item.trip.id, item.date));
      markers.set(key, marker);
    } else marker.setLatLng([position.lat, position.lon]);
  }
  for (const key of markers.keys()) if (!keep.has(key)) removeMarker(key);
  keepSelectedMarkerVisible();
  $('schedule-map-status').textContent = `${count} ${count === 1 ? 'corsa programmata in svolgimento' : 'corse programmate in svolgimento'} · posizione simulata, aggiornata ogni 10 secondi.`;
}

export function openTrip(tripId, date = schedule?.serviceDate) {
  const item = allTrips().find(candidate => candidate.trip.id === tripId && candidate.date === date);
  if (!item || !map) return;
  selectedKey = keyOf(item);
  const trip = item.trip, route = routeOf(trip), track = trackOf(item);
  const stops = [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])];
  const rail = $('schedule-rail');
  rail.innerHTML = `<div class="schedule-rail-head"><div><span class="schedule-route-label" style="${routeStyle(route)}">${esc(route.shortName || trip.routeId)}</span><strong>${esc(trip.origin)} → ${esc(trip.destination)}</strong><small id="schedule-rail-state">Orario programmato</small></div><button id="schedule-rail-close" class="ibtn" type="button" aria-label="Chiudi dettaglio corsa">×</button></div>
    <div id="schedule-rail-timeline" class="schedule-rail-timeline"><div id="schedule-rail-travel" class="schedule-rail-travel" hidden></div><div id="schedule-rail-vehicle" class="schedule-rail-vehicle" aria-hidden="true" hidden>${esc(route.shortName || trip.routeId)}</div>${stops.map((stop, index) => `<div class="schedule-rail-stop"><span class="schedule-rail-dot" aria-hidden="true"></span><div><strong>${esc(stop.name)}</strong><small>${index === stops.length - 1 ? esc(trip.terminus?.timeType === 'arrivo' ? 'Arrivo al capolinea' : 'Capolinea') : 'Partenza'}</small></div><time>${esc(hhmm(stop.time))}</time></div>`).join('')}</div>`;
  rail.hidden = false;
  $('schedule-map').parentElement.classList.add('has-rail');
  map.invalidateSize({ animate: false });
  $('schedule-rail-close').addEventListener('click', closeRail);
  highlightLayer.clearLayers();
  if (track?.points?.length) {
    window.L.polyline(track.points, { color: '#fff', weight: 10, opacity: .86, interactive: false }).addTo(highlightLayer);
    window.L.polyline(track.points, { color: validColor(route.color), weight: 6, opacity: 1, interactive: false }).addTo(highlightLayer);
    map.fitBounds(window.L.latLngBounds(track.points), { maxZoom: 14, ...railPadding(), animate: false });
  }
  for (const [key, marker] of markers) {
    marker.setZIndexOffset(key === selectedKey ? 1000 : 0);
    marker.getElement()?.querySelector('.schedule-marker')?.classList.toggle('is-selected', key === selectedKey);
  }
  keepSelectedMarkerVisible();
  const nowSeconds = secondsForService(item.date, veniceClock());
  updateRail(item, nowSeconds == null ? null : positionAt(track, nowSeconds), nowSeconds, true);
}

export function closeRail() {
  selectedKey = null;
  $('schedule-rail').hidden = true;
  $('schedule-map').parentElement.classList.remove('has-rail');
  requestAnimationFrame(() => map?.invalidateSize({ animate: false }));
  highlightLayer?.clearLayers();
  for (const marker of markers.values()) {
    marker.setZIndexOffset(0);
    marker.getElement()?.querySelector('.schedule-marker')?.classList.remove('is-selected');
  }
}

export function setMapActive(value) {
  active = value;
  clearInterval(timer);
  if (active && map) {
    requestAnimationFrame(() => { map.invalidateSize({ animate: false }); tick(); });
    timer = setInterval(tick, 10_000);
  }
}

export async function showScheduleMap(data) {
  schedule = data;
  try {
    await loadLeaflet();
    if (geometry?.serviceDate !== data.serviceDate) {
      const response = await fetch(`/api/gtfs/map?date=${encodeURIComponent(data.serviceDate)}`);
      if (!response.ok) throw new Error(`Geografia GTFS HTTP ${response.status}`);
      geometry = await response.json();
    }
    if (!geometry.available) throw new Error(geometry.message || 'Geografia GTFS non disponibile');
    previousTrips = [];
    const clock = veniceClock();
    if (clock.seconds < 2 * 3600) {
      const date = new Date(`${data.serviceDate}T12:00:00Z`);
      date.setUTCDate(date.getUTCDate() - 1);
      const previousDate = date.toISOString().slice(0, 10);
      const prev = await fetch(`/api/gtfs/departures?date=${previousDate}`).then(res => res.ok ? res.json() : null).catch(() => null);
      if (prev?.available) previousTrips = prev.trips.filter(trip => trip.terminus?.time && Number(trip.terminus.time.split(':')[0]) >= 24)
        .map(trip => ({ trip, date: previousDate }));
    }
    tracks.clear();
    if (!map) createMap(); else map.invalidateSize({ animate: false });
    setMapActive(true);
  } catch (error) {
    $('schedule-map-status').textContent = `Mappa non disponibile: ${error.message}. Usa la vista Elenco.`;
  }
}
