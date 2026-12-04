// Optional remote archive reader, fixed repository/path. Never writes or reads personal data.
import {parseArchive} from './ordinances-archive.js';
const URL='https://api.github.com/repos/nickg1093/intranet-bis/contents/ordinances.json?ref=ordinances-public-data';
const MAX=8*1024*1024,TTL=15*60_000,RETRY=5*60_000;
async function readRemote(fetchFn,token){
 const headers={Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'ALI-Utility-Ordinances'};
 if(token)headers.Authorization='Bearer '+token;
 const res=await fetchFn(URL,{headers,redirect:'error',signal:AbortSignal.timeout(6000)});
 if(!res.ok||!res.body)throw Error('Archivio remoto non disponibile');
 const length=Number(res.headers.get('content-length'));if(length>MAX){await res.body.cancel();throw Error('Archivio remoto troppo grande')}
 const reader=res.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX)throw Error('Archivio remoto troppo grande');chunks.push(value)}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 return parseArchive(Buffer.concat(chunks).toString('utf8'));
}
export function createRemoteOrdinancesReader({fetchFn=globalThis.fetch,clock=Date.now,token=''}={}){
 let archive=null,lastSuccess=null,lastAttempt=null,error=false,flight=null;
 const snapshot=()=>({archive,lastSuccess,status:error?(archive?'archivio remoto precedente':'archivio remoto non disponibile'):archive?'archivio remoto consultabile':'archivio remoto non acquisito'});
 async function refresh(){
  if(flight)return flight;
  const now=clock();if(lastAttempt!==null&&now-lastAttempt<(error?RETRY:TTL))return snapshot();
  lastAttempt=now;
  flight=(async()=>{try{archive=await readRemote(fetchFn,token);lastSuccess=clock();error=false}catch{error=true}return snapshot()})().finally(()=>{flight=null});
  return flight;
 }
 return {refresh};
}
let reader;
export function configuredRemoteArchive(){
 const sameRepo=process.env.NODE_ENV==='production'&&process.env.GITHUB_DATA_REPO?.toLowerCase()==='nickg1093/intranet-bis';
 if(process.env.ORDINANCES_REMOTE_ENABLED==='0'||(process.env.ORDINANCES_REMOTE_ENABLED!=='1'&&!sameRepo))return null;
 // Reuse the already configured repository credential only for the fixed, same-repository read path.
 const token=process.env.ORDINANCES_READ_TOKEN||(sameRepo?process.env.GITHUB_TOKEN:'')||'';
 reader??=createRemoteOrdinancesReader({token});
 return reader;
}
