/**
 * CPSM: recupero puntuale delle tabelle ufficiali ultime 24 ore.
 * Il JSON Open Data contiene in genere SOLO la lettura più recente per stazione;
 * queste tabelle permettono di recuperare rilevazioni saltate dall'interrogazione.
 * Fonte: pagine "Dati meteorologici ultime 24 ore" del Comune di Venezia.
 *
 * Non viene creato alcun punto artificiale. Se una misura manca nel documento
 * ufficiale, resta un buco nello storico. Tutti gli orari sono UTC+1 fisso.
 */
import { parseCpsmTime } from './cpsm-meteo.service.js';

const ROOT='https://www.comune.venezia.it/sites/default/files/publicCPSM2/stazioni/temporeale/';
const TABLES=Object.freeze({
  palazzo:{file:'Palazzo_Cavalli.html', minColumns:4},
  sanGiorgio:{file:'San_Giorgio.html', minColumns:6},
  punta:{file:'Punta_Salute.html', minColumns:3},
  misericordia:{file:'Misericordia.html', minColumns:5}
});
const POLL_MS=5*60_000, RETRY_MS=90_000, MAX_BYTES=500_000;
const MAX_ROWS=480, MAX_AGE_MS=48*3600_000;
let cache=new Map(), attempts=new Map(), validators=new Map(), flight=null;

