/**
 * CPSM: serie ufficiali "ultime 24 ore" con campioni ogni 5 minuti.
 * I feed Open Data JSON contengono l'ultimo valore e possono pubblicarlo
 * solo ogni 10 minuti: queste pagine permettono di recuperare il campione
 * intermedio quando è presente (senza interpolare mai un valore).
 * Sono pagine pubbliche del Comune, interrogate al massimo ogni 5 minuti.
 */
import { parseCpsmTime } from './cpsm-meteo.service.js';
const ROOT='https://www.comune.venezia.it/sites/default/files/publicCPSM2/stazioni/temporeale/';
const PAGE_MS=5*60_000;
const MAX_BYTES=550_000;
const DAYS_MS=48*3600_000;
const PAGES=[
  {name:'Palazzo_Cavalli.html', station:'Palazzo Cavalli', fields:[
    {metric:'pressione',at:0,min:850,max:1100},
    {metric:'temparia',at:1,min:-50,max:60},
    {metric:'umidita',at:2,min:0,max:100}
  ], count:5},
  {name:'Misericordia.html', station:'Misericordia', wind:[1,2,3],count:6},
  {name:'Punta_Salute.html', station:'Punta Salute', fields:[
    {metric:'tempacqua',at:1,min:-5,max:45}
  ], count:2}
];
// San Giorgio ha un tracciato multi-sensore che va validato prima di fissare
// gli indici (non basta assumere siano uguali a Palazzo Cavalli).
const cache=new Map();
const pending=new Map();
const numeric=v=>{
  if(!/^-?\d+(?:[.,]\d+)?$/.test(String(v??'').trim()))return null;
  const n=Number(String(v).replace(',','.'));
  return Number.isFinite(n)&&n!==-999?n:null;
};
const safeNumber=(value,min,max)=>{
  const n=numeric(value);
  return n!==null&&n>=min&&n<=max?n:null;
};
const kmh=ms=>Math.round(ms*36)/10;
function cellsFromHtml(html) {
  // Prima scelta: colonne HTML vere, conservando anche celle vuote.
  const rows=[];
  for(const match of html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)){
    const cells=[...match[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi)]
      .map(m=>m[1].replace(/<[^>]*>/g,' ').replace(/&nbsp;|&#160;/gi,' ').trim());
    if(cells.length)rows.push(cells);
  }
  return rows;
}
function normalizedRows(html,page){
  const table=cellsFromHtml(html);
  const date=/\b\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d\b/;
  const parsed=table.filter(row=>date.test(row[0]||'')).map(row=>{
    if(row.length!==page.count+1)return null;
    return [row[0].trim(),...row.slice(1).map(v=>v.trim())];
  }).filter(Boolean);
  if(parsed.length)return parsed;
  // Alcune pubblicazioni sono tabelle testuali (non <tr>). In quel caso
  // accetta SOLO righe con tutte le colonne, evitando di spostare gli indici
  // quando ci sono celle vuote.
  const plain=html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,'')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi,'')
    .replace(/<[^>]+>/g,' ').replace(/&nbsp;|&#160;/gi,' ');
  const dates=[...plain.matchAll(/\b\d{4}-\d\d-\d\d[ T]\d\d:\d\d:\d\d\b/g)];
  const rows=[];
  for(let i=0;i<dates.length;i++){
    const slice=plain.slice(dates[i].index+dates[i][0].length,dates[i+1]?.index??plain.length).trim();
    const fields=slice.split(/\s+/).filter(Boolean);
    if(fields.length!==page.count||!fields.every(x=>numeric(x)!==null))continue;
    rows.push([dates[i][0],...fields]);
  }
  return rows;
}
export function parseCpsmFiveMinutePage(html,pageName,now=Date.now()){
  if(typeof html!=='string')return [];
  const page=PAGES.find(p=>p.name===pageName);
  if(!page)return [];
  const result=[];
  for(const cells of normalizedRows(html,page)){
    const iso=parseCpsmTime(cells[0].replace('T',' '));
    if(!iso)continue;
    const at=Date.parse(iso);
    if(at>now+5*60_000||at<now-DAYS_MS)continue;
    if(page.wind){
      const [d,a,g]=page.wind.map(index=>cells[index+1]);
      const avg=safeNumber(a,0,150);
      if(avg===null)continue;
      const gust=safeNumber(g,0,150);
      const direction=safeNumber(d,0,360);
      result.push({source:'cpsm',metric:'vento',station:page.station,observedAt:iso,
        value:kmh(avg),gust:gust===null?null:kmh(gust),direction});
    }else for(const field of page.fields){
      const value=safeNumber(cells[field.at+1],field.min,field.max);
      if(value!==null)result.push({source:'cpsm',metric:field.metric,station:page.station,
        observedAt:iso,value,gust:null,direction:null});
    }
  }
  return result;
}
async function readPage(name,fetchFn){
  const response=await fetchFn(ROOT+name,{headers:{
    Accept:'text/html', 'Cache-Control':'no-cache', 'User-Agent':'Intranet-BIS/1.0'
  },cache:'no-store',redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('HTTP '+response.status);
  if(Number(response.headers.get('content-length'))>MAX_BYTES)throw Error('HTML troppo esteso');
  if(!response.body)throw Error('HTML vuoto');
  const reader=response.body.getReader(), chunks=[];let bytes=0,completed=false;
  try{
    for(;;){const part=await reader.read();if(part.done){completed=true;break;}
      bytes+=part.value.byteLength;
      if(bytes>MAX_BYTES)throw Error('HTML troppo esteso');
      chunks.push(part.value);
    }
  }finally{if(!completed)await reader.cancel().catch(()=>{});reader.releaseLock();}
  return Buffer.concat(chunks,bytes).toString('utf8');
}
export async function getCpsmFiveMinuteRows({fetchFn=fetch,now=Date.now()}={}){
  const entries=await Promise.all(PAGES.map(async page=>{
    const old=cache.get(page.name);
    if(old&&now-old.at<PAGE_MS)return old.rows;
    if(pending.has(page.name))return pending.get(page.name);
    const promise=(async()=>{
      try{
        const html=await readPage(page.name,fetchFn);
        const rows=parseCpsmFiveMinutePage(html,page.name,now);
        cache.set(page.name,{at:now,rows});
        return rows;
      }catch(error){
        console.warn('CPSM archivio '+page.name+': '+error.message);
        // Una sorgente non disponibile non ferma le altre né rimuove
        // le osservazioni già archiviate.
        cache.set(page.name,{at:now,rows:old?.rows||[]});
        return old?.rows||[];
      }
    })().finally(()=>pending.delete(page.name));
    pending.set(page.name,promise);return promise;
  }));
  return entries.flat().filter(row=>{
    const at=Date.parse(row.observedAt);
    return Number.isFinite(at)&&at<=now+5*60_000&&at>=now-DAYS_MS;
  });
}
export function resetCpsmFiveMinuteForTest(){cache.clear();pending.clear();}
