// Read-only beta: official index metadata, not legal assessment of validity.
import {analyzeOrdinance} from './ordinances-analysis.js';
const INDEX='https://www.autoritalaguna.it/ordinanze/';
const HOST='www.autoritalaguna.it';
const LIMIT=1024*1024, TTL=15*60_000, RETRY=5*60_000;
const AREAS=/\b(?:canal(?:e|i) (?:grande|della giudecca|(?:di |del |delle )?(?:san marco|san cristoforo|tessera|cannaregio|fondament[ae] nov[ea]|scomenzera|santa chiara|murano|burano|san nicol[oò]|fusina|vittorio emanuele(?: iii)?))|bacino (?:di )?san marco|fondament[ae] nov[ea]|marittima|tronchetto)\b/i;
const LINE=/\b(?:servizi[oi] (?:pubblic[oi] )?(?:di )?linea|trasporto pubblico (?:locale|di linea)|unit[aà] (?:di|in servizio di) linea|alilaguna|actv)\b/i;
export const sources=Object.freeze([
  {id:'laguna',name:'Autorità per la Laguna',url:INDEX,mode:'index'},
  {id:'comune',name:'Comune di Venezia',url:'https://www.comune.venezia.it/ordinanze',mode:'manual'},
  {id:'capitaneria',name:'Capitaneria di Porto di Venezia',url:'https://www.guardiacostiera.gov.it/portale/ordinanze/elenco?ufficio=49535',mode:'manual'},
  {id:'provveditorato',name:'Provveditorato OO.PP.',url:'https://trasparenza.mit.gov.it/',mode:'manual'}
]);
function plain(html){
  return html.replace(/<[^>]*>/g,' ').replace(/&(?:nbsp|#160);/gi,' ').replace(/&amp;/gi,'&').replace(/&(?:rsquo|#8217|apos);/gi,"'").replace(/&quot;/gi,'"').replace(/\s+/g,' ').trim();
}
export function parseLaguna(html,{includeCandidates=false}={}){
  if(typeof html!=='string'||html.length>LIMIT)throw Error('Dimensione indice non valida');
  const records=[],seen=new Set();
  // Restrict parsing to the public list and official PDF attachments.
  const heading=/<h[1-6]\b[^>]*>\s*Ordinanze\s*<\/h[1-6]>/i.exec(html);
  if(!heading)throw Error('Indice ordinanze non riconosciuto');
  const section=html.slice(heading.index).split(/Area riservata\s*[–—-]\s*Gestione Ordinanze/i)[0];
  const anchors=/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>[\s\S]*?<\/a>/gi;
  let previous=0,found=0;
  for(const a of section.matchAll(anchors)){
    const before=section.slice(previous,a.index);previous=a.index+a[0].length;
    let url;try{url=new URL(a[1].replace(/&amp;/gi,'&'),INDEX)}catch{continue}
    if(url.protocol!=='https:'||url.hostname!==HOST||url.username||url.password||url.port||!/^\/wp-content\/uploads\/[^?#]+\.pdf$/i.test(url.pathname))continue;
    const label=plain(before), matches=[...label.matchAll(/\bOrdinanza\s+n[.°º]?\s*(\d{1,5}\/\d{4})\b/gi)];
    if(matches.length!==1)continue;
    const m=matches[0], description=label.slice(m.index).slice(0,1200);
    found++;
    const area=AREAS.test(description),line=LINE.test(description);
    if(!includeCandidates&&!area&&!line)continue;
    const id='laguna:'+m[1]+':'+url.pathname;
    if(seen.has(id))continue;seen.add(id);
    const indexZones=analyzeOrdinance({source:'laguna',title:description}).zones;
    records.push({id,source:'laguna',number:m[1],description,url:url.href,indexZones, relevance:line?'riferimento alla linea':area?'area di possibile interesse':'testo integrale da analizzare',validity:'da verificare'});
    if(records.length>=100)break;
  }
  if(!found)throw Error('Nessun allegato riconosciuto: struttura da verificare');
  return records;
}
export async function limitedHtml(fetchFn=globalThis.fetch){
  const res=await fetchFn(INDEX,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'text/html'}});
  if(!res.ok||!res.headers.get('content-type')?.toLowerCase().includes('text/html'))throw Error('Indice non disponibile');
  const declared=Number(res.headers.get('content-length'));if(declared>LIMIT){await res.body?.cancel();throw Error('Indice troppo grande')}
  const reader=res.body.getReader(), chunks=[];let total=0;
  try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>LIMIT)throw Error('Indice troppo grande');chunks.push(value)}}finally{await reader.cancel().catch(()=>{});reader.releaseLock()}
  return Buffer.concat(chunks).toString('utf8');
}
export function createOrdinancesCollector({fetchFn=globalThis.fetch,clock=Date.now}={}){
  let cache=[],lastSuccess=null,lastAttempt=null,error=false,flight=null;
  function snapshot(){return {records:cache, sources:sources.map(s=>({...s,status:s.mode==='manual'?'consultazione manuale':error?(lastSuccess!==null?'dati precedenti':'non disponibile'):lastSuccess!==null?'indice acquisito':'non ancora acquisito'})),lastSuccess,partial:true}}
  async function refresh(){
    if(flight)return flight;
    const now=clock();
    if(lastAttempt!==null&&now-lastAttempt<(error?RETRY:TTL))return snapshot();
    lastAttempt=now;
    flight=(async()=>{try{cache=parseLaguna(await limitedHtml(fetchFn),{includeCandidates:true});lastSuccess=clock();error=false}catch{error=true}return snapshot()})().finally(()=>{flight=null});
    return flight;
  }
  return {snapshot,refresh};
}
export const ordinancesCollector=createOrdinancesCollector();