const cleanHTML=s=>String(s||'')
  .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'')
  .replace(/<[^>]*>/g,'')
  .replace(/&(?:nbsp|#160);/gi,' ')
  .replace(/&amp;/gi,'&')
  .replace(/&#(\d+);/g,(_,n)=>String.fromCodePoint(Number(n)))
  .trim();
const TIME=/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

export function parseCpsmTable(html){
  if(typeof html!=='string')return [];
  const parsed=[];
  const tr=/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  for(const match of html.matchAll(tr)){
    const cells=[...match[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)]
      .map(c=>cleanHTML(c[1]));
    // Data e ora possono essere in celle separate.
    if(cells.length>=2 && /^\d{4}-\d{2}-\d{2}$/.test(cells[0]) &&
        /^\d{2}:\d{2}:\d{2}$/.test(cells[1]))cells.splice(0,2,cells[0]+' '+cells[1]);
    if(TIME.test(cells[0]||''))parsed.push(cells);
    if(parsed.length>=MAX_ROWS)break;
  }
  if(parsed.length)return parsed;
  // Alcune pagine dei dati CPSM sono tabelle in formato testo/PRE.
  // Solo righe che iniziano con un timestamp completo, mai intestazioni.
  const text=html.replace(/<\/(?:tr|p|div|pre|br|li)>/gi,'\n')
    .replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'')
    .replace(/&(?:nbsp|#160);/gi,' ');
  for(const line of text.split(/[\r\n]+/)){
    const match=/^\s*(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\s+(.+?)\s*$/.exec(line);
    if(match)parsed.push([match[1],...match[2].split(/[ \t]+/)]);
    if(parsed.length>=MAX_ROWS)break;
  }
  return parsed;
}
const val=(raw,min,max)=>{
  if(typeof raw!=='string'||!/^[-+]?\d+(?:[.,]\d+)?$/.test(raw.trim()))return null;
  const value=Number(raw.replace(',','.'));
  return Number.isFinite(value) && value!==-999 && value>=min && value<=max?value:null;
};
const kmh=v=>Math.round(v*36)/10;
export function cpsmRecoveryRows(kind,html,now=Date.now()){
  const result=[];
  if(!TABLES[kind])return result;
  const push=(metric,station,observedAt,value,gust=null,direction=null)=>{
    if(!Number.isFinite(value))return;
    result.push({source:'cpsm',metric,station,observedAt,value,gust,direction});
  };
  for(const cells of parseCpsmTable(html)){
    if(cells.length<TABLES[kind].minColumns)continue;
    const observedAt=parseCpsmTime(cells[0]);
    const ms=Date.parse(observedAt);
    if(!Number.isFinite(ms)||ms>now+5*60_000||now-ms>MAX_AGE_MS)continue;
    const wind=(station,d,a,g)=>{
      const dir=val(cells[d],0,360),avg=val(cells[a],0,150),gust=val(cells[g],0,150);
      if(avg!==null)push('vento',station,observedAt,kmh(avg),
        gust===null?null:kmh(gust),dir);
    };
    const scalar=(metric,station,index,min,max)=>
      push(metric,station,observedAt,val(cells[index],min,max));
    if(kind==='palazzo'){
      scalar('pressione','Palazzo Cavalli',1,850,1100);
      scalar('temparia','Palazzo Cavalli',2,-50,60);
      scalar('umidita','Palazzo Cavalli',3,0,100);
    }else if(kind==='sanGiorgio'){
      wind('San Giorgio',1,2,3);
      scalar('temparia','San Giorgio',4,-50,60);
      scalar('umidita','San Giorgio',5,0,100);
    }else if(kind==='punta'){
      scalar('tempacqua','Punta Salute',2,-5,45);
    }else if(kind==='misericordia'){
      wind('Misericordia',2,3,4);
    }
  }
  return result;
}
async function fetchTable(kind,fetchFn){
  const url=ROOT+TABLES[kind].file;
  const prior=validators.get(kind);
  const response=await fetchFn(url,{
    headers:{Accept:'text/html','User-Agent':'Intranet-BIS/1.0',
      'Cache-Control':'no-cache',
      ...(prior?.etag?{'If-None-Match':prior.etag}:{}),
      ...(prior?.modified?{'If-Modified-Since':prior.modified}:{})},
    signal:AbortSignal.timeout(12_000)
  });
  if(response.status===304&&prior)return prior.html;
  if(!response.ok)throw Error('CPSM archivio '+kind+' HTTP '+response.status);
  if(Number(response.headers.get('content-length'))>MAX_BYTES)
    throw Error('Archivio meteo troppo grande');
  if(!response.body)throw Error('Archivio CPSM vuoto');
  let n=0,complete=false;const chunks=[];const reader=response.body.getReader();
  try{
    while(true){
      const part=await reader.read();
      if(part.done){complete=true;break;}
      n+=part.value.byteLength;
      if(n>MAX_BYTES)throw Error('Archivio CPSM troppo grande');
      chunks.push(part.value);
    }
  }finally{
    if(!complete)await reader.cancel().catch(()=>{});
    reader.releaseLock();
  }
  const html=Buffer.concat(chunks,n).toString('utf8');
  if(parseCpsmTable(html).length===0)throw Error('Tabella CPSM vuota o formato non riconosciuto');
  validators.set(kind,{html,etag:response.headers.get('etag'),modified:response.headers.get('last-modified')});
  return html;
}
export async function getCpsmRecoveryRows({fetchFn=fetch,now=Date.now()}={}){
  if(flight)return flight;
  const due=Object.keys(TABLES).filter(kind=>{
    const saved=cache.get(kind),lastAttempt=attempts.get(kind)||0;
    return (!saved||now-saved.at>=POLL_MS) && (!lastAttempt||now-lastAttempt>=RETRY_MS);
  });
  if(!due.length)return [...cache.values()].flatMap(v=>v.rows);
  flight=(async()=>{
    await Promise.all(due.map(async kind=>{
      attempts.set(kind,now);
      try{
        const html=await fetchTable(kind,fetchFn);
        cache.set(kind,{at:now,rows:cpsmRecoveryRows(kind,html,now)});
      }catch(error){
        console.warn('CPSM storico '+kind+': '+error.message);
      }
    }));
    return [...cache.values()].flatMap(v=>v.rows);
  })().finally(()=>{flight=null;});
  return flight;
}
export function resetCpsmRecoveryForTest(){
  cache.clear();attempts.clear();validators.clear();flight=null;
}
