import {withReserve,enabled as hubEnabled} from './hub-reserve.js';
import { createSourceGate } from './cpsm-access.js';
import { parseTideTime } from './tide-time.js';

const URL='https://www.venezia.isprambiente.it/dati/Dati2.xml';
const USER_AGENT='Intranet-BIS/1.0 (+https://intranet-imbarcazioni-aziendali.onrender.com/about-data.html)';
const gate=createSourceGate({gapMs:process.env.NODE_TEST_CONTEXT?0:10000,enabled:()=>process.env.ISPRA_TIDE_ENABLED!=='false'});
const MAX_BYTES=2_000_000;
export const ISPRA_STATION='Punta della Salute (ISPRA)';
export function parseIspraTide(xml, now=Date.now()) {
  const marker=/<marker\s+id\s*=\s*"129"[^>]*>([\s\S]*?)<\/marker>/.exec(xml);
  const m=marker&&/<instrument[^>]*type\s*=\s*"Marea"[^>]*>\s*<value\s+datetime\s*=\s*"(\d{2})\/(\d{2})\/(\d{4}) (\d{2}):(\d{2})(?::(\d{2}))?"\s*>\s*(-?\d+(?:[.,]\d+)?)\s*<\/value>/.exec(marker[1]);
  if(!m)return null;
  const observedAt=parseTideTime(m[3]+'-'+m[2]+'-'+m[1]+' '+m[4]+':'+m[5]+':'+(m[6]||'00'));
  const level=Number(m[7].replace(',','.'));
  if(!observedAt||+observedAt>now+5*60000||!Number.isFinite(level)||Math.abs(level)>300)return null;
  return {observedAt,level:Math.round(level),station:ISPRA_STATION};
}
async function boundedText(response) {
  if(Number(response.headers.get('content-length'))>MAX_BYTES||!response.body){try{await response.body?.cancel();}catch{}throw Error('ISPRA risposta non valida o eccessiva');}
  const reader=response.body.getReader(), chunks=[];let size=0,complete=false;
  try{for(;;){const {done,value}=await reader.read();if(done){complete=true;break;}size+=value.byteLength;if(size>MAX_BYTES)throw Error('ISPRA risposta eccessiva');chunks.push(value);}}
  finally{if(!complete)await reader.cancel().catch(()=>{});reader.releaseLock();}
  return Buffer.concat(chunks,size).toString('utf8');
}
let pending=null,last=null,nextAt=0;
export async function readIspraTide(maxAgeMs) {
  const valid=reading=>reading&&Date.now()-+reading.observedAt<=maxAgeMs&&+reading.observedAt<=Date.now()+5*60000;
  if(Date.now()<nextAt){if(valid(last))return last;throw Error('ISPRA in attesa del prossimo tentativo');}
  if(!pending)pending=withReserve(()=>gate.run(async check=>{
    const response=await check(await fetch(URL,{headers:{Accept:'application/xml,text/xml,*/*;q=0.1','User-Agent':USER_AGENT},signal:AbortSignal.timeout(10000),redirect:'error'}));
    if(!response.ok){try{await response.body?.cancel();}catch{}throw Error('ISPRA HTTP '+response.status);}
    const reading=parseIspraTide(await boundedText(response));
    if(!valid(reading))throw Error('ISPRA misura recente non disponibile');
    if(!last||+reading.observedAt>=+last.observedAt)last=reading;
    return last;
  }),URL,{maxBytes:MAX_BYTES,parse:body=>{const reading=parseIspraTide(body);if(!valid(reading))throw Error('ISPRA Hub misura non recente');if(!last||+reading.observedAt>=+last.observedAt)last=reading;return last;}}).finally(()=>{nextAt=Date.now()+60000;pending=null;});
  return pending;
}
