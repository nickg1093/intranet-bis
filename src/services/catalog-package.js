// Catalog and GTFS links share a versioned package; the CSV format is unchanged.
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {minutes,validDate} from './shift-math.js';
import {digest,plusDay,tripSignature} from './seasonal-gtfs.js';
export const catalogFields = ['linea', 'codice', 'inizio', 'fine', 'ore_retribuite',
  'turno_macchina', 'pontile_cambio', 'cavana', 'attivita', 'valido_dal', 'valido_al', 'fonte'];
export const linkFields = ['linea', 'codice', 'trip_id', 'da_ora', 'a_ora', 'stato', 'nota',
  'valido_dal', 'valido_al', 'fonte'];

// Le date mancanti rappresentano periodi aperti, senza date fisse nel codice.
function normalizeDate(value,name,line) {
  if(!value)return '';
  const italian=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  const date=italian ? `${italian[3]}-${italian[2]}-${italian[1]}` : value;
  if(!validDate(date))throw Error(`resources/${name}:${line} — data non valida (${value})`);
  return date;
}
export const periodStart=row=>row.valido_dal || '0000-01-01';
export const periodEnd=row=>row.valido_al || '9999-12-31';
export const inPeriod=(row,date)=>periodStart(row)<=date && date<=periodEnd(row);
export const periodsOverlap=(a,b)=>periodStart(a)<=periodEnd(b) && periodStart(b)<=periodEnd(a);
const location=row=>row._csv || 'CSV';

