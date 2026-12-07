import {createHash} from 'node:crypto';
import db from '../config/database.js';
import {getDepartures,machinePrefix} from './gtfs.service.js';
import {serviceInstant,machinePassageWindows} from './schedule-transit.service.js';
import {shiftCatalog,inPeriod} from './shift-catalog.service.js';
import {machineContext,serviceSeconds,serviceTime,resolveAnchor,bandsFor,sliceBands,boatForInterval,manualContext} from './machine-boat-bands.js';

const initialRows=db.prepare(`SELECT m.*,b.nome,b.soglia_tronchetto,b.soglia_guglie
 FROM machine_boats m JOIN boats b ON b.id=m.boat_id WHERE m.service_date=?`);
const changesRows=db.prepare(`SELECT c.*,b.nome,b.soglia_tronchetto,b.soglia_guglie
 FROM machine_boat_changes c LEFT JOIN boats b ON b.id=c.boat_id WHERE c.service_date=? ORDER BY c.machine_code,c.from_second`);
const latestEvents=db.prepare('SELECT machine_code,MAX(id) AS revision FROM machine_assignment_events WHERE service_date=? GROUP BY machine_code');
const hash=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex');
const confirmedRows=db.prepare('SELECT * FROM machine_operational_days WHERE service_date=?');
export function machineCatalogCodes(date){
 return [...new Set(shiftCatalog.filter(r=>inPeriod(r,date)).map(r=>r.turno_macchina).filter(code=>/^[A-Z0-9]{2,20}$/.test(code||'')))].sort();
}
function unresolvedCandidates(schedule){
 return new Set((schedule.trips||[]).filter(t=>t.machineAmbiguous||!t.machineShift).flatMap(t=>(t.duties||[]).map(d=>d.machine).filter(code=>code&&(!machinePrefix(t)||code.startsWith(machinePrefix(t))))));
}
// Convert existing estimated passage boundaries, not a new transfer model.
const civilParts=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
function serviceSecondAt(date,instant){
 const parts=Object.fromEntries(civilParts.formatToParts(new Date(instant)).map(p=>[p.type,p.value]));
 return (Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute,+parts.second)-Date.parse(date+'T00:00:00Z'))/1000;
}
export function extendMachineContext(ctx,date,windows,machine){
 if(ctx?.mode!=='gtfs'||ctx.ambiguous)return ctx;
 const relevant=windows.filter(w=>w.serviceDate===date&&w.machine===machine&&!w.machineAmbiguous&&w.kind==='vuoto_stimato');
 // Only outer estimated windows extend the first/last bands. Internal gaps
 // remain covered by their existing boundaries, including explicit nulls.
 const before=relevant.filter(w=>w.to<=serviceInstant(date,serviceTime(ctx.passengerFrom))+(ctx.passengerFrom%60)*1000);
 const after=relevant.filter(w=>w.from>=serviceInstant(date,serviceTime(ctx.passengerTo))+(ctx.passengerTo%60)*1000);
 return {...ctx,from:Math.max(0,Math.min(ctx.from,...before.map(w=>serviceSecondAt(date,w.from)))),to:Math.max(ctx.to,...after.map(w=>serviceSecondAt(date,w.to)))};
}
export function machinePlans(date,schedule=getDepartures(date)){
 const initial=initialRows.all(date),changes=changesRows.all(date),confirmed=confirmedRows.all(date),events=new Map(latestEvents.all(date).map(e=>[e.machine_code,e.revision]));
 const operational=new Set(confirmed.map(r=>r.machine_code)),uncertain=unresolvedCandidates(schedule),catalog=machineCatalogCodes(date);
 const machines=[...new Set([...(schedule.trips||[]).map(t=>t.machineShift).filter(Boolean),...uncertain,...operational,...initial.map(r=>r.machine_code),...changes.map(r=>r.machine_code)])].sort();
 const canBeManual=code=>!uncertain.has(code)&&!(schedule.trips||[]).some(t=>!t.machineShift&&(machinePrefix(t)?code.startsWith(machinePrefix(t)):t.duties?.some(d=>d.machine===code)));
 const windows=schedule.available?machinePassageWindows(schedule.trips||[],date):[];
 const plans=new Map();
 for(const machine of machines){
  const hasTrips=(schedule.trips||[]).some(t=>t.machineShift===machine);
  let ctx=schedule.available?machineContext(schedule,machine):null;
  if(ctx&&(uncertain.has(machine)||ctx.trips.length!==(schedule.trips||[]).filter(t=>t.machineShift===machine).length))ctx={...ctx,ambiguous:true};
  if(ctx)ctx=extendMachineContext(ctx,date,windows,machine);
  else if(schedule.available&&!hasTrips&&canBeManual(machine)&&operational.has(machine)&&catalog.includes(machine))ctx=manualContext();
  else ctx={...manualContext(),mode:!schedule.available?'unavailable':'ambiguous',ambiguous:true};
  const start=initial.find(r=>r.machine_code===machine),rows=changes.filter(r=>r.machine_code===machine);
  const bands=bandsFor(ctx,start,rows);
  const warnings=rows.filter(r=>!bands.some(b=>b.from_second===r.from_second&&b.verified)).map(r=>({time:serviceTime(r.from_second),message:'Riferimento non più verificabile: controlla l’assegnazione.'}));
  const revision=hash([date,machine,start||null,rows,events.get(machine)||0,schedule.feedId||schedule.feedVersion,schedule.dataRevision,ctx.from,ctx.to,ctx.options,ctx.ambiguous,ctx.mode,operational.has(machine)]);
  plans.set(machine,{machine,ctx,start,rows,bands,warnings,revision,confirmed:operational.has(machine),date});
 }
 const availableCodes=schedule.available?catalog.filter(code=>!operational.has(code)&&canBeManual(code)&&!(schedule.trips||[]).some(t=>t.machineShift===code)):[];
 return {date,schedule,initial,changes,plans,availableCodes};
}
export function confirmOperationalMachine(date,machine,userId){
 return db.transaction(()=>{
  const state=machinePlans(date);
  if(!state.availableCodes.includes(machine))return {error:'Turno non disponibile per conferma: verifica il codice e la disponibilità degli orari.',status:409};
  db.prepare('INSERT INTO machine_operational_days(service_date,machine_code,confirmed_by) VALUES(?,?,?)').run(date,machine,userId);
  db.prepare("INSERT INTO machine_assignment_events(service_date,machine_code,changed_by,source) VALUES(?,?,?,'manual')").run(date,machine,userId);
  return {success:true};
 })();
}
const publicBand=b=>({from:b.from,to:b.to,boat_id:b.boat_id??null,nome:b.nome??null,verified:b.verified,recorded:b.recorded??false,stored_name:b.stored_name??null,anchor_kind:b.anchor_kind??null,trip_id:b.trip_id??null,stop_sequence:b.stop_sequence??null,stop_id:b.stop_id??null,anchor_time:b.anchor_time??null});
const publicPlanBand=(p,b)=>{const a=p.ctx.options.find(o=>o.trip_id===b.trip_id&&o.stop_sequence===b.stop_sequence&&o.second===b.from_second);return {...publicBand(b),stop_name:a?.stop_name??null,route:a?.route??null,origin:a?.origin??null,destination:a?.destination??null};};
export function publicPlan(p,includeOptions=false){
 return {machine:p.machine,revision:p.revision,from:p.ctx.from,to:p.ctx.to,mode:p.ctx.mode,confirmed:p.confirmed,bands:p.bands.map(b=>publicPlanBand(p,b)),warnings:p.warnings,ambiguous:p.ctx.ambiguous,hasAssignments:!!p.start||p.rows.some(r=>r.boat_id!=null),...(includeOptions?{options:p.ctx.options.filter(o=>o.kind==='departure')}: {})};
}
export function projectTripAssignments(state){
 return Object.fromEntries((state.schedule.trips||[]).map(trip=>{
  const p=state.plans.get(trip.machineShift);
  const from=serviceSeconds(trip.stops?.[0]?.time),to=serviceSeconds(trip.terminus?.time||trip.stops?.at(-1)?.time);
  const slices=from==null||to==null?[]:sliceBands(trip.machineAmbiguous?[]:p?.bands||[],from,to).map(b=>p?publicPlanBand(p,b):publicBand(b));
  return [trip.id,slices];
 }));
}
export function scheduleWithBoats(schedule){
 if(!schedule.available)return schedule;
 const projected=projectTripAssignments(machinePlans(schedule.serviceDate,schedule));
 return {...schedule,trips:schedule.trips.map(t=>({...t,boatBands:projected[t.id]}))};
}
export function passageBoat(state,window){
 const plan=state.plans.get(window.machine);
 if(!plan||window.machineAmbiguous||plan.ctx.ambiguous)return {assignmentUnresolved:true};
 if(window.serviceDate!==state.date||plan.ctx.mode!=='gtfs')return {assignmentUnresolved:true};
 // Convert each service-day boundary using the same Europe/Rome conversion
 // as the passage engine. Require a single verified boat for the entire
 // interval, including estimated empty passages; never use the last boat.
 const absolute=plan.bands.map(b=>({...b,from:serviceInstant(state.date,serviceTime(b.from))+(b.from%60)*1000,to:serviceInstant(state.date,serviceTime(b.to))+(b.to%60)*1000}));
 const boat=boatForInterval(absolute,window.from,window.to);
 if(boat)return {...boat,id:boat.boat_id};
 const relevant=sliceBands(absolute,window.from,window.to);
 return relevant.some(b=>!b.verified||b.boat_id)?{assignmentUnresolved:true}:null;
}
const fail=(error,status=400,options=[])=>({error,status,options});
export function previewMachineOperation(plan,body){
 if(!plan)return fail('Turno macchina non presente nel servizio scelto.');
 if(plan.revision!==body.revision)return fail('Assegnazioni o orari modificati. Ricarica prima di continuare.',409);
 if(plan.ctx.ambiguous)return fail('Turno macchina non determinabile dagli orari.',409);
 const operation=body.operation;
 if(!['add','correct','remove'].includes(operation))return fail('Operazione non valida.');
 let from,anchor;
 if(operation==='add'){
  anchor=resolveAnchor(body.start,plan.ctx);
  if(anchor.error)return anchor;
  from=anchor.second;
  if(plan.rows.some(r=>r.from_second===from)||(from===plan.ctx.from&&plan.start))return fail('Esiste già una decorrenza a questo orario. Usa Correggi assegnazione.',409);
 }else{
  from=Number(body.target_start);
  const existing=plan.bands.find(b=>b.from===from);
  if(!existing||(!existing.recorded&&from!==plan.ctx.from))return fail('Fascia non trovata. Ricarica.',409);
  const row=plan.rows.find(r=>r.from_second===from);
  if(row)anchor={...row,second:from};
  else if(from===plan.ctx.from)anchor={initial:true,second:from};
  else return fail('Decorrenza non trovata.',409);
 }
 if(operation==='remove'&&from===plan.ctx.from&&!plan.start&&!plan.rows.some(r=>r.from_second===from&&r.boat_id))return fail('Fascia già scoperta.');
 const before=plan.bands.find(b=>b.from<=from&&from<b.to);
 if(!before)return fail('Decorrenza fuori dal servizio.');
 if(operation==='remove'&&(!before.recorded||(!before.boat_id&&!plan.rows.some(r=>r.from_second===from&&r.boat_id))))return fail('Fascia già scoperta.');
 const boat=operation==='remove'?null:db.prepare('SELECT id AS boat_id,nome,soglia_tronchetto,soglia_guglie FROM boats WHERE id=?').get(Number(body.boat_id));
 if(operation!=='remove'&&!boat)return fail('Imbarcazione non trovata.',404);
 if(operation!=='add'&&operation!=='remove'&&!before.verified)return fail('Riferimento non verificabile: rimuovi la fascia e aggiungi una decorrenza verificata.',409);
 const oldId=before.from===plan.ctx.from&&!plan.rows.some(r=>r.from_second===before.from)?plan.start?.boat_id??null:plan.rows.find(r=>r.from_second===before.from)?.boat_id??null;
 if((operation==='correct'||operation==='add')&&boat?.boat_id===oldId)return fail('Imbarcazione già assegnata a questa fascia.');
 const start=anchor.initial?boat:plan.start;
 const rows=anchor.initial?plan.rows:plan.rows.filter(r=>r.from_second!==from).concat({...anchor,from_second:from,boat_id:boat?.boat_id??null,nome:boat?.nome??null,soglia_tronchetto:boat?.soglia_tronchetto??null,soglia_guglie:boat?.soglia_guglie??null});
 const after=bandsFor(plan.ctx,start,rows);
 return {operation,from,to:before.to,oldId,boat,anchor,before:plan.bands.map(b=>publicPlanBand(plan,b)),after:after.map(b=>publicPlanBand(plan,b)),revision:plan.revision};
}
export function commitMachineOperation(date,machine,body,userId,authorize=()=>true){
 return db.transaction(()=>{
  const p=machinePlans(date).plans.get(machine),preview=previewMachineOperation(p,body);
  if(preview.error)return preview;
  // Il controllo deve precedere ogni scrittura, nella stessa transazione.
  if(!authorize(p,preview))return fail('Operazione non autorizzata.',403);
  const {anchor,boat,from,to,oldId,operation}=preview;
  if(body.confirmed!==true)return fail('Conferma esplicitamente l’anteprima prima di salvare.',400);
  if(anchor.initial){
   if(boat)db.prepare(`INSERT INTO machine_boats(service_date,machine_code,boat_id,updated_by) VALUES(?,?,?,?)
     ON CONFLICT(service_date,machine_code) DO UPDATE SET boat_id=excluded.boat_id,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`).run(date,machine,boat.boat_id,userId);
   else db.prepare('DELETE FROM machine_boats WHERE service_date=? AND machine_code=?').run(date,machine);
  }else{
   db.prepare(`INSERT INTO machine_boat_changes(service_date,machine_code,from_second,boat_id,anchor_kind,trip_id,stop_sequence,stop_id,anchor_time,updated_by)
    VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(service_date,machine_code,from_second) DO UPDATE SET boat_id=excluded.boat_id,updated_by=excluded.updated_by,updated_at=CURRENT_TIMESTAMP`)
    .run(date,machine,from,boat?.boat_id??null,anchor.anchor_kind,anchor.trip_id??null,anchor.stop_sequence??null,anchor.stop_id??null,anchor.anchor_time??null,userId);
  }
  const id=db.prepare("INSERT INTO machine_assignment_events(service_date,machine_code,old_boat_id,new_boat_id,changed_by,source) VALUES(?,?,?,?,?,'manual')")
    .run(date,machine,oldId,boat?.boat_id??null,userId).lastInsertRowid;
  db.prepare('INSERT INTO machine_assignment_band_events(event_id,operation,from_second,through_second,before_json,after_json) VALUES(?,?,?,?,?,?)')
    .run(id,operation,from,to,JSON.stringify(preview.before),JSON.stringify(preview.after));
  return {success:true,plan:publicPlan(machinePlans(date).plans.get(machine),true)};
 })();
}
