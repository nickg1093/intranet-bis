// Public PDF transport for offline workers. Never called by the web server.
const MAX=8*1024*1024;
const origins={comune:'https://www.comune.venezia.it',laguna:'https://www.autoritalaguna.it',capitaneria:'https://www.guardiacostiera.gov.it'};
export async function fetchOrdinancePdf(source,url,{fetchFn=globalThis.fetch}={}){
 const u=new URL(url);
 const pdfPath=source==='capitaneria'?/^\/portale\/documents\/49535\/\d+\/[^/]+\.pdf\/[a-f0-9-]{36}$/i.test(u.pathname):/\.pdf$/i.test(u.pathname);
 if(!Object.hasOwn(origins,source)||u.origin!==origins[source]||u.username||u.password||!pdfPath)throw Error('URL PDF non consentito');
 const res=await fetchFn(u.href,{redirect:'error',signal:AbortSignal.timeout(15000),headers:{Accept:'application/pdf'}});
 if(!res.ok||!res.body)throw Error('PDF non disponibile');
 const length=Number(res.headers.get('content-length'));
 if(length>MAX){await res.body.cancel();throw Error('PDF troppo grande')}
 const reader=res.body.getReader(),chunks=[];let total=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>MAX)throw Error('PDF troppo grande');chunks.push(value)}}
 finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
 const bytes=Buffer.concat(chunks);
 if(bytes.subarray(0,5).toString()!=='%PDF-')throw Error('Allegato non PDF');
 return bytes;
}
