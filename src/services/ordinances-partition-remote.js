// Read-only partition reader. Fixed repository and public-data branch; no user DB.
// Immutable blocks are verified before caching. Never report incomplete searches as empty.
import {createHash} from 'node:crypto';
import {validateManifest,decodePartition,searchPartitions,SHARD_MAX,MANIFEST_MAX} from './ordinances-partitions.js';
const BASE='https://api.github.com/repos/nickg1093/intranet-bis/contents/';
const REF='ordinances-public-data';
const TTL=15*60_000,RETRY=5*60_000;
const CACHE_MAX=12*1024*1024,CACHE_ENTRIES=256;
const pathOk=p=>p==='manifest.json'||/^archive-v2\/(?:comune|capitaneria|laguna|provveditorato)\/(?:unknown\/00|(?:19\d{2}|20\d{2}|2100)\/(?:0[1-9]|1[0-2]))\/[a-f0-9]{64}(?:\.index)?\.json$/.test(p);
async function readBounded(fetchFn,token,path,max,signal){
 if(!pathOk(path))throw Error('Percorso archivio non valido');
 const headers={Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'ALI-Utility-Ordinances'};
 if(token)headers.Authorization='Bearer '+token;
 const res=await fetchFn(BASE+path+'?ref='+REF,{headers,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])});
 if(!res.ok||!res.body)throw Error('Archivio remoto non disponibile');
 const length=Number(res.headers.get('content-length'));if(length>max){await res.body.cancel();throw Error('Blocco remoto troppo grande')}
 const reader=res.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max)throw Error('Blocco remoto troppo grande');chunks.push(value)}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 return Buffer.concat(chunks).toString('utf8');
}
export function createPartitionReader({fetchFn=globalThis.fetch,token='',clock=Date.now,cacheMax=CACHE_MAX,cacheEntries=CACHE_ENTRIES,searchTimeout=25000}={}){
 if(!Number.isSafeInteger(cacheMax)||cacheMax<0||cacheMax>CACHE_MAX||!Number.isSafeInteger(cacheEntries)||cacheEntries<0||cacheEntries>CACHE_ENTRIES)throw Error('Limiti cache non validi');
 let manifest=null,lastSuccess=null,lastAttempt=null,error=false,flight=null,used=0,active=false;
 const cache=new Map();
 const state=()=>({manifest,lastSuccess,status:error?(manifest?'manifest precedente':'manifest non disponibile'):manifest?'manifest consultabile':'manifest non acquisito'});
 async function refresh(){
  if(flight)return flight;
  const now=clock();if(lastAttempt!==null&&now-lastAttempt<(error?RETRY:TTL))return state();
  lastAttempt=now;
  flight=(async()=>{
   try{const raw=await readBounded(fetchFn,token,'manifest.json',MANIFEST_MAX,AbortSignal.timeout(6500));manifest=validateManifest(JSON.parse(raw));lastSuccess=clock();error=false;}
   catch{error=true}
   return state();
  })().finally(()=>{flight=null});
  return flight;
 }
 function cachePut(path,body){
  const n=Buffer.byteLength(body);if(n>cacheMax||!cacheEntries)return;
  if(cache.has(path)){used-=cache.get(path).bytes;cache.delete(path)}
  while(cache.size&&(used+n>cacheMax||cache.size>=cacheEntries)){const k=cache.keys().next().value;used-=cache.get(k).bytes;cache.delete(k)}
  cache.set(path,{body,bytes:n});used+=n;
 }
 async function search(options={}){
  // Bound memory and GitHub requests under concurrent users. A busy response
  // is explicit; never substitute an incomplete or cached different query.
  if(active)throw Error('Ricerca archivio occupata; riprovare');
  active=true;
  try{
   const snapshot=await refresh();if(!snapshot.manifest)throw Error('Archivio partizionato non disponibile');
   const m=snapshot.manifest,signal=AbortSignal.timeout(searchTimeout),descriptors=new Map();
   for(const shard of m.shards){descriptors.set(shard.full.path,{shard,metadataOnly:false});descriptors.set(shard.index.path,{shard,metadataOnly:true})}
   const read=async path=>{
    signal.throwIfAborted();
    const d=descriptors.get(path);if(!d)throw Error('Blocco estraneo al manifest');
    const hit=cache.get(path);
    if(hit){cache.delete(path);cache.set(path,hit);return hit.body}
    const desc=d.metadataOnly?d.shard.index:d.shard.full;
    const body=await readBounded(fetchFn,token,path,Math.min(desc.bytes,SHARD_MAX),signal);
    decodePartition(body,d.shard,{metadataOnly:d.metadataOnly});
    cachePut(path,body);return body;
   };
   const snapshotId=createHash('sha256').update(JSON.stringify(m)).digest('hex');
   if(options.expectedSnapshot&&options.expectedSnapshot!==snapshotId)return {conflict:true};
   const result=await searchPartitions(m,read,{...options,readAhead:4});
   return {...result,snapshotId,archiveStatus:snapshot.status,lastSuccess:snapshot.lastSuccess,revisionCount:m.revisionCount,currentCount:m.currentCount,checks:m.checks||{}};
  }finally{active=false}
 }
 return {refresh,search,cacheStats:()=>({entries:cache.size,bytes:used})};
}
let reader;
export function configuredPartitionReader(){
 // Explicit activation only. The existing archive remains the default.
 if(process.env.ORDINANCES_PARTITIONS_ENABLED!=='1')return null;
 const sameRepo=process.env.NODE_ENV==='production'&&process.env.GITHUB_DATA_REPO?.toLowerCase()==='nickg1093/intranet-bis';
 reader??=createPartitionReader({token:process.env.ORDINANCES_READ_TOKEN||(sameRepo?process.env.GITHUB_TOKEN:'')||''});
 return reader;
}
