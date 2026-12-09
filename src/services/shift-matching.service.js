import {DA_ASS,isUnassignedCode,isPendingAssignment,pendingTimes} from '../../public/js/shift-assignment.js';
import {validBounds,matchesTime} from '../../public/js/shift-swap-time.js';
import { addDays, minutes, validDate, validateShift, shiftTotals, sumTotals } from './shift-math.js';
import { shiftTemplate, shiftCatalog } from './shift-catalog.service.js';
import { suggestedAllowances, allowanceItems } from './shift-allowances.service.js';
export const REST_MINUTES=11*60; // conservative screening only, not a legal or company rule.
export const days=(from,to)=>{const a=[];for(let d=from;d<=to;d=addDays(d,1))a.push(d);return a;};
const romeDate=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'});
export const todayRome=()=>{const p=Object.fromEntries(romeDate.formatToParts(new Date()).map(x=>[x.type,x.value]));return [p.year,p.month,p.day].join('-');};
export function normalizeOffer(input,today=todayRome()) {
 if(!input||input.kind!=='work'||!validDate(input.from)||input.from<=today||input.from>addDays(today,366))return null;
 const to=input.from;
 if(!validDate(to)||to<input.from||to>addDays(today,366))return null;
 const code=typeof input.code==='string'?input.code.trim().toUpperCase():'';
 if(input.outside_catalog===true){
  if(code!=='FUORI CATALOGO'||input.manual_declared!==true||input.calendar_actual===true)return null;
  const row={kind:'work',shift_date:input.from,code,start_time:input.start_time,end_time:input.end_time,paid_minutes:input.paid_minutes,note:''};
  if(typeof row.start_time!=='string'||typeof row.end_time!=='string'||!/^\d{2}:\d{2}$/.test(row.start_time)||!/^\d{2}:\d{2}$/.test(row.end_time)||!validateShift(row)||!safetyInterval(row))return null;
  return {kind:'work',from:input.from,to,code,start_time:row.start_time,end_time:row.end_time,paid_minutes:row.paid_minutes,line:'',pontile:'',cavana:'',outside_catalog:true,manual_declared:true};
 }
 if(isUnassignedCode(code))return {kind:'work',from:input.from,to,code:DA_ASS,...pendingTimes(),line:'',pontile:'',cavana:''};
 const t=shiftTemplate(code,input.from);
 if(!t)return null;
 const row={kind:'work',shift_date:input.from,code,start_time:t.inizio,end_time:t.fine,paid_minutes:minutes(t.ore_retribuite),note:''};
 if(!validateShift(row)||!safetyInterval(row))return null;
 return {kind:'work',from:input.from,to,code,start_time:row.start_time,end_time:row.end_time,paid_minutes:row.paid_minutes,line:t.linea,pontile:t.pontile_cambio,cavana:t.cavana};
}
export const restDates=w=>w?.mode==='rest'?(w.rest_dates||[w.from]):[];
export const isRestKind=kind=>kind==='rest'||kind==='comp_rest';
export const restKindAt=(wanted,date)=>wanted?.comp_rest_dates?.includes(date)?'comp_rest':'rest';
export function normalizeWanted(input,offer,today=todayRome()) {
 if(input?.target_date!==undefined){if(!validDate(input.target_date)||!offer)return null;const mode=input.target_date===offer.from?'same':'rest';if(mode==='same'&&input.rest_dates?.length)return null;const {target_date,...rest}=input;input={...rest,mode,from:mode==='same'?offer.from:(rest.rest_dates?.length?[...rest.rest_dates].sort()[0]:target_date)};if(mode==='rest'&&rest.rest_dates?.length&&!rest.rest_dates.includes(target_date))return null;}
 if(!input||!['same','rest'].includes(input.mode)||offer?.kind!=='work')return null;
 let alternatives=[];
 if(input.mode==='rest'){
  if(input.rest_dates!==undefined&&(!Array.isArray(input.rest_dates)||!input.rest_dates.length||input.rest_dates.length>7))return null;
  alternatives=input.rest_dates?[...input.rest_dates]:[input.from];
  if(new Set(alternatives).size!==alternatives.length||alternatives.some(d=>!validDate(d)||d===offer.from||d<=today||d>addDays(today,366)))return null;
  alternatives.sort();
  if(input.from&&input.from!==alternatives[0]||input.to&&input.to!==alternatives.at(-1))return null;
 }else if(input.rest_dates!==undefined)return null;
 const compensatory=input.comp_rest_dates===undefined?[]:input.comp_rest_dates;
 if(!Array.isArray(compensatory)||new Set(compensatory).size!==compensatory.length||compensatory.some(d=>!alternatives.includes(d)))return null;
 const from=input.mode==='same'?offer.from:input.mode==='open'?null:input.mode==='rest'?alternatives[0]:input.from;
 const to=input.mode==='same'?offer.from:input.mode==='open'?null:input.mode==='rest'?alternatives.at(-1):input.to||from;
 if(from&&(!validDate(from)||!validDate(to)||to<from||to>addDays(from,366)||to<=today||to>addDays(today,366)))return null;
 if(input.mode==='dates'&&!from)return null;
 const start=offer.kind==='work'?(input.start||null):null,end=offer.kind==='work'?(input.end||null):null;
 if((start&&typeof start!=='string')||(end&&typeof end!=='string'))return null;
 if((start&&minutes(start)==null)||(end&&minutes(end)==null)||(start&&end&&start>end))return null;
 const startBefore=input.start_before||null;
 if(!validBounds({start,start_before:startBefore,end}))return null;
 const line=offer.kind==='work'&&typeof input.line==='string'?input.line.trim():'';
 if(line&&!shiftCatalog.some(t=>t.linea===line))return null;
 const code=typeof input.code==='string'?input.code.trim().toUpperCase():'',band=input.band||'';
 if(isUnassignedCode(code)&&(line||start||end||startBefore||band))return null;
 if(code&&!isUnassignedCode(code)&&(!shiftCatalog.some(t=>t.codice===code)||from&&from===to&&!shiftTemplate(code,from)||alternatives.length>1&&!alternatives.some(d=>shiftTemplate(code,d))))return null;
 if(!['','morning','afternoon','evening'].includes(band))return null;
 return {mode:input.mode,from,to,start,end,line,...(code?{code}:{}),...(band?{band}:{}),...(startBefore?{start_before:startBefore}:{}),...(alternatives.length>1?{rest_dates:alternatives}:{}),...(compensatory.length?{comp_rest_dates:[...compensatory].sort()}:{})};
}
export function compatibleProfiles(a,b) {return !!a&&!!b&&['captain','sailor'].includes(a.professional_role)&&a.professional_role===b.professional_role;}
export function wantedMatches(offer,wanted,other) {
 if(offer?.kind!=='work'||other?.kind!=='work'||!wanted||!['same','rest'].includes(wanted.mode))return false;
 if(wanted.mode==='same'&&offer.from!==other.from)return false;
 if(wanted.from&&(other.from<wanted.from||other.to>wanted.to))return false;
 if(offer.from===other.from&&offer.code===other.code&&offer.start_time===other.start_time&&offer.end_time===other.end_time)return false;
 if(wanted.mode==='rest'&&(offer.from===other.from||!restDates(wanted).includes(other.from)))return false;
 if(wanted.code&&wanted.code!==other.code)return false;
 if(wanted.line&&wanted.line!==other.line)return false;
 return matchesTime(other,wanted);
}
export function mutualMatch(a,b) {return wantedMatches(a.offer,a.wanted,b.offer)&&wantedMatches(b.offer,b.wanted,a.offer);}
const minuteDate=d=>Date.parse(d+'T00:00:00Z')/60000;
export function interval(row) {
 const start=minutes(row.start_time),end=minutes(row.end_time);
 if(start==null||end==null||start===end||!validDate(row.shift_date))return null;
 return [minuteDate(row.shift_date)+start,minuteDate(row.shift_date)+end+(end<=start?1440:0)];
}
// Wall-clock arithmetic above remains the payroll/catalogue comparison.
 // Real elapsed minutes are used only for safety checks in Europe/Rome.
