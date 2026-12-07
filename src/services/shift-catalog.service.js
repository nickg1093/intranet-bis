// Public runtime projection of the validated versioned CSV package.
import {readFileSync} from 'node:fs';
import {tripHandovers} from '../../public/js/schedule-motion.js';
import {currentArchive} from './gtfs-archive.js';
import {validateCatalogPackage,validateStoredPackage,linkKey,inPeriod,periodsOverlap} from './catalog-package.js';
export {catalogFields,linkFields,inPeriod,periodStart,periodEnd,periodsOverlap} from './catalog-package.js';
const seedFiles=JSON.parse(readFileSync(new URL('../../resources/gtfs/bootstrap-csv.json',import.meta.url),'utf8'));
const seedValidation=validateCatalogPackage(seedFiles,currentArchive());
export const bootstrapCsvPackage={schemaVersion:1,files:seedFiles,bindings:seedValidation.bindings};
export const shiftCatalog=[],shiftTripLinks=[],shiftCatalogWarnings=[];
let baseCatalog=[],approvedAdditions=[],linksByTrip=new Map(),bindingsByKey=new Map();
function applyCatalog(parsed,pkg,warnings=[]){
 baseCatalog=parsed.catalog;linksByTrip=new Map();bindingsByKey=new Map();
 for(const b of pkg.bindings){const list=bindingsByKey.get(b.key)||[];list.push(b);bindingsByKey.set(b.key,list);}
 const links=parsed.links.filter(row=>bindingsByKey.has(linkKey(row)));
 shiftTripLinks.splice(0,shiftTripLinks.length,...links);
 shiftCatalogWarnings.splice(0,shiftCatalogWarnings.length,...warnings);
 for(const row of links){const list=linksByTrip.get(row.trip_id)||[];list.push(row);linksByTrip.set(row.trip_id,list);}
 setCatalogAdditions(approvedAdditions);
}
export function prepareCatalogInstall(pkg,view){return validateStoredPackage(pkg,view);}
export function installCatalogPackage(parsed,pkg){applyCatalog(parsed,pkg);}
export function setCatalogAdditions(rows){
 approvedAdditions=rows.slice();const accepted=[];
 for(const row of approvedAdditions){if([...baseCatalog,...accepted].some(x=>x.codice===row.codice&&periodsOverlap(x,row)))continue;accepted.push(row);}
 shiftCatalog.splice(0,shiftCatalog.length,...baseCatalog,...accepted);return accepted;
}
applyCatalog(seedValidation.parsed,bootstrapCsvPackage,seedValidation.errors.map(x=>x.file+' — '+x.reason));
function verified(row,date,feedId){return (bindingsByKey.get(linkKey(row))||[]).some(b=>b.feedId===feedId&&b.from<=date&&date<=b.through);}
export function templateForDate(rows, code, date) {
  return rows.find(row => row.codice === code && inPeriod(row, date)) || null;
}
export function shiftTemplate(code, date) {
  return templateForDate(shiftCatalog, code, date);
}
export function dutyAssignments(tripId, date, feedId=currentArchive().select(date)?.feedId) {
  if(!feedId)return [];
  return (linksByTrip.get(tripId) || []).filter(row => inPeriod(row, date)&&verified(row,date,feedId))
    .map(({ codice, da_ora, a_ora, stato, nota }) => ({ code: codice,
      machine: shiftTemplate(codice, date)?.turno_macchina || null,
      from: da_ora, through: a_ora, status: stato, note: nota }));
}
export function shiftDetail(code, date, schedule) {
  const template = shiftTemplate(code, date);
  if (!template) return null;
  const trips = new Map(schedule.trips.map(trip => [trip.id, trip]));
  const runs = shiftTripLinks.filter(row => row.codice === code && inPeriod(row, date)&&verified(row,date,schedule.feedId||currentArchive().select(date)?.feedId))
    .map(link => {
      const trip = trips.get(link.trip_id);
      if (!trip) return null;
      const all = [...trip.stops, ...(trip.terminus ? [trip.terminus] : [])];
      // Un cambio puo essere indicato fra due fermate: mostriamo il tratto
      // effettivamente coperto senza inventare una fermata all'ora di cambio.
      const first = link.da_ora ? all.findIndex(stop => stop.time.slice(0, 5) >= link.da_ora) : 0;
      const last = link.a_ora ? all.findLastIndex(stop => stop.time.slice(0, 5) <= link.a_ora) : all.length - 1;
      if (first < 0 || last < first) return null;
      const stops = all.slice(first, last + 1);
      const route = schedule.routes?.find(r=>r.id===trip.routeId);
      return { id: trip.id,feedId:schedule.feedId,dataRevision:schedule.dataRevision, routeId: trip.routeId, routeName: route?.shortName, routeColor: route?.color, machineShift: trip.machineShift,
        from: stops[0]?.name, to: stops.at(-1)?.name, handovers: tripHandovers(trip.duties, all),
        duties: trip.duties.map(({code,from,through,status})=>({code,from,through,status})),
        start: stops[0]?.time, end: stops.at(-1)?.time, stops,
        status: link.stato, note: link.nota, changedAtStart: Boolean(link.da_ora), changedAtEnd: Boolean(link.a_ora) };
    }).filter(Boolean).sort((a, b) => a.start.localeCompare(b.start));
  return { template, activities: template.attivita.split(',').map(item => item.trim()).filter(Boolean),
    trips: runs, tripCount: runs.length, feedAvailable: schedule.available,
    feedMessage: schedule.message || null, source: template.fonte };
}
