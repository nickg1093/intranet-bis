// Public ordinance archive v2: immutable, content-addressed, bounded partitions.
// The legacy archive remains the source of truth until migration and reader are verified.
import {createHash} from 'node:crypto';
import {parseArchive} from './ordinances-archive.js';
import {selectRecords,textMatches,zonesOf,resultCounts} from '../../public/js/ordinances-consultation.js';
import {declaredGroup,localDay} from '../../public/js/ordinances-periods.js';
const SOURCES=new Set(['comune','capitaneria','laguna','provveditorato']);
export const SHARD_MAX=768*1024,MANIFEST_MAX=2*1024*1024;
const hash=s=>createHash('sha256').update(s).digest('hex');
const bytes=s=>Buffer.byteLength(s,'utf8');
const encode=v=>JSON.stringify(v)+'\n';
const recordKey=r=>JSON.stringify([r.id,r.sha256||'']);
const orderKey=r=>[r.lastSeen||'',r.textCheckedAt||'',r.sha256||''].join('|');
function partition(r){
 if(!SOURCES.has(r.source))throw Error('Ente non valido');
 const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(r.published||'');
 if(m){
  const day=+m[1],month=+m[2],year=+m[3],d=new Date(Date.UTC(year,month-1,day));
  if(year>=1900&&year<=2100&&d.getUTCMonth()===month-1&&d.getUTCDate()===day)return r.source+'/'+m[3]+'/'+m[2];
 }
 return r.source+'/unknown/00';
}
function assertRecord(r){
 if(!r||!SOURCES.has(r.source)||typeof r.id!=='string'||!r.id.startsWith(r.source+':')||!r.number)throw Error('Identità non valida');
 // Reuse the existing official-origin and record validation. Keep original
 // fields in the partition, so new provenance fields are never lost in migration.
 parseArchive(JSON.stringify({version:1,records:[r]}));
}
const descriptor=(path,body)=>({path,sha256:hash(body),bytes:bytes(body)});
function metadata(record){
 const {textPages,previousTextPages,...rest}=record;
 return {...rest,indexedPageCount:Array.isArray(textPages)?textPages.length:(record.indexedPageCount||0),ocrPageCount:Array.isArray(textPages)?textPages.filter(p=>p.method==='ocr').length:(record.ocrPageCount||0)};
}
export function buildPartitionedArchive(records,{checks={},maxBytes=SHARD_MAX}={}){
 if(!Array.isArray(records)||!Number.isSafeInteger(maxBytes)||maxBytes<512||maxBytes>SHARD_MAX)throw Error('Archivio o limite non valido');
 const groups=new Map(),latest=new Map(),identities=new Set();
 for(const r of records){
  assertRecord(r);
  const k=recordKey(r);if(identities.has(k))throw Error('Revisione duplicata');identities.add(k);
  const old=latest.get(r.id);if(!old||orderKey(r)>orderKey(old))latest.set(r.id,r);
  const g=partition(r);if(!groups.has(g))groups.set(g,[]);groups.get(g).push(r);
 }
 const files=new Map(),shards=[];
 for(const [group,items] of [...groups].sort(([a],[b])=>a.localeCompare(b))){
  items.sort((a,b)=>recordKey(a).localeCompare(recordKey(b)));
  let pending=[],fullSize=bytes(encode({version:2,entries:[]})),metaSize=fullSize;
  function flush(){
   if(!pending.length)return;
   const body=encode({version:2,entries:pending});
   const index=encode({version:2,entries:pending.map(e=>({current:e.current,record:metadata(e.record)}))});
   if(bytes(body)>maxBytes||bytes(index)>maxBytes)throw Error('Blocco archivio troppo grande');
   const path='archive-v2/'+group+'/'+hash(body)+'.json',indexPath='archive-v2/'+group+'/'+hash(index)+'.index.json';
   files.set(path,body);files.set(indexPath,index);
   shards.push({group,count:pending.length,current:pending.filter(e=>e.current).length,full:descriptor(path,body),index:descriptor(indexPath,index)});
   pending=[];fullSize=bytes(encode({version:2,entries:[]}));metaSize=fullSize;
  }
  for(const record of items){
   const entry={current:latest.get(record.id)===record,record};
   const f=bytes(JSON.stringify(entry))+1,i=bytes(JSON.stringify({current:entry.current,record:metadata(record)}))+1;
   if(pending.length&&(fullSize+f>maxBytes||metaSize+i>maxBytes))flush();
   if(fullSize+f>maxBytes||metaSize+i>maxBytes)throw Error('Singola revisione troppo grande per il blocco: '+record.id);
   pending.push(entry);fullSize+=f;metaSize+=i;
  }
  flush();
 }
 const manifest={version:2,checks,revisionCount:records.length,currentCount:latest.size,shards};
 validateManifest(manifest);
 const manifestText=encode(manifest);if(bytes(manifestText)>MANIFEST_MAX)throw Error('Manifest troppo grande');
 return {manifest,manifestText,files};
}
function verifyDescriptor(d,group,index){
 if(!d||!/^([a-f0-9]{64})$/.test(d.sha256||'')||!Number.isSafeInteger(d.bytes)||d.bytes<1||d.bytes>SHARD_MAX)throw Error('Descrittore non valido');
 if(d.path!=='archive-v2/'+group+'/'+d.sha256+(index?'.index.json':'.json'))throw Error('Percorso archivio non valido');
}
export function validateManifest(m){
 if(!m||m.version!==2||!Array.isArray(m.shards)||m.shards.length>4096||!Number.isSafeInteger(m.revisionCount)||!Number.isSafeInteger(m.currentCount))throw Error('Manifest non valido');
 let count=0,current=0;const paths=new Set();
 for(const s of m.shards){
  if(!/^(?:comune|capitaneria|laguna|provveditorato)\/(?:unknown\/00|(?:19\d{2}|20\d{2}|2100)\/(?:0[1-9]|1[0-2]))$/.test(s.group)||!Number.isSafeInteger(s.count)||s.count<1||!Number.isSafeInteger(s.current)||s.current<0||s.current>s.count)throw Error('Blocco non valido');
  verifyDescriptor(s.full,s.group,false);verifyDescriptor(s.index,s.group,true);
  if(paths.has(s.full.path)||paths.has(s.index.path))throw Error('Blocco duplicato');paths.add(s.full.path);paths.add(s.index.path);
  count+=s.count;current+=s.current;
 }
 if(count!==m.revisionCount||current!==m.currentCount||current>count)throw Error('Conteggi archivio incoerenti');
 return m;
}
export function decodePartition(body,shard,{metadataOnly=false}={}){
 const d=metadataOnly?shard.index:shard.full;
 verifyDescriptor(d,shard.group,metadataOnly);
 if(typeof body!=='string'||bytes(body)!==d.bytes||hash(body)!==d.sha256)throw Error('Integrità blocco non verificata');
 const raw=JSON.parse(body);
 if(raw.version!==2||!Array.isArray(raw.entries)||raw.entries.length!==shard.count)throw Error('Blocco non valido');
 const seen=new Set();let current=0;
 for(const e of raw.entries){
  if(typeof e.current!=='boolean')throw Error('Revisione non valida');
  assertRecord(e.record);
  if(partition(e.record)!==shard.group||seen.has(recordKey(e.record)))throw Error('Identità blocco incoerente');
  seen.add(recordKey(e.record));if(e.current)current++;
  if(metadataOnly&&(e.record.textPages||e.record.previousTextPages))throw Error('Indice non leggero');
 }
 if(current!==shard.current)throw Error('Conteggio revisioni correnti incoerente');
 return raw.entries;
}
// Read one bounded partition at a time; errors propagate, never masquerade as an empty search.
// The caller supplies a trusted path reader. Results are globally ordered with the same
// filter semantics as the existing PWA, and only the requested window is retained.
export async function searchPartitions(manifest,read,{query='',source='all',period='all',zone='all',sort='priority',day=localDay(),offset=0,limit=20,readAhead=1,prepareRecord=r=>r}={}){
 validateManifest(manifest);
 if(!Number.isSafeInteger(offset)||offset<0||offset>10000||!Number.isSafeInteger(limit)||limit<1||limit>100)throw Error('Pagina non valida');
 if(!Number.isSafeInteger(readAhead)||readAhead<1||readAhead>4)throw Error('Concorrenza lettura non valida');
 let total=0,window=[],scanned=0;const coverage={total:0,indexed:0,partial:0},counts={all:0,today:0,future:0,past:0,unknown:0},zoneSet=new Set(),pending={};
 const options={query,source,period,zone,sort,...(day?{day}:{})};
 const shards=manifest.shards.filter(s=>source==='all'||s.group.startsWith(source+'/'));
 const metadataOnly=!String(query).trim();
 for(let i=0;i<shards.length;i+=readAhead){
  const block=shards.slice(i,i+readAhead);
  // Wait for all started reads to settle before throwing; no lingering requests
  // can overlap the next search after a failed batch.
  const bodies=await Promise.allSettled(block.map(async shard=>read(metadataOnly?shard.index.path:shard.full.path)));
  const failed=bodies.find(b=>b.status==='rejected');if(failed)throw failed.reason;
  for(let j=0;j<block.length;j++){
  const shard=block[j],entries=decodePartition(bodies[j].value,shard,{metadataOnly});
  const entriesCurrent=entries.filter(e=>e.current);
  scanned+=entriesCurrent.length;
  const current=entriesCurrent.map(e=>prepareRecord({...e.record,archived:true})).filter(Boolean);
  for(const r of current){for(const z of zonesOf(r))zoneSet.add(z);if(r.coverage==='da verificare')pending[r.source]=(pending[r.source]||0)+1;}
  for(const r of current){coverage.total++;if(r.textStatus==='testo indicizzato')coverage.indexed++;else if(r.textStatus==='testo parziale o scansione')coverage.partial++;}
  const allMatches=selectRecords(current,{...options,period:'all'});
  const groupCounts=resultCounts(allMatches,day);for(const k of Object.keys(counts))counts[k]+=groupCounts[k];
  const matches=period==='all'?allMatches:allMatches.filter(r=>declaredGroup(r,day)===period);total+=matches.length;
  // Keep the text out of the result window. Store only relevant page excerpts.
  const projected=matches.slice(0,offset+limit).map(r=>({...metadata(r),matches:textMatches(r,query)}));
  window=selectRecords([...window,...projected],{...options,query:''}).slice(0,offset+limit);
  }
 }
 return {records:window.slice(offset,offset+limit),total,coverage,counts,zones:[...zoneSet].sort((a,b)=>a.localeCompare(b,'it')),pending,scanned,offset,limit};
}