const romeClock=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const offsetCache=new Map();
function localMinute(utc){
 const p=Object.fromEntries(romeClock.formatToParts(new Date(utc*60000)).map(x=>[x.type,x.value]));
 return minuteDate([p.year,p.month,p.day].join('-'))+Number(p.hour)*60+Number(p.minute);
}
function offsetsFor(date){
 if(offsetCache.has(date))return offsetCache.get(date);
 const d=minuteDate(date),offsets=[...new Set([-1440,720,2880].map(delta=>localMinute(d+delta)-(d+delta)))];
 if(offsetCache.size>=400)offsetCache.delete(offsetCache.keys().next().value);
 offsetCache.set(date,offsets);return offsets;
}
// Cache only deterministic timezone conversions, never private calendar rows.
const instantCache=new Map();
export function romeInstants(date,time){
 const m=minutes(time);
 if(!validDate(date)||m==null)return [];
 const key=date+'|'+m;
 if(instantCache.has(key))return instantCache.get(key).slice();
 const local=minuteDate(date)+m;
 const result=offsetsFor(date).map(offset=>local-offset).filter(utc=>localMinute(utc)===local).sort((a,b)=>a-b);
 if(instantCache.size>=4096)instantCache.delete(instantCache.keys().next().value);
 instantCache.set(key,result);return result.slice();
}
export function safetyInterval(row){
 const wall=interval(row);if(!wall)return null;
 const endDate=row.end_time<=row.start_time?addDays(row.shift_date,1):row.shift_date;
 const starts=romeInstants(row.shift_date,row.start_time),ends=romeInstants(endDate,row.end_time);
 if(!starts.length||!ends.length)return null;
 // Repeated autumn hours have no fold in the current calendar schema:
 // use earliest start and latest end to avoid overstating available rest.
 return [starts[0],ends.at(-1)];
}
export function workRow(offer){return {kind:'work',shift_date:offer.from,code:offer.code,start_time:offer.start_time,end_time:offer.end_time,paid_minutes:offer.paid_minutes,note:''};}
export function calendarScreen(rows,offered,incoming,sourceIds=[]) {
 const others=rows.filter(r=>!sourceIds.includes(r.id));
 // Unknown days are never evidence of availability.
 if(offered?.kind!=='work'||incoming?.kind!=='work')return {status:'conflict'};
 const pending=isPendingAssignment(incoming);
 if(pending){
  // No invented interval: only an incompatible entry on the same service date is a known conflict.
  return {status:others.some(row=>row.shift_date===incoming.from&&!(isRestKind(row.kind)&&offered.from!==incoming.from))?'conflict':'unknown'};
 }
 const next=safetyInterval(workRow(incoming));
 if(!next)return {status:'rest_warning'};
 for(const row of others){
  if(!['work','missed_rest'].includes(row.kind)){
   const day=romeInstants(row.shift_date,'00:00')[0],endDay=romeInstants(addDays(row.shift_date,1),'00:00')[0];
   if(day<next[1]&&endDay>next[0]&&!(isRestKind(row.kind)&&offered.from!==incoming.from&&row.shift_date===incoming.from))return {status:'conflict'};
   continue;
  }
  if(isPendingAssignment(row)){if(row.shift_date===incoming.from)return {status:'conflict'};continue;}
  const i=safetyInterval(row);if(!i){if(row.shift_date>=addDays(incoming.from,-1)&&row.shift_date<=addDays(incoming.from,1))return {status:'rest_warning'};continue;}
  if(i[0]<next[1]&&next[0]<i[1])return {status:'conflict'};
  const gap=Math.max(i[0]-next[1],next[0]-i[1]);
  if(gap<REST_MINUTES)return {status:'rest_warning'};
 }
 return {status:'unknown'}; // calendar may be incomplete
}
export function estimate(offer,qualification){
 if(offer.kind==='vacation')return {kind:'vacation',calendar_days:days(offer.from,offer.to).length};
 if(isPendingAssignment(offer))return {kind:'work',paid_minutes:null,presence_minutes:null,overtime:null,shortfall:null,night:null,allowances_known:false,allowances:[],unassigned:true};
 const row=workRow(offer), totals=shiftTotals(row);
 const flags=offer.outside_catalog?{}:suggestedAllowances({code:offer.code,date:offer.from,qualification,paidMinutes:offer.paid_minutes,template:shiftTemplate(offer.code,offer.from)});
 return {kind:'work',paid_minutes:offer.paid_minutes,presence_minutes:interval(row)[1]-interval(row)[0],overtime:totals.overtime_gross,shortfall:totals.shortfall,night:totals.night,...(offer.outside_catalog?{allowances_known:false}:{}),allowances:allowanceItems.filter(x=>flags[x.id]).map(x=>x.label||x.etichetta||x.id)};
}

