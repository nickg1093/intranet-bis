// Departure-list semantics are separate from the map's position engine.
import {secondsOf,secondsForService,railTrack} from './schedule-motion.js';
const boundary=value=>value==null||value===''?null:secondsOf(/^\d{1,3}:\d{2}$/.test(value)?value+':00':value);
const timeText=n=>[Math.floor(n/3600),Math.floor(n%3600/60),n%60].map(v=>String(v).padStart(2,'0')).join(':');
export function tripBounds(trip){
 const stops=railTrack(trip),start=secondsOf(trip.departureTime),end=stops.at(-1)?.seconds;
 return Number.isFinite(start)&&Number.isFinite(end)&&end>=start?{start,end,stops}:null;
}
export function dutySegments(trip,code){
 const bounds=tripBounds(trip);if(!bounds)return [];
 const {start,end,stops}=bounds,segments=[];
 for(const duty of trip.duties||[]){
  if(duty.code!==code)continue;
  const from=boundary(duty.from),through=boundary(duty.through);
  if((duty.from&&from==null)||(duty.through&&through==null))continue;
  const a=Math.max(start,from??start),b=Math.min(end,through??end);
  if(a>=b)continue;
  const first=stops.find(s=>s.seconds>=a),last=stops.findLast(s=>s.seconds<=b);
  const segment={start:a,end:b,time:timeText(a),from:first?.seconds===a?first.name:timeText(a).slice(0,-3),to:last?.seconds===b?last.name:timeText(b).slice(0,-3),uncertain:duty.status==='cambio_da_verificare',exclusiveEnd:through!=null&&through<=end};
  if(!segments.some(s=>s.start===a&&s.end===b&&s.uncertain===segment.uncertain&&s.exclusiveEnd===segment.exclusiveEnd))segments.push(segment);
 }
 return segments.sort((a,b)=>a.start-b.start||a.end-b.end);
}
export function departureScope(trips,date,clock,all){
 const now=secondsForService(date,clock),last=trips.reduce((end,t)=>Math.max(end,secondsOf(t.terminus?.time||t.stops?.at(-1)?.time)??-Infinity),-Infinity);
 const applicable=now!=null&&(date===clock.date||now<=last);
 return {now:applicable&&!all?now:null,applicable,all:all||!applicable};
}
export function departureMatches(trips,{line='',machine='',duty=''}={}){
 return trips.filter(t=>(!line||t.routeId===line)&&(!machine||t.machineShift===machine)&&(!duty||t.duties?.some(d=>d.code===duty)));
}
export function departureRows(trips,{now=null,machine='',duty='',query=''}={}){
 const stopsFor=t=>railTrack(t);
 if(query){
  const names=[...new Set(trips.flatMap(t=>stopsFor(t).map(s=>s.name)))];
  const exact=names.find(n=>n.toLocaleLowerCase('it')===query),matching=exact?[exact]:names.filter(n=>n.toLocaleLowerCase('it').includes(query)).slice(0,6);
  const rows=[];
  for(const trip of trips){
   const segments=duty?dutySegments(trip,duty):null;
   for(const stop of stopsFor(trip)){
    if(!matching.includes(stop.name)||stop.seconds==null||(now!=null&&stop.seconds<now))continue;
    if(segments&&!segments.some(s=>(now==null||!s.uncertain)&&stop.seconds>=s.start&&(stop.seconds<s.end||(!s.exclusiveEnd&&stop.seconds===s.end))))continue;
    rows.push({trip,stop,time:stop.time,start:stop.seconds,group:stop.name+'\u0000'+(trip.destination||trip.headsign||'Direzione non indicata')});
   }
  }
  return rows.sort((a,b)=>a.start-b.start||a.trip.id.localeCompare(b.trip.id));
 }
 const rows=[];
 for(const trip of trips){
  const bounds=tripBounds(trip),start=secondsOf(trip.departureTime);
  if(start==null)continue;
  if(duty){
   for(const segment of dutySegments(trip,duty)){
    if(now!=null&&(segment.uncertain||now>=segment.end))continue;
    rows.push({trip,segment,time:segment.time,start:segment.start,group:now==null?'all':now>=segment.start?'current':'next'});
   }
  }else if(machine){
   if(now!=null&&(bounds?now>=bounds.end:now>start))continue;
   rows.push({trip,time:trip.departureTime,start,group:now==null?'all':bounds&&now>=start?'current':'next'});
  }else if(now==null||start>=now){
   rows.push({trip,time:trip.departureTime,start,group:trip.destination||trip.headsign||'Direzione non indicata'});
  }
 }
 return rows.sort((a,b)=>a.start-b.start||a.trip.id.localeCompare(b.trip.id));
}
