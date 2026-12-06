// Canonical time model. All coordinates are seconds of the GTFS service day,
// including hours >=24. Intervals are [from,to); null boat = explicit gap.
// Legacy initial assignments remain intact; no fabricated historical changes.
export const serviceSeconds = value => {
 const m=/^(\d{1,3}):([0-5]\d)(?::([0-5]\d))?$/.exec(String(value??''));
 return m?Number(m[1])*3600+Number(m[2])*60+Number(m[3]||0):null;
};
export const serviceTime = n => Number.isInteger(n)?String(Math.floor(n/3600)).padStart(2,'0')+':'+String(Math.floor(n%3600/60)).padStart(2,'0')+(n%60?':'+String(n%60).padStart(2,'0'):''):'—';
const stopsOf = trip => [...(trip.stops||[]), ...(trip.terminus?[trip.terminus]:[])];
export function machineContext(schedule,machine) {
 const trips=(schedule.trips||[]).filter(t=>t.machineShift===machine&&!t.machineAmbiguous).map(trip=>{
  const stops=stopsOf(trip),from=serviceSeconds(stops[0]?.time),to=serviceSeconds(stops.at(-1)?.time);
  return {trip,stops,from,to};
 }).filter(t=>t.from!==null&&t.to!==null&&t.to>t.from).sort((a,b)=>a.from-b.from||a.trip.id.localeCompare(b.trip.id));
 if(!trips.length)return null;
 const from=Math.min(...trips.map(t=>t.from)),to=Math.max(...trips.map(t=>t.to));
 const options=[];
 for(const t of trips) for(const [i,s] of t.stops.entries()){
  const second=serviceSeconds(s.time);
  if(second===null||second>=to||second<from||!Number.isInteger(Number(s.sequence))||s.sequence==null)continue;
  options.push({kind:i===0?'departure':'stop',trip_id:t.trip.id,stop_sequence:Number(s.sequence),stop_id:s.stopId??null,anchor_time:s.time,second,stop_name:s.name,route:t.trip.routeId,origin:t.trip.origin,destination:t.trip.destination});
 }
 const ambiguous=trips.some((t,i)=>trips.slice(i+1).some(n=>n.from<t.to));
 return {from,to,passengerFrom:from,passengerTo:to,mode:'gtfs',trips,options:options.sort((a,b)=>a.second-b.second||a.trip_id.localeCompare(b.trip_id)||a.stop_sequence-b.stop_sequence),ambiguous};
}
const sameAnchor=(row,option)=>row.anchor_kind===option.kind&&row.trip_id===option.trip_id&&Number(row.stop_sequence)===option.stop_sequence&&String(row.stop_id??'')===String(option.stop_id??'')&&serviceSeconds(row.anchor_time)===option.second&&row.from_second===option.second;
export function anchorValid(row,ctx){
 if(row.anchor_kind==='time')return row.from_second>=(ctx.passengerFrom??ctx.from)&&row.from_second<(ctx.passengerTo??ctx.to)&&!ctx.trips.some(t=>t.from<row.from_second&&row.from_second<t.to);
 return ctx.options.some(o=>sameAnchor(row,o));
}
function error(message,status=400,options=[]){return {error:message,status,options};}
// Manual coordinates describe ordering within the selected service date,
// not an asserted beginning, end or duration of service.
export const MANUAL_END=48*3600;
export function manualContext(){return {from:0,to:MANUAL_END,mode:'manual',trips:[],options:[],ambiguous:false};}
export function resolveAnchor(input,ctx){
 if(!ctx||ctx.ambiguous||!['gtfs','manual'].includes(ctx.mode))return error('Turno macchina non determinabile dagli orari.',409);
 if(input?.kind==='initial')return {initial:true,second:ctx.from};
 if(input?.kind==='departure'&&ctx.mode==='gtfs'){
  const matches=ctx.options.filter(o=>o.kind==='departure'&&o.trip_id===input.trip_id&&o.stop_sequence===Number(input.stop_sequence));
  if(matches.length!==1)return error('Partenza non verificabile: ricarica gli orari.',409);
  const a=matches[0];
  return {...a,anchor_kind:a.kind,from_second:a.second};
 }
 if(ctx.mode!=='manual'||input?.kind!=='time')return error('Decorrenza non consentita per questo turno.');
 if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.time||'')||(input.next_day!==undefined&&typeof input.next_day!=='boolean'))return error('Scegli un orario valido.');
 const second=serviceSeconds(input.time)+(input.next_day===true?86400:0);
 if(second<=ctx.from||second>=ctx.to)return error('Orario fuori dal servizio del turno macchina. Per la barca iniziale usa Da inizio servizio.');
 return {anchor_kind:'time',from_second:second,second,trip_id:null,stop_sequence:null,stop_id:null,anchor_time:serviceTime(second)};
}
export function bandsFor(ctx,initial,changes=[]){
 if(!ctx)return [];
 const boundaries=[{from_second:ctx.from,boat_id:initial?.boat_id??null,nome:initial?.nome??null,soglia_tronchetto:initial?.soglia_tronchetto??null,soglia_guglie:initial?.soglia_guglie??null,anchor_kind:'initial',verified:!ctx.ambiguous,recorded:!!initial}];
 // Preserve old change times even if feed changed: no silent reattachment.
 for(const row of changes.slice().sort((a,b)=>a.from_second-b.from_second)){
  if(row.from_second<ctx.from){boundaries[0]={...boundaries[0],boat_id:null,nome:null,verified:false};continue;}
  if(row.from_second>=ctx.to)continue;
  const entry={...row,verified:!ctx.ambiguous&&anchorValid(row,ctx),recorded:true};
  if(row.from_second===ctx.from)boundaries[0]=entry;else boundaries.push(entry);
 }
 return boundaries.map((b,i)=>({...b,from:b.from_second,to:boundaries[i+1]?.from_second??ctx.to,stored_name:b.nome??null,boat_id:b.verified?b.boat_id:null,nome:b.verified?b.nome:null})).filter(b=>b.to>b.from);
}
export function sliceBands(bands,from,to){
 if(!Number.isFinite(from)||!Number.isFinite(to)||to<=from)return [];
 const result=[];let cursor=from;
 const gap=(a,b)=>({from:a,to:b,boat_id:null,nome:null,verified:false});
 for(const band of bands){
  const a=Math.max(from,band.from),b=Math.min(to,band.to);
  if(a>=b)continue;
  if(a>cursor)result.push(gap(cursor,a));
  result.push({...band,from:a,to:b});cursor=b;
 }
 if(cursor<to)result.push(gap(cursor,to));
 return result;
}
export function boatForInterval(bands,from,to){
 const slices=sliceBands(bands,from,to);
 if(!slices.length||slices.some(b=>!b.verified||!b.boat_id)||new Set(slices.map(b=>b.boat_id)).size!==1)return null;
 return slices[0];
}