// Same rules as the personal calendar, calculated only for the affected
// service dates. Do not infer the rest of the month or euro amounts.
const restRow=(date,kind)=>({kind,shift_date:date,code:kind==='comp_rest'?'Riposo compensativo':'Riposo',start_time:'00:00',end_time:'00:00',paid_minutes:0,note:''});
export function exchangeComparison(offered,incoming,qualification,rest=null){
 const result={offered:estimate(offered,qualification),incoming:estimate(incoming,qualification)};
 if(offered.kind!=='work'||incoming.kind!=='work')return result;
 const before=[workRow(offered)],after=[workRow(incoming)];
 if(offered.from!==incoming.from){
  if(!rest||!isRestKind(rest.own)||!isRestKind(rest.other))return result;
  before.push(restRow(incoming.from,rest.own));after.push(restRow(offered.from,rest.own));
  result.rest=rest;
 }
 const keys=['worked_actual','paid_total','overtime_gross','shortfall','compensatory','overtime_ferial','overtime_festive','overtime','night','night_ferial','festive_night','festive_work','festive_work_days','holiday_not_enjoyed','sunday_work_days','rests','comp_rests','unassigned_days'];
 const totals=list=>{const t=sumTotals(list);return Object.fromEntries(keys.map(k=>[k,t[k]]));};
 const compare=(a,b)=>{const current=totals(a),proposed=totals(b);return {current,proposed,delta:Object.fromEntries(keys.map(k=>[k,proposed[k]-current[k]]))};};
 result.impact=compare(before,after);
 result.months=[...new Set([...before,...after].map(r=>r.shift_date.slice(0,7)))].sort().map(month=>({month,...compare(before.filter(r=>r.shift_date.startsWith(month)),after.filter(r=>r.shift_date.startsWith(month)))}));
 return result;
}
