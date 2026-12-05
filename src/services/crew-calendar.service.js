// Read-only bounded projection; no machine, offer, roster or salary data.
import db from '../config/database.js';
import {validDate,minutes,validateShift} from './shift-math.js';
import {shiftTemplate} from './shift-catalog.service.js';
import {getDepartures} from './gtfs.service.js';
import {ruleDates,projectRule} from './shift-recurrence.service.js';
const roles=['captain','sailor'];
export const crewEnabled=()=>process.env.CREW_CALENDAR_ENABLED==='1'&&process.env.CREW_CALENDAR_APPROVED_VERSION==='crew-calendar-v1';
export const crewAccess=user=>crewEnabled()&&['captain','sailor','inspector'].includes(user?.professional_role);
const seconds=value=>{const m=/^(\d{1,2}):([0-5]\d)(?::([0-5]\d))?$/.exec(value||'');return m?Number(m[1])*3600+Number(m[2])*60+Number(m[3]||0):null;};
const clock=n=>String(Math.floor(n/3600)).padStart(2,'0')+':'+String(Math.floor(n%3600/60)).padStart(2,'0')+(n%60?':'+String(n%60).padStart(2,'0'):'');
const roleNames={captain:'Comandante',sailor:'Marinaio'};
const missing=role=>({state:'missing',role:roleNames[role]});
const uncertain=role=>({state:'uncertain',role:roleNames[role]});
const publicRole=x=>x?.state==='resolved'?{state:x.state,role:x.role,nome:x.nome,cognome:x.cognome}:x;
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
 return rows;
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
 const candidates=rows.filter(r=>r.kind==='work'&&roles.includes(r.professional_role)&&r.shift_date===date&&template(r.code,date)&&bounds(r)).map(r=>({...r,...bounds(r)}));
 const inRange=d=>d.fromSecond!=null&&d.toSecond!=null&&d.fromSecond<d.toSecond;
 const applicable=duties.filter(inRange),boundaries=new Set([start,end]);
 const add=n=>{if(n>start&&n<end)boundaries.add(n);};
 for(const d of applicable){add(d.fromSecond);add(d.toSecond);}
 for(const r of candidates){add(r.from);add(r.to);}
 const competing=otherTrips.filter(t=>t.id!==trip.id).map(t=>tripRanges(t,date,template)).filter(Boolean).flatMap(t=>t.duties.filter(inRange));
 for(const d of competing)if(applicable.some(x=>x.code===d.code)||candidates.some(r=>r.code===d.code)){add(d.fromSecond);add(d.toSecond);}
 const points=[...boundaries].sort((a,b)=>a-b);
 function atSecond(n){
  const active=applicable.filter(d=>d.fromSecond<=n&&n<d.toSecond),codes=[...new Set(active.map(d=>d.code))];
  const doubtful=active.some(d=>!d.known||!['intera','tratto'].includes(d.status))||duties.some(d=>!inRange(d))||
    competing.some(d=>codes.includes(d.code)&&d.fromSecond<=n&&n<d.toSecond);
  return {codes,roles:Object.fromEntries(roles.map(role=>{
   if(doubtful||!codes.length)return [role,uncertain(role)];
   const matches=new Map(candidates.filter(r=>r.professional_role===role&&codes.includes(r.code)&&r.from<=n&&n<r.to).map(r=>[r.user_id,r]));
   if(matches.size>1)return [role,uncertain(role)];
   const r=matches.values().next().value;
   if(r&&candidates.some(other=>other.user_id===r.user_id&&!codes.includes(other.code)&&other.from<=n&&n<other.to&&competing.some(d=>d.code===other.code&&d.fromSecond<=n&&n<d.toSecond)))return [role,uncertain(role)];
   return [role,r?{state:'resolved',role:roleNames[role],nome:r.nome,cognome:r.cognome,id:r.user_id}:missing(role)];
  }))};
 }
 const segments=[];
 for(let i=0;i<points.length-1;i++){
  const from=points[i],to=points[i+1],current=atSecond(from);if(!current.codes.includes(code))continue;
  const previous=segments.at(-1);
  if(previous&&previous.to===from&&JSON.stringify(previous.current)===JSON.stringify(current))previous.to=to;else segments.push({from,to,current});
 }
 const result={source:'Equipaggio da calendario',serviceDate:date,code,trip:{id:trip.id,line:trip.routeId,origin:trip.origin||stops[0].name,destination:trip.destination||stops.at(-1).name},segments:segments.map(s=>({from:clock(s.from),to:clock(s.to),fromStop:stopAt(s.from),toStop:stopAt(s.to),codes:s.current.codes,roles:Object.fromEntries(roles.map(role=>[role,publicRole(s.current.roles[role])]))}))};
 if(!segments.length)result.segments=[{from:clock(start),to:clock(end),fromStop:stopAt(start),toStop:stopAt(end),codes:[code],roles:Object.fromEntries(roles.map(role=>[role,uncertain(role)]))}];
 if(at!==null){
  const time=seconds(at);if(time==null||time<start||time>end||!selected.some(d=>d.from&&d.fromSecond===time||d.through&&d.toSecond===time))return null;
  const before=time>start?atSecond(time-1).roles:null,after=time<end?atSecond(time).roles:null;
  result.handover={time:clock(time),stopName:stopAt(time),roles:Object.fromEntries(roles.map(role=>{
   const a=before?.[role],b=after?.[role];
   if(a?.state==='resolved'&&b?.state==='resolved'&&a.id===b.id)return [role,{stays:publicRole(b)}];
   return [role,{leaves:publicRole(a)||null,joins:publicRole(b)||null}];
  }))};
 }
 return result;
}
export function crewForRequest({date,code,tripId,at=null}){
 if(!validDate(date)||!/^[A-Z0-9]{1,32}$/.test(code)||!tripId||tripId.length>128||at!==null&&!/^\d{2}:\d{2}$/.test(at))return {status:400};
 if(!shiftTemplate(code,date))return {status:404};
 const schedule=getDepartures(date),trip=schedule.trips.find(t=>t.id===tripId);
 if(!schedule.available||!trip||!trip.duties.some(d=>d.code===code))return {status:404};
 const data=db.transaction(()=>resolveCrew({trip,date,code,at,rows:calendarCrewRows(date),otherTrips:schedule.trips}))();
 return data?{status:200,data}:{status:404};
}
