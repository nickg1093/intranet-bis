const BASE='https://api.github.com/repos/nickg1093/intranet-bis/contents/';
const REF='seasonal-data';
export async function readBounded(fetchFn,token,path,max,signal){
 if(!['manifest.json','fleet-manifest.json'].includes(path)&&!/^(?:feeds|csv|fleet)\/[a-f0-9]{64}\.json$/.test(path))throw Error('Percorso dati non consentito');
 const headers={Accept:'application/vnd.github.raw+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'ALI-Utility-Seasonal'};
 if(token)headers.Authorization='Bearer '+token;
 const res=await fetchFn(BASE+path+'?ref='+REF,{headers,redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(6000)])});
 if(!res.ok||!res.body)throw Error('Archivio stagionale non disponibile (HTTP '+res.status+')');
 if(Number(res.headers.get('content-length'))>max){await res.body.cancel();throw Error('Risorsa stagionale troppo grande');}
 const reader=res.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>max)throw Error('Risorsa stagionale troppo grande');chunks.push(value);}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 return Buffer.concat(chunks,total);
}
