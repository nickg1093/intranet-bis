// Public metadata only. No user DB access, no implicit file writes.
import {open} from 'node:fs/promises';
const MAX=8*1024*1024, MAX_RECORDS=2000;
const origins={laguna:'https://www.autoritalaguna.it',comune:'https://www.comune.venezia.it',capitaneria:'https://www.guardiacostiera.gov.it',provveditorato:'https://trasparenza.mit.gov.it'};
const bounded=(s,n)=>typeof s==='string'?s.slice(0,n):'';
const iso=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(s)&&Number.isFinite(Date.parse(s))?s:null;
function urlFor(source,value){
 try{const u=new URL(value);return Object.hasOwn(origins,source)&&u.origin===origins[source]&&!u.username&&!u.password?u.href:null}catch{return null}
}
function municipalDate(value){
 if(typeof value!=='string')return null;
 const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());if(!m)return null;
 const [day,month,year]=m.slice(1).map(Number);
 if(year<1900||year>2100||month<1||month>12||day<1||day>31)return null;
 const d=new Date(Date.UTC(year,month-1,day));
 return d.getUTCDate()===day&&d.getUTCMonth()===month-1?m[0]:null;
}
function sanitize(record){
 if(!record||typeof record!=='object')throw Error('Record non valido');
 const source=record.source,url=urlFor(source,record.url);
 const id=bounded(record.id,512),number=bounded(record.number,80);
 if(!url||!id.startsWith(source+':')||!number)throw Error('Identità documento non valida');
 const analysis=record.analysis&&typeof record.analysis==='object'?record.analysis:null;
 let remaining=160000;
 const textPages=Array.isArray(record.textPages)?record.textPages.filter(p=>p&&Number.isInteger(p.page)&&p.page>=1&&p.page<=100&&typeof p.text==='string').slice(0,100).map(p=>{const text=p.text.slice(0,remaining);remaining-=text.length;return {page:p.page,text,truncated:!!p.truncated||text.length<p.text.length,attachment:bounded(p.attachment,250),method:p.method==='ocr'?'ocr':'pdf',ocrTried:!!p.ocrTried,pdfSha256:/^[a-f0-9]{64}$/.test(p.pdfSha256||'')?p.pdfSha256:null}}):[];
 const textStatus=record.textStatus==='testo indicizzato'&&textPages.length&&textPages.every(p=>p.text.replace(/\s/g,'').length>=35&&/\p{L}{3}/u.test(p.text)&&!p.truncated)?'testo indicizzato':textPages.length?'testo parziale o scansione':'testo non acquisito';
 const evidence=Array.isArray(analysis?.evidence)?analysis.evidence.filter(e=>e&&Number.isInteger(e.page)&&e.page>=1&&e.page<=100&&typeof e.text==='string').slice(0,12).map(e=>({page:e.page,attachment:bounded(e.attachment,250),text:bounded(e.text,1500),truncated:!!e.truncated||e.text.length>1500})):[];
 const periods=Array.isArray(analysis?.periods)?analysis.periods.filter(p=>p&&/^\d{4}-\d{2}-\d{2}$/.test(p.start)&&/^\d{4}-\d{2}-\d{2}$/.test(p.end)&&p.start<=p.end).slice(0,20).map(p=>({start:p.start,end:p.end})):[];
 const hours=Array.isArray(analysis?.hours)?analysis.hours.filter(h=>h&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(h.start)&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(h.end)&&h.start!==h.end).slice(0,20).map(h=>({page:Number.isInteger(h.page)&&h.page>=1&&h.page<=100?h.page:null,start:h.start,end:h.end,overnight:h.end<h.start,text:bounded(h.text,400),attachment:bounded(h.attachment,250)})):[];
 const references=Array.isArray(analysis?.references)?analysis.references.filter(r=>r&&/^\d{1,5}\/\d{4}$/.test(r.number)&&typeof r.action==='string').slice(0,30).map(r=>({page:Number.isInteger(r.page)&&r.page>=1&&r.page<=100?r.page:null,number:r.number,action:bounded(r.action,40),text:bounded(r.text,400),attachment:bounded(r.attachment,250)})):[];
 return {id,source,url,number,description:bounded(record.description||record.title,1500),relevance:bounded(analysis?.relevance||record.relevance,100)||'da verificare',validity:'da verificare',
 sha256:/^[a-f0-9]{64}$/.test(record.sha256??'')?record.sha256:null,
 extraction:bounded(record.extraction,100)||'testo non acquisito',lastSeen:iso(record.lastSeen),
 ambito:bounded(record.ambito,160),luogo:bounded(record.luogo,160),published:municipalDate(record.published),declaredStart:source==='comune'?municipalDate(record.declaredStart):null,declaredEnd:source==='comune'?municipalDate(record.declaredEnd):null,
 textPages,textStatus,textCheckedAt:iso(record.textCheckedAt),textAttemptAt:iso(record.textAttemptAt),pageCount:Number.isInteger(record.pageCount)&&record.pageCount>=1&&record.pageCount<=100?record.pageCount:null,
 detailCheckedAt:iso(record.detailCheckedAt),attachmentStatus:bounded(record.attachmentStatus,100),attachmentNames:Array.isArray(record.attachmentNames)?record.attachmentNames.filter(s=>typeof s==='string').slice(0,30).map(s=>bounded(s,250)):[],
 analysis:analysis?{evidence,periods,hours,references,operativePeriods:Array.isArray(analysis.operativePeriods)?analysis.operativePeriods.filter(p=>p&&/^\d{4}-\d{2}-\d{2}$/.test(p.start)&&/^\d{4}-\d{2}-\d{2}$/.test(p.end)&&p.start<=p.end).slice(0,40).map(p=>({start:p.start,end:p.end})):undefined,commencementEvidence:Array.isArray(analysis.commencementEvidence)?analysis.commencementEvidence.filter(e=>e&&/^\d{4}-\d{2}-\d{2}$/.test(e.start)).slice(0,10).map(e=>({start:e.start,page:Number.isInteger(e.page)&&e.page>=1&&e.page<=100?e.page:null,text:bounded(e.text,500),attachment:bounded(e.attachment,250)})):[],dateStatus:bounded(analysis.dateStatus,80),openEnded:!!analysis.openEnded,dateEvidence:Array.isArray(analysis.dateEvidence)?analysis.dateEvidence.filter(e=>e&&typeof e.start==='string'&&typeof e.end==='string').slice(0,40).map(e=>({start:bounded(e.start,10),end:bounded(e.end,10),page:Number.isInteger(e.page)&&e.page>=1&&e.page<=100?e.page:null,kind:bounded(e.kind,60),confidence:bounded(e.confidence,30),attachment:bounded(e.attachment,250),text:bounded(e.text,500)})):[],zones:Array.isArray(analysis.zones)?analysis.zones.filter(z=>typeof z==='string').slice(0,30).map(z=>bounded(z,80)):[]}:null};
}
function sourceChecks(value){
 const out={};
 for(const source of Object.keys(origins)){
  const s=value?.[source];
  if(!s||!iso(s.checkedAt))continue;
  const count=n=>Number.isSafeInteger(n)&&n>=0&&n<=100000?n:null;
  out[source]={checkedAt:s.checkedAt,processed:count(s.processed),candidates:count(s.candidates),failed:count(s.failed),partial:true};
 }
 return out;
}
export function mergeArchive(previous,batch){
 if(!previous||previous.version!==1||!Array.isArray(previous.records)||previous.records.length>MAX_RECORDS)throw Error('Archivio non valido');
 if(!batch||!Object.hasOwn(origins,batch.source)||!iso(batch.checkedAt)||!Array.isArray(batch.records)||batch.records.length>140)throw Error('Lotto non valido');
 const records=new Map(previous.records.map(r=>{const s=sanitize(r);return [s.id+'|'+(s.sha256||''),s]}));
 for(const item of batch.records){
  if(item.source!==batch.source)throw Error('Ente non coerente');
  const enrichment=batch.mode==='enrichment'||item.archiveOnly===true;
  const variants=[...records.values()].filter(r=>r.id===item.id);
  if(enrichment&&(!variants.length||!variants.some(r=>r.source===item.source&&r.url===item.url)))throw Error('Arricchimento senza osservazione ufficiale precedente');
  const observed=enrichment?variants.map(r=>r.lastSeen).filter(Boolean).sort().at(-1):batch.checkedAt;
  const next=sanitize({...item,lastSeen:observed});
  if(enrichment&&!observed)throw Error('Data indice precedente mancante');
  if(!next.sha256&&variants.some(r=>r.sha256)){
   // A failed download must never replace a previously extracted revision.
   // Preserve the attempt date independently, so retries do not monopolize the queue.
   for(const v of variants){
    if(v.url!==next.url||v.description!==next.description)continue;
    const updatedAttempt=next.textAttemptAt&&(!v.textAttemptAt||v.textAttemptAt<next.textAttemptAt)?next.textAttemptAt:v.textAttemptAt;
    const observedAt=!enrichment&&next.lastSeen>v.lastSeen?next.lastSeen:v.lastSeen;
    records.set(v.id+'|'+(v.sha256||''),{...v,textAttemptAt:updatedAttempt,lastSeen:observedAt});
   }
   if(!variants.some(v=>v.url===next.url&&v.description===next.description)&&!enrichment)records.set(next.id+'|',next);
   continue;
  }
  if(next.sha256)records.delete(next.id+'|');
  const k=next.id+'|'+(next.sha256||''),old=records.get(k);
  if(old&&old.lastSeen>next.lastSeen)continue;
  // A plain index observation must not erase previously verified detail fields.
  // Keep the detail timestamp separate from the latest index observation.
  const sameTitle=old&&old.description===next.description&&old.url===next.url;
  if(old?.textStatus==='testo indicizzato'&&next.textStatus!=='testo indicizzato'&&old.sha256===next.sha256){
   records.set(k,{...old,lastSeen:next.lastSeen,textAttemptAt:next.textAttemptAt||old.textAttemptAt});
  }else if(sameTitle&&old.detailCheckedAt&&!next.detailCheckedAt){
   records.set(k,{...next,declaredStart:old.declaredStart,declaredEnd:old.declaredEnd,detailCheckedAt:old.detailCheckedAt,attachmentStatus:old.attachmentStatus,attachmentNames:old.attachmentNames,extraction:old.extraction,textAttemptAt:next.textAttemptAt||old.textAttemptAt,textCheckedAt:old.textCheckedAt,textPages:old.textPages,textStatus:old.textStatus,pageCount:old.pageCount,analysis:old.analysis||next.analysis});
  }else records.set(k,old?.analysis&&!next.analysis?{...old,lastSeen:next.lastSeen,textAttemptAt:next.textAttemptAt||old.textAttemptAt}:next);
 }
 if(records.size>MAX_RECORDS)throw Error('Archivio pieno: necessario un archivio storico separato');
 const checks=sourceChecks(previous.checks);
 if(batch.mode!=='enrichment'&&(!checks[batch.source]||checks[batch.source].checkedAt<=batch.checkedAt)){
  checks[batch.source]={checkedAt:batch.checkedAt,processed:batch.records.filter(r=>!r.archiveOnly).length,candidates:Number.isSafeInteger(batch.candidates)&&batch.candidates>=0?batch.candidates:null,failed:Array.isArray(batch.failed)?batch.failed.length:batch.records.filter(r=>r.extraction==='non disponibile'||r.extraction==='allegato non disponibile').length,partial:true};
 }
 const out={version:1,records:[...records.values()],checks:sourceChecks(checks)};
 if(Buffer.byteLength(JSON.stringify(out))>MAX)throw Error('Archivio troppo grande');
 return out;
}
export async function readArchive(file){
 const fd=await open(file,'r');
 try{
  const stat=await fd.stat();if(!stat.isFile()||stat.size>MAX)throw Error('Archivio troppo grande');
  const buf=Buffer.alloc(stat.size+1);let n=0;
  while(n<buf.length){const {bytesRead}=await fd.read(buf,n,buf.length-n,null);if(!bytesRead)break;n+=bytesRead}
  if(n!==stat.size)throw Error('Archivio modificato durante la lettura');
  return parseArchive(buf.subarray(0,n).toString('utf8'));
 }finally{await fd.close()}
}
export function parseArchive(text){
 if(typeof text!=='string'||Buffer.byteLength(text)>MAX)throw Error('Archivio troppo grande');
 const raw=JSON.parse(text);
 if(!raw||raw.version!==1||!Array.isArray(raw.records)||raw.records.length>MAX_RECORDS)throw Error('Archivio non valido');
 return {version:1,records:raw.records.map(sanitize),checks:sourceChecks(raw.checks)};
}
export const emptyArchive=()=>({version:1,records:[]});
