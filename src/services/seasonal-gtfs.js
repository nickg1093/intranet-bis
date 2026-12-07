// Pure GTFS archive selection. Service dates, not wall-clock acquisition order.
import {createHash} from 'node:crypto';
export const SOURCE_URL='https://alilaguna.it/attuale/alilaguna.zip';
export const HASH=/^[a-f0-9]{64}$/;
export const MAX_FEED_BYTES=20*1024*1024;
export const MAX_MANIFEST_BYTES=1024*1024;
export const digest=body=>createHash('sha256').update(body).digest('hex');
export function day(value) {
 const s=String(value||'').replace(/^(\d{4})(\d{2})(\d{2})$/,'$1-$2-$3');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s+'T12:00:00Z'))||new Date(s+'T12:00:00Z').toISOString().slice(0,10)!==s)throw Error('Data GTFS non valida: '+value);
 return s;
}
export function plusDay(value,delta){
 const d=new Date(day(value)+'T12:00:00Z');d.setUTCDate(d.getUTCDate()+delta);
 return d.toISOString().slice(0,10);
}
export const serviceDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
export function serviceSeconds(value){
 if(!/^\d{1,3}:[0-5]\d:[0-5]\d$/.test(value||''))throw Error('Ora GTFS non valida: '+value);
 const [h,m,s]=value.split(':').map(Number);return h*3600+m*60+s;
}
const max=(a,b)=>a>b?a:b,min=(a,b)=>a<b?a:b;
export function feedCoverage(feed){
 const ranges=Object.values(feed.calendar||{}).map(c=>[day(c.startDate),day(c.endDate)]);
 for(const rows of Object.values(feed.calendarDates||{}))for(const [date,type] of Object.entries(rows))if(type===1)ranges.push([day(date),day(date)]);
 if(!ranges.length)throw Error('GTFS senza copertura di servizio');
 if(ranges.some(([a,b])=>a>b))throw Error('Calendario GTFS invertito');
 const calendarFrom=ranges.map(r=>r[0]).sort()[0],calendarThrough=ranges.map(r=>r[1]).sort().at(-1);
 const declaredFrom=feed.feedInfo?.startDate?day(feed.feedInfo.startDate):null,declaredThrough=feed.feedInfo?.endDate?day(feed.feedInfo.endDate):null;
 if(declaredFrom&&declaredThrough&&declaredFrom>declaredThrough)throw Error('feed_info: intervallo invertito');
 const from=max(calendarFrom,declaredFrom||calendarFrom),through=min(calendarThrough,declaredThrough||calendarThrough);
 if(from>through)throw Error('feed_info e calendario non hanno date comuni');
 return {declaredFrom,declaredThrough,calendarFrom,calendarThrough,from,through};
}
export function activeServiceIds(feed,date){
 const iso=day(date),ymd=iso.replaceAll('-',''),weekday=new Date(iso+'T12:00:00Z').getUTCDay();
 const active=new Set(Object.entries(feed.calendar||{}).filter(([,c])=>c.weekdays[weekday]&&ymd>=c.startDate&&ymd<=c.endDate).map(([id])=>id));
 for(const [id,rows] of Object.entries(feed.calendarDates||{})){
  if(rows[ymd]===1)active.add(id);if(rows[ymd]===2)active.delete(id);
 }
 return active;
}
export function describeFeed(feed,body){
 if(!HASH.test(feed.sourceHash||'')||feed.feedInfo?.timezone!=='Europe/Rome')throw Error('Identità o fuso GTFS non valido');
 const size=Buffer.byteLength(body);if(!size||size>MAX_FEED_BYTES)throw Error('Dimensione JSON GTFS non valida');
 const acquiredAt=new Date(feed.downloadedAt).toISOString();
 return {id:feed.sourceHash,path:'feeds/'+feed.sourceHash+'.json',sha256:digest(body),bytes:size,
  source:feed.sourceUrl,acquiredAt,version:feed.feedInfo?.version??null,...feedCoverage(feed)};
}
export function validateManifest(m){
 if(!m||m.schemaVersion!==1||!Array.isArray(m.feeds)||!Array.isArray(m.selections)||!Array.isArray(m.conflicts)||m.feeds.length>2048||m.selections.length>4096||m.conflicts.length>2048)throw Error('Manifest GTFS non valido');
 const ids=new Map();
 for(const f of m.feeds){
  if(!HASH.test(f.id||'')||ids.has(f.id)||f.path!=='feeds/'+f.id+'.json'||!HASH.test(f.sha256||'')||!Number.isSafeInteger(f.bytes)||f.bytes<1||f.bytes>MAX_FEED_BYTES||f.source!==SOURCE_URL||!Number.isFinite(Date.parse(f.acquiredAt))||day(f.from)>day(f.through))throw Error('Versione GTFS non valida');
  ids.set(f.id,f);
 }
 let previous=null;
 for(const s of m.selections){
  const f=ids.get(s.feedId);
  if(!f||day(s.from)>day(s.through)||s.from<f.from||s.through>f.through||previous&&previous.through>=s.from)throw Error('Selezione GTFS non valida o sovrapposta');
  previous=s;
 }
 for(const c of m.conflicts)if(!ids.has(c.feedId)||day(c.from)>day(c.through))throw Error('Conflitto GTFS non valido');
 if(m.csv&&(!HASH.test(m.csv.id||'')||m.csv.path!=='csv/'+m.csv.id+'.json'||m.csv.sha256!==m.csv.id||!Number.isSafeInteger(m.csv.bytes)||m.csv.bytes<1||m.csv.bytes>4*1024*1024))throw Error('Pacchetto CSV non valido');
 return m;
}
export function seedManifest(feed,body){
 const f=describeFeed(feed,body);
 return validateManifest({schemaVersion:1,feeds:[f],selections:[{feedId:f.id,from:f.from,through:f.through}],conflicts:[],csv:null});
}
export function selectDescriptor(manifest,date){
 const iso=day(date),s=manifest.selections.find(r=>r.from<=iso&&iso<=r.through);
 return s?{...s,descriptor:manifest.feeds.find(f=>f.id===s.feedId)}:null;
}
function subtract(range,cut){
 if(range.through<cut.from||range.from>cut.through)return [range];
 return [...(range.from<cut.from?[{...range,through:plusDay(cut.from,-1)}]:[]),...(range.through>cut.through?[{...range,from:plusDay(cut.through,1)}]:[])];
}
function sorted(selections){
 return selections.sort((a,b)=>a.from.localeCompare(b.from)).reduce((acc,r)=>{
  const last=acc.at(-1);if(last&&last.feedId===r.feedId&&plusDay(last.through,1)===r.from)last.through=r.through;else acc.push({...r});return acc;
 },[]);
}
// The official declared later start is evidence of a new interval. Same-start,
// backward-dated, or undeclared overlapping revisions are not inferred.
export function addFeed(manifest,descriptor,{approval=null,reconsider=false}={}){
 validateManifest(manifest);const next=structuredClone(manifest);
 const known=next.feeds.find(f=>f.id===descriptor.id);
 if(known&&known.sha256!==descriptor.sha256)throw Error('Versione immutabile con contenuto diverso');
 if(known&&!approval&&!reconsider)return next;
 if(!known)next.feeds.push(descriptor);
 const proposed={feedId:descriptor.id,from:descriptor.from,through:descriptor.through};
 if(approval){
  proposed.from=day(approval.from);proposed.through=day(approval.through);
  if(approval.feedId!==descriptor.id||proposed.from<descriptor.from||proposed.through>descriptor.through||proposed.from>proposed.through)throw Error('Intervallo di revisione non valido');
 }
 let pending=[proposed],kept=[],conflicts=[];
 for(const current of next.selections){
  if(current.through<proposed.from||current.from>proposed.through){kept.push(current);continue;}
  const old=next.feeds.find(f=>f.id===current.feedId);
  const replace=Boolean(current.feedId===descriptor.id||approval||descriptor.declaredFrom&&descriptor.declaredFrom===descriptor.from&&descriptor.from>old.from);
  if(replace){kept.push(...subtract(current,proposed));}
  else{
   kept.push(current);pending=pending.flatMap(r=>subtract(r,current));
   conflicts.push({feedId:descriptor.id,previousFeedId:current.feedId,from:max(current.from,proposed.from),through:min(current.through,proposed.through)});
  }
 }
 next.selections=sorted([...kept,...pending]);
 next.conflicts=next.conflicts.filter(c=>c.feedId!==descriptor.id);
 next.conflicts.push(...conflicts);
 return validateManifest(next);
}
export function tripSignature(feed,id){
 const t=feed.trips[id];if(!t)return null;
 const route=feed.routes[t.routeId];
 const stopName=id=>[feed.stops[id]?.name||'',feed.stops[id]?.lat??null,feed.stops[id]?.lon??null];
 const rows=feed.departures.filter(r=>r.tripId===id).sort((a,b)=>a.stopSequence-b.stopSequence);
 return digest(JSON.stringify([t.routeId,route?.shortName,route?.longName,t.directionId,t.headsign,
  rows.map(r=>[r.stopId,stopName(r.stopId),r.stopSequence,r.time]),t.terminus&&[t.terminus.stopId,stopName(t.terminus.stopId),t.terminus.time]]));
}