const allowed=/^(?:shift-(?:catalog|trips|allowances)\.csv|history\/shift-(?:catalog|trips)-[A-Za-z0-9._-]+\.csv)$/;
export function readCatalogFiles(root){
 const names=['shift-catalog.csv','shift-trips.csv','shift-allowances.csv',...readdirSync(resolve(root,'history')).filter(x=>/^shift-(catalog|trips)-.+\.csv$/.test(x)).sort().map(x=>'history/'+x)];
 return Object.fromEntries(names.map(name=>[name,readFileSync(resolve(root,name),'utf8')]));
}
function readRows(files,name,fields,optional=[]){
 const raw=files[name];if(typeof raw!=='string')throw Error('Risorsa CSV mancante: '+name);
 const [header,...lines]=raw.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
 const columns=header.split(';').map(x=>x.trim());
 if(columns.some(x=>!fields.includes(x)&&!optional.includes(x))||fields.some(x=>!columns.includes(x))||new Set(columns).size!==columns.length)throw Error('resources/'+name+':1 — intestazione CSV non valida');
 return lines.map((line,i)=>({line,number:i+2})).filter(({line})=>line.trim()&&!line.trimStart().startsWith('#')).map(({line,number})=>{
  const cells=line.split(';');
  if(cells.length!==columns.length)throw Error('resources/'+name+':'+number+' — numero di colonne errato');
  const row=Object.fromEntries(columns.map((field,i)=>[field,cells[i].trim()]));
  for(const field of optional)row[field]??='';
  row.valido_dal=normalizeDate(row.valido_dal,name,number);
  row.valido_al=normalizeDate(row.valido_al,name,number);
  Object.defineProperty(row,'_csv',{value:'resources/'+name+':'+number,enumerable:false});
  return row;
 });
}
export function readCatalogPackage(files){
 if(!files||Object.keys(files).some(n=>!allowed.test(n)||typeof files[n]!=='string')||Buffer.byteLength(JSON.stringify(files))>3*1024*1024)throw Error('Pacchetto CSV non valido o troppo grande');
 const read=(prefix,fields,optional=[])=>[...Object.keys(files).filter(n=>n.startsWith('history/'+prefix+'-')).sort().flatMap(n=>readRows(files,n,fields,optional)),...readRows(files,prefix+'.csv',fields,optional)];
 const catalog=read('shift-catalog',catalogFields,['mezzo_riferimento']),links=read('shift-trips',linkFields);
 const knownCodes=new Set(catalog.map(row=>row.codice));
 for(const row of catalog){
  const start=minutes(row.inizio),end=minutes(row.fine),paid=minutes(row.ore_retribuite),duration=start==null||end==null?-1:end<=start?end+1440-start:end-start;
  if(!/^[A-Z0-9]{1,32}$/.test(row.codice)||!row.linea||start==null||end==null||start===end||paid==null||paid>duration||periodStart(row)>periodEnd(row))throw Error(location(row)+' — turno '+row.codice+': orario, ore o validità non validi');
 }
 const byCode=new Map();
 for(const row of catalog){
  const prior=byCode.get(row.codice)||[];
  if(prior.some(r=>periodsOverlap(row,r)))throw Error(location(row)+' — periodi sovrapposti per '+row.codice);
  prior.push(row);byCode.set(row.codice,prior);
 }
 const seen=new Set();
 for(const row of links){
  const key=[row.codice,row.trip_id,row.da_ora,row.a_ora,row.valido_dal,row.valido_al].join('|');
  if(seen.has(key))throw Error(location(row)+' — associazione GTFS duplicata: '+row.codice+' / '+row.trip_id);
  seen.add(key);
  if(!knownCodes.has(row.codice)||!row.trip_id||!['intera','tratto','cambio_da_verificare'].includes(row.stato)||periodStart(row)>periodEnd(row))throw Error(location(row)+' — associazione GTFS non valida: '+row.codice+' / '+row.trip_id);
  if(!coveredByCatalog(row,byCode.get(row.codice)))throw Error(location(row)+' — '+row.codice+' non ha turni validi per tutto il periodo della corsa '+row.trip_id);
 }
 return {catalog,links};
}
// Refuse a replacement that erases already published historical dates.
export function preserveHistoricalPeriods(before,after,through){
 for(const [kind,fields] of [['catalog',catalogFields],['links',linkFields]]){
  const signature=r=>JSON.stringify(fields.filter(f=>!['valido_dal','valido_al','fonte','nota'].includes(f)).map(f=>r[f]||''));
  const next=after[kind];
  for(const old of before[kind]){
   const from=periodStart(old),end=periodEnd(old)<through?periodEnd(old):through;
   if(from>end)continue;
   let required=from;
   for(const row of next.filter(r=>signature(r)===signature(old)).sort((a,b)=>periodStart(a).localeCompare(periodStart(b)))){
    if(periodEnd(row)<required)continue;
    if(periodStart(row)>required)break;
    if(periodEnd(row)>=end){required=null;break;}
    required=plusDay(periodEnd(row),1);
   }
   if(required)throw Error(location(old)+' — storico già pubblicato da conservare: '+(old.codice||'')+' '+(old.trip_id||'')+' '+required+'–'+end);
  }
 }
}
export function coveredByCatalog(link,catalog){
 const related=catalog.filter(row=>row.codice===link.codice&&periodsOverlap(row,link)).sort((a,b)=>periodStart(a).localeCompare(periodStart(b)));
 let required=periodStart(link);
 for(const row of related){
  if(periodStart(row)>required)return false;
  if(periodEnd(row)>=periodEnd(link))return true;
  if(periodEnd(row)!=='9999-12-31')required=plusDay(periodEnd(row),1);
 }
 return false;
}
export const linkKey=row=>digest(JSON.stringify(linkFields.map(k=>row[k]||'')));
const norm=name=>String(name||'').toLowerCase().replace(/^(linea|line)\s*/,'').replace(/[^a-z0-9]/g,'');
const clockMinutes=time=>Number(time.split(':')[0])*60+Number(time.split(':')[1]);
export function linkProblem(row,feed){
 const trip=Object.hasOwn(feed.trips,row.trip_id)?feed.trips[row.trip_id]:null;
 if(!trip)return 'trip_id assente nel GTFS';
 const route=feed.routes[trip.routeId];
 const aliases=[trip.routeId,route?.shortName,route?.longName];
 if(!aliases.some(name=>norm(name)===norm(row.linea)))return 'linea non corrispondente alla corsa';
 const stops=feed.departures.filter(r=>r.tripId===row.trip_id).map(r=>clockMinutes(r.time));
 if(trip.terminus?.time)stops.push(clockMinutes(trip.terminus.time));
 const within=value=>!value||/^\d{2,3}:[0-5]\d$/.test(value)&&stops.length>0&&clockMinutes(value)>=Math.min(...stops)&&clockMinutes(value)<=Math.max(...stops);
 if(!within(row.da_ora)||!within(row.a_ora)||row.da_ora&&row.a_ora&&clockMinutes(row.da_ora)>clockMinutes(row.a_ora))return 'orario o sequenza del tratto non coerenti con la corsa';
 return null;
}
const max=(a,b)=>a>b?a:b,min=(a,b)=>a<b?a:b;
function report(row,from,through,status,reason,fix,feedId=null){
 return {key:linkKey(row),file:location(row),code:row.codice,trip:row.trip_id,from,through,status,reason,fix,feedId};
}
// Validate only on service intervals. A trip which does not operate on a
// particular weekday/holiday is not an invalid reference.
export function validateCatalogPackage(files,view,previous=null){
 const parsed=readCatalogPackage(files),bindings=[],issues=[];
 const prior=new Map();
 for(const b of previous?.bindings||[]){const rows=prior.get(b.key)||[];rows.push(b);prior.set(b.key,rows);}
 for(const row of parsed.links){
  const key=linkKey(row),from=periodStart(row),through=periodEnd(row);
  let required=from;
  const versions=view.manifest.selections.filter(s=>s.from<=through&&from<=s.through);
  for(const s of versions){
   const a=max(from,s.from),b=min(through,s.through);
   if(required<a)issues.push(report(row,required,plusDay(a,-1),'waiting','GTFS del periodo non disponibile','Attendere il feed ufficiale.'));
   required=b==='9999-12-31'?null:plusDay(b,1);
   const feed=view.feed(s.feedId),problem=linkProblem(row,feed);
   if(problem){issues.push(report(row,a,b,'error',problem,'Correggere trip_id, linea o estremi del tratto nel CSV.',s.feedId));continue;}
   const signature=tripSignature(feed,row.trip_id);
   // A previous row with reused ID cannot silently bind to a changed trip.
   // Changed periods/values produce a different row key and require a new
   // explicit CSV submission. Exact equivalence is not fuzzy matching.
   const old=prior.get(key)||[];
   if(old.some(p=>p.signature!==signature)){
    issues.push(report(row,a,b,'error','ID riutilizzato: percorso, direzione, pontili o orari cambiati','Verificare il prospetto e delimitare/aggiornare la riga per la nuova versione.',s.feedId));continue;
   }
   if(bindings.some(p=>p.key===key&&p.signature!==signature)){
    issues.push(report(row,a,b,'error','La stessa riga attraversa versioni con corse diverse','Separare la riga per data di validità.',s.feedId));continue;
   }
   bindings.push({key,feedId:s.feedId,from:a,through:b,signature});
  }
  if(required&&required<=through)issues.push(report(row,required,through,'waiting','GTFS del periodo non disponibile','Attendere il feed ufficiale.'));
 }
 return {parsed,bindings,issues,errors:issues.filter(x=>x.status==='error'),waiting:issues.filter(x=>x.status==='waiting')};
}
// Runtime verifies every binding against its immutable archived feed, not
// against the latest selection. It cannot grant an unverified association.
export function validateStoredPackage(pkg,view){
 if(!pkg||pkg.schemaVersion!==1||!Array.isArray(pkg.bindings)||pkg.bindings.length>30000)throw Error('Pacchetto CSV pubblicato non valido');
 const parsed=readCatalogPackage(pkg.files),rows=new Map(parsed.links.map(r=>[linkKey(r),r])),seen=new Set();
 for(const b of pkg.bindings){
  const row=rows.get(b.key),f=view.manifest.feeds.find(f=>f.id===b.feedId),key=[b.key,b.feedId,b.from,b.through].join('|');
  if(!row||!f||seen.has(key)||!validDate(b.from)||!validDate(b.through)||b.from>b.through||b.from<periodStart(row)||b.through>periodEnd(row)||b.from<f.from||b.through>f.through)throw Error('Binding CSV fuori dal periodo dichiarato');
  const feed=view.feed(b.feedId);
  if(linkProblem(row,feed)||tripSignature(feed,row.trip_id)!==b.signature)throw Error('Binding CSV non verificabile: '+row.trip_id);
  seen.add(key);
 }
 return parsed;
}
