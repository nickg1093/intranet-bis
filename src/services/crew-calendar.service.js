// Read-only bounded projection; no machine, offer, roster or salary data.
import db from '../config/database.js';
import {hasPrivacyConsent} from './privacy.js';
import {validDate,minutes,validateShift,addDays} from './shift-math.js';
import {shiftTemplate} from './shift-catalog.service.js';
import {getDepartures} from './gtfs.service.js';
import {serviceStart} from '../../public/js/schedule-motion.js';
import {ruleDates,projectRule} from './shift-recurrence.service.js';
// Account qualification determines eligibility only, never the onboard duty.
const eligibleQualifications=['captain','sailor'];
export const crewEnabled=()=>process.env.CREW_CALENDAR_ENABLED==='1'&&process.env.CREW_CALENDAR_APPROVED_VERSION==='crew-calendar-v2';
export const crewAccess=user=>crewEnabled()&&['captain','sailor','inspector'].includes(user?.professional_role);
const seconds=value=>{const m=/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(value||'');return m?Number(m[1])*3600+Number(m[2])*60+Number(m[3]||0):null;};
const clock=n=>String(Math.floor(n/3600)).padStart(2,'0')+':'+String(Math.floor(n%3600/60)).padStart(2,'0')+(n%60?':'+String(n%60).padStart(2,'0'):'');
const publicPerson=({nome,cognome})=>({nome,cognome});
const comparePeople=(a,b)=>a.cognome.localeCompare(b.cognome,'it')||a.nome.localeCompare(b.nome,'it')||String(a.id).localeCompare(String(b.id));
const publicState=x=>x?{state:x.state,people:x.people.map(publicPerson)}:null;
const bounds=row=>{const start=minutes(row.start_time),end=minutes(row.end_time);return start==null||end==null||start===end?null:{from:start*60,to:(end<=start?end+1440:end)*60};};
// The calendar already defines the shift date as the service date even after midnight.
export function calendarCrewRows(date){
 const eligible="u.active=1 AND u.verified=1 AND u.approved_at IS NOT NULL AND u.professional_role IN ('captain','sailor')";
 const rows=db.prepare(`SELECT s.user_id,s.series_id,s.shift_date,s.code,s.kind,s.start_time,s.end_time,u.professional_role,u.nome,u.cognome
 FROM personal_shifts s JOIN users u ON u.id=s.user_id WHERE s.shift_date=? AND ${eligible}`).all(date);
 const materialized=new Set(rows.filter(r=>r.series_id).map(r=>r.user_id+':'+r.series_id));
 const rules=db.prepare(`SELECT r.*,u.professional_role,u.nome,u.cognome FROM shift_recurrence_rules r JOIN users u ON u.id=r.user_id
 WHERE r.start_date<=? AND (r.until_date IS NULL OR r.until_date>=?) AND ${eligible}
 AND NOT EXISTS(SELECT 1 FROM shift_recurrence_exceptions e WHERE e.series_id=r.series_id AND e.shift_date=?)`).all(date,date,date);
 for(const rule of rules){
  if(materialized.has(rule.user_id+':'+rule.series_id)||![...ruleDates(rule,date,date)].length)continue;
  const entry=projectRule(rule,date);if(!entry||!validateShift(entry))continue;
  const {shift_date,code,kind,start_time,end_time}=entry;
  rows.push({user_id:rule.user_id,shift_date,code,kind,start_time,end_time,professional_role:rule.professional_role,nome:rule.nome,cognome:rule.cognome});
 }
 return rows.filter(r=>hasPrivacyConsent(r.user_id,'calendar')&&hasPrivacyConsent(r.user_id,'crew_calendar'));
}
function tripRanges(trip,date,template){
 const stops=[...(trip.stops||[]),...(trip.terminus?[trip.terminus]:[])],start=seconds(stops[0]?.time),end=seconds(stops.at(-1)?.time);
 if(start==null||end==null||end<=start)return null;
 return {stops,start,end,duties:(trip.duties||[]).map(d=>({...d,fromSecond:d.from?seconds(d.from):start,toSecond:d.through?seconds(d.through):end,known:Boolean(template(d.code,date))}))};
}
export function resolveCrew({trip,date,code,at=null,rows,template=shiftTemplate,otherTrips=[]}){
 const range=tripRanges(trip,date,template);if(!range)return null;
 const {stops,start,end,duties}=range,selected=duties.filter(d=>d.code===code&&d.known);
 if(!selected.length)return null;
 const stopAt=n=>stops.find(s=>seconds(s.time)===n)?.name||null;
 const candidates=rows.filter(r=>r.kind==='work'&&eligibleQualifications.includes(r.professional_role)&&r.shift_date===date&&template(r.code,date)&&bounds(r)).map(r=>({...r,...bounds(r)}));
 const inRange=d=>d.fromSecond!=null&&d.toSecond!=null&&d.fromSecond<d.toSecond;
 const applicable=duties.filter(inRange),boundaries=new Set([start,end]);
 const add=n=>{if(n>start&&n<end)boundaries.add(n);};
 for(const d of applicable){add(d.fromSecond);add(d.toSecond);}
 for(const r of candidates){add(r.from);add(r.to);}
 const competing=otherTrips.filter(t=>t.id!==trip.id).map(t=>tripRanges(t,date,template)).filter(Boolean).flatMap(t=>t.duties.filter(inRange));
 for(const d of competing)if(applicable.some(x=>x.code===d.code)||candidates.some(r=>r.code===d.code)){add(d.fromSecond);add(d.toSecond);}
 const points=[...boundaries].sort((a,b)=>a-b);
 function atSecond(n){
  const active=applicable.filter(d=>d.fromSecond<=n&&n<d.toSecond),codes=[...new Set(active.map(d=>d.code))].sort();
  const ambiguous=active.some(d=>!d.known||!['intera','tratto'].includes(d.status))||duties.some(d=>!inRange(d))||
    competing.some(d=>codes.includes(d.code)&&d.fromSecond<=n&&n<d.toSecond);
  if(ambiguous||!codes.length)return {codes,state:'uncertain',people:[],blocked:[],ambiguous:true};
  const matches=new Map(candidates.filter(r=>codes.includes(r.code)&&r.from<=n&&n<r.to).map(r=>[r.user_id,r]));
  const people=[],blocked=[];
  for(const [id,r] of matches){
   // A concurrent incompatible trip invalidates this person's assignment,
   // not that of the other associated people. Do not expose their name.
   const conflict=candidates.some(other=>other.user_id===id&&!codes.includes(other.code)&&other.from<=n&&n<other.to&&competing.some(d=>d.code===other.code&&d.fromSecond<=n&&n<d.toSecond));
   if(conflict)blocked.push(id);else people.push({id,nome:r.nome,cognome:r.cognome});
  }
  people.sort(comparePeople);blocked.sort((a,b)=>String(a).localeCompare(String(b)));
  const state=blocked.length?'uncertain':people.length===0?'missing':people.length===1?'incomplete':people.length>2?'multiple':'resolved';
  return {codes,state,people,blocked,ambiguous:false};
 }
 const segments=[];
 for(let i=0;i<points.length-1;i++){
  const from=points[i],to=points[i+1],current=atSecond(from);if(!current.codes.includes(code))continue;
  const previous=segments.at(-1);
  if(previous&&previous.to===from&&JSON.stringify(previous.current)===JSON.stringify(current))previous.to=to;else segments.push({from,to,current});
 }
 const result={source:'Equipaggio da calendario',serviceDate:date,code,trip:{id:trip.id,line:trip.routeId,origin:trip.origin||stops[0].name,destination:trip.destination||stops.at(-1).name},segments:segments.map(s=>({from:clock(s.from),to:clock(s.to),fromStop:stopAt(s.from),toStop:stopAt(s.to),codes:s.current.codes,...publicState(s.current)}))};
 if(!segments.length)result.segments=[{from:clock(start),to:clock(end),fromStop:stopAt(start),toStop:stopAt(end),codes:[code],state:'uncertain',people:[]}];
 if(at!==null){
  const time=seconds(at);if(time==null||time<start||time>end||!selected.some(d=>d.from&&d.fromSecond===time||d.through&&d.toSecond===time))return null;
  const before=time>start?atSecond(time-1):null,after=time<end?atSecond(time):null;
  // Compare stable account identities, never names or qualifications.
  const ambiguous=Boolean(before?.ambiguous||after?.ambiguous);
  const blocked=new Set([...(before?.blocked||[]),...(after?.blocked||[])]);
  const prev=ambiguous?[]:(before?.people||[]).filter(p=>!blocked.has(p.id));
  const next=ambiguous?[]:(after?.people||[]).filter(p=>!blocked.has(p.id));
  const prevIds=new Set(prev.map(p=>p.id)),nextIds=new Set(next.map(p=>p.id));
  // A missing participant is not an inferred crew change. Only a known
  // account attached to an explicit ending/starting duty supports a variation.
  const ending=new Set(applicable.filter(d=>d.through&&d.toSecond===time).map(d=>d.code));
  const starting=new Set(applicable.filter(d=>d.from&&d.fromSecond===time).map(d=>d.code));
  const supports=(p,codes,side)=>candidates.some(r=>r.user_id===p.id&&codes.has(r.code)&&r.from<=side&&side<r.to);
  result.handover={time:clock(time),stopName:stopAt(time),before:before?{...publicState(before),count:before.people.length}:null,after:after?{...publicState(after),count:after.people.length}:null,
   state:ambiguous||blocked.size?'uncertain':'resolved',
   leaves:prev.filter(p=>!nextIds.has(p.id)&&supports(p,ending,time-1)).map(publicPerson),
   joins:next.filter(p=>!prevIds.has(p.id)&&supports(p,starting,time)).map(publicPerson),
   stays:next.filter(p=>prevIds.has(p.id)).map(publicPerson)};

 }
 return result;
}
const localClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
export function crewDateScope(date,now=new Date()){
 const parts=Object.fromEntries(localClock.formatToParts(now).map(p=>[p.type,p.value]));
 const today=parts.year+'-'+parts.month+'-'+parts.day;
 return {current:date===today,previous:date===addDays(today,-1),second:Number(parts.hour)*3600+Number(parts.minute)*60+Number(parts.second)};
}
export function crewTripInScope(date,trip,now=new Date()){
 const scope=crewDateScope(date,now);
 if(scope.current)return true;
 if(!scope.previous)return false;
 const end=seconds(trip.terminus?.time||trip.stops?.at(-1)?.time);
 return end!=null&&end>(now.getTime()-serviceStart(date))/1000;
}
export function crewForRequest({date,code,tripId,at=null,feedId=null,revision=null},now=new Date()){
 if(!validDate(date)||!/^[A-Z0-9]{1,32}$/.test(code)||!tripId||tripId.length>128||at!==null&&!/^\d{2}:\d{2}$/.test(at))return {status:400};
 const scope=crewDateScope(date,now);if(!scope.current&&!scope.previous)return {status:403,reason:'CREW_DATE_SCOPE'};
 if(!shiftTemplate(code,date))return {status:404};
 const schedule=getDepartures(date),trip=schedule.trips.find(t=>t.id===tripId);
 if(feedId&&feedId!==schedule.feedId||revision&&revision!==schedule.dataRevision)return {status:409,reason:'CREW_VERSION'};
 if(!schedule.available||!trip||!trip.duties.some(d=>d.code===code))return {status:404};
 if(!crewTripInScope(date,trip,now))return {status:403,reason:'CREW_DATE_SCOPE'};
 const data=db.transaction(()=>resolveCrew({trip,date,code,at,rows:calendarCrewRows(date),otherTrips:schedule.trips}))();
 return data?{status:200,data:{...data,feedId:schedule.feedId,dataRevision:schedule.dataRevision}}:{status:404};
}
