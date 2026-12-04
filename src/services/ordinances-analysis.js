// Conservative text classification: evidence, not a decision on legal applicability.
import {temporalEvidence} from './ordinances-temporal.js';
import {extractValidity} from './ordinances-validity.js';
import {municipalCoverage} from './ordinances-coverage.js';
const normalize=s=>String(s??'').normalize('NFD').replace(/\p{M}/gu,'').replace(/[’‘]/g,"'").toLowerCase().replace(/\bs\.\s*/g,'san ').replace(/\s+/g,' ').trim();
const LINE=/\b(?:servizi[oi]\s+(?:pubblic[oi]\s+)?(?:di\s+)?linea|trasporto\s+pubblico\s+(?:locale|di\s+linea)|unita\s+(?:di|in\s+servizio\s+di)\s+linea|alilaguna|actv)\b/;
const ZONES=[
 ['Canal Grande',/\bcanal(?:e)? grande\b/],
 ['Cannaregio',/\b(?:canal(?:e)? (?:di )?)?cannaregio\b/],
 ['San Marco',/\b(?:bacino|canal(?:e)?) (?:di )?san marco\b/],
 ['Giudecca',/\bcanal(?:e)? (?:della )?giudecca\b/],
 ['San Cristoforo',/\bcanal(?:e)? (?:di )?san cristoforo\b/],
 ['Fondamente Nove',/\bfondament[ae] nov[ae]\b/],
 ['Tessera',/\bcanal(?:e)? (?:di )?tessera\b/],
 ['Murano',/\b(?:canal(?:e)? (?:di )?)?murano\b/],
 ['Burano',/\b(?:canal(?:e)? (?:di )?)?burano\b/],
 ['San Nicolò',/\bcanal(?:e)? (?:di )?san nicolo\b/],
 ['Marittima',/\bmarittima\b/],
 ['Tronchetto',/\btronchetto\b/],
 ['Scomenzera',/\bscomenzera\b/],
 ['Santa Chiara',/\bcanal(?:e)? (?:di )?santa chiara\b/],
 ['Canale delle Navi',/\bcanal(?:e)? delle navi\b/],
 ['Canale di San Felice',/\bcanal(?:e)? (?:di )?san felice\b/],
 ['Canale di Fusina',/\bcanal(?:e)? (?:di )?fusina\b/],
 ['Canale Vittorio Emanuele III',/\bcanal(?:e)? (?:di )?vittorio emanuele(?: iii)?\b/],
 ['Bocca di porto di Lido',/\bbocc[ah]e? (?:di porto )?(?:del |di )?lido\b/],
 ['Lido – Santa Maria Elisabetta',/\bsanta maria elisabetta\b/],
 ['Punta della Dogana',/\bpunta (?:della |di )?dogana\b/],
 ['San Zaccaria',/\bsan zaccaria\b/],
 ['Zattere',/\bzattere\b/],
 ['Mazzorbo',/\bmazzorbo\b/],
 ['Torcello',/\btorcello\b/],
 ['Sant’Elena',/\bsant[' ]?elena\b/],
 ['Laguna di Venezia',/\b(?:laguna (?:di )?venezia|laguna veneziana)\b/]
];
const OPERATIVE=/\b(?:vietat[oaie]|diviet[oi]|interdett[oaie]|interdizion[ei]|sospension[ei]|derog[ae]|eccettu|esclus[oi]|consentit[oaie]|obblig[oi]|devono|dovranno|velocita|moto ondoso|senso unico|prorog|revoc)/;
const MONTHS=['gennaio','febbraio','marzo','aprile','maggio','giugno','luglio','agosto','settembre','ottobre','novembre','dicembre'];
function dateValue(d,m,y){
 const day=Number(d),month=Number(m),year=Number(y);
 if(year<1900||year>2100||month<1||month>12||day<1||day>31)return null;
 const date=new Date(Date.UTC(year,month-1,day));return date.getUTCDate()===day&&date.getUTCMonth()===month-1?date.toISOString().slice(0,10):null;
}
const DATE='(\\d{1,2})(?:\\s*[/.-]\\s*|\\s+)('+MONTHS.join('|')+'|\\d{1,2})(?:\\s*[/.-]\\s*|\\s+)(\\d{4})';
const PREFIX='(?:giorno\\s+)?(?:(?:lunedi|martedi|mercoledi|giovedi|venerdi|sabato|domenica)\\s+)?';
function declaredPeriods(text){
 const re=new RegExp('\\b(?:dal|dalla data del)\\s+'+PREFIX+DATE+'\\s+(?:al|fino al)\\s+'+PREFIX+DATE,'g');
 const dates=new Map();
 for(const m of text.matchAll(re)){
  const month=s=>MONTHS.includes(s)?MONTHS.indexOf(s)+1:Number(s);
  const start=dateValue(m[1],month(m[2]),m[3]),end=dateValue(m[4],month(m[5]),m[6]);
  if(start&&end&&start<=end)dates.set(start+'/'+end,{start,end});
 }
 return [...dates.values()];
}
export function analyzeOrdinance({source,title='',pages=[],ambito='',luogo='',complete=false}={}){
 const safePages=Array.isArray(pages)?pages.slice(0,100).map(s=>String(s??'').slice(0,30000)):[];
 const full=normalize([title,...safePages].join(' '));
 // Maritime documents frequently cite Venice regulations in their preambles.
 // A geographic hit in a cited rule or office header is not a local operative area.
 const maritime=source==='capitaneria'||source==='provveditorato';
 const operativeText=safePages.flatMap(page=>page.split(/\n\s*\n|(?=\n\s*(?:art\.?\s*\d|ordina\b|dispone\b|vist[oaie]\b|considerato\b|richiamat[oa]\b))/i))
  .map(normalize).filter(s=>! /^(?:vist[oaie]|considerato|richiamat[oa]|premesso|ritenuto)\b/.test(s)&&(/\b(?:articolo|art\.|ordina|dispone|interdizion|interdett|vietat|diviet|navigazion|transit|lavor|sospension|regolament|limitazion|caut[ae]|pericolos)\w*/.test(s)));
 const geographicText=maritime?normalize([title,...operativeText].join(' ')):full;
 const zones=ZONES.filter(([,re])=>re.test(geographicText)).map(([name])=>name);
 const explicit=LINE.test(full);
 const requiresLocalWater=maritime;
 const scope=source!=='comune'?true:municipalCoverage({ambito,luogo,title})==='estranea'?false:!normalize(ambito)||!normalize(luogo)?null:true;
 const readable=complete===true&&safePages.length>0&&safePages.every(p=>normalize(p).length>=40)&&Array.isArray(pages)&&pages.length<=100&&pages.every(p=>typeof p==='string'&&p.length<=30000);
 const relevance=scope===null?'ambito da verificare':scope===false?'fuori ambito':requiresLocalWater&&!zones.length?'area non riconosciuta':explicit?'riferimento alla linea':source!=='comune'&&zones.length?'area di possibile interesse':!readable?'da verificare':source==='comune'?'traffico acqueo / sicurezza da consultare':'area non riconosciuta';
 const evidence=[];
 for(const [index,page] of safePages.entries()){
  // Keep the whole paragraph or nearby context instead of isolated keywords.
  for(const segment of page.split(/\n\s*\n|(?=\n\s*art\.?\s*\d)/i)){
   const clean=segment.replace(/\s+/g,' ').trim(),n=normalize(clean);
   if(!clean||!(LINE.test(n)||OPERATIVE.test(n)))continue;
   if(evidence.length>=12)break;
   evidence.push({page:index+1,text:clean.slice(0,1500),truncated:clean.length>1500});
  }
 }
 return {relevance,zones,explicit,readable,evidence,periods:declaredPeriods(full),...extractValidity({title,pages:safePages}),...temporalEvidence({title,pages:safePages}),validity:'da verificare'};
}
